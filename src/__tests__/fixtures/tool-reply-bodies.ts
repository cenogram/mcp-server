// Upstream bodies and routes behind the tool-reply cases: deterministic answers, picked by a sentinel
// value in the request so no state is kept between cases. Costs follow what the real server charges.
import { SAMPLE_REPORT_ID, fullAreaReport, insufficientAreaReport } from "./area-report-sample.js";
import { UNIT_DETAIL, UNIT_ID_MOVED, UNIT_MOVED, UNIT_PROFILE, UNIT_STEADY, unitDetail, unitsPage } from "./developer-units-sample.js";
import {
  fullPrimaryMarket, lockedPrimaryMarket, noDataPrimaryMarket, quietPrimaryMarket, scatteredPrimaryMarket,
} from "./primary-market-sample.js";

export interface StubReply { status?: number; body: unknown; cost?: number; headers?: Record<string, string> }
type Respond = (query: URLSearchParams, body: Record<string, unknown>, match: RegExpExecArray | null) => StubReply;
export interface StubRoute { cost: number; respond: Respond }

// Sentinels the cases pass to pick a branch.
export const UNKNOWN_PLACE = "Nowhereville";
export const EMPTY_TERYT = "9999";
export const NO_DATA_LAT = 49.5;
export const DISABLED_LAT = 49.6;
export const NO_PARCELS_LAT = 49.7;
export const HUGE = 999_999_999;
export const MISSING_PARCEL = "146518_8.0108.999";
export const FULL_REPORT_PARCEL = "141201_1.0001.123/4";
export const SPARSE_REPORT_PARCEL = "141201_1.0001.124/5";
export const NEXT_CURSOR = "Y3Vyc29yLTI";
export const LOCKED_TERYT = "9998";
export const DISABLED_TERYT = "9997";
export const TIMEOUT_TERYT = "9996";
export const STALE_TERYT = "9995";
export const REPEAT_REPORT_ID = "fedcba9876543210fedcba9876543210";
export const MISSING_INVESTMENT = 999;
export const MISSING_UNIT = "XKZZD4WFge9zFFBGeB7xaw";
export const WITHDRAWN_UNIT = "akWD1iPjC5oHkUcqpha1tQ";
export const LOCKED_INVESTMENT = 998;
export const DISABLED_INVESTMENT = 997;
export const TIMEOUT_INVESTMENT = 996;
export const PENDING_LAT = 49.8;
export const TIMEOUT_LAT = 49.9;
export const BUSY_LAT = 50.3;
export const FAILED_LAT = 50.4;
export const QUIET_LAT = 50.5;
export const SCATTERED_LAT = 50.6;
export const LOCKED_LAT = 50.7;

const STATS = {
  counts: { transactions: 1000000, parcels: 100, buildings: 50000, units: 30000, addresses: 20000 },
  prices: { total: 1000000, avg_price: 456789, median_price: 280000, min_price: 1, max_price: 999999999 },
  dateRange: { min_date: "2003-01-02", max_date: "2024-12-31" },
  byDistrict: [{ district: "Mokotów", transaction_count: 120000 }],
  byPropertyType: [{ type: 4, total: 400000, label: "Lokal" }],
  byMarketType: [{ type: 2, total: 600000, label: "Wtórny" }],
};

const PRICE_ROWS = [
  { district: "Mokotów", avg_price_m2: 16000, median_price_m2: 15200, count: 5000, max_date: "2024-12-31", low_sample: false },
  { district: "Kraków-Podgórze", avg_price_m2: 12000, median_price_m2: 11500, count: 3000, max_date: "2024-11-29", low_sample: false },
  { district: "Wola", avg_price_m2: 14000, median_price_m2: 13500, count: 4000, max_date: "2024-12-30", low_sample: false },
];

const HISTOGRAM_BINS = [
  { bucket: 0, count: 100, range_min: 0, range_max: 150000, max_date: "2024-12-02", low_sample: false },
  { bucket: 1, count: 500, range_min: 150000, range_max: 300000, max_date: "2024-12-31", low_sample: false },
  { bucket: 2, count: 200, range_min: 300000, range_max: 450000, max_date: "2024-11-30", low_sample: false },
];

const PARCEL_RESOLVE = {
  query: { mode: "q", q: "Wawer 27" },
  coverage: "covered",
  as_of: "2026-06-30T00:00:00.000Z",
  matches: [
    {
      id: "uuid-1", parcel_id: "146518_8.0108.27", parcel_key: "146518_8.0108.27",
      district: "Wawer", county_code: "1465", parcel_number: "27", area_m2: 1200,
      has_geometry: true, centroid: { lat: 52.1234, lng: 21.0567 },
    },
  ],
  truncated: false,
};

const MARKET_BASIS = { price_basis: "market", excluded: ["fractional_share", "non_market_deeds"] };
const COMPARE = {
  "Mokotów": { median_price_m2: 15200, n_market: 1100, calculation: MARKET_BASIS, avg_area: 58.3, min_date: "2024-01-01", max_date: "2024-12-31", total: 1234 },
  "Wola": { median_price_m2: 12100, n_market: 870, calculation: MARKET_BASIS, avg_area: 45.0, min_date: "2024-02-15", max_date: "2024-11-30", total: 987 },
};

const VALUATION = {
  location: { country_code: "PL", lat: 52.2297, lng: 21.0122, county_code: "1465" },
  metric: "estimated_apartment_value",
  currency: "PLN",
  segment: { property_type: "apartment", market_type: "all", area_m2: 55, rooms: null },
  result: {
    estimated_value: 1210000,
    price_per_m2: 22000,
    value_range_likely: { low: 1100000, high: 1320000 },
    value_range_wide: { low: 950000, high: 1450000 },
    confidence: 0.82,
    confidence_band: "high",
  },
  inputs: {
    comps_total: 34,
    radius_m: 1000,
    window_months: 24,
    comparables: [
      { distance_m: 210, transaction_date: "2025-08-12", area_m2: 54, price_per_m2: 21500, rooms: 3, floor: 4, market_type: "secondary", district: "Mokotów", has_unit_number: true, unit_number: null },
    ],
  },
  quality: {
    coverage: "covered",
    as_of: "2025-11-23",
    price_basis: "apartment",
    ess: 18.4,
    accuracy_segment: "wwa",
    note: "Indicative market-value estimate for an apartment. This is an orientation estimate, NOT a certified appraisal (operat szacunkowy).",
  },
};

