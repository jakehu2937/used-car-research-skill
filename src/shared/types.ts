export type Market = "US" | "CN";
export type Currency = "USD" | "CNY";
export type SellerType = "dealer" | "private" | "auction" | "unknown";
export type Confidence = "high" | "medium" | "low" | "insufficient";
export type EvidenceTier = "A" | "B" | "C" | "D";

export interface SearchQuery {
  market: Market;
  sellerType: SellerType;
  make: string;
  model: string;
  years?: [number, number];
  price?: [number, number];
  miles?: [number, number];
  zip?: string;
  radiusMiles?: number;
  requiredFeatures?: string[];
  preferredFeatures?: string[];
  page: number;
}

export interface ConditionEvidence {
  titleStatus?: "clean" | "salvage" | "rebuilt" | "flood" | "lemon" | "unknown";
  accidentReported?: boolean;
  ownerCount?: number;
  certified?: boolean;
  serviceRecords?: boolean;
}

export interface VehicleListing {
  id: string;
  vin?: string;
  market: Market;
  currency: Currency;
  source: string;
  sourceUrl?: string;
  heading: string;
  make: string;
  model: string;
  year: number;
  trim?: string;
  bodyType?: string;
  engine?: string;
  drivetrain?: string;
  transmission?: string;
  fuelType?: string;
  price: number;
  miles: number;
  msrp?: number;
  distanceMiles?: number;
  daysOnMarket?: number;
  priceDrop?: number;
  firstSeenAt?: string;
  lastSeenAt?: string;
  sellerType: SellerType;
  sellerName?: string;
  city?: string;
  state?: string;
  features: string[];
  condition: ConditionEvidence;
  photoUrl?: string;
  evidenceCompleteness: number;
}

export interface FactoryOption {
  name: string;
  price: number;
  partNumber?: string;
  installed: boolean;
  evidenceUrl?: string;
}

export interface NewPriceBreakdown {
  label: string;
  baseMsrp?: number;
  factoryOptions: FactoryOption[];
  destinationFee?: number;
  dealerAccessories?: number;
  marketAdjustment?: number;
  incentives?: number;
  taxRate?: number;
  titleAndRegistration?: number;
  dealerDocFee?: number;
  evidenceLevel: "exact-window-sticker" | "decoded" | "official-estimate" | "unknown";
  evidenceUrls: string[];
}

export interface PriceComparison {
  usedPrice: number;
  originalConfiguredMsrp?: number;
  currentConfiguredMsrp?: number;
  estimatedOutTheDoor?: number;
  savingsVsOriginal?: number;
  savingsVsOriginalPercent?: number;
  savingsVsCurrent?: number;
  savingsVsCurrentPercent?: number;
  formulaNotes: string[];
}

export interface ComparableVehicle {
  listing: VehicleListing;
  tier: 1 | 2 | 3;
  similarity: number;
  weight: number;
  conditionCoverage: number;
  differences: string[];
}

export type ValuationRecommendation =
  | "Prioritize verification"
  | "Fairly priced"
  | "Negotiation opportunity"
  | "Overpriced"
  | "Insufficient data";

export interface ValuationReport {
  targetId: string;
  sampleSize: number;
  excludedOutliers: number;
  marketMedian?: number;
  fairRange?: [number, number];
  marketPercentile?: number;
  priceDifference?: number;
  priceDifferencePercent?: number;
  confidence: Confidence;
  recommendation: ValuationRecommendation;
  negotiationRange?: [number, number];
  drivers: string[];
  warnings: string[];
  comparables: ComparableVehicle[];
}

export interface DepreciationPoint {
  modelYear: number;
  vehicleAge: number;
  marketValue: number;
  originalMsrp?: number;
  retainedValuePercent?: number;
  sampleSize: number;
  method: "cross-sectional-estimate";
}

export interface DepreciationCurve {
  points: DepreciationPoint[];
  totalSampleSize: number;
  confidence: Confidence;
  notes: string[];
}

export interface Evidence {
  id: string;
  title: string;
  url: string;
  sourceDomain: string;
  accessedAt: string;
  applicableVehicle: string;
  tier: EvidenceTier;
  summary: string;
}

export type CostEndpoint =
  | "inventory"
  | "vin_history"
  | "neovin"
  | "price_base"
  | "price_premium"
  | "price_premium_plus"
  | "private_party"
  | "auction"
  | "oem_incentives";

export interface CostEstimate {
  id: string;
  provider: "MarketCheck";
  endpoint: CostEndpoint;
  calls: number;
  unitCostUsd: number;
  maximumCostUsd: number;
  purpose: string;
  fingerprint: string;
  confirmed: boolean;
  consumed: boolean;
  createdAt: string;
}

export interface SearchResponse {
  listings: VehicleListing[];
  numFound: number;
  page: number;
  pageSize: 50;
  cached: boolean;
  loadedScopeLabel: string;
  sourceLaunchers: Array<{ name: string; url: string; note: string }>;
}
