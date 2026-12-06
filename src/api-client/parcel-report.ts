// Per-parcel report endpoints: the composite dossier (presets), land class and local plans.
import { fetchApi, type ApiResponse } from "./http.js";
import type { DemographicsIndicator, InfraTender } from "./metrics.js";

// ── Parcel report (composite dossier) ───────────────────────────────

// One price level (county or locality) inside market_context. coverage is the STATISTICAL canon
// (full/low_sample/suppressed/no_data), NOT the four-state — a context section, not a per-parcel one.
// median_price_per_m2 is null when suppressed (too few sales) or no_data. n = the sample size behind it.
// by_property_type is optional: a service that predates the per-type split does not send it.
export interface ReportMarketLevel {
  coverage: string;
  median_price_per_m2: number | null;
  n: number;
  county_code?: string | null;
  district?: string | null;
  gmina_teryt?: string | null;
  by_property_type?: ReportMarketByType;
}

// Median for one property type at one level (same statistical canon as the level itself).
export interface ReportMarketTypeLevel {
  property_type?: string;
  coverage: string;
  median_price_per_m2: number | null;
  n: number;
}

// Per-type medians keyed by snake_case type name. Each key may be absent on a partial response.
export interface ReportMarketByType {
  land?: ReportMarketTypeLevel;
  developed_land?: ReportMarketTypeLevel;
  building?: ReportMarketTypeLevel;
  unit?: ReportMarketTypeLevel;
}

// Local price context: 12-month median zł/m² at the county and locality (gmina) grain, per property type.
// coverage rolls up the levels (statistical canon). as_of is null here (aggregates carry no per-location
// freshness marker). period and calculation are optional: an older service does not send them.
export interface ReportMarketContext {
  coverage: string;
  as_of: string | null;
  county: ReportMarketLevel;
  locality: ReportMarketLevel;
  period?: { from: string; to: string };
  calculation?: Record<string, unknown>;
  note?: string | null;
}

// The demographics half of location_context: a headline GUS subset for the gmina. coverage is the
// statistical canon (full/no_data). indicators is a name-keyed map (empty when no_data).
export interface ReportDemographicsSection {
  coverage: string;
  as_of: string | null;
  name: string | null;
  indicators: Record<string, DemographicsIndicator>;
}

// The infrastructure-signals half of location_context: the three upcoming-investment overlays for the
// gmina. coverage is full/partial/no_data (statistical canon). Shape mirrors InfrastructureSignalsResponse
// minus its `location` envelope (the gmina identity lives on location_context.gmina_teryt).
export interface ReportInfraSection {
  coverage: string;
  as_of: string | null;
  gmina_name: string | null;
  tenders: { window_months: number; by_category: Record<string, number>; recent: InfraTender[]; truncated: boolean };
  kposk: { in_agglomeration: boolean; agglomerations: Array<{ name: string; rlm: number | null }>; truncated: boolean };
  capex: { by_year: Record<string, unknown> };
  note?: string | null;
}

// Nearby designation signal: the distribution of plan designations recorded in RCN deed data for nearby
// land transactions. A neighbourhood signal, never a determination for the parcel. coverage is
// full / low_sample / no_data (statistical canon); `reason` says why a state carries no dominant value.
export interface ReportDesignationContext {
  coverage: string;
  as_of: string | null;
  reason: string | null;
  dominant: { designation: string; n: number; share: number } | null;
  confidence: "high" | "medium" | "low" | null;
  distribution: Array<{ designation: string; n: number }>;
  n_transactions: number;
  n_informative: number;
  n_no_plan_recorded: number;
  date_from: string | null;
  date_to: string | null;
  radius_m: number | null;
  window_years: number;
  property_types: number[];
  query_truncated: boolean;
  distribution_truncated: boolean;
  note?: string | null;
}

// Parcel outline geometry (shape): size, compactness, bounding rectangle, inscribed circle, boundary-inset
// figures and a shape class, all from the cadastral outline only. coverage is full / no_data (statistical canon).
export interface ReportShapeInset {
  distance_m: number;
  area_m2: number;
  part_count: number;
  largest_part_mbr_width_m: number | null;
  largest_part_mbr_length_m: number | null;
  mic_diameter_m: number | null;
}

