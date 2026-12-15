// Location-level market metrics: rental yield, price spread, demographics, infrastructure
// signals and flood-risk share.
import { fetchApi, fetchApiPost, toQueryParams, type ApiResponse } from "./http.js";
import type { LocationRef, Percentiles, TxWindow } from "./transactions.js";

// Nested response envelope. Shallow grouping: location / metric / currency / segment / result /
// inputs / distribution / assumptions / quality. Units explicit (top-level currency + _per_m2),
// dates full ISO, floats rounded.
export interface RentalYieldResponse {
  location: LocationRef;
  metric: "indicative_gross_rental_yield";
  currency: "PLN";
  segment: {
    market_type: "primary" | "secondary" | "all";
    property_type: "apartment";
    area_bucket: string | null; // m² range; null = whole stock
  };
  result: {
    gross_yield_pct: number | null;
    calculation_method: "ratio_of_market_medians";
    matched_observations: false;
  };
  inputs: {
    rent: {
      median_monthly_asking_per_m2: number | null;
      annualized_per_m2: number | null;
      sample_n: number | null;
      snapshot_date: string | null; // active-offer snapshot (a point in time, NOT a window)
    };
    transaction: {
      median_price_per_m2: number | null;
      sample_n: number | null;
      window: TxWindow;
    };
  };
  distribution: {
    asking_rent_monthly_per_m2: Percentiles;
    transaction_price_per_m2: Percentiles;
  };
  assumptions: {
    vacancy_included: false;
    tax_included: false;
    maintenance_included: false;
    transaction_costs_included: false;
  };
  quality: {
    coverage: "full" | "low_sample" | "no_rental_data" | "suppressed" | "data_stale";
    confidence: "high" | "low";
    as_of: string | null;
    stale: boolean;
    notes: string[];
  };
}

export interface RentalYieldLocation {
  location: string;
  county_code: string;
  voivodeship: string;
  type: "city" | "county";
  rent_sample_n: number;
  confidence: "high" | "low";
}

export interface RentalYieldLocationsResponse {
  data: RentalYieldLocation[];
  meta: { total: number; snapshot_date: string | null };
}

// ── Price spread ────────────────────────────────────────

// Mirrors RentalYieldResponse. Differences: metric, result.spread_pct (MAY be negative),
// inputs.asking (sale, not /month), NO assumptions block (the time-basis caveat lives in quality.notes).
export interface PriceSpreadResponse {
  location: LocationRef;
  metric: "asking_to_transaction_price_spread";
  currency: "PLN";
  segment: {
    market_type: "primary" | "secondary" | "all";
    property_type: "apartment";
    area_bucket: string | null;
  };
  result: {
    spread_pct: number | null;
    calculation_method: "relative_difference_of_market_medians";
    matched_observations: false;
  };
  inputs: {
    asking: {
      median_price_per_m2: number | null;
      sample_n: number | null;
      snapshot_date: string | null;
      window?: TxWindow;
    };
    transaction: {
      median_price_per_m2: number | null;
      sample_n: number | null;
      window: TxWindow;
    };
  };
  distribution: {
    asking_sale_per_m2: Percentiles;
    transaction_price_per_m2: Percentiles;
  };
  quality: {
    coverage: "full" | "low_sample" | "no_asking_data" | "suppressed" | "data_stale";
    confidence: "high" | "low";
    as_of: string | null;
    stale: boolean;
    notes: string[];
  };
}

export interface PriceSpreadLocation {
  location: string;
  county_code: string;
  voivodeship: string;
  type: "city" | "county";
  asking_sample_n: number;
  confidence: "high" | "low";
}

export interface PriceSpreadLocationsResponse {
  data: PriceSpreadLocation[];
  meta: { total: number; snapshot_date: string | null };
}

// ── Demographics (GUS BDL) ──────────────────────────────────────────

// One indicator series. values is a year-keyed map (single entry for latest-year queries, multiple
// for yearFrom/yearTo time series). variable_id is null for derived metrics.
export interface DemographicsIndicator {
  name: string;
  unit: string;
  variable_id: number | null;
  category: string;
  level: string;
  values: Record<string, number>;
  note?: string;
  derived?: boolean;
  snapshot?: boolean;
  snapshot_note?: string;
}