const LAND_VALUATION = {
  locked: false,
  location: { country_code: "PL", lat: 52.3326, lng: 20.879, county_code: "1465" },
  metric: "estimated_land_value",
  currency: "PLN",
  segment: { property_type: "land", land_type: "plot", area_m2: 1500, area_source: "caller", mpzp_designation: null },
  result: {
    estimated_value: 942000,
    price_per_m2: 628,
    price_per_ha: 6280000,
    value_range_likely: { low: 840000, high: 1050000 },
    value_range_wide: { low: 720000, high: 1230000 },
    confidence: 0.61,
    confidence_band: "medium",
  },
  inputs: {
    comps_total: 18,
    radius_m: 2000,
    window_months: 24,
    comparables: [
      { distance_m: 320, transaction_date: "2025-07-04", area_m2: 1200, price_per_m2: 640, mpzp_designations: ["budownictwoMieszkanioweJednorodzinne"], district: "Stare Babice" },
    ],
  },
  quality: {
    coverage: "covered",
    as_of: "2025-10-30",
    ess: 9.2,
    note: "Indicative market-value estimate for undeveloped land. NOT a certified appraisal (operat szacunkowy).",
  },
};

const PERMITS_AREA = {
  locked: false,
  query: { lat: 52.0928, lng: 21.0225, radius_km: 2, date_from: "2024-10-16", intent: "all", works_type: "new_construction" },
  data: [
    {
      record_kind: "permit", intent_type: "new_building", object_category: "XIII", works_type: "new_construction",
      status: null, decision_date: "2026-03-02", intake_date: "2025-11-20", authority: "Starosta Powiatu Piaseczyńskiego",
      address_street: "ul. Wzorcowa", address_number: "7A", address_city: "Józefosław", volume_m3: 10000,
    },
  ],
  truncated: false,
  aggregate: {
    case_count: 1,
    by_year: [{ year: 2026, by_category: [{ object_category: "XIII", case_count: 1, volume_m3_sum: 10000, volume_m3_known: 1 }] }],
  },
  parcels_in_radius: 4821,
  corpus_coverage: { basis: "cadastral_partial", held_parcels: null, source_parcels: null, held_pct: null, counties: null, as_of: "2026-09-01", note: "n/a" },
  freshness: { as_of: "2026-10-10T04:00:00.000Z", latest_decision_date: "2026-09-28" },
  note: "Cases are matched through the parcel geometry we hold.",
};

const DEMOGRAPHICS = {
  location: {
    name: "Warszawa",
    country_code: "PL" as const,
    location_type: "city" as const,
    teryt: "1465",
    level: "powiat",
    hierarchy: { wojewodztwo: { teryt: "14", name: "Mazowieckie" } },
  },
  coverage: "full" as const,
  indicators: {
    population_density: { name: "Gęstość zaludnienia", unit: "osoba/km²", variable_id: 60559, category: "demographics", level: "powiat", values: { "2024": 3500 } },
    unemployment_rate: { name: "Stopa bezrobocia", unit: "%", variable_id: 60270, category: "economy", level: "powiat", values: { "2024": 3.2 } },
    higher_education_pct: { name: "% z wyższym wykształceniem", unit: "%", variable_id: null, category: "education", level: "powiat", values: { "2021": 45.6 }, derived: true, snapshot: true },
  },
  meta: { variables_count: 3, categories: ["demographics", "economy", "education"], levels_included: ["powiat", "wojewodztwo"], data_source: "GUS BDL (Bank Danych Lokalnych)", as_of: "2024" },
};

const SIGNALS = {
  location: { name: "Warszawa", country_code: "PL" as const, location_type: "municipality" as const, teryt: "146501", level: "gmina" },
  coverage: "full" as const,
  tenders: {
    window_months: 12,
    by_category: { roads: 6, sewerage: 2 },
    recent: [
      { title: "Budowa kanalizacji", category: "sewerage", notice_type: "ContractNotice", published_at: "2026-07-07", value_pln: 1234567.89, value_kind: "estimated", attribution_confidence: "high", bzp_url: "https://example.test/1" },
      { title: "Przebudowa drogi powiatowej", category: "roads", notice_type: "ContractNotice", published_at: "2026-07-01", value_pln: null, value_kind: null, attribution_confidence: "low", bzp_url: null },
    ],
    truncated: false,
  },
  kposk: { in_agglomeration: true, agglomerations: [{ name: "Warszawa", rlm: 2500000 }], truncated: false },
  capex: { by_year: { "2026": { value_pln: 4000000000, doc_category: "ZmianaWPF", resolution_date: "2026-03-12", gmina_count: 1 } } },
  meta: { coverage_note: "Tenders come from the national public procurement bulletin, which carries below-EU-threshold contracts only (from 2021).", as_of: "2026-07-07" },
};

const PARCEL_LIST = {
  data: [
    { id: "u-1", parcel_id: "146518_8.0108.27", parcel_key: "146518_8.0108", district: "Wawer", lat: 52.1234, lng: 21.0567 },
    { id: "u-2", parcel_id: null, parcel_key: null, district: null, lat: null, lng: null },
  ],
  pagination: { limit: 250, has_more: true, next_cursor: "Y3Vyc29yLTI" },
};

