// Zod filter parameters declared once, plus the point and polygon search-mode helpers the search tools share.
import { z } from "zod";
import type { SpatialSearchParams, SpatialSearchResponse } from "../api-client.js";
import { sanitizeInput } from "../sanitize-input.js";
import {
  mapPropertyType,
  mapMarketType,
  mapUnitFunction,
  mapBuildingType,
  mapOwnershipTypes,
  mapTransactionTypes,
  invalidMpzpTokens,
  MPZP_DESIGNATIONS,
  radiusKmToBbox,
} from "../mappings.js";
import { parseIsoDate } from "./shared.js";

// Soft check: the filter is still sent as given, so a code missing from the bundled list (data can
// outgrow an old package version) is flagged, never refused.
export function mpzpWarning(raw: string | undefined): string {
  const bad = invalidMpzpTokens(raw);
  if (bad.length === 0) return "";
  return (
    `\n\nWarning: unrecognised mpzpDesignation value(s): ${bad.map((t) => `'${sanitizeInput(t)}'`).join(", ")}. ` +
    "The filter was sent as given and matches tokens exactly, so it likely returned nothing. " +
    `Known codes: ${MPZP_DESIGNATIONS.join(", ")}.`
  );
}

// The warning above carries the full code list, so the description names only the most frequent codes.
const MPZP_COMMON_CODES = [
  "budownictwoMieszkanioweJednorodzinne", "brakMPZPLubWZ", "terenRolniczy", "innyNiewymieniony",
  "terenZabudowyUslugowej", "terenDrogPublicznych",
  "budownictwoMieszkanioweWielorodzinne", "las",
];
const MPZP_DESIGNATION_DESCRIPTION =
  "MPZP designation, exact token; comma = OR ('MN,MW'). " +
  "'unknown' = none recorded, unlike the code 'brakMPZPLubWZ' (no plan/WZ). " +
  `Common: ${MPZP_COMMON_CODES.join(", ")}, plus plan symbols (MN, MW, U, KD). ` +
  "Unknown codes are still sent, with a warning listing all codes.";
const MPZP_DESIGNATION_BRIEF_DESCRIPTION =
  "MPZP designation, exact token; comma = OR ('MN,MW'); 'unknown' = none recorded. Unknown codes warn with the code list.";

// ── Shared filters ─────────────────────────────────────────────────
//
// Declared once and reused so the transaction-search tools cannot drift. Hazard/listing filters keep
// the "absence of a value ≠ absence of the phenomenon" caveat: the model reads it to judge a missing value.

export const PROPERTY_TYPE_DESCRIPTION = "Property type: building = no land; house with plot = developed_land";

export const unitFunctionParam = z.enum(["residential", "commercial", "office", "production", "garage", "other", "unknown"]).optional()
  .describe("Unit function; 'unknown' = none recorded (NULL), any other value excludes such rows. Garages only via 'garage'.");

export const buildingTypeParam = z.enum(["residential", "commercial", "industrial", "transport", "office", "warehouse", "education_sports", "farm_utility", "hospital", "other_nonresidential", "unknown"]).optional()
  .describe("Building type (PKOB); 'unknown' = none recorded (NULL), any other value excludes such rows.");

export const marketTypeParam = z.enum(["primary", "secondary", "unknown"]).optional()
  .describe("primary (developer) or secondary (resale); 'unknown' = only deeds with no market type recorded. Setting primary or secondary drops records with no market type: most land, some older apartments, and nearly all apartments in a few counties. Set it only when the user asks for one market; if results look low, repeat without it and report how many have no market type. Never present an unclassified record as primary or secondary.");

export const ownershipTypeParam = z.array(z.enum(["land_ownership", "perpetual_usufruct", "cooperative_ownership", "unit_sale", "ownership", "unit_ownership_with_appurtenant_right", "building_ownership_with_appurtenant_right", "unknown"])).optional()
  .describe("Legal-right type (rodzaj prawa), multi-select; perpetual_usufruct = użytkowanie wieczyste; 'unknown' = none recorded.");

// A lone string reads as a one-item list; the listed schema stays the array.
const asList = (v: unknown) => (typeof v === "string" ? [v] : v);

