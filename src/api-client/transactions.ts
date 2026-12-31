// Transaction endpoints: stats, search rows, summaries, per-m² series, histogram, districts.
// Also owns the shared response shapes (LocationRef, Percentiles, TxWindow, MarketCalculation) other modules import.
import { fetchApi, toQueryParams, type ApiResponse } from "./http.js";
import { requireList, requireShape } from "../response-shape.js";

// Runs the shape check on a successful response and hands it on unchanged.
function checked<T>(check: (data: T) => void): (res: ApiResponse<T>) => ApiResponse<T> {
  return (res) => {
    check(res.data);
    return res;
  };
}

// Basis of a market price aggregate (which deeds the median leaves out); low_sample comes only as true.
export interface MarketCalculation {
  price_basis: "market";
  excluded: ("fractional_share" | "non_market_deeds" | "bundled_price_deeds")[];
  low_sample?: boolean;
}

export interface StatsResponse {
  counts: {
    transactions: number;
    parcels: number;
    buildings: number;
    units: number;
    addresses: number;
  };
  prices: {
    total: number;
    avg_price: number;
    median_price: number;
    min_price: number;
    max_price: number;
    // Optional: an older API does not send it.
    calculation?: MarketCalculation;
  };
  // ISO timestamps (2025-08-21T00:00:00.000Z), not bare dates.
  dateRange: { min_date: string; max_date: string };
  byDistrict: { district: string; transaction_count: number }[];
  byPropertyType: { type: number; total: number; label: string }[];
  byMarketType: { type: number; total: number; label: string }[];
}

