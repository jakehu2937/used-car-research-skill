import type {
  ComparableVehicle,
  Confidence,
  DepreciationCurve,
  DepreciationPoint,
  ValuationReport,
  VehicleListing,
} from "./types";

const ABNORMAL_TITLES = new Set(["salvage", "rebuilt", "flood", "lemon"]);

function normalize(value?: string): string {
  return value?.trim().toLowerCase() ?? "";
}

function sameIfKnown(left?: string, right?: string): boolean {
  return !left || !right || normalize(left) === normalize(right);
}

function knownFieldMatchScore(left?: string, right?: string): number {
  if (!left || !right) return 0.5;
  return normalize(left) === normalize(right) ? 1 : 0;
}

function knownExactMatch(left?: string, right?: string): boolean {
  return Boolean(left && right && normalize(left) === normalize(right));
}

function closeness(delta: number, maximum: number): number {
  return Math.max(0, 1 - delta / Math.max(maximum, 1));
}

function featureSimilarity(left: string[], right: string[]): number {
  const a = new Set(left.map(normalize).filter(Boolean));
  const b = new Set(right.map(normalize).filter(Boolean));
  if (a.size === 0 || b.size === 0) return 0.5;
  const intersection = [...a].filter((item) => b.has(item)).length;
  return intersection / new Set([...a, ...b]).size;
}

function conditionSimilarity(
  target: VehicleListing,
  candidate: VehicleListing,
): { score: number; coverage: number; differences: string[] } {
  const checks: Array<[boolean, boolean, string]> = [];
  const targetCondition = target.condition;
  const candidateCondition = candidate.condition;

  if (
    targetCondition.titleStatus &&
    targetCondition.titleStatus !== "unknown" &&
    candidateCondition.titleStatus &&
    candidateCondition.titleStatus !== "unknown"
  ) {
    checks.push([
      targetCondition.titleStatus === candidateCondition.titleStatus,
      true,
      "Different title status",
    ]);
  }
  if (
    targetCondition.accidentReported !== undefined &&
    candidateCondition.accidentReported !== undefined
  ) {
    checks.push([
      targetCondition.accidentReported === candidateCondition.accidentReported,
      true,
      "Different accident disclosure",
    ]);
  }
  if (
    targetCondition.certified !== undefined &&
    candidateCondition.certified !== undefined
  ) {
    checks.push([
      targetCondition.certified === candidateCondition.certified,
      true,
      "Different CPO status",
    ]);
  }
  if (
    targetCondition.ownerCount !== undefined &&
    candidateCondition.ownerCount !== undefined
  ) {
    checks.push([
      Math.abs(targetCondition.ownerCount - candidateCondition.ownerCount) <= 1,
      true,
      "Different owner count",
    ]);
  }
  if (
    targetCondition.serviceRecords !== undefined &&
    candidateCondition.serviceRecords !== undefined
  ) {
    checks.push([
      targetCondition.serviceRecords === candidateCondition.serviceRecords,
      true,
      "Different maintenance-record disclosure",
    ]);
  }

  const coverage = checks.length / 5;
  if (checks.length === 0) {
    return { score: 0.5, coverage: 0, differences: ["Insufficient condition evidence"] };
  }
  const passed = checks.filter(([match]) => match).length;
  return {
    score: passed / checks.length,
    coverage,
    differences: checks.filter(([match]) => !match).map(([, , label]) => label),
  };
}

