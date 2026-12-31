// Area and comparison endpoints: polygon search, compare locations and per-building breakdown.
import { fetchApi, fetchApiPost, toQueryParams, type ApiResponse } from "./http.js";
import type { MarketCalculation } from "./transactions.js";
import { requireShape } from "../response-shape.js";

// ── Spatial search (polygon) ───────────────────────────────────────

export interface SpatialSearchParams {
  polygon: { type: "Polygon"; coordinates: number[][][] };
  propertyType?: number;
  marketType?: number | string; // string carries the "unknown"=NULL sentinel (mapMarketType)
  unitFunction?: number | string; // string carries the "unknown"=NULL sentinel (mapUnitFunction)
  buildingType?: number | string; // string carries the "unknown"=NULL sentinel (mapBuildingType)
  ownershipType?: number | string; // CSV of registry codes (mapOwnershipTypes; "unknown"=NULL sentinel)
  mpzpDesignation?: string;
  minPrice?: number;
  maxPrice?: number;
  dateFrom?: string;
  dateTo?: string;
  minArea?: number;
  maxArea?: number;
  district?: string;
  street?: string;
  transactionType?: string;
  rooms?: string;
  floor?: string;
  landUse?: string;
  buildingStoreys?: string;
  minFootprintArea?: number;
  maxFootprintArea?: number;
  // Opt-in: drop fractional-ownership-share rows (clean land prices). Sent as a body boolean.
  excludeFractionalShares?: boolean;
  limit?: number;
  // 1-based page of `limit` rows; the server returns that page itself (no client-side slicing).
  page?: number;
}

export interface SpatialFeatureProperties {
  id: string;
  // NUMERIC columns arrive as decimal strings; coerce with Number(). Deeds without a date or price exist (null).
  price_gross: number | string | null;
  transaction_date: string | null;
  property_type: number;
  transaction_type?: number | null;
  // Null preserves an unclassified market instead of assigning a market type.
  market_type: number | null;
  usable_area_m2: number | string | null;
  price_per_m2: number | string | null;
  // Same two fields as on Transaction; absent on an older API.
  price_m2_amount?: number | string | null;
  price_m2_amount_basis?: string | null;
  // Unrounded zł/m² for cheap land; null otherwise. /spatial returns it.
  price_per_m2_exact?: number | string | null;
  rooms: number | null;
  floor: number | null;
  street: string | null;
  // Street provenance — see Transaction.address_source. /spatial returns it
  // (the API) and formatSpatialFeature spreads it through; type was out-of-sync with runtime.
  address_source?: "rcn" | "approx_high" | "approx_low" | "none" | null;
  building_number: string | null;
  city: string | null;
  district: string | null;
  parcel_area: number | string | null;
  // Absent (not null) when not available to this caller.
  parcel_id?: string | null;
  parcel_number?: string | null;
  // See Transaction.parcel_source.
  parcel_source?: string | null;
  // See Transaction.point_source.
  point_source?: string | null;
  unit_function?: number | null;
  municipality_name?: string | null;
  // See Transaction — main parcel vs union over all parcels (the filter matches the union).
  mpzp_designation?: string | null;
  mpzp_designations?: string[] | null;
  share_basis?: "full" | "fraction" | "ambiguous" | null;
  // Garage provenance — see Transaction.is_garage / area_basis.
  is_garage?: boolean | null;
  area_basis?: "unit" | "building" | "oversized" | null;
  // ── Provenance signals + raw deed fields — see Transaction for semantics. ──
  parcel_count?: number | null;
  area_is_ha_converted?: boolean | null;
  parcel_area_geom_corrected?: boolean | null;
  property_type_inferred?: boolean | null;
  property_type_reclassed?: boolean | null;
  ownership_type?: number | null;
  ownership_share?: string | null;
  seller_type?: number | null;
  buyer_type?: number | null;
  land_use?: string | null;
  unit_price?: number | string | null;
  vat?: number | string | null;
  // Building attrs — see Transaction. Carried on /spatial since the fix that added them
  // to the GeoJSON properties; gate on building_count first.
  building_count?: number | null;
  footprint_area_m2?: number | string | null;
  est_total_area_m2?: number | string | null;
  building_storeys?: number | null;
}

