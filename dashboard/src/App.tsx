import { useEffect, useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  CostEstimate,
  DepreciationCurve,
  NewPriceBreakdown,
  PriceComparison,
  SearchQuery,
  SearchResponse,
  ValuationReport,
  VehicleListing,
} from "../../src/shared/types";
import {
  configurationScore,
  sortListings,
  type SortKey,
} from "../../src/shared/sorting";
import { valuationSourceDifference } from "../../src/shared/valuation";
import { api } from "./api";

type View =
  | "search"
  | "favorites"
  | "compare"
  | "research"
  | "mods"
  | "costs";
interface ExchangeRate {
  rate: number;
  referenceDate: string;
  note: string;
}

interface NhtsaResearch {
  recalls: Array<Record<string, unknown>>;
  complaints: Array<Record<string, unknown>>;
  sourceUrls: string[];
  fetchedAt: string;
}

interface ListingSnapshot {
  price: number;
  miles: number;
  source: string;
  seenAt: string;
}

type EnrichmentKind =
  | "vin_history"
  | "neovin"
  | "price_premium"
  | "price_premium_plus";

interface EnrichmentResponse {
  kind: EnrichmentKind;
  vin: string;
  cached: boolean;
  data: unknown;
  summary: {
    recordCount?: number;
    predictedPrice?: number;
    msrp?: number;
    baseMsrp?: number;
    installedOptionsMsrp?: number;
    destinationFee?: number;
    comparableCount?: number;
  };
}

const DEFAULT_QUERY: SearchQuery = {
  market: "US",
  sellerType: "dealer",
  make: "Mazda",
  model: "CX-5",
  zip: "98101",
  radiusMiles: 100,
  page: 1,
  requiredFeatures: [],
  preferredFeatures: [],
};

const MONEY = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

function money(value?: number): string {
  return value === undefined ? "Pending" : MONEY.format(value);
}

function number(value?: number): string {
  return value === undefined ? "—" : Math.round(value).toLocaleString("en-US");
}

function vehicleKey(listing: VehicleListing): string {
  return listing.vin || listing.id;
}

function Metric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="metric">
      <span>{label}</span>
      <strong>{value}</strong>
      {hint && <small>{hint}</small>}
    </div>
  );
}

