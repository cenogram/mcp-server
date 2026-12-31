// Area collection endpoints: building permits, developer investments and primary-market sales within a radius.
import { fetchApi, toQueryParams, type ApiResponse } from "./http.js";
import type { CorpusCoverage } from "./parcels.js";
import type { PermitRecord } from "./tx-layers.js";

// ── Building permits within a radius (collection) ─────────────────────

export interface PermitsAreaCategoryCount {
  object_category: string | null;
  // The fields below are absent on an older service.
  category_label?: string | null;
  case_count: number;
  permit_count?: number;
  notification_count?: number;
  // Sum over the cases with a filled volume only; volume_m3_known says how many those are.
  volume_m3_sum: number | null;
  volume_m3_known: number;
}

// One listed case. The extra fields are absent on an older service: distance_m is metres from the
// circle's centre to the parcel covered by the case (not to the building), rounded to 10 m.
export interface PermitsAreaRecord extends PermitRecord {
  category_label?: string | null;
  volume_suspect?: boolean;
  distance_m?: number | null;
  // cadastre | permit_register | sheet_inferred, open list: where the parcel behind distance_m was located.
  parcel_location_source?: string | null;
}

// Envelope from GET /api/v1/permits/area. locked:true = no cases and no aggregate are
// returned; the aggregate, denominator and freshness are null then. The aggregate
// counts ALL matched cases, not only the returned list. parcels_in_radius: 0 with zero cases and no category filter
// means missing data, not that nothing is being built; 0 with cases is possible.
export interface PermitsAreaResponse {
  locked: boolean;
  query: {
    lat: number;
    lng: number;
    radius_km: number;
    date_from: string;
    date_to?: string | null;
    intent: string;
    works_type: string;
    // Effective filters after the intent alias is expanded; null = not filtered.
    categories?: string[] | null;
    exclude_categories?: string[] | null;
    aggregate_only?: boolean;
  };
  data: PermitsAreaRecord[];
  truncated: boolean;
  pagination?: { limit: number; has_more: boolean; next_cursor?: string };
  aggregate: {
    case_count: number;
    permit_count?: number;
    notification_count?: number;
    volume_m3_suspect?: number;
    by_year: Array<{ year: number; by_category: PermitsAreaCategoryCount[] }>;
  } | null;
  parcels_in_radius: number | null;
  corpus_coverage?: CorpusCoverage | null;
  freshness: { as_of: string | null; latest_decision_date: string | null } | null;
  note?: string;
}

// GET /api/v1/permits/area. Omitted params fall back to the service defaults; category arrays go out as CSV.
export function getPermitsInArea(
  params: {
    lat: number; lng: number; radiusKm?: number; dateFrom?: string; dateTo?: string; intent?: string; worksType?: string;
    categories?: string[]; excludeCategories?: string[]; limit?: number; cursor?: string; aggregateOnly?: boolean;
  },
  apiKey?: string,
): Promise<ApiResponse<PermitsAreaResponse>> {
  return fetchApi("/api/v1/permits/area", toQueryParams({
    lat: params.lat,
    lng: params.lng,
    radiusKm: params.radiusKm,
    dateFrom: params.dateFrom,
    dateTo: params.dateTo,
    intent: params.intent,
    worksType: params.worksType,
    category: params.categories?.join(","),
    excludeCategory: params.excludeCategories?.join(","),
    limit: params.limit,
    cursor: params.cursor,
    aggregateOnly: params.aggregateOnly ? "true" : undefined,
  }), apiKey);
}

// ── Developer investments (price lists of developers in an area) ────

// Units per dwelling kind; unknown = not stated or ambiguous.
export interface DeveloperKindCounts {
  flat: number;
  house: number;
  unknown: number;
}

// Change of an investment's median asking PLN/m² between two price-list days.
export interface DeveloperPriceChangeWindow {
  from_pm2: number;
  to_pm2: number;
  pct: number;
  from_date: string;
  to_date: string;
  n_addresses: number;
}

export type DeveloperPriceChangeReason = "no_history" | "stale_history" | "younger_than_window" | "no_comparable_address";

export interface DeveloperPriceChange {
  d30: DeveloperPriceChangeWindow | null;
  d90: DeveloperPriceChangeWindow | null;
  unavailable_reason: { d30: DeveloperPriceChangeReason | null; d90: DeveloperPriceChangeReason | null };
}

// range is one of "<40", "40-60", "60-80", ">=80" (m²); a median is null when too few units are priced.
export interface DeveloperUnitMix {
  buckets: Array<{ range: string; units: number; median_pm2: number | null; median_price_total: number | null }>;
  area_source: { declared: number; derived: number; unknown: number };
}