export interface SpatialFeature {
  type: "Feature";
  geometry: { type: string; coordinates: [number, number] } | null;
  properties: SpatialFeatureProperties;
}

export interface SpatialSearchResponse {
  type: "FeatureCollection";
  features: SpatialFeature[];
  truncated: boolean;
  total: number;
  // Optional: an older API omits it.
  pagination?: { page: number; limit: number; total: number; pages: number };
}

const SPATIAL_REQUEST_LIMIT_MAX = 100;

export function searchByPolygon(
  p: SpatialSearchParams,
  apiKey?: string,
): Promise<ApiResponse<SpatialSearchResponse>> {
  const body: Record<string, unknown> = { polygon: p.polygon };
  if (p.propertyType != null) body.propertyType = p.propertyType;
  if (p.marketType != null) body.marketType = p.marketType;
  if (p.unitFunction != null) body.unitFunction = p.unitFunction;
  if (p.buildingType != null) body.buildingType = p.buildingType;
  if (p.ownershipType != null) body.ownershipType = p.ownershipType;
  if (p.mpzpDesignation) body.mpzpDesignation = p.mpzpDesignation;
  if (p.minPrice != null) body.minPrice = p.minPrice;
  if (p.maxPrice != null) body.maxPrice = p.maxPrice;
  if (p.dateFrom) body.dateFrom = p.dateFrom;
  if (p.dateTo) body.dateTo = p.dateTo;
  if (p.minArea != null) body.minArea = p.minArea;
  if (p.maxArea != null) body.maxArea = p.maxArea;
  const district = p.district?.trim();
  if (district) body.district = district;
  if (p.street) body.street = p.street;
  if (p.transactionType) body.transactionType = p.transactionType;
  if (p.rooms) body.rooms = p.rooms;
  if (p.floor) body.floor = p.floor;
  if (p.landUse) body.landUse = p.landUse;
  if (p.buildingStoreys) body.buildingStoreys = p.buildingStoreys;
  if (p.minFootprintArea != null) body.minFootprintArea = p.minFootprintArea;
  if (p.maxFootprintArea != null) body.maxFootprintArea = p.maxFootprintArea;
  if (p.excludeFractionalShares) body.excludeFractionalShares = true;
  // The API refuses a limit above this per request; rows past it are read with `page`.
  if (p.limit != null) body.limit = Math.min(p.limit, SPATIAL_REQUEST_LIMIT_MAX);
  if (p.page != null) body.page = p.page;
  return fetchApiPost<SpatialSearchResponse>("/api/v1/transactions/spatial", body, apiKey).then((res) => {
    requireShape(res.data, [["features", "array"], ["total", "number"]]);
    return res;
  });
}

// ── Compare locations ──────────────────────────────────────────────

// One demographics indicator on a compare entry (?include=demographics). Curated top-10 + a few
// cross-source derived metrics. Present only when enrichment was requested AND the district resolved
// to a county — REST omits the whole `demographics` key for unresolved districts.
export interface CompareDemographicsIndicator {
  value: number | null;
  year: number | null;
  unit: string;
  derived?: boolean;
  cross_source?: boolean;
  note?: string;
}

export interface CompareEntry {
  median_price_m2: number | null;
  avg_area: number | null;
  min_date: string | null;
  max_date: string | null;
  total: number;
  // Market deeds behind median_price_m2. Both optional: an older API may not send them.
  n_market?: number;
  calculation?: MarketCalculation;
  // First and last deed date behind median_price_m2. Optional: an older API does not send it.
  median_period?: { from: string | null; to: string | null };
  suggestions?: string[];
  demographics?: Record<string, CompareDemographicsIndicator>;
}

