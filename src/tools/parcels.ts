// Parcel tools: search, resolve, report and area listing.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  searchParcels,
  resolveParcel,
  listParcels,
  getParcelsMap,
  searchParcelsByPolygon,
  getParcelReport,
  getParcelLandClass,
  getParcelMpzp,
} from "../api-client.js";
import type { ParcelResolveResponse } from "../api-client.js";
import { formatCreditFooter } from "../credit-footer.js";
import { withLocationErrors } from "../location-errors.js";
import { sanitizeInput } from "../sanitize-input.js";
import {
  formatParcelResults,
  formatParcelResolve,
  parcelSearchToResolve,
  formatParcelList,
  formatParcelFeatures,
  formatParcelReport,
  formatParcelLandClass,
  formatParcelMpzp,
} from "../formatters.js";
import { textResponse, errorResponse, blankLocationError, echoValue, requireApiKey, withErrorHandling, wordCharCount } from "./shared.js";

function parcelAreaRangeLabel(minArea: number | undefined, maxArea: number | undefined): string {
  if (minArea != null && maxArea != null) return `, area ${minArea}-${maxArea} m²`;
  if (minArea != null) return `, area ≥${minArea} m²`;
  return maxArea != null ? `, area ≤${maxArea} m²` : "";
}

// A resolve_parcel miss repeats the lookup the API ran, so a mistyped id or swapped lat/lng is visible.
function parcelLookedUpNote(query: ParcelResolveResponse["query"]): string {
  const id = echoValue(query.parcelId);
  const q = echoValue(query.q);
  const lat = echoValue(query.lat);
  const lng = echoValue(query.lng);
  if (id != null) return `\nLooked up: parcelId="${id}"`;
  if (lat != null && lng != null) return `\nLooked up: lat=${lat}, lng=${lng}`;
  return q != null ? `\nLooked up: q="${q}"` : "";
}

