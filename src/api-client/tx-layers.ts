// Per-transaction layer endpoints: the deed record plus one breakdown per reference layer
// (flood, heritage, landslide, nature, transport, permits, subsurface, surroundings, ...).
import { channelSrc } from "../transport-mode.js";
import { fetchApi, type ApiResponse } from "./http.js";

// ── Deed record (per-transaction properties, shares, prices and objects) ──────────────

// The answer of the properties route as text: the API formats the deed record, this client prints it.
export interface DeedSheetResponse {
  // null: no such transaction or a locked answer.
  data: { sheet: string } | null;
  locked?: boolean;
}

// No encodeURIComponent, for the same reason as getBuildingBreakdown: the tool layer validates the id as a UUID.
export function getTransactionProperties(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<DeedSheetResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/properties/sheet`, { src: channelSrc() }, apiKey);
}

// ── Flood-zone breakdown (per-transaction, per-parcel) ──────────────

// One flood scenario carried inside a parcel row's `scenarios` array. Bounded: the hazard model has only a
// handful of scenario types (river/coastal at a few return periods, plus defence-failure variants).
// depthClass is always null: the hazard data carries no depth detail.
export interface FloodScenario {
  scenario: string | null;
  source: string | null;
  returnPeriod: number | null;
  severity: number;
  isLeveeFailure: boolean;
  depthClass: string | null;
}

// One linked parcel that sits in a mapped flood-hazard zone. Mirrors the /api/transactions/:id/flood row
// contract. TWO-STATE: a row exists ONLY for an in-zone parcel — absence of rows is never asserted as
// "safe". pct_in_zone is NUMERIC → string over the wire (formatters coerce). nearest_zone_m is a constant
// 0 placeholder — every row already intersects a zone, so there is no distance to report. depth_class is null.
export interface FloodBreakdownRow {
  flood_risk: "high" | "medium" | "low" | null;
  severity_rank: number | null;
  worst_scenario: string | null;
  source: string | null;
  depth_class: string | null;
  pct_in_zone: number | string | null;
  nearest_zone_m: number | null;
  scenarios: FloodScenario[] | null;
}

export interface FloodBreakdownResponse {
  data: FloodBreakdownRow[];
  truncated: boolean;
  coverage?: "covered" | "covered_no_data" | "not_covered";
  parcels_total?: number | null;
}

// No encodeURIComponent: the tool layer validates transactionId as a UUID (zod regex) before this runs,
// so it is always [0-9a-f-] — the sibling path-param wrappers here don't escape either.
export function getTransactionFlood(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<FloodBreakdownResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/flood`, undefined, apiKey);
}

// ── Heritage-listing breakdown (per-transaction, per-parcel) ────────

// One heritage entry carried inside a parcel row's `sites` array (capped server-side). Neutral EN
// labels mapped server-side; category is a bounded vocabulary (building, urban_layout, surroundings,
// cemetery, park, ensemble, landscape, other) — typed open (string) for forward compatibility, with
// 'other' as the server's fallback. name may be absent.
export interface HeritageSite {
  category: string;
  name?: string | null;
  function: string | null;
  period: string | null;
  entry_date: string | null;
}

// One linked parcel with a detected heritage listing. Mirrors the /api/transactions/:id/heritage row
// contract. TWO-STATE: a row exists ONLY when a listing was detected — absence of rows is never
// asserted as "not listed". pct_in_zone is NUMERIC → string over the wire (formatters coerce); it is
// null when only point/line-located entries matched (no areal geometry to measure coverage against).
export interface HeritageBreakdownRow {
  heritage_status: "listed" | "zone" | null;
  severity_rank: number | null;
  pct_in_zone: number | string | null;
  site_count: number | null;
  sites: HeritageSite[] | null;
}

export interface HeritageBreakdownResponse {
  data: HeritageBreakdownRow[];
  truncated: boolean;
  coverage?: "covered" | "covered_no_data" | "not_covered";
  parcels_total?: number | null;
}