const PARCEL_REPORT = {
  parcel: {
    id: "uuid-1", parcel_id: "141201_1.0001.123/4", parcel_key: "141201_1.0001.123-4",
    district: "Śródmieście", county_name: "Warszawa", voivodeship_name: "mazowieckie",
    area_m2: 850, land_use: "B", mpzp_designation: null, has_geometry: true,
    centroid: { lat: 52.23, lng: 21.01 },
  },
  coverage: "covered",
  as_of: "2026-05-01T00:00:00.000Z",
  sections: {
    transactions: { coverage: "covered", as_of: "2026-05-01", total: 3, truncated: false, data: [
      { transaction_date: "2024-11-15", property_type: 4, market_type: 2, price_gross: 890000, usable_area_m2: 62.5, price_per_m2: 14240 },
    ] },
    flood: { coverage: "covered", as_of: "2026-04-01", flood_risk: "medium", pct_in_zone: 40 },
    heritage: { coverage: "covered_no_data", as_of: null, heritage_status: null, site_count: null },
    landslide: { coverage: "not_covered", as_of: null, landslide_risk: null },
    subsurface: { coverage: "covered", as_of: "2026-04-01", mining_status: "active", mineral_class: "subsidence", mining_overlap_pct: 55, mining_terrains: [], groundwater_status: "documented", groundwater_overlap_pct: 80, groundwater_bodies: [] },
    surroundings: { coverage: "covered", as_of: "2026-04-01", cemetery_distance_m: 320, landfill_distance_m: null, sewage_treatment_distance_m: 1200, industrial_area_distance_m: null, industrial_plant_distance_m: null, livestock_farm_distance_m: null },
    transit: { coverage: "covered", as_of: "2026-04-01", bus_distance_m: 150, tram_distance_m: 600, rail_distance_m: null, metro_distance_m: null },
    planning: { coverage: "covered", as_of: "2026-03-01", data: [{ zone_symbol: "MW", zone_name: "zabudowa mieszkaniowa" }], truncated: false },
    mpzp: {
      coverage: "in_plan", as_of: "2026-10-20T04:00:00.000Z", truncated: false,
      plans: [{
        title: "MPZP Śródmieście Północne", resolution_number: "XII/145/2019", resolution_date: "2019-06-27",
        status: "in_force", status_basis: "register_status", effective_from: "2019-08-01", pct_of_parcel: 92.4,
        links: { resolution: "https://example.org/uchwala.pdf", drawing: null }, source: "municipal_source", checked_at: "2026-10-20T04:00:00.000Z",
      }],
      designations: [{ label: "MW", description: "zabudowa wielorodzinna", pct_of_parcel: 90, source: "municipal_source" }],
      note: "A local spatial development plan (MPZP) covers this parcel. The extent of a plan is not a statement about what may be built on a parcel.",
    },
    buildings: { coverage: "covered", as_of: "2026-02-01", data: [{}, {}], truncated: false },
    permits: { coverage: "not_computed", as_of: null, data: [], truncated: false },
    farmland: { coverage: "covered_no_data", as_of: null, eligible_area_m2: null, pct_of_parcel: null, feature_count: null },
    land_class: { coverage: "covered", as_of: "2026-08-01", use_codes: ["R"], use_names: ["grunty orne"], soil_classes: ["IIIa"], protected_class_present: true, in_city: true, legal_note: "Działka zawiera grunt rolny klasy chronionej (I-III).", legal_state_as_of: "2026-08-12" },
    nature: { coverage: "covered", as_of: "2026-04-01", forest_distance_m: 0, forest_overlap_pct: 30, protection_rank: 2, building_restriction: "statutory_ban", protected_overlap_pct: 60, protected_forms: ["nature_reserve"], protected_areas: [{ form: "nature_reserve", name: "Las Kabacki", overlap_pct: 60 }] },
    roads: { coverage: "covered", as_of: "2026-04-01", access_indicator: "likely", access_rule_version: 1, public_road_distance_m: 8.2, public_road_edge_distance_m: 4.7, public_road_category: "municipal", public_road_class: "local", public_road_at_grade: true, any_road_distance_m: 8.2, major_road_distance_m: 1400, source_as_of: "2025-04-01" },
    market_context: {
      coverage: "full", as_of: null,
      period: { from: "2025-05-01", to: "2026-05-01" },
      calculation: { price_basis: "deed_price_per_m2" },
      county: {
        coverage: "full", median_price_per_m2: 15200, n: 4200, county_code: "1412",
        by_property_type: {
          land: { property_type: "land", coverage: "full", median_price_per_m2: 1158, n: 709 },
          developed_land: { property_type: "developed_land", coverage: "no_data", median_price_per_m2: null, n: 0 },
          building: { property_type: "building", coverage: "low_sample", median_price_per_m2: 7400, n: 18 },
          unit: { property_type: "unit", coverage: "full", median_price_per_m2: 15200, n: 4200 },
        },
      },
      locality: {
        coverage: "low_sample", median_price_per_m2: 16100, n: 12, district: "Śródmieście", gmina_teryt: "141201",
        by_property_type: {
          land: { property_type: "land", coverage: "low_sample", median_price_per_m2: 1046, n: 12 },
          developed_land: { property_type: "developed_land", coverage: "no_data", median_price_per_m2: null, n: 0 },
          building: { property_type: "building", coverage: "no_data", median_price_per_m2: null, n: 0 },
          unit: { property_type: "unit", coverage: "suppressed", median_price_per_m2: null, n: 3 },
        },
      },
    },
    designation_context: {
      coverage: "full", as_of: null, reason: null,
      dominant: { designation: "budownictwoMieszkanioweJednorodzinne", n: 24, share: 0.8 },
      confidence: "high",
      distribution: [
        { designation: "budownictwoMieszkanioweJednorodzinne", n: 24 },
        { designation: "terenDrogPublicznych", n: 9 },
        { designation: "terenZabudowyUslugowej", n: 5 },
        { designation: "brakMPZPLubWZ", n: 2 },
      ],
      n_transactions: 41, n_informative: 30, n_no_plan_recorded: 2,
      date_from: "2021-10-14", date_to: "2026-06-03", radius_m: 500, window_years: 5,
      property_types: [1, 3], query_truncated: false, distribution_truncated: false,
    },
    shape: {
      coverage: "full", as_of: null, reason: null,
      area_m2_geom: 1000, perimeter_m: 140, compactness_polsby_popper: 0.641,
      mbr_width_m: 20, mbr_length_m: 50, elongation: 2.5, rectangularity: 1, long_axis_azimuth_deg: 0,
      part_count: 1, max_inscribed_circle_diameter_m: 20, shape_class: "rectangular", outline_sides_m: [20, 50, 20, 50],
      boundary_inset: [
        { distance_m: 4, area_m2: 504, part_count: 1, largest_part_mbr_width_m: 12, largest_part_mbr_length_m: 42, mic_diameter_m: 12 },
        { distance_m: 3, area_m2: 616, part_count: 1, largest_part_mbr_width_m: 14, largest_part_mbr_length_m: 44, mic_diameter_m: 14 },
      ],
    },
    location_context: {
      coverage: "full", as_of: "2025-12-31", gmina_teryt: "141201",
      demographics: { coverage: "full", as_of: "2025-12-31", name: "Warszawa", indicators: {
        population: { name: "Population", unit: "persons", variable_id: 1, category: "demographics", level: "gmina", values: { "2024": 1000000 } },
      } },
      infra_signals: { coverage: "partial", as_of: "2026-01-15", gmina_name: "Warszawa",
        tenders: { window_months: 12, by_category: { roads: 3, water: 1 }, recent: [], truncated: false },
        kposk: { in_agglomeration: true, agglomerations: [], truncated: false },
        capex: { by_year: {} } },
    },
  },
  billing: { charged: 35, refunded: 0, rule: "full" },
  note: "A composite parcel dossier.",
};

const AS_OF = "2026-06-30T00:00:00.000Z";
const VOIVODESHIPS = [
  { code: "02", name: "dolnośląskie", typeName: null, level: "voivodeship", parent_name: null },
  { code: "14", name: "mazowieckie", typeName: null, level: "voivodeship", parent_name: null },
];
const COUNTIES = [
  { code: "1408", name: "legionowski", typeName: null, level: "county", parent_name: "mazowieckie" },
  { code: "1465", name: "Warszawa", typeName: "miasto na prawach powiatu", level: "county", parent_name: "mazowieckie" },
];
const CITY_DISTRICTS = [
  { code: "146505", name: "Mokotów", typeName: "dzielnica", level: "municipality", parent_name: "Warszawa" },
  { code: "146518", name: "Wola", typeName: "dzielnica", level: "municipality", parent_name: "Warszawa" },
];
const TESTVILLE = { code: "990101", name: "Testville", typeName: "gmina miejsko-wiejska", level: "municipality", parent_name: "sampleski", rcn_district: true, match: "exact" };
const DISTRICT_NAMES = ["Mokotów", "Kraków-Podgórze", "Wola", "Testville"];
const PARCEL_FEATURES = {
  type: "FeatureCollection",
  truncated: true,
  features: [
    {
      type: "Feature",
      geometry: { type: "Polygon", coordinates: [[[21.0, 52.0], [21.2, 52.0], [21.2, 52.4], [21.0, 52.4], [21.0, 52.0]]] },
      properties: { id: "u-1", parcel_id: "146518_8.0108.27", parcel_key: "146518_8.0108", district: "Wawer" },
    },
  ],
};
const NO_VALUE = { estimated_value: null, price_per_m2: null, value_range_likely: null, value_range_wide: null, confidence: null, confidence_band: null };

