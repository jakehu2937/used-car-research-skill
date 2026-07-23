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
  | "configuration"
  | "evidence"
  | "retained";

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
        return (left.distanceMiles ?? Infinity) - (right.distanceMiles ?? Infinity);
      case "days":
        return (left.daysOnMarket ?? Infinity) - (right.daysOnMarket ?? Infinity);
      case "drop":
        return (right.priceDrop ?? 0) - (left.priceDrop ?? 0);
      case "configuration":
        return (
          configurationScore(right, query) - configurationScore(left, query)
        );
      case "evidence":
        return right.evidenceCompleteness - left.evidenceCompleteness;
      case "retained":
        return (
          left.price / (left.msrp || left.price) -
          right.price / (right.msrp || right.price)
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
