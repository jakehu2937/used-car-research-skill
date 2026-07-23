import { LocalDatabase } from "../src/server/database";
import { getNhtsaResearch, getUsdCnyRate } from "../src/server/external";

/**
 * Exercises only public, non-billed endpoints. It deliberately excludes every
 * MarketCheck request so it is safe to run during local acceptance.
 */
async function main(): Promise<void> {
  const database = new LocalDatabase(":memory:");
  try {
    const [exchange, nhtsa] = await Promise.all([
      getUsdCnyRate(database),
      getNhtsaResearch(database, 2021, "Mazda", "CX-5"),
    ]);
    if (exchange.rate < 4 || exchange.rate > 12) {
      throw new Error(`USD/CNY reference rate is outside sanity bounds: ${exchange.rate}`);
    }
    if (!Array.isArray(nhtsa.recalls) || !Array.isArray(nhtsa.complaints)) {
      throw new Error("NHTSA response did not contain result arrays");
    }
    console.log(
      JSON.stringify(
        {
          ecb: {
            pair: `${exchange.base}/${exchange.quote}`,
            rate: exchange.rate,
            referenceDate: exchange.referenceDate,
          },
          nhtsa: {
            vehicle: "2021 Mazda CX-5",
            recalls: nhtsa.recalls.length,
            complaints: nhtsa.complaints.length,
          },
          paidCalls: 0,
        },
        null,
        2,
      ),
    );
  } finally {
    database.close();
  }
}

await main();