function unknownLocation(name: string): StubReply {
  return {
    status: 404,
    cost: 0,
    body: {
      error: `Unknown location: ${name}. Look up the code with /api/locations?search=<fragment> (free, returns a TERYT code to pass as teryt=), or pass a 4-digit county TERYT directly.`,
      hint: "Pass the code of the unit you mean as teryt=.",
      candidates: [{ code: "9901", name: "sampleski", typeName: null, level: "county", parent_name: "samplandia" }],
    },
  };
}

const disabled = (mode: string): StubReply => ({ status: 503, cost: 0, body: { error: "Service unavailable", mode } });
const isLat = (query: URLSearchParams, lat: number) => Number(query.get("lat")) === lat;

function locations(query: URLSearchParams): StubReply {
  const parent = query.get("parent");
  if (parent) return { body: parent === "14" ? COUNTIES : parent === "1465" ? CITY_DISTRICTS : [] };
  const search = query.get("search")?.toLowerCase();
  if (search === undefined) return { body: VOIVODESHIPS };
  if (search.includes("testville")) return { body: [TESTVILLE] };
  if (search === "warszawa") return { body: [{ ...COUNTIES[1], match: "exact" }] };
  return { body: [] };
}

function resolve(query: URLSearchParams): StubReply {
  const q = query.get("q");
  const parcelId = query.get("parcelId");
  const miss = { coverage: "not_covered", as_of: AS_OF, matches: [], truncated: false };
  if (parcelId === MISSING_PARCEL) return { body: { query: { mode: "parcel_id", parcelId }, ...miss } };
  if (parcelId) return { body: { ...PARCEL_RESOLVE, query: { mode: "parcel_id", parcelId } } };
  if (q === null) return { body: { ...PARCEL_RESOLVE, query: { mode: "point", lat: Number(query.get("lat")), lng: Number(query.get("lng")) } } };
  return { body: q === "Wawer 27" ? PARCEL_RESOLVE : { query: { mode: "q", q }, ...miss } };
}

function parcels(query: URLSearchParams): StubReply {
  if (query.get("location") === UNKNOWN_PLACE) return unknownLocation(UNKNOWN_PLACE);
  if (Number(query.get("minArea") ?? 0) >= HUGE) return { body: { data: [], pagination: { limit: 250, has_more: false, next_cursor: null } } };
  if (query.get("cursor")) return { body: { data: [PARCEL_LIST.data[0]], pagination: { limit: 250, has_more: false, next_cursor: null } } };
  return { body: PARCEL_LIST };
}

function compare(query: URLSearchParams): StubReply {
  const names = (query.get("districts") ?? "").split(",").map((n) => n.trim());
  const none = {
    median_price_m2: null, n_market: 0, calculation: { ...MARKET_BASIS, low_sample: true },
    avg_area: null, min_date: null, max_date: null, total: 0,
  };
  if (Number(query.get("minPrice") ?? 0) >= HUGE) return { body: Object.fromEntries(names.map((n) => [n, none])) };
  const known: Record<string, unknown> = COMPARE;
  return { body: Object.fromEntries(names.map((n) => [n, known[n] ?? { ...none, suggestions: ["Mokotów"] }])) };
}

function demographics(query: URLSearchParams): StubReply {
  if (query.get("location") === UNKNOWN_PLACE) return unknownLocation(UNKNOWN_PLACE);
  if (query.get("teryt") !== EMPTY_TERYT) return { body: DEMOGRAPHICS };
  return {
    body: {
      ...DEMOGRAPHICS, location: { ...DEMOGRAPHICS.location, name: null, teryt: EMPTY_TERYT }, coverage: "no_data", indicators: {},
      meta: { ...DEMOGRAPHICS.meta, variables_count: 0, categories: [] },
    },
  };
}

function signals(query: URLSearchParams): StubReply {
  if (query.get("location") === UNKNOWN_PLACE) return unknownLocation(UNKNOWN_PLACE);
  if (query.get("teryt") !== EMPTY_TERYT) return { body: SIGNALS };
  return {
    cost: 0,
    body: {
      location: { ...SIGNALS.location, name: null, location_type: "county", teryt: EMPTY_TERYT, level: "powiat" }, coverage: "no_data",
      tenders: { window_months: 12, by_category: {}, recent: [], truncated: false },
      kposk: { in_agglomeration: false, agglomerations: [], truncated: false }, capex: { by_year: {} }, meta: SIGNALS.meta,
    },
  };
}

function valuation(query: URLSearchParams): StubReply {
  const noData = { ...VALUATION, result: NO_VALUE, inputs: { ...VALUATION.inputs, comps_total: 2, comparables: [] }, quality: { ...VALUATION.quality, coverage: "no_data" } };
  if (isLat(query, NO_DATA_LAT)) return { cost: 0, body: { ...noData, location: { ...VALUATION.location, lat: NO_DATA_LAT } } };
  if (query.get("parcelId") === MISSING_PARCEL) return { cost: 0, body: { ...noData, location: { country_code: "PL", lat: null, lng: null, county_code: null } } };
  if (query.get("includeComps") === "false") return { body: { ...VALUATION, inputs: { ...VALUATION.inputs, comparables: [] } } };
  return { body: VALUATION };
}

function landValuation(query: URLSearchParams): StubReply {
  if (isLat(query, DISABLED_LAT)) return disabled("avm-disabled");
  const byParcel = query.get("parcelId") !== null;
  const location = { ...LAND_VALUATION.location, lat: byParcel ? null : Number(query.get("lat")), lng: byParcel ? null : Number(query.get("lng")) };
  if (isLat(query, NO_DATA_LAT)) {
    return {
      cost: 0,
      body: {
        ...LAND_VALUATION, location, result: { ...NO_VALUE, price_per_ha: null },
        inputs: { ...LAND_VALUATION.inputs, comps_total: 1, comparables: [] }, quality: { ...LAND_VALUATION.quality, coverage: "no_data" },
      },
    };
  }
  const segment = {
    ...LAND_VALUATION.segment, land_type: query.get("landType") ?? "plot", area_m2: Number(query.get("area") ?? 1500),
    area_source: byParcel ? "cadastre" : "caller",
  };
  return { body: { ...LAND_VALUATION, location, segment } };
}