// ── Landslide-zone breakdown (per-transaction, per-parcel) ──────────

// One mapped hazard record carried inside a parcel row's `zones` array. Bounded: only two kinds exist
// and records are deduplicated per (kind, source_version_date), so the array stays a handful of compact
// entries. source_version_date = the source-record VERSION date, NOT a survey/observation date.
export interface LandslideZone {
  kind: string | null;
  source_version_date: string | null;
}

// One linked parcel that intersects a mapped landslide-hazard zone (official 1:10,000-scale maps).
// Mirrors the /api/transactions/:id/landslide row contract. TWO-STATE: a row exists ONLY for an
// in-zone parcel — absence of rows is never asserted as "safe". pct_in_zone is NUMERIC → string over
// the wire (formatters coerce).
export interface LandslideBreakdownRow {
  landslide_risk: "landslide" | "threatened" | null;
  severity_rank: number | null;
  pct_in_zone: number | string | null;
  zones: LandslideZone[] | null;
}

export interface LandslideBreakdownResponse {
  data: LandslideBreakdownRow[];
  truncated: boolean;
  coverage?: "covered" | "covered_no_data" | "not_covered";
  parcels_total?: number | null;
}

// ── Nature (forest amenity + protected-area restriction) breakdown (per-transaction, per-parcel) ──────

// One protected natural area overlapping a parcel. form = canonical category (national_park, nature_reserve,
// natura2000_habitat/bird, landscape_park, protected_landscape, ecological_site, landscape_nature_complex,
// documentation_site, nature_monument_area, buffer_zone, other); name = the area's official name (public).
// buffer_zone is the belt around a park or reserve — reported, but never a statutory ban. overlap_pct =
// its share of the parcel (NUMERIC → string over the wire). Capped at 5 areas per parcel.
export interface NatureArea {
  form: string | null;
  name: string | null;
  overlap_pct: number | string | null;
}

// One linked parcel with a nature signal. Mirrors the /api/transactions/:id/nature row contract. A row
// exists ONLY when the parcel has a forest within 2 km OR overlaps a protected area — an empty list is never
// a statement that building is allowed. forest_distance_m: nearest forest in metres, 0 = the parcel overlaps
// forest (then forest_overlap_pct is set). protection_rank: sharpest overlapping form, 1 (national park) …
// 6 (other); null = none. building_restriction: 'statutory_ban' (rank 1-2, a build ban that follows directly
// from the Nature Protection Act) | 'conditional' (rank 3-6, depends on the establishing act) | null.
export interface NatureBreakdownRow {
  forest_distance_m: number | null;
  forest_overlap_pct: number | string | null;
  protection_rank: number | null;
  building_restriction: "statutory_ban" | "conditional" | null;
  protected_overlap_pct: number | string | null;
  protected_forms: string[] | null;
  protected_areas: NatureArea[] | null;
}

// Optional fields preserve older servers; an empty list alone cannot establish that all parcels were checked.
export interface NatureBreakdownResponse {
  data: NatureBreakdownRow[];
  truncated: boolean;
  coverage?: "covered" | "covered_no_data" | "not_covered";
  parcels_total?: number | null;
}

// ── Public-transport access breakdown (per-transaction, per-parcel) ─

// A row requires at least one mode within its distance cap; null means no stop of that mode within its cap,
// so null must not be interpreted as no transit access.
export interface TransitBreakdownRow {
  rail_distance_m: number | null;
  rail_stop_name: string | null;
  metro_distance_m: number | null;
  metro_stop_name: string | null;
  tram_distance_m: number | null;
  tram_stop_name: string | null;
  bus_distance_m: number | null;
  bus_stop_name: string | null;
}

export interface TransitBreakdownResponse {
  data: TransitBreakdownRow[];
  truncated: boolean;
  coverage?: "covered" | "covered_no_data" | "not_covered";
  parcels_total?: number | null;
}

// ── Building-permit breakdown (per-transaction, per-parcel) ──────────

