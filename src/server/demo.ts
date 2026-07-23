import type { VehicleListing } from "../shared/types";

const MODEL_YEARS = [2020, 2021, 2022, 2023, 2024, 2025];
const YEAR_BASE_PRICE: Record<number, number> = {
  2020: 18_900,
  2021: 21_100,
  2022: 23_600,
  2023: 26_200,
  2024: 28_800,
  2025: 31_400,
};
const YEAR_MSRP: Record<number, number> = {
  2020: 29_790,
  2021: 30_560,
  2022: 31_855,
  2023: 33_325,
  2024: 34_875,
  2025: 36_750,
};

/**
 * Provides deterministic, clearly labeled demo inventory. It keeps the UI and
 * valuation workflow testable before the user adds a MarketCheck key.
 */
export function buildDemoListings(): VehicleListing[] {
  const listings: VehicleListing[] = [];
  for (const year of MODEL_YEARS) {
    for (let index = 0; index < 6; index += 1) {
      const price = YEAR_BASE_PRICE[year] + (index - 2) * 430;
      const miles = Math.max(
        3_000,
        (2026 - year) * 10_500 + index * 2_100 - 3_000,
      );
      listings.push({
        id: `demo-cx5-${year}-${index}`,
        vin: `DEMO${year}${String(index).padStart(2, "0")}CX5VIN`,
        market: "US",
        currency: "USD",
        source: "Built-in demo data",
        heading: `${year} Mazda CX-5 Touring AWD`,
        make: "Mazda",
        model: "CX-5",
        year,
        trim: index % 3 === 0 ? "Grand Touring" : "Touring",
        bodyType: "SUV",
        engine: "2.5L I4",
        drivetrain: "AWD",
        transmission: "6-Speed Automatic",
        fuelType: "Gasoline",
        price,
        miles,
        msrp: YEAR_MSRP[year] + (index % 3 === 0 ? 2_100 : 0),
        distanceMiles: 15 + index * 37,
        daysOnMarket: 8 + index * 11,
        priceDrop: index % 2 === 0 ? 500 + index * 50 : 0,
        firstSeenAt: new Date(Date.now() - (8 + index * 11) * 86_400_000).toISOString(),
        lastSeenAt: new Date().toISOString(),
        sellerType: "dealer",
        sellerName: `Demo Motors ${index + 1}`,
        city: index % 2 === 0 ? "Seattle" : "Portland",
        state: index % 2 === 0 ? "WA" : "OR",
        features: [
          "Adaptive Cruise Control",
          "Blind Spot Monitor",
          "Heated Seats",
          "Apple CarPlay",
          ...(index % 3 === 0 ? ["Bose Audio", "Power Liftgate"] : []),
        ],
        condition: {
          titleStatus: "clean",
          accidentReported: index === 5,
          ownerCount: index % 3 === 0 ? 1 : 2,
          certified: year >= 2023 && index < 2,
          serviceRecords: index !== 4,
        },
        evidenceCompleteness: 88,
      });
    }
  }
  return listings;
}
