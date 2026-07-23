import { describe, expect, it } from "vitest";
import {
  buildParameters,
  buildSourceLaunchers,
  normalizeListing,
  priceDropAmount,
  queryFingerprint,
} from "../src/server/marketcheck";
import type { SearchQuery } from "../src/shared/types";

const query: SearchQuery = {
  market: "US",
  sellerType: "dealer",
  make: "Mazda",
  model: "CX-5",
  zip: "98101",
  radiusMiles: 100,
  page: 1,
};

describe("MarketCheck request contract", () => {
  it("creates a deterministic query fingerprint", () => {
    expect(queryFingerprint(query)).toBe(
      queryFingerprint({ ...query, requiredFeatures: undefined }),
    );
    expect(queryFingerprint({ ...query, page: 2 })).not.toBe(
      queryFingerprint(query),
    );
    expect(
      queryFingerprint({
        ...query,
        preferredFeatures: ["Bose Audio", "Heated Seats"],
      }),
    ).toBe(queryFingerprint(query));
    expect(
      queryFingerprint({ ...query, requiredFeatures: ["Bose Audio"] }),
    ).not.toBe(queryFingerprint(query));
  });

  it("normalizes only actual reductions as positive price drops", () => {
    expect(priceDropAmount(28_000, 30_000)).toBe(2_000);
    expect(priceDropAmount(31_000, 30_000)).toBe(0);
    expect(priceDropAmount(28_000, undefined, -2_000)).toBe(2_000);
    expect(priceDropAmount(31_000, undefined, 1_000)).toBe(0);
  });

  it("maps a complete provider row and rejects unknown mileage", () => {
    const providerRow = {
      id: "listing-1",
      vin: "1HGCV1F34JA123456",
      price: 28_000,
      ref_price: 30_000,
      miles: 42_000,
      build: { make: "Mazda", model: "CX-5", year: 2021 },
    };
    expect(normalizeListing(providerRow, "dealer")).toMatchObject({
      price: 28_000,
      miles: 42_000,
      priceDrop: 2_000,
    });
    expect(
      normalizeListing({ ...providerRow, miles: undefined }, "dealer"),
    ).toBeUndefined();
  });

  it("returns six non-scraping original-site launchers", () => {
    const launchers = buildSourceLaunchers(query);
    expect(launchers).toHaveLength(6);
    expect(launchers.every((item) => item.url.startsWith("https://"))).toBe(true);
  });

  it("fixes every paid page at 50 rows and advances by 50", () => {
    const first = buildParameters(
      { ...query, page: 1, preferredFeatures: ["Bose Audio"] },
      "fixture",
    );
    const fourth = buildParameters({ ...query, page: 4 }, "fixture");
    expect(first.get("rows")).toBe("50");
    expect(first.get("start")).toBe("0");
    expect(fourth.get("rows")).toBe("50");
    expect(fourth.get("start")).toBe("150");
    expect(first.has("preferredFeatures")).toBe(false);
  });
});