// One closed case (permit with an issued decision, or notification accepted without objection).
// Carries no parcel identity. Codes are neutral English; dates are YYYY-MM-DD;
// notifications have no decision_date.
export interface PermitRecord {
  record_kind: "permit" | "notification";
  intent_type: string | null;
  object_category: string | null;
  works_type: string | null;
  status: string | null;
  decision_date: string | null;
  intake_date: string | null;
  authority: string | null;
  address_street: string | null;
  address_number: string | null;
  address_city: string | null;
  volume_m3: number | null;
}

export interface PermitsResponse {
  data: PermitRecord[];
  truncated: boolean;
  // Absent on an older service and on a locked response: callers fall back to the
  // neutral empty message. not_covered = no such transaction; covered_no_data = it exists but its
  // parcels have no registered case; covered = at least one case.
  coverage?: "covered" | "covered_no_data" | "not_covered";
  // Disclaimer, shipped on every response (including empty).
  note?: string;
}

// No encodeURIComponent: the tool layer validates transactionId as a UUID (zod regex) before this runs,
// so it is always [0-9a-f-] — the sibling path-param wrappers here don't escape either.
export function getTransactionHeritage(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<HeritageBreakdownResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/heritage`, undefined, apiKey);
}

// No encodeURIComponent: transactionId is zod-validated as a UUID at the tool layer (see above).
export function getTransactionLandslide(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<LandslideBreakdownResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/landslide`, undefined, apiKey);
}

// No encodeURIComponent: transactionId is zod-validated as a UUID at the tool layer (see above).
export function getTransactionNature(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<NatureBreakdownResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/nature`, undefined, apiKey);
}

// ── Subsurface breakdown (per-transaction, per-parcel) ──────────────

// One mapped mining terrain touching a linked parcel. status is the two-state (active = current,
// former = former); mineral_class is the deformation-risk classification. overlap_pct is NUMERIC →
// string over the wire (formatters coerce).
export interface SubsurfaceMiningTerrain {
  name: string | null;
  status: "active" | "former" | string | null;
  mineral_class: "subsidence" | "surface" | "fluid" | "other" | string | null;
  oversight_authority: string | null;
  valid_until: string | null;
  revoked_on: string | null;
  overlap_pct: number | string | null;
}

// One mapped major groundwater reservoir touching a linked parcel. number is the reservoir's public
// designation. documentation_status is the two-state (documented / undocumented). A reservoir's extent
// alone imposes NO restriction — no protection zone is published here.
export interface SubsurfaceGroundwaterBody {
  number: number | null;
  name: string | null;
  documentation_status: "documented" | "undocumented" | string | null;
  documented_year: number | null;
  depth_from_m: number | null;
  medium_type: string | null;
  overlap_pct: number | string | null;
}

// One linked parcel that overlaps a mining terrain OR a major groundwater reservoir. Mirrors the
// /api/transactions/:id/subsurface row contract. TWO-STATE: a row exists ONLY for an in-zone parcel —
// absence of rows is never asserted as "safe". Carries NO parcel identity.
export interface SubsurfaceBreakdownRow {
  mining_status: "active" | "former" | string | null;
  mineral_class: "subsidence" | "surface" | "fluid" | "other" | string | null;
  mining_overlap_pct: number | string | null;
  mining_terrains: SubsurfaceMiningTerrain[] | null;
  // The per-object list reached its 5-entry cap. NOT a claim that further objects exist: neither
  // derivation stores the pre-cap total, so "exactly five" and "more than five" are indistinguishable.
  // Optional because an older API build does not send it.
  mining_terrains_capped?: boolean | null;
  groundwater_status: "documented" | "undocumented" | string | null;
  groundwater_overlap_pct: number | string | null;
  groundwater_bodies: SubsurfaceGroundwaterBody[] | null;
  groundwater_bodies_capped?: boolean | null;
}

export interface SubsurfaceBreakdownResponse {
  data: SubsurfaceBreakdownRow[];
  truncated: boolean;
  coverage?: "covered" | "covered_no_data" | "not_covered";
  parcels_total?: number | null;
}

// No encodeURIComponent: transactionId is zod-validated as a UUID at the tool layer (see above).
export function getTransactionSubsurface(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<SubsurfaceBreakdownResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/subsurface`, undefined, apiKey);
}

