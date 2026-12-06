// Comparable-sales valuation endpoints: apartment estimate and undeveloped-land estimate.
import { fetchApi, toQueryParams, type ApiResponse } from "./http.js";

// ── Valuation (comparable-sales apartment estimate) ─────────────────

// One comparable transaction echoed by /valuations when includeComps is set. Mirrors the REST envelope
// (inputs.comparables[]). unit_number is deprecated and always null; has_unit_number indicates whether
// the unit has a unit identifier on record.
export interface ValuationComparable {
  distance_m: number;
  transaction_date: string;
  area_m2: number;
  price_per_m2: number;
  rooms: number | null;
  floor: number | null;
  market_type: "primary" | "secondary" | null;
  district: string | null;
  has_unit_number: boolean;
  /** @deprecated Always null. */
  unit_number?: string | null;
}

// Envelope from GET /api/valuations (comparable-sales apartment estimate). coverage: "covered" = an
// estimate was produced; "no_data" = too few comparables near the point; "not_covered"
// is reserved for property types the estimate does not serve. Monetary fields are PLN. as_of = transaction-data
// freshness anchor (lags by county). All estimate fields are null on no_data.
export interface ValuationResponse {
  location: { country_code: string; lat: number | null; lng: number | null; county_code: string | null };
  metric: string;
  currency: string;
  segment: { property_type: string; market_type: "primary" | "secondary" | "all"; area_m2: number; rooms: number | null };
  result: {
    estimated_value: number | null;
    price_per_m2: number | null;
    value_range_likely: { low: number | null; high: number | null };
    value_range_wide: { low: number | null; high: number | null };
    confidence: number | null;
    confidence_band: "high" | "medium" | "low" | null;
  };
  inputs: {
    comps_total: number;
    radius_m: number | null;
    window_months: number;
    comparables: ValuationComparable[] | null;
  };
  quality: {
    coverage: "covered" | "no_data" | "not_covered";
    as_of: string | null;
    price_basis: "apartment" | "deed";
    ess: number | null;
    accuracy_segment: "wwa" | "duze" | "srednie" | "male" | null;
    note: string;
  };
}

// GET /api/valuations — apartment value estimate from comparable registered transactions near a point.
// Address by lat+lng OR parcelId (the parcel centroid is used); area (m²) is required.
export function getValuation(
  params: { lat?: number; lng?: number; parcelId?: string; area: number; rooms?: number; market?: "primary" | "secondary"; includeComps?: boolean },
  apiKey?: string,
): Promise<ApiResponse<ValuationResponse>> {
  return fetchApi("/api/v1/valuations", toQueryParams({
    lat: params.lat,
    lng: params.lng,
    parcelId: params.parcelId,
    area: params.area,
    rooms: params.rooms,
    market: params.market,
    // Tri-state collapse: a falsy includeComps (false OR undefined) omits the param → server default
    // (comps excluded). The tool layer always passes an explicit boolean, so this only matters for
    // future direct callers: pass true to include comps; anything else means "estimate only".
    includeComps: params.includeComps ? "true" : undefined,
  }), apiKey);
}

// ── Land valuation (comparable-sales undeveloped-land estimate) ─────

// One comparable transaction echoed by /valuations/land when includeComps is set. Mirrors the REST
// envelope (inputs.comparables[]); land comps carry raw mpzp_designations tokens, no label dictionary.
export interface LandValuationComparable {
  distance_m: number;
  transaction_date: string;
  area_m2: number;
  price_per_m2: number;
  mpzp_designations: string[] | null;
  district: string | null;
}

// Envelope from GET /api/valuations/land (comparable-sales undeveloped-land estimate). coverage:
// "covered" = an estimate was produced; "no_data" = too few comparables near the point or the area
// could not be determined. locked:true = no estimate is returned. result carries BOTH price_per_m2
// and price_per_ha. All estimate fields are null on no_data.
export interface LandValuationResponse {
  locked: boolean;
  location: { country_code: string; lat: number | null; lng: number | null; county_code: string | null };
  metric: string;
  currency: string;
  segment: {
    property_type: string;
    land_type: "plot" | "agricultural";
    area_m2: number | null;
    area_source: "cadastre" | "caller" | null;
    mpzp_designation: string[] | null;
  };
  result: {
    estimated_value: number | null;
    price_per_m2: number | null;
    price_per_ha: number | null;
    value_range_likely: { low: number | null; high: number | null };
    value_range_wide: { low: number | null; high: number | null };
    confidence: number | null;
    confidence_band: "high" | "medium" | "low" | null;
  };
  inputs: {
    comps_total: number;
    radius_m: number | null;
    window_months: number;
    comparables: LandValuationComparable[] | null;
  };
  quality: {
    coverage: "covered" | "no_data";
    as_of: string | null;
    ess: number | null;
    note: string;
  };
}

// GET /api/valuations/land — undeveloped-land value estimate from comparable registered transactions
// near a point. Address by lat+lng OR parcelId (the parcel centroid is used); area (m²) is required on
// the lat/lng path and read from the cadastre on the parcelId path when omitted.
export function getLandValuation(
  params: { lat?: number; lng?: number; parcelId?: string; area?: number; landType?: "plot" | "agricultural"; mpzpDesignation?: string; includeComps?: boolean },
  apiKey?: string,
): Promise<ApiResponse<LandValuationResponse>> {
  return fetchApi("/api/v1/valuations/land", toQueryParams({
    lat: params.lat,
    lng: params.lng,
    parcelId: params.parcelId,
    area: params.area,
    landType: params.landType,
    mpzpDesignation: params.mpzpDesignation,
    // Same tri-state collapse as getValuation: pass true to include comps; anything else is omitted.
    includeComps: params.includeComps ? "true" : undefined,
  }), apiKey);
}
