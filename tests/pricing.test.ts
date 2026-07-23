import { describe, expect, it } from "vitest";
import { compareWithNewPrices } from "../src/shared/pricing";
import type { NewPriceBreakdown } from "../src/shared/types";

describe("compareWithNewPrices", () => {
  it("keeps factory, dealer, incentive and tax components transparent", () => {
    const original: NewPriceBreakdown = {
      label: "original",
      baseMsrp: 30_000,
      factoryOptions: [
        { name: "installed", price: 2_000, installed: true },
        { name: "available only", price: 5_000, installed: false },
      ],
      destinationFee: 1_000,
      evidenceLevel: "exact-window-sticker",
      evidenceUrls: [],
    };
    const current: NewPriceBreakdown = {
      label: "current",
      baseMsrp: 40_000,
      factoryOptions: [{ name: "package", price: 3_000, installed: true }],
      destinationFee: 1_500,
      dealerAccessories: 500,
      incentives: 1_000,
      taxRate: 0.1,
      titleAndRegistration: 400,
      dealerDocFee: 200,
      evidenceLevel: "official-estimate",
      evidenceUrls: [],
    };

    const result = compareWithNewPrices({ price: 25_000 }, original, current);
    expect(result.originalConfiguredMsrp).toBe(33_000);
    expect(result.currentConfiguredMsrp).toBe(44_500);
    expect(result.estimatedOutTheDoor).toBe(49_000);
    expect(result.savingsVsOriginal).toBe(8_000);
  });
});
