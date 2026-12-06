// Specs of the parcel answers the client parses, each pinned to its type by `satisfies`.
// Checked against captured answers in parcel-contract.test.ts; geometry coordinates get their own check there.
import type {
  CorpusCoverage, ParcelFeature, ParcelFeatureCollection, ParcelListResponse, ParcelListRow, ParcelResolveMatch,
  ParcelResolveResponse, ParcelSearchResponse, ParcelSearchResult,
} from "../../api-client.js";
import type { Spec } from "./shapeSpec.js";

export const CORPUS_COVERAGE_SPEC = {
  basis: { kinds: { string: true } },
  held_parcels: { kinds: { number: true, null: true } },
  source_parcels: { kinds: { number: true, null: true } },
  held_pct: { kinds: { number: true, null: true } },
  counties: { kinds: { number: true, null: true } },
  as_of: { kinds: { string: true, null: true } },
  note: { kinds: { string: true } },
} satisfies Spec<CorpusCoverage>;

// `corpus_coverage` stays a literal in each spec below: a shared constant escapes the excess-kind check of `satisfies`.

/** One GET /parcels/search result. */
export const PARCEL_SEARCH_RESULT_SPEC = {
  parcel_id: { kinds: { string: true }, optional: true },
  district: { kinds: { string: true, null: true } },
  area_m2: { kinds: { number: true, null: true } },
  lat: { kinds: { number: true } },
  lng: { kinds: { number: true } },
} satisfies Spec<ParcelSearchResult>;

export const PARCEL_SEARCH_RESPONSE_SPEC = {
  results: { kinds: { array: true }, items: { kinds: { object: true }, object: PARCEL_SEARCH_RESULT_SPEC } },
  corpus_coverage: { kinds: { object: true, null: true }, object: CORPUS_COVERAGE_SPEC, optional: true },
} satisfies Spec<ParcelSearchResponse>;

/** One /parcels/resolve candidate. */
export const PARCEL_RESOLVE_MATCH_SPEC = {
  id: { kinds: { string: true } },
  parcel_id: { kinds: { string: true, null: true } },
  parcel_key: { kinds: { string: true, null: true } },
  district: { kinds: { string: true, null: true } },
  county_code: { kinds: { string: true, null: true } },
  parcel_number: { kinds: { string: true, null: true } },
  area_m2: { kinds: { number: true, null: true } },
  has_geometry: { kinds: { boolean: true } },
  centroid: {
    kinds: { object: true, null: true },
    object: { lat: { kinds: { number: true } }, lng: { kinds: { number: true } } },
  },
  precinct_code: { kinds: { string: true, null: true }, optional: true },
  precinct_name: { kinds: { string: true, null: true }, optional: true },
  road_parcel: { kinds: { boolean: true, null: true }, optional: true },
} satisfies Spec<ParcelResolveMatch>;

/** The /parcels/resolve envelope. */
export const PARCEL_RESOLVE_RESPONSE_SPEC = {
  query: {
    kinds: { object: true },
    object: {
      mode: { kinds: { string: true } },
      q: { kinds: { string: true }, optional: true },
      parcelId: { kinds: { string: true }, optional: true },
      lat: { kinds: { number: true }, optional: true },
      lng: { kinds: { number: true }, optional: true },
    },
  },
  coverage: { kinds: { string: true }, values: { covered: true, not_covered: true, not_computed: true } },
  as_of: { kinds: { string: true, null: true } },
  matches: { kinds: { array: true }, items: { kinds: { object: true }, object: PARCEL_RESOLVE_MATCH_SPEC } },
  truncated: { kinds: { boolean: true } },
  corpus_coverage: { kinds: { object: true, null: true }, object: CORPUS_COVERAGE_SPEC, optional: true },
} satisfies Spec<ParcelResolveResponse>;

/** One GET /parcels row (the light list). */
export const PARCEL_LIST_ROW_SPEC = {
  id: { kinds: { string: true } },
  parcel_id: { kinds: { string: true, null: true } },
  parcel_key: { kinds: { string: true, null: true } },
  district: { kinds: { string: true, null: true } },
  lat: { kinds: { number: true, null: true } },
  lng: { kinds: { number: true, null: true } },
  street: { kinds: { string: true, null: true }, optional: true },
  building_number: { kinds: { string: true, null: true }, optional: true },
  address_source: {
    kinds: { string: true, null: true },
    values: { rcn: true, approx_high: true, approx_low: true, address_point: true, none: true },
    optional: true,
  },
} satisfies Spec<ParcelListRow>;

export const PARCEL_LIST_RESPONSE_SPEC = {
  data: { kinds: { array: true }, items: { kinds: { object: true }, object: PARCEL_LIST_ROW_SPEC } },
  pagination: {
    kinds: { object: true },
    object: {
      limit: { kinds: { number: true } },
      has_more: { kinds: { boolean: true } },
      next_cursor: { kinds: { string: true }, optional: true },
    },
  },
  corpus_coverage: { kinds: { object: true, null: true }, object: CORPUS_COVERAGE_SPEC, optional: true },
  suggestions: {
    kinds: { object: true },
    object: {
      streets: { kinds: { array: true }, items: { kinds: { string: true } }, optional: true },
      building_numbers: { kinds: { array: true }, items: { kinds: { string: true } }, optional: true },
    },
    optional: true,
  },
  hint: { kinds: { string: true }, optional: true },
} satisfies Spec<ParcelListResponse>;

/** One feature of GET /parcels/map and POST /parcels/spatial. */
export const PARCEL_FEATURE_SPEC = {
  type: { kinds: { string: true }, values: { Feature: true } },
  geometry: {
    kinds: { object: true, null: true },
    object: { type: { kinds: { string: true } }, coordinates: { kinds: { unknown: true } } },
  },
  properties: {
    kinds: { object: true },
    object: {
      id: { kinds: { string: true } },
      parcel_id: { kinds: { string: true, null: true } },
      parcel_key: { kinds: { string: true, null: true } },
      district: { kinds: { string: true, null: true } },
    },
  },
} satisfies Spec<ParcelFeature>;

export const PARCEL_FEATURE_COLLECTION_SPEC = {
  type: { kinds: { string: true }, values: { FeatureCollection: true } },
  truncated: { kinds: { boolean: true } },
  features: { kinds: { array: true }, items: { kinds: { object: true }, object: PARCEL_FEATURE_SPEC } },
  corpus_coverage: { kinds: { object: true, null: true }, object: CORPUS_COVERAGE_SPEC, optional: true },
} satisfies Spec<ParcelFeatureCollection>;
