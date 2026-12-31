// Per-transaction layer detail and building permits within a radius.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  ApiHttpError,
  getBuildingBreakdown,
  getTransactionFlood,
  getTransactionHeritage,
  getTransactionLandslide,
  getTransactionNature,
  getTransactionProperties,
  getTransactionSubsurface,
  getTransactionSurroundings,
  getTransactionRoads,
  getTransactionTransit,
  getTransactionPermits,
  getPermitsInArea,
  getTransactionPlanning,
  getTransactionFarmland,
} from "../api-client.js";
import type { CreditInfo } from "../api-client.js";
import { formatCreditFooter } from "../credit-footer.js";
import { deedRecordLayerEnabled } from "../free-tools.js";
import {
  formatBuildingBreakdown,
  formatFloodBreakdown,
  formatHeritageBreakdown,
  formatLandslideBreakdown,
  formatNatureBreakdown,
  formatSubsurfaceBreakdown,
  formatSurroundings,
  formatRoads,
  formatTransitBreakdown,
  formatPermitsBreakdown,
  formatPermitsInArea,
  formatPlanningBreakdown,
  formatFarmland,
} from "../formatters.js";
import { textResponse, errorResponse, requireApiKey, withErrorHandling } from "./shared.js";

// Mirror of the server-side guard, used by the per-transaction layer tools: a malformed id is
// rejected before the API call.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Both spellings are declared because a key missing from the shape is stripped silently, so a
// camelCase call would otherwise fail as "required".
function txIdShape() {
  const idField = (name: string) =>
    z.string().regex(UUID_RE, `${name} must be a UUID — copy the id from a search_transactions result`).optional();
  return {
    transaction_id: idField("transaction_id").describe("Transaction id (UUID) from a search result. Required (or transactionId)."),
    transactionId: idField("transactionId"),
  };
}

const TX_LAYERS = [
  "buildings", "flood", "heritage", "landslide", "subsurface", "roads",
  "surroundings", "transit", "permits", "planning", "farmland", "nature",
] as const;
// Offered only when the layer flag is on (read at registration); the schema lists it only then.
const DEED_LAYER = "properties";
type TxLayer = (typeof TX_LAYERS)[number] | typeof DEED_LAYER;

// Composed here instead of echoing the 503 body.
const DEED_LAYER_DISABLED_MESSAGE =
  "The properties layer is not available right now. No credit was charged; the other layers of get_transaction_layer work as usual - please try this one again later.";

// An API without the route answers 404 (an unknown id is a 200 there).
const DEED_LAYER_OUTDATED_MESSAGE =
  "The properties layer cannot be read from the API this server is connected to. No credit was charged; the other layers of get_transaction_layer work as usual - update the Cenogram MCP server or try this one again later.";

// The sentence the API gives an unknown id; a locked answer carries no text and reads the same.
const DEED_NOT_FOUND_TEXT =
  "Transaction id not found: no transaction with this id is held, so there is no deed record to show. Copy the id from a search_transactions result.";

// Some empty layer replies (planning, permits) do not open with "No ", so the line goes on every reply.
async function transactionLayerReply(layer: TxLayer, txId: string, apiKey: string): Promise<string> {
  const { text, creditInfo } = await transactionLayerBody(layer, txId, apiKey);
  return `${text}\nLayer: ${layer}, transaction_id: ${txId}${formatCreditFooter(creditInfo)}`;
}

