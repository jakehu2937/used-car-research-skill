import { describe, expect, it } from "vitest";
import { enrichmentFingerprint } from "../src/server/marketcheck-enrichment";

describe("MarketCheck enrichment request contract", () => {
  it("normalizes VIN case and keeps valuation inputs in the consent fingerprint", () => {
    const base = enrichmentFingerprint({
      kind: "price_premium",
      vin: "1abc234567890defg",
      miles: 42_000,
      zip: "98101",
    });
    expect(base).toBe(
      enrichmentFingerprint({
        kind: "price_premium",
        vin: "1ABC234567890DEFG",
        miles: 42_000,
        zip: "98101",
      }),
    );
    expect(base).not.toBe(
      enrichmentFingerprint({
        kind: "price_premium",
        vin: "1ABC234567890DEFG",
        miles: 50_000,
        zip: "98101",
      }),
    );
  });
});
