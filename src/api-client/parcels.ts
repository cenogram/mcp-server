// Parcel endpoints: search, collections in an area, street catalogue and resolve to a cadastral id.
import { fetchApi, fetchApiPost, toQueryParams, type ApiResponse } from "./http.js";

// ── Parcel search ──────────────────────────────────────────────────

export interface ParcelSearchResult {
  // Optional in the server contract. This client always calls with an API key, so in practice it is
  // present — typed optional anyway, to keep the formatter honest if that ever changes.
  parcel_id?: string;
  district: string | null;
  area_m2: number | null;
  lat: number;
  lng: number;
}

export interface ParcelSearchResponse {
  results: ParcelSearchResult[];
  corpus_coverage?: CorpusCoverage | null;
}

export function searchParcels(
  q: string,
  limit?: number,
  apiKey?: string,
): Promise<ApiResponse<ParcelSearchResponse>> {
  return fetchApi("/api/v1/parcels/search", toQueryParams({ q, limit }), apiKey);
}

// ── Parcel collections (an area or an administrative filter → many parcels) ─────────

// One row of the light collection. It carries what is needed to POINT at a parcel — identifiers,
// centroid, district — and deliberately neither the outline nor the surface: the outline is what the
// geometric collections return, and the registered surface is a field of the single-parcel endpoint.
//
// parcel_id / parcel_key are nullable (null = not available to this caller); the server always sends
// the key, so a renderer handles null rather than testing for absence.
// lat/lng are null for a parcel without an outline: reachable through the administrative filters, not the spatial ones.
export interface ParcelListRow {
  id: string;
  parcel_id: string | null;
  parcel_key: string | null;
  district: string | null;
  lat: number | null;
  lng: number | null;
  // The street address held for the parcel. Present on EVERY row, whether or not the request
  // mentioned an address, so a renderer never has to test which question was asked.
  //
  // address_source is the provenance and is never omitted: 'rcn' = the street is the one on record
  // for this parcel; 'approx_high'/'approx_low' = we worked it out for a parcel the record left
  // without one, at the stated confidence; 'address_point' = the street search on the record came
  // back empty and this number was found instead on an official address point that falls inside the
  // parcel (a deed number, not this one, may still be on record for it); 'none' = we hold no street
  // either way, and then `street` and `building_number` are both null. Surfaced so an approximated or
  // address-point street is never quoted as a recorded one.
  street?: string | null;
  building_number?: string | null;
  address_source?: "rcn" | "approx_high" | "approx_low" | "address_point" | "none" | null;
}

// Cursor paging. has_more says whether more rows remain; next_cursor is present ONLY when they do,
// and its contents are the server's to change — pass it back unchanged and never parse it. There is
// no total and no page number: an exact count would undo the limit that keeps the scan bounded.
// Measured share of the cadastral register behind the answer above, for the counties the query addressed.
// A short list reports the parcels held, not the land.
//
// The figures are null for an area query (bounding box, circle, drawn shape), where no per-county
// share applies. The whole block may be null when no measurement is available.
export interface CorpusCoverage {
  basis: string;
  held_parcels: number | null;
  source_parcels: number | null;
  held_pct: number | null;
  counties: number | null;
  as_of: string | null;
  note: string;
}

export interface ParcelListResponse {
  data: ParcelListRow[];
  pagination: { limit: number; has_more: boolean; next_cursor?: string };
  corpus_coverage?: CorpusCoverage | null;
  // Present only on an empty `street` page: close catalogue names to retry (streets) or the numbers
  // recorded on a street when the given buildingNumber missed (building_numbers). `hint` is the
  // human-facing sentence the server built for the same case; suggestions carry the actionable form.
  suggestions?: { streets?: string[]; building_numbers?: string[] };
  hint?: string;
}

export interface ParcelListParams {
  location?: string;
  teryt?: string;
  bbox?: string;
  lat?: number;
  lng?: number;
  radiusKm?: number;
  minArea?: number;
  maxArea?: number;
  street?: string;
  buildingNumber?: string;
  limit?: number;
  cursor?: string;
}

export function listParcels(
  p: ParcelListParams,
  apiKey?: string,
): Promise<ApiResponse<ParcelListResponse>> {
  return fetchApi("/api/v1/parcels", toQueryParams({
    location: p.location,
    teryt: p.teryt,
    bbox: p.bbox,
    lat: p.lat,
    lng: p.lng,
    radiusKm: p.radiusKm,
    minArea: p.minArea,
    maxArea: p.maxArea,
    street: p.street,
    buildingNumber: p.buildingNumber,
    limit: p.limit,
    cursor: p.cursor,
  }), apiKey);
}

// ── Street catalogue (a scope → the street names we hold inside it) ─────────

// One catalogue entry. `address_source` has only TWO values here, not the four a parcel row carries:
// a confidence band belongs to one parcel's derived street, not to a name, and stating one for a
// name would be a number about nothing. 'rcn' = the name is on record; 'approx' = we derived it for
// parcels the record left without a street.
export interface StreetListRow {
  street: string;
  address_source: "rcn" | "approx";
}

