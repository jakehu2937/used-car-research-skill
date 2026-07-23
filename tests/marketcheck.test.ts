import { describe, expect, it } from "vitest";
import {
  buildSourceLaunchers,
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
  });

  it("returns six non-scraping original-site launchers", () => {
    const launchers = buildSourceLaunchers(query);
    expect(launchers).toHaveLength(6);
    expect(launchers.every((item) => item.url.startsWith("https://"))).toBe(true);
  });
});