export interface Transaction {
  id: string;
  // Deeds without a date exist (null). NUMERIC columns (prices, areas) arrive as decimal strings; coerce with Number().
  transaction_date: string | null;
  property_type: number;
  // Transaction procedure code (TRANSACTION_TYPES) — free market, auction, foreclosure, etc.
  transaction_type?: number | null;
  // A missing market type is null, not 0.
  market_type: number | null;
  price_gross: number | string | null;
  usable_area_m2: number | string | null;
  price_per_m2: number | string | null;
  // The part of the deed price price_per_m2 divides, and what it is (unit | property | deed | unsplit;
  // open enum). unsplit = another unit shares the deed price: price_per_m2 is null. Absent on an older API.
  price_m2_amount?: number | string | null;
  price_m2_amount_basis?: string | null;
  rooms: number | null;
  floor: number | null;
  district: string | null;
  street: string | null;
  // Street provenance: 'rcn' = from the deed/registry; 'approx_high'/'approx_low' =
  // approximated by us (not from the deed); 'none' = no street. Surfaced so callers and the LLM
  // never treat an approximated street as registry-sourced.
  address_source?: "rcn" | "approx_high" | "approx_low" | "none" | null;
  building_number: string | null;
  // Only on a street+buildingNumber search: 'address_point' = found through an address point on the
  // parcel, so street/number above are not the requested address. Absent on an older API.
  address_match?: "registry" | "address_point";
  city: string | null;
  parcel_area: number | string | null;
  unit_function: number | null;
  // Garage provenance. is_garage = the row is a garage/parking space (opt-in via
  // unitFunction=garage). area_basis: 'unit' = usable_area_m2 is a plausible single spot area
  // (price/m² computed); 'building' = it's the whole garage-building footprint (price/m² omitted);
  // 'oversized' = a non-garage unit whose area is the whole building, not the flat (price/m² omitted).
  is_garage?: boolean | null;
  area_basis?: "unit" | "building" | "oversized" | null;
  parcel_id: string | null;
  parcel_number: string | null;
  // Where parcel_id comes from (open enum): 'rcn' deed, 'rcn_note' RCN record note, 'location' an inferred parcel
  // (not in the deed), 'none'. Absent on an older API.
  parcel_source?: string | null;
  // Where `centroid` comes from (open enum): 'parcel', 'unit' point, 'address' of the deed, 'none'. Absent on an older API.
  point_source?: string | null;
  // mpzp_designation = main parcel; mpzp_designations = union over all parcels of the
  // transaction, i.e. what the mpzpDesignation filter matches on. Either may be absent/null.
  mpzp_designation?: string | null;
  mpzp_designations?: string[] | null;
  county_name: string | null;
  municipality_name?: string | null;
  voivodeship_name: string | null;
  // Share basis: 'fraction' = price reflects a fractional ownership share,
  // excluded from market median. Surfaced per-row so users see which comparables are fractional.
  share_basis?: "full" | "fraction" | "ambiguous" | null;
  // Clean-land render fields. All OPTIONAL — an older API omits them, so the renderer must never
  // assume presence. transaction_number groups rows of one deed (list only); price_per_m2_exact =
  // 2-decimal price/m² for sub-100 land; parcel_area_cadastral = parcel area measured from
  // the cadastral outline. NUMERIC over the wire → string, coerce with Number().
  transaction_number?: string | null;
  price_per_m2_exact?: number | string | null;
  parcel_area_cadastral?: number | string | null;
  // ── Provenance signals — drive the provenance markers in clients. ──
  // parcel_count >= 2 → parcel_area is a SUM of plots (computed). area_is_ha_converted → parcel_area
  // was converted from hectares the county reports in ha (computed). property_type_inferred /
  // property_type_reclassed → property_type is derived or corrected, not the registry's literal code.
  parcel_count?: number | null;
  area_is_ha_converted?: boolean | null;
  parcel_area_geom_corrected?: boolean | null;
  property_type_inferred?: boolean | null;
  property_type_reclassed?: boolean | null;
  // ── Raw deed fields — straight from the notarial deed (RCN), no marker. ──
  // ownership_type / seller_type / buyer_type = enum codes (mappings.ts dicts). ownership_share = the
  // raw share text ("1/2"). land_use = RCN land-use code. unit_price = deed price of the unit alone
  // (PLN, NOT per-m²) — NUMERIC over the wire → string. vat = raw VAT field (may be a rate % OR an
  // amount, as recorded — no unit) — NUMERIC over the wire → string.
  ownership_type?: number | null;
  ownership_share?: string | null;
  seller_type?: number | null;
  buyer_type?: number | null;
  land_use?: string | null;
  unit_price?: number | string | null;
  vat?: number | string | null;
  // Building attrs — per-transaction aggregates.
  // Gate on building_count first (NULL = no buildings, not 0). SUM fields are NULL unless every
  // linked building is complete. NUMERIC arrives as string over the wire (Intl.format coerces).
  building_count?: number | null;
  footprint_area_m2?: number | string | null;
  est_total_area_m2?: number | string | null;
  building_storeys?: number | null; // single-building transactions only
  // Flood-hazard (per-transaction worst-case over the linked parcels). TWO-STATE: flood_risk is
  // 'high'|'medium'|'low' ONLY when a linked parcel sits in a mapped flood-hazard zone; absence is null and
  // is NEVER surfaced as "safe". flood_assessed = ≥1 linked parcel had geometry (plumbing for the aggregate,
  // NOT "assessed safe") — never surfaced affirmatively. get_transaction_layer(layer="flood") gives the per-parcel detail.
  flood_risk?: "high" | "medium" | "low" | null;
  flood_assessed?: boolean | null;
  // Heritage listing (per-transaction worst-case over the linked parcels). TWO-STATE: heritage_status
  // is 'listed' (a protected monument on/at a linked parcel) or 'zone' (within a protected urban layout
  // or designated monument surroundings) ONLY when a listing was detected; absence is null and is NEVER
  // surfaced as "not listed". The status is a floor ("at least") — a listed property may also sit inside
  // a protected zone. heritage_assessed = ≥1 linked parcel had geometry (plumbing for the aggregate, NOT
  // "assessed clear") — never surfaced affirmatively. get_transaction_layer(layer="heritage") gives the per-parcel detail.
  heritage_status?: "listed" | "zone" | null;
  heritage_assessed?: boolean | null;
  // Landslide-hazard (per-transaction worst-case over the linked parcels), from official
  // landslide-hazard maps (1:10,000 scale). TWO-STATE: landslide_risk is 'landslide'|'threatened' ONLY
  // when a linked parcel intersects a mapped hazard area; absence is null and is NEVER surfaced as
  // "safe". An intersection means the parcel overlaps a mapped area, not that the parcel itself is a
  // landslide. landslide_assessed = ≥1 linked parcel had geometry (plumbing for the aggregate, NOT
  // "assessed safe") — never surfaced affirmatively. get_transaction_layer(layer="landslide") gives per-parcel detail.
  landslide_risk?: "landslide" | "threatened" | null;
  landslide_assessed?: boolean | null;
  centroid: { type: string; coordinates: [number, number] } | null;
}

export interface TransactionsResponse {
  data: Transaction[];
  pagination: { page: number; limit: number; total: number; pages: number; estimated?: boolean };
  // Close district names, present only on an empty page for a location= filter. Optional: older API omits it.
  suggestions?: string[];
  // Empty first street+buildingNumber page only: numbers on that street that do have transactions in the
  // same location scope, and the server's sentence about it. Optional: older API omits both.
  address_suggestions?: { building_numbers: string[] };
  hint?: string;
  // Rows matching the other filters but lacking a date, so a date filter drops them. capped = count hit the API's counting limit.
  undated_excluded?: { count: number; capped: boolean };
}

