import { createHash } from "node:crypto";
import type {
  CostEndpoint,
  SearchQuery,
  SearchResponse,
  SellerType,
  VehicleListing,
} from "../shared/types";
import type { CostGate } from "./cost-gate";
import type { LocalDatabase } from "./database";
import { getMarketCheckKey } from "./keychain";

const MARKETCHECK_ENDPOINTS: Record<
  Exclude<SellerType, "unknown">,
  { url: string; costEndpoint: CostEndpoint }
> = {
  dealer: {
    url: "https://api.marketcheck.com/v2/search/car/active",
    costEndpoint: "inventory",
  },
  private: {
    url: "https://api.marketcheck.com/v2/search/car/fsbo/active",
    costEndpoint: "private_party",
  },
  auction: {
    url: "https://api.marketcheck.com/v2/search/car/auction/active",
    costEndpoint: "auction",
  },
};

export interface MarketCheckRecord {
  id?: string;
  vin?: string;
  heading?: string;
  price?: number;
  ref_price?: number;
  miles?: number;
  msrp?: number;
  vdp_url?: string;
  inventory_type?: string;
  seller_type?: string;
  is_certified?: number | boolean;
  dist?: number;
  dom?: number;
  dom_active?: number;
  price_change?: number;
  first_seen_at_date?: string;
  last_seen_at_date?: string;
  build?: Record<string, unknown>;
  dealer?: Record<string, unknown>;
  media?: { photo_links?: string[] };
  extra?: Record<string, unknown>;
}

interface MarketCheckPayload {
  listings?: MarketCheckRecord[];
  num_found?: number;
}

function stableValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, nested]) => [key, stableValue(nested)]),
    );
  }
  return value;
}

export function queryFingerprint(query: SearchQuery): string {
  // Preferred equipment changes only the local ranking and must not invalidate
  // an otherwise identical paid provider response.
  const { preferredFeatures: _preferredFeatures, ...providerQuery } = query;
  return createHash("sha256")
    .update(JSON.stringify(stableValue(providerQuery)))
    .digest("hex");
}

/**
 * Converts MarketCheck's signed price movement into a positive discount amount
 * for display and local sorting. Price increases are intentionally not labeled
 * as drops.
 */
export function priceDropAmount(
  currentPrice: number,
  referencePrice?: number,
  signedChange?: number,
): number | undefined {
  if (referencePrice !== undefined && Number.isFinite(referencePrice)) {
    return Math.max(0, referencePrice - currentPrice);
  }
  if (signedChange !== undefined && Number.isFinite(signedChange)) {
    return signedChange < 0 ? Math.abs(signedChange) : 0;
  }
  return undefined;
}