function matchTier(
  target: VehicleListing,
  candidate: VehicleListing,
): 1 | 2 | 3 | undefined {
  if (
    normalize(target.make) !== normalize(candidate.make) ||
    normalize(target.model) !== normalize(candidate.model)
  ) {
    return undefined;
  }
  if (
    candidate.condition.titleStatus &&
    ABNORMAL_TITLES.has(candidate.condition.titleStatus)
  ) {
    return undefined;
  }
  if (!sameIfKnown(target.bodyType, candidate.bodyType)) return undefined;

  const yearDifference = Math.abs(target.year - candidate.year);
  const mileageDifference = Math.abs(target.miles - candidate.miles);
  const mileageBase = Math.max(target.miles, 10_000);
  const powertrainMatch =
    knownExactMatch(target.engine, candidate.engine) &&
    knownExactMatch(target.drivetrain, candidate.drivetrain) &&
    knownExactMatch(target.transmission, candidate.transmission);
  const trimMatch = knownExactMatch(target.trim, candidate.trim);

  if (
    yearDifference <= 1 &&
    mileageDifference <= mileageBase * 0.2 &&
    powertrainMatch &&
    trimMatch
  ) {
    return 1;
  }
  if (
    yearDifference <= 2 &&
    mileageDifference <= mileageBase * 0.3 &&
    powertrainMatch
  ) {
    return 2;
  }
  // Tier 3 is the same-model/year-range fallback. Configuration differences
  // remain visible in the score and evidence list instead of being assumed.
  if (yearDifference <= 4) return 3;
  return undefined;
}

/**
 * Scores a candidate with the documented 40/25/20/10/5 weighting. Missing
 * condition fields reduce confidence through conditionCoverage rather than
 * being silently treated as clean history.
 */
export function compareListing(
  target: VehicleListing,
  candidate: VehicleListing,
): ComparableVehicle | undefined {
  const tier = matchTier(target, candidate);
  if (!tier) return undefined;

  const differences: string[] = [];
  const trim =
    target.trim && candidate.trim
      ? normalize(target.trim) === normalize(candidate.trim)
        ? 1
        : 0.35
      : 0.5;
  const engine = knownFieldMatchScore(target.engine, candidate.engine);
  const drivetrain = knownFieldMatchScore(
    target.drivetrain,
    candidate.drivetrain,
  );
  const transmission = knownFieldMatchScore(
    target.transmission,
    candidate.transmission,
  );
  const features = featureSimilarity(target.features, candidate.features);
  const configurationScore =
    trim * 12 + engine * 8 + drivetrain * 6 + transmission * 4 + features * 10;
  if (trim < 1) {
    differences.push(
      target.trim && candidate.trim ? "Different trim" : "Insufficient trim evidence",
    );
  }
  if (engine < 1) {
    differences.push(
      target.engine && candidate.engine ? "Different engine" : "Insufficient engine evidence",
    );
  }
  if (drivetrain < 1) {
    differences.push(
      target.drivetrain && candidate.drivetrain ? "Different drivetrain" : "Insufficient drivetrain evidence",
    );
  }
  if (transmission < 1) {
    differences.push(
      target.transmission && candidate.transmission
        ? "Different transmission"
        : "Insufficient transmission evidence",
    );
  }
  if (features < 0.7) differences.push("Low equipment match");

  const yearScore =
    closeness(Math.abs(target.year - candidate.year), tier === 3 ? 5 : 3) * 10;
  const mileageScore =
    closeness(
      Math.abs(target.miles - candidate.miles),
      Math.max(target.miles * (tier === 1 ? 0.2 : 0.5), 15_000),
    ) * 15;
  const condition = conditionSimilarity(target, candidate);
  differences.push(...condition.differences);

  const distanceScore =
    candidate.distanceMiles === undefined
      ? 2.5
      : closeness(candidate.distanceMiles, 1_000) * 5;
  const daysOld = candidate.lastSeenAt
    ? Math.max(
        0,
        (Date.now() - new Date(candidate.lastSeenAt).getTime()) / 86_400_000,
      )
    : 30;
  const recencyScore = closeness(daysOld, 90) * 5;
  const sellerScore =
    target.sellerType === candidate.sellerType
      ? 3
      : candidate.condition.certified
        ? 4
        : 2;

  const similarity =
    configurationScore +
    yearScore +
    mileageScore +
    condition.score * 20 +
    distanceScore +
    recencyScore +
    sellerScore;

  return {
    listing: candidate,
    tier,
    similarity: Math.round(similarity * 10) / 10,
    weight: Math.pow(similarity / 100, 2),
    conditionCoverage: condition.coverage,
    differences: [...new Set(differences)],
  };
}

