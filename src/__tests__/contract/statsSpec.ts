// Specs of the stats, locations and compare answers the client parses, each pinned to its type by `satisfies`.
// Checked against captured answers in stats-contract.test.ts.
import type {
  CompareEntry, DistrictCoverageGmina, DistrictCoverageItem, DistrictCoverageResponse, HistogramBin, LocationItem,
  LocationSearchItem, PricePerM2Row, StatsResponse,
} from "../../api-client.js";
import type { FieldSpec, Spec } from "./shapeSpec.js";

// Shared by several specs, so it carries its own `satisfies`: a plain constant would escape the excess-kind check.
export const MARKET_CALCULATION = {
  kinds: { object: true },
  object: {
    price_basis: { kinds: { string: true }, values: { market: true } },
    excluded: { kinds: { array: true }, items: { kinds: { string: true }, values: { fractional_share: true, non_market_deeds: true, bundled_price_deeds: true } } },
    low_sample: { kinds: { boolean: true }, optional: true },
  },
  optional: true,
} satisfies FieldSpec<NonNullable<CompareEntry["calculation"]>> & { optional: true };

/** GET /stats. */
export const STATS_RESPONSE_SPEC = {
  counts: {
    kinds: { object: true },
    object: {
      transactions: { kinds: { number: true } },
      parcels: { kinds: { number: true } },
      buildings: { kinds: { number: true } },
      units: { kinds: { number: true } },
      addresses: { kinds: { number: true } },
    },
  },
  prices: {
    kinds: { object: true },
    object: {
      total: { kinds: { number: true } },
      avg_price: { kinds: { number: true } },
      median_price: { kinds: { number: true } },
      min_price: { kinds: { number: true } },
      max_price: { kinds: { number: true } },
      calculation: MARKET_CALCULATION,
    },
  },
  dateRange: {
    kinds: { object: true },
    object: {
      min_date: { kinds: { string: true } },
      max_date: { kinds: { string: true } },
    },
  },
  byDistrict: {
    kinds: { array: true },
    items: {
      kinds: { object: true },
      object: {
        district: { kinds: { string: true } },
        transaction_count: { kinds: { number: true } },
      },
    },
  },
  byPropertyType: {
    kinds: { array: true },
    items: {
      kinds: { object: true },
      object: { type: { kinds: { number: true } }, total: { kinds: { number: true } }, label: { kinds: { string: true } } },
    },
  },
  byMarketType: {
    kinds: { array: true },
    items: {
      kinds: { object: true },
      object: { type: { kinds: { number: true } }, total: { kinds: { number: true } }, label: { kinds: { string: true } } },
    },
  },
} satisfies Spec<StatsResponse>;

/** One GET /price-per-m2 row (a bare array); min_date comes only with a date range. */
export const PRICE_PER_M2_ROW_SPEC = {
  district: { kinds: { string: true } },
  avg_price_m2: { kinds: { number: true } },
  median_price_m2: { kinds: { number: true } },
  count: { kinds: { number: true } },
  min_date: { kinds: { string: true }, optional: true },
  max_date: { kinds: { string: true, null: true }, optional: true },
  low_sample: { kinds: { boolean: true }, optional: true },
} satisfies Spec<PricePerM2Row>;

/** One GET /stats/price-histogram bin (a bare array); the NUMERIC bounds are typed string. */
export const HISTOGRAM_BIN_SPEC = {
  bucket: { kinds: { number: true } },
  count: { kinds: { number: true } },
  range_min: { kinds: { string: true } },
  range_max: { kinds: { string: true } },
  max_date: { kinds: { string: true, null: true }, optional: true },
  low_sample: { kinds: { boolean: true }, optional: true },
} satisfies Spec<HistogramBin>;

const LOCATION_LEVELS = { voivodeship: true, county: true, municipality: true, precinct: true } as const;

/** One GET /locations?parent= row (a bare array). */
export const LOCATION_ITEM_SPEC = {
  code: { kinds: { string: true } },
  name: { kinds: { string: true } },
  typeName: { kinds: { string: true, null: true } },
  level: { kinds: { string: true }, values: LOCATION_LEVELS },
  parent_name: { kinds: { string: true, null: true } },
} satisfies Spec<LocationItem>;

/** One GET /locations?search= row (a bare array). */
export const LOCATION_SEARCH_ITEM_SPEC = {
  code: { kinds: { string: true } },
  name: { kinds: { string: true } },
  typeName: { kinds: { string: true, null: true } },
  level: { kinds: { string: true }, values: LOCATION_LEVELS },
  parent_name: { kinds: { string: true, null: true } },
  rcn_district: { kinds: { boolean: true }, optional: true },
  match: { kinds: { string: true }, values: { exact: true, prefix: true, infix: true }, optional: true },
} satisfies Spec<LocationSearchItem>;

export const DISTRICT_COVERAGE_GMINA_SPEC = {
  teryt: { kinds: { string: true } },
  name: { kinds: { string: true } },
  transactions: { kinds: { number: true } },
} satisfies Spec<DistrictCoverageGmina>;

export const DISTRICT_COVERAGE_ITEM_SPEC = {
  name: { kinds: { string: true } },
  rcn_district: { kinds: { boolean: true }, optional: true },
  transactions: { kinds: { number: true }, optional: true },
  price_samples: { kinds: { number: true }, optional: true },
  date_from: { kinds: { string: true, null: true }, optional: true },
  date_to: { kinds: { string: true, null: true }, optional: true },
  gmina: { kinds: { object: true, null: true }, object: DISTRICT_COVERAGE_GMINA_SPEC, optional: true },
} satisfies Spec<DistrictCoverageItem>;

/** GET /districts/coverage. */
export const DISTRICT_COVERAGE_RESPONSE_SPEC = {
  data: { kinds: { array: true }, items: { kinds: { object: true }, object: DISTRICT_COVERAGE_ITEM_SPEC } },
  meta: { kinds: { object: true }, object: { total: { kinds: { number: true } } } },
} satisfies Spec<DistrictCoverageResponse>;

/** One value of GET /transactions/summary/compare (an object keyed by the district names sent). */
export const COMPARE_ENTRY_SPEC = {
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
  suggestions: { kinds: { array: true }, items: { kinds: { string: true } }, optional: true },
  // Keyed by indicator slug, so the spec cannot list the keys; the fixture carries no demographics.
  demographics: { kinds: { object: true }, object: {}, optional: true },
} satisfies Spec<CompareEntry>;
