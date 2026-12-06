// One case per transaction layer: the retired tool name, the layer value, the upstream route and the bodies the stub API answers with.
// Shared by the alias snapshot tests (HTTP and stdio) and the tool-handler tests.
// The stub answers by id: TX_ID gets the populated body, TX_ID_EMPTY the empty one, TX_ID_UNKNOWN a 404.
export const TX_ID = "11111111-2222-3333-4444-555555555555";
export const TX_ID_EMPTY = "22222222-2222-3333-4444-555555555555";
export const TX_ID_UNKNOWN = "33333333-2222-3333-4444-555555555555";
export const TX_ID_OTHER = "99999999-8888-7777-6666-555555555555";

export interface TxLayerCase {
  /** Name the layer's tool had before the merge into get_transaction_layer. */
  alias: string;
  layer: string;
  /** Last path segment of /api/v1/transactions/:id/<segment>. */
  segment: string;
  populated: unknown;
  empty: unknown;
}

const noRows = { data: [], truncated: false };

export const TX_LAYER_CASES: TxLayerCase[] = [
  {
    alias: "get_building_breakdown", layer: "buildings", segment: "buildings",
    populated: {
      data: [
        { building_type: 110, footprint_area_m2: "250.00", footprint_area_alt_m2: "280.00", footprint_divergent: true, storeys: 3, est_total_area_m2: "750.00", match_confidence: "high" },
        { building_type: 127, footprint_area_m2: "40.00", footprint_area_alt_m2: null, footprint_divergent: null, storeys: 1, est_total_area_m2: "40.00", match_confidence: "low" },
      ],
      truncated: false,
    },
    empty: noRows,
  },
  {
    alias: "get_transaction_flood", layer: "flood", segment: "flood",
    populated: {
      data: [{
        flood_risk: "high", severity_rank: 1, worst_scenario: "river flood, 1-in-10-year", source: "river",
        depth_class: null, pct_in_zone: "45.00", nearest_zone_m: 0,
        scenarios: [{ scenario: "river flood, 1-in-10-year", source: "river", returnPeriod: 10, severity: 1, isLeveeFailure: false, depthClass: null }],
      }],
      truncated: false,
    },
    empty: noRows,
  },
  {
    alias: "get_transaction_heritage", layer: "heritage", segment: "heritage",
    populated: {
      data: [{
        heritage_status: "listed", severity_rank: 1, pct_in_zone: "45.00", site_count: 1,
        sites: [{ category: "building", name: "Townhouse", function: "residential", period: "19th c.", entry_date: "1967-05-12" }],
      }],
      truncated: false,
    },
    empty: noRows,
  },
  {
    alias: "get_transaction_landslide", layer: "landslide", segment: "landslide",
    populated: {
      data: [{ landslide_risk: "landslide", severity_rank: 1, pct_in_zone: "45.00", zones: [{ kind: "landslide", source_version_date: "2021-03-15" }] }],
      truncated: false,
    },
    empty: noRows,
  },
  {
    alias: "get_transaction_subsurface", layer: "subsurface", segment: "subsurface",
    populated: {
      data: [{
        mining_status: "active", mineral_class: "subsidence", mining_overlap_pct: "30.00",
        mining_terrains: [{ name: "Example terrain", status: "active", mineral_class: "subsidence", oversight_authority: "Regional mining office", valid_until: "2040-01-01", revoked_on: null, overlap_pct: "30.00" }],
        mining_terrains_capped: false,
        groundwater_status: "documented", groundwater_overlap_pct: "100.00",
        groundwater_bodies: [{ number: 101, name: "Example reservoir", documentation_status: "documented", documented_year: 1998, depth_from_m: 120, medium_type: "porous", overlap_pct: "100.00" }],
        groundwater_bodies_capped: false,
      }],
      truncated: false,
    },
    empty: noRows,
  },
  {
    alias: "get_transaction_roads", layer: "roads", segment: "roads",
    populated: {
      data: [{
        assessed: true, access_indicator: "likely", access_rule_version: 1,
        public_road_distance_m: "8.20", public_road_edge_distance_m: "4.70", public_road_category: "municipal", public_road_class: "local",
        public_road_at_grade: true, any_road_distance_m: "8.20", major_road_distance_m: null, source_as_of: "2025-04-01",
      }],
      truncated: false,
    },
    empty: noRows,
  },
  {
    alias: "get_transaction_surroundings", layer: "surroundings", segment: "surroundings",
    populated: {
      data: [{
        assessed: true, cemetery_distance_m: 240.5, landfill_distance_m: null, sewage_treatment_distance_m: null,
        industrial_area_distance_m: "890.00", industrial_plant_distance_m: "1500.00", livestock_farm_distance_m: null,
      }],
      truncated: false,
    },
    empty: noRows,
  },
  {
    alias: "get_transaction_transit", layer: "transit", segment: "transit",
    populated: {
      data: [{
        rail_distance_m: 850, rail_stop_name: "Central Station", metro_distance_m: null, metro_stop_name: null,
        tram_distance_m: 300, tram_stop_name: "Market Square", bus_distance_m: 120, bus_stop_name: "Post Office",
      }],
      truncated: false,
    },
    empty: noRows,
  },
  {
    alias: "get_transaction_permits", layer: "permits", segment: "permits",
    populated: {
      data: [
        { record_kind: "permit", intent_type: "multi_family", object_category: "XIII", works_type: "new_construction", status: "granted", decision_date: "2024-05-20", intake_date: "2024-03-01", authority: "Starost", address_street: "Example St", address_number: "5", address_city: "Example City", volume_m3: 4200 },
        { record_kind: "notification", intent_type: null, object_category: "I", works_type: "extension", status: null, decision_date: null, intake_date: "2025-01-10", authority: "Starost", address_street: null, address_number: null, address_city: null, volume_m3: null },
      ],
      truncated: false,
      coverage: "covered",
      note: "Decision outcomes are not held.",
    },
    empty: { ...noRows, coverage: "covered_no_data", note: "Decision outcomes are not held." },
  },
  {
    alias: "get_transaction_planning", layer: "planning", segment: "planning",
    populated: {
      data: [{
        parcel_ord: 1, kind: "zone", zone_symbol: "MW", zone_name: "Multi-family housing", pct_of_parcel: "100.00",
        max_building_height_m: "22.00", max_development_intensity: "1.80", max_built_up_coverage_pct: "40.00", min_bio_active_area_pct: "25.00",
        params_mixed: false, effective_from: "2025-06-01",
      }],
      truncated: false, coverage: "covered", parcels_total: 1, parcels_covered: 1, note: null,
    },
    empty: { ...noRows, coverage: "not_covered", parcels_total: 1, parcels_covered: 0, note: null },
  },
  {
    alias: "get_transaction_farmland", layer: "farmland", segment: "farmland",
    populated: {
      data: [{ eligible_area_m2: 3984, pct_of_parcel: 87, feature_count: 2 }],
      truncated: false, parcels_total: 1, parcels_with_data: 1, as_of: "2026-07-01",
    },
    empty: { ...noRows, parcels_total: 0, parcels_with_data: 0, as_of: null },
  },
  {
    alias: "get_transaction_nature", layer: "nature", segment: "nature",
    populated: {
      data: [{
        forest_distance_m: 0, forest_overlap_pct: "35.00", protection_rank: 1, building_restriction: "statutory_ban",
        protected_overlap_pct: "60.00", protected_forms: ["national_park"],
        protected_areas: [{ form: "national_park", name: "Example National Park", overlap_pct: "50.00" }],
      }],
      truncated: false,
    },
    empty: { ...noRows, coverage: "covered_no_data" },
  },
];