// ── Surroundings (per-transaction, per-parcel nuisance distances) ───

// One linked plot with the distance (meters, from the plot boundary) to the nearest object of each
// nuisance category. TWO-STATE: a null distance = no such object within that category's search radius
// in the reference data — NEVER asserted as "none exists". assessed=false = the plot has not been
// evaluated yet (all distances null then). Distances may arrive as strings over the wire
// (formatters coerce), mirroring the flood row contract.
export interface SurroundingsRow {
  assessed: boolean;
  cemetery_distance_m: number | string | null;
  landfill_distance_m: number | string | null;
  sewage_treatment_distance_m: number | string | null;
  industrial_area_distance_m: number | string | null;
  industrial_plant_distance_m: number | string | null;
  livestock_farm_distance_m: number | string | null;
  // Overhead power lines, OPTIONAL on purpose: the service may omit these two keys entirely instead of
  // sending nulls. An absent key is no claim; a null would be the claim "nothing within the radius".
  // The formatter therefore skips a category whose key is missing, and shows it once it arrives.
  power_line_hv_distance_m?: number | string | null;
  power_line_ehv_distance_m?: number | string | null;
}

export interface SurroundingsResponse {
  data: SurroundingsRow[];
  truncated?: boolean;
}

// No encodeURIComponent: transactionId is zod-validated as a UUID at the tool layer (see above).
export function getTransactionSurroundings(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<SurroundingsResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/surroundings`, undefined, apiKey);
}

// ── Road access (per-transaction, per-parcel) ───────────────────────

// One linked plot with its road-access evidence. TWO-STATE: assessed=false = the plot has not been
// evaluated yet (every field null then, no statement either way). On an assessed plot a null distance
// means nothing of that kind was found inside the search radius — never a claim that none exists.
//
// access_indicator is GEOMETRIC EVIDENCE derived from carriageway centrelines in reference road-network
// data. It is deliberately three-state and never a boolean, because it does NOT determine legal access:
// the reference data models the axis of the carriageway rather than the edge of the right of way, and a
// legal right of access is frequently an easement recorded in the land register, which this service does
// not hold. access_rule_version identifies the classification rule that produced the indicator, so a
// later recalibration is visible to a client instead of silently changing the meaning of the field.
export interface RoadsBreakdownRow {
  assessed: boolean;
  access_indicator: "likely" | "uncertain" | "unlikely" | string | null;
  access_rule_version: number | null;
  public_road_distance_m: number | string | null;
  /** Distance to the estimated carriageway EDGE. null = the source carries no width; no median is substituted. */
  public_road_edge_distance_m: number | string | null;
  public_road_category: "national" | "voivodeship" | "county" | "municipal" | string | null;
  public_road_class: "motorway" | "expressway" | "main_accelerated" | "main" | "collector" | "local" | "access" | "other" | string | null;
  /** false = the road crosses on a viaduct or runs in a tunnel, i.e. it passes the plot over or under it. */
  public_road_at_grade: boolean | null;
  any_road_distance_m: number | string | null;
  major_road_distance_m: number | string | null;
  source_as_of: string | null;
}

export interface RoadsBreakdownResponse {
  data: RoadsBreakdownRow[];
  truncated?: boolean;
}

// No encodeURIComponent: transactionId is zod-validated as a UUID at the tool layer (see above).
export function getTransactionRoads(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<RoadsBreakdownResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/roads`, undefined, apiKey);
}

// No encodeURIComponent: transactionId is zod-validated as a UUID at the tool layer (see above).
export function getTransactionTransit(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<TransitBreakdownResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/transit`, undefined, apiKey);
}

// No encodeURIComponent: transactionId is zod-validated as a UUID at the tool layer (see above).
export function getTransactionPermits(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<PermitsResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/permits`, undefined, apiKey);
}