export type CompareResponse = Record<string, CompareEntry>;

export interface CompareParams {
  districts: string;
  propertyType?: number;
  marketType?: number | string; // string carries the "unknown"=NULL sentinel (mapMarketType)
  unitFunction?: number | string; // string carries the "unknown"=NULL sentinel (mapUnitFunction)
  buildingType?: number | string; // string carries the "unknown"=NULL sentinel (mapBuildingType)
  ownershipType?: number | string; // CSV of registry codes (mapOwnershipTypes; "unknown"=NULL sentinel)
  mpzpDesignation?: string;
  minPrice?: number;
  maxPrice?: number;
  dateFrom?: string;
  dateTo?: string;
  minArea?: number;
  maxArea?: number;
  street?: string;
  transactionType?: string;
  rooms?: string;
  floor?: string;
  // Enrichment layers — comma-separated on the wire, per the API's list-param convention.
  include?: string;
}

export function compareLocations(
  p: CompareParams,
  apiKey?: string,
): Promise<ApiResponse<CompareResponse>> {
  return fetchApi("/api/v1/transactions/summary/compare", toQueryParams({
    districts: p.districts,
    include: p.include,
    propertyType: p.propertyType,
    marketType: p.marketType,
    unitFunction: p.unitFunction,
    ownershipType: p.ownershipType,
    buildingType: p.buildingType,
    mpzpDesignation: p.mpzpDesignation,
    transactionType: p.transactionType,
    rooms: p.rooms,
    floor: p.floor,
    minPrice: p.minPrice,
    maxPrice: p.maxPrice,
    dateFrom: p.dateFrom,
    dateTo: p.dateTo,
    minArea: p.minArea,
    maxArea: p.maxArea,
    street: p.street,
  }), apiKey);
}

// ── Building breakdown (per-transaction, per-building) ──────────────

// One building linked to a transaction. Mirrors the /api/transactions/:id/buildings row contract.
// NUMERIC columns arrive as strings over the wire (Intl.format coerces).
// footprint_area_alt_m2 / footprint_divergent are NULL unless a
// second independent footprint measurement exists; est_total_area_m2 is NULL without footprint+storeys.
// Construction-age estimate for one building. ALWAYS carries a `status`, and a refusal is a real
// answer: `older_than_register` means "we cannot date this building", not "unknown, maybe new".
// `year_from` is a lower bound; `year_to` and `year_point` are estimates. `year_point` may be null —
// the interval alone is then the correct answer.
export interface BuildingAgeEstimate {
  status:
    | "estimated"
    | "older_than_register"
    | "ambiguous_permits"
    | "ambiguous_buildings"
    | "ambiguous_both"
    | "no_parcel_key"
    | "not_applicable"
    | "not_computed";
  year_from: number | null;
  year_to: number | null;
  year_point: number | null;
  basis: string | null;
  basis_year: number | null;
  match_rule: string | null;
  confidence: string | null;
  offset_model: string | null;
  last_works_year: number | null;
  note: string;
}

export interface BuildingBreakdownRow {
  building_type: number | null;
  footprint_area_m2: number | null;
  footprint_area_alt_m2: number | null;
  footprint_divergent: boolean | null;
  storeys: number | null;
  est_total_area_m2: number | null;
  match_confidence: string | null;
  // OPTIONAL on purpose, and it must stay optional. The API and this server are deployed separately,
  // so during any rollout window — and after any rollback of the API — responses arrive without this
  // field. Rendering has to tolerate its absence rather than throw.
  age_estimate?: BuildingAgeEstimate;
}

export interface BuildingBreakdownResponse {
  data: BuildingBreakdownRow[];
  truncated: boolean;
}

// No encodeURIComponent: the tool layer validates transactionId as a UUID (zod regex) before this
// runs, so it is always [0-9a-f-] — the other path-param wrappers here don't escape either.
export function getBuildingBreakdown(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<BuildingBreakdownResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/buildings`, undefined, apiKey);
}