export interface ReportShape {
  coverage: string;
  as_of: string | null;
  reason: string | null;
  area_m2_geom: number | null;
  perimeter_m: number | null;
  compactness_polsby_popper: number | null;
  mbr_width_m: number | null;
  mbr_length_m: number | null;
  elongation: number | null;
  rectangularity: number | null;
  long_axis_azimuth_deg: number | null;
  part_count: number | null;
  max_inscribed_circle_diameter_m: number | null;
  // Present only when the inscribed-circle diameter is null.
  mic_status?: "unavailable";
  shape_class: "rectangular" | "near_rectangular" | "elongated" | "irregular" | null;
  outline_sides_m: number[] | null;
  boundary_inset: ReportShapeInset[];
  note?: string | null;
}

// Municipal context: the demographics + infrastructure-signals bundle for the parcel's gmina. coverage
// rolls up the two sub-sections (statistical canon). gmina_teryt is null for a parcel with no cadastral id.
export interface ReportLocationContext {
  coverage: string;
  as_of: string | null;
  gmina_teryt: string | null;
  demographics: ReportDemographicsSection;
  infra_signals: ReportInfraSection;
  note?: string | null;
}

// One per-parcel enrichment section (flood/heritage/landslide/surroundings/transit/planning/buildings/
// permits/farmland/transactions). Every section carries its own FOUR-STATE coverage + as_of, then its
// layer-specific fields. Typed open (index signature) because each layer contributes a different field
// set — the formatter reads coverage/as_of plus a handful of known keys defensively.
export interface ReportSection {
  coverage: string;
  as_of: string | null;
  note?: string | null;
  [key: string]: unknown;
}

// mpzp / land_class: the parcel core plus that one section only.
export type ReportPreset = "full" | "zoning" | "mpzp" | "land_class";

// Envelope from GET /api/parcels/:key/report — the composite parcel dossier. Top-level `coverage` is the
// four-state of the parcel CORE (covered / not_covered / not_computed). `sections` bundles the enrichment
// layers + transaction history (each four-state, except `mpzp`: in_plan / no_plan / unknown / not_computed)
// and the context sections (statistical canon). `billing`
// carries the net outcome: charged + refunded (their sum is the gross for a non-demo caller) and a `rule`
// naming why (full / core_floor / total_miss_refund / not_computed_refund / disabled / demo).
export interface ParcelReportResponse {
  parcel: {
    id: string | null;
    parcel_id: string | null;
    parcel_key: string | null;
    district?: string | null;
    county_code?: string | null;
    county_name?: string | null;
    voivodeship_name?: string | null;
    parcel_number?: string | null;
    area_m2?: number | null;
    land_use?: string | null;
    mpzp_designation?: string | null;
    has_geometry?: boolean;
    centroid?: { lat: number; lng: number } | null;
  };
  coverage: string;
  as_of: string | null;
  // Echo of the requested preset; an older server omits it (read as "full").
  preset?: ReportPreset;
  // Sent only with preset=zoning: which of the three planning sections is binding.
  planning_sources_note?: string;
  // Every section is optional: preset=zoning carries only mpzp, planning and designation_context, a
  // single-section preset only its own, and an older server omits the sections it does not know.
  // The formatter skips an absent section.
  sections: {
    transactions?: ReportSection;
    flood?: ReportSection;
    heritage?: ReportSection;
    landslide?: ReportSection;
    subsurface?: ReportSection;
    surroundings?: ReportSection;
    transit?: ReportSection;
    planning?: ReportSection;
    mpzp?: ReportSection;
    buildings?: ReportSection;
    permits?: ReportSection;
    farmland?: ReportSection;
    land_class?: ReportSection;
    nature?: ReportSection;
    roads?: ReportSection;
    market_context?: ReportMarketContext;
    location_context?: ReportLocationContext;
    designation_context?: ReportDesignationContext;
    shape?: ReportShape;
  };
  billing: { charged: number; refunded: number; rule: string };
  note?: string | null;
}