function permits(query: URLSearchParams): StubReply {
  if (isLat(query, DISABLED_LAT)) return disabled("area-disabled");
  const asked = { ...PERMITS_AREA.query, lat: Number(query.get("lat")), lng: Number(query.get("lng")) };
  const nothing = { ...PERMITS_AREA, query: asked, data: [], aggregate: { case_count: 0, by_year: [] } };
  if (isLat(query, NO_DATA_LAT)) return { body: nothing };
  if (isLat(query, NO_PARCELS_LAT)) return { body: { ...nothing, parcels_in_radius: 0 } };
  if (query.get("aggregateOnly") === "true") return { body: { ...PERMITS_AREA, query: { ...PERMITS_AREA.query, aggregate_only: true }, data: [] } };
  return { body: PERMITS_AREA };
}

// A parcel with most layers unanswered: shows how the dossier reads when little is known.
function sparseReport() {
  const s = PARCEL_REPORT.sections;
  return {
    ...PARCEL_REPORT,
    parcel: { ...PARCEL_REPORT.parcel, id: "uuid-2", parcel_id: SPARSE_REPORT_PARCEL, parcel_key: SPARSE_REPORT_PARCEL.replace("/", "-"), district: null, land_use: null },
    sections: {
      transactions: { coverage: "covered_no_data", as_of: "2026-05-01", total: 0, truncated: false, data: [] },
      flood: { coverage: "not_computed", as_of: null, flood_risk: null, pct_in_zone: null },
      heritage: s.heritage,
      landslide: s.landslide,
      planning: { coverage: "covered_no_data", as_of: "2026-03-01", data: [], truncated: false },
      mpzp: { coverage: "no_plan", as_of: "2026-10-20T04:00:00.000Z", truncated: false, plans: [], designations: [], note: null },
      buildings: { coverage: "covered_no_data", as_of: "2026-02-01", data: [], truncated: false },
      permits: s.permits,
      farmland: s.farmland,
    },
    billing: { charged: 1, refunded: 44, rule: "core_floor" },
  };
}

function report(query: URLSearchParams, _body: Record<string, unknown>, match: RegExpExecArray | null): StubReply {
  const key = decodeURIComponent(match?.[1] ?? "");
  const preset = query.get("preset");
  // A dossier with no layer data is billed at the floor: the rest is refunded.
  if (key === SPARSE_REPORT_PARCEL.replace("/", "-")) return { cost: 1, body: sparseReport() };
  if (key === MISSING_PARCEL) return { status: 404, cost: 0, body: { error: "Parcel not found" } };
  return { body: preset ? { ...PARCEL_REPORT, preset } : PARCEL_REPORT };
}

// ── Tools behind the experimental flag ──────────────────────────────

const YIELD = {
  location: { name: "Warszawa", country_code: "PL", location_type: "city", teryt: "1465" },
  metric: "indicative_gross_rental_yield",
  currency: "PLN",
  segment: { market_type: "secondary", property_type: "apartment", area_bucket: null },
  result: { gross_yield_pct: 5.5, calculation_method: "ratio_of_market_medians", matched_observations: false },
  inputs: {
    rent: { median_monthly_asking_per_m2: 75.45, annualized_per_m2: 905.4, sample_n: 7000, snapshot_date: "2025-11-20" },
    transaction: { median_price_per_m2: 16400, sample_n: 13000, window: { from: "2024-11-20", to: "2025-11-23" } },
  },
  distribution: {
    asking_rent_monthly_per_m2: { p10: 50, p25: 62, p50: 75.45, p75: 90, p90: 110 },
    transaction_price_per_m2: { p10: 12000, p25: 14000, p50: 16400, p75: 19000, p90: 22000 },
  },
  assumptions: { vacancy_included: false, tax_included: false, maintenance_included: false, transaction_costs_included: false },
  quality: { coverage: "full", confidence: "high", as_of: "2025-11-23", stale: false, notes: ["indicative gross yield, excludes vacancy and tax"] },
};
const SPREAD = {
  location: { name: "Warszawa", country_code: "PL", location_type: "city", teryt: "1465" },
  metric: "asking_to_transaction_price_spread",
  currency: "PLN",
  segment: { market_type: "all", property_type: "apartment", area_bucket: null },
  result: { spread_pct: 8.41, calculation_method: "relative_difference_of_market_medians", matched_observations: false },
  inputs: {
    asking: { median_price_per_m2: 16500, sample_n: 200, snapshot_date: "2026-06-01" },
    transaction: { median_price_per_m2: 15220, sample_n: 500, window: { from: "2025-06-01", to: "2026-06-01" } },
  },
  distribution: {
    asking_sale_per_m2: { p10: 12000, p25: 14500, p50: 16500, p75: 19000, p90: 23000 },
    transaction_price_per_m2: { p10: 11000, p25: 13200, p50: 15220, p75: 18000, p90: 21000 },
  },
  quality: { coverage: "full", confidence: "high", as_of: "2026-06-01", stale: false, notes: ["spread = how far the median asking price exceeds the median transaction price (may be negative)"] },
};
const AREA_TX = { median_ppsqm: 15000, sample_n: 40, basis: "deeds_asof12", window_start: "2025-07-01", window_end: "2026-06-30", dense_month: null, stale: false };
const AREA_LADDER = { p10: 11000, p25: 13000, p50: 15000, p75: 17000, p90: 19000 };
const AREA_ASKING_LADDER = { p10: 12100, p25: 14200, p50: 16125, p75: 18300, p90: 20500 };
const NO_LADDER = { p10: null, p25: null, p50: null, p75: null, p90: null };
const AREA_QUALITY = { coverage: "full", confidence: "high", as_of: "2026-06-30", stale: false, suppressed_reason: null, notes: ["offers are counted inside the drawn area"] };
const AREA_SUPPRESSED = { ...AREA_QUALITY, coverage: "suppressed", confidence: "low", suppressed_reason: "fewer than 10 transactions in the area" };
const FLOOD = {
  location: { name: "Warszawa", country_code: "PL", location_type: "city", teryt: "1465" },
  metric: "flood_exposure_share",
  result: { flood_share_pct: 18.5, by_severity: { low: 10, medium: 60, high: 30 } },
  inputs: { assessed_sample_n: 540, window: "all_time" },
  quality: { coverage: "full", confidence: "high", as_of: "2026-06-01", stale: false, notes: ["aggregated over the county's whole transaction history (all-time, no date window)"] },
};
const OFFER_LADDER = { p10: 9000, p25: 11000, p50: 13000, p75: 15000, p90: 18000 };
const OFFER_EMPTY_BLOCK = { basis: "active_listings_today", as_of: "2026-11-12", sample_n: 4, coverage: "suppressed", reason: "insufficient_sample" };
const OFFER_NO_RENT = { ...OFFER_EMPTY_BLOCK, asking_rent_monthly_per_m2: null, asking_rent_monthly_total: null };
const OFFER_MARKET = {
  location: { name: "Gdańsk", country_code: "PL", location_type: "county", teryt: "2261" },
  metric: "asking_offer_market",
  currency: "PLN",
  segment: { market_type: "all", property_type: "apartment", area_bucket: "all" },
  sale: { ...OFFER_EMPTY_BLOCK, sample_n: 120, coverage: "full", reason: null, asking_sale_per_m2: OFFER_LADDER, asking_sale_total: { p10: 400000, p25: 480000, p50: 560000, p75: 650000, p90: 780000 } },
  rent: {
    ...OFFER_EMPTY_BLOCK, sample_n: 64, coverage: "full", reason: null,
    asking_rent_monthly_per_m2: { p10: 48.5, p25: 55.25, p50: 62, p75: 71.4, p90: 85 },
    asking_rent_monthly_total: { p10: 2200, p25: 2600, p50: 3100, p75: 3800, p90: 4900 },
  },
  trend: null,
  quality: { coverage: "full", confidence: "high", notes: ["sample_n is the number of offers in the sample"] },
};
const INVESTMENT_ROW = {
  investment_id: 41, name: "Osiedle Zielone", brand: null, companies: [], locality: "Kraków", street: "Złota",
  centroid: [19.94512, 50.06143], distance_m: null, addresses_in_area: 1, addresses_total: 1,
  first_seen: "2026-04-14", first_seen_source: "price_list", last_seen: "2026-10-30", price_list_date: "2026-10-30", n_units: 48, units_by_kind: { flat: 48, house: 0, unknown: 0 },
  pm2_median: 15300, pm2_min: 13900, pm2_max: 17250,
  price_change: {
    d30: { from_pm2: 14820, to_pm2: 15300, pct: 3.2, from_date: "2026-10-01", to_date: "2026-10-30", n_addresses: 1 },
    d90: null,
    unavailable_reason: { d30: null, d90: "younger_than_window" },
  },
  unit_mix: {
    buckets: [
      { range: "<40", units: 12, median_pm2: 16000, median_price_total: 560000 },
      { range: "40-60", units: 30, median_pm2: 15100, median_price_total: 760000 },
      { range: "60-80", units: 6, median_pm2: 14200, median_price_total: 950000 },
      { range: ">=80", units: 0, median_pm2: null, median_price_total: null },
    ],
    area_source: { declared: 40, derived: 8, unknown: 0 },
  },
};
// The second company has a legal form that is never listed by name.
const SAMPLE_COMPANIES = [
  { name: "Sample Homes sp. z o.o.", legal_form: "spzoo", nip: "0000000001", krs: "0000000002" },
  { name: "Jan Testowy", legal_form: "natural_person", nip: "0000000003", krs: "" },
];
const INVESTMENTS = {
  locked: false,
  summary: {
    n_investments: 3, n_unnamed_investments: 0, n_units: 90, units_by_kind: { flat: 90, house: 0, unknown: 0 },
    pm2_median: 15100, pm2_median_n_addresses: 10, pm2_min: 12000, pm2_max: 19000, price_min: 300000, price_max: 1200000,
    area_mix: { buckets: { "<40": 10, "40-60": 50, "60-80": 30, ">80": 0 }, n_units_with_area: 90 },
    price_change: { d30: { median_pct: 1.8, n_investments: 2 }, d90: null },
  },
  summary_unavailable_reason: null,
  unnamed_investments: 0,
  as_of: "2026-10-30",
  corpus_coverage: { basis: "developer_price_lists", as_of: "2026-10-30", unlocated: 0, unmatched_addresses: 0, excluded_addresses: 0, note: "n" },
  note: "service note",
};

