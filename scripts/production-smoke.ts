import type { Server } from "node:http";
import { createApp } from "../src/server/index";
import { LocalDatabase } from "../src/server/database";
import type { SearchResponse } from "../src/shared/types";

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") {
    throw new Error("Production smoke server did not bind to TCP");
  }
  return address.port;
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  );
}

/**
 * Verifies the exact built dashboard and local API that npm start will serve.
 * It uses an in-memory database and stops before every paid provider call.
 */
async function main(): Promise<void> {
  const database = new LocalDatabase(":memory:");
  const server = createApp(database).listen(0, "127.0.0.1");
  try {
    const port = await listen(server);
    const root = `http://127.0.0.1:${port}`;
    const [html, health, demo] = await Promise.all([
      fetch(root).then((response) => response.text()),
      fetch(`${root}/api/health`).then((response) => response.json()) as Promise<{
        status: string;
      }>,
      fetch(`${root}/api/demo/listings`).then((response) =>
        response.json(),
      ) as Promise<SearchResponse>,
    ]);
    if (!html.includes("UCR/01 · Used Car Research")) {
      throw new Error("Built dashboard title was not served");
    }
    if (health.status !== "ok" || demo.listings.length !== 36) {
      throw new Error("Health or demo inventory smoke failed");
    }

    const valuation = await fetch(`${root}/api/analysis/valuation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        target: demo.listings[18],
        comparables: demo.listings,
      }),
    }).then((response) => response.json()) as {
      sampleSize: number;
      confidence: string;
    };
    const preview = await fetch(`${root}/api/enrichment/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: "price_premium",
        vin: "1HGCV1F34JA123456",
        miles: 42_000,
        zip: "98101",
      }),
    }).then((response) => response.json()) as {
      estimate?: { maximumCostUsd: number };
    };
    if (
      valuation.sampleSize !== 35 ||
      valuation.confidence !== "high" ||
      preview.estimate?.maximumCostUsd !== 0.09
    ) {
      throw new Error("Valuation or paid-preview smoke failed");
    }
    console.log(
      JSON.stringify({
        dashboard: "served",
        demoListings: demo.listings.length,
        comparableSample: valuation.sampleSize,
        pricePremiumPreviewUsd: preview.estimate.maximumCostUsd,
        paidCalls: 0,
      }),
    );
  } finally {
    await close(server);
    database.close();
  }
}

await main();
