import { describe, expect, it } from "vitest";
import { buildDemoListings } from "../src/server/demo";
import {
  buildDepreciationCurve,
  compareListing,
  valuationSourceDifference,
  valueListing,
} from "../src/shared/valuation";

describe("local valuation", () => {
  it("returns an auditable range from deduplicated similar listings", () => {
    const listings = buildDemoListings();
    const target = listings.find((item) => item.year === 2023)!;
    const result = valueListing(target, listings);

    expect(result.sampleSize).toBeGreaterThanOrEqual(8);
    expect(result.marketMedian).toBeGreaterThan(0);
    expect(result.fairRange?.[0]).toBeLessThanOrEqual(result.fairRange?.[1] ?? 0);
    expect(result.comparables.every((item) => item.listing.id !== target.id)).toBe(true);
  });

  it("does not treat missing accident history as clean", () => {
    const [target, candidate] = buildDemoListings();
    target.condition.accidentReported = undefined;
    candidate.condition.accidentReported = undefined;
    const comparison = compareListing(target, candidate);

    expect(comparison?.conditionCoverage).toBeLessThan(1);
  });

  it("does not award full configuration points to missing powertrain fields", () => {
    const [target, complete, missing] = buildDemoListings();
    missing.engine = undefined;
    missing.drivetrain = undefined;
    missing.transmission = undefined;
    const completeComparison = compareListing(target, complete);
    const missingComparison = compareListing(target, missing);
    expect(completeComparison?.similarity).toBeGreaterThan(
      missingComparison?.similarity ?? 0,
    );
    expect(completeComparison?.tier).toBeLessThan(missingComparison?.tier ?? 3);
    expect(missingComparison?.differences).toContain("Insufficient engine evidence");
  });

  it("returns data insufficient below the minimum sample", () => {
    const listings = buildDemoListings().slice(0, 5);
    const result = valueListing(listings[0], listings);
    expect(result.recommendation).toBe("Insufficient data");
    expect(result.confidence).toBe("insufficient");
  });

  it("flags a third-party valuation conflict only above ten percent", () => {
    expect(valuationSourceDifference(20_000, 22_000)?.conflict).toBe(false);
    expect(valuationSourceDifference(20_000, 22_100)).toMatchObject({
      conflict: true,
      differencePercent: 10.5,
    });
  });
});

describe("depreciation curve", () => {
  it("requires five listings per point and preserves all qualified years", () => {
    const listings = buildDemoListings();
    const curve = buildDepreciationCurve(listings, 2026);
    expect(curve.points).toHaveLength(6);
    expect(curve.confidence).toBe("high");
    expect(curve.points.every((point) => point.sampleSize >= 5)).toBe(true);
    expect(curve.points[0].vehicleAge).toBeLessThan(curve.points.at(-1)!.vehicleAge);
  });
});
