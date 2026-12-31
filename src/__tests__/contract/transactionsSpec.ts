// Specs of the transactions answers the client parses, each pinned to its type by `satisfies`.
// Checked against captured answers in tx-contract.test.ts; NUMERIC fields are typed `number | string`.
import type {
  SpatialFeature, SpatialFeatureProperties, SpatialSearchResponse, Transaction, TransactionsResponse,
  TransactionsSummary, YearSeriesRow, YearSeriesSummary,
} from "../../api-client.js";
import type { Spec } from "./shapeSpec.js";
import { MARKET_CALCULATION } from "./statsSpec.js";

/** One GET /transactions row. */
export const TRANSACTION_SPEC = {
  id: { kinds: { string: true } },
  // Undated deeds are null; NUMERIC columns come as decimal strings.
  transaction_date: { kinds: { string: true, null: true } },
  property_type: { kinds: { number: true } },
  transaction_type: { kinds: { number: true, null: true }, optional: true },
  market_type: { kinds: { number: true, null: true } },
  price_gross: { kinds: { number: true, string: true, null: true } },
  usable_area_m2: { kinds: { number: true, string: true, null: true } },
  price_per_m2: { kinds: { number: true, string: true, null: true } },
  // Open enum: no `values`, an unknown basis must not fail the contract.
  price_m2_amount: { kinds: { number: true, string: true, null: true }, optional: true },
  price_m2_amount_basis: { kinds: { string: true, null: true }, optional: true },
  rooms: { kinds: { number: true, null: true } },
  floor: { kinds: { number: true, null: true } },
  district: { kinds: { string: true, null: true } },
  street: { kinds: { string: true, null: true } },
  address_source: { kinds: { string: true, null: true }, values: { rcn: true, approx_high: true, approx_low: true, none: true }, optional: true },
  building_number: { kinds: { string: true, null: true } },
  address_match: { kinds: { string: true }, values: { registry: true, address_point: true }, optional: true },
  city: { kinds: { string: true, null: true } },
  parcel_area: { kinds: { number: true, string: true, null: true } },
  unit_function: { kinds: { number: true, null: true } },
  is_garage: { kinds: { boolean: true, null: true }, optional: true },
  area_basis: { kinds: { string: true, null: true }, values: { unit: true, building: true, oversized: true }, optional: true },
  parcel_id: { kinds: { string: true, null: true } },
  parcel_number: { kinds: { string: true, null: true } },
  // Open enum like price_m2_amount_basis: an unknown source must not fail the contract.
  parcel_source: { kinds: { string: true, null: true }, optional: true },
  point_source: { kinds: { string: true, null: true }, optional: true },
  mpzp_designation: { kinds: { string: true, null: true }, optional: true },
  mpzp_designations: { kinds: { array: true, null: true }, items: { kinds: { string: true } }, optional: true },
  county_name: { kinds: { string: true, null: true } },
  municipality_name: { kinds: { string: true, null: true }, optional: true },
  voivodeship_name: { kinds: { string: true, null: true } },
  share_basis: { kinds: { string: true, null: true }, values: { full: true, fraction: true, ambiguous: true }, optional: true },
  transaction_number: { kinds: { string: true, null: true }, optional: true },
  price_per_m2_exact: { kinds: { number: true, string: true, null: true }, optional: true },
  parcel_area_cadastral: { kinds: { number: true, string: true, null: true }, optional: true },
  parcel_count: { kinds: { number: true, null: true }, optional: true },
  area_is_ha_converted: { kinds: { boolean: true, null: true }, optional: true },
  parcel_area_geom_corrected: { kinds: { boolean: true, null: true }, optional: true },
  property_type_inferred: { kinds: { boolean: true, null: true }, optional: true },
  property_type_reclassed: { kinds: { boolean: true, null: true }, optional: true },
  ownership_type: { kinds: { number: true, null: true }, optional: true },
  ownership_share: { kinds: { string: true, null: true }, optional: true },
  seller_type: { kinds: { number: true, null: true }, optional: true },
  buyer_type: { kinds: { number: true, null: true }, optional: true },
  land_use: { kinds: { string: true, null: true }, optional: true },
  unit_price: { kinds: { number: true, string: true, null: true }, optional: true },
  vat: { kinds: { number: true, string: true, null: true }, optional: true },
  building_count: { kinds: { number: true, null: true }, optional: true },
  footprint_area_m2: { kinds: { number: true, string: true, null: true }, optional: true },
  est_total_area_m2: { kinds: { number: true, string: true, null: true }, optional: true },
  building_storeys: { kinds: { number: true, null: true }, optional: true },
  flood_risk: { kinds: { string: true, null: true }, values: { high: true, medium: true, low: true }, optional: true },
  flood_assessed: { kinds: { boolean: true, null: true }, optional: true },
  heritage_status: { kinds: { string: true, null: true }, values: { listed: true, zone: true }, optional: true },
  heritage_assessed: { kinds: { boolean: true, null: true }, optional: true },
  landslide_risk: { kinds: { string: true, null: true }, values: { landslide: true, threatened: true }, optional: true },
  landslide_assessed: { kinds: { boolean: true, null: true }, optional: true },
  centroid: {
    kinds: { object: true, null: true },
    object: {
      type: { kinds: { string: true } },
      coordinates: { kinds: { array: true }, items: { kinds: { number: true } } },
    },
  },
} satisfies Spec<Transaction>;