const num = (v: unknown): number | null => (v == null ? null : Number(v));
const refundedError = (status: number, extra: Record<string, unknown> = {}, headers?: Record<string, string>): StubReply =>
  ({ status, cost: 0, body: { error: status === 504 ? "Gateway Timeout" : "Service unavailable", ...extra }, ...(headers ? { headers } : {}) });

// The by-code answer echoes the place and the band it was asked for.
function codeMetric(sample: typeof YIELD | typeof SPREAD, noData: string) {
  return (query: URLSearchParams): StubReply => {
    const location = query.get("location");
    if (location === UNKNOWN_PLACE) return unknownLocation(UNKNOWN_PLACE);
    const teryt = query.get("teryt");
    const segment = { ...sample.segment, market_type: query.get("marketType") ?? sample.segment.market_type, area_bucket: query.get("areaBucket") };
    const body = { ...sample, location: { ...sample.location, name: location ?? sample.location.name, teryt: teryt ?? sample.location.teryt }, segment };
    if (teryt !== EMPTY_TERYT && teryt !== STALE_TERYT) return { body };
    const isYield = "gross_yield_pct" in sample.result;
    const result = { ...sample.result, [isYield ? "gross_yield_pct" : "spread_pct"]: null };
    // An offer snapshot that is too old is the one answer by code that is refunded.
    if (teryt === STALE_TERYT) return { cost: 0, body: { ...body, result, quality: { ...sample.quality, coverage: "data_stale", confidence: "low" } } };
    const missing = isYield
      ? { rent: { median_monthly_asking_per_m2: null, annualized_per_m2: null, sample_n: 0, snapshot_date: null } }
      : { asking: { median_price_per_m2: null, sample_n: 0, snapshot_date: null } };
    const distribution = { ...sample.distribution, [isYield ? "asking_rent_monthly_per_m2" : "asking_sale_per_m2"]: NO_LADDER };
    return { body: { ...body, result, inputs: { ...sample.inputs, ...missing }, distribution, quality: { ...sample.quality, coverage: noData, confidence: "low" } } };
  };
}

function drawnArea(body: Record<string, unknown>) {
  const centroid = body.polygon ? { latitude: 50.05, longitude: 19.95 } : { latitude: body.latitude, longitude: body.longitude };
  return { country_code: "PL", location_type: "area", area_km2: body.polygon ? 79.5 : 3.14, centroid };
}

const PRIMARY_DEEDS_NOTE = "transactions are primary-market apartment deeds with a price, including deeds with a small share of common parts, priced as the whole unit";

// Area lookups pick their branch by the latitude of the circle.
function areaMetric(kind: "spread" | "yield") {
  return (_query: URLSearchParams, body: Record<string, unknown>): StubReply => {
    if (body.latitude === DISABLED_LAT) return refundedError(503, { mode: "spatial-disabled" });
    if (body.latitude === TIMEOUT_LAT) return refundedError(504);
    const none = body.latitude === NO_DATA_LAT;
    const market = body.marketType ?? "secondary";
    const segment = { market_type: market, property_type: "apartment", area_bucket: body.areaBucket ?? "all" };
    const transactions = none ? { ...AREA_TX, median_ppsqm: null, sample_n: 3 } : AREA_TX;
    const quality = market === "primary" ? { ...AREA_QUALITY, notes: [...AREA_QUALITY.notes, PRIMARY_DEEDS_NOTE] } : AREA_QUALITY;
    const shared = { location: drawnArea(body), segment, quality: none ? AREA_SUPPRESSED : quality };
    const reply = kind === "spread"
      ? {
        ...shared,
        result: { spread_pct: none ? null : 7.5 },
        inputs: { offers: { median_ppsqm: none ? null : 16125, sample_n: none ? null : 30, basis: "listings_created_in_window", window_start: "2025-07-01", window_end: "2026-06-30" }, transactions },
        distribution: { asking_sale_per_m2: none ? NO_LADDER : AREA_ASKING_LADDER, transaction_price_per_m2: none ? NO_LADDER : AREA_LADDER },
      }
      : {
        ...shared,
        result: { gross_yield_pct: none ? null : 5.2 },
        inputs: { rent: { median_ppsqm_monthly: none ? null : 65, sample_n: none ? null : 25, basis: "active_listings_today", as_of: "2026-11-12" }, transactions },
        distribution: { asking_rent_monthly_per_m2: NO_LADDER, transaction_price_per_m2: none ? NO_LADDER : AREA_LADDER },
      };
    return none ? { cost: 0, body: reply } : { body: reply };
  };
}