export const transactionTypeParam = z.preprocess(asList, z.array(z.enum(["free_market", "auction", "non_auction", "subsidized", "public_purpose", "foreclosure", "unknown"])).optional())
  .describe("Multi-select. For market analysis ALWAYS set it to exclude non-market deeds (subsidized, foreclosure, public_purpose); rows with no type drop out unless 'unknown' is listed.");

export const roomsParam = z.array(z.enum(["1", "2", "3", "4", "5", "6", "7", "8plus", "unknown"])).optional()
  .describe("Rooms (izby), residential units only; multi-select ('8plus' = 8 or more). 'unknown' = no count or 0; rows with no count drop out unless 'unknown' is listed.");

export const floorParam = z.array(z.string().regex(/^(-?\d+|\d+plus|unknown)$/i, "Invalid floor token - use an integer (e.g. '2','0','-1'), 'Nplus' (e.g. '10plus'), or 'unknown'.")).optional()
  .describe("Unit floor as recorded in RCN, multi-select: integers (counties number floors differently: ground floor is 1 in most, 0 in some; negatives = basement), 'Nplus' ('0plus' = ground and above), 'unknown' (none recorded). Not building storeys; rows with no floor drop out unless 'unknown' is listed.");

export const floodRiskParam = z.array(z.enum(["low", "medium", "high"])).optional()
  .describe("Flood-hazard zone, multi-select: high ~1-in-10-year, medium ~1-in-100, low ~1-in-500. Mapped zones only; absence of a zone is never 'safe'.");

export const heritageStatusParam = z.array(z.enum(["listed", "zone"])).optional()
  .describe("Heritage listing, multi-select: listed = protected monument on the land; zone = protected urban layout or monument surroundings. Detected listings only; absence of a detection is never 'not listed'.");

export const landslideRiskParam = z.array(z.enum(["landslide", "threatened"])).optional()
  .describe("Landslide hazard, multi-select: landslide = mapped landslide area; threatened = area threatened by mass movements. Mapped areas only; absence of a zone is never 'safe'.");

export const mpzpDesignationParam = z.string().optional().describe(MPZP_DESIGNATION_DESCRIPTION);
export const mpzpDesignationBriefParam = z.string().optional().describe(MPZP_DESIGNATION_BRIEF_DESCRIPTION);

export const landUseParam = z.array(z.enum([
  "gruntyZabudowaneIZurbanizowane",
  "gruntyRolne",
  "gruntyLesne",
  "terenyKomunikacyjne",
  "inne",
  "unknown",
])).optional().describe(
  "Land-use category, multi-select, case-sensitive (gruntyZabudowaneIZurbanizowane = built-up, gruntyRolne = agricultural, gruntyLesne = forest, terenyKomunikacyjne = transport); 'unknown' = none recorded (NULL), not 'no use'.",
);

export const buildingStoreysParam = z.array(
  z.string().regex(/^(\d+|\d+plus|unknown)$/i, "Invalid buildingStoreys token - use a non-negative integer (e.g. '1','2'), 'Nplus' (e.g. '3plus'), or 'unknown'."),
).optional().describe(
  "Above-ground storeys, multi-select: integers, 'Nplus' ('3plus' = 3+), 'unknown' (no count). Single-building deeds only, so 'unknown' also covers multi-building deeds. Not the unit floor; rows with no count drop out unless 'unknown' is listed.",
);

export const minFootprintAreaParam = z.number().optional().describe(
  "Minimum building footprint in m², summed over the transaction's buildings; measured rows only (absence = 'not measured', not 'no building'). Not usable area.",
);

export const maxFootprintAreaParam = z.number().optional().describe(
  "Maximum building footprint in m²; same rules as minFootprintArea.",
);

// Opt-in: default false keeps every existing caller's results unchanged.
export const excludeFractionalSharesParam = z.boolean().optional().default(false).describe(
  "true = clean land prices: drops fractional ownership shares, whose price reflects the whole deed.",
);

export const formatParam = z.enum(["compact", "full"]).optional().describe(
  "Row detail; compact by default, full = every recorded field.",
);