/** GET /transactions. */
export const TRANSACTIONS_RESPONSE_SPEC = {
  data: { kinds: { array: true }, items: { kinds: { object: true }, object: TRANSACTION_SPEC } },
  pagination: {
    kinds: { object: true },
    object: {
      page: { kinds: { number: true } },
      limit: { kinds: { number: true } },
      total: { kinds: { number: true } },
      pages: { kinds: { number: true } },
      estimated: { kinds: { boolean: true }, optional: true },
    },
  },
  suggestions: { kinds: { array: true }, items: { kinds: { string: true } }, optional: true },
  address_suggestions: {
    kinds: { object: true },
    object: { building_numbers: { kinds: { array: true }, items: { kinds: { string: true } } } },
    optional: true,
  },
  hint: { kinds: { string: true }, optional: true },
  undated_excluded: {
    kinds: { object: true },
    object: { count: { kinds: { number: true } }, capped: { kinds: { boolean: true } } },
    optional: true,
  },
} satisfies Spec<TransactionsResponse>;

/** One POST /transactions/spatial feature's `properties`; `parcel_id` and `parcel_number` may be absent. */
export const SPATIAL_FEATURE_PROPERTIES_SPEC = {
  id: { kinds: { string: true } },
  price_gross: { kinds: { number: true, string: true, null: true } },
  transaction_date: { kinds: { string: true, null: true } },
  property_type: { kinds: { number: true } },
  transaction_type: { kinds: { number: true, null: true }, optional: true },
  market_type: { kinds: { number: true, null: true } },
  usable_area_m2: { kinds: { number: true, string: true, null: true } },
  price_per_m2: { kinds: { number: true, string: true, null: true } },
  price_m2_amount: { kinds: { number: true, string: true, null: true }, optional: true },
  price_m2_amount_basis: { kinds: { string: true, null: true }, optional: true },
  price_per_m2_exact: { kinds: { number: true, string: true, null: true }, optional: true },
  rooms: { kinds: { number: true, null: true } },
  floor: { kinds: { number: true, null: true } },
  street: { kinds: { string: true, null: true } },
  address_source: { kinds: { string: true, null: true }, values: { rcn: true, approx_high: true, approx_low: true, none: true }, optional: true },
  building_number: { kinds: { string: true, null: true } },
  city: { kinds: { string: true, null: true } },
  district: { kinds: { string: true, null: true } },
  parcel_area: { kinds: { number: true, string: true, null: true } },
  parcel_id: { kinds: { string: true, null: true }, optional: true },
  parcel_number: { kinds: { string: true, null: true }, optional: true },
  parcel_source: { kinds: { string: true, null: true }, optional: true },
  point_source: { kinds: { string: true, null: true }, optional: true },
  unit_function: { kinds: { number: true, null: true }, optional: true },
  municipality_name: { kinds: { string: true, null: true }, optional: true },
  mpzp_designation: { kinds: { string: true, null: true }, optional: true },
  mpzp_designations: { kinds: { array: true, null: true }, items: { kinds: { string: true } }, optional: true },
  share_basis: { kinds: { string: true, null: true }, values: { full: true, fraction: true, ambiguous: true }, optional: true },
  is_garage: { kinds: { boolean: true, null: true }, optional: true },
  area_basis: { kinds: { string: true, null: true }, values: { unit: true, building: true, oversized: true }, optional: true },
  parcel_count: { kinds: { number: true, null: true }, optional: true },
  area_is_ha_converted: { kinds: { boolean: true, null: true }, optional: true },
  parcel_area_geom_corrected: { kinds: { boolean: true, null: true }, optional: true },
  property_type_inferred: { kinds: { boolean: true, null: true }, optional: true },
  property_type_reclassed: { kinds: { boolean: true, null: true }, optional: true },
  ownership_type: { kinds: { number: true, null: true }, optional: true },
  ownership_share: { kinds: { string: true, null: true }, optional: true },
  seller_type: { kinds: { number: true, null: true }, optional: true },
  buyer_type: { kinds: { number: true, null: true }, optional: true },
  land_use: { kinds: { string: true, null: true }, optional: true },
  unit_price: { kinds: { number: true, string: true, null: true }, optional: true },
  vat: { kinds: { number: true, string: true, null: true }, optional: true },
  building_count: { kinds: { number: true, null: true }, optional: true },
  footprint_area_m2: { kinds: { number: true, string: true, null: true }, optional: true },
  est_total_area_m2: { kinds: { number: true, string: true, null: true }, optional: true },
  building_storeys: { kinds: { number: true, null: true }, optional: true },
} satisfies Spec<SpatialFeatureProperties>;

