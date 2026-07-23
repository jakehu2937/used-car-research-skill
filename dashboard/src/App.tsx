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
  return value === undefined ? "待核实" : MONEY.format(value);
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
        setMessage(`已恢复本机保存的 ${stored.length} 条车源记录。`);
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
      setMessage("已载入演示数据，未产生任何外部调用。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "演示数据加载失败");
    } finally {
      setBusy(false);
    }
  }

  async function previewSearch(nextQuery: SearchQuery) {
    if (!keyConfigured) {
      setView("costs");
      setError("请先在“费用与设置”中保存 MarketCheck API Key，或使用演示数据。");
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
      setError(caught instanceof Error ? caught.message : "费用预览失败");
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
          ? "已使用24小时本地缓存，新增调用 0 次。"
          : `已加载第 ${result.page} 页，每页最多50条。`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "搜索失败");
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
      setError(caught instanceof Error ? caught.message : "费用确认失败");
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
        setError("横向对比最多选择4辆车，请先移除一辆。");
        return current;
      }
      return [...current, key];
    });
  }

  const navigation: Array<{ id: View; label: string; caption: string }> = [
    { id: "search", label: "搜车", caption: "聚合与筛选" },
    { id: "favorites", label: "收藏", caption: "持续跟踪" },
    { id: "compare", label: "估值", caption: "新车价与贬值" },
    { id: "research", label: "车型研究", caption: "召回、口碑、通病" },
    { id: "mods", label: "改装规划", caption: "合规与适配" },
    { id: "costs", label: "费用与设置", caption: "调用透明" },
  ];

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">CR</span>
          <div>
            <strong>车研所</strong>
            <small>USED CAR RESEARCH</small>
          </div>
        </div>
        <nav>
          {navigation.map((item) => (
            <button
              key={item.id}
              className={view === item.id ? "nav-item active" : "nav-item"}
              onClick={() => setView(item.id)}
            >
              <span>{item.label}</span>
              <small>{item.caption}</small>
            </button>
          ))}
        </nav>
        <div className="sidebar-status">
          <span className={keyConfigured ? "status-dot online" : "status-dot"} />
          <div>
            <strong>{keyConfigured ? "数据源已就绪" : "演示模式"}</strong>
            <small>{keyConfigured ? "MarketCheck Key 已存入钥匙串" : "未配置付费数据源"}</small>
          </div>
        </div>
        <div className="market-note">
          <span>V1</span>
          <p>美国全国市场</p>
          <small>中国适配层已预留，接入前需完成授权核验。</small>
        </div>
      </aside>

      <main>
        <header className="topbar">
          <div>
            <p className="eyebrow">LOCAL-FIRST · PRIVATE BY DESIGN</p>
            <h1>{navigation.find((item) => item.id === view)?.label}</h1>
          </div>
          <div className="topbar-actions">
            <div className="rate-pill">
              <span>USD / CNY</span>
              <strong>{exchange ? exchange.rate.toFixed(4) : "—"}</strong>
              <small>{exchange?.referenceDate || "ECB 每日参考"}</small>
            </div>
            <button className="saved-pill" onClick={() => setView("favorites")}>
              <span>收藏</span>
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
            <h2>确认本次外部调用</h2>
            <div className="cost-total">
              <span>最高预估费用</span>
              <strong>${costModal.maximumCostUsd.toFixed(3)}</strong>
            </div>
            <dl>
              <div><dt>接口</dt><dd>{costModal.endpoint}</dd></div>
              <div><dt>调用次数</dt><dd>{costModal.calls}</dd></div>
              <div><dt>公开单价</dt><dd>${costModal.unitCostUsd.toFixed(3)}</dd></div>
              <div><dt>用途</dt><dd>{costModal.purpose}</dd></div>
            </dl>
            <p className="fine-print">
              以你的 MarketCheck 合同为准。确认令牌仅限本请求、15分钟内、单次使用。
            </p>
            <div className="modal-actions">
              <button
                className="button ghost"
                onClick={() => {
                  setCostModal(undefined);
                  setPendingQuery(undefined);
                }}
              >
                取消
              </button>
              <button className="button primary" onClick={confirmCost} disabled={busy}>
                确认并调用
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
            <p className="eyebrow">UNITED STATES INVENTORY</p>
            <h2>找到真正值得看的那几辆</h2>
          </div>
          <button className="button ghost" onClick={onDemo} disabled={busy}>
            加载演示数据
          </button>
        </div>
        <div className="search-grid">
          <label>
            品牌
            <input value={query.make} onChange={(event) => set("make", event.target.value)} />
          </label>
          <label>
            车型
            <input value={query.model} onChange={(event) => set("model", event.target.value)} />
          </label>
          <label>
            ZIP Code
            <input value={query.zip ?? ""} onChange={(event) => set("zip", event.target.value)} />
          </label>
          <label>
            半径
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
            卖家
            <select
              value={query.sellerType}
              onChange={(event) =>
                set("sellerType", event.target.value as SearchQuery["sellerType"])
              }
            >
              <option value="dealer">经销商 · $0.002/次</option>
              <option value="private">私人卖家 · $0.010/次</option>
              <option value="auction">拍卖 · $0.008/次</option>
            </select>
          </label>
          <button className="button primary search-button" onClick={onSearch} disabled={busy}>
            {busy ? "处理中…" : "预览费用并搜索"}
          </button>
        </div>
        <details className="advanced">
          <summary>更多筛选：年款、价格、里程与配置</summary>
          <div className="advanced-grid">
            <RangeInput
              label="年款"
              value={query.years}
              onChange={(value) => set("years", value)}
            />
            <RangeInput
              label="价格 USD"
              value={query.price}
              onChange={(value) => set("price", value)}
            />
            <RangeInput
              label="里程 miles"
              value={query.miles}
              onChange={(value) => set("miles", value)}
            />
            <label>
              必须配置（逗号分隔）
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
              偏好配置（逗号分隔）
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
            <h2>{allListings.length ? `${allListings.length} 辆已加载` : "等待搜索"}</h2>
            <small>
              {allListings.length
                ? `当前已加载 ${allListings.length} 条中的本地筛选与排序；新增调用 0 次`
                : searchMeta?.loadedScopeLabel || "本地排序不会产生 API 调用"}
            </small>
          </div>
          <div className="sort-stack">
            <SortSelect label="第一排序" value={sort} onChange={setSort} />
            <SortSelect
              label="同值时再按"
              value={secondarySort}
              onChange={setSecondarySort}
            />
          </div>
        </div>

        {!listings.length ? (
          <EmptyState title="从一次低成本搜索开始">
            首次最多加载50条。也可以先用演示数据体验估值、贬值曲线和新车价对比。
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
                      <span>{listing.trim || "配置待核实"} · {number(listing.miles)} mi</span>
                      <small>{listing.city || "—"}, {listing.state || "—"} · {listing.sellerName || listing.sellerType}</small>
                    </div>
                    <div className="vehicle-price">
                      <strong>{money(listing.price)}</strong>
                      {listing.priceDrop ? <span>↓ {money(Math.abs(listing.priceDrop))}</span> : <span>暂无降价</span>}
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
                      title={comparing ? "移出横向对比" : "加入横向对比"}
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
                  再加载50条并预览费用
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
            <h2>回到原站交叉核对</h2>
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
  ["best", "综合匹配"],
  ["price-asc", "价格从低到高"],
  ["price-desc", "价格从高到低"],
  ["miles", "里程最低"],
  ["year", "年款最新"],
  ["distance", "距离最近"],
  ["days", "上架时间最短"],
  ["drop", "降价最多"],
  ["drop-percent", "降价比例最大"],
  ["configuration", "配置匹配度"],
  ["evidence", "资料完整度"],
  ["msrp-savings", "相对已知 MSRP 节省最多"],
  ["retained", "相对已知 MSRP 折价最大"],
  ["retained-high", "保值率最高"],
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
        <span>横向对比</span>
        <strong>{listings.length}/4</strong>
      </div>
      <div className="compare-chips">
        {listings.map((listing) => (
          <button key={vehicleKey(listing)} onClick={() => onRemove(listing)}>
            <span>{listing.year} {listing.make} {listing.model}</span>
            <small>{money(listing.price)} · 点击移除</small>
          </button>
        ))}
      </div>
      <button className="button ghost" onClick={onClear}>清空</button>
      <button className="button primary" onClick={onOpen}>查看对比</button>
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
          <h2>收藏与持续跟踪</h2>
          <p>收藏保存在本机 SQLite。再次搜到同一 VIN 时会继续记录挂牌价变化。</p>
        </div>
        <strong>{favorites.length} 辆</strong>
      </section>
      {!favorites.length ? (
        <EmptyState title="还没有收藏车辆">
          在搜车结果中点击星标。收藏数据只保存在本机，不会提交到 GitHub。
        </EmptyState>
      ) : (
        <section className="favorite-grid">
          {favorites.map((listing) => {
            const comparing = compareKeys.includes(vehicleKey(listing));
            return (
              <article key={vehicleKey(listing)} className="favorite-card">
                <div className="favorite-card-top">
                  <span>{listing.year}</span>
                  <button onClick={() => void onFavorite(listing)}>移除收藏</button>
                </div>
                <h3>{listing.make} {listing.model}</h3>
                <p>{listing.trim || "配置待核实"}</p>
                <strong>{money(listing.price)}</strong>
                <dl>
                  <div><dt>里程</dt><dd>{number(listing.miles)} mi</dd></div>
                  <div><dt>地区</dt><dd>{listing.city || "—"}, {listing.state || "—"}</dd></div>
                  <div><dt>在售</dt><dd>{number(listing.daysOnMarket)} 天</dd></div>
                  <div><dt>资料</dt><dd>{listing.evidenceCompleteness}%</dd></div>
                </dl>
                <div className="favorite-actions">
                  <button className="button ghost" onClick={() => onCompare(listing)}>
                    {comparing ? "移出对比" : "加入对比"}
                  </button>
                  <button className="button primary" onClick={() => onOpen(listing)}>
                    进入估值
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
          placeholder="最低"
          value={value?.[0] ?? ""}
          onChange={(event) => {
            const start = Number(event.target.value);
            onChange(event.target.value ? [start, value?.[1] ?? start] : undefined);
          }}
        />
        <span>—</span>
        <input
          type="number"
          placeholder="最高"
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
        <span className="evidence-badge">{listing.evidenceCompleteness}% 资料</span>
        <p>{listing.year} · {listing.bodyType || "Body type pending"}</p>
        <h2>{listing.make} {listing.model}</h2>
        <strong>{listing.trim || "配置待核实"}</strong>
      </div>
      <div className="detail-price">
        <span>挂牌价</span>
        <strong>{money(listing.price)}</strong>
        {listing.msrp && (
          <small>相对已知 MSRP 低 {Math.round((1 - listing.price / listing.msrp) * 100)}%</small>
        )}
      </div>
      <div className="detail-metrics">
        <Metric label="里程" value={`${number(listing.miles)} mi`} />
        <Metric label="距离" value={listing.distanceMiles !== undefined ? `${number(listing.distanceMiles)} mi` : "—"} />
        <Metric label="在售天数" value={number(listing.daysOnMarket)} />
        <Metric label="配置匹配" value={`${Math.round(configurationScore(listing, query))}%`} />
      </div>
      <dl className="spec-list">
        <div><dt>动力</dt><dd>{listing.engine || "待核实"}</dd></div>
        <div><dt>驱动</dt><dd>{listing.drivetrain || "待核实"}</dd></div>
        <div><dt>变速箱</dt><dd>{listing.transmission || "待核实"}</dd></div>
        <div><dt>产权</dt><dd>{listing.condition.titleStatus || "unknown"}</dd></div>
        <div><dt>事故</dt><dd>{listing.condition.accidentReported === undefined ? "未知" : listing.condition.accidentReported ? "有披露" : "未披露"}</dd></div>
      </dl>
      <div className="feature-tags">
        {listing.features.slice(0, 8).map((feature) => <span key={feature}>{feature}</span>)}
      </div>
      {listing.sourceUrl ? (
        <a className="button primary full" href={listing.sourceUrl} target="_blank" rel="noreferrer">
          查看原始车源 ↗
        </a>
      ) : (
        <p className="fine-print">演示数据没有外部车源链接。</p>
      )}
      <p className="fine-print">
        “事故未知”不等于无事故。购买前仍需历史报告、独立车检和产权核验。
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
      setError(caught instanceof Error ? caught.message : "估值失败");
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
        ? [{ name: "已确认原厂选装合计", price: options, installed: true }]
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
          "当年原厂配置价",
          inputs.originalBase,
          inputs.originalOptions,
          inputs.originalDestination,
          false,
        ),
        current: breakdown(
          "当前同等配置新车",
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
    return <EmptyState title="先加载一组车源">估值与曲线只使用当前已加载、可核验的车辆。</EmptyState>;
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
          <h2>市场估值与价格判断</h2>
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
        <button className="button primary" onClick={runValuation}>运行本地估值 · $0</button>
      </section>

      {selected && valuation && (
        <section className="valuation-grid">
          <div className="recommendation-card">
            <p className="eyebrow">ASSESSMENT</p>
            <span className={`confidence ${valuation.confidence}`}>{valuation.confidence}</span>
            <h2>{valuation.recommendation}</h2>
            <p>
              {valuation.priceDifference === undefined
                ? "当前样本不足，暂不形成价格结论。"
                : `挂牌价比可比车中位数${valuation.priceDifference > 0 ? "高" : "低"} ${money(Math.abs(valuation.priceDifference))}（${Math.abs(valuation.priceDifferencePercent ?? 0).toFixed(1)}%）`}
            </p>
            {valuation.warnings.map((warning) => <div className="warning" key={warning}>{warning}</div>)}
          </div>
          <div className="valuation-metrics">
            <Metric label="市场中位价" value={money(valuation.marketMedian)} hint={`${valuation.sampleSize} 辆有效可比车`} />
            <Metric label="合理区间 P25–P75" value={valuation.fairRange ? `${money(valuation.fairRange[0])} – ${money(valuation.fairRange[1])}` : "数据不足"} />
            <Metric label="市场百分位" value={valuation.marketPercentile === undefined ? "—" : `${valuation.marketPercentile.toFixed(0)}%`} />
            <Metric label="谈价参考" value={valuation.negotiationRange ? `${money(valuation.negotiationRange[0])} – ${money(valuation.negotiationRange[1])}` : "—"} />
          </div>
          <div className="drivers-card">
            <p className="eyebrow">PRICE DRIVERS</p>
            <h3>结论来自哪些差异</h3>
            <ol>{valuation.drivers.map((driver) => <li key={driver}>{driver}</li>)}</ol>
          </div>
        </section>
      )}

      {curve && (
        <section className="chart-card">
          <div className="section-toolbar">
            <div>
              <p className="eyebrow">CROSS-SECTIONAL ESTIMATE</p>
              <h2>车型估算贬值曲线</h2>
              <small>{curve.totalSampleSize} 个样本 · {curve.confidence} confidence</small>
            </div>
          </div>
          {curve.points.length ? (
            <div className="chart-wrap">
              <ResponsiveContainer width="100%" height={320}>
                <LineChart data={curve.points}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#dfe3dd" />
                  <XAxis dataKey="vehicleAge" unit="年" />
                  <YAxis tickFormatter={(value) => `$${Math.round(value / 1000)}k`} />
                  <Tooltip formatter={(value) => money(Number(value))} labelFormatter={(value) => `车龄 ${value} 年`} />
                  <Line type="monotone" dataKey="marketValue" name="当前市场中位价" stroke="#143f35" strokeWidth={3} dot={{ r: 5, fill: "#e57c3a" }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <EmptyState title="曲线样本不足">每个年款至少需要5辆车，缺失年份不会被补造。</EmptyState>
          )}
          <div className="note-list">{curve.notes.map((note) => <span key={note}>• {note}</span>)}</div>
        </section>
      )}

      {selected && (
        <section className="chart-card">
          <div className="section-toolbar">
            <div>
              <p className="eyebrow">LOCAL LISTING HISTORY</p>
              <h2>单车挂牌轨迹</h2>
              <small>
                {history.length
                  ? `${history.length} 个本地观测点 · 再次发现同一 VIN 时自动累计`
                  : "尚未保存该车的本地观测点"}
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
                    name="挂牌价"
                    stroke="#e57c3a"
                    strokeWidth={3}
                    dot={{ r: 5, fill: "#143f35" }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : history.length === 1 ? (
            <div className="history-first-point">
              <Metric
                label="首次本地观测"
                value={money(history[0].price)}
                hint={`${new Date(history[0].seenAt).toLocaleString()} · ${history[0].source}`}
              />
              <p>
                当前只有一个观测点，暂不连线。以后搜索再次发现同一 VIN
                时，会保留真实价格变化，不补造历史。
              </p>
            </div>
          ) : (
            <EmptyState title="尚无本地挂牌轨迹">
              从搜车结果保存该车后开始记录；付费 VIN History 仍需单独确认。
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
              <h2>当年新车价与当前同配新车价</h2>
              <p>免费证据优先。只有确认为实际安装的原厂选装才能计入。</p>
            </div>
            <button
              className="button ghost"
              onClick={async () => {
                const prompt = `请使用 used-car-research-skill 核验以下车辆的新车价格：
- 车辆：${selected.year} ${selected.make} ${selected.model} ${selected.trim || ""}
- 动力/驱动：${selected.engine || "待核实"} / ${selected.drivetrain || "待核实"}
- VIN：${selected.vin || "未提供"}
- 购车 ZIP/州：${zip || selected.state || "待提供"}

请先免费查找 VIN 对应 OEM/经销商原始窗贴、OEM 历史价目表和官方配置目录；分别列出基础 MSRP、实际安装的原厂选装、目的地费及配置后 MSRP。不要把“可选配置”推断为“已安装配置”。

再映射当前同级、同动力和必要配置的新车，使用 OEM 官方 Build & Price 或官方库存，列出当前基础 MSRP、选装、目的地费、适用优惠及估算落地价。税费与经销商费用必须分列并注明州和日期。

如免费证据仍不足，请先给出缺失项和价格区间，再说明 NeoVIN（约 $0.08）或 Premium Plus（约 $0.13）哪一种调用更省，并等待我确认费用。`;
                await navigator.clipboard.writeText(prompt);
                setPricePromptCopied(true);
                window.setTimeout(() => setPricePromptCopied(false), 1500);
              }}
            >
              {pricePromptCopied ? "已复制" : "复制 OEM 价格研究任务"}
            </button>
          </div>
          <div className="price-form-grid">
            <fieldset>
              <legend>该车当年</legend>
              <NumberField label="基础 MSRP" value={inputs.originalBase} onChange={(value) => setInputs({ ...inputs, originalBase: value })} />
              <NumberField label="已确认原厂选装" value={inputs.originalOptions} onChange={(value) => setInputs({ ...inputs, originalOptions: value })} />
              <NumberField label="目的地费" value={inputs.originalDestination} onChange={(value) => setInputs({ ...inputs, originalDestination: value })} />
            </fieldset>
            <fieldset>
              <legend>当前同等配置新车</legend>
              <NumberField label="基础 MSRP" value={inputs.currentBase} onChange={(value) => setInputs({ ...inputs, currentBase: value })} />
              <NumberField label="原厂选装" value={inputs.currentOptions} onChange={(value) => setInputs({ ...inputs, currentOptions: value })} />
              <NumberField label="目的地费" value={inputs.currentDestination} onChange={(value) => setInputs({ ...inputs, currentDestination: value })} />
            </fieldset>
            <fieldset>
              <legend>落地价假设</legend>
              <NumberField label="适用优惠" value={inputs.incentives} onChange={(value) => setInputs({ ...inputs, incentives: value })} />
              <NumberField label="税率 %" value={inputs.taxRate} onChange={(value) => setInputs({ ...inputs, taxRate: value })} />
              <NumberField label="牌照及登记" value={inputs.titleFees} onChange={(value) => setInputs({ ...inputs, titleFees: value })} />
              <NumberField label="经销商文件费" value={inputs.docFee} onChange={(value) => setInputs({ ...inputs, docFee: value })} />
            </fieldset>
          </div>
          <button className="button primary" onClick={comparePrice}>计算价格差 · $0</button>
          {comparison && (
            <div className="comparison-result">
              <Metric label="当前二手价" value={money(comparison.usedPrice)} />
              <Metric label="当年配置后 MSRP" value={money(comparison.originalConfiguredMsrp)} hint={comparison.savingsVsOriginalPercent === undefined ? undefined : `已折价 ${comparison.savingsVsOriginalPercent.toFixed(1)}%`} />
              <Metric label="当前同配新车 MSRP" value={money(comparison.currentConfiguredMsrp)} hint={comparison.savingsVsCurrent === undefined ? undefined : `二手节省 ${money(comparison.savingsVsCurrent)}`} />
              <Metric label="估算新车落地价" value={money(comparison.estimatedOutTheDoor)} />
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
    { label: "挂牌价", render: (listing) => money(listing.price) },
    { label: "年款", render: (listing) => String(listing.year) },
    { label: "配置", render: (listing) => listing.trim || "待核实" },
    { label: "里程", render: (listing) => `${number(listing.miles)} mi` },
    { label: "已知 MSRP", render: (listing) => money(listing.msrp) },
    {
      label: "保值率",
      render: (listing) =>
        listing.msrp
          ? `${((listing.price / listing.msrp) * 100).toFixed(1)}%`
          : "待核实",
    },
    { label: "动力", render: (listing) => listing.engine || "待核实" },
    { label: "驱动", render: (listing) => listing.drivetrain || "待核实" },
    {
      label: "产权/事故",
      render: (listing) =>
        `${listing.condition.titleStatus || "unknown"} / ${
          listing.condition.accidentReported === undefined
            ? "事故未知"
            : listing.condition.accidentReported
              ? "有披露"
              : "未披露"
        }`,
    },
    {
      label: "资料完整度",
      render: (listing) => `${listing.evidenceCompleteness}%`,
    },
  ];

  return (
    <section className="comparison-matrix-card">
      <div className="section-toolbar">
        <div>
          <p className="eyebrow">SIDE-BY-SIDE</p>
          <h2>最多4辆车横向对比</h2>
        </div>
        <small>点击车辆标题可切换下方估值目标</small>
      </div>
      <div className="table-wrap">
        <table className="comparison-matrix">
          <thead>
            <tr>
              <th>指标</th>
              {listings.map((listing) => (
                <th key={vehicleKey(listing)}>
                  <button onClick={() => onSelect(listing)}>
                    {listing.year} {listing.make} {listing.model}
                    <small>{listing.trim || "配置待核实"}</small>
                  </button>
                  <button
                    className="matrix-remove"
                    onClick={() => onRemove(listing)}
                    title="移出对比"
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
      setError("该车没有可用于付费核验的17位 VIN。演示 VIN 不会触发调用。");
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
      setError(caught instanceof Error ? caught.message : "费用预览失败");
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
      setError(caught instanceof Error ? caught.message : "VIN 核验失败");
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
          <h2>入围后再付费核验</h2>
          <small>先用免费资料；只有需要更强证据时再调用一次。</small>
        </div>
        <span className="vin-label">{listing.vin || "VIN unavailable"}</span>
      </div>
      {error && <div className="notice error">{error}</div>}
      <div className="enrichment-actions">
        <button onClick={() => preview("vin_history")} disabled={busy}>
          <strong>挂牌历史</strong><span>$0.006</span><small>价格变化与经销商轨迹</small>
        </button>
        <button onClick={() => preview("neovin")} disabled={busy}>
          <strong>精确配置</strong><span>$0.080</span><small>MSRP、选装与目的地费</small>
        </button>
        <button onClick={() => preview("price_premium")} disabled={busy}>
          <strong>第三方估值</strong><span>$0.090</span><small>预测价与可比车</small>
        </button>
        <button onClick={() => preview("price_premium_plus")} disabled={busy}>
          <strong>配置 + 估值</strong><span>$0.130</span><small>避免重复调用，最完整</small>
        </button>
      </div>
      {estimate && (
        <div className="inline-cost-confirm">
          <div>
            <strong>最高费用 ${estimate.maximumCostUsd.toFixed(3)}</strong>
            <small>{estimate.purpose} · 单次、15分钟有效</small>
          </div>
          <button className="button ghost" onClick={() => setEstimate(undefined)}>取消</button>
          <button className="button primary" onClick={confirm}>确认并核验</button>
        </div>
      )}
      {result && (
        <div className="enrichment-result">
          <Metric label="预测价" value={money(result.summary.predictedPrice)} />
          <Metric label="MSRP" value={money(result.summary.msrp || result.summary.baseMsrp)} />
          <Metric label="原厂选装" value={money(result.summary.installedOptionsMsrp)} />
          <Metric
            label={result.kind === "vin_history" ? "历史记录" : "可比车"}
            value={number(result.summary.recordCount ?? result.summary.comparableCount)}
            hint={result.cached ? "24小时缓存" : "本次新结果"}
          />
          <details>
            <summary>查看原始返回，便于审计</summary>
            <pre>{JSON.stringify(result.data, null, 2)}</pre>
          </details>
          {sourceDifference?.conflict && (
            <div className="valuation-conflict">
              第三方预测价与本地市场中位价相差{" "}
              {Math.abs(sourceDifference.differencePercent).toFixed(1)}%。
              两个结果并列保留，不自动取平均；请核对配置、样本范围和数据日期。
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
    ? `请使用 used-car-research-skill 研究以下车型：
- 车辆：${selected.year} ${selected.make} ${selected.model} ${selected.trim || ""}
- 动力/驱动：${selected.engine || "待核实"} / ${selected.drivetrain || "待核实"}
- VIN：${selected.vin || "未提供"}

请定向检索 NHTSA、OEM 召回/TSB/保修资料、成熟车型论坛、Reddit、长期车主视频和专业维修资料，回答：
1. 真实长期使用感受与优缺点；
2. 官方已知问题、重复车主报告和单一个案分别有哪些；
3. 建议重点检查的机械、电气、车身和保养项目；
4. 常见维修费用区间和预防性维护建议；
5. 哪些年款、动力或配置不适用这些结论。

每条结论附 URL、访问日期、适用范围和 A/B/C/D 证据等级。只有官方证据，或至少3条独立报告且覆盖2个域名时，才能称为“通病”。投诉数量没有销量分母时不要计算故障率。论坛只做定向检索和短摘要，不批量抓取。`
    : "请先在搜车页选择车辆。";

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
      setError(caught instanceof Error ? caught.message : "NHTSA 查询失败");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="view-stack">
      <section className="research-hero">
        <div>
          <p className="eyebrow">EVIDENCE BEFORE OPINION</p>
          <h2>{selected ? `${selected.year} ${selected.make} ${selected.model}` : "先在搜车页选择车型"}</h2>
          <p>官方召回与投诉免费查询。论坛、视频和车主报告由 Codex 定向研究，并保留出处。</p>
        </div>
        <button className="button primary" onClick={load} disabled={!selected || busy}>
          {busy ? "查询中…" : "查询 NHTSA · $0"}
        </button>
      </section>
      {error && <div className="notice error">{error}</div>}
      {research ? (
        <section className="research-grid">
          <div className="research-stat">
            <span>官方召回</span>
            <strong>{research.recalls.length}</strong>
            <small>按当前年款、品牌、车型</small>
          </div>
          <div className="research-stat">
            <span>车主投诉</span>
            <strong>{research.complaints.length}</strong>
            <small>数量不等于故障率</small>
          </div>
          <div className="research-stat">
            <span>数据来源</span>
            <strong>A</strong>
            <small>NHTSA 官方证据等级</small>
          </div>
          <div className="research-results">
            <h3>召回摘要</h3>
            {research.recalls.slice(0, 5).map((item, index) => (
              <article key={index}>
                <strong>{String(item.Component || item.component || `Recall ${index + 1}`)}</strong>
                <p>{String(item.Summary || item.summary || "请打开 NHTSA 原文核对。").slice(0, 260)}</p>
              </article>
            ))}
          </div>
        </section>
      ) : (
        <section className="evidence-ladder">
          {[
            ["A", "官方证据", "NHTSA、TSB、OEM、监管机构"],
            ["B", "权威资料", "原厂维修资料、专业测试、成熟论坛"],
            ["C", "重复车主报告", "至少3条独立报告且覆盖2个域名"],
            ["D", "单一个案", "只作为线索，不命名为通病"],
          ].map(([tier, title, text]) => (
            <div key={tier}><strong>{tier}</strong><h3>{title}</h3><p>{text}</p></div>
          ))}
        </section>
      )}
      <section className="source-policy">
        <h2>车型研究输出合同</h2>
        <ul>
          <li>每项结论附 URL、访问时间、适用年款/动力和证据等级。</li>
          <li>区分召回、技术通告、设计特点、重复故障和单一车主体验。</li>
          <li>论坛仅做定向检索和短摘要，不批量抓取或复制正文。</li>
          <li>投诉数量不等于发生率；缺少销量分母时不会计算故障率。</li>
        </ul>
      </section>
      <section className="research-prompt-card">
        <div className="prompt-heading">
          <div>
            <p className="eyebrow">CODEX DEEP RESEARCH</p>
            <h2>论坛、口碑与维修研究任务</h2>
          </div>
          <span>不接入 OpenAI API</span>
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
          {copied ? "已复制" : "复制并交给 Codex"}
        </button>
      </section>
    </div>
  );
}

function ModsView({ selected }: { selected?: VehicleListing }) {
  const [state, setState] = useState(selected?.state || "CA");
  const [budget, setBudget] = useState(3000);
  const [goal, setGoal] = useState("日常舒适、可靠性与轻度操控提升");
  const [copied, setCopied] = useState(false);

  const prompt = selected
    ? `请使用 used-car-research-skill 为以下车辆制定改装方案：
- 车辆：${selected.year} ${selected.make} ${selected.model} ${selected.trim || ""}
- 动力/驱动：${selected.engine || "待确认"} / ${selected.drivetrain || "待确认"}
- VIN：${selected.vin || "未提供"}
- 使用州：${state}
- 预算：USD ${budget}
- 目标：${goal}

要求：分别提供 OEM、优质副厂、性价比副厂；每项包含准确零件号、适配证据、价格与日期、收益、缺点、安装难度、保修影响。制动、悬挂、动力、ADAS 和排放相关项目必须标注专业安装及 EPA/CARB/州法规风险。无法确认适配时写“未验证”，不要猜测。`
    : "请先在搜车页选择车辆。";

  return (
    <div className="view-stack">
      <section className="mods-hero">
        <div>
          <p className="eyebrow">FITMENT · SAFETY · LEGALITY</p>
          <h2>先锁定车辆，再讨论零件</h2>
          <p>改装研究由 Codex 完成，不接入额外 OpenAI API。所有适配和道路合法性均需证据。</p>
        </div>
      </section>
      <section className="mods-layout">
        <div className="mods-form">
          <h3>方案输入</h3>
          <label>目标车辆<input value={selected ? `${selected.year} ${selected.make} ${selected.model} ${selected.trim || ""}` : "未选择"} readOnly /></label>
          <label>使用州<input value={state} onChange={(event) => setState(event.target.value.toUpperCase())} maxLength={2} /></label>
          <label>预算 USD<input type="number" value={budget} onChange={(event) => setBudget(Number(event.target.value))} /></label>
          <label>改装目标<textarea value={goal} onChange={(event) => setGoal(event.target.value)} rows={4} /></label>
        </div>
        <div className="prompt-card">
          <div className="prompt-heading"><h3>交给 Codex 的完整任务</h3><span>无 API 费用</span></div>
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
            {copied ? "已复制" : "复制研究任务"}
          </button>
        </div>
      </section>
      <section className="tier-grid">
        {[
          ["OEM", "原厂优先", "适配与保修路径最清晰，通常价格最高。"],
          ["PREMIUM", "优质副厂", "要求厂商适配文档、安装说明和长期口碑。"],
          ["VALUE", "性价比副厂", "价格更低，但不会放松安全和零件号核验。"],
        ].map(([tag, title, text]) => (
          <div key={tag}><span>{tag}</span><h3>{title}</h3><p>{text}</p></div>
        ))}
      </section>
      <section className="risk-banner">
        <strong>道路合规门禁</strong>
        <p>排放绕过件不作为道路方案推荐；制动、悬挂、动力、ADAS 等安全关键项目建议专业店施工。</p>
        <div>
          <a href="https://www.epa.gov/enforcement/aftermarket-defeat-devices-and-tampering-are-illegal-and-undermine-vehicle-emissions" target="_blank" rel="noreferrer">EPA 指引 ↗</a>
          <a href="https://ww2.arb.ca.gov/applications/aftermarket-parts-database" target="_blank" rel="noreferrer">CARB EO 数据库 ↗</a>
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
      setMessage("API Key 已保存到 macOS Keychain，未写入项目文件。");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "保存失败");
    }
  }

  async function deleteKey() {
    await api("/api/settings/marketcheck", { method: "DELETE" });
    onKeyChanged(false);
    setMessage("MarketCheck API Key 已从 macOS Keychain 删除。");
  }

  const consumedCost = events
    .filter((event) => event.consumed)
    .reduce((sum, event) => sum + event.maximumCostUsd, 0);

  return (
    <div className="view-stack">
      <section className="cost-overview">
        <div>
          <p className="eyebrow">NO HIDDEN CALLS</p>
          <h2>每一分钱，在调用前看见</h2>
          <p>Free 套餐是月费 $0 加数据费；500次是调用额度，并不代表500次免费。</p>
        </div>
        <div className="cost-counter">
          <span>本地记录的已执行费用上限</span>
          <strong>${consumedCost.toFixed(3)}</strong>
          <small>最终账单以 MarketCheck 账户为准</small>
        </div>
      </section>
      {(message || error) && <div className={error ? "notice error" : "notice"}>{error || message}</div>}
      <section className="settings-grid">
        <div className="key-card">
          <div className="key-status">
            <span className={keyConfigured ? "status-dot online" : "status-dot"} />
            <div><strong>{keyConfigured ? "API Key 已配置" : "API Key 未配置"}</strong><small>保存在 macOS Keychain</small></div>
          </div>
          <label>
            MarketCheck API Key
            <input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder="不会显示或写入日志" />
          </label>
          <div className="button-row">
            <button className="button primary" onClick={saveKey} disabled={apiKey.length < 8}>安全保存</button>
            {keyConfigured && <button className="button danger" onClick={deleteKey}>删除 Key</button>}
          </div>
        </div>
        <div className="published-prices">
          <h3>公开单价快照</h3>
          {[
            ["经销商库存", "$0.002", "最多50条/次"],
            ["私人卖家", "$0.010", "独立端点"],
            ["拍卖库存", "$0.008", "独立端点"],
            ["VIN History", "$0.006", "单车挂牌轨迹"],
            ["NeoVIN", "$0.080", "配置与 MSRP"],
            ["Price Premium", "$0.090", "预测价与可比车"],
            ["Premium Plus", "$0.130", "配置 + 估值 + 可比车"],
          ].map(([name, price, note]) => <div key={name}><strong>{name}</strong><span>{price}</span><small>{note}</small></div>)}
          <a href="https://www.marketcheck.com/apis/pricing/" target="_blank" rel="noreferrer">核对最新官方价格 ↗</a>
        </div>
      </section>
      <section className="cost-log">
        <div className="section-toolbar"><div><p className="eyebrow">LOCAL AUDIT LOG</p><h2>调用记录</h2></div></div>
        {!events.length ? (
          <EmptyState title="尚无调用">演示数据、排序、估值和新车价计算均不会增加记录。</EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>时间</th><th>接口</th><th>用途</th><th>费用上限</th><th>状态</th></tr></thead>
              <tbody>{events.map((event) => (
                <tr key={event.id}>
                  <td>{new Date(event.createdAt).toLocaleString()}</td>
                  <td>{event.endpoint}</td>
                  <td>{event.purpose}</td>
                  <td>${event.maximumCostUsd.toFixed(3)}</td>
                  <td>{event.consumed ? "已执行" : event.confirmed ? "已确认" : "未确认"}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
