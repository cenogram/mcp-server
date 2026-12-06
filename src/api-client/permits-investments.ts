// Area collection endpoints: building permits within a radius and developer investments.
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
}

// Envelope from GET /api/v1/permits/area. locked:true = no cases and no aggregate are
// returned; the aggregate, denominator and freshness are null then. The aggregate
// counts ALL matched cases, not only the returned list. parcels_in_radius is the denominator: 0 means
// no matchable parcel there (missing data), not that nothing is being built.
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
  last_seen: string | null;
  n_units: number;
  units_by_kind: DeveloperKindCounts;
  pm2_median: number | null;
  pm2_min: number | null;
  pm2_max: number | null;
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