// Short standalone variants for the search_by_area / search_by_polygon / compare_locations schemas (enums unchanged).
// Each keeps the 'unknown' / drop-out / "absence is not safety" rule, so none points at another tool.
export const marketTypeBriefParam = marketTypeParam.describe("primary (developer) or secondary (resale); 'unknown' = only deeds with no market type. Primary or secondary drops records with no market type. Omit unless the user asks for one market.");
export const unitFunctionBriefParam = unitFunctionParam.describe("Unit function; 'unknown' = none recorded. Garages only via 'garage'.");
export const buildingTypeBriefParam = buildingTypeParam.describe("Building type (PKOB); 'unknown' = none recorded.");
export const ownershipTypeBriefParam = ownershipTypeParam.describe("Legal right (rodzaj prawa), multi-select; 'unknown' = none recorded.");
export const transactionTypeBriefParam = transactionTypeParam.describe("Multi-select. For market analysis ALWAYS set it to drop non-market deeds (subsidized, foreclosure, public_purpose); untyped rows drop out unless 'unknown'.");
export const roomsBriefParam = roomsParam.describe("Rooms (izby), residential units only, multi-select ('8plus' = 8+); 'unknown' = no count or 0.");
export const floorBriefParam = floorParam.describe("Unit floor as recorded in RCN, multi-select: integers (ground floor is 1 in most counties, 0 in some; negatives = basement), 'Nplus', 'unknown' (no floor). Not building storeys.");
export const floodRiskBriefParam = floodRiskParam.describe("Flood zone, multi-select: high ~1-in-10-year, medium ~1-in-100, low ~1-in-500. No zone is never 'safe'.");
export const heritageStatusBriefParam = heritageStatusParam.describe("Heritage, multi-select: listed = protected monument; zone = protected urban layout or monument surroundings. Undetected is never 'not listed'.");
export const landslideRiskBriefParam = landslideRiskParam.describe("Landslide, multi-select: landslide = mapped slide area; threatened = threatened by mass movements. No zone is never 'safe'.");
export const landUseBriefParam = landUseParam.describe("Land use, multi-select, case-sensitive; in enum order: built-up, agricultural, forest, transport, other. 'unknown' = none recorded.");
export const buildingStoreysBriefParam = buildingStoreysParam.describe("Above-ground storeys, multi-select: integers, 'Nplus', 'unknown' (no count; also multi-building deeds). Not the unit floor.");
export const minFootprintAreaBriefParam = minFootprintAreaParam.describe("Min building footprint in m², summed over the deed's buildings; measured rows only.");
export const maxFootprintAreaBriefParam = maxFootprintAreaParam.describe("Max building footprint in m²; same rules as minFootprintArea.");
export const excludeFractionalSharesBriefParam = excludeFractionalSharesParam.describe("true = clean land prices: drops fractional ownership shares.");

// ── Radius search (search_transactions point mode and the retired search_by_area) ──

// The radius is turned into a bounding box, not a circle - say so, or corner results look like bugs.
export const BBOX_NOTE = "\n\nArea uses a bounding box; corners extend beyond radiusKm.";

// Fixed page size; the caps bound how deep a caller can page.
export const PAGE_SIZE = 50;
export const AREA_MAX_PAGE = 10;
export const POLYGON_MAX_PAGE = 20;
export const AREA_PAGE_COST_NOTE = "Each page is a separate call billed like the first (2 + 1 API tokens).";
export const POLYGON_PAGE_COST_NOTE = "Each page is a separate call billed like the first (5 API tokens).";

export function pageParam(maxPage: number) {
  return z.number().int().min(1).max(maxPage).optional()
    .describe(`Page 1-${maxPage} (${PAGE_SIZE} rows).`);
}

export const POINT_DEFAULT_RADIUS_KM = 2;
// Place filters and a point name the area twice; the rows endpoint would AND them, so the call is refused.
export const POINT_EXCLUDED_PARAMS = ["location", "teryt", "street", "buildingNumber", "parcelId"] as const;

interface PointModeParams {
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  sort?: string;
  page?: number;
  limit?: number;
  location?: string;
  teryt?: string;
  street?: string;
  buildingNumber?: string;
  parcelId?: string;
}

/** Bounding box of the point mode as the API's `bbox`, or undefined when the call is not a point-mode one. */
export function pointModeBbox(p: PointModeParams): string | undefined {
  if (p.latitude === undefined || p.longitude === undefined) return undefined;
  return radiusKmToBbox(p.latitude, p.longitude, p.radiusKm ?? POINT_DEFAULT_RADIUS_KM).join(",");
}

