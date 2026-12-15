// Sample bodies of the primary-market area endpoint: a full answer, an area with no data, a quiet area and a locked answer.
// Shared by the tool tests and the reply stub; the values are invented.
import type { PrimaryMarketAreaResponse, PrimaryMarketProject } from "../../api-client.js";

// The service note verbatim: the guard test scans what the tool prints, so a shorter paraphrase would hide a leak.
const NOTE =
  "Registered sales deeds from the price register, not units and not unsold supply: a deed covering several units counts once. Residential units only. The primary market is only what the register marked as such; deeds without that mark are counted separately in `unknown_market_deed_count`, so a low primary count can mean missing marks and not missing sales. A development on several parcels shows up as several projects; primary deeds outside the listed projects, including deeds without a parcel, are in `other_deed_count`. Streets can be approximate addresses. `distance_m` is the distance from the centre to the nearest primary deed of the project in the current window, not to the whole development. Medians use market-priced deeds only and are withheld when too few deeds carry a price. The register lags by months, so the latest months are under-counted: see `freshness`. Data current as of `data_as_of`.";

const project = (over: Partial<PrimaryMarketProject>): PrimaryMarketProject => ({
  parcel_id: "146518_8.0108.27/3",
  parcel_number: "27/3",
  streets: ["Sampleowa"],
  building_numbers: ["1", "1A"],
  deed_count: 18,
  first_date: "2025-03-04",
  last_date: "2026-01-20",
  median_price_per_m2: 14_850,
  median_usable_area_m2: 52.4,
  n_priced: 17,
  band: "low_sample",
  distance_m: 420,
  confidence: "medium",
  ...over,
});

const base = {
  locked: false,
  query: { lat: 52.0928, lng: 21.0225, radius_km: 2, months: 12 },
  truncated: false,
  data_as_of: "2026-12-02T03:10:00.000Z",
  calculation: { basis: "market" },
  note: NOTE,
};

const FRESH_KNOWN = [{ county_code: "1465", as_of: "2026-11-20", stale: false }];

export function fullPrimaryMarket(): PrimaryMarketAreaResponse {
  return {
    ...base,
    window: { from: "2025-12-02", to: "2026-12-02", deed_count: 64, median_price_per_m2: 15_200, n_priced: 52, band: "full" },
    previous_window: { from: "2024-12-02", to: "2025-12-01", deed_count: 81 },
    unknown_market_deed_count: 23,
    unit_deeds_in_radius: 410,
    projects: [
      project({}),
      project({
        parcel_id: "146518_8.0108.31", parcel_number: "31", streets: ["Przykładowa", "Wzorcowa"], building_numbers: ["4", "6"],
        deed_count: 12, first_date: "2026-02-10", last_date: "2026-02-10", median_price_per_m2: null, median_usable_area_m2: null,
        n_priced: 3, band: "suppressed", distance_m: 1_130,
      }),
    ],
    other_deed_count: 34,
    freshness: [...FRESH_KNOWN, { county_code: "1401", as_of: "2025-06-30", stale: true }],
    freshness_state: "known",
  };
}

// Nothing held in the circle: the denominator is 0, so the zeros mean no data, not no sales.
export function noDataPrimaryMarket(): PrimaryMarketAreaResponse {
  return {
    ...base,
    window: { from: "2025-12-02", to: "2026-12-02", deed_count: 0, median_price_per_m2: null, n_priced: 0, band: "no_data" },
    previous_window: { from: "2024-12-02", to: "2025-12-01", deed_count: 0 },
    unknown_market_deed_count: 0,
    unit_deeds_in_radius: 0,
    projects: [],
    other_deed_count: 0,
    freshness: [],
    freshness_state: "unknown",
  };
}

// Deeds are held but none is primary-market in the current window.
export function quietPrimaryMarket(): PrimaryMarketAreaResponse {
  return {
    ...base,
    window: { from: "2025-12-02", to: "2026-12-02", deed_count: 0, median_price_per_m2: null, n_priced: 0, band: "no_data" },
    previous_window: { from: "2024-12-02", to: "2025-12-01", deed_count: 5 },
    unknown_market_deed_count: 9,
    unit_deeds_in_radius: 120,
    projects: [],
    other_deed_count: 0,
    freshness: FRESH_KNOWN,
    freshness_state: "known",
  };
}

// Primary deeds exist, but none is listed as a project (all counted as other).
export function scatteredPrimaryMarket(): PrimaryMarketAreaResponse {
  return {
    ...quietPrimaryMarket(),
    window: { from: "2025-12-02", to: "2026-12-02", deed_count: 4, median_price_per_m2: null, n_priced: 4, band: "suppressed" },
    other_deed_count: 4,
  };
}

export function lockedPrimaryMarket(): PrimaryMarketAreaResponse {
  return {
    ...base,
    locked: true,
    window: null,
    previous_window: null,
    unknown_market_deed_count: null,
    unit_deeds_in_radius: null,
    projects: [],
    other_deed_count: null,
    freshness: null,
    freshness_state: null,
    data_as_of: null,
    calculation: null,
    note: "Area data is available to API-key and OAuth callers and to accounts on a paid plan or an active trial; this response carries no deeds and no charge.",
  };
}
