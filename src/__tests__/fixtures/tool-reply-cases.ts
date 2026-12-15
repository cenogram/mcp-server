// Cases that freeze the replies of the current tools; appended to the retired-tool cases of the same baseline.
// Only the success case of a tool runs over both transports: the code path is the same and stdio doubles the time.
import { SQUARE_POLYGON } from "./compact-fixtures.js";
import { SAMPLE_REPORT_ID } from "./area-report-sample.js";
import { UNIT_ID_MOVED } from "./developer-units-sample.js";
import {
  BUSY_LAT, DISABLED_INVESTMENT, DISABLED_LAT, DISABLED_TERYT, EMPTY_TERYT, FAILED_LAT, FULL_REPORT_PARCEL, HUGE, LOCKED_INVESTMENT, LOCKED_TERYT, MISSING_INVESTMENT, MISSING_PARCEL, MISSING_UNIT,
  NEXT_CURSOR, NO_DATA_LAT, TIMEOUT_INVESTMENT, WITHDRAWN_UNIT,
  LOCKED_LAT, NO_PARCELS_LAT, PENDING_LAT, QUIET_LAT, REPEAT_REPORT_ID, SCATTERED_LAT, SPARSE_REPORT_PARCEL, STALE_TERYT, TIMEOUT_LAT,
  TIMEOUT_TERYT, UNKNOWN_PLACE,
} from "./tool-reply-bodies.js";

export type Channel = "http" | "stdio";
export interface ToolReplyCase { key: string; tool: string; args: Record<string, unknown>; channels?: Channel[] }

type Variant = [name: string, args: Record<string, unknown>];

// The first variant is the success case and runs over both transports; the rest run over HTTP only.
function cases(tool: string, variants: Variant[]): ToolReplyCase[] {
  return variants.map(([name, args], i) => ({ key: `${tool}|${name}`, tool, args, ...(i === 0 ? {} : { channels: ["http"] as Channel[] }) }));
}

// Both dates are always given: the default window and period read the clock, which fake timers cover elsewhere.
const WINDOW = { dateFrom: "2023-01-01", dateTo: "2024-12-31" };
const POINT = { lat: 52.2297, lng: 21.0122 };
const PERMIT_POINT = { lat: 52.0928, lng: 21.0225 };

