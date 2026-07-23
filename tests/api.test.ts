import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/server/index";
import { LocalDatabase } from "../src/server/database";
import { queryFingerprint } from "../src/server/marketcheck";
import type {
  SearchQuery,
  SearchResponse,
  VehicleListing,
} from "../src/shared/types";

describe("local API integration", () => {
  const database = new LocalDatabase(":memory:");
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    server = createApp(database).listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    const address = server.address();
    if (!address || typeof address === "string") {
      throw new Error("Test server did not bind to a TCP port");
    }
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    database.close();
  });

  async function json<T>(path: string, options?: RequestInit): Promise<T> {
    const response = await fetch(`${baseUrl}${path}`, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
    });
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(`${response.status}: ${JSON.stringify(payload)}`);
    }
    return payload as T;
  }

  it("serves health, demo inventory, favorites and local analysis end to end", async () => {
    const health = await json<{ status: string }>("/api/health");
    expect(health.status).toBe("ok");

    const demo = await json<SearchResponse>("/api/demo/listings");
    expect(demo.listings).toHaveLength(36);
    const target = demo.listings[18];
    expect(await json<VehicleListing[]>("/api/listings")).toHaveLength(0);

    database.saveListings([target]);
    const history = await json<Array<{ price: number; seenAt: string }>>(
      `/api/listings/${encodeURIComponent(target.vin!)}/history`,
    );
    expect(history).toHaveLength(1);
    expect(history[0].price).toBe(target.price);

    await json<VehicleListing>("/api/favorites", {
      method: "POST",
      body: JSON.stringify(target),
    });
    expect(await json<VehicleListing[]>("/api/favorites")).toHaveLength(1);

    const valuation = await json<{
      sampleSize: number;
      confidence: string;
    }>("/api/analysis/valuation", {
      method: "POST",
      body: JSON.stringify({ target, comparables: demo.listings }),
    });
    expect(valuation.sampleSize).toBe(35);
    expect(valuation.confidence).toBe("high");

    const curve = await json<{ points: unknown[]; confidence: string }>(
      "/api/analysis/depreciation",
      {
        method: "POST",
        body: JSON.stringify({ listings: demo.listings }),
      },
    );
    expect(curve.points).toHaveLength(6);
    expect(curve.confidence).toBe("high");

    await fetch(`${baseUrl}/api/favorites/${encodeURIComponent(target.vin!)}`, {
      method: "DELETE",
    });
    expect(await json<VehicleListing[]>("/api/favorites")).toHaveLength(0);
  });

  it("returns a zero-call cache hit for a normalized inventory query", async () => {
    const query: SearchQuery = {
      market: "US",
      sellerType: "dealer",
      make: "Mazda",
      model: "CX-5",
      page: 1,
    };
    const cached: SearchResponse = {
      listings: [],
      numFound: 0,
      page: 1,
      pageSize: 50,
      cached: false,
      loadedScopeLabel: "cached fixture",
      sourceLaunchers: [],
    };
    database.setCache(queryFingerprint(query), cached);
    const preview = await json<{ cached: boolean }>("/api/search/preview", {
      method: "POST",
      body: JSON.stringify(query),
    });
    expect(preview.cached).toBe(true);
    expect(database.getCostEstimates()).toHaveLength(0);
  });

  it("previews a paid VIN call without executing it and rejects invalid VINs", async () => {
    const valid = await json<{ estimate: { maximumCostUsd: number } }>(
      "/api/enrichment/preview",
      {
        method: "POST",
        body: JSON.stringify({
          kind: "price_premium",
          vin: "1HGCV1F34JA123456",
          miles: 42_000,
          zip: "98101",
        }),
      },
    );
    expect(valid.estimate.maximumCostUsd).toBeCloseTo(0.09);
    expect(database.getCostEstimates()[0].consumed).toBe(false);

    const response = await fetch(`${baseUrl}/api/enrichment/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "neovin", vin: "INVALID" }),
    });
    expect(response.status).toBe(400);

    const directExecute = await fetch(`${baseUrl}/api/enrichment`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        request: { kind: "neovin", vin: "INVALID" },
      }),
    });
    expect(directExecute.status).toBe(400);
  });

  it("rejects reversed search ranges before creating a cost estimate", async () => {
    const before = database.getCostEstimates().length;
    const response = await fetch(`${baseUrl}/api/search/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        market: "US",
        sellerType: "dealer",
        make: "Mazda",
        model: "CX-5",
        price: [30_000, 20_000],
        page: 1,
      }),
    });
    expect(response.status).toBe(400);
    expect(database.getCostEstimates()).toHaveLength(before);

    const fifthPage = await fetch(`${baseUrl}/api/search/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        market: "US",
        sellerType: "dealer",
        make: "Mazda",
        model: "CX-5",
        page: 5,
      }),
    });
    expect(fifthPage.status).toBe(400);
    expect(database.getCostEstimates()).toHaveLength(before);
  });
});
