import type { SearchQuery, VehicleListing } from "./types";

export type SortKey =
  | "best"
  | "price-asc"
  | "price-desc"
  | "miles"
  | "year"
  | "distance"
  | "days"
  | "drop"
  | "drop-percent"
  | "configuration"
  | "evidence"
  | "msrp-savings"
  | "retained"
  | "retained-high";

function retainedValue(listing: VehicleListing): number | undefined {
  return listing.msrp && listing.msrp > 0
    ? listing.price / listing.msrp
    : undefined;
}

function priceDropPercent(listing: VehicleListing): number {
  const drop = listing.priceDrop ?? 0;
  const reference = listing.price + drop;
  return reference > 0 ? drop / reference : 0;
}

function compareKnownAscending(left?: number, right?: number): number {
  if (left === undefined && right === undefined) return 0;
  if (left === undefined) return 1;
  if (right === undefined) return -1;
  return left - right;
}

function compareKnownDescending(left?: number, right?: number): number {
  if (left === undefined && right === undefined) return 0;
  if (left === undefined) return 1;
  if (right === undefined) return -1;
  return right - left;
}

export function configurationScore(
  listing: VehicleListing,
  query: SearchQuery,
): number {
  const features = new Set(listing.features.map((item) => item.toLowerCase()));
  const required = query.requiredFeatures ?? [];
  const preferred = query.preferredFeatures ?? [];
  const requiredScore = required.length
    ? required.filter((item) => features.has(item.toLowerCase())).length /
      required.length
    : 1;
  const preferredScore = preferred.length
    ? preferred.filter((item) => features.has(item.toLowerCase())).length /
      preferred.length
    : 1;
  return requiredScore * 70 + preferredScore * 30;
}

export function includesRequired(
  listing: VehicleListing,
  query: SearchQuery,
): boolean {
  const features = new Set(listing.features.map((item) => item.toLowerCase()));
  return (query.requiredFeatures ?? []).every((item) =>
    features.has(item.toLowerCase()),
  );
}

/**
 * Filters required equipment and performs stable local two-level sorting.
 * It never fetches additional data, so the caller must label the loaded scope.
 */
export function sortListings(
  listings: VehicleListing[],
  primarySort: SortKey,
  query: SearchQuery,
  secondarySort?: SortKey,
): VehicleListing[] {
  const copy = [...listings].filter((listing) =>
    includesRequired(listing, query),
  );
  const compareBy = (
    sortKey: SortKey,
    left: VehicleListing,
    right: VehicleListing,
  ): number => {
    switch (sortKey) {
      case "price-asc":
        return left.price - right.price;
      case "price-desc":
        return right.price - left.price;
      case "miles":
        return left.miles - right.miles;
      case "year":
        return right.year - left.year;
      case "distance":
        return compareKnownAscending(
          left.distanceMiles,
          right.distanceMiles,
        );
      case "days":
        return compareKnownAscending(left.daysOnMarket, right.daysOnMarket);
      case "drop":
        return (right.priceDrop ?? 0) - (left.priceDrop ?? 0);
      case "drop-percent":
        return priceDropPercent(right) - priceDropPercent(left);
      case "configuration":
        return (
          configurationScore(right, query) - configurationScore(left, query)
        );
      case "evidence":
        return right.evidenceCompleteness - left.evidenceCompleteness;
      case "msrp-savings":
        return compareKnownDescending(
          left.msrp ? left.msrp - left.price : undefined,
          right.msrp ? right.msrp - right.price : undefined,
        );
      case "retained":
        return compareKnownAscending(
          retainedValue(left),
          retainedValue(right),
        );
      case "retained-high":
        return compareKnownDescending(
          retainedValue(left),
          retainedValue(right),
        );
      default:
        return (
          configurationScore(right, query) +
          right.evidenceCompleteness -
          configurationScore(left, query) -
          left.evidenceCompleteness
        );
    }
  };
  return copy.sort((left, right) => {
    const primary = compareBy(primarySort, left, right);
    return primary !== 0 || !secondarySort
      ? primary
      : compareBy(secondarySort, left, right);
  });
}