function EmptyState({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon">◇</div>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

export function App() {
  const [view, setView] = useState<View>("search");
  const [query, setQuery] = useState<SearchQuery>(DEFAULT_QUERY);
  const [lastExecutedQuery, setLastExecutedQuery] = useState<SearchQuery>();
  const [listings, setListings] = useState<VehicleListing[]>([]);
  const [selected, setSelected] = useState<VehicleListing>();
  const [searchMeta, setSearchMeta] = useState<SearchResponse>();
  const [sort, setSort] = useState<SortKey>("best");
  const [secondarySort, setSecondarySort] = useState<SortKey>("price-asc");
  const [costModal, setCostModal] = useState<CostEstimate>();
  const [pendingQuery, setPendingQuery] = useState<SearchQuery>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [exchange, setExchange] = useState<ExchangeRate>();
  const [favorites, setFavorites] = useState<VehicleListing[]>([]);
  const [compareKeys, setCompareKeys] = useState<string[]>([]);
  const [keyConfigured, setKeyConfigured] = useState(false);

  const visibleListings = useMemo(
    () => sortListings(listings, sort, query, secondarySort),
    [listings, query, secondarySort, sort],
  );
  const comparisonListings = useMemo(() => {
    const available = new Map<string, VehicleListing>();
    [...listings, ...favorites].forEach((listing) =>
      available.set(vehicleKey(listing), listing),
    );
    return compareKeys
      .map((key) => available.get(key))
      .filter((listing): listing is VehicleListing => Boolean(listing));
  }, [compareKeys, favorites, listings]);

  useEffect(() => {
    void api<ExchangeRate>("/api/exchange-rate")
      .then(setExchange)
      .catch(() => undefined);
    void api<VehicleListing[]>("/api/listings")
      .then((stored) => {
        if (!stored.length) return;
        setListings(stored);
        setSelected((current) => current ?? stored[0]);
        setMessage(`Restored ${stored.length} locally saved listings.`);
      })
      .catch(() => undefined);
    void refreshFavorites();
    void api<{ configured: boolean }>("/api/settings/marketcheck")
      .then((value) => setKeyConfigured(value.configured))
      .catch(() => undefined);
  }, []);

  async function refreshFavorites() {
    const values = await api<VehicleListing[]>("/api/favorites");
    setFavorites(values);
  }

  function mergeListings(incoming: VehicleListing[], replace: boolean) {
    const map = new Map<string, VehicleListing>();
    if (!replace) listings.forEach((item) => map.set(vehicleKey(item), item));
    incoming.forEach((item) => map.set(vehicleKey(item), item));
    const merged = [...map.values()];
    setListings(merged);
    if (replace) {
      setSelected(merged[0]);
    } else if (!selected && merged.length) {
      setSelected(merged[0]);
    }
  }

  async function loadDemo() {
    setBusy(true);
    setError("");
    try {
      const result = await api<SearchResponse>("/api/demo/listings");
      setSearchMeta(result);
      mergeListings(result.listings, true);
      setMessage("Demo inventory loaded. No external calls were made.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load demo inventory.");
    } finally {
      setBusy(false);
    }
  }

  async function previewSearch(nextQuery: SearchQuery) {
    if (!keyConfigured) {
      setView("costs");
      setError("Add a MarketCheck API key in Cost & Settings, or explore the demo inventory.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const preview = await api<{
        cached: boolean;
        estimate?: CostEstimate;
      }>("/api/search/preview", {
        method: "POST",
        body: JSON.stringify(nextQuery),
      });
      if (preview.cached) {
        await executeSearch(nextQuery);
      } else if (preview.estimate) {
        setPendingQuery(nextQuery);
        setCostModal(preview.estimate);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not preview the call cost.");
    } finally {
      setBusy(false);
    }
  }

  async function executeSearch(
    nextQuery: SearchQuery,
    costPreviewId?: string,
  ) {
    setBusy(true);
    setError("");
    try {
      const result = await api<SearchResponse>("/api/search", {
        method: "POST",
        body: JSON.stringify({ query: nextQuery, costPreviewId }),
      });
      setSearchMeta(result);
      mergeListings(result.listings, nextQuery.page === 1);
      setQuery(nextQuery);
      setLastExecutedQuery(nextQuery);
      setMessage(
        result.cached
          ? "Served from the 24-hour local cache. 0 new calls."
          : `Loaded page ${result.page}, up to 50 listings.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Search failed.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmCost() {
    if (!costModal || !pendingQuery) return;
    setBusy(true);
    try {
      await api(`/api/costs/${costModal.id}/confirm`, {
        method: "POST",
        body: JSON.stringify({ confirm: true }),
      });
      setCostModal(undefined);
      const queryToRun = pendingQuery;
      setPendingQuery(undefined);
      await executeSearch(queryToRun, costModal.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not confirm the call cost.");
      setBusy(false);
    }
  }

  async function toggleFavorite(listing: VehicleListing) {
    const key = vehicleKey(listing);
    const exists = favorites.some((item) => vehicleKey(item) === key);
    if (exists) {
      await api(`/api/favorites/${encodeURIComponent(key)}`, { method: "DELETE" });
    } else {
      await api("/api/favorites", {
        method: "POST",
        body: JSON.stringify(listing),
      });
    }
    await refreshFavorites();
  }

  function toggleCompare(listing: VehicleListing) {
    const key = vehicleKey(listing);
    setCompareKeys((current) => {
      if (current.includes(key)) return current.filter((item) => item !== key);
      if (current.length >= 4) {
        setError("You can compare up to four vehicles. Remove one before adding another.");
        return current;
      }
      return [...current, key];
    });
  }

  const navigation: Array<{ id: View; label: string; caption: string }> = [
    { id: "search", label: "Inventory", caption: "Search & filter" },
    { id: "favorites", label: "Watchlist", caption: "Track candidates" },
    { id: "compare", label: "Valuation", caption: "Price & depreciation" },
    { id: "research", label: "Ownership", caption: "Recalls & evidence" },
    { id: "mods", label: "Build Planner", caption: "Fitment & compliance" },
    { id: "costs", label: "Cost & Settings", caption: "Calls under control" },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">01</span>
          <div>
            <strong>UCR/</strong>
            <small>USED CAR INTELLIGENCE</small>
          </div>
        </div>
        <nav>
          {navigation.map((item, index) => (
            <button
              key={item.id}
              className={view === item.id ? "nav-item active" : "nav-item"}
              onClick={() => setView(item.id)}
            >
              <span className="nav-index">{String(index + 1).padStart(2, "0")}</span>
              <span className="nav-copy">
                <strong>{item.label}</strong>
                <small>{item.caption}</small>
              </span>
            </button>
          ))}
        </nav>
        <div className="sidebar-status">
          <span className={keyConfigured ? "status-dot online" : "status-dot"} />
          <div>
            <strong>{keyConfigured ? "Live data ready" : "Demo mode"}</strong>
            <small>{keyConfigured ? "MarketCheck key in Keychain" : "No paid source configured"}</small>
          </div>
        </div>
        <div className="market-note">
          <span>V1</span>
          <p>United States · V1</p>
          <small>China-ready contracts. Authorized sources are still required.</small>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <div>
            <p className="eyebrow">LOCAL-FIRST / EVIDENCE-LED / COST-CONTROLLED</p>
            <h1>{navigation.find((item) => item.id === view)?.label}</h1>
          </div>
          <div className="topbar-actions">
            <div className="rate-pill">
              <span>USD / CNY</span>
              <strong>{exchange ? exchange.rate.toFixed(4) : "—"}</strong>
              <small>{exchange?.referenceDate || "ECB reference rate"}</small>
            </div>
            <button className="saved-pill" onClick={() => setView("favorites")}>
              <span>Saved</span>
              <strong>{favorites.length}</strong>
            </button>
          </div>
        </header>

        {(message || error) && (
          <div className={error ? "notice error" : "notice"}>
            <span>{error ? "!" : "✓"}</span>
            {error || message}
            <button onClick={() => (error ? setError("") : setMessage(""))}>×</button>
          </div>
        )}

        {!!comparisonListings.length && (
          <ComparisonTray
            listings={comparisonListings}
            onRemove={toggleCompare}
            onOpen={() => setView("compare")}
            onClear={() => setCompareKeys([])}
          />
        )}

        {view === "search" && (
          <SearchView
            query={query}
            setQuery={setQuery}
            listings={visibleListings}
            allListings={listings}
            selected={selected}
            setSelected={setSelected}
            searchMeta={searchMeta}
            sort={sort}
            setSort={setSort}
            secondarySort={secondarySort}
            setSecondarySort={setSecondarySort}
            busy={busy}
            favorites={favorites}
            compareKeys={compareKeys}
            onFavorite={toggleFavorite}
            onCompare={toggleCompare}
            onDemo={loadDemo}
            onSearch={() => previewSearch({ ...query, page: 1 })}
            onLoadMore={() =>
              lastExecutedQuery &&
              previewSearch({
                ...lastExecutedQuery,
                page: Math.min(lastExecutedQuery.page + 1, 4),
              })
            }
            loadedPage={lastExecutedQuery?.page ?? 0}
          />
        )}
        {view === "favorites" && (
          <FavoritesView
            favorites={favorites}
            compareKeys={compareKeys}
            onFavorite={toggleFavorite}
            onCompare={toggleCompare}
            onOpen={(listing) => {
              setSelected(listing);
              setView("compare");
            }}
          />
        )}
        {view === "compare" && (
          <CompareView
            listings={listings}
            comparisonListings={comparisonListings}
            selected={selected}
            setSelected={setSelected}
            zip={query.zip}
            onRemoveComparison={toggleCompare}
          />
        )}
        {view === "research" && <ResearchView selected={selected} />}
        {view === "mods" && <ModsView selected={selected} />}
        {view === "costs" && (
          <CostsView
            keyConfigured={keyConfigured}
            onKeyChanged={setKeyConfigured}
          />
        )}
      </main>

      {costModal && (
        <div className="modal-backdrop">
          <div className="modal">
            <p className="eyebrow">PAID CALL GATE</p>
            <h2>Confirm this external call</h2>
            <div className="cost-total">
              <span>Maximum estimated data fee</span>
              <strong>${costModal.maximumCostUsd.toFixed(3)}</strong>
            </div>
            <dl>
              <div><dt>Endpoint</dt><dd>{costModal.endpoint}</dd></div>
              <div><dt>Calls</dt><dd>{costModal.calls}</dd></div>
              <div><dt>Published unit price</dt><dd>${costModal.unitCostUsd.toFixed(3)}</dd></div>
              <div><dt>Purpose</dt><dd>{costModal.purpose}</dd></div>
            </dl>
            <p className="fine-print">
              Your MarketCheck contract controls the final bill. This approval is
              request-bound, valid for 15 minutes, and single-use.
            </p>
            <div className="modal-actions">
              <button
                className="button ghost"
                onClick={() => {
                  setCostModal(undefined);
                  setPendingQuery(undefined);
                }}
              >
                Cancel
              </button>
              <button className="button primary" onClick={confirmCost} disabled={busy}>
                Confirm & call
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SearchView({
  query,
  setQuery,
  listings,
  allListings,
  selected,
  setSelected,
  searchMeta,
  sort,
  setSort,
  secondarySort,
  setSecondarySort,
  busy,
  favorites,
  compareKeys,
  onFavorite,
  onCompare,
  onDemo,
  onSearch,
  onLoadMore,
  loadedPage,
}: {
  query: SearchQuery;
  setQuery: (query: SearchQuery) => void;
  listings: VehicleListing[];
  allListings: VehicleListing[];
  selected?: VehicleListing;
  setSelected: (listing: VehicleListing) => void;
  searchMeta?: SearchResponse;
  sort: SortKey;
  setSort: (sort: SortKey) => void;
  secondarySort: SortKey;
  setSecondarySort: (sort: SortKey) => void;
  busy: boolean;
  favorites: VehicleListing[];
  compareKeys: string[];
  onFavorite: (listing: VehicleListing) => void;
  onCompare: (listing: VehicleListing) => void;
  onDemo: () => void;
  onSearch: () => void;
  onLoadMore: () => void;
  loadedPage: number;
}) {
  const set = (field: keyof SearchQuery, value: unknown) =>
    setQuery({ ...query, [field]: value });

  return (
    <div className="view-stack">
      <section className="search-panel">
        <div className="search-heading">
          <div>
            <p className="eyebrow">UNITED STATES / ACTIVE INVENTORY</p>
            <h2>Find the few cars worth chasing.</h2>
            <p className="section-intro">
              Search once. Filter, rank, compare, and value locally.
            </p>
          </div>
          <button className="button ghost" onClick={onDemo} disabled={busy}>
            Explore demo
          </button>
        </div>
        <div className="search-grid">
          <label>
            Make
            <input value={query.make} onChange={(event) => set("make", event.target.value)} />
          </label>
          <label>
            Model
            <input value={query.model} onChange={(event) => set("model", event.target.value)} />
          </label>
          <label>
            ZIP Code
            <input value={query.zip ?? ""} onChange={(event) => set("zip", event.target.value)} />
          </label>
          <label>
            Radius
            <select
              value={query.radiusMiles ?? 100}
              onChange={(event) => set("radiusMiles", Number(event.target.value))}
            >
              <option value={50}>50 miles</option>
              <option value={100}>100 miles</option>
              <option value={250}>250 miles</option>
              <option value={500}>500 miles</option>
            </select>
          </label>
          <label>
            Seller
            <select
              value={query.sellerType}
              onChange={(event) =>
                set("sellerType", event.target.value as SearchQuery["sellerType"])
              }
            >
              <option value="dealer">Dealer · $0.002/call</option>
              <option value="private">Private party · $0.010/call</option>
              <option value="auction">Auction · $0.008/call</option>
            </select>
          </label>
          <button className="button primary search-button" onClick={onSearch} disabled={busy}>
            {busy ? "Working…" : "Preview cost & search"}
          </button>
        </div>
        <details className="advanced">
          <summary>Advanced filters / year, price, mileage, and equipment</summary>
          <div className="advanced-grid">
            <RangeInput
              label="Model year"
              value={query.years}
              onChange={(value) => set("years", value)}
            />
            <RangeInput
              label="Price / USD"
              value={query.price}
              onChange={(value) => set("price", value)}
            />
            <RangeInput
              label="Mileage / miles"
              value={query.miles}
              onChange={(value) => set("miles", value)}
            />
            <label>
              Required equipment / comma-separated
              <input
                value={(query.requiredFeatures ?? []).join(", ")}
                onChange={(event) =>
                  set(
                    "requiredFeatures",
                    event.target.value.split(",").map((item) => item.trim()).filter(Boolean),
                  )
                }
              />
            </label>
            <label>
              Preferred equipment / comma-separated
              <input
                value={(query.preferredFeatures ?? []).join(", ")}
                onChange={(event) =>
                  set(
                    "preferredFeatures",
                    event.target.value.split(",").map((item) => item.trim()).filter(Boolean),
                  )
                }
              />
            </label>
          </div>
        </details>
      </section>

      <section className="results-section">
        <div className="section-toolbar">
          <div>
            <p className="eyebrow">LOADED SCOPE</p>
            <h2>{allListings.length ? `${allListings.length} vehicles loaded` : "Ready when you are."}</h2>
            <small>
              {allListings.length
                ? `Filtering and sorting the ${allListings.length} loaded listings locally · 0 new calls`
                : searchMeta?.loadedScopeLabel || "Local sorting never makes an API call"}
            </small>
          </div>
          <div className="sort-stack">
            <SortSelect label="Sort by" value={sort} onChange={setSort} />
            <SortSelect
              label="Then by"
              value={secondarySort}
              onChange={setSecondarySort}
            />
          </div>
        </div>

        {!listings.length ? (
          <EmptyState title="Start with one low-cost search.">
            Load up to 50 listings per call, or use the demo to explore valuation,
            depreciation, and new-car price comparisons for free.
          </EmptyState>
        ) : (
          <div className="results-layout">
            <div className="vehicle-list">
              {listings.map((listing) => {
                const favorite = favorites.some(
                  (item) => vehicleKey(item) === vehicleKey(listing),
                );
                const comparing = compareKeys.includes(vehicleKey(listing));
                return (
                  <button
                    key={vehicleKey(listing)}
                    className={
                      vehicleKey(selected ?? listing) === vehicleKey(listing) && selected
                        ? "vehicle-row selected"
                        : "vehicle-row"
                    }
                    onClick={() => setSelected(listing)}
                  >
                    <div className="vehicle-year">{listing.year}</div>
                    <div className="vehicle-main">
                      <strong>{listing.make} {listing.model}</strong>
                      <span>{listing.trim || "Trim pending"} · {number(listing.miles)} mi</span>
                      <small>{listing.city || "—"}, {listing.state || "—"} · {listing.sellerName || listing.sellerType}</small>
                    </div>
                    <div className="vehicle-price">
                      <strong>{money(listing.price)}</strong>
                      {listing.priceDrop ? <span>↓ {money(Math.abs(listing.priceDrop))}</span> : <span>No price cut</span>}
                    </div>
                    <span
                      className={favorite ? "favorite active" : "favorite"}
                      onClick={(event) => {
                        event.stopPropagation();
                        void onFavorite(listing);
                      }}
                    >
                      {favorite ? "★" : "☆"}
                    </span>
                    <span
                      className={comparing ? "compare-toggle active" : "compare-toggle"}
                      onClick={(event) => {
                        event.stopPropagation();
                        onCompare(listing);
                      }}
                      title={comparing ? "Remove from comparison" : "Add to comparison"}
                    >
                      {comparing ? "✓" : "+"}
                    </span>
                  </button>
                );
              })}
              {loadedPage > 0 &&
                loadedPage < 4 &&
                allListings.length < (searchMeta?.numFound ?? 0) && (
                <button className="button load-more" onClick={onLoadMore} disabled={busy}>
                  Preview cost & load 50 more
                </button>
              )}
            </div>
            {selected && <VehicleDetail listing={selected} query={query} />}
          </div>
        )}
      </section>

      {!!searchMeta?.sourceLaunchers.length && (
        <section className="source-launchers">
          <div>
            <p className="eyebrow">OFFICIAL SITE LAUNCHERS</p>
            <h2>Verify on the source marketplace.</h2>
          </div>
          <div className="launcher-grid">
            {searchMeta.sourceLaunchers.map((launcher) => (
              <a key={launcher.name} href={launcher.url} target="_blank" rel="noreferrer">
                <strong>{launcher.name}</strong>
                <span>↗</span>
                <small>{launcher.note}</small>
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

const SORT_OPTIONS: Array<[SortKey, string]> = [
  ["best", "Best match"],
  ["price-asc", "Price / low to high"],
  ["price-desc", "Price / high to low"],
  ["miles", "Lowest mileage"],
  ["year", "Newest model year"],
  ["distance", "Nearest first"],
  ["days", "Newest listing"],
  ["drop", "Largest price cut"],
  ["drop-percent", "Largest price cut %"],
  ["configuration", "Equipment match"],
  ["evidence", "Evidence completeness"],
  ["msrp-savings", "Largest savings vs. known MSRP"],
  ["retained", "Largest discount vs. known MSRP"],
  ["retained-high", "Highest retained value"],
];

function SortSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: SortKey;
  onChange: (value: SortKey) => void;
}) {
  return (
    <label className="sort-control">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as SortKey)}
      >
        {SORT_OPTIONS.map(([key, text]) => (
          <option key={key} value={key}>{text}</option>
        ))}
      </select>
    </label>
  );
}

function ComparisonTray({
  listings,
  onRemove,
  onOpen,
  onClear,
}: {
  listings: VehicleListing[];
  onRemove: (listing: VehicleListing) => void;
  onOpen: () => void;
  onClear: () => void;
}) {
  return (
    <div className="compare-tray">
      <div className="compare-tray-title">
        <span>Comparison</span>
        <strong>{listings.length}/4</strong>
      </div>
      <div className="compare-chips">
        {listings.map((listing) => (
          <button key={vehicleKey(listing)} onClick={() => onRemove(listing)}>
            <span>{listing.year} {listing.make} {listing.model}</span>
            <small>{money(listing.price)} · click to remove</small>
          </button>
        ))}
      </div>
      <button className="button ghost" onClick={onClear}>Clear</button>
      <button className="button primary" onClick={onOpen}>Compare</button>
    </div>
  );
}

function FavoritesView({
  favorites,
  compareKeys,
  onFavorite,
  onCompare,
  onOpen,
}: {
  favorites: VehicleListing[];
  compareKeys: string[];
  onFavorite: (listing: VehicleListing) => void;
  onCompare: (listing: VehicleListing) => void;
  onOpen: (listing: VehicleListing) => void;
}) {
  return (
    <div className="view-stack">
      <section className="favorites-header">
        <div>
          <p className="eyebrow">LOCAL WATCHLIST</p>
          <h2>Your local watchlist.</h2>
          <p>Saved vehicles stay in local SQLite. Finding the same VIN again adds a real listing-price observation.</p>
        </div>
        <strong>{favorites.length}</strong>
      </section>
      {!favorites.length ? (
        <EmptyState title="Your watchlist is empty.">
          Star a search result to save it locally. Watchlist data is never committed to GitHub.
        </EmptyState>
      ) : (
        <section className="favorite-grid">
          {favorites.map((listing) => {
            const comparing = compareKeys.includes(vehicleKey(listing));
            return (
              <article key={vehicleKey(listing)} className="favorite-card">
                <div className="favorite-card-top">
                  <span>{listing.year}</span>
                  <button onClick={() => void onFavorite(listing)}>Remove</button>
                </div>
                <h3>{listing.make} {listing.model}</h3>
                <p>{listing.trim || "Trim pending"}</p>
                <strong>{money(listing.price)}</strong>
                <dl>
                  <div><dt>Mileage</dt><dd>{number(listing.miles)} mi</dd></div>
                  <div><dt>Location</dt><dd>{listing.city || "—"}, {listing.state || "—"}</dd></div>
                  <div><dt>Days listed</dt><dd>{number(listing.daysOnMarket)}</dd></div>
                  <div><dt>Evidence</dt><dd>{listing.evidenceCompleteness}%</dd></div>
                </dl>
                <div className="favorite-actions">
                  <button className="button ghost" onClick={() => onCompare(listing)}>
                    {comparing ? "Remove" : "Compare"}
                  </button>
                  <button className="button primary" onClick={() => onOpen(listing)}>
                    Value it
                  </button>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}

function RangeInput({
  label,
  value,
  onChange,
}: {
  label: string;
  value?: [number, number];
  onChange: (value: [number, number] | undefined) => void;
}) {
  return (
    <label>
      {label}
      <div className="range-input">
        <input
          type="number"
          placeholder="Min"
          value={value?.[0] ?? ""}
          onChange={(event) => {
            const start = Number(event.target.value);
            onChange(event.target.value ? [start, value?.[1] ?? start] : undefined);
          }}
        />
        <span>—</span>
        <input
          type="number"
          placeholder="Max"
          value={value?.[1] ?? ""}
          onChange={(event) => {
            const end = Number(event.target.value);
            onChange(event.target.value ? [value?.[0] ?? end, end] : undefined);
          }}
        />
      </div>
    </label>
  );
}

function VehicleDetail({
  listing,
  query,
}: {
  listing: VehicleListing;
  query: SearchQuery;
}) {
  return (
    <aside className="vehicle-detail">
      <div className="detail-hero">
        <span className="evidence-badge">{listing.evidenceCompleteness}% evidence</span>
        <p>{listing.year} · {listing.bodyType || "Body type pending"}</p>
        <h2>{listing.make} {listing.model}</h2>
        <strong>{listing.trim || "Trim pending"}</strong>
      </div>
      <div className="detail-price">
        <span>Asking price</span>
        <strong>{money(listing.price)}</strong>
        {listing.msrp && (
          <small>{Math.round((1 - listing.price / listing.msrp) * 100)}% below known MSRP</small>
        )}
      </div>
      <div className="detail-metrics">
        <Metric label="Mileage" value={`${number(listing.miles)} mi`} />
        <Metric label="Distance" value={listing.distanceMiles !== undefined ? `${number(listing.distanceMiles)} mi` : "—"} />
        <Metric label="Days listed" value={number(listing.daysOnMarket)} />
        <Metric label="Equipment match" value={`${Math.round(configurationScore(listing, query))}%`} />
      </div>
      <dl className="spec-list">
        <div><dt>Engine</dt><dd>{listing.engine || "Pending"}</dd></div>
        <div><dt>Drivetrain</dt><dd>{listing.drivetrain || "Pending"}</dd></div>
        <div><dt>Transmission</dt><dd>{listing.transmission || "Pending"}</dd></div>
        <div><dt>Title</dt><dd>{listing.condition.titleStatus || "unknown"}</dd></div>
        <div><dt>Accident</dt><dd>{listing.condition.accidentReported === undefined ? "Unknown" : listing.condition.accidentReported ? "Reported" : "Not disclosed"}</dd></div>
      </dl>
      <div className="feature-tags">
        {listing.features.slice(0, 8).map((feature) => <span key={feature}>{feature}</span>)}
      </div>
      {listing.sourceUrl ? (
        <a className="button primary full" href={listing.sourceUrl} target="_blank" rel="noreferrer">
          View source listing ↗
        </a>
      ) : (
        <p className="fine-print">Demo vehicles do not link to external listings.</p>
      )}
      <p className="fine-print">
        “Unknown” does not mean accident-free. Verify the title, obtain a history
        report, and arrange an independent pre-purchase inspection.
      </p>
    </aside>
  );
}

function CompareView({
  listings,
  comparisonListings,
  selected,
  setSelected,
  zip,
  onRemoveComparison,
}: {
  listings: VehicleListing[];
  comparisonListings: VehicleListing[];
  selected?: VehicleListing;
  setSelected: (listing: VehicleListing) => void;
  zip?: string;
  onRemoveComparison: (listing: VehicleListing) => void;
}) {
  const [valuation, setValuation] = useState<ValuationReport>();
  const [curve, setCurve] = useState<DepreciationCurve>();
  const [comparison, setComparison] = useState<PriceComparison>();
  const [history, setHistory] = useState<ListingSnapshot[]>([]);
  const [error, setError] = useState("");
  const [pricePromptCopied, setPricePromptCopied] = useState(false);
  const [inputs, setInputs] = useState({
    originalBase: selected?.msrp ?? 0,
    originalOptions: 0,
    originalDestination: 0,
    currentBase: 0,
    currentOptions: 0,
    currentDestination: 0,
    incentives: 0,
    taxRate: 10,
    titleFees: 500,
    docFee: 200,
  });

  useEffect(() => {
    setInputs((value) => ({
      ...value,
      originalBase: selected?.msrp ?? 0,
      originalOptions: 0,
      originalDestination: 0,
      currentBase: 0,
      currentOptions: 0,
      currentDestination: 0,
      incentives: 0,
    }));
    // Analysis results belong to one target vehicle. Clear them immediately
    // when the target changes so stale conclusions cannot appear under a new VIN.
    setValuation(undefined);
    setCurve(undefined);
    setComparison(undefined);
    setHistory([]);
    if (selected) {
      // Snapshot history is local and free. Ignore a late response if the user
      // switches targets before the request finishes.
      let active = true;
      void api<ListingSnapshot[]>(
        `/api/listings/${encodeURIComponent(vehicleKey(selected))}/history`,
      )
        .then((value) => {
          if (active) setHistory(value);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }
    return undefined;
  }, [selected]);

  async function runValuation() {
    if (!selected) return;
    setError("");
    try {
      const sameModelPool = listings.filter(
        (listing) =>
          listing.make.toLowerCase() === selected.make.toLowerCase() &&
          listing.model.toLowerCase() === selected.model.toLowerCase(),
      );
      const [value, depreciation] = await Promise.all([
        api<ValuationReport>("/api/analysis/valuation", {
          method: "POST",
          body: JSON.stringify({ target: selected, comparables: sameModelPool }),
        }),
        api<DepreciationCurve>("/api/analysis/depreciation", {
          method: "POST",
          body: JSON.stringify({ listings: sameModelPool }),
        }),
      ]);
      setValuation(value);
      setCurve(depreciation);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Valuation failed.");
    }
  }

  async function comparePrice() {
    if (!selected) return;
    const breakdown = (
      label: string,
      base: number,
      options: number,
      destination: number,
      current: boolean,
    ): NewPriceBreakdown => ({
      label,
      baseMsrp: base || undefined,
      factoryOptions: options
        ? [{ name: "Verified factory options", price: options, installed: true }]
        : [],
      destinationFee: destination || undefined,
      incentives: current ? inputs.incentives : undefined,
      taxRate: current ? inputs.taxRate / 100 : undefined,
      titleAndRegistration: current ? inputs.titleFees : undefined,
      dealerDocFee: current ? inputs.docFee : undefined,
      evidenceLevel: "official-estimate",
      evidenceUrls: [],
    });
    const result = await api<PriceComparison>("/api/analysis/new-price", {
      method: "POST",
      body: JSON.stringify({
        used: selected,
        original: breakdown(
          "Original configured MSRP",
          inputs.originalBase,
          inputs.originalOptions,
          inputs.originalDestination,
          false,
        ),
        current: breakdown(
          "Current equivalent new vehicle",
          inputs.currentBase,
          inputs.currentOptions,
          inputs.currentDestination,
          true,
        ),
      }),
    });
    setComparison(result);
  }

  if (!listings.length) {
    return (
      <EmptyState title="Load an inventory set first.">
        Valuation and depreciation only use loaded, verifiable vehicles.
      </EmptyState>
    );
  }

  return (
    <div className="view-stack">
      {error && <div className="notice error">{error}</div>}
      {!!comparisonListings.length && (
        <VehicleComparisonMatrix
          listings={comparisonListings}
          onSelect={setSelected}
          onRemove={onRemoveComparison}
        />
      )}
      <section className="analysis-header">
        <div>
          <p className="eyebrow">TARGET VEHICLE</p>
          <h2>Market valuation, with the evidence visible.</h2>
        </div>
        <select
          value={selected ? vehicleKey(selected) : ""}
          onChange={(event) => {
            const match = listings.find((item) => vehicleKey(item) === event.target.value);
            if (match) setSelected(match);
          }}
        >
          {listings.map((listing) => (
            <option key={vehicleKey(listing)} value={vehicleKey(listing)}>
              {listing.year} {listing.make} {listing.model} · {money(listing.price)}
            </option>
          ))}
        </select>
        <button className="button primary" onClick={runValuation}>Run local valuation · $0</button>
      </section>

      {selected && valuation && (
        <section className="valuation-grid">
          <div className="recommendation-card">
            <p className="eyebrow">ASSESSMENT</p>
            <span className={`confidence ${valuation.confidence}`}>{valuation.confidence}</span>
            <h2>{valuation.recommendation}</h2>
            <p>
              {valuation.priceDifference === undefined
                ? "The sample is too small for a defensible price conclusion."
                : `The asking price is ${money(Math.abs(valuation.priceDifference))} (${Math.abs(valuation.priceDifferencePercent ?? 0).toFixed(1)}%) ${valuation.priceDifference > 0 ? "above" : "below"} the comparable median.`}
            </p>
            {valuation.warnings.map((warning) => <div className="warning" key={warning}>{warning}</div>)}
          </div>
          <div className="valuation-metrics">
            <Metric label="Market median" value={money(valuation.marketMedian)} hint={`${valuation.sampleSize} valid comparables`} />
            <Metric label="Fair range / P25–P75" value={valuation.fairRange ? `${money(valuation.fairRange[0])} – ${money(valuation.fairRange[1])}` : "Insufficient data"} />
            <Metric label="Market percentile" value={valuation.marketPercentile === undefined ? "—" : `${valuation.marketPercentile.toFixed(0)}%`} />
            <Metric label="Negotiation range" value={valuation.negotiationRange ? `${money(valuation.negotiationRange[0])} – ${money(valuation.negotiationRange[1])}` : "—"} />
          </div>
          <div className="drivers-card">
            <p className="eyebrow">PRICE DRIVERS</p>
            <h3>What moves this estimate</h3>
            <ol>{valuation.drivers.map((driver) => <li key={driver}>{driver}</li>)}</ol>
          </div>
        </section>
      )}

      {curve && (
        <section className="chart-card">
          <div className="section-toolbar">
            <div>
              <p className="eyebrow">CROSS-SECTIONAL ESTIMATE</p>
              <h2>Estimated model depreciation</h2>
              <small>{curve.totalSampleSize} observations · {curve.confidence} confidence</small>
            </div>
          </div>
          {curve.points.length ? (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height={320}>
                <LineChart data={curve.points}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#dfe3dd" />
                  <XAxis dataKey="vehicleAge" unit=" yr" />
                  <YAxis tickFormatter={(value) => `$${Math.round(value / 1000)}k`} />
                  <Tooltip formatter={(value) => money(Number(value))} labelFormatter={(value) => `Vehicle age · ${value} years`} />
                  <Line type="monotone" dataKey="marketValue" name="Current market median" stroke="#ef3e2f" strokeWidth={2.5} dot={{ r: 4, fill: "#0b0c0e" }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState title="Not enough data for a curve.">
              Each model year needs at least five vehicles. Missing years are never invented.
            </EmptyState>
          )}
          <div className="note-list">{curve.notes.map((note) => <span key={note}>• {note}</span>)}</div>
        </section>
      )}

      {selected && (
        <section className="chart-card">
          <div className="section-toolbar">
            <div>
              <p className="eyebrow">LOCAL LISTING HISTORY</p>
              <h2>Listing price history</h2>
              <small>
                {history.length
                  ? `${history.length} local observations · updated whenever this VIN reappears`
                  : "No local observations saved for this vehicle"}
              </small>
            </div>
          </div>
          {history.length >= 2 ? (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height={260}>
                <LineChart data={history}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#dfe3dd" />
                  <XAxis
                    dataKey="seenAt"
                    tickFormatter={(value) =>
                      new Date(String(value)).toLocaleDateString()
                    }
                  />
                  <YAxis tickFormatter={(value) => `$${Math.round(value / 1000)}k`} />
                  <Tooltip
                    formatter={(value) => money(Number(value))}
                    labelFormatter={(value) =>
                      new Date(String(value)).toLocaleString()
                    }
                  />
                  <Line
                    type="monotone"
                    dataKey="price"
                    name="Asking price"
                    stroke="#ef3e2f"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: "#0b0c0e" }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : history.length === 1 ? (
            <div className="history-first-point">
              <Metric
                label="First local observation"
                value={money(history[0].price)}
                hint={`${new Date(history[0].seenAt).toLocaleString()} · ${history[0].source}`}
              />
              <p>
                One observation is a point, not a trend. Future searches for the
                same VIN will add real price changes without fabricating history.
              </p>
            </div>
          ) : (
            <EmptyState title="No local listing history yet.">
              Save this vehicle from search to begin tracking it. Paid VIN History
              still requires separate approval.
            </EmptyState>
          )}
        </section>
      )}

      {selected && (
        <PaidEnrichmentPanel
          listing={selected}
          zip={zip}
          localValuation={valuation}
        />
      )}

      {selected && (
        <section className="new-price-card">
          <div className="new-price-heading">
            <div>
              <p className="eyebrow">USED VS. NEW</p>
              <h2>Used price vs. original and current new.</h2>
              <p>Free evidence first. Only verified installed factory options count.</p>
            </div>
            <button
              className="button ghost"
              onClick={async () => {
                const prompt = `Use the used-car-research skill to verify new-car pricing for:
- Vehicle: ${selected.year} ${selected.make} ${selected.model} ${selected.trim || ""}
- Engine / drivetrain: ${selected.engine || "pending"} / ${selected.drivetrain || "pending"}
- VIN: ${selected.vin || "not provided"}
- Purchase ZIP / state: ${zip || selected.state || "needed"}

Start with free evidence: the VIN-specific OEM or dealer window sticker, official historical price lists, and OEM option catalogs. Separate base MSRP, verified installed factory options, destination charge, and configured MSRP. Never treat an available option as installed equipment.

Then map the closest current new vehicle by class, powertrain, drivetrain, and required equipment. Use official OEM Build & Price or inventory evidence. Separate base MSRP, factory options, destination, applicable incentives, and estimated out-the-door price. Itemize taxes and dealer fees with state and date.

If free evidence is incomplete, list the missing fields and a defensible range first. Then explain whether NeoVIN (about $0.08) or Premium Plus (about $0.13) is the more efficient paid call, and wait for my cost approval.`;
                await navigator.clipboard.writeText(prompt);
                setPricePromptCopied(true);
                window.setTimeout(() => setPricePromptCopied(false), 1500);
              }}
            >
              {pricePromptCopied ? "Copied" : "Copy OEM price research brief"}
            </button>
          </div>
          <div className="price-form-grid">
            <fieldset>
              <legend>Original model year</legend>
              <NumberField label="Base MSRP" value={inputs.originalBase} onChange={(value) => setInputs({ ...inputs, originalBase: value })} />
              <NumberField label="Verified factory options" value={inputs.originalOptions} onChange={(value) => setInputs({ ...inputs, originalOptions: value })} />
              <NumberField label="Destination charge" value={inputs.originalDestination} onChange={(value) => setInputs({ ...inputs, originalDestination: value })} />
            </fieldset>
            <fieldset>
              <legend>Current equivalent new</legend>
              <NumberField label="Base MSRP" value={inputs.currentBase} onChange={(value) => setInputs({ ...inputs, currentBase: value })} />
              <NumberField label="Factory options" value={inputs.currentOptions} onChange={(value) => setInputs({ ...inputs, currentOptions: value })} />
              <NumberField label="Destination charge" value={inputs.currentDestination} onChange={(value) => setInputs({ ...inputs, currentDestination: value })} />
            </fieldset>
            <fieldset>
              <legend>Out-the-door assumptions</legend>
              <NumberField label="Applicable incentives" value={inputs.incentives} onChange={(value) => setInputs({ ...inputs, incentives: value })} />
              <NumberField label="Tax rate %" value={inputs.taxRate} onChange={(value) => setInputs({ ...inputs, taxRate: value })} />
              <NumberField label="Title & registration" value={inputs.titleFees} onChange={(value) => setInputs({ ...inputs, titleFees: value })} />
              <NumberField label="Dealer documentation fee" value={inputs.docFee} onChange={(value) => setInputs({ ...inputs, docFee: value })} />
            </fieldset>
          </div>
          <button className="button primary" onClick={comparePrice}>Calculate price gap · $0</button>
          {comparison && (
            <div className="comparison-result">
              <Metric label="Current used price" value={money(comparison.usedPrice)} />
              <Metric label="Original configured MSRP" value={money(comparison.originalConfiguredMsrp)} hint={comparison.savingsVsOriginalPercent === undefined ? undefined : `${comparison.savingsVsOriginalPercent.toFixed(1)}% depreciation`} />
              <Metric label="Current equivalent MSRP" value={money(comparison.currentConfiguredMsrp)} hint={comparison.savingsVsCurrent === undefined ? undefined : `${money(comparison.savingsVsCurrent)} saved used`} />
              <Metric label="Estimated new OTD" value={money(comparison.estimatedOutTheDoor)} />
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function VehicleComparisonMatrix({
  listings,
  onSelect,
  onRemove,
}: {
  listings: VehicleListing[];
  onSelect: (listing: VehicleListing) => void;
  onRemove: (listing: VehicleListing) => void;
}) {
  const rows: Array<{
    label: string;
    render: (listing: VehicleListing) => string;
  }> = [
    { label: "Asking price", render: (listing) => money(listing.price) },
    { label: "Model year", render: (listing) => String(listing.year) },
    { label: "Trim", render: (listing) => listing.trim || "Pending" },
    { label: "Mileage", render: (listing) => `${number(listing.miles)} mi` },
    { label: "Known MSRP", render: (listing) => money(listing.msrp) },
    {
      label: "Retained value",
      render: (listing) =>
        listing.msrp
          ? `${((listing.price / listing.msrp) * 100).toFixed(1)}%`
          : "Pending",
    },
    { label: "Engine", render: (listing) => listing.engine || "Pending" },
    { label: "Drivetrain", render: (listing) => listing.drivetrain || "Pending" },
    {
      label: "Title / accident",
      render: (listing) =>
        `${listing.condition.titleStatus || "unknown"} / ${
          listing.condition.accidentReported === undefined
            ? "Unknown"
            : listing.condition.accidentReported
              ? "Reported"
              : "Not disclosed"
        }`,
    },
    {
      label: "Evidence completeness",
      render: (listing) => `${listing.evidenceCompleteness}%`,
    },
  ];

  return (
    <section className="comparison-matrix-card">
      <div className="section-toolbar">
        <div>
          <p className="eyebrow">SIDE-BY-SIDE</p>
          <h2>Compare up to four vehicles.</h2>
        </div>
        <small>Select a vehicle heading to change the valuation target.</small>
      </div>
      <div className="table-wrap">
        <table className="comparison-matrix">
          <thead>
            <tr>
              <th>Metric</th>
              {listings.map((listing) => (
                <th key={vehicleKey(listing)}>
                  <button onClick={() => onSelect(listing)}>
                    {listing.year} {listing.make} {listing.model}
                    <small>{listing.trim || "Trim pending"}</small>
                  </button>
                  <button
                    className="matrix-remove"
                    onClick={() => onRemove(listing)}
                    title="Remove from comparison"
                  >
                    ×
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <th>{row.label}</th>
                {listings.map((listing) => (
                  <td key={vehicleKey(listing)}>{row.render(listing)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function PaidEnrichmentPanel({
  listing,
  zip,
  localValuation,
}: {
  listing: VehicleListing;
  zip?: string;
  localValuation?: ValuationReport;
}) {
  const [estimate, setEstimate] = useState<CostEstimate>();
  const [pendingKind, setPendingKind] = useState<EnrichmentKind>();
  const [result, setResult] = useState<EnrichmentResponse>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const sourceDifference = valuationSourceDifference(
    localValuation?.marketMedian,
    result?.summary.predictedPrice,
  );

  const requestFor = (kind: EnrichmentKind) => ({
    kind,
    vin: listing.vin || "",
    miles: listing.miles,
    zip,
    dealerType: "independent" as const,
    certified: listing.condition.certified,
  });

  async function preview(kind: EnrichmentKind) {
    if (!listing.vin || listing.vin.length !== 17) {
      setError("This vehicle does not have a valid 17-character VIN. Demo VINs never trigger paid calls.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const previewResult = await api<{
        cached: boolean;
        estimate?: CostEstimate;
      }>("/api/enrichment/preview", {
        method: "POST",
        body: JSON.stringify(requestFor(kind)),
      });
      if (previewResult.cached) {
        await execute(kind);
      } else if (previewResult.estimate) {
        setPendingKind(kind);
        setEstimate(previewResult.estimate);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not preview the call cost.");
    } finally {
      setBusy(false);
    }
  }

  async function execute(kind: EnrichmentKind, costPreviewId?: string) {
    setBusy(true);
    try {
      setResult(
        await api<EnrichmentResponse>("/api/enrichment", {
          method: "POST",
          body: JSON.stringify({
            request: requestFor(kind),
            costPreviewId,
          }),
        }),
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "VIN verification failed.");
    } finally {
      setBusy(false);
    }
  }

  async function confirm() {
    if (!estimate || !pendingKind) return;
    await api(`/api/costs/${estimate.id}/confirm`, {
      method: "POST",
      body: JSON.stringify({ confirm: true }),
    });
    const kind = pendingKind;
    const id = estimate.id;
    setEstimate(undefined);
    setPendingKind(undefined);
    await execute(kind, id);
  }

  return (
    <section className="enrichment-card">
      <div className="section-toolbar">
        <div>
          <p className="eyebrow">OPTIONAL VIN VERIFICATION</p>
          <h2>Pay for stronger evidence only after shortlisting.</h2>
          <small>Use free evidence first. Make one focused call only when it changes the decision.</small>
        </div>
        <span className="vin-label">{listing.vin || "VIN unavailable"}</span>
      </div>
      {error && <div className="notice error">{error}</div>}
      <div className="enrichment-actions">
        <button onClick={() => preview("vin_history")} disabled={busy}>
          <strong>Listing history</strong><span>$0.006</span><small>Price changes and dealer trail</small>
        </button>
        <button onClick={() => preview("neovin")} disabled={busy}>
          <strong>Exact build</strong><span>$0.080</span><small>MSRP, options, and destination</small>
        </button>
        <button onClick={() => preview("price_premium")} disabled={busy}>
          <strong>External valuation</strong><span>$0.090</span><small>Predicted price and comparables</small>
        </button>
        <button onClick={() => preview("price_premium_plus")} disabled={busy}>
          <strong>Build + valuation</strong><span>$0.130</span><small>Most complete; avoids duplicate calls</small>
        </button>
      </div>
      {estimate && (
        <div className="inline-cost-confirm">
          <div>
            <strong>Maximum ${estimate.maximumCostUsd.toFixed(3)}</strong>
            <small>{estimate.purpose} · single-use · valid for 15 minutes</small>
          </div>
          <button className="button ghost" onClick={() => setEstimate(undefined)}>Cancel</button>
          <button className="button primary" onClick={confirm}>Confirm & verify</button>
        </div>
      )}
      {result && (
        <div className="enrichment-result">
          <Metric label="Predicted price" value={money(result.summary.predictedPrice)} />
          <Metric label="MSRP" value={money(result.summary.msrp || result.summary.baseMsrp)} />
          <Metric label="Factory options" value={money(result.summary.installedOptionsMsrp)} />
          <Metric
            label={result.kind === "vin_history" ? "History records" : "Comparables"}
            value={number(result.summary.recordCount ?? result.summary.comparableCount)}
            hint={result.cached ? "24-hour cache" : "Fresh result"}
          />
          <details>
            <summary>Inspect the raw response</summary>
            <pre>{JSON.stringify(result.data, null, 2)}</pre>
          </details>
          {sourceDifference?.conflict && (
            <div className="valuation-conflict">
              The external prediction differs from the local market median by{" "}
              {Math.abs(sourceDifference.differencePercent).toFixed(1)}%. Both
              estimates remain visible; they are not averaged. Check equipment,
              sample scope, and data date.
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <label>
      {label}
      <input type="number" min={0} value={value || ""} onChange={(event) => onChange(Number(event.target.value))} />
    </label>
  );
}

function ResearchView({ selected }: { selected?: VehicleListing }) {
  const [research, setResearch] = useState<NhtsaResearch>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const codexPrompt = selected
    ? `Use the used-car-research skill to research:
- Vehicle: ${selected.year} ${selected.make} ${selected.model} ${selected.trim || ""}
- Engine / drivetrain: ${selected.engine || "pending"} / ${selected.drivetrain || "pending"}
- VIN: ${selected.vin || "not provided"}

Search NHTSA, OEM recall / TSB / warranty material, established owner forums, Reddit, long-term owner videos, and professional repair sources. Cover:
1. Real long-term ownership strengths and weaknesses.
2. Officially documented issues, repeated owner reports, and isolated cases as separate categories.
3. Mechanical, electrical, body, and maintenance items to inspect.
4. Typical repair-cost ranges and preventive maintenance.
5. Model years, powertrains, or trims to which each conclusion does not apply.

For every conclusion, include the URL, access date, applicability, and A/B/C/D evidence grade. Call something a common issue only with official evidence or at least three independent reports across two domains. Do not infer failure rates without a sales denominator. Search forums selectively and summarize briefly; do not bulk-copy posts.`
    : "Select a vehicle from Inventory first.";

  async function load() {
    if (!selected) return;
    setBusy(true);
    setError("");
    try {
      const query = new URLSearchParams({
        year: String(selected.year),
        make: selected.make,
        model: selected.model,
      });
      setResearch(await api<NhtsaResearch>(`/api/nhtsa?${query}`));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "NHTSA lookup failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="view-stack">
      <section className="research-hero">
        <div>
          <p className="eyebrow">EVIDENCE BEFORE OPINION</p>
          <h2>{selected ? `${selected.year} ${selected.make} ${selected.model}` : "Select a vehicle from Inventory."}</h2>
          <p>Official recalls and complaints are free. Codex researches forums, videos, and owner reports with source links intact.</p>
        </div>
        <button className="button primary" onClick={load} disabled={!selected || busy}>
          {busy ? "Checking…" : "Check NHTSA · $0"}
        </button>
      </section>
      {error && <div className="notice error">{error}</div>}
      {research ? (
        <section className="research-grid">
          <div className="research-stat">
            <span>Official recalls</span>
            <strong>{research.recalls.length}</strong>
            <small>Current year, make, and model</small>
          </div>
          <div className="research-stat">
            <span>Owner complaints</span>
            <strong>{research.complaints.length}</strong>
            <small>Count is not a failure rate</small>
          </div>
          <div className="research-stat">
            <span>Source grade</span>
            <strong>A</strong>
            <small>Official NHTSA evidence</small>
          </div>
          <div className="research-results">
            <h3>Recall summary</h3>
            {research.recalls.length ? (
              research.recalls.slice(0, 5).map((item, index) => (
                <article key={index}>
                  <strong>{String(item.Component || item.component || `Recall ${index + 1}`)}</strong>
                  <p>{String(item.Summary || item.summary || "Open the NHTSA record for details.").slice(0, 260)}</p>
                </article>
              ))
            ) : (
              <p className="research-empty">
                No recalls returned for this year, make, and model. This is not a
                VIN-specific recall clearance.
              </p>
            )}
          </div>
        </section>
      ) : (
        <section className="evidence-ladder">
          {[
            ["A", "Official evidence", "NHTSA, TSBs, OEMs, and regulators"],
            ["B", "Authoritative sources", "Factory repair data, expert testing, established forums"],
            ["C", "Repeated owner reports", "At least three independent reports across two domains"],
            ["D", "Isolated case", "A lead only; never labeled a common issue"],
          ].map(([tier, title, text]) => (
            <div key={tier}><strong>{tier}</strong><h3>{title}</h3><p>{text}</p></div>
          ))}
        </section>
      )}
      <section className="source-policy">
        <h2>The ownership-research contract.</h2>
        <ul>
          <li>Every conclusion includes its URL, access date, applicable years / powertrain, and evidence grade.</li>
          <li>Recalls, service bulletins, design traits, repeated failures, and one-owner experiences stay separate.</li>
          <li>Forum research is targeted and briefly summarized. Posts are never bulk-scraped or copied.</li>
          <li>Complaint counts are not incident rates. No rate is calculated without a sales denominator.</li>
        </ul>
      </section>
      <section className="research-prompt-card">
        <div className="prompt-heading">
          <div>
            <p className="eyebrow">CODEX DEEP RESEARCH</p>
            <h2>Forum, ownership, and repair brief.</h2>
          </div>
          <span>No separate OpenAI API</span>
        </div>
        <pre>{codexPrompt}</pre>
        <button
          className="button primary"
          disabled={!selected}
          onClick={async () => {
            await navigator.clipboard.writeText(codexPrompt);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? "Copied" : "Copy brief for Codex"}
        </button>
      </section>
    </div>
  );
}

function ModsView({ selected }: { selected?: VehicleListing }) {
  const [state, setState] = useState(selected?.state || "CA");
  const [budget, setBudget] = useState(3000);
  const [goal, setGoal] = useState("Daily comfort, reliability, and sharper road handling");
  const [copied, setCopied] = useState(false);

  const prompt = selected
    ? `Use the used-car-research skill to build a modification plan for:
- Vehicle: ${selected.year} ${selected.make} ${selected.model} ${selected.trim || ""}
- Engine / drivetrain: ${selected.engine || "pending"} / ${selected.drivetrain || "pending"}
- VIN: ${selected.vin || "not provided"}
- State of use: ${state}
- Budget: USD ${budget}
- Goal: ${goal}

Provide OEM, premium aftermarket, and value aftermarket options. For each item include the exact part number, fitment evidence, price and date, benefit, downside, installation difficulty, and warranty impact. Flag professional installation and EPA / CARB / state-law risks for brakes, suspension, powertrain, ADAS, and emissions-related work. If fitment cannot be confirmed, write “unverified” and do not guess.`
    : "Select a vehicle from Inventory first.";

  return (
    <div className="view-stack">
      <section className="mods-hero">
        <div>
          <p className="eyebrow">FITMENT · SAFETY · LEGALITY</p>
          <h2>Lock the vehicle. Then choose the parts.</h2>
          <p>Codex handles the research without a separate OpenAI API. Fitment and street legality always require evidence.</p>
        </div>
      </section>
      <section className="mods-layout">
        <div className="mods-form">
          <h3>Build brief</h3>
          <label>Target vehicle<input value={selected ? `${selected.year} ${selected.make} ${selected.model} ${selected.trim || ""}` : "None selected"} readOnly /></label>
          <label>State of use<input value={state} onChange={(event) => setState(event.target.value.toUpperCase())} maxLength={2} /></label>
          <label>Budget / USD<input type="number" value={budget} onChange={(event) => setBudget(Number(event.target.value))} /></label>
          <label>Build goal<textarea value={goal} onChange={(event) => setGoal(event.target.value)} rows={4} /></label>
        </div>
        <div className="prompt-card">
          <div className="prompt-heading"><h3>Complete Codex brief</h3><span>No API fee</span></div>
          <pre>{prompt}</pre>
          <button
            className="button primary"
            disabled={!selected}
            onClick={async () => {
              await navigator.clipboard.writeText(prompt);
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            }}
          >
            {copied ? "Copied" : "Copy build brief"}
          </button>
        </div>
      </section>
      <section className="tier-grid">
        {[
          ["OEM", "Factory-first", "The clearest fitment and warranty path, usually at the highest price."],
          ["PREMIUM", "Premium aftermarket", "Requires manufacturer fitment documents, installation guidance, and long-term evidence."],
          ["VALUE", "Value aftermarket", "Lower price without relaxing safety or part-number verification."],
        ].map(([tag, title, text]) => (
          <div key={tag}><span>{tag}</span><h3>{title}</h3><p>{text}</p></div>
        ))}
      </section>
      <section className="risk-banner">
        <strong>Street-legal gate</strong>
        <p>Emissions defeat devices are never recommended for street use. Brakes, suspension, powertrain, and ADAS work should use a qualified shop.</p>
        <div>
          <a href="https://www.epa.gov/enforcement/aftermarket-defeat-devices-and-tampering-are-illegal-and-undermine-vehicle-emissions" target="_blank" rel="noreferrer">EPA guidance ↗</a>
          <a href="https://ww2.arb.ca.gov/applications/aftermarket-parts-database" target="_blank" rel="noreferrer">CARB EO database ↗</a>
        </div>
      </section>
    </div>
  );
}

function CostsView({
  keyConfigured,
  onKeyChanged,
}: {
  keyConfigured: boolean;
  onKeyChanged: (configured: boolean) => void;
}) {
  const [apiKey, setApiKey] = useState("");
  const [events, setEvents] = useState<CostEstimate[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    void api<CostEstimate[]>("/api/costs").then(setEvents).catch(() => undefined);
  }, []);

  async function saveKey() {
    setError("");
    try {
      await api("/api/settings/marketcheck", {
        method: "PUT",
        body: JSON.stringify({ apiKey }),
      });
      setApiKey("");
      onKeyChanged(true);
      setMessage("API key saved to macOS Keychain. It was not written to the project.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the API key.");
    }
  }

  async function deleteKey() {
    await api("/api/settings/marketcheck", { method: "DELETE" });
    onKeyChanged(false);
    setMessage("MarketCheck API key removed from macOS Keychain.");
  }

  const consumedCost = events
    .filter((event) => event.consumed)
    .reduce((sum, event) => sum + event.maximumCostUsd, 0);

  return (
    <div className="view-stack">
      <section className="cost-overview">
        <div>
          <p className="eyebrow">NO HIDDEN CALLS</p>
          <h2>See the cost before the call.</h2>
          <p>MarketCheck Free is $0/month plus data fees. Its 500 calls are a monthly quota, not 500 free data calls.</p>
        </div>
        <div className="cost-counter">
          <span>Locally recorded executed maximum</span>
          <strong>${consumedCost.toFixed(3)}</strong>
          <small>Your MarketCheck account is the billing authority</small>
        </div>
      </section>
      {(message || error) && <div className={error ? "notice error" : "notice"}>{error || message}</div>}
      <section className="settings-grid">
        <div className="key-card">
          <div className="key-status">
            <span className={keyConfigured ? "status-dot online" : "status-dot"} />
            <div><strong>{keyConfigured ? "API key configured" : "API key not configured"}</strong><small>Stored in macOS Keychain</small></div>
          </div>
          <label>
            MarketCheck API Key
            <input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder="Never displayed or written to logs" />
          </label>
          <div className="button-row">
            <button className="button primary" onClick={saveKey} disabled={apiKey.length < 8}>Save securely</button>
            {keyConfigured && <button className="button danger" onClick={deleteKey}>Delete key</button>}
          </div>
        </div>
        <div className="published-prices">
          <h3>Published price snapshot</h3>
          {[
            ["Dealer inventory", "$0.002", "Up to 50 per call"],
            ["Private party", "$0.010", "Separate endpoint"],
            ["Auction inventory", "$0.008", "Separate endpoint"],
            ["VIN History", "$0.006", "Listing-price history"],
            ["NeoVIN", "$0.080", "Equipment and MSRP"],
            ["Price Premium", "$0.090", "Prediction and comparables"],
            ["Premium Plus", "$0.130", "Build + value + comparables"],
          ].map(([name, price, note]) => <div key={name}><strong>{name}</strong><span>{price}</span><small>{note}</small></div>)}
          <a href="https://www.marketcheck.com/apis/pricing/" target="_blank" rel="noreferrer">Check current official pricing ↗</a>
        </div>
      </section>
      <section className="cost-log">
        <div className="section-toolbar"><div><p className="eyebrow">LOCAL AUDIT LOG</p><h2>Call history</h2></div></div>
        {!events.length ? (
          <EmptyState title="No calls recorded.">Demo inventory, sorting, valuation, and new-car calculations never add a paid call.</EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Time</th><th>Endpoint</th><th>Purpose</th><th>Maximum</th><th>Status</th></tr></thead>
              <tbody>{events.map((event) => (
                <tr key={event.id}>
                  <td>{new Date(event.createdAt).toLocaleString()}</td>
                  <td>{event.endpoint}</td>
                  <td>{event.purpose}</td>
                  <td>${event.maximumCostUsd.toFixed(3)}</td>
                  <td>{event.consumed ? "Executed" : event.confirmed ? "Confirmed" : "Not confirmed"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
