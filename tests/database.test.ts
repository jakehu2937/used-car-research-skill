import { describe, expect, it } from "vitest";
import { LocalDatabase } from "../src/server/database";
import { buildDemoListings } from "../src/server/demo";

describe("LocalDatabase", () => {
  it("persists cached searches, listings, snapshots and favorites locally", () => {
    const database = new LocalDatabase(":memory:");
    database.setCache("query", { ok: true });
    expect(database.getCache<{ ok: boolean }>("query")?.ok).toBe(true);

    const listing = buildDemoListings()[0];
    database.saveListings([listing]);
    database.saveFavorite(listing);
    expect(database.getAllListings()).toHaveLength(1);
    expect(database.getFavorites()).toHaveLength(1);
    expect(database.getListingHistory(listing.vin!)).toHaveLength(1);

    database.saveListings([{ ...listing, price: listing.price - 1_000 }]);
    expect(database.getFavorites()[0].price).toBe(listing.price - 1_000);
    expect(database.getListingHistory(listing.vin!)).toHaveLength(2);
    database.close();
  });
});