// Each layer keeps its own client call and formatter, so a reply is what the former per-layer tool returned.
// `res` is the whole response body ({ data, truncated, ... }), not the row array: some formatters read the envelope.
async function transactionLayerBody(layer: TxLayer, txId: string, apiKey: string): Promise<{ text: string; creditInfo: CreditInfo | null }> {
  switch (layer) {
    case "buildings": {
      const { data: res, creditInfo } = await getBuildingBreakdown(txId, apiKey);
      return { text: formatBuildingBreakdown(res), creditInfo };
    }
    case "flood": {
      const { data: res, creditInfo } = await getTransactionFlood(txId, apiKey);
      return { text: formatFloodBreakdown(res), creditInfo };
    }
    case "heritage": {
      const { data: res, creditInfo } = await getTransactionHeritage(txId, apiKey);
      return { text: formatHeritageBreakdown(res), creditInfo };
    }
    case "landslide": {
      const { data: res, creditInfo } = await getTransactionLandslide(txId, apiKey);
      return { text: formatLandslideBreakdown(res), creditInfo };
    }
    case "subsurface": {
      const { data: res, creditInfo } = await getTransactionSubsurface(txId, apiKey);
      return { text: formatSubsurfaceBreakdown(res), creditInfo };
    }
    case "roads": {
      const { data: res, creditInfo } = await getTransactionRoads(txId, apiKey);
      return { text: formatRoads(res), creditInfo };
    }
    case "surroundings": {
      const { data: res, creditInfo } = await getTransactionSurroundings(txId, apiKey);
      return { text: formatSurroundings(res), creditInfo };
    }
    case "transit": {
      const { data: res, creditInfo } = await getTransactionTransit(txId, apiKey);
      return { text: formatTransitBreakdown(res), creditInfo };
    }
    case "permits": {
      const { data: res, creditInfo } = await getTransactionPermits(txId, apiKey);
      return { text: formatPermitsBreakdown(res), creditInfo };
    }
    case "planning": {
      const { data: res, creditInfo } = await getTransactionPlanning(txId, apiKey);
      return { text: formatPlanningBreakdown(res), creditInfo };
    }
    case "farmland": {
      const { data: res, creditInfo } = await getTransactionFarmland(txId, apiKey);
      return { text: formatFarmland(res), creditInfo };
    }
    case "nature": {
      const { data: res, creditInfo } = await getTransactionNature(txId, apiKey);
      return { text: formatNatureBreakdown(res), creditInfo };
    }
    case "properties": {
      const { data: res, creditInfo } = await getTransactionProperties(txId, apiKey);
      return { text: res.data?.sheet ?? DEED_NOT_FOUND_TEXT, creditInfo };
    }
  }
}

// transaction_id wins when both are sent; a call with neither is answered, not left to a schema error.
function resolveTxId(params: { transaction_id?: string; transactionId?: string }) {
  return params.transaction_id ?? params.transactionId
    ?? errorResponse("transaction_id is required - copy the id from a search_transactions result");
}

