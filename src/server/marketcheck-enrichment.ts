import { createHash } from "node:crypto";
import type { CostEndpoint } from "../shared/types";
import type { CostGate } from "./cost-gate";
import type { LocalDatabase } from "./database";
import { getMarketCheckKey } from "./keychain";

export type EnrichmentKind =
  | "vin_history"
  | "neovin"
  | "price_base"
  | "price_premium"
  | "price_premium_plus";

export interface EnrichmentRequest {
  kind: EnrichmentKind;
  vin: string;
  miles?: number;
  zip?: string;
  dealerType?: "franchise" | "independent";
  certified?: boolean;
}

export interface EnrichmentResponse {
  kind: EnrichmentKind;
  vin: string;
  cached: boolean;
  data: unknown;
  summary: {
    recordCount?: number;
    predictedPrice?: number;
    msrp?: number;
    baseMsrp?: number;
    installedOptionsMsrp?: number;
    destinationFee?: number;
    comparableCount?: number;
  };
}

const ENDPOINTS: Record<EnrichmentKind, CostEndpoint> = {
  vin_history: "vin_history",
  neovin: "neovin",
  price_base: "price_base",
  price_premium: "price_premium",
  price_premium_plus: "price_premium_plus",
};

function stableRequest(request: EnrichmentRequest): EnrichmentRequest {
  return {
    kind: request.kind,
    vin: request.vin.trim().toUpperCase(),
    miles: request.miles,
    zip: request.zip?.trim(),
    dealerType: request.dealerType,
    certified: request.certified,
  };
}

export function enrichmentFingerprint(request: EnrichmentRequest): string {
  return createHash("sha256")
    .update(JSON.stringify(stableRequest(request)))
    .digest("hex");
}

function endpointUrl(request: EnrichmentRequest): URL {
  const vin = encodeURIComponent(request.vin.trim().toUpperCase());
  switch (request.kind) {
    case "vin_history":
      return new URL(`https://api.marketcheck.com/v2/history/car/${vin}`);
    case "neovin":
      return new URL(
        `https://api.marketcheck.com/v2/decode/car/neovin/${vin}/specs`,
      );
    case "price_base":
      return new URL(
        "https://api.marketcheck.com/v2/predict/car/us/marketcheck_price",
      );
    case "price_premium":
      return new URL(
        "https://api.marketcheck.com/v2/predict/car/us/marketcheck_price/comparables",
      );
    case "price_premium_plus":
      return new URL(
        "https://api.marketcheck.com/v2/predict/car/us/marketcheck_price/comparables/decode",
      );
  }
}

function findNumber(value: unknown, keys: string[]): number | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  for (const key of keys) {
    const candidate = record[key];
    if (typeof candidate === "number" && Number.isFinite(candidate)) {
      return candidate;
    }
  }
  for (const nested of Object.values(record)) {
    if (nested && typeof nested === "object" && !Array.isArray(nested)) {
      const found = findNumber(nested, keys);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

function summarize(kind: EnrichmentKind, data: unknown): EnrichmentResponse["summary"] {
  const record = data as Record<string, unknown> | undefined;
  return {
    recordCount: Array.isArray(data) ? data.length : undefined,
    predictedPrice: findNumber(data, [
      "marketcheck_price",
      "predicted_price",
      "price",
    ]),
    msrp: findNumber(data, ["mc_msrp", "msrp", "total_msrp"]),
    baseMsrp: findNumber(data, ["base_msrp", "baseMSRP"]),
    installedOptionsMsrp: findNumber(data, [
      "installed_options_msrp",
      "options_msrp",
    ]),
    destinationFee: findNumber(data, [
      "delivery_charges",
      "destination_fee",
      "destination_charge",
    ]),
    comparableCount:
      kind.startsWith("price_") && Array.isArray(record?.comparables)
        ? record.comparables.length
        : undefined,
  };
}

/**
 * Runs optional per-VIN endpoints behind the same one-use consent gate as
 * inventory search. The raw provider payload stays local and is cached 24h.
 */
export class MarketCheckEnrichmentService {
  constructor(
    private readonly database: LocalDatabase,
    private readonly costGate: CostGate,
  ) {}

  preview(request: EnrichmentRequest): {
    cached: boolean;
    fingerprint: string;
    endpoint: CostEndpoint;
  } {
    const normalized = stableRequest(request);
    const fingerprint = enrichmentFingerprint(normalized);
    return {
      cached: Boolean(
        this.database.getCache<EnrichmentResponse>(`enrichment:${fingerprint}`),
      ),
      fingerprint,
      endpoint: ENDPOINTS[normalized.kind],
    };
  }

  async execute(
    request: EnrichmentRequest,
    costPreviewId?: string,
  ): Promise<EnrichmentResponse> {
    const normalized = stableRequest(request);
    const fingerprint = enrichmentFingerprint(normalized);
    const cacheKey = `enrichment:${fingerprint}`;
    const cached = this.database.getCache<EnrichmentResponse>(cacheKey);
    if (cached) return { ...cached, cached: true };

    const apiKey = await getMarketCheckKey();
    if (!apiKey) throw new Error("MarketCheck API key is not configured.");
    if (!costPreviewId) throw new Error("Cost approval is missing.");
    this.costGate.consume(
      costPreviewId,
      ENDPOINTS[normalized.kind],
      1,
      fingerprint,
    );

    const url = endpointUrl(normalized);
    url.searchParams.set("api_key", apiKey);
    if (normalized.kind === "neovin") {
      url.searchParams.set("include_available_options", "false");
    }
    if (normalized.kind.startsWith("price_")) {
      url.searchParams.set("vin", normalized.vin);
      if (normalized.miles !== undefined) {
        url.searchParams.set("miles", String(normalized.miles));
      }
      if (normalized.zip) url.searchParams.set("zip", normalized.zip);
      url.searchParams.set(
        "dealer_type",
        normalized.dealerType || "independent",
      );
      if (normalized.certified !== undefined) {
        url.searchParams.set("is_certified", String(normalized.certified));
      }
    }
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      // Keep provider response bodies out of logs in case diagnostics echo
      // request details. A status code is sufficient for the local handoff.
      throw new Error(`MarketCheck VIN request failed: HTTP ${response.status}`);
    }
    const data = (await response.json()) as unknown;
    const result: EnrichmentResponse = {
      kind: normalized.kind,
      vin: normalized.vin,
      cached: false,
      data,
      summary: summarize(normalized.kind, data),
    };
    this.database.setCache(cacheKey, result);
    return result;
  }
}