/** Pre-flight for the point mode: null to go on, else the refusal text. Runs before any API call, so it costs nothing. */
export function pointModeError(p: PointModeParams): string | null {
  if (p.latitude === undefined && p.longitude === undefined && p.radiusKm === undefined) return null;
  if (p.latitude === undefined || p.longitude === undefined) {
    return "Point mode needs latitude and longitude together (radiusKm only goes with them).";
  }
  const clashes = POINT_EXCLUDED_PARAMS.filter((name) => {
    const value = p[name];
    return value !== undefined && value.trim() !== "";
  });
  if (clashes.length > 0) {
    return `latitude/longitude cannot be combined with ${clashes.join(", ")}: name the area either by a place or by a point, not both.`;
  }
  // Other sort columns are too slow over a wide box, so only date order is served.
  if (p.sort !== undefined && p.sort !== "date") {
    return `Point mode returns rows by date (use order for newest or oldest first); sort=${sanitizeInput(p.sort)} is not available there. Name a place with teryt to sort by another column.`;
  }
  // The API truncates a fractional page/limit, so echoing it would mislabel the rows returned.
  if ((p.page !== undefined && !Number.isInteger(p.page)) || (p.limit !== undefined && !Number.isInteger(p.limit))) {
    return "Point mode needs whole numbers for page and limit.";
  }
  if (p.page !== undefined && p.page > AREA_MAX_PAGE) {
    return `Point mode serves pages 1-${AREA_MAX_PAGE}; narrow the search (radiusKm, filters) to see the remaining rows.`;
  }
  return null;
}

// ── Polygon search (search_transactions polygon mode and the retired search_by_polygon) ──

// The route serves the requested page itself, so rows are never sliced here; an older API ignores `page` and
// would hand back page 1 again. A page that is not confirmed in `pagination` must never be shown as the asked one.
export function polygonPageUnavailable(res: SpatialSearchResponse, page: number | undefined, size: number): string | null {
  // Page 1 needs no proof: every API serves it, possibly with fewer rows than asked (a demo reply).
  if (page === undefined || page === 1) return null;
  return res.pagination?.page === page && res.pagination.limit === size
    ? null
    : `Paging temporarily unavailable: page ${page} could not be confirmed, so no rows are shown. Try again later, or narrow the polygon or add filters.`;
}

export const polygonGeometry = z.object({
  type: z.literal("Polygon"),
  coordinates: z.array(z.array(z.array(z.number()))).min(1),
}).refine(
  // Mirror of the server-side guard - keep in sync
  (poly) => poly.coordinates.reduce((sum, ring) => sum + ring.length, 0) <= 500,
  { message: "polygon exceeds 500 total vertices (sum across all rings)" },
);

// The polygon names the area, the route returns newest first and no aggregates, so these belong to other modes.
const POLYGON_EXCLUDED_PARAMS = [
  "latitude", "longitude", "radiusKm", "teryt", "parcelId", "buildingNumber",
  "summaryOnly", "groupBy", "floodRisk", "heritageStatus", "landslideRisk", "sort", "order",
] as const;

interface PolygonModeParams {
  polygon?: unknown;
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  teryt?: string;
  parcelId?: string;
  buildingNumber?: string;
  summaryOnly?: boolean;
  groupBy?: string;
  floodRisk?: string[];
  heritageStatus?: string[];
  landslideRisk?: string[];
  sort?: string;
  order?: string;
  page?: number;
  limit?: number;
}