function textField(
  record: Record<string, unknown> | undefined,
  ...keys: string[]
): string | undefined {
  for (const key of keys) {
    const value = record?.[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function numberField(
  record: Record<string, unknown> | undefined,
  ...keys: string[]
): number | undefined {
  for (const key of keys) {
    const value = record?.[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return undefined;
}

function stringArray(
  record: Record<string, unknown> | undefined,
  ...keys: string[]
): string[] {
  for (const key of keys) {
    const value = record?.[key];
    if (Array.isArray(value)) {
      return value.filter((item): item is string => typeof item === "string");
    }
  }
  return [];
}

function titleStatus(record: MarketCheckRecord): VehicleListing["condition"]["titleStatus"] {
  const raw = textField(record.extra, "title_status", "title");
  if (!raw) return "unknown";
  const normalized = raw.toLowerCase();
  if (normalized.includes("salvage")) return "salvage";
  if (normalized.includes("rebuilt")) return "rebuilt";
  if (normalized.includes("flood")) return "flood";
  if (normalized.includes("lemon")) return "lemon";
  if (normalized.includes("clean")) return "clean";
  return "unknown";
}

export function normalizeListing(
  record: MarketCheckRecord,
  fallbackSellerType: SellerType,
): VehicleListing | undefined {
  const build = record.build;
  const make = textField(build, "make");
  const model = textField(build, "model");
  const year = numberField(build, "year");
  // Used-car valuation and mileage sorting must never present an unknown
  // odometer as zero. Incomplete rows stay out of the comparable pool.
  if (
    !record.id ||
    !make ||
    !model ||
    !year ||
    !record.price ||
    record.miles === undefined ||
    !Number.isFinite(record.miles)
  ) {
    return undefined;
  }

  const dealer = record.dealer;
  const features = [
    ...stringArray(build, "features"),
    ...stringArray(build, "options"),
    ...stringArray(build, "options_packages"),
  ];
  const knownFields = [
    record.vin,
    record.price,
    record.miles,
    record.msrp,
    textField(build, "trim"),
    textField(build, "engine"),
    textField(build, "drivetrain"),
    record.vdp_url,
  ].filter((value) => value !== undefined).length;

  return {
    id: record.id,
    vin: record.vin,
    market: "US",
    currency: "USD",
    source: "MarketCheck",
    sourceUrl: record.vdp_url,
    heading: record.heading || `${year} ${make} ${model}`,
    make,
    model,
    year,
    trim: textField(build, "trim"),
    bodyType: textField(build, "body_type"),
    engine: textField(build, "engine", "engine_block"),
    drivetrain: textField(build, "drivetrain"),
    transmission: textField(build, "transmission"),
    fuelType: textField(build, "fuel_type"),
    price: record.price,
    miles: record.miles,
    msrp: record.msrp,
    distanceMiles: record.dist,
    daysOnMarket: record.dom_active ?? record.dom,
    priceDrop: priceDropAmount(
      record.price,
      record.ref_price,
      record.price_change,
    ),
    firstSeenAt: record.first_seen_at_date,
    lastSeenAt: record.last_seen_at_date,
    sellerType: fallbackSellerType,
    sellerName: textField(dealer, "name"),
    city: textField(dealer, "city"),
    state: textField(dealer, "state"),
    features: [...new Set(features)],
    condition: {
      titleStatus: titleStatus(record),
      certified: Boolean(record.is_certified),
      accidentReported:
        typeof record.extra?.["accident_reported"] === "boolean"
          ? (record.extra["accident_reported"] as boolean)
          : undefined,
      ownerCount: numberField(record.extra, "owner_count"),
      serviceRecords:
        typeof record.extra?.["service_records"] === "boolean"
          ? (record.extra["service_records"] as boolean)
          : undefined,
    },
    photoUrl: record.media?.photo_links?.[0],
    evidenceCompleteness: Math.round((knownFields / 8) * 100),
  };
}

function range(value?: [number, number]): string | undefined {
  return value ? `${value[0]}-${value[1]}` : undefined;
}

export function buildParameters(
  query: SearchQuery,
  apiKey: string,
): URLSearchParams {
  const parameters = new URLSearchParams({
    api_key: apiKey,
    append_api_key: "false",
    rows: "50",
    start: String((query.page - 1) * 50),
    car_type: "used",
  });
  if (query.make) parameters.set("make", query.make);
  if (query.model) parameters.set("model", query.model);
  if (query.years) parameters.set("year", range(query.years)!);
  if (query.price) parameters.set("price_range", range(query.price)!);
  if (query.miles) parameters.set("miles_range", range(query.miles)!);
  if (query.zip) parameters.set("zip", query.zip);
  if (query.radiusMiles) parameters.set("radius", String(query.radiusMiles));
  if (query.requiredFeatures?.length) {
    parameters.set("features", query.requiredFeatures.join(","));
  }
  parameters.set("facets", "year,make,model,trim,body_type,fuel_type,drivetrain");
  return parameters;
}

export function buildSourceLaunchers(query: SearchQuery): SearchResponse["sourceLaunchers"] {
  const make = encodeURIComponent(query.make.toLowerCase());
  const model = encodeURIComponent(query.model.toLowerCase().replaceAll(" ", "-"));
  const zip = encodeURIComponent(query.zip || "");
  const radius = query.radiusMiles || 100;
  return [
    {
      name: "CARFAX",
      url: "https://www.carfax.com/Used-Cars-For-Sale_f3",
      note: "Continue filtering on the source site. This tool does not scrape it.",
    },
    {
      name: "CarMax",
      url: `https://www.carmax.com/cars/${make}/${model}`,
      note: "Parameterized source link; inventory and results may change.",
    },
    {
      name: "Cars.com",
      url: `https://www.cars.com/shopping/results/?stock_type=used&makes[]=${make}&maximum_distance=${radius}&zip=${zip}`,
      note: "Verify model, price, and equipment on the source site.",
    },
    {
      name: "Autotrader",
      url: "https://www.autotrader.com/cars-for-sale/advanced-search",
      note: "Advanced search entry point. This tool does not scrape it.",
    },
    {
      name: "CarGurus",
      url: "https://www.cargurus.com/Cars/forsale",
      note: "Source marketplace search.",
    },
    {
      name: "TrueCar",
      url: "https://www.truecar.com/used-cars-for-sale/",
      note: "Source marketplace search.",
    },
  ];
}

export class MarketCheckService {
  constructor(
    private readonly database: LocalDatabase,
    private readonly costGate: CostGate,
  ) {}

  preview(query: SearchQuery): {
    cached: boolean;
    fingerprint: string;
    endpoint: CostEndpoint;
  } {
    const fingerprint = queryFingerprint(query);
    const cached = Boolean(this.database.getCache<SearchResponse>(fingerprint));
    const sellerType = query.sellerType === "unknown" ? "dealer" : query.sellerType;
    return {
      cached,
      fingerprint,
      endpoint: MARKETCHECK_ENDPOINTS[sellerType].costEndpoint,
    };
  }

  async search(
    query: SearchQuery,
    costPreviewId?: string,
  ): Promise<SearchResponse> {
    const fingerprint = queryFingerprint(query);
    const cached = this.database.getCache<SearchResponse>(fingerprint);
    if (cached) return { ...cached, cached: true };

    const sellerType = query.sellerType === "unknown" ? "dealer" : query.sellerType;
    const endpoint = MARKETCHECK_ENDPOINTS[sellerType];
    const apiKey = await getMarketCheckKey();
    if (!apiKey) {
      throw new Error(
        "MarketCheck API key is not configured. Save it to macOS Keychain in Cost & Settings.",
      );
    }
    if (!costPreviewId) throw new Error("Cost approval is missing.");
    this.costGate.consume(costPreviewId, endpoint.costEndpoint, 1, fingerprint);
    const url = new URL(endpoint.url);
    url.search = buildParameters(query, apiKey).toString();
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      // Do not echo provider response bodies because they may contain request
      // diagnostics. The API key must never appear in local UI or logs.
      throw new Error(`MarketCheck inventory request failed: HTTP ${response.status}`);
    }
    const payload = (await response.json()) as MarketCheckPayload;
    const listings = (payload.listings ?? [])
      .map((record) => normalizeListing(record, sellerType))
      .filter((listing): listing is VehicleListing => Boolean(listing));
    const result: SearchResponse = {
      listings,
      numFound: payload.num_found ?? listings.length,
      page: query.page,
      pageSize: 50,
      cached: false,
      loadedScopeLabel: `Page ${query.page} · ${listings.length} listings loaded · sorting applies only to loaded results`,
      sourceLaunchers: buildSourceLaunchers(query),
    };
    this.database.setCache(fingerprint, result);
    this.database.saveListings(listings);
    return result;
  }
}
