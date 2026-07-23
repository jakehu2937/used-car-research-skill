import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  CostEstimate,
  Evidence,
  VehicleListing,
} from "../shared/types";

interface CacheRow {
  payload: string;
  expires_at: string;
}

interface JsonRow {
  payload: string;
}

/**
 * Owns all personal runtime state. The default database lives under data/ and
 * is excluded from Git; tests can use :memory: without touching user data.
 */
export class LocalDatabase {
  readonly db: DatabaseSync;

  constructor(path = process.env.USED_CAR_DB_PATH || "data/used-car.sqlite") {
    const resolvedPath = path === ":memory:" ? path : resolve(path);
    if (resolvedPath !== ":memory:") mkdirSync(dirname(resolvedPath), { recursive: true });
    this.db = new DatabaseSync(resolvedPath);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS search_cache (
        cache_key TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS listings (
        listing_key TEXT PRIMARY KEY,
        vin TEXT,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS listing_snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        listing_key TEXT NOT NULL,
        price REAL NOT NULL,
        miles REAL NOT NULL,
        source TEXT NOT NULL,
        seen_at TEXT NOT NULL,
        UNIQUE(listing_key, price, miles, seen_at)
      );
      CREATE TABLE IF NOT EXISTS favorites (
        listing_key TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS cost_events (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS evidences (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      -- Early builds persisted synthetic demo VINs. Keep personal market data
      -- trustworthy by removing only that impossible VIN namespace.
      DELETE FROM listing_snapshots
      WHERE listing_key LIKE 'DEMO%CX5VIN';
      DELETE FROM listings
      WHERE listing_key LIKE 'DEMO%CX5VIN';
      DELETE FROM favorites
      WHERE listing_key LIKE 'DEMO%CX5VIN';
    `);
  }

  getCache<T>(key: string): T | undefined {
    const row = this.db
      .prepare("SELECT payload, expires_at FROM search_cache WHERE cache_key = ?")
      .get(key) as CacheRow | undefined;
    if (!row) return undefined;
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      this.db.prepare("DELETE FROM search_cache WHERE cache_key = ?").run(key);
      return undefined;
    }
    return JSON.parse(row.payload) as T;
  }

  setCache(key: string, payload: unknown, ttlMs = 86_400_000): void {
    const createdAt = new Date().toISOString();
    const expiresAt = new Date(Date.now() + ttlMs).toISOString();
    this.db
      .prepare(`
        INSERT INTO search_cache(cache_key, payload, created_at, expires_at)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(cache_key) DO UPDATE SET
          payload = excluded.payload,
          created_at = excluded.created_at,
          expires_at = excluded.expires_at
      `)
      .run(key, JSON.stringify(payload), createdAt, expiresAt);
  }

  saveListings(listings: VehicleListing[]): void {
    const upsert = this.db.prepare(`
      INSERT INTO listings(listing_key, vin, payload, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(listing_key) DO UPDATE SET
        vin = excluded.vin,
        payload = excluded.payload,
        updated_at = excluded.updated_at
    `);
    const snapshot = this.db.prepare(`
      INSERT OR IGNORE INTO listing_snapshots(
        listing_key, price, miles, source, seen_at
      ) VALUES (?, ?, ?, ?, ?)
    `);
    const refreshFavorite = this.db.prepare(`
      UPDATE favorites SET payload = ? WHERE listing_key = ?
    `);

    // A transaction keeps each search page and its snapshots consistent.
    this.db.exec("BEGIN");
    try {
      for (const listing of listings) {
        const key = listing.vin || listing.id;
        const observedAt = listing.lastSeenAt || new Date().toISOString();
        upsert.run(
          key,
          listing.vin ?? null,
          JSON.stringify(listing),
          new Date().toISOString(),
        );
        snapshot.run(
          key,
          listing.price,
          listing.miles,
          listing.source,
          observedAt,
        );
        // A watched VIN should show the latest observed price and metadata
        // while keeping its original favorite timestamp and local history.
        refreshFavorite.run(JSON.stringify(listing), key);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  getAllListings(): VehicleListing[] {
    const rows = this.db
      .prepare("SELECT payload FROM listings")
      .all() as unknown as JsonRow[];
    return rows.map((row) => JSON.parse(row.payload) as VehicleListing);
  }

  getListingHistory(listingKey: string): Array<{
    price: number;
    miles: number;
    source: string;
    seenAt: string;
  }> {
    return this.db
      .prepare(`
        SELECT price, miles, source, seen_at AS seenAt
        FROM listing_snapshots
        WHERE listing_key = ?
        ORDER BY seen_at ASC
      `)
      .all(listingKey) as Array<{
      price: number;
      miles: number;
      source: string;
      seenAt: string;
    }>;
  }

  saveFavorite(listing: VehicleListing): void {
    this.db
      .prepare(`
        INSERT INTO favorites(listing_key, payload, created_at)
        VALUES (?, ?, ?)
        ON CONFLICT(listing_key) DO UPDATE SET payload = excluded.payload
      `)
      .run(
        listing.vin || listing.id,
        JSON.stringify(listing),
        new Date().toISOString(),
      );
  }

  deleteFavorite(listingKey: string): void {
    this.db.prepare("DELETE FROM favorites WHERE listing_key = ?").run(listingKey);
  }

  getFavorites(): VehicleListing[] {
    const rows = this.db
      .prepare("SELECT payload FROM favorites ORDER BY created_at DESC")
      .all() as unknown as JsonRow[];
    return rows.map((row) => JSON.parse(row.payload) as VehicleListing);
  }

  saveCostEstimate(estimate: CostEstimate): void {
    this.db
      .prepare(`
        INSERT INTO cost_events(id, payload, created_at)
        VALUES (?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET payload = excluded.payload
      `)
      .run(estimate.id, JSON.stringify(estimate), estimate.createdAt);
  }

  getCostEstimate(id: string): CostEstimate | undefined {
    const row = this.db
      .prepare("SELECT payload FROM cost_events WHERE id = ?")
      .get(id) as JsonRow | undefined;
    return row ? (JSON.parse(row.payload) as CostEstimate) : undefined;
  }

  getCostEstimates(): CostEstimate[] {
    const rows = this.db
      .prepare("SELECT payload FROM cost_events ORDER BY created_at DESC")
      .all() as unknown as JsonRow[];
    return rows.map((row) => JSON.parse(row.payload) as CostEstimate);
  }

  saveEvidence(evidence: Evidence): void {
    this.db
      .prepare(`
        INSERT INTO evidences(id, payload, created_at)
        VALUES (?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET payload = excluded.payload
      `)
      .run(evidence.id, JSON.stringify(evidence), evidence.accessedAt);
  }

  getEvidence(): Evidence[] {
    const rows = this.db
      .prepare("SELECT payload FROM evidences ORDER BY created_at DESC")
      .all() as unknown as JsonRow[];
    return rows.map((row) => JSON.parse(row.payload) as Evidence);
  }

  close(): void {
    this.db.close();
  }
}