function median(values: number[]): number {
  const ordered = [...values].sort((a, b) => a - b);
  const midpoint = Math.floor(ordered.length / 2);
  return ordered.length % 2
    ? ordered[midpoint]
    : (ordered[midpoint - 1] + ordered[midpoint]) / 2;
}

function weightedQuantile(
  values: Array<{ value: number; weight: number }>,
  quantile: number,
): number {
  const ordered = [...values].sort((a, b) => a.value - b.value);
  const totalWeight = ordered.reduce((sum, item) => sum + item.weight, 0);
  const threshold = totalWeight * quantile;
  let accumulated = 0;
  for (const item of ordered) {
    accumulated += item.weight;
    if (accumulated >= threshold) return item.value;
  }
  return ordered.at(-1)?.value ?? 0;
}

function removePriceOutliers(
  comparables: ComparableVehicle[],
): { included: ComparableVehicle[]; excluded: number } {
  if (comparables.length < 5) return { included: comparables, excluded: 0 };
  const priceMedian = median(comparables.map((item) => item.listing.price));
  const mad = median(
    comparables.map((item) => Math.abs(item.listing.price - priceMedian)),
  );
  if (mad === 0) return { included: comparables, excluded: 0 };
  const included = comparables.filter(
    (item) => Math.abs(item.listing.price - priceMedian) <= 3 * mad,
  );
  return { included, excluded: comparables.length - included.length };
}

function percentileOf(value: number, ordered: number[]): number {
  const below = ordered.filter((item) => item <= value).length;
  return (below / ordered.length) * 100;
}

export function valuationSourceDifference(
  localMedian?: number,
  thirdPartyPrediction?: number,
): { differencePercent: number; conflict: boolean } | undefined {
  if (
    !localMedian ||
    localMedian <= 0 ||
    thirdPartyPrediction === undefined ||
    !Number.isFinite(thirdPartyPrediction)
  ) {
    return undefined;
  }
  const differencePercent =
    ((thirdPartyPrediction - localMedian) / localMedian) * 100;
  return {
    differencePercent,
    conflict: Math.abs(differencePercent) > 10,
  };
}

/**
 * Produces an auditable local valuation from already-loaded listings. It does
 * not call a paid provider and never substitutes missing condition data.
 */