export function registerTxLayerPermitTools(server: McpServer, apiKey?: string): void {
// ── Tool: get_transaction_layer ─────────────────────────────────────
// One tool over the per-transaction layers; the retired per-layer tool names are hidden aliases (tool-aliases.ts).

// Callers write the singular; accepting it keeps the listed enum unchanged.
const layerAlias = (v: unknown) => (v === "building" ? "buildings" : v);

const deedLayer = deedRecordLayerEnabled();
const txLayers: [TxLayer, ...TxLayer[]] = deedLayer ? [...TX_LAYERS, DEED_LAYER] : [...TX_LAYERS];

server.tool(
  "get_transaction_layer",
  `Detail of one layer for one transaction taken from a search result (search_transactions): buildings, flood, heritage, landslide, subsurface, roads, surroundings, transit, permits, planning, farmland${deedLayer ? ", nature or properties" : " or nature"}. One layer per call - call again with another layer for more. For a parcel without a transaction use get_parcel_report.
Cost: 4 tokens per call, refunded when the layer holds nothing (buildings: not refunded; planning: refunded unless covered${deedLayer ? "; properties: refunded when the deed data is not loaded or the id is unknown" : ""}).`,
  {
    ...txIdShape(),
    layer: z.preprocess(layerAlias, z.enum(txLayers).describe(
      `Layer to read, each with its limit:
buildings = footprint, storeys, est. floor area; needs a result with building data; age is a permit-based estimate, not a registry date.
flood = worst hazard category, type, plot share, scenarios; none mapped is never 'safe'.
heritage = listed monument or protected zone, plot share; indicative, none detected is never 'not listed'.
landslide = mapped slide or at-risk zone, plot share; a mapped area, not a slide on the parcel; none is never 'safe'.
subsurface = mining terrain and groundwater reservoir overlap; advisory (verify with the mining authority); a reservoir alone restricts nothing.
roads = distance to nearest public road, any road, motorway, access indicator; geometry, not legal access or easements.
surroundings = distances to cemetery, landfill, sewage plant, industrial area, large plant, livestock farm, high-voltage lines; null = none in range, never a guarantee.
transit = nearest stop by mode within 1-3 km from open GTFS data; none is never 'no transit'.
permits = permits and works notifications since 2016 per case (no outcome, no pending cases); coverage covered/covered_no_data/not_covered; empty never confirms nothing was planned; around a point: get_permits_in_area.
planning = general-plan (POG) zoning, not a local plan (MPZP); not_covered is never proof of no plan.
farmland = agricultural eligibility area, not soil class; none is never proof the land is non-agricultural.
nature = forest within 2 km and protected areas, building restriction; empty is never permission to build.${deedLayer ? `
properties = every property of the transaction with its share, price and objects (parcels, buildings, units), as three tables under the column names of the XLSX deed sheet; no deed signature; at times unavailable, and then the tool says so.` : ""}`,
    )),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Transaction Layer Detail" },
  async (params) =>
    withErrorHandling("get_transaction_layer", apiKey, async () => {
      requireApiKey(apiKey);
      const txId = resolveTxId(params);
      if (typeof txId !== "string") return txId;
      try {
        return textResponse(await transactionLayerReply(params.layer, txId, apiKey));
      } catch (error) {
        // The switched-off layer is an answer, not a failure: plain message, no error tracking. Other 503s are rethrown.
        if (error instanceof ApiHttpError && error.status === 503 && error.mode === "deed-record-disabled") {
          return { content: [{ type: "text" as const, text: DEED_LAYER_DISABLED_MESSAGE }], isError: true };
        }
        // The route is new: only this layer reads it, and it answers an unknown id with 200, so a 404 is a missing route.
        if (params.layer === DEED_LAYER && error instanceof ApiHttpError && error.status === 404) {
          return { content: [{ type: "text" as const, text: DEED_LAYER_OUTDATED_MESSAGE }], isError: true };
        }
        throw error;
      }
    }),
);

// ── Tool: get_permits_in_area ───────────────────────────────────────
// Collection over a circle. The route can be unavailable, so the description says so and the
// handler degrades a 503 carrying a feature-off mode into a plain message (as estimate_land_value does).

// Composed here instead of echoing the 503 body.
const AREA_PERMITS_DISABLED_MESSAGE =
  "Building permits within a radius are temporarily unavailable — this feature is briefly switched off. No credit was charged; please try again later.";

const PERMITS_RADIUS_MESSAGE =
  "radiusKm must be between 0.1 and 2 km. For a wider area, make several calls with neighbouring centre points; for what is closest to the point, use a smaller radius.";

// Statutory object categories (annex to the Construction Law), the closed set the service accepts.
const PERMIT_OBJECT_CATEGORIES = [
  "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII", "XIII", "XIV", "XV",
  "XVI", "XVII", "XVIII", "XIX", "XX", "XXI", "XXII", "XXIII", "XXIV", "XXV", "XXVI", "XXVII", "XXVIII", "XXIX", "XXX",
] as const;

server.tool(
  "get_permits_in_area",
  `List the building permits and works notifications registered since 2016 within a radius of a point - issued decisions only, located by parcel (parcel coverage is near-complete, not total) - to see what is being built nearby.
Returns cases newest first, NOT nearest first (a permit and a notification for one investment are two cases), plus an aggregate by year and statutory object category over ALL matched cases (do not add it up across pages) with the permit/notification split and building volume. truncated = more cases than the limit: pass the returned cursor back with the same filters.
Examples: apartment blocks → categories=[XIII]; drop utility-network noise (XXVI can be most of a list) → excludeCategories=[XXVI]; utility works as a sign that land is being serviced for development → categories=[XXVI]. For "how many / how much" pass aggregateOnly=true (same price). The list is by date: for what is closest use a smaller radiusKm (e.g. 0.3) instead of paging; radiusKm is 0.1–2 (default 2), for a wider area make several calls for neighbouring centres.
Reading it: decision outcomes (granted or refused) are not held; notifications only where accepted without objection; pending cases not at all. Cases filed before a split or merge may be missed, a number with a sheet segment may match less exactly; a [...] note on a row qualifies its location: verify it. The answer states how many parcels we hold in the circle (0 with no cases and no category filter = no data for these dates and works type) and the last refresh date (periodic, not live). A volume marked suspect stays in the sums. A short or empty list is never a statement that nothing is being built. A query over the time limit returns an error asking for a smaller radius.
Coordinates: for a parcel use resolve_parcel (or resolve_parcel(prefix)); for a street list_parcels_in_area(location, street) and a returned row's centre point; otherwise from the user - never guess them.
Cost: 5 API tokens per call, also for an empty list; each page is a separate call. Can be switched off for maintenance ("temporarily unavailable").`,
  {
    // Bounds are the Poland bbox, same as estimate_value: the data is Polish, and a point outside it only buys a round-trip.
    lat: z.number().min(49).max(55).describe(
      "Circle centre latitude (WGS84, Poland); never guessed.",
    ),
    lng: z.number().min(14).max(25).describe(
      "Circle centre longitude (WGS84, Poland); never guessed.",
    ),
    // Custom messages: the default zod text would not tell the caller what to do instead.
    radiusKm: z.number().min(0.1, PERMITS_RADIUS_MESSAGE).max(2, PERMITS_RADIUS_MESSAGE).optional().describe(
      "Radius in km, 0.1–2 (default 2).",
    ),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateFrom must be YYYY-MM-DD").optional().describe(
      "Window start, YYYY-MM-DD (decision date; intake date for notifications). Default two years back; earlier than 2016-01-01 counts as 2016-01-01.",
    ),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateTo must be YYYY-MM-DD").optional().describe(
      "Window end, YYYY-MM-DD, inclusive, not before dateFrom. When older than two years, pass dateFrom as well.",
    ),
    intent: z.enum(["multi_family", "single_family", "all"]).optional().describe(
      "multi_family = categories [XIII], single_family = [I] (incl. semi-detached and terraced), all = no filter (default). Not with categories.",
    ),
    categories: z.array(z.enum(PERMIT_OBJECT_CATEGORIES)).min(1).max(PERMIT_OBJECT_CATEGORIES.length).optional().describe(
      "Keep only these object categories (Roman numerals I–XXX). Not with intent other than all; must not overlap excludeCategories.",
    ),
    excludeCategories: z.array(z.enum(PERMIT_OBJECT_CATEGORIES)).min(1).max(PERMIT_OBJECT_CATEGORIES.length).optional().describe(
      "Drop these object categories (cases without a category stay). Must not overlap categories.",
    ),
    worksType: z.enum(["new_construction", "all"]).optional().describe(
      "new_construction (default) or all (adds extensions, demolitions and other works).",
    ),
    limit: z.number().int().min(1).max(200).optional().describe(
      "Cases in the list, 1–200 (default 50).",
    ),
    cursor: z.string().min(1).max(300).optional().describe(
      "Cursor from the previous answer (next page); pass it back unchanged with the same filters. Not with aggregateOnly.",
    ),
    aggregateOnly: z.boolean().optional().describe(
      "true = only the aggregate (year × category counts, split, volumes), no case list. Same price; not with cursor.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Building Permits Within a Radius" },
  async (params) =>
    withErrorHandling("get_permits_in_area", apiKey, async () => {
      requireApiKey(apiKey);
      try {
        const { data, creditInfo } = await getPermitsInArea(
          {
            lat: params.lat,
            lng: params.lng,
            radiusKm: params.radiusKm,
            dateFrom: params.dateFrom,
            dateTo: params.dateTo,
            intent: params.intent,
            categories: params.categories,
            excludeCategories: params.excludeCategories,
            worksType: params.worksType,
            limit: params.limit,
            cursor: params.cursor,
            aggregateOnly: params.aggregateOnly,
          },
          apiKey,
        );
        return textResponse(formatPermitsInArea(data, { continued: Boolean(params.cursor) }) + formatCreditFooter(creditInfo));
      } catch (error) {
        // A 503 with the feature-off mode degrades into a plain message and is not reported to
        // error tracking. Other 503s are rethrown onto the normal path.
        if (error instanceof ApiHttpError && error.status === 503 && error.mode === "area-disabled") {
          return { content: [{ type: "text" as const, text: AREA_PERMITS_DISABLED_MESSAGE }], isError: true };
        }
        throw error;
      }
    }),
);
}