export interface DemographicsResponse {
  location: {
    name: string | null;
    country_code: "PL";
    location_type: "city" | "county" | "municipality" | "voivodeship";
    teryt: string;
    level: string;
    // Parent administrative units; optional. Possible keys: powiat, podregion, wojewodztwo.
    hierarchy?: Record<string, { teryt: string | null; name: string }>;
  };
  coverage: "full" | "no_data";
  indicators: Record<string, DemographicsIndicator>;
  meta: {
    variables_count: number;
    categories: string[];
    levels_included: string[];
    data_source: string;
    as_of: string | null;
  };
  demo?: boolean;
}

export function getDemographics(
  params: { location?: string; teryt?: string; year?: number; yearFrom?: number; yearTo?: number; category?: string },
  apiKey?: string,
): Promise<ApiResponse<DemographicsResponse>> {
  return fetchApi("/api/v1/demographics", toQueryParams({
    location: params.location,
    teryt: params.teryt,
    year: params.year,
    yearFrom: params.yearFrom,
    yearTo: params.yearTo,
    category: params.category,
  }), apiKey);
}

// ── Infrastructure signals ──────────────────────────────────────────

export interface InfraTender {
  title: string;
  category: string;
  notice_type: string;
  published_at: string;
  value_pln: number | null;
  value_kind: string | null;
  /** "high" only when the contracting authority is the municipality itself. */
  attribution_confidence: string | null;
  bzp_url: string | null;
}

export interface InfrastructureSignalsResponse {
  location: {
    name: string | null;
    country_code: "PL";
    location_type: "city" | "county" | "municipality";
    teryt: string;
    level: string;
  };
  coverage: "full" | "partial" | "no_data";
  tenders: {
    window_months: number;
    by_category: Record<string, number>;
    recent: InfraTender[];
    truncated: boolean;
  };
  /** Membership in an agglomeration of the national urban waste-water treatment programme. */
  kposk: {
    in_agglomeration: boolean;
    agglomerations: Array<{ name: string; rlm: number | null }>;
    truncated: boolean;
  };
  capex: {
    by_year: Record<string, { value_pln: number; doc_category: string; resolution_date: string | null; gmina_count: number }>;
  };
  meta: { coverage_note: string; as_of: string | null };
}

export function getInfrastructureSignals(
  params: { location?: string; teryt?: string },
  apiKey?: string,
): Promise<ApiResponse<InfrastructureSignalsResponse>> {
  return fetchApi("/api/v1/infrastructure-signals", toQueryParams({
    location: params.location,
    teryt: params.teryt,
  }), apiKey);
}

export function getRentalYield(
  params: { location?: string; teryt?: string; areaBucket?: string },
  apiKey?: string,
): Promise<ApiResponse<RentalYieldResponse>> {
  return fetchApi("/api/v1/rental-yield", toQueryParams({
    location: params.location,
    teryt: params.teryt,
    areaBucket: params.areaBucket,
  }), apiKey);
}

export function getRentalYieldLocations(
  params: { search?: string },
  apiKey?: string,
): Promise<ApiResponse<RentalYieldLocationsResponse>> {
  return fetchApi("/api/v1/rental-yield/locations", toQueryParams({
    search: params.search,
  }), apiKey);
}

export function getPriceSpread(
  params: { location?: string; teryt?: string; marketType?: string; areaBucket?: string },
  apiKey?: string,
): Promise<ApiResponse<PriceSpreadResponse>> {
  return fetchApi("/api/v1/price-spread", toQueryParams({
    location: params.location,
    teryt: params.teryt,
    marketType: params.marketType,
    areaBucket: params.areaBucket,
  }), apiKey);
}

// Area input shared by the spread and yield tools: a GeoJSON polygon or a circle.
export interface SpatialAreaParams {
  polygon?: { type: "Polygon"; coordinates: number[][][] };
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  areaBucket?: string;
  /** Sent only when given; the spread takes secondary (default) or primary, the yield secondary. */
  marketType?: string;
}

export interface SpatialAreaLocation {
  country_code: string;
  location_type: "area";
  area_km2: number;
  centroid: { latitude: number; longitude: number };
}

export interface SpatialTxInput {
  median_ppsqm: number | null;
  sample_n: number;
  basis: string;
  window_start: string | null;
  window_end: string | null;
  dense_month: string | null;
  stale: boolean;
}

export interface SpatialQuality {
  coverage: string;
  confidence: string;
  as_of: string | null;
  stale: boolean;
  suppressed_reason: string | null;
  notes: string[];
}