export function valueListing(
  target: VehicleListing,
  pool: VehicleListing[],
): ValuationReport {
  const deduplicated = new Map<string, VehicleListing>();
  for (const candidate of pool) {
    const key = candidate.vin || candidate.id;
    if (key !== (target.vin || target.id) && !deduplicated.has(key)) {
      deduplicated.set(key, candidate);
    }
  }

  const scored = [...deduplicated.values()]
    .map((candidate) => compareListing(target, candidate))
    .filter((candidate): candidate is ComparableVehicle => Boolean(candidate))
    .sort((a, b) => b.similarity - a.similarity);
  const { included, excluded } = removePriceOutliers(scored);

  if (included.length < 8) {
    return {
      targetId: target.id,
      sampleSize: included.length,
      excludedOutliers: excluded,
      confidence: "insufficient",
      recommendation: "Insufficient data",
      drivers: [],
      warnings: [
        "Fewer than eight valid comparables; no robust price conclusion is available.",
        "Missing condition fields cannot be interpreted as accident-free or clean-title.",
      ],
      comparables: included,
    };
  }

  const weighted = included.map((item) => ({
    value: item.listing.price,
    weight: Math.max(item.weight, 0.01),
  }));
  const marketMedian = weightedQuantile(weighted, 0.5);
  const lower = weightedQuantile(weighted, 0.25);
  const upper = weightedQuantile(weighted, 0.75);
  const orderedPrices = included
    .map((item) => item.listing.price)
    .sort((a, b) => a - b);
  const marketPercentile = percentileOf(target.price, orderedPrices);
  const priceDifference = target.price - marketMedian;
  const priceDifferencePercent = (priceDifference / marketMedian) * 100;
  const conditionCoverage =
    included.reduce((sum, item) => sum + item.conditionCoverage, 0) /
    included.length;

  let confidence: Confidence = "low";
  if (included.length >= 30 && conditionCoverage >= 0.7) confidence = "high";
  else if (included.length >= 15) confidence = "medium";

  let recommendation: ValuationReport["recommendation"];
  if (target.price < lower) recommendation = "Prioritize verification";
  else if (target.price <= marketMedian) recommendation = "Fairly priced";
  else if (target.price <= upper) recommendation = "Negotiation opportunity";
  else recommendation = "Overpriced";

  const comparableMiles = median(included.map((item) => item.listing.miles));
  const drivers = [
    target.miles < comparableMiles
      ? `Target mileage is ${Math.round(comparableMiles - target.miles).toLocaleString()} miles below the comparable median`
      : `Target mileage is ${Math.round(target.miles - comparableMiles).toLocaleString()} miles above the comparable median`,
    `${included.filter((item) => item.tier === 1).length} strict tier-one comparables`,
    `Comparable condition evidence averages ${Math.round(conditionCoverage * 100)}% coverage`,
  ];
  const warnings = [];
  if (conditionCoverage < 0.7) {
    warnings.push("Condition evidence is incomplete. This range cannot replace an independent inspection and history report.");
  }
  if (target.price < weightedQuantile(weighted, 0.1)) {
    warnings.push("The price is materially below market. Verify title, accident history, mechanical condition, and listing authenticity first.");
  }

  return {
    targetId: target.id,
    sampleSize: included.length,
    excludedOutliers: excluded,
    marketMedian,
    fairRange: [lower, upper],
    marketPercentile,
    priceDifference,
    priceDifferencePercent,
    confidence,
    recommendation,
    negotiationRange: [lower, marketMedian],
    drivers,
    warnings,
    comparables: included,
  };
}

/**
 * Builds a cross-sectional curve. Each point describes today's median market
 * price for one model year; it is not presented as an individual VIN's past.
 */
export function buildDepreciationCurve(
  listings: VehicleListing[],
  currentYear = new Date().getFullYear(),
): DepreciationCurve {
  const groups = new Map<number, VehicleListing[]>();
  for (const listing of listings) {
    const group = groups.get(listing.year) ?? [];
    group.push(listing);
    groups.set(listing.year, group);
  }

  const points: DepreciationPoint[] = [];
  for (const [modelYear, group] of groups) {
    if (group.length < 5) continue;
    const marketValue = median(group.map((item) => item.price));
    const msrpValues = group
      .map((item) => item.msrp)
      .filter((value): value is number => Boolean(value && value > 0));
    const originalMsrp = msrpValues.length ? median(msrpValues) : undefined;
    points.push({
      modelYear,
      vehicleAge: Math.max(0, currentYear - modelYear),
      marketValue,
      originalMsrp,
      retainedValuePercent: originalMsrp
        ? (marketValue / originalMsrp) * 100
        : undefined,
      sampleSize: group.length,
      method: "cross-sectional-estimate",
    });
  }
  points.sort((a, b) => a.vehicleAge - b.vehicleAge);
  const totalSampleSize = points.reduce(
    (sum, point) => sum + point.sampleSize,
    0,
  );
  let confidence: Confidence = "insufficient";
  if (totalSampleSize >= 30 && points.length >= 4) confidence = "high";
  else if (totalSampleSize >= 15 && points.length >= 3) confidence = "medium";
  else if (points.length > 0) confidence = "low";

  return {
    points,
    totalSampleSize,
    confidence,
    notes: [
      "The curve is a cross-sectional estimate from current asking prices across model years, not one VIN's actual historical value.",
      "Every point contains at least five vehicles. Missing years are never fabricated.",
      "Values are nominal, not inflation-adjusted, and the curve is not forced to decline.",
    ],
  };
}
