// Value estimates for apartments and land.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getValuation, getLandValuation, ApiHttpError } from "../api-client.js";
import { formatCreditFooter } from "../credit-footer.js";
import {
  formatValuation,
  valuationAssumptionsNote,
  formatLandValuation,
  landValuationAssumptionsNote,
} from "../formatters.js";
import { MARKET_NOTE, textResponse, requireApiKey, withErrorHandling } from "./shared.js";

export function registerValuationTools(server: McpServer, apiKey?: string): void {
// ── Tool: estimate_value ────────────────────────────────────────────
// Part of the default tool set, flagged "[Beta]" in the description.

server.tool(
  "estimate_value",
  `[Beta] Estimate an apartment's market value from comparable registered transaction prices near a point. An orientation estimate, NOT a certified appraisal: it ignores condition, finish standard and floor.
Address by lat + lng OR parcelId (the parcel centroid is used) - exactly one. area (usable m², 10–250) is REQUIRED.
Returns the point estimate, a likely and a wide range, a confidence band, the comparable count and an as_of date (lags by county: NOT comparable across cities with different as_of).
Apartments only; for a building plot or farmland use estimate_land_value. Too few comparables → no estimate. Costs 5 API tokens, refunded when none is produced. ${MARKET_NOTE}`,
  {
    // Bounds are the Poland bbox, same as the point mode of search_transactions — the data is Polish, and a point far outside it
    // only buys a slow round-trip that ends in "no estimate".
    lat: z.number().min(49).max(55).optional().describe(
      "Apartment latitude (WGS84); pair with lng. This OR parcelId.",
    ),
    lng: z.number().min(14).max(25).optional().describe(
      "Apartment longitude (WGS84); pair with lat. This OR parcelId.",
    ),
    parcelId: z.string().max(200).optional().describe(
      "Full cadastral id (slash or dash form) or internal UUID; the parcel centroid is used. Instead of lat/lng.",
    ),
    area: z.number().min(10).max(250).describe(
      "Apartment usable area in m² (REQUIRED, 10–250).",
    ),
    rooms: z.number().int().min(1).max(10).optional().describe(
      "Room count (1–10); narrows comparables to ±1 room.",
    ),
    market: z.enum(["primary", "secondary"]).optional().describe(
      "Restrict comparables to the primary (new-build) or secondary market.",
    ),
    includeComps: z.boolean().optional().describe(
      "Echo the comparables weighed (default true); false = estimate only.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] Apartment Value Estimate" },
  async (params) =>
    withErrorHandling("estimate_value", apiKey, async () => {
      requireApiKey(apiKey);
      // Exactly-one-mode guard (mirrors resolve_parcel + the server's 400). The MCP SDK's tool() takes a
      // raw Zod shape with no object-level .refine, so enforce lat/lng-XOR-parcelId here, pre-flight, to
      // return a clear message without spending a call/credit.
      const hasLat = params.lat != null;
      const hasLng = params.lng != null;
      const hasParcel = params.parcelId != null && params.parcelId !== "";
      const latLngMode = hasLat || hasLng;
      const modeCount = (latLngMode ? 1 : 0) + (hasParcel ? 1 : 0);
      if (modeCount !== 1) {
        return textResponse("Provide exactly one location: lat= and lng=, OR parcelId=.");
      }
      if (latLngMode && !(hasLat && hasLng)) {
        return textResponse("lat and lng must be provided together.");
      }
      const { data, creditInfo } = await getValuation(
        {
          lat: params.lat,
          lng: params.lng,
          parcelId: params.parcelId,
          area: params.area,
          rooms: params.rooms,
          market: params.market,
          includeComps: params.includeComps ?? true,
        },
        apiKey,
      );
      return textResponse(formatValuation(data) + valuationAssumptionsNote(data) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: estimate_land_value ───────────────────────────────────────
// Part of the default tool set, flagged "[Beta]" in the description. Sibling of estimate_value for
// undeveloped land. The feature can be unavailable, so the description says so and the handler
// degrades a 503 carrying a feature-off mode into a plain message.

// The handler composes this message itself instead of echoing the 503 body.
const LAND_VALUATION_DISABLED_MESSAGE =
  "The land value estimate is temporarily unavailable — this feature is briefly switched off. No credit was charged; please try again later.";

server.tool(
  "estimate_land_value",
  `[Beta] Estimate an undeveloped plot's market value from comparable registered transaction prices near a point. An orientation estimate, NOT a certified appraisal.
Address by lat + lng OR parcelId (the parcel centroid is used) - exactly one. area (m², 100–1000000) is REQUIRED with lat/lng; with parcelId it defaults to the cadastre area. landType (plot or agricultural) is chosen by the caller.
Returns the estimate per m² and per hectare, a likely and a wide range, a confidence band, the comparable count and an as_of date (lags by county: NOT comparable across areas with different as_of).
Comparables are chosen by the designation recorded in the transaction register (not a local zoning plan), so this does not assert the plot is buildable. Undeveloped land only. Too few comparables, or an undeterminable area → no estimate. Costs 5 API tokens, refunded when none is produced. Can be switched off for maintenance ("temporarily unavailable"). ${MARKET_NOTE}`,
  {
    // Bounds are the Poland bbox, same as estimate_value — the data is Polish.
    lat: z.number().min(49).max(55).optional().describe(
      "Plot latitude (WGS84); pair with lng. This OR parcelId (area then required).",
    ),
    lng: z.number().min(14).max(25).optional().describe(
      "Plot longitude (WGS84); pair with lat. This OR parcelId (area then required).",
    ),
    parcelId: z.string().max(200).optional().describe(
      "Full cadastral id or internal UUID; the parcel centroid is used. Instead of lat/lng.",
    ),
    area: z.number().min(100).max(1_000_000).optional().describe(
      "Plot area in m² (100–1000000). REQUIRED with lat/lng; with parcelId read from the cadastre when omitted.",
    ),
    landType: z.enum(["plot", "agricultural"]).optional().describe(
      "Comparable segment: plot (building plot, default) or agricultural (farmland); the caller chooses.",
    ),
    mpzpDesignation: z.string().max(100).optional().describe(
      "Narrow comparables to a recorded land-designation token (e.g. 'budownictwoMieszkanioweJednorodzinne'); 'unknown' = none recorded.",
    ),
    includeComps: z.boolean().optional().describe(
      "Echo the comparables weighed (default true); false = estimate only.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] Land Value Estimate" },
  async (params) =>
    withErrorHandling("estimate_land_value", apiKey, async () => {
      requireApiKey(apiKey);
      // Exactly-one-mode guard (mirrors estimate_value + the server's 400): enforce lat/lng-XOR-parcelId
      // pre-flight so a malformed request returns a clear message without spending a call/credit.
      const hasLat = params.lat != null;
      const hasLng = params.lng != null;
      const hasParcel = params.parcelId != null && params.parcelId !== "";
      const latLngMode = hasLat || hasLng;
      const modeCount = (latLngMode ? 1 : 0) + (hasParcel ? 1 : 0);
      if (modeCount !== 1) {
        return textResponse("Provide exactly one location: lat= and lng=, OR parcelId=.");
      }
      if (latLngMode && !(hasLat && hasLng)) {
        return textResponse("lat and lng must be provided together.");
      }
      // area is required on the lat/lng path (no cadastre to fall back to) — reject before the HTTP call.
      if (latLngMode && params.area == null) {
        return textResponse("area (the plot size in m², 100–1000000) is required when addressing by lat/lng.");
      }
      try {
        const { data, creditInfo } = await getLandValuation(
          {
            lat: params.lat,
            lng: params.lng,
            parcelId: params.parcelId,
            area: params.area,
            landType: params.landType,
            mpzpDesignation: params.mpzpDesignation,
            includeComps: params.includeComps ?? true,
          },
          apiKey,
        );
        return textResponse(formatLandValuation(data) + landValuationAssumptionsNote(data) + formatCreditFooter(creditInfo));
      } catch (error) {
        // A 503 with the feature-off mode degrades into a plain message and is not reported to
        // error tracking.
        // Other 503s stay on the normal path (rethrown → withErrorHandling).
        if (error instanceof ApiHttpError && error.status === 503 && error.mode === "avm-disabled") {
          return { content: [{ type: "text" as const, text: LAND_VALUATION_DISABLED_MESSAGE }], isError: true };
        }
        throw error;
      }
    }),
);
}
