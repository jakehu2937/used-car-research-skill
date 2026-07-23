import { existsSync } from "node:fs";
import { resolve } from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { compareWithNewPrices } from "../shared/pricing";
import type {
  Evidence,
  NewPriceBreakdown,
  SearchQuery,
  VehicleListing,
} from "../shared/types";
import { buildDepreciationCurve, valueListing } from "../shared/valuation";
import { CostGate, CostGateError } from "./cost-gate";
import { LocalDatabase } from "./database";
import { buildDemoListings } from "./demo";
import { getNhtsaResearch, getUsdCnyRate } from "./external";
import {
  deleteMarketCheckKey,
  getMarketCheckKey,
  saveMarketCheckKey,
} from "./keychain";
import {
  type EnrichmentRequest,
  MarketCheckEnrichmentService,
} from "./marketcheck-enrichment";
import { MarketCheckService } from "./marketcheck";

const orderedIntegerRange = z
  .tuple([z.number().int(), z.number().int()])
  .refine(([minimum, maximum]) => minimum <= maximum, {
    message: "Range minimum cannot exceed its maximum.",
  });
const orderedPositiveRange = z
  .tuple([z.number().nonnegative(), z.number().positive()])
  .refine(([minimum, maximum]) => minimum <= maximum, {
    message: "Range minimum cannot exceed its maximum.",
  });

const searchSchema = z.object({
  market: z.literal("US").default("US"),
  sellerType: z.enum(["dealer", "private", "auction", "unknown"]).default("dealer"),
  make: z.string().trim().min(1),
  model: z.string().trim().min(1),
  years: orderedIntegerRange.optional(),
  price: orderedPositiveRange.optional(),
  miles: orderedPositiveRange.optional(),
  zip: z.string().trim().regex(/^\d{5}$/).optional(),
  radiusMiles: z.number().positive().max(5_000).optional(),
  requiredFeatures: z.array(z.string()).optional(),
  preferredFeatures: z.array(z.string()).optional(),
  page: z.number().int().min(1).max(4).default(1),
});

const enrichmentSchema = z.object({
  kind: z.enum([
    "vin_history",
    "neovin",
    "price_base",
    "price_premium",
    "price_premium_plus",
  ]),
  vin: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .refine((value) => /^[A-HJ-NPR-Z0-9]{17}$/.test(value), {
      message: "VIN must contain 17 valid characters and cannot include I, O, or Q.",
    }),
  miles: z.number().nonnegative().optional(),
  zip: z.string().trim().regex(/^\d{5}$/).optional(),
  dealerType: z.enum(["franchise", "independent"]).optional(),
  certified: z.boolean().optional(),
});

function requireListing(value: unknown): VehicleListing {
  if (
    !value ||
    typeof value !== "object" ||
    typeof (value as VehicleListing).id !== "string" ||
    typeof (value as VehicleListing).price !== "number"
  ) {
    throw new Error("Vehicle data is incomplete.");
  }
  return value as VehicleListing;
}