// Refusals with a billing link (401/402) are left out: their link depends on the transport setting, pinned elsewhere.
export const DEFAULT_TOOL_CASES: ToolReplyCase[] = [
  ...cases("get_price_statistics", [
    ["success", WINDOW],
    ["city", { location: "Warszawa", ...WINDOW }],
    ["name-fragment", { location: "Podgórze", ...WINDOW }],
    ["teryt", { teryt: "1465", ...WINDOW }],
    ["empty", { dateFrom: "1990-01-01", dateTo: "1990-12-31" }],
    ["being-prepared", { dateFrom: "1991-01-01", dateTo: "1991-12-31" }],
  ]),
  ...cases("get_price_distribution", [
    ["success", {}],
    ["location-bins", { location: "Kraków", bins: 5 }],
    ["teryt-max-price", { teryt: "1465", maxPrice: 1_000_000 }],
    ["empty", { maxPrice: 1 }],
    ["unknown-location", { location: UNKNOWN_PLACE }],
  ]),
  // No parameters and no empty branch: one case.
  ...cases("get_market_overview", [["success", {}]]),
  ...cases("list_locations", [
    ["voivodeships", {}],
    ["parent", { parent: "14" }],
    ["invalid-parent", { parent: "1" }],
    ["search", { search: "Testville" }],
    ["search-city", { search: "Warszawa" }],
    ["search-short", { search: "q" }],
    ["empty", { search: "zzzz" }],
  ]),
  ...cases("resolve_parcel", [
    ["success", { q: "Wawer 27" }],
    ["parcel-id", { parcelId: "146518_8.0108.27" }],
    ["point", { lat: 52.1234, lng: 21.0567 }],
    ["prefix", { prefix: "146518_8.01", limit: 2 }],
    ["empty", { q: "Nowhere 1" }],
    ["empty-parcel-id", { parcelId: MISSING_PARCEL }],
    ["empty-prefix", { prefix: "999999" }],
    ["two-modes", { q: "Wawer 27", parcelId: "146518_8.0108.27" }],
  ]),
  ...cases("list_parcels_in_area", [
    ["success", { teryt: "146518" }],
    ["street", { location: "Wawer", street: "Karmelicka", buildingNumber: "10" }],
    ["cursor", { teryt: "146518", cursor: NEXT_CURSOR }],
    ["polygon", { polygon: SQUARE_POLYGON }],
    ["bbox-outlines", { bbox: "21.0,52.0,21.2,52.4", includeGeometry: true }],
    ["empty", { teryt: "146518", minArea: HUGE }],
    ["no-area", {}],
    ["unknown-location", { location: UNKNOWN_PLACE }],
  ]),
  ...cases("compare_locations", [
    ["success", { districts: "Mokotów,Wola", propertyType: "unit" }],
    ["demographics", { districts: "Mokotów,Wola", propertyType: "unit", includeDemographics: true }],
    ["empty", { districts: "Mokotów,Wola", minPrice: HUGE }],
    ["misspelled", { districts: "Mokotow,Wola", propertyType: "unit" }],
    ["no-filter", { districts: "Mokotów,Wola" }],
  ]),
  ...cases("get_demographics", [
    ["success", { location: "Warszawa" }],
    ["teryt-year", { teryt: "1465", year: 2024, category: ["economy"] }],
    ["empty", { teryt: EMPTY_TERYT }],
    ["no-location", {}],
    ["invalid-teryt", { teryt: "123" }],
    ["unknown-location", { location: UNKNOWN_PLACE }],
  ]),
  ...cases("get_infrastructure_signals", [
    ["success", { location: "Warszawa" }],
    ["teryt", { teryt: "146501" }],
    ["empty", { teryt: EMPTY_TERYT }],
    ["no-location", {}],
    ["invalid-teryt", { teryt: "14" }],
  ]),
  ...cases("estimate_value", [
    ["success", { ...POINT, area: 55 }],
    ["no-comparables-list", { ...POINT, area: 55, rooms: 3, market: "secondary", includeComps: false }],
    ["empty", { lat: NO_DATA_LAT, lng: POINT.lng, area: 55 }],
    ["parcel-unresolved", { parcelId: MISSING_PARCEL, area: 55 }],
    ["two-modes", { ...POINT, parcelId: MISSING_PARCEL, area: 55 }],
  ]),
  ...cases("estimate_land_value", [
    ["success", { ...POINT, area: 1500 }],
    ["agricultural", { ...POINT, area: 12_000, landType: "agricultural" }],
    ["parcel-id", { parcelId: "146518_8.0108.27" }],
    ["empty", { lat: NO_DATA_LAT, lng: POINT.lng, area: 1500 }],
    ["disabled", { lat: DISABLED_LAT, lng: POINT.lng, area: 1500 }],
    ["no-area", POINT],
  ]),
  ...cases("get_permits_in_area", [
    ["success", PERMIT_POINT],
    ["aggregate-only", { ...PERMIT_POINT, aggregateOnly: true }],
    ["cursor", { ...PERMIT_POINT, cursor: NEXT_CURSOR }],
    ["empty", { lat: NO_DATA_LAT, lng: PERMIT_POINT.lng }],
    ["no-parcels", { lat: NO_PARCELS_LAT, lng: PERMIT_POINT.lng }],
    ["disabled", { lat: DISABLED_LAT, lng: PERMIT_POINT.lng }],
  ]),
  // A dossier with every section filled, and one with most layers unanswered; the empty case is an unknown parcel.
  ...cases("get_parcel_report", [
    ["full-dossier", { parcelId: FULL_REPORT_PARCEL }],
    ["full-dossier-preset", { parcelId: FULL_REPORT_PARCEL, preset: "full" }],
    ["sparse-dossier", { parcelId: SPARSE_REPORT_PARCEL }],
    ["empty", { parcelId: MISSING_PARCEL }],
  ]),
];