// A blank string, an empty list and a false flag say the same as an omitted argument.
export function isGiven(value: unknown): boolean {
  if (value === undefined || value === false) return false;
  if (typeof value === "string") return value.trim() !== "";
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** Pre-flight for the polygon mode: null to go on, else the refusal text. Runs before any API call, so it costs nothing. */
export function polygonModeError(p: PolygonModeParams): string | null {
  if (p.polygon === undefined) return null;
  const clashes = POLYGON_EXCLUDED_PARAMS.filter((name) => isGiven(p[name]));
  if (clashes.length > 0) {
    return `polygon cannot be combined with ${clashes.join(", ")}. In polygon mode location and street narrow the area; rows come newest first with no summary, so the place codes, point, summaryOnly, groupBy, hazard filters, sort and order do not apply.`;
  }
  // The route takes one row count: a fractional page or limit would slice the answer at the wrong rows.
  if ((p.page !== undefined && !Number.isInteger(p.page)) || (p.limit !== undefined && !Number.isInteger(p.limit))) {
    return "Polygon mode needs whole numbers for page and limit.";
  }
  if (p.page !== undefined && p.page > POLYGON_MAX_PAGE) {
    return `Polygon mode serves pages 1-${POLYGON_MAX_PAGE}; narrow the polygon or add filters to see the remaining rows.`;
  }
  return null;
}

export const POLYGON_NO_SUMMARY_NOTE =
  "\n\nPolygon mode returns rows only: no median or averages. For aggregates use a place or a point with summaryOnly=true.";

// The reply text must say rows are missing; the header total alone is easy to read past.
export function polygonMoreRowsNote(shown: number, total: number): string {
  if (!(total > shown)) return "";
  return `\n\nMore transactions match than shown (${total} in total): pass page (1-${POLYGON_MAX_PAGE}) to continue, or narrow the polygon or add filters.`;
}

// Polygon mode applies no default window and the route returns no date bounds, so the reply states the
// period itself: the filter as given, plus the span of the rows shown (not of every match).
// A malformed date is no filter (as in the summary paths), so it is not announced as one.
export function polygonPeriodNote(params: { dateFrom?: string; dateTo?: string }, rowDates: ReadonlyArray<string | null | undefined>): string {
  const from = params.dateFrom && parseIsoDate(params.dateFrom) ? params.dateFrom : null;
  const to = params.dateTo && parseIsoDate(params.dateTo) ? params.dateTo : null;
  const filter = from == null && to == null
    ? "no date filter (all dates)"
    : `date filter ${from != null && to != null ? `${from} to ${to}` : from != null ? `from ${from}` : `up to ${to}`}`;
  const dates = rowDates
    .map((d) => (typeof d === "string" ? d.slice(0, 10) : ""))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const span = dates.length > 0 ? `; rows shown span ${dates[0]} to ${dates[dates.length - 1]}` : "";
  return `\n\nPeriod: ${filter}${span}`;
}

interface SpatialFilterInput {
  propertyType?: string;
  marketType?: string;
  unitFunction?: string;
  ownershipType?: string[];
  buildingType?: string;
  mpzpDesignation?: string;
  transactionType?: string[];
  rooms?: string[];
  floor?: string[];
  minPrice?: number;
  maxPrice?: number;
  dateFrom?: string;
  dateTo?: string;
  minArea?: number;
  maxArea?: number;
  landUse?: string[];
  buildingStoreys?: string[];
  minFootprintArea?: number;
  maxFootprintArea?: number;
  excludeFractionalShares?: boolean;
}

/** Row filters both entry points of the polygon route send unchanged. */
export function spatialFilters(p: SpatialFilterInput): Omit<SpatialSearchParams, "polygon" | "district" | "street" | "limit"> {
  return {
    propertyType: mapPropertyType(p.propertyType),
    marketType: mapMarketType(p.marketType),
    unitFunction: mapUnitFunction(p.unitFunction),
    ownershipType: mapOwnershipTypes(p.ownershipType),
    buildingType: mapBuildingType(p.buildingType),
    mpzpDesignation: p.mpzpDesignation,
    transactionType: mapTransactionTypes(p.transactionType),
    rooms: p.rooms?.join(","),
    floor: p.floor?.join(","),
    minPrice: p.minPrice,
    maxPrice: p.maxPrice,
    dateFrom: p.dateFrom,
    dateTo: p.dateTo,
    minArea: p.minArea,
    maxArea: p.maxArea,
    landUse: p.landUse?.join(","),
    buildingStoreys: p.buildingStoreys?.join(","),
    minFootprintArea: p.minFootprintArea,
    maxFootprintArea: p.maxFootprintArea,
    excludeFractionalShares: p.excludeFractionalShares,
  };
}

// Exported for tool-manifest.json, so callers outside this package validate teryt the same way.
export const TERYT_RE = /^(\d{2}|\d{4}|\d{6}|\d{6}_\d|\d{6}_\d\.\d{4})$/;
export const MAX_TERYT_CODES = 10;