// has_more with no cursor, deliberately: this answers a typeahead, and the reply to "too many
// matches" is another character, not another page.
export interface StreetListResponse {
  data: StreetListRow[];
  // The scope the answer used, echoed back: several requests can be in flight and they return out
  // of order, so without this there is nothing to match an answer to its question. `resolved_from`
  // is the only way to see that a NAME resolved to a county rather than to the district or village
  // the caller meant.
  scope: { teryt: string; resolved_from: "teryt" | "location" };
  pagination: { limit: number; has_more: boolean };
}

// No tool calls this — the catalogue answers over REST only. The scope it takes is a name OR a code,
// the same pair the parcel collection accepts, so a caller that can scope one can scope the other.
export function getStreets(
  scope: { q: string; teryt?: string; location?: string },
  apiKey?: string,
): Promise<ApiResponse<StreetListResponse>> {
  return fetchApi("/api/v1/streets", toQueryParams({ ...scope }), apiKey);
}

// One feature of a geometric parcel collection. `geometry` is GeoJSON in WGS84; its `coordinates`
// are typed as unknown on purpose, because the same route can answer with a Polygon or a
// MultiPolygon and a narrower type here would be a lie the renderer then has to work around.
export interface ParcelFeature {
  type: "Feature";
  geometry: { type: string; coordinates: unknown } | null;
  properties: {
    id: string;
    parcel_id: string | null;
    parcel_key: string | null;
    district: string | null;
  };
}

// truncated = more parcels matched in that area than the limit returns, and the features returned
// are an ARBITRARY subset (not the first, nearest or largest). It describes the result set, not the area:
// `truncated: false` does not mean the area contains exactly these parcels (see corpus_coverage).
// No cursor and no total here either: the geometric collections have no stable ordering to page through.
export interface ParcelFeatureCollection {
  type: "FeatureCollection";
  truncated: boolean;
  features: ParcelFeature[];
  corpus_coverage?: CorpusCoverage | null;
}

export function getParcelsMap(
  bbox: string,
  limit: number | undefined,
  apiKey?: string,
): Promise<ApiResponse<ParcelFeatureCollection>> {
  return fetchApi("/api/v1/parcels/map", toQueryParams({ bbox, limit }), apiKey);
}

export function searchParcelsByPolygon(
  polygon: { type: "Polygon"; coordinates: number[][][] },
  limit: number | undefined,
  apiKey?: string,
): Promise<ApiResponse<ParcelFeatureCollection>> {
  const body: Record<string, unknown> = { polygon };
  if (limit != null) body.limit = limit;
  return fetchApiPost("/api/v1/parcels/spatial", body, apiKey);
}

// ── Parcel resolve (discovery → cadastral identity) ─────────────────

// One candidate returned by /parcels/resolve. parcel_id/parcel_key are the cadastral identity; nullable
// (null = not available to this caller), so guard against null at the render layer. county_code = the 4-digit prefix of the id.
export interface ParcelResolveMatch {
  id: string;
  parcel_id: string | null;
  parcel_key: string | null;
  district: string | null;
  county_code: string | null;
  parcel_number: string | null;
  area_m2: number | null;
  has_geometry: boolean;
  centroid: { lat: number; lng: number } | null;
  // Optional: absent from older servers. road_parcel is true (roads only), false (another use on
  // record) or null (no land-use record, which is not "not a road").
  precinct_code?: string | null;
  precinct_name?: string | null;
  road_parcel?: boolean | null;
}

// Envelope from /parcels/resolve. coverage: covered = ≥1 match; not_covered = no confirmed parcel;
// not_computed = the lookup could not be completed, so nothing is claimed either way
// (a live confirmation that failed, or a name search too broad to finish). The three are
// not interchangeable: not_covered asserts an absence, not_computed asserts nothing.
// as_of = freshness of our cadastral copy (a global value; matches may span areas).
export interface ParcelResolveResponse {
  query: { mode: string; q?: string; parcelId?: string; lat?: number; lng?: number };
  coverage: "covered" | "not_covered" | "not_computed";
  as_of: string | null;
  matches: ParcelResolveMatch[];
  truncated: boolean;
  corpus_coverage?: CorpusCoverage | null;
}

export interface ResolveParcelParams {
  q?: string;
  parcelId?: string;
  lat?: number;
  lng?: number;
}

// Exactly one of q / parcelId / (lat+lng) — enforced by the caller (tool layer) and the server.
export function resolveParcel(
  params: ResolveParcelParams,
  apiKey?: string,
): Promise<ApiResponse<ParcelResolveResponse>> {
  return fetchApi("/api/v1/parcels/resolve", toQueryParams({
    q: params.q,
    parcelId: params.parcelId,
    lat: params.lat,
    lng: params.lng,
  }), apiKey);
}