export interface TransactionsSummary {
  median_price_m2: number | null;
  avg_area: number | null;
  min_date: string | null;
  max_date: string | null;
  total: number;
  // Market deeds behind median_price_m2, and its basis. Optional: an older API may not send them.
  n_market?: number;
  calculation?: MarketCalculation;
  // First and last deed date behind median_price_m2. Optional: an older API does not send it.
  median_period?: { from: string | null; to: string | null };
  // Trailing-window median (set only when medianWindowMonths was requested). NUMERIC → string;
  // median_price_m2_window is null when the window has too few rows (n<5), median_window still carries
  // the bounds + n. Both OPTIONAL so an older API without them renders the all-time median unchanged.
  median_price_m2_window?: number | string | null;
  // months = requested window length; the footer uses it instead of a hardcoded "24".
  median_window?: { from: string | null; to: string | null; n: number | null; months?: number; low_sample?: boolean };
  // Close district names, present only when total=0 for a location= filter.
  suggestions?: string[];
}

// One calendar year of the groupBy=year series; edge years carry their own from/to and partial_year.
// median_price_m2 is null when n_market < 5; low_sample marks a median over fewer than 30 sales.
export interface YearSeriesRow {
  year: number;
  from: string;
  to: string;
  partial_year: boolean;
  total: number;
  n_market: number;
  median_price_m2: number | null;
  low_sample: boolean;
}

// With groupBy=year the flat summary fields stay and the series is added next to them.
export interface YearSeriesSummary extends TransactionsSummary {
  by_year_period: { from: string; to: string };
  by_year: YearSeriesRow[];
}

export interface PricePerM2Row {
  district: string;
  avg_price_m2: number;
  median_price_m2: number;
  count: number;
  // Actual span of the counted deeds. min_date comes only with dateFrom/dateTo; max_date and low_sample
  // are optional because an older API sends max_date only with a range and no flag.
  min_date?: string;
  max_date?: string | null;
  low_sample?: boolean;
}

export interface HistogramBin {
  bucket: number;
  count: number;
  // NUMERIC columns, so the bounds arrive as decimal strings; coerce with Number().
  range_min: string;
  range_max: string;
  // Newest deed in this bin; low_sample describes the whole histogram sample. Optional: older API.
  max_date?: string | null;
  low_sample?: boolean;
}

// Component price-per-m2 percentile ladder (shared by both endpoints' distribution blocks).
export interface Percentiles {
  p10: number | null;
  p25: number | null;
  p50: number | null;
  p75: number | null;
  p90: number | null;
}

// Resolved location envelope. teryt = 4-digit county code, or 6 digits for a district.
export interface LocationRef {
  name: string;
  country_code: "PL";
  location_type: "city" | "county" | "district";
  teryt: string;
}

// Trailing transaction window (full ISO dates; each bound independently nullable).
export interface TxWindow {
  from: string | null;
  to: string | null;
}

export function getStats(apiKey?: string): Promise<ApiResponse<StatsResponse>> {
  return fetchApi("/api/v1/stats", undefined, apiKey);
}

export interface TransactionParams {
  district?: string;
  teryt?: string;
  street?: string;
  buildingNumber?: string;
  parcelId?: string;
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
  bbox?: string;
  transactionType?: string;
  rooms?: string;
  floor?: string;
  floodRisk?: string;
  heritageStatus?: string;
  landslideRisk?: string;
  // Recorded land-use category of the transaction's land (CSV; "unknown"=NULL bucket).
  landUse?: string;
  // Storey-count buckets for the building (CSV of exact ints / "Nplus" / "unknown"=NULL).
  buildingStoreys?: string;
  // Building footprint (ground-plan) area bounds in m² — distinct from minArea/maxArea (usable/land area).
  minFootprintArea?: number;
  maxFootprintArea?: number;
  // Opt-in: drop fractional-ownership-share rows (clean land prices). Sent as "true" query string.
  excludeFractionalShares?: boolean;
  // Summary-only: trailing-window median horizon in months (1-120). Ignored by the rows endpoint.
  medianWindowMonths?: number;
  // Summary-only: adds a per-calendar-year series next to the flat fields. Ignored by the rows endpoint.
  groupBy?: "year";
  limit?: number;
  page?: number;
  sort?: string;
  order?: string;
}