function offerMarket(query: URLSearchParams, body: Record<string, unknown>): StubReply {
  const area = body.polygon !== undefined || body.latitude !== undefined;
  const teryt = query.get("teryt");
  if (teryt === DISABLED_TERYT) return refundedError(503, { mode: "offer-market-disabled" });
  if (teryt === TIMEOUT_TERYT || body.latitude === TIMEOUT_LAT) return refundedError(504);
  if (query.get("location") === UNKNOWN_PLACE) return unknownLocation(UNKNOWN_PLACE);
  const segment = { ...OFFER_MARKET.segment, market_type: query.get("marketType") ?? body.marketType ?? "all", area_bucket: query.get("areaBucket") ?? body.areaBucket ?? "all" };
  const location = area ? drawnArea(body) : { ...OFFER_MARKET.location, name: query.get("location") ?? OFFER_MARKET.location.name, teryt: teryt ?? OFFER_MARKET.location.teryt };
  if (teryt === EMPTY_TERYT) {
    const sale = { ...OFFER_EMPTY_BLOCK, asking_sale_per_m2: null, asking_sale_total: null };
    return { cost: 0, body: { ...OFFER_MARKET, location, segment, sale, rent: OFFER_NO_RENT, quality: { ...OFFER_MARKET.quality, coverage: "suppressed", confidence: "low" } } };
  }
  // The drawn area has too few rent offers, so its rent block is suppressed.
  const partial = area ? { rent: OFFER_NO_RENT, quality: { ...OFFER_MARKET.quality, coverage: "suppressed" } } : {};
  return { body: { ...OFFER_MARKET, location, segment, ...partial } };
}

function floodRisk(query: URLSearchParams): StubReply {
  const location = query.get("location");
  if (location === UNKNOWN_PLACE) return unknownLocation(UNKNOWN_PLACE);
  const teryt = query.get("teryt");
  const body = { ...FLOOD, location: { ...FLOOD.location, name: location ?? FLOOD.location.name, teryt: teryt ?? FLOOD.location.teryt } };
  if (teryt !== EMPTY_TERYT) return { body };
  return {
    cost: 0,
    body: { ...body, result: { flood_share_pct: null, by_severity: { low: null, medium: null, high: null } }, inputs: { assessed_sample_n: 3, window: "all_time" }, quality: { ...FLOOD.quality, coverage: "suppressed", confidence: "low" } },
  };
}

function developerInvestments(query: URLSearchParams): StubReply {
  const teryt = query.get("teryt");
  if (teryt === DISABLED_TERYT) return refundedError(503, { mode: "developer-investments-disabled" });
  if (teryt === TIMEOUT_TERYT) return refundedError(504);
  if (teryt === LOCKED_TERYT) return { cost: 0, body: { locked: true } };
  const location = query.get("location");
  if (location === UNKNOWN_PLACE) return unknownLocation(UNKNOWN_PLACE);
  const circle = query.get("lat") !== null;
  const limit = Number(query.get("limit") ?? 20);
  const q = {
    teryt, location, resolved_teryt: circle ? null : teryt ?? "1261", street: query.get("street"), lat: num(query.get("lat")), lng: num(query.get("lng")),
    radius_km: circle ? Number(query.get("radiusKm") ?? 2) : null, investment_id: num(query.get("investmentId")), limit, note: null,
  };
  if (teryt === EMPTY_TERYT) {
    return { body: { ...INVESTMENTS, query: q, summary: null, summary_unavailable_reason: "too_few_investments", data: [], pagination: { limit, has_more: false } } };
  }
  if (num(query.get("investmentId")) === MISSING_INVESTMENT) return { body: { ...INVESTMENTS, query: q, data: [], pagination: { limit, has_more: false } } };
  const row = circle ? { ...INVESTMENT_ROW, distance_m: 420 } : INVESTMENT_ROW;
  const more = query.get("cursor") === null && query.get("investmentId") === null;
  const second = { ...row, investment_id: 42, name: "Sample Estate", brand: { id: "b-7", name: "Sample Homes" }, companies: SAMPLE_COMPANIES, street: "Srebrna", n_units: 30, units_by_kind: { flat: 28, house: 2, unknown: 0 } };
  return { body: { ...INVESTMENTS, query: q, data: more ? [row, second] : [row], pagination: { limit, has_more: more, ...(more ? { next_cursor: NEXT_CURSOR } : {}) } } };
}

// Units of one investment: 3 sample units, paged by page and limit; a sentinel investment id picks the failure branches.
function investmentUnits(query: URLSearchParams, _body: Record<string, unknown>, match: RegExpExecArray | null): StubReply {
  const id = Number(match?.[1]);
  if (id === DISABLED_INVESTMENT) return refundedError(503, { mode: "developer-investments-disabled" });
  if (id === TIMEOUT_INVESTMENT) return refundedError(504);
  if (id === LOCKED_INVESTMENT) return { cost: 0, body: { locked: true, investment: null, as_of: null, units_total: null, data: [], pagination: { page: 1, limit: 50, total: 0, pages: 0 }, note: "n" } };
  if (id === MISSING_INVESTMENT) return { status: 404, cost: 0, body: { error: "Investment not found", hint: "Pass the investment_id of an investment returned by GET /api/v1/developer-investments." } };
  const all = [UNIT_MOVED, UNIT_STEADY, UNIT_PROFILE];
  const page = Number(query.get("page") ?? 1);
  const limit = Number(query.get("limit") ?? 50);
  const data = all.slice((page - 1) * limit, page * limit);
  return { body: unitsPage({ data, units_total: all.length, pagination: { page, limit, total: all.length, pages: Math.ceil(all.length / limit) } }) };
}