export interface PriceSpreadSpatialResponse {
  location: SpatialAreaLocation;
  segment: { market_type: string; property_type: string; area_bucket: string };
  result: { spread_pct: number | null };
  inputs: {
    offers: { median_ppsqm: number | null; sample_n: number | null; basis: string; window_start: string | null; window_end: string | null };
    transactions: SpatialTxInput;
  };
  distribution: { asking_sale_per_m2: Percentiles; transaction_price_per_m2: Percentiles };
  quality: SpatialQuality;
}

export interface RentalYieldSpatialResponse {
  location: SpatialAreaLocation;
  segment: { market_type: string; property_type: string; area_bucket: string };
  result: { gross_yield_pct: number | null };
  inputs: {
    rent: { median_ppsqm_monthly: number | null; sample_n: number | null; basis: string; as_of: string };
    transactions: SpatialTxInput;
  };
  distribution: { asking_rent_monthly_per_m2: Percentiles; transaction_price_per_m2: Percentiles };
  quality: SpatialQuality;
}

// Area lookups do more work than a by-code lookup, so they get more than the default POST timeout.
const SPATIAL_METRIC_TIMEOUT_MS = 45_000;

function spatialBody(p: SpatialAreaParams): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (p.polygon) body.polygon = p.polygon;
  if (p.latitude != null) body.latitude = p.latitude;
  if (p.longitude != null) body.longitude = p.longitude;
  if (p.radiusKm != null) body.radiusKm = p.radiusKm;
  if (p.areaBucket) body.areaBucket = p.areaBucket;
  if (p.marketType) body.marketType = p.marketType;
  return body;
}

export function getPriceSpreadSpatial(p: SpatialAreaParams, apiKey?: string): Promise<ApiResponse<PriceSpreadSpatialResponse>> {
  return fetchApiPost("/api/v1/price-spread/spatial", spatialBody(p), apiKey, SPATIAL_METRIC_TIMEOUT_MS);
}

export function getRentalYieldSpatial(p: SpatialAreaParams, apiKey?: string): Promise<ApiResponse<RentalYieldSpatialResponse>> {
  return fetchApiPost("/api/v1/rental-yield/spatial", spatialBody(p), apiKey, SPATIAL_METRIC_TIMEOUT_MS);
}

export function getPriceSpreadLocations(
  params: { search?: string },
  apiKey?: string,
): Promise<ApiResponse<PriceSpreadLocationsResponse>> {
  return fetchApi("/api/v1/price-spread/locations", toQueryParams({
    search: params.search,
  }), apiKey);
}

// ── Flood risk (county flood-exposure share) ────────────────────────

// Share of a county's transactions on land in a mapped flood-hazard zone, by severity. Single
// aggregate (no offer numerator, no window), so coverage has only the sample-size states.
export interface FloodRiskResponse {
  location: LocationRef;
  metric: "flood_exposure_share";
  result: {
    flood_share_pct: number | null; // % of assessed transactions in ANY mapped zone; null when suppressed
    by_severity: { low: number | null; medium: number | null; high: number | null }; // counts; null when suppressed
  };
  inputs: {
    assessed_sample_n: number | null; // transactions with a completed flood assessment
    window: "all_time";
  };
  quality: {
    coverage: "full" | "low_sample" | "suppressed";
    confidence: "high" | "low";
    as_of: string | null;
    stale: boolean;
    notes: string[];
  };
}

export interface FloodRiskLocation {
  location: string;
  county_code: string;
  voivodeship: string;
  type: "city" | "county";
  assessed_sample_n: number;
  confidence: "high" | "low";
}

export interface FloodRiskLocationsResponse {
  data: FloodRiskLocation[];
  meta: { total: number; snapshot_date: string | null };
}

export function getFloodRisk(
  params: { location?: string; teryt?: string },
  apiKey?: string,
): Promise<ApiResponse<FloodRiskResponse>> {
  return fetchApi("/api/v1/flood-risk", toQueryParams({
    location: params.location,
    teryt: params.teryt,
  }), apiKey);
}

export function getFloodRiskLocations(
  params: { search?: string },
  apiKey?: string,
): Promise<ApiResponse<FloodRiskLocationsResponse>> {
  return fetchApi("/api/v1/flood-risk/locations", toQueryParams({
    search: params.search,
  }), apiKey);
}