export function registerParcelTools(server: McpServer, apiKey?: string): void {
// ── Tool 7: search_parcels ──────────────────────────────────────────

server.tool(
  "search_parcels",
  `Autocomplete land parcels by cadastral ID PREFIX only, never by area: for parcels in a place or shape use list_parcels_in_area; for a coordinate or 'locality + number' use resolve_parcel (a street address: list_parcels_in_area). Returns matching parcels with district, area and GPS coordinates.
Our cadastral register is near-complete but not live, so an empty result more likely means a recent change or a mistyped prefix than a missing parcel - never report "this parcel does not exist" (resolve_parcel with the FULL id can still confirm it). Free.`,
  {
    q: z.string().min(3).describe(
      "Parcel ID prefix (min 3 chars), e.g. '146518_8.01'",
    ),
    limit: z.number().min(1).max(10).default(10).optional()
      .describe("Max results (1-10, default 10)"),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Search Land Parcels" },
  async (params) =>
    withErrorHandling("search_parcels", apiKey, async () => {
      requireApiKey(apiKey);
      const { data, creditInfo } = await searchParcels(params.q, params.limit, apiKey);
      return textResponse(formatParcelResults(data, params.q) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: resolve_parcel ────────────────────────────────────────────

server.tool(
  "resolve_parcel",
  `Resolve a land parcel to its cadastral identity using exactly ONE of:
- parcelId: a full cadastral id ('142907_2.0014.342/5' or the '-' form) or internal UUID.
- q: a full id, a UUID, or 'locality name + parcel number' (e.g. 'Sabnie 342/5'): the name is a gmina or cadastral precinct (obręb), matched exactly, case-insensitively; a gmina name plus a number also works for a gmina made of several precincts (e.g. 'Ełk 461/3'). An ambiguous name returns candidates, not a guess. NOT a street address: for that use list_parcels_in_area(street=, buildingNumber=).
- lat & lng: a WGS84 point inside the parcel (a road parcel is flagged: the point probably fell on the street).
- prefix: a cadastral id PREFIX (min 3 chars, e.g. '146518_8.01'), autocomplete only; limit (1-10, default 10) goes with it. Never by area: for parcels in a place or shape use list_parcels_in_area.
Returns matching parcels with district, area and coordinates; 'truncated' when capped.
not_covered: for a FULL id, we could not confirm the parcel live; in the DISCOVERY modes (name + number, coordinate) only "not among the parcels we hold" (near-complete, not live) - a fresh change or odd spelling is likelier than a missing parcel, so never report "no such parcel". not_computed = lookup did not finish, also not a finding. corpus_coverage says how much of the register was searched.
Then feed the id to search_transactions(parcelId) for its sale history. Free.`,
  {
    q: z.string().max(200).optional().describe(
      "Full cadastral id, UUID, or 'locality name + parcel number' (e.g. 'Sabnie 342/5'); not a street address.",
    ),
    parcelId: z.string().max(200).optional().describe(
      "Full cadastral id (slash or dash form) or internal UUID.",
    ),
    lat: z.number().min(-90).max(90).optional().describe(
      "Latitude WGS84; pair with lng.",
    ),
    lng: z.number().min(-180).max(180).optional().describe(
      "Longitude WGS84; pair with lat.",
    ),
    prefix: z.string().min(3).max(200).optional().describe(
      "Cadastral id prefix (min 3 chars), e.g. '146518_8.01'; not combined with the other modes.",
    ),
    limit: z.number().int().min(1).max(10).optional().describe(
      "Max results (1-10, default 10); only with prefix.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: true, title: "Resolve Land Parcel" },
  async (params) =>
    withErrorHandling("resolve_parcel", apiKey, async () => {
      requireApiKey(apiKey);
      // Exactly-one-mode guard (mirrors the server's 400). The MCP SDK's tool() takes a raw Zod shape
      // (each field validated independently) and offers no object-level .refine for cross-field rules —
      // same limitation search_by_polygon works around with a field-level refine — so the exclusivity is
      // enforced here, pre-flight, to give a clear message without spending a call/credit.
      const hasQ = params.q != null && params.q !== "";
      const hasParcelId = params.parcelId != null && params.parcelId !== "";
      const hasLat = params.lat != null;
      const hasLng = params.lng != null;
      const hasPrefix = params.prefix != null;
      const modeCount = (hasQ ? 1 : 0) + (hasParcelId ? 1 : 0) + (hasLat || hasLng ? 1 : 0) + (hasPrefix ? 1 : 0);
      if (modeCount !== 1) {
        return textResponse(
          "Provide exactly one lookup mode: q=, parcelId=, lat= and lng=, or prefix=.",
        );
      }
      if ((hasLat || hasLng) && !(hasLat && hasLng)) {
        return textResponse("lat and lng must be provided together.");
      }
      if (params.limit != null && !hasPrefix) {
        return textResponse("limit applies only with prefix=.");
      }
      if (hasPrefix) {
        const { data, creditInfo } = await withLocationErrors("resolve_parcel", {}, () => searchParcels(params.prefix!, params.limit, apiKey));
        return textResponse(formatParcelResolve(parcelSearchToResolve(data, params.prefix!, params.limit)) + formatCreditFooter(creditInfo));
      }
      const { data, creditInfo } = await withLocationErrors("resolve_parcel", {}, () => resolveParcel(
        { q: params.q, parcelId: params.parcelId, lat: params.lat, lng: params.lng },
        apiKey,
      ));
      const text = formatParcelResolve(data);
      return textResponse(text + (text.startsWith("No ") ? parcelLookedUpNote(data.query) : "") + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: get_parcel_report ─────────────────────────────────────────

server.tool(
  "get_parcel_report",
  `The whole dossier for one land parcel in one call. Contains the parcel core (location, area, land use, designation); fourteen layers (flood, heritage, landslide, subsurface, surroundings, transit, general-plan zoning (POG), local plans (MPZP), buildings, building activity, agricultural eligibility, land/soil class, nature, road access); the parcel's transactions (newest first, up to 20); local price context (county and gmina median zł/m², last 12 months); municipal context (demographics, infrastructure signals); and a parcel-shape section (outline geometry only).
For a coordinate or 'locality + number' use resolve_parcel first; for a street address use list_parcels_in_area. For the plan or designation pass preset="zoning" (core, MPZP, POG, nearby-designation signal only); preset="mpzp" returns the core and the local plans only, preset="land_class" the core and the land-use and soil-quality classification only.
preset="mpzp": per plan its title, resolution, legal status, share of the parcel and check date; designations in the municipality's own wording. MPZP is not the general plan (POG): if the state is unknown, preset="zoning" adds POG and a nearby-deeds signal, not a finding on the designation.
preset="land_class": the land-use categories and soil grades entered for the parcel, whether any grade is in the protected I-III range, whether the parcel is inside a city boundary (changes the re-designation rule), and a re-designation note with the date the legal state was verified. They come back as SETS with no area, so the answer can never say which category prevails. Answered only where the county publishes the classification. Not legal advice.
Section states: covered; covered_no_data (checked, nothing found); not_covered (outside our data); not_computed (timed out - the report can be partial). The local-plan section answers in_plan / no_plan / unknown (unknown is never a claim that no plan exists). Context sections use full / low_sample / suppressed / no_data (shape: full / no_data). Long lists are capped with a count.
Reading it: the nearby designation signal comes from RCN deeds of neighbouring land, not the planning register - it describes the neighbourhood, not this parcel; confirm with the local plan (MPZP) or a zoning decision. Neither it nor the shape section says whether a parcel can be built on or divided. Construction age is an ESTIMATE with an interval (permit records start in 2016), often "not established".
Costs 45 API tokens (preset="zoning": 11), billed by outcome: an unresolvable parcel is refunded; a resolved one with no layer data pays only the 1-token core floor; with a covered layer, in full. preset="mpzp" and preset="land_class" cost 4 each; a checked negative (no_plan, covered_no_data) costs 1, and unknown, not_covered and not_computed are refunded.
Calls are rate-limited per API key (shared by parallel agents); on "Too many requests" wait the given seconds and retry sequentially.`,
  {
    parcelId: z.string().min(3).max(200).describe(
      "Cadastral id ('142907_2.0014.342/5' or '-' form) or internal UUID.",
    ),
    preset: z.enum(["full", "zoning", "mpzp", "land_class"]).optional().describe(
      '"zoning": planning sections only (11 tokens). "mpzp": local plans only. "land_class": land-use and soil classification only. Both single-section presets: 4 tokens, 1 when checked and nothing found.',
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: true, title: "Get Parcel Report" },
  async (params) =>
    withErrorHandling("get_parcel_report", apiKey, async () => {
      requireApiKey(apiKey);
      const { data, creditInfo } = await getParcelReport(params.parcelId, apiKey, params.preset);
      return textResponse(formatParcelReport(data) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: get_parcel_land_class ─────────────────────────────────────
//
// Hidden from tools/list (HIDDEN_TOOLS, mechanism 2 in tool-aliases.ts): still callable with its own route, format and price.
// get_parcel_report(preset="land_class") is the listed way to this section; the id is taken raw, the client normalises it.

server.tool(
  "get_parcel_land_class",
  `The official land-use and soil-quality classification of one land parcel and what it implies for taking the land out of agricultural use. Use it only for that question; for anything else about the parcel call get_parcel_report (one flat-price call, includes this classification).
Returns the land-use categories and soil grades entered for the parcel, whether any grade is in the protected I-III range, whether the parcel is inside a city boundary (changes the rule), and a re-designation note with the date the legal state was verified. They come back as SETS with no area, so the answer can never say which category prevails or give a share.
Answers only where the county publishes the classification; many counties, including several large cities, do not. States: covered; covered_no_data (published, none for this parcel; billed); not_covered (county does not publish it, or parcel not held; refunded); not_computed (timed out; refunded, retry).
Costs 4 API tokens, refunded on not_covered and not_computed. Not legal advice, and never a statement that a parcel can or cannot be built on.`,
  {
    parcelId: z.string().min(3).max(200).describe(
      "Cadastral id ('142907_2.0014.342/5' or '-' form) or internal UUID.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: true, title: "Get Parcel Land Classification" },
  async (params) =>
    withErrorHandling("get_parcel_land_class", apiKey, async () => {
      requireApiKey(apiKey);
      const { data, creditInfo } = await getParcelLandClass(params.parcelId, apiKey);
      return textResponse(formatParcelLandClass(data) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: get_parcel_mpzp ───────────────────────────────────────────
//
// Hidden from tools/list (HIDDEN_TOOLS, mechanism 2 in tool-aliases.ts): still callable with its own route, format and price.
// get_parcel_report(preset="mpzp") is the listed way to this section; same raw-id handling as get_parcel_land_class.

server.tool(
  "get_parcel_mpzp",
  `The local spatial development plans (MPZP) that cover one land parcel - per plan: title, resolution, legal status, share of the parcel, links, check date; if the state is unknown, get_parcel_report(preset="zoning") adds the general plan (POG) and a nearby-deeds signal, not a finding on the designation. Use it for "which local plan covers this parcel"; for anything else call get_parcel_report (one flat-price call, includes this section). It is not the general plan (POG, plan ogólny), a separate instrument in get_parcel_report's planning layer and get_transaction_layer(layer="planning").
Designations come in the municipality's own wording (not a statutory code) for the part of the parcel inside an in-force plan.
States: in_plan (an in-force plan covers it); no_plan (our plan set for the municipality is complete and none covers the parcel on the stated date; draft plans still listed; billed); unknown (no or incomplete municipal data, a plan of unknown legal status, or a parcel we do not hold; NEVER a claim that no plan exists; refunded); not_computed (timed out; refunded, retry).
Costs 4 API tokens, refunded on unknown and not_computed. The extent of a plan is not a statement about what may be built on the parcel. Not legal advice.`,
  {
    parcelId: z.string().min(3).max(200).describe(
      "Cadastral id ('142907_2.0014.342/5' or '-' form) or internal UUID.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: true, title: "Get Parcel Local Plans (MPZP)" },
  async (params) =>
    withErrorHandling("get_parcel_mpzp", apiKey, async () => {
      requireApiKey(apiKey);
      const { data, creditInfo } = await getParcelMpzp(params.parcelId, apiKey);
      return textResponse(formatParcelMpzp(data) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: list_parcels_in_area ──────────────────────────────────────
//
// ONE tool over the three collection endpoints, not one tool per entrance. An area can be named five
// ways (administrative code, name, bbox, circle, polygon) and the answer comes in two shapes (a light
// list, or outlines); three tools for that would make the assistant pick between near-identical
// names, and the pick would be wrong exactly when the caller's area does not fit the tool they chose.
//
// The pre-flight guards below mirror the server's own 400s. They exist to protect the caller's
// tokens: an impossible combination is rejected here, before the call is made and billed.

// Ceiling on the area a spatial query may cover, and the radius of a circle covering the same ground.
// Mirrors of server-side limits — keep in sync. Quoted in the description so a caller can size a
// request before spending anything, and a request over either is refused rather than scanned.
const PARCEL_AREA_MAX_KM2 = 500;
const PARCEL_RADIUS_MAX_KM = 12.6;

// Scope and shape limits for the address filters, mirroring the server's. A TERYT of at least this
// many digits is a county; anything coarser turns a street name into a national search.
const ADDRESS_FILTER_MIN_TERYT_DIGITS = 4;
// Counted in letters and digits, not characters, and mirrors the server. Four, not three: a
// three-letter fragment matches too broadly for a fast lookup; four stays fast. Refusing here rather
// than letting the server refuse saves the caller a round trip.
const STREET_MIN_WORD_CHARS = 4;

const ADDRESS_FILTER_MAX_CHARS = 200;

// Clamped here, not in the schema: a lower max() would reject calls that work today.
// Never trim rows after the fetch - the cursor would then skip the dropped ones.
const LIGHT_LIST_PAGE_DEFAULT = 250;
const LIGHT_LIST_PAGE_MAX = 300;

/** Does this TERYT argument reach county precision? Mirrors the server's own reading of it. */
function terytReachesCounty(teryt: string): boolean {
  // Several codes may be comma-separated, and the scope is only as narrow as its widest member —
  // the same reading the server takes.
  const parts = teryt.split(",").map((p) => p.trim()).filter((p) => p !== "");
  if (parts.length === 0) return false;
  return parts.every((p) => p.replace(/\D/g, "").length >= ADDRESS_FILTER_MIN_TERYT_DIGITS);
}

server.tool(
  "list_parcels_in_area",
  `List cadastral parcels in an area - the land plots themselves, NOT transactions (for deeds and prices use search_transactions with latitude/longitude or polygon). For an id prefix use resolve_parcel(prefix); for a coordinate or 'locality + number' use resolve_parcel (a street address goes here, via street= and buildingNumber=); for everything about one parcel use get_parcel_report.

Name the area (at least one): teryt (codes from list_locations); location (county, city or gmina NAME; a shared name is an error listing the candidates, never a guess); bbox; lat + lng + radiusKm (a circle; not with a bbox); polygon (alone).

Two answer shapes: the default LIGHT list (parcel id, district, centre point, held street address; 2 API tokens; cursor paging) and OUTLINES, with includeGeometry=true (needs a bbox) or a polygon (GeoJSON per parcel; 5 API tokens; no paging). A TRUNCATED outline answer is an arbitrary subset (not the first, nearest or largest): never report it as the area's parcel list, ask for a smaller area.

Light-list filters (not on outline calls) need a narrow scope - a bbox, a circle, a location name, or a teryt of at least 4 digits (county) - and do not name the area. minArea / maxArea (m²) = registered parcel surface.
- street: whole-word, case- and accent-insensitive ('Górna' does not find 'Podgórna'; a fragment finds nothing). Pass the NOMINATIVE ('Karmelickiej' answers empty). An empty page is free and carries close-name suggestions - read them before concluding anything.
- buildingNumber (needs street): exact ('12A' does not find '12a'), a flat part is ignored; RCN often records compound numbers ('84/92'), so '84' will not find '84/92'. If empty, official address points are tried (still exact); if both miss, the page is empty (free) and lists the numbers held on the street.
Most rural parcels have no street: outside towns use resolve_parcel (precinct name + parcel number); an empty street search in the countryside says nothing about the parcel. parcel_id is returned only to API-token / OAuth callers and paid or trial accounts.

Coverage gaps: (1) the cadastral data is near-complete but not live (fresh splits, merges or renumbering may be missing) for EVERY entrance: a short list or no truncation marker never means every parcel; each answer has a corpus_coverage block (null for bbox/circle/polygon). (2) bbox, circle and polygon miss the few parcels whose outline has an unreadable coordinate system; teryt/location list those with no location. A returned parcel is real; never read an empty or short answer as proof the land is not there.
Refused: area over ${PARCEL_AREA_MAX_KM2} km², radius over ${PARCEL_RADIUS_MAX_KM} km, polygon over 500 vertices.`,
  {
    teryt: z.string().max(200).optional().describe(
      "TERYT code prefix (2/4/6 digits or finer), comma-separated for several. Wins over location.",
    ),
    location: z.string().max(200).optional().describe(
      "County, city, gmina or district name, resolved to its TERYT code ('Mokotów' = that Warszawa district; 'Kraków-Podgórze' = its parent county; a gmina name answers at municipality level).",
    ),
    bbox: z.string().max(200).optional().describe(
      `Bounding box "minLng,minLat,maxLng,maxLat" (WGS84), at most ${PARCEL_AREA_MAX_KM2} km². Required for includeGeometry=true.`,
    ),
    lat: z.number().min(-90).max(90).optional().describe(
      "Circle centre latitude (WGS84). Needs lng and radiusKm.",
    ),
    lng: z.number().min(-180).max(180).optional().describe(
      "Circle centre longitude (WGS84). Needs lat and radiusKm.",
    ),
    radiusKm: z.number().positive().max(PARCEL_RADIUS_MAX_KM).optional().describe(
      `Circle radius in km (max ${PARCEL_RADIUS_MAX_KM}, the radius covering ${PARCEL_AREA_MAX_KM2} km²). Needs lat and lng.`,
    ),
    polygon: z.object({
      type: z.literal("Polygon"),
      coordinates: z.array(z.array(z.array(z.number()))).min(1),
    }).refine(
      // Mirror of the server-side guard - keep in sync
      (poly) => poly.coordinates.reduce((sum, ring) => sum + ring.length, 0) <= 500,
      { message: "polygon exceeds 500 total vertices (sum across all rings)" },
    ).optional().describe(
      "GeoJSON Polygon: [longitude, latitude] pairs, first and last point identical, max 500 vertices. Always returns outlines. Pass it instead of the other area parameters.",
    ),
    minArea: z.number().positive().optional().describe(
      "Minimum parcel surface in m². Light list, narrow scope.",
    ),
    maxArea: z.number().positive().optional().describe(
      "Maximum parcel surface in m². Same rules as minArea.",
    ),
    street: z.string().max(ADDRESS_FILTER_MAX_CHARS).optional().describe(
      `Street name in the NOMINATIVE (min ${STREET_MIN_WORD_CHARS} letters or digits). Light list, narrow scope (teryt of at least ${ADDRESS_FILTER_MIN_TERYT_DIGITS} digits).`,
    ),
    buildingNumber: z.string().max(ADDRESS_FILTER_MAX_CHARS).optional().describe(
      "Building number, exact (a flat part is ignored); needs street. If nothing is found, drop the number and read the numbers off the street's rows.",
    ),
    includeGeometry: z.boolean().optional().describe(
      "Full outlines instead of the light row (5 tokens, not 2). Requires a bbox; a polygon returns outlines anyway.",
    ),
    limit: z.number().min(1).max(1000).optional().describe(
      "Light list: up to 300 per page (more is capped), default 250. Outlines: up to 100, default 50.",
    ),
    cursor: z.string().max(500).optional().describe(
      "Cursor from the previous light-list answer for the next page; pass it back unchanged. Not for outline calls.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "List Parcels in an Area" },
  async (params) =>
    withErrorHandling("list_parcels_in_area", apiKey, async () => {
      requireApiKey(apiKey);
      const blank = blankLocationError(params.location, params.teryt, params.bbox, params.polygon, params.lat, params.lng);
      if (blank) return errorResponse(blank);

      const hasTeryt = params.teryt != null && params.teryt !== "";
      const hasLocation = params.location != null && params.location.trim() !== "";
      const hasBbox = params.bbox != null && params.bbox !== "";
      const circleParts = [params.lat, params.lng, params.radiusKm].filter((v) => v != null).length;
      const hasPolygon = params.polygon != null;
      const hasAreaFilter = params.minArea != null || params.maxArea != null;
      const hasCursor = params.cursor != null && params.cursor !== "";
      const street = params.street != null && params.street !== "" ? params.street : undefined;
      const buildingNumber = params.buildingNumber != null && params.buildingNumber !== "" ? params.buildingNumber : undefined;
      const hasAddressFilter = street !== undefined || buildingNumber !== undefined;

      // Every branch below returns a message instead of calling the API. These are the combinations
      // the server also refuses; catching them here costs the caller nothing, and the alternative is
      // an error they paid a token to read.
      if (!hasTeryt && !hasLocation && !hasBbox && circleParts === 0 && !hasPolygon) {
        return textResponse(
          "Name the area first: pass teryt, location, bbox, lat+lng+radiusKm, or polygon. Listing every parcel in the country is not something this tool does.",
        );
      }
      if (hasPolygon && (hasTeryt || hasLocation || hasBbox || circleParts > 0)) {
        return textResponse(
          "A polygon already describes the area. Pass it on its own, or drop it and use teryt / location / bbox / lat+lng+radiusKm instead.",
        );
      }
      if (hasBbox && circleParts > 0) {
        return textResponse(
          "Pick one shape for the area: a bbox or a lat+lng+radiusKm circle. Passing both asks for the overlap of a rectangle and a circle.",
        );
      }
      if (circleParts > 0 && circleParts < 3) {
        return textResponse("lat, lng and radiusKm must be given together — a circle needs a centre and a radius.");
      }
      if (params.includeGeometry === false && hasPolygon) {
        return textResponse(
          "A polygon search always returns outlines. Drop includeGeometry=false, or use a bbox if you want the light list instead.",
        );
      }

      const wantsOutlines = hasPolygon || params.includeGeometry === true;
      if (params.includeGeometry === true && !hasBbox && !hasPolygon) {
        return textResponse(
          "Outlines are returned for a bbox or a polygon. With teryt, location or a circle, drop includeGeometry to get the light list, then ask for outlines with a bbox around the part you care about.",
        );
      }
      if (wantsOutlines && hasAreaFilter) {
        return textResponse(
          "minArea/maxArea are not available on an outline call. Use them on the light list (no includeGeometry, no polygon) to find the parcels, then ask for outlines by bbox.",
        );
      }
      if (wantsOutlines && hasCursor) {
        return textResponse(
          "An outline call has no paging, so there is no cursor to pass. Narrow the area instead — the cursor belongs to the light list.",
        );
      }

      // ── Address filters ───────────────────────────────────────────────────────────────────────
      // Refused here rather than dropped silently. An outline call goes to a different endpoint,
      // which knows nothing of a street — sending the request anyway would answer with every parcel
      // in the shape and look like a street with a great many parcels on it.
      if (wantsOutlines && hasAddressFilter) {
        return textResponse(
          "street/buildingNumber are not available on an outline call. Use them on the light list (no includeGeometry, no polygon) to find the parcels, then ask for outlines by bbox.",
        );
      }
      if (buildingNumber !== undefined && street === undefined) {
        return textResponse(
          "buildingNumber needs street alongside it, e.g. street=\"Karmelicka\", buildingNumber=\"10\". A number on its own would have to be looked up parcel by parcel across the whole area.",
        );
      }
      if (hasAddressFilter) {
        // teryt WINS over location on the server, so when both are given the scope is the one teryt
        // describes — judging by location here would pass a request the server then refuses.
        const scopeIsNarrow = hasBbox
          || circleParts === 3
          || (hasTeryt ? terytReachesCounty(params.teryt!) : hasLocation);
        if (!scopeIsNarrow) {
          return textResponse(
            `A street name needs a narrower area alongside it: a bbox, a lat+lng+radiusKm circle, a location name, or a teryt of at least ${ADDRESS_FILTER_MIN_TERYT_DIGITS} digits (county level). The same street name occurs in hundreds of towns, so on its own it asks for a search of the whole country.`,
          );
        }
      }
      if (street !== undefined && wordCharCount(street) < STREET_MIN_WORD_CHARS) {
        return textResponse(
          `street needs at least ${STREET_MIN_WORD_CHARS} letters or digits — punctuation alone cannot be looked up, and a shorter fragment would have to read every street name we hold. Pass more of the name.`,
        );
      }

      if (hasPolygon) {
        const { data, creditInfo } = await searchParcelsByPolygon(
          params.polygon as { type: "Polygon"; coordinates: number[][][] },
          params.limit,
          apiKey,
        );
        return textResponse(formatParcelFeatures(data, "the polygon") + formatCreditFooter(creditInfo));
      }

      if (wantsOutlines) {
        // hasBbox is true here: the guard above rejects includeGeometry without a bbox or a polygon.
        const { data, creditInfo } = await getParcelsMap(params.bbox!, params.limit, apiKey);
        return textResponse(formatParcelFeatures(data, "the bounding box") + formatCreditFooter(creditInfo));
      }

      const { data, creditInfo } = await withLocationErrors("list_parcels_in_area", { location: params.location }, () => listParcels(
        {
          teryt: params.teryt,
          // The guard reads a whitespace-only location as absent, so it must not reach the server either.
          location: hasLocation ? params.location : undefined,
          bbox: params.bbox,
          lat: params.lat,
          lng: params.lng,
          radiusKm: params.radiusKm,
          minArea: params.minArea,
          maxArea: params.maxArea,
          street,
          buildingNumber,
          limit: Math.min(params.limit ?? LIGHT_LIST_PAGE_DEFAULT, LIGHT_LIST_PAGE_MAX),
          cursor: params.cursor,
        },
        apiKey,
      ));
      // teryt wins over location on the server, so the label has to follow the same order — naming
      // the parameter the answer did not come from would misreport what was searched.
      const area = hasTeryt ? `teryt ${sanitizeInput(params.teryt!)}`
        : hasLocation ? `"${sanitizeInput(params.location!)}"`
        : hasBbox ? "the bounding box"
        : `a ${params.radiusKm} km circle`;
      // The address filters go into the label too. "No parcels found for teryt 1261" reads as a
      // statement about the county when the question was really about one street in it.
      const address = street === undefined ? ""
        : buildingNumber === undefined
          ? `, street "${sanitizeInput(street, ADDRESS_FILTER_MAX_CHARS)}"`
          : `, street "${sanitizeInput(street, ADDRESS_FILTER_MAX_CHARS)}" no. ${sanitizeInput(buildingNumber, ADDRESS_FILTER_MAX_CHARS)}`;
      // The surface range names what an empty answer was about; a list of rows already shows its parcels.
      const areaRange = data.data.length === 0 ? parcelAreaRangeLabel(params.minArea, params.maxArea) : "";
      // A clamp is never silent: without this line a short page reads as the caller's whole request.
      const capNote = (params.limit ?? 0) > LIGHT_LIST_PAGE_MAX
        ? `\n\nlimit capped at ${LIGHT_LIST_PAGE_MAX} parcels per page to keep the answer small; each further page is a separate billed call.`
        : "";
      return textResponse(formatParcelList(data, area + address + areaRange, (creditInfo?.refunded ?? 0) > 0) + capNote + formatCreditFooter(creditInfo));
    }),
);

// ── Street catalogue: not exposed as a tool ──
// list_parcels_in_area(street=) takes a street name directly. getStreets() in api-client.ts and
// formatStreetList() in formatters.ts stay typed and tested.
}