export interface DeveloperInvestmentRow {
  investment_id: number;
  name: string | null;
  // Absent from older API versions, null when the investment has no page; the formatter prints only a valid address.
  card_url?: string | null;
  brand: { id: string; name: string } | null;
  companies: Array<{ name: string; legal_form: string; nip: string; krs: string }>;
  locality: string | null;
  street: string | null;
  // [lng, lat] of the main address in the area; null when it has no geometry.
  centroid: [number, number] | null;
  // Metres from the circle centre (rounded to 10 m); null outside a circle query.
  distance_m: number | null;
  addresses_in_area: number;
  addresses_total: number;
  first_seen: string | null;
  // price_list = first day in a price list in our data; registry = the day the investment was registered. Absent from older API versions.
  first_seen_source?: "price_list" | "registry" | null;
  last_seen: string | null;
  price_list_date?: string | null;
  n_units: number;
  units_by_kind: DeveloperKindCounts;
  pm2_median: number | null;
  pm2_min: number | null;
  pm2_max: number | null;
  price_change?: DeveloperPriceChange;
  unit_mix?: DeveloperUnitMix;
}

export interface DeveloperInvestmentsSummary {
  n_investments: number;
  n_unnamed_investments: number;
  n_units: number;
  units_by_kind: DeveloperKindCounts;
  pm2_median: number | null;
  pm2_median_n_addresses: number;
  pm2_min: number | null;
  pm2_max: number | null;
  price_min: number | null;
  price_max: number | null;
  area_mix: { buckets: Record<string, number>; n_units_with_area: number };
  // Median of the investments' own changes and how many investments carry one; absent from older API versions.
  price_change?: { d30: { median_pct: number; n_investments: number } | null; d90: { median_pct: number; n_investments: number } | null };
}

// Envelope from GET /api/v1/developer-investments. locked:true = no data and no charge. The summary
// covers the WHOLE area (not the page) and is null below three investments.
export interface DeveloperInvestmentsResponse {
  locked: boolean;
  query: {
    teryt: string | null;
    location: string | null;
    resolved_teryt: string | null;
    street: string | null;
    lat: number | null;
    lng: number | null;
    radius_km: number | null;
    investment_id: number | null;
    limit: number;
    note: string | null;
  };
  summary: DeveloperInvestmentsSummary | null;
  summary_unavailable_reason: string | null;
  unnamed_investments: number | null;
  data: DeveloperInvestmentRow[];
  pagination: { limit: number; has_more: boolean; next_cursor?: string };
  as_of: string | null;
  corpus_coverage: {
    basis: string;
    as_of: string | null;
    unlocated: number | null;
    unmatched_addresses: number;
    excluded_addresses: number;
    note: string;
  } | null;
  note: string;
}

// GET /api/v1/developer-investments. One area input: teryt | location (+street) | lat+lng+radiusKm.
export function getDeveloperInvestments(
  params: {
    teryt?: string; location?: string; street?: string; lat?: number; lng?: number; radiusKm?: number;
    investmentId?: number; limit?: number; cursor?: string;
  },
  apiKey?: string,
): Promise<ApiResponse<DeveloperInvestmentsResponse>> {
  return fetchApi("/api/v1/developer-investments", toQueryParams({
    teryt: params.teryt,
    location: params.location,
    street: params.street,
    lat: params.lat,
    lng: params.lng,
    radiusKm: params.radiusKm,
    investmentId: params.investmentId,
    limit: params.limit,
    cursor: params.cursor,
  }), apiKey);
}

// ── Units of ONE developer investment and the price history of a unit ────

export type DeveloperUnitAreaSource = "declared" | "derived" | "unknown";
export type DeveloperUnitExclusion = "ancillary" | "inconsistent_pm2";

// How a unit's asking price moved since it first appeared in our data. A change is a different total or per-m² price.
export interface DeveloperUnitPriceSummary {
  first_price_total: number | null;
  first_price_pm2: number | null;
  first_date: string | null;
  changes: number;
  last_change_date: string | null;
  pct_since_first: number | null;
  // Gaps in the offer; absent from older API versions.
  withdrawn_periods?: Array<{ from: string; to: string }>;
}

// label is null for a price list that identifies units without numbers; excluded_from_stats = listed but not in the area medians.
export interface DeveloperUnitRow {
  unit_id: string;
  label: string | null;
  address: string | null;
  area_m2: number | null;
  area_source: DeveloperUnitAreaSource;
  rooms: string | null;
  floor: string | null;
  price_total: number | null;
  price_pm2: number | null;
  status: string | null;
  excluded_from_stats: DeveloperUnitExclusion | null;
  first_listed: string | null;
  price_history: DeveloperUnitPriceSummary;
}

export interface DeveloperUnitsInvestment {
  investment_id: number;
  price_list_date?: string | null;
  name: string | null;
  brand: { id: string; name: string } | null;
  locality: string | null;
  addresses: string[];
  addresses_total: number;
}