export function getTransactions(p: TransactionParams, apiKey?: string): Promise<ApiResponse<TransactionsResponse>> {
  return fetchApi<TransactionsResponse>("/api/v1/transactions", toQueryParams({
    district: p.district,
    teryt: p.teryt,
    street: p.street,
    buildingNumber: p.buildingNumber,
    parcelId: p.parcelId,
    propertyType: p.propertyType,
    marketType: p.marketType,
    unitFunction: p.unitFunction,
    ownershipType: p.ownershipType,
    buildingType: p.buildingType,
    mpzpDesignation: p.mpzpDesignation,
    transactionType: p.transactionType,
    rooms: p.rooms,
    floor: p.floor,
    floodRisk: p.floodRisk,
    heritageStatus: p.heritageStatus,
    landslideRisk: p.landslideRisk,
    landUse: p.landUse,
    buildingStoreys: p.buildingStoreys,
    minFootprintArea: p.minFootprintArea,
    maxFootprintArea: p.maxFootprintArea,
    minPrice: p.minPrice,
    maxPrice: p.maxPrice,
    dateFrom: p.dateFrom,
    dateTo: p.dateTo,
    minArea: p.minArea,
    maxArea: p.maxArea,
    bbox: p.bbox,
    excludeFractionalShares: p.excludeFractionalShares ? "true" : undefined,
    limit: p.limit,
    page: p.page,
    sort: p.sort,
    order: p.order,
  }), apiKey).then(checked<TransactionsResponse>((d) => requireShape(d, [["data", "array"], ["pagination", "object"]])));
}

export function getTransactionsSummary(p: TransactionParams & { groupBy: "year" }, apiKey?: string): Promise<ApiResponse<YearSeriesSummary>>;
export function getTransactionsSummary(p: TransactionParams, apiKey?: string): Promise<ApiResponse<TransactionsSummary>>;
export function getTransactionsSummary(p: TransactionParams, apiKey?: string): Promise<ApiResponse<TransactionsSummary | YearSeriesSummary>> {
  return fetchApi<TransactionsSummary | YearSeriesSummary>("/api/v1/transactions/summary", toQueryParams({
    district: p.district,
    teryt: p.teryt,
    street: p.street,
    buildingNumber: p.buildingNumber,
    parcelId: p.parcelId,
    propertyType: p.propertyType,
    marketType: p.marketType,
    unitFunction: p.unitFunction,
    ownershipType: p.ownershipType,
    buildingType: p.buildingType,
    mpzpDesignation: p.mpzpDesignation,
    transactionType: p.transactionType,
    rooms: p.rooms,
    floor: p.floor,
    floodRisk: p.floodRisk,
    heritageStatus: p.heritageStatus,
    // Summary must carry the same row-filtering params as getTransactions — otherwise the
    // "Found N" count reports an unfiltered total (same drift guard as floodRisk).
    landslideRisk: p.landslideRisk,
    landUse: p.landUse,
    buildingStoreys: p.buildingStoreys,
    minFootprintArea: p.minFootprintArea,
    maxFootprintArea: p.maxFootprintArea,
    minPrice: p.minPrice,
    maxPrice: p.maxPrice,
    dateFrom: p.dateFrom,
    dateTo: p.dateTo,
    minArea: p.minArea,
    maxArea: p.maxArea,
    bbox: p.bbox,
    excludeFractionalShares: p.excludeFractionalShares ? "true" : undefined,
    medianWindowMonths: p.medianWindowMonths,
    groupBy: p.groupBy,
  }), apiKey).then(checked<TransactionsSummary | YearSeriesSummary>((d) => requireShape(d, [
    ["total", "number"], ...(p.groupBy === "year" ? [["by_year", "array"], ["by_year_period", "object"]] as const : []),
  ])));
}

export function getPricePerM2(
  apiKey?: string,
  range?: { dateFrom?: string; dateTo?: string; teryt?: string },
): Promise<ApiResponse<PricePerM2Row[]>> {
  return fetchApi<PricePerM2Row[]>(
    "/api/v1/price-per-m2",
    range ? toQueryParams({ dateFrom: range.dateFrom, dateTo: range.dateTo, teryt: range.teryt }) : undefined,
    apiKey,
  ).then(checked<PricePerM2Row[]>((d) => requireList(d, "price rows")));
}

export function getDistricts(apiKey?: string): Promise<ApiResponse<string[]>> {
  return fetchApi<string[]>("/api/v1/districts", undefined, apiKey).then(checked((d) => requireList(d, "districts")));
}

export function getPriceHistogram(
  bins = 20,
  max = 3_000_000,
  area: { location?: string; teryt?: string } = {},
  apiKey?: string,
): Promise<ApiResponse<HistogramBin[]>> {
  return fetchApi(
    "/api/v1/stats/price-histogram",
    toQueryParams({ bins, max, location: area.location?.trim(), teryt: area.teryt?.trim() }),
    apiKey,
  );
}