// GET /api/parcels/:key/report — the whole parcel dossier in one call. The path key must be the URL-safe
// dash form (a '/' in the number segment becomes '-'); we normalise a raw-slash id here so callers can pass
// the natural '142907_2.0014.342/5' form. A UUID passes through unchanged. The billing outcome is on the
// response (billing.rule). `preset` goes on the wire only when given, so the default call is unchanged.
export function getParcelReport(
  parcelKey: string,
  apiKey?: string,
  preset?: ReportPreset,
): Promise<ApiResponse<ParcelReportResponse>> {
  const urlKey = parcelKey.trim().replace(/\//g, "-");
  return fetchApi(`/api/v1/parcels/${encodeURIComponent(urlKey)}/report`, preset ? { preset } : undefined, apiKey);
}

// Envelope from GET /api/parcels/:key/land-class — the standalone land-use / soil-quality layer. Same
// fields the report's land_class section carries, one level up. The sets are exhaustive for the parcel and
// carry NO per-category area: the source records none, so nothing here can name a prevailing category.
export interface ParcelLandClassResponse {
  parcel: { id: string | null; parcel_id: string | null; parcel_key: string | null };
  coverage: string;
  as_of: string | null;
  use_codes: string[];
  use_names: string[];
  soil_classes: string[];
  protected_class_present: boolean;
  in_city: boolean | null;
  legal_note: string | null;
  legal_state_as_of: string | null;
  note?: string | null;
}

// GET /api/parcels/:key/land-class — the classification and its re-designation consequences for one
// parcel. Key handling matches getParcelReport: the path takes the URL-safe dash form, so a raw '/' in the
// number segment is normalised here and a UUID passes through.
export function getParcelLandClass(
  parcelKey: string,
  apiKey?: string,
): Promise<ApiResponse<ParcelLandClassResponse>> {
  const urlKey = parcelKey.trim().replace(/\//g, "-");
  return fetchApi(`/api/v1/parcels/${encodeURIComponent(urlKey)}/land-class`, undefined, apiKey);
}

// One local plan (MPZP) that overlaps the parcel above the reporting threshold. `status` is in_force only
// on positive evidence (status_basis says which); `source` is a fixed label (national register or municipal).
export interface ParcelMpzpPlan {
  title: string | null;
  resolution_number: string | null;
  resolution_date: string | null;
  status: string;
  status_basis: string;
  effective_from: string | null;
  pct_of_parcel: number | null;
  links: { resolution: string | null; drawing: string | null };
  source: string;
  checked_at: string;
}

// A designation exactly as the municipality words it. Present only inside an in-force plan.
export interface ParcelMpzpDesignation {
  label: string | null;
  description: string | null;
  pct_of_parcel: number | null;
  source: string;
}

// A pointer to another call that supplements this answer. Sent only when the server has one (a plan
// status it cannot establish); `path` is a REST path, never shown to the assistant.
export interface ParcelMpzpSeeAlso {
  preset: string;
  path: string;
  reason: string;
}

// Envelope from GET /api/parcels/:key/mpzp. `coverage` has its own vocabulary: in_plan / no_plan / unknown /
// not_computed. `plans` lists every overlapping plan with its status, in force or not. The two coverage
// fields are optional (an older server omits them) and null unless `coverage` is in_plan with an outline.
export interface ParcelMpzpResponse {
  parcel: { id: string | null; parcel_id: string | null; parcel_key: string | null };
  coverage: string;
  as_of: string | null;
  plans: ParcelMpzpPlan[];
  designations: ParcelMpzpDesignation[];
  truncated: boolean;
  in_force_pct_of_parcel?: number | null;
  partial_coverage?: boolean | null;
  see_also?: ParcelMpzpSeeAlso[];
  note?: string | null;
}

// GET /api/parcels/:key/mpzp — the local plans covering one parcel. Key handling matches getParcelLandClass.
export function getParcelMpzp(
  parcelKey: string,
  apiKey?: string,
): Promise<ApiResponse<ParcelMpzpResponse>> {
  const urlKey = parcelKey.trim().replace(/\//g, "-");
  return fetchApi(`/api/v1/parcels/${encodeURIComponent(urlKey)}/mpzp`, undefined, apiKey);
}