const circle = (latitude: number) => ({ latitude, longitude: 19.95, radiusKm: 1 });

// Client-side timeouts of the area calls are left out (the stub never hangs); a 504 case is an upstream answer.
export const FLAGGED_TOOL_CASES: ToolReplyCase[] = [
  ...cases("list_coverage", (["rental_yield", "price_spread", "flood_risk"] as const).flatMap((metric): Variant[] => [
    [`${metric}-success`, { metric }],
    [`${metric}-search`, { metric, search: "gda" }],
    [`${metric}-empty`, { metric, search: "zzz" }],
  ])),
  { key: "list_coverage|short-search", tool: "list_coverage", args: { metric: "rental_yield", search: "g" }, channels: ["http"] },
  ...cases("get_rental_yield", [
    ["success", { location: "Warszawa" }],
    ["teryt-band", { teryt: "1465", areaBucket: "40-50" }],
    ["polygon", { polygon: SQUARE_POLYGON }],
    ["circle-band", { ...circle(50.06), areaBucket: "35-45" }],
    ["empty", { teryt: EMPTY_TERYT }],
    ["stale-snapshot", { teryt: STALE_TERYT }],
    ["area-empty", circle(NO_DATA_LAT)],
    ["area-disabled", circle(DISABLED_LAT)],
    ["area-504", circle(TIMEOUT_LAT)],
    ["area-with-location", { polygon: SQUARE_POLYGON, location: "Warszawa" }],
    ["area-band-by-code", { location: "Warszawa", areaBucket: "35-45" }],
    ["no-location", {}],
    ["unknown-location", { location: UNKNOWN_PLACE }],
  ]),
  ...cases("get_price_spread", [
    ["success", { location: "Warszawa" }],
    ["teryt-market-band", { teryt: "1465", marketType: "secondary", areaBucket: "60-80" }],
    ["polygon-band", { polygon: SQUARE_POLYGON, areaBucket: "35-45" }],
    ["empty", { teryt: EMPTY_TERYT }],
    ["stale-snapshot", { teryt: STALE_TERYT }],
    ["area-empty", circle(NO_DATA_LAT)],
    ["area-disabled", circle(DISABLED_LAT)],
    ["area-504", circle(TIMEOUT_LAT)],
    ["incomplete-circle", { latitude: 50.06, longitude: 19.95 }],
    ["area-primary-market", { polygon: SQUARE_POLYGON, marketType: "primary", areaBucket: "35-45" }],
    ["area-all-market", { polygon: SQUARE_POLYGON, marketType: "all" }],
    ["area-band-by-code", { location: "Warszawa", areaBucket: "35-45" }],
    ["no-location", {}],
  ]),
  ...cases("get_offer_market", [
    ["success", { location: "Gdańsk" }],
    ["teryt-market-band", { teryt: "2261", marketType: "secondary", areaBucket: "40-50" }],
    ["polygon", { polygon: SQUARE_POLYGON }],
    ["empty", { teryt: EMPTY_TERYT }],
    ["disabled", { teryt: DISABLED_TERYT }],
    ["504", { teryt: TIMEOUT_TERYT }],
    ["area-504", circle(TIMEOUT_LAT)],
    ["area-band-by-code", { location: "Gdańsk", areaBucket: "35-45" }],
    ["no-location", {}],
  ]),
  ...cases("get_flood_risk", [
    ["success", { location: "Warszawa" }],
    ["teryt", { teryt: "1465" }],
    ["empty", { teryt: EMPTY_TERYT }],
    ["no-location", {}],
    ["unknown-location", { location: UNKNOWN_PLACE }],
  ]),
  ...cases("list_developer_investments", [
    ["success", { location: "Kraków" }],
    ["street-investment", { teryt: "1261", street: "Złota", investmentId: 41, limit: 10 }],
    ["circle", { lat: 50.06, lng: 19.94, radiusKm: 3 }],
    ["cursor", { location: "Kraków", cursor: NEXT_CURSOR }],
    ["empty", { teryt: EMPTY_TERYT }],
    ["locked", { teryt: LOCKED_TERYT }],
    ["disabled", { teryt: DISABLED_TERYT }],
    ["504", { teryt: TIMEOUT_TERYT }],
    ["no-area", {}],
    ["two-areas", { location: "Kraków", lat: 50.06, lng: 19.94 }],
    ["investment-not-found", { location: "Kraków", investmentId: MISSING_INVESTMENT }],
    ["invalid-teryt", { teryt: "12" }],
    ["radius-with-name", { location: "Kraków", radiusKm: 2 }],
    ["lat-without-lng", { lat: 50.06 }],
    ["unknown-location", { location: UNKNOWN_PLACE }],
    ["units", { investmentId: 41, units: true }],
    ["units-page-2", { investmentId: 41, units: true, page: 2, limit: 2 }],
    ["units-beyond-last", { investmentId: 41, units: true, page: 9 }],
    ["units-with-area", { investmentId: 41, units: true, teryt: "1261" }],
    ["unit-series", { investmentId: 41, unitId: UNIT_ID_MOVED }],
    ["unit-withdrawn", { investmentId: 41, unitId: WITHDRAWN_UNIT }],
    ["units-locked", { investmentId: LOCKED_INVESTMENT, units: true }],
    ["units-disabled", { investmentId: DISABLED_INVESTMENT, units: true }],
    ["units-504", { investmentId: TIMEOUT_INVESTMENT, units: true }],
    ["units-investment-not-found", { investmentId: MISSING_INVESTMENT, units: true }],
    ["unit-not-found", { investmentId: 41, unitId: MISSING_UNIT }],
    ["units-without-investment", { units: true }],
    ["unit-without-investment", { unitId: UNIT_ID_MOVED }],
    ["units-and-unit", { investmentId: 41, units: true, unitId: UNIT_ID_MOVED }],
    ["units-with-cursor", { investmentId: 41, units: true, cursor: NEXT_CURSOR }],
    ["page-without-units", { location: "Kraków", page: 2 }],
    ["limit-over-50-without-units", { location: "Kraków", limit: 80 }],
  ]),
  ...cases("get_primary_market_in_area", [
    ["success", PERMIT_POINT],
    ["window-and-radius", { ...PERMIT_POINT, radiusKm: 0.5, months: 6 }],
    ["no-data", { lat: NO_DATA_LAT, lng: PERMIT_POINT.lng }],
    ["quiet", { lat: QUIET_LAT, lng: PERMIT_POINT.lng }],
    ["scattered", { lat: SCATTERED_LAT, lng: PERMIT_POINT.lng }],
    ["locked", { lat: LOCKED_LAT, lng: PERMIT_POINT.lng }],
    ["disabled", { lat: DISABLED_LAT, lng: PERMIT_POINT.lng }],
    ["504", { lat: TIMEOUT_LAT, lng: PERMIT_POINT.lng }],
    ["radius-over-3", { ...PERMIT_POINT, radiusKm: 4 }],
    ["months-under-3", { ...PERMIT_POINT, months: 2 }],
    ["months-fraction", { ...PERMIT_POINT, months: 6.5 }],
  ]),
  ...cases("get_area_report", [
    ["success", { polygon: SQUARE_POLYGON }],
    ["report-id", { reportId: SAMPLE_REPORT_ID }],
    ["report-id-repeat", { reportId: REPEAT_REPORT_ID }],
    ["circle", circle(50.06)],
    ["empty", circle(NO_DATA_LAT)],
    ["pending", circle(PENDING_LAT)],
    ["in-progress", circle(BUSY_LAT)],
    ["disabled", circle(DISABLED_LAT)],
    ["failed", circle(FAILED_LAT)],
    ["compute-504", circle(TIMEOUT_LAT)],
    ["no-area", {}],
    ["area-with-report-id", { polygon: SQUARE_POLYGON, reportId: SAMPLE_REPORT_ID }],
  ]),
];

export const TOOL_REPLY_CASES: ToolReplyCase[] = [...DEFAULT_TOOL_CASES, ...FLAGGED_TOOL_CASES];
