import type { LocalDatabase } from "./database";

export interface ExchangeRate {
  base: "USD";
  quote: "CNY";
  rate: number;
  source: "ECB";
  referenceDate: string;
  fetchedAt: string;
  note: string;
}

export interface NhtsaResearch {
  recalls: unknown[];
  complaints: unknown[];
  sourceUrls: string[];
  fetchedAt: string;
}

function parseEcbRate(xml: string, currency: string): number | undefined {
  const pattern = new RegExp(
    `currency=['"]${currency}['"]\\s+rate=['"]([0-9.]+)['"]`,
  );
  const match = xml.match(pattern);
  return match ? Number(match[1]) : undefined;
}

/**
 * Converts ECB's EUR-based USD and CNY rates into CNY per USD. The endpoint is
 * a daily reference-rate feed, so the result is deliberately not called live FX.
 */
export async function getUsdCnyRate(
  database: LocalDatabase,
): Promise<ExchangeRate> {
  const cacheKey = "external:ecb:usd-cny";
  const cached = database.getCache<ExchangeRate>(cacheKey);
  if (cached) return cached;

  const response = await fetch(
    "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml",
    { signal: AbortSignal.timeout(10_000) },
  );
  if (!response.ok) throw new Error(`ECB 汇率请求失败：${response.status}`);
  const xml = await response.text();
  const usdPerEur = parseEcbRate(xml, "USD");
  const cnyPerEur = parseEcbRate(xml, "CNY");
  const dateMatch = xml.match(/time=['"](\d{4}-\d{2}-\d{2})['"]/);
  if (!usdPerEur || !cnyPerEur || !dateMatch) {
    throw new Error("ECB 汇率响应缺少 USD、CNY 或日期");
  }
  const result: ExchangeRate = {
    base: "USD",
    quote: "CNY",
    rate: cnyPerEur / usdPerEur,
    source: "ECB",
    referenceDate: dateMatch[1],
    fetchedAt: new Date().toISOString(),
    note: "ECB 工作日参考汇率，非实时成交汇率。",
  };
  database.setCache(cacheKey, result);
  return result;
}

/**
 * Fetches public NHTSA recall and complaint summaries for one exact model year.
 * It is independent from MarketCheck and does not pass through the paid gate.
 */
export async function getNhtsaResearch(
  database: LocalDatabase,
  year: number,
  make: string,
  model: string,
): Promise<NhtsaResearch> {
  const normalized = `${year}:${make.trim().toLowerCase()}:${model.trim().toLowerCase()}`;
  const cacheKey = `external:nhtsa:${normalized}`;
  const cached = database.getCache<NhtsaResearch>(cacheKey);
  if (cached) return cached;

  const query = new URLSearchParams({
    modelYear: String(year),
    make,
    model,
  });
  const recallUrl = `https://api.nhtsa.gov/recalls/recallsByVehicle?${query}`;
  const complaintUrl = `https://api.nhtsa.gov/complaints/complaintsByVehicle?${query}`;
  const [recallResponse, complaintResponse] = await Promise.all([
    fetch(recallUrl, { signal: AbortSignal.timeout(15_000) }),
    fetch(complaintUrl, { signal: AbortSignal.timeout(15_000) }),
  ]);
  if (!recallResponse.ok || !complaintResponse.ok) {
    throw new Error(
      `NHTSA 请求失败：recalls ${recallResponse.status}, complaints ${complaintResponse.status}`,
    );
  }
  const recallPayload = (await recallResponse.json()) as {
    results?: unknown[];
  };
  const complaintPayload = (await complaintResponse.json()) as {
    results?: unknown[];
  };
  const result: NhtsaResearch = {
    recalls: recallPayload.results ?? [],
    complaints: complaintPayload.results ?? [],
    sourceUrls: [recallUrl, complaintUrl],
    fetchedAt: new Date().toISOString(),
  };
  database.setCache(cacheKey, result);
  return result;
}