export function createApp(database = new LocalDatabase()): express.Express {
  const app = express();
  const costGate = new CostGate(database);
  const marketCheck = new MarketCheckService(database, costGate);
  const enrichment = new MarketCheckEnrichmentService(database, costGate);
  app.use(express.json({ limit: "2mb" }));

  app.get("/api/health", (_request, response) => {
    response.json({ status: "ok", version: "0.1.0", market: "US-first" });
  });

  app.get("/api/settings/marketcheck", async (_request, response, next) => {
    try {
      response.json({ configured: Boolean(await getMarketCheckKey()) });
    } catch (error) {
      next(error);
    }
  });

  app.put("/api/settings/marketcheck", async (request, response, next) => {
    try {
      await saveMarketCheckKey(String(request.body?.apiKey ?? ""));
      response.json({ configured: true });
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/settings/marketcheck", async (_request, response, next) => {
    try {
      await deleteMarketCheckKey();
      response.json({ configured: false });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/search/preview", (request, response, next) => {
    try {
      const query = searchSchema.parse(request.body) as SearchQuery;
      const preview = marketCheck.preview(query);
      if (preview.cached) {
        response.json({ cached: true, fingerprint: preview.fingerprint });
        return;
      }
      const estimate = costGate.create(
        preview.endpoint,
        1,
        `${query.make} ${query.model} · page ${query.page} · up to 50 listings`,
        preview.fingerprint,
      );
      response.json({ cached: false, estimate });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/costs/:id/confirm", (request, response, next) => {
    try {
      if (request.body?.confirm !== true) {
        response.status(400).json({ error: "Explicit cost confirmation is required." });
        return;
      }
      response.json(costGate.confirm(request.params.id));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/costs", (_request, response) => {
    response.json(costGate.list());
  });

  app.post("/api/search", async (request, response, next) => {
    try {
      const query = searchSchema.parse(request.body?.query) as SearchQuery;
      response.json(
        await marketCheck.search(query, request.body?.costPreviewId as string),
      );
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/enrichment/preview", (request, response, next) => {
    try {
      const input = enrichmentSchema.parse(request.body) as EnrichmentRequest;
      const preview = enrichment.preview(input);
      if (preview.cached) {
        response.json({ cached: true, fingerprint: preview.fingerprint });
        return;
      }
      const estimate = costGate.create(
        preview.endpoint,
        1,
        `${input.vin.toUpperCase()} · ${input.kind}`,
        preview.fingerprint,
      );
      response.json({ cached: false, estimate });
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/enrichment", async (request, response, next) => {
    try {
      const input = enrichmentSchema.parse(
        request.body?.request,
      ) as EnrichmentRequest;
      response.json(
        await enrichment.execute(
          input,
          request.body?.costPreviewId as string | undefined,
        ),
      );
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/demo/listings", (_request, response) => {
    const listings = buildDemoListings();
    response.json({
      listings,
      numFound: listings.length,
      page: 1,
      pageSize: 50,
      cached: true,
      loadedScopeLabel: `${listings.length} built-in demo listings · no external calls`,
      sourceLaunchers: [],
    });
  });

  app.get("/api/listings", (_request, response) => {
    response.json(database.getAllListings());
  });

  app.get("/api/listings/:key/history", (request, response) => {
    response.json(database.getListingHistory(request.params.key));
  });

  app.get("/api/favorites", (_request, response) => {
    response.json(database.getFavorites());
  });

  app.post("/api/favorites", (request, response, next) => {
    try {
      const listing = requireListing(request.body);
      database.saveFavorite(listing);
      response.status(201).json(listing);
    } catch (error) {
      next(error);
    }
  });

  app.delete("/api/favorites/:key", (request, response) => {
    database.deleteFavorite(request.params.key);
    response.status(204).end();
  });

  app.post("/api/analysis/valuation", (request, response, next) => {
    try {
      const target = requireListing(request.body?.target);
      const pool = Array.isArray(request.body?.comparables)
        ? request.body.comparables.map(requireListing)
        : database.getAllListings();
      response.json(valueListing(target, pool));
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/analysis/depreciation", (request, response, next) => {
    try {
      const listings = Array.isArray(request.body?.listings)
        ? request.body.listings.map(requireListing)
        : database.getAllListings();
      response.json(buildDepreciationCurve(listings));
    } catch (error) {
      next(error);
    }
  });

  app.post("/api/analysis/new-price", (request, response, next) => {
    try {
      const used = requireListing(request.body?.used);
      response.json(
        compareWithNewPrices(
          used,
          request.body?.original as NewPriceBreakdown | undefined,
          request.body?.current as NewPriceBreakdown | undefined,
        ),
      );
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/exchange-rate", async (_request, response, next) => {
    try {
      response.json(await getUsdCnyRate(database));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/nhtsa", async (request, response, next) => {
    try {
      const year = Number(request.query.year);
      const make = String(request.query.make ?? "");
      const model = String(request.query.model ?? "");
      if (!Number.isInteger(year) || !make || !model) {
        response.status(400).json({ error: "Year, make, and model are required." });
        return;
      }
      response.json(await getNhtsaResearch(database, year, make, model));
    } catch (error) {
      next(error);
    }
  });

  app.get("/api/evidence", (_request, response) => {
    response.json(database.getEvidence());
  });

  app.post("/api/evidence", (request, response, next) => {
    try {
      const evidence = request.body as Evidence;
      if (!evidence?.id || !evidence.url || !evidence.tier) {
        throw new Error("Evidence record is missing id, URL, or tier.");
      }
      database.saveEvidence(evidence);
      response.status(201).json(evidence);
    } catch (error) {
      next(error);
    }
  });

  const dashboardPath = resolve("dist/dashboard");
  if (existsSync(dashboardPath)) {
    app.use(express.static(dashboardPath));
    app.get("/{*path}", (_request, response) => {
      response.sendFile(resolve(dashboardPath, "index.html"));
    });
  }

  app.use(
    (
      error: unknown,
      _request: Request,
      response: Response,
      _next: NextFunction,
    ) => {
      const message = error instanceof Error ? error.message : "Unknown error.";
      const status =
        error instanceof z.ZodError
          ? 400
          : error instanceof CostGateError
            ? 409
            : message.includes("API Key")
              ? 412
              : 500;
      response.status(status).json({ error: message });
    },
  );
  return app;
}

if (process.env.NODE_ENV !== "test") {
  const port = Number(process.env.PORT || 8787);
  createApp().listen(port, "127.0.0.1", () => {
    console.log(`Used Car Research dashboard: http://127.0.0.1:${port}`);
  });
}
