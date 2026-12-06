// Transaction search inside a GeoJSON polygon.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { searchByPolygon } from "../api-client.js";
import { formatCreditFooter } from "../credit-footer.js";
import { channelSrc } from "../transport-mode.js";
import { formatSpatialResults, SPATIAL_DISPLAY_CAP, transactionTypeNote } from "../formatters.js";
import { textResponse, errorResponse, listReplyNotes, requireApiKey, withErrorHandling } from "./shared.js";
import {
  mpzpWarning,
  PROPERTY_TYPE_DESCRIPTION,
  mpzpDesignationBriefParam,
  formatParam,
  marketTypeBriefParam,
  unitFunctionBriefParam,
  buildingTypeBriefParam,
  ownershipTypeBriefParam,
  transactionTypeBriefParam,
  roomsBriefParam,
  floorBriefParam,
  landUseBriefParam,
  buildingStoreysBriefParam,
  minFootprintAreaBriefParam,
  maxFootprintAreaBriefParam,
  excludeFractionalSharesBriefParam,
  PAGE_SIZE,
  POLYGON_MAX_PAGE,
  POLYGON_PAGE_COST_NOTE,
  pageParam,
  polygonGeometry,
  polygonPageUnavailable,
  polygonPeriodNote,
  spatialFilters,
} from "./params.js";

export function registerPolygonSearchTool(server: McpServer, apiKey?: string): void {
// ── Tool 8: search_by_polygon ──────────────────────────────────────

server.tool(
  "search_by_polygon",
  `Find transactions inside a GeoJSON Polygon - for precise neighborhood/osiedla boundaries; for a quick look start with search_by_area (its results can help estimate coordinates). Returns TRANSACTIONS (deeds and prices) with coordinates, despite the name; for the land plots inside a drawn shape pass the same polygon to list_parcels_in_area. Costs 5 API tokens.
Filters drop rows lacking the value unless 'unknown' is listed.
Permalink: https://cenogram.pl/ceny-transakcyjne?src=${channelSrc()}#v=1&lat=<A>&lng=<B>&z=16&tx=<id> (use row id and coordinates A,B = lat,lng; omit &tx=<id> for area only).`,
  {
    polygon: polygonGeometry.describe("GeoJSON Polygon: [longitude, latitude] pairs, first and last point identical, max 500 vertices total."),
    propertyType: z.enum(["land", "building", "developed_land", "unit"]).optional()
      .describe(PROPERTY_TYPE_DESCRIPTION),
    marketType: marketTypeBriefParam,
    unitFunction: unitFunctionBriefParam,
    buildingType: buildingTypeBriefParam,
    ownershipType: ownershipTypeBriefParam,
    mpzpDesignation: mpzpDesignationBriefParam,
    transactionType: transactionTypeBriefParam,
    rooms: roomsBriefParam,
    floor: floorBriefParam,
    minPrice: z.number().optional().describe("Minimum price in PLN"),
    maxPrice: z.number().optional().describe("Maximum price in PLN"),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateFrom must be YYYY-MM-DD").optional().describe("Start date (YYYY-MM-DD)"),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateTo must be YYYY-MM-DD").optional().describe("End date (YYYY-MM-DD)"),
    minArea: z.number().optional().describe("Minimum area in m²"),
    maxArea: z.number().optional().describe("Maximum area in m²"),
    district: z.string().optional().describe("District name filter"),
    street: z.string().optional().describe("Street name filter (partial match)"),
    landUse: landUseBriefParam,
    buildingStoreys: buildingStoreysBriefParam,
    minFootprintArea: minFootprintAreaBriefParam,
    maxFootprintArea: maxFootprintAreaBriefParam,
    excludeFractionalShares: excludeFractionalSharesBriefParam,
    limit: z.number().min(1).max(3000).default(100).optional()
      .describe("Max results; 50 shown."),
    page: pageParam(POLYGON_MAX_PAGE),
    format: formatParam,
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Search Transactions by Polygon" },
  async (params) =>
    withErrorHandling("search_by_polygon", apiKey, async () => {
      requireApiKey(apiKey);
      const { data, creditInfo } = await searchByPolygon({
        polygon: params.polygon as { type: "Polygon"; coordinates: number[][][] },
        ...spatialFilters(params),
        district: params.district,
        street: params.street,
        limit: params.page ? PAGE_SIZE : params.limit,
        page: params.page,
      }, apiKey);
      const unavailable = polygonPageUnavailable(data, params.page, PAGE_SIZE);
      if (unavailable) return errorResponse(unavailable + formatCreditFooter(creditInfo));
      const paging = params.page
        ? { page: params.page, pageSize: PAGE_SIZE, maxPage: POLYGON_MAX_PAGE, total: data.total, costNote: POLYGON_PAGE_COST_NOTE }
        : undefined;
      const list = formatSpatialResults(data, paging, params.format);
      const shownFeatures = data.features.slice(0, SPATIAL_DISPLAY_CAP);
      const rowNotes = transactionTypeNote(params.transactionType) + polygonPeriodNote(params, shownFeatures.map((f) => f.properties.transaction_date));
      return textResponse(list + listReplyNotes(list, params, rowNotes) + mpzpWarning(params.mpzpDesignation) + formatCreditFooter(creditInfo));
    }),
);
}