export const SPATIAL_FEATURE_SPEC = {
  type: { kinds: { string: true }, values: { Feature: true } },
  geometry: {
    kinds: { object: true, null: true },
    object: {
      type: { kinds: { string: true } },
      coordinates: { kinds: { array: true }, items: { kinds: { number: true } } },
    },
  },
  properties: { kinds: { object: true }, object: SPATIAL_FEATURE_PROPERTIES_SPEC },
} satisfies Spec<SpatialFeature>;

/** POST /transactions/spatial. */
export const SPATIAL_RESPONSE_SPEC = {
  type: { kinds: { string: true }, values: { FeatureCollection: true } },
  features: { kinds: { array: true }, items: { kinds: { object: true }, object: SPATIAL_FEATURE_SPEC } },
  truncated: { kinds: { boolean: true } },
  total: { kinds: { number: true } },
  pagination: {
    kinds: { object: true },
    optional: true,
    object: {
      page: { kinds: { number: true } },
      limit: { kinds: { number: true } },
      total: { kinds: { number: true } },
      pages: { kinds: { number: true } },
    },
  },
} satisfies Spec<SpatialSearchResponse>;

/** GET /transactions/summary. */
export const TRANSACTIONS_SUMMARY_SPEC = {
  median_price_m2: { kinds: { number: true, null: true } },
  avg_area: { kinds: { number: true, null: true } },
  min_date: { kinds: { string: true, null: true } },
  max_date: { kinds: { string: true, null: true } },
  total: { kinds: { number: true } },
  n_market: { kinds: { number: true }, optional: true },
  calculation: MARKET_CALCULATION,
  median_period: {
    kinds: { object: true },
    object: { from: { kinds: { string: true, null: true } }, to: { kinds: { string: true, null: true } } },
    optional: true,
  },
  median_price_m2_window: { kinds: { number: true, string: true, null: true }, optional: true },
  median_window: {
    kinds: { object: true },
    object: {
      from: { kinds: { string: true, null: true } },
      to: { kinds: { string: true, null: true } },
      n: { kinds: { number: true, null: true } },
      months: { kinds: { number: true }, optional: true },
      low_sample: { kinds: { boolean: true }, optional: true },
    },
    optional: true,
  },
  suggestions: { kinds: { array: true }, items: { kinds: { string: true } }, optional: true },
} satisfies Spec<TransactionsSummary>;

/** One calendar year of the groupBy=year series. */
export const YEAR_SERIES_ROW_SPEC = {
  year: { kinds: { number: true } },
  from: { kinds: { string: true } },
  to: { kinds: { string: true } },
  partial_year: { kinds: { boolean: true } },
  total: { kinds: { number: true } },
  n_market: { kinds: { number: true } },
  median_price_m2: { kinds: { number: true, null: true } },
  low_sample: { kinds: { boolean: true } },
} satisfies Spec<YearSeriesRow>;

/** GET /transactions/summary?groupBy=year. */
export const YEAR_SERIES_SUMMARY_SPEC = {
  ...TRANSACTIONS_SUMMARY_SPEC,
  by_year_period: {
    kinds: { object: true },
    object: { from: { kinds: { string: true } }, to: { kinds: { string: true } } },
  },
  by_year: { kinds: { array: true }, items: { kinds: { object: true }, object: YEAR_SERIES_ROW_SPEC } },
} satisfies Spec<YearSeriesSummary>;