// ── General-plan (POG) planning-zone breakdown (per-transaction) ────

// One planning-zone or overlay row for a transaction's land. kind = 'zone' (a base planning zone,
// carrying a symbol + name + building parameters) or an overlay area ('infill_area' = an infill
// development area / obszar uzupełnienia zabudowy, 'downtown_area' = a central-development area);
// overlays carry a coverage share only, no symbol/parameters. pct_of_parcel and the four building
// parameters are numeric but may arrive as strings over the wire (formatters coerce). params_mixed =
// this row merges sub-zones of one symbol whose building parameters were not all in agreement, so an
// ambiguous parameter is reported as null rather than guessed. parcel_ord is an opaque 1..N ordinal
// grouping the rows of one land parcel (no cadastral identity): a transaction spanning several parcels
// repeats a zone symbol once per parcel, and parcel_ord is what tells those repetitions apart.
export interface PlanningRow {
  parcel_ord: number;
  kind: string;
  zone_symbol: string | null;
  zone_name: string | null;
  pct_of_parcel: number | string | null;
  max_building_height_m: number | string | null;
  max_development_intensity: number | string | null;
  max_built_up_coverage_pct: number | string | null;
  min_bio_active_area_pct: number | string | null;
  params_mixed: boolean;
  effective_from: string | null;
}

// Response of /api/transactions/:id/planning. THREE-STATE coverage (NOT the two-state hazard pattern):
//   'covered'         — planning-zone data was returned for the transaction's land (data non-empty)
//   'covered_no_data' — the municipality has an adopted general plan, but no zone data covers these
//                       parcels in our sources yet (data empty, but the municipality is mapped)
//   'not_covered'     — no published general-plan data for this municipality yet (data empty)
// 'not_covered' is NEVER a claim that the municipality has no plan — coverage grows as plans are
// adopted and published nationwide. parcels_total / parcels_covered are the coverage counters.
export interface PlanningResponse {
  data: PlanningRow[];
  truncated: boolean;
  coverage: "covered" | "covered_no_data" | "not_covered";
  parcels_total: number;
  parcels_covered: number;
  note: string | null;
}

// No encodeURIComponent: transactionId is zod-validated as a UUID at the tool layer (see above).
export function getTransactionPlanning(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<PlanningResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/planning`, undefined, apiKey);
}

// ── Farmland (agricultural land-eligibility) breakdown (per-transaction, per-parcel) ──

// One linked parcel matched against official nationwide agricultural land-eligibility data (updated
// weekly). eligible_area_m2 = the eligible agricultural area matched onto the parcel; feature_count = how
// many source features compose it; pct_of_parcel = that area as a share of the parcel's measured area
// (integer 0–100), or null when the parcel's measured area is unavailable. TWO-STATE: a row exists ONLY
// for a parcel with a positive matched area — absence of a row is never asserted as "not agricultural".
export interface FarmlandRow {
  eligible_area_m2: number;
  pct_of_parcel: number | null;
  feature_count: number;
}

// Response envelope. Diverges from the sibling {data,truncated} shape on purpose: the coverage counters
// and freshness date carry signal this layer needs. parcels_total = linked parcels; parcels_with_data =
// linked parcels with a matched eligible area; as_of = the source snapshot date (YYYY-MM-DD), null when
// there are no rows.
export interface FarmlandResponse {
  data: FarmlandRow[];
  truncated: boolean;
  parcels_total: number;
  parcels_with_data: number;
  as_of: string | null;
}

// No encodeURIComponent: transactionId is zod-validated as a UUID at the tool layer (see above).
export function getTransactionFarmland(
  transactionId: string,
  apiKey?: string,
): Promise<ApiResponse<FarmlandResponse>> {
  return fetchApi(`/api/v1/transactions/${transactionId}/farmland`, undefined, apiKey);
}
