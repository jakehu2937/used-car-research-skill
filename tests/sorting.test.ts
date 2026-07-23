import { describe, expect, it } from "vitest";
import { buildDemoListings } from "../src/server/demo";
import {
  configurationScore,
  sortListings,
} from "../src/shared/sorting";
import type { SearchQuery } from "../src/shared/types";

const baseQuery: SearchQuery = {
  market: "US",
  sellerType: "dealer",
  make: "Mazda",
  model: "CX-5",
  page: 1,
};

describe("local sorting", () => {
  it("filters out listings that miss any required feature", () => {
    const listings = buildDemoListings();
    const result = sortListings(listings, "price-asc", {
      ...baseQuery,
      requiredFeatures: ["Bose Audio"],
    });
    expect(result.length).toBeGreaterThan(0);
    expect(
      result.every((listing) => listing.features.includes("Bose Audio")),
    ).toBe(true);
  });

  it("uses a secondary sort when primary values tie", () => {
    const listings = buildDemoListings().slice(0, 3).map((listing, index) => ({
      ...listing,
      price: 20_000,
      miles: [30_000, 10_000, 20_000][index],
    }));
    const result = sortListings(
      listings,
      "price-asc",
      baseQuery,
      "miles",
    );
    expect(result.map((listing) => listing.miles)).toEqual([
      10_000, 20_000, 30_000,
    ]);
  });

  it("gives exact required and preferred equipment the highest score", () => {
    const [complete, partial] = buildDemoListings();
    partial.features = partial.features.filter(
      (feature) => feature !== "Adaptive Cruise Control",
    );
    const query = {
      ...baseQuery,
      requiredFeatures: ["Adaptive Cruise Control"],
      preferredFeatures: ["Heated Seats"],
    };
    expect(configurationScore(complete, query)).toBeGreaterThan(
      configurationScore(partial, query),
    );
  });

  it("sorts price-drop percentage independently from absolute discount", () => {
    const [first, second] = buildDemoListings();
    first.price = 20_000;
    first.priceDrop = 1_000;
    second.price = 40_000;
    second.priceDrop = 1_500;
    expect(
      sortListings([first, second], "drop", baseQuery)[0].id,
    ).toBe(second.id);
    expect(
      sortListings([first, second], "drop-percent", baseQuery)[0].id,
    ).toBe(first.id);
  });

  it("keeps missing evidence after known distance and MSRP values", () => {
    const [known, missing] = buildDemoListings();
    missing.distanceMiles = undefined;
    missing.msrp = undefined;
    expect(sortListings([missing, known], "distance", baseQuery)[0].id).toBe(
      known.id,
    );
    expect(
      sortListings([missing, known], "msrp-savings", baseQuery)[0].id,
    ).toBe(known.id);
    expect(
      sortListings([missing, known], "retained-high", baseQuery)[0].id,
    ).toBe(known.id);
  });
});