function investmentUnit(_query: URLSearchParams, _body: Record<string, unknown>, match: RegExpExecArray | null): StubReply {
  const unitId = match?.[2] ?? "";
  if (unitId === MISSING_UNIT) return { status: 404, cost: 0, body: { error: "Unit not found", hint: "Pass the unit_id from the unit list of the same investment, unchanged." } };
  if (unitId === WITHDRAWN_UNIT) {
    const withdrawn = { ...UNIT_DETAIL, status: "withdrawn", withdrawn_since: "2026-11-02", price_history: { ...UNIT_DETAIL.price_history, points: UNIT_DETAIL.price_history.points.slice(0, 2).map((p, i) => (i === 1 ? { ...p, to: "2026-11-02" } : p)) } };
    return { body: unitDetail({ unit: withdrawn }) };
  }
  return { body: unitDetail({ unit: { ...UNIT_DETAIL, unit_id: UNIT_ID_MOVED } }) };
}

// An empty answer is a normal 200 and is charged; an unavailable route and the time limit are refunded.
function primaryMarket(query: URLSearchParams): StubReply {
  if (isLat(query, DISABLED_LAT)) return disabled("area-disabled");
  if (isLat(query, TIMEOUT_LAT)) return refundedError(504);
  if (isLat(query, LOCKED_LAT)) return { cost: 0, body: lockedPrimaryMarket() };
  const answer = isLat(query, NO_DATA_LAT) ? noDataPrimaryMarket()
    : isLat(query, QUIET_LAT) ? quietPrimaryMarket()
    : isLat(query, SCATTERED_LAT) ? scatteredPrimaryMarket()
    : fullPrimaryMarket();
  const months = Number(query.get("months") ?? 12);
  return { body: { ...answer, query: { lat: Number(query.get("lat")), lng: Number(query.get("lng")), radius_km: Number(query.get("radiusKm") ?? 2), months } } };
}

// The first delivery of a report is charged, also when fetched by reportId; the same report again is free.
function areaReport(_query: URLSearchParams, body: Record<string, unknown>): StubReply {
  const wait = (seconds: number) => ({ "Retry-After": String(seconds) });
  switch (body.latitude) {
    case NO_DATA_LAT: return { body: insufficientAreaReport() };
    case PENDING_LAT: return { status: 202, headers: wait(20), body: { report_id: SAMPLE_REPORT_ID, status: "pending", retry_after_seconds: 20 } };
    case BUSY_LAT: return { status: 429, headers: wait(20), body: { error: "Too Many Requests", code: "area_report_in_progress", report_id: SAMPLE_REPORT_ID, retry_after_seconds: 20 } };
    case DISABLED_LAT: return refundedError(503, { mode: "area-report-api-disabled" });
    case FAILED_LAT: return { status: 502, headers: wait(180), body: { error: "Bad Gateway", code: "area_report_failed", reason: "error", report_id: SAMPLE_REPORT_ID, retry_after_seconds: 180 } };
    case TIMEOUT_LAT: return { status: 504, headers: wait(300), body: { error: "Gateway Timeout", code: "area_report_failed", reason: "timeout", report_id: SAMPLE_REPORT_ID, retry_after_seconds: 300 } };
    default: return { cost: body.reportId === REPEAT_REPORT_ID ? 0 : 30, body: fullAreaReport() };
  }
}

export const TOOL_REPLY_ROUTES: Record<string, StubRoute> = {
  "GET /api/v1/price-per-m2": {
    cost: 1,
    respond: (query) => {
      const dateTo = query.get("dateTo") ?? "";
      if (dateTo.startsWith("1991")) return { status: 503, cost: 0, headers: { "Retry-After": "30" }, body: { error: "Figures for this period are being prepared" } };
      if (dateTo.startsWith("1990")) return { body: [] };
      return { body: query.get("teryt") ? PRICE_ROWS.slice(0, 1) : PRICE_ROWS };
    },
  },
  "GET /api/v1/districts": { cost: 0, respond: () => ({ body: DISTRICT_NAMES }) },
  "GET /api/v1/districts/coverage": {
    cost: 0,
    respond: (query) => {
      const data = (query.get("names") ?? "").split(",").map((name) => ({
        name, rcn_district: true, transactions: 2, price_samples: 2, date_from: "2024-01-10", date_to: "2024-02-25", gmina: null,
      }));
      return { body: { data, meta: { total: data.length } } };
    },
  },
  "GET /api/v1/stats": { cost: 1, respond: () => ({ body: STATS }) },
  "GET /api/v1/stats/price-histogram": {
    cost: 2,
    respond: (query) => {
      if (query.get("location") === UNKNOWN_PLACE) return unknownLocation(UNKNOWN_PLACE);
      return { body: Number(query.get("max")) === 1 ? [] : HISTOGRAM_BINS };
    },
  },
  "GET /api/v1/locations": { cost: 0, respond: locations },
  "GET /api/v1/parcels/resolve": { cost: 0, respond: resolve },
  "GET /api/v1/parcels": { cost: 2, respond: parcels },
  "GET /api/v1/parcels/map": { cost: 5, respond: () => ({ body: PARCEL_FEATURES }) },
  "POST /api/v1/parcels/spatial": { cost: 5, respond: () => ({ body: PARCEL_FEATURES }) },
  "GET /api/v1/transactions/summary/compare": { cost: 5, respond: compare },
  "GET /api/v1/demographics": { cost: 1, respond: demographics },
  "GET /api/v1/infrastructure-signals": { cost: 1, respond: signals },
  "GET /api/v1/valuations": { cost: 5, respond: valuation },
  "GET /api/v1/valuations/land": { cost: 5, respond: landValuation },
  "GET /api/v1/permits/area": { cost: 5, respond: permits },
  "GET /api/v1/rental-yield": { cost: 1, respond: codeMetric(YIELD, "no_rental_data") },
  "GET /api/v1/price-spread": { cost: 1, respond: codeMetric(SPREAD, "no_asking_data") },
  "POST /api/v1/rental-yield/spatial": { cost: 5, respond: areaMetric("yield") },
  "POST /api/v1/price-spread/spatial": { cost: 5, respond: areaMetric("spread") },
  "GET /api/v1/offer-market": { cost: 1, respond: offerMarket },
  "POST /api/v1/offer-market/spatial": { cost: 5, respond: offerMarket },
  "GET /api/v1/flood-risk": { cost: 1, respond: floodRisk },
  "GET /api/v1/developer-investments": { cost: 10, respond: developerInvestments },
  "GET /api/v1/transactions/primary-projects": { cost: 5, respond: primaryMarket },
  "POST /api/v1/area-reports": { cost: 0, respond: areaReport },
};

// Routes with a path parameter.
export const TOOL_REPLY_PATTERNS: Array<{ pattern: RegExp; route: StubRoute }> = [
  { pattern: /^GET \/api\/v1\/parcels\/([^/]+)\/report$/, route: { cost: 45, respond: report } },
  { pattern: /^GET \/api\/v1\/developer-investments\/(\d+)\/units$/, route: { cost: 10, respond: investmentUnits } },
  { pattern: /^GET \/api\/v1\/developer-investments\/(\d+)\/units\/([^/]+)$/, route: { cost: 2, respond: investmentUnit } },
];