// Envelope from GET /api/v1/developer-investments/{investmentId}/units. locked:true = no data and no charge.
// A page beyond the last is an empty list with the true total.
export interface DeveloperUnitsResponse {
  locked: boolean;
  investment: DeveloperUnitsInvestment | null;
  as_of: string | null;
  units_total: number | null;
  data: DeveloperUnitRow[];
  pagination: { page: number; limit: number; total: number; pages: number };
  note: string;
}

// One stretch of days with a single asking price; to = first day without it, null while it is the current one.
export interface DeveloperUnitPricePoint {
  from: string;
  to: string | null;
  price_total: number | null;
  price_pm2: number | null;
}

export interface DeveloperUnitDetail extends Omit<DeveloperUnitRow, "price_history"> {
  // Set when the unit has left the price list (status "withdrawn").
  withdrawn_since: string | null;
  price_history: DeveloperUnitPriceSummary & {
    points: DeveloperUnitPricePoint[];
    withdrawn_periods: Array<{ from: string; to: string }>;
  };
}

// Envelope from GET /api/v1/developer-investments/{investmentId}/units/{unitId}.
export interface DeveloperUnitResponse {
  locked: boolean;
  investment: DeveloperUnitsInvestment | null;
  as_of: string | null;
  unit: DeveloperUnitDetail | null;
  note: string;
}

// GET /api/v1/developer-investments/{investmentId}/units. Omitted page and limit fall back to the service defaults (1, 50).
export function getDeveloperInvestmentUnits(
  params: { investmentId: number; page?: number; limit?: number },
  apiKey?: string,
): Promise<ApiResponse<DeveloperUnitsResponse>> {
  return fetchApi(
    `/api/v1/developer-investments/${encodeURIComponent(String(params.investmentId))}/units`,
    toQueryParams({ page: params.page, limit: params.limit }),
    apiKey,
  );
}

// GET /api/v1/developer-investments/{investmentId}/units/{unitId}: the full price series of one unit.
export function getDeveloperInvestmentUnit(
  params: { investmentId: number; unitId: string },
  apiKey?: string,
): Promise<ApiResponse<DeveloperUnitResponse>> {
  return fetchApi(
    `/api/v1/developer-investments/${encodeURIComponent(String(params.investmentId))}/units/${encodeURIComponent(params.unitId)}`,
    undefined,
    apiKey,
  );
}

// ── Primary-market sales deeds within a radius (grouped by parcel) ────

export type PrimaryMarketBand = "full" | "low_sample" | "suppressed" | "no_data";

// One listed project: a parcel with primary-market deeds in the current window. distance_m is metres from the
// circle's centre to the NEAREST primary deed of the parcel in that window, not to the development.
export interface PrimaryMarketProject {
  parcel_id: string;
  parcel_number: string | null;
  streets: string[];
  building_numbers: string[];
  deed_count: number;
  first_date: string;
  last_date: string;
  // Both medians are null when too few deeds are priced (band suppressed or no_data).
  median_price_per_m2: number | null;
  median_usable_area_m2: number | null;
  n_priced: number;
  band: PrimaryMarketBand;
  distance_m: number | null;
  confidence: string;
}

// Envelope from GET /api/v1/transactions/primary-projects. locked:true = no data and no charge (counters null);
// the windows are inclusive and disjoint; unit_deeds_in_radius is the base over both: 0 = no data for the area, not no sales.
export interface PrimaryMarketAreaResponse {
  locked: boolean;
  query: { lat: number; lng: number; radius_km: number; months: number };
  window: {
    from: string;
    to: string;
    deed_count: number;
    median_price_per_m2: number | null;
    n_priced: number;
    band: PrimaryMarketBand;
  } | null;
  previous_window: { from: string; to: string; deed_count: number } | null;
  unknown_market_deed_count: number | null;
  unit_deeds_in_radius: number | null;
  projects: PrimaryMarketProject[];
  other_deed_count: number | null;
  truncated: boolean;
  // Empty (freshness_state "unknown") when no county could be determined or no deed date is held for it.
  freshness: Array<{ county_code: string; as_of: string; stale: boolean }> | null;
  freshness_state: "known" | "unknown" | null;
  data_as_of: string | null;
  calculation?: unknown;
  note?: string;
}

// GET /api/v1/transactions/primary-projects. Omitted radiusKm and months fall back to the service defaults.
export function getPrimaryMarketInArea(
  params: { lat: number; lng: number; radiusKm?: number; months?: number },
  apiKey?: string,
): Promise<ApiResponse<PrimaryMarketAreaResponse>> {
  return fetchApi("/api/v1/transactions/primary-projects", toQueryParams({
    lat: params.lat,
    lng: params.lng,
    radiusKm: params.radiusKm,
    months: params.months,
  }), apiKey);
}
