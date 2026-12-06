// Area comparison and statistics tools: location comparison, demographics, infrastructure signals.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { compareLocations, getDemographics, getInfrastructureSignals } from "../api-client.js";
import { formatCreditFooter } from "../credit-footer.js";
import { withLocationErrors } from "../location-errors.js";
import { sanitizeInput } from "../sanitize-input.js";
import { formatCompareResults, formatDemographics, formatInfrastructureSignals } from "../formatters.js";
import {
  mapPropertyType,
  mapMarketType,
  mapUnitFunction,
  mapBuildingType,
  mapOwnershipTypes,
  mapTransactionTypes,
} from "../mappings.js";
import { textResponse, errorResponse, blankLocationError, emptyResultEcho, requireApiKey, withErrorHandling } from "./shared.js";
import {
  mpzpWarning,
  PROPERTY_TYPE_DESCRIPTION,
  mpzpDesignationBriefParam,
  marketTypeBriefParam,
  unitFunctionBriefParam,
  buildingTypeBriefParam,
  ownershipTypeBriefParam,
  transactionTypeBriefParam,
  roomsBriefParam,
  floorBriefParam,
} from "./params.js";

export function registerAreaStatsTools(server: McpServer, apiKey?: string): void {
// ── Tool 9: compare_locations ──────────────────────────────────────

server.tool(
  "compare_locations",
  `Compare 2-5 districts side-by-side: median price/m², average area and transaction counts. Without dateFrom, medians span the full history, not current prices. Filters drop rows lacking the value unless 'unknown' is listed.
Matches names only: call list_locations(search=...) first and use names it flags as RCN districts (rcn_district) - other names (most TERYT unit names) silently return no data. Needs at least one filter besides districts (e.g. propertyType).`,
  {
    districts: z.string()
      // Mirror of the server-side guard - server dedupes then enforces 1..5; MCP requires 2..5 for compare semantics
      .refine(
        (s) => {
          const list = [...new Set(s.split(",").map((d) => d.trim()).filter(Boolean))];
          return list.length >= 2 && list.length <= 5;
        },
        { message: "districts must be 2-5 unique comma-separated names (e.g. 'Mokotów,Wola,Ursynów')" },
      )
      .describe("Comma-separated district names (2-5, unique), e.g. 'Mokotów,Wola,Ursynów'"),
    propertyType: z.enum(["land", "building", "developed_land", "unit"]).optional()
      .describe(`${PROPERTY_TYPE_DESCRIPTION} (recommended - API requires at least one filter)`),
    marketType: marketTypeBriefParam,
    unitFunction: unitFunctionBriefParam,
    buildingType: buildingTypeBriefParam,
    ownershipType: ownershipTypeBriefParam,
    mpzpDesignation: mpzpDesignationBriefParam,
    transactionType: transactionTypeBriefParam,
    minPrice: z.number().optional().describe("Minimum price in PLN"),
    maxPrice: z.number().optional().describe("Maximum price in PLN"),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateFrom must be YYYY-MM-DD").optional().describe("Start date (YYYY-MM-DD)"),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateTo must be YYYY-MM-DD").optional().describe("End date (YYYY-MM-DD)"),
    minArea: z.number().optional().describe("Minimum area in m²"),
    maxArea: z.number().optional().describe("Maximum area in m²"),
    street: z.string().optional().describe("Street name filter"),
    rooms: roomsBriefParam,
    floor: floorBriefParam,
    includeDemographics: z.boolean().optional()
      .describe("Add a GUS BDL block per district (county-level: density, wages, unemployment, median age, price-to-income); districts not resolving to a county are omitted."),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Compare Locations" },
  async (params) =>
    withErrorHandling("compare_locations", apiKey, async () => {
      requireApiKey(apiKey);
      // Mirror of the server-side guard - at least one filter required besides districts.
      // Free-text strings use .trim() (the server treats "" and whitespace-only as missing).
      // Enums are validated by zod first, so "" / "   " never reach here.
      const hasFilter =
        !!params.propertyType ||
        !!params.marketType ||
        !!params.unitFunction ||
        !!params.buildingType ||
        !!params.mpzpDesignation?.trim() ||
        (params.transactionType != null && params.transactionType.length > 0) ||
        (params.rooms != null && params.rooms.length > 0) ||
        (params.floor != null && params.floor.length > 0) ||
        (params.ownershipType != null && params.ownershipType.length > 0) ||
        params.minPrice != null ||
        params.maxPrice != null ||
        !!params.dateFrom?.trim() ||
        !!params.dateTo?.trim() ||
        params.minArea != null ||
        params.maxArea != null ||
        !!params.street?.trim();
      if (!hasFilter) {
        return textResponse(
          "compare_locations requires at least one filter besides districts (e.g. propertyType=unit, marketType=secondary, or a date range).",
        );
      }
      const { data, creditInfo } = await compareLocations({
        districts: params.districts,
        propertyType: mapPropertyType(params.propertyType),
        marketType: mapMarketType(params.marketType),
        unitFunction: mapUnitFunction(params.unitFunction),
        ownershipType: mapOwnershipTypes(params.ownershipType),
        buildingType: mapBuildingType(params.buildingType),
        mpzpDesignation: params.mpzpDesignation,
        transactionType: mapTransactionTypes(params.transactionType),
        rooms: params.rooms?.join(","),
        floor: params.floor?.join(","),
        minPrice: params.minPrice,
        maxPrice: params.maxPrice,
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
        minArea: params.minArea,
        maxArea: params.maxArea,
        street: params.street,
        // Comma-separated on the wire, per the API's list-param convention; the tool exposes a boolean
        // because it is clearer for an LLM.
        include: params.includeDemographics ? "demographics" : undefined,
      }, apiKey);
      // The API answers one entry per district even for no match, so "empty" is every entry at zero deeds.
      const entries = Object.values(data);
      const noMatch = entries.length === 0 || entries.every((entry) => entry.total === 0);
      const echo = noMatch ? emptyResultEcho({ ...params, includeDemographics: undefined }) : "";
      // Echo goes after the warning so it stays the last line of the text, right before the cost footer.
      return textResponse(formatCompareResults(data, { dateFrom: params.dateFrom, dateTo: params.dateTo }) + mpzpWarning(params.mpzpDesignation) + echo + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: get_demographics ─────────────────────────────────

// Format guard only (NOT resolution — that lives in REST): 2/4/6/7-digit TERYT.
const DEMOGRAPHICS_TERYT_RE = /^(\d{2}|\d{4}|\d{6,7})$/;
// Mirror of the server-side category enum. Kept inline so the package stays self-contained; if the
// server list changes, an unknown category simply 400s server-side.
const DEMOGRAPHICS_CATEGORIES = [
  "demographics", "economy", "economy_macro", "housing", "planning",
  "infrastructure", "environment", "safety", "re_market", "education", "prices",
] as const;

server.tool(
  "get_demographics",
  `Local statistics for a Polish location from GUS BDL (Poland's Central Statistical Office): ~50 indicators across 11 categories (population, economy, housing, planning, infrastructure, environment, safety, education, prices) plus a few derived metrics.
Address by location or teryt (codes from list_locations); neighborhoods/osiedla are NOT addressable. Returns the requested level PLUS all parent levels. Cost: 1 token.`,
  {
    location: z.string().optional().describe(
      "City, county, gmina or district name (e.g. 'Warszawa', 'Wieliczka'): city/county → county level, gmina → that gmina, a Warszawa district ('Mokotów') → that district, another city's delegatura ('Kraków-Podgórze') → its parent county. Shared name → candidates; pass one as teryt. Use this OR teryt.",
    ),
    teryt: z.string().optional().describe(
      "TERYT: 2-digit voivodeship (14), 4 county (1465), 6 or 7 gmina (1465011). 7th digit: 3 = urban-rural gmina overall, 4/5 = urban/rural part only, 8 = Warszawa district (1465108 = Śródmieście). Wins over location.",
    ),
    year: z.number().int().optional().describe(
      "Single year (2003-present); exclusive with yearFrom/yearTo. Omit for the latest year per indicator.",
    ),
    yearFrom: z.number().int().optional().describe("Start year for a time series (min 2003)."),
    yearTo: z.number().int().optional().describe("End year for a time series (max current year + 1)."),
    category: z.array(z.enum(DEMOGRAPHICS_CATEGORIES)).optional().describe(
      "Categories to return; omit for all.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Demographics & Local Statistics" },
  async (params) =>
    withErrorHandling("get_demographics", apiKey, async () => {
      requireApiKey(apiKey);
      const blank = blankLocationError(params.location, params.teryt);
      if (blank) return errorResponse(blank);
      const location = params.location?.trim();
      const teryt = params.teryt?.trim();
      if (!location && !teryt) {
        return errorResponse(
          'Provide a location (city/county name) or teryt (administrative code). Example: get_demographics(location="Warszawa"). Use list_locations(search=...) to find codes.',
        );
      }
      // Obvious format error → reject before the API call. A name that doesn't resolve (e.g. a
      // neighborhood) is left to REST → 404.
      if (teryt && !DEMOGRAPHICS_TERYT_RE.test(teryt)) {
        return errorResponse(
          `Invalid teryt '${sanitizeInput(teryt)}'. Use 2 digits (voivodeship), 4 (county), or 6-7 (gmina). Use list_locations(search=...) to find codes.`,
        );
      }
      const { data, creditInfo } = await withLocationErrors("get_demographics", { location }, () => getDemographics(
        {
          location,
          teryt,
          year: params.year,
          yearFrom: params.yearFrom,
          yearTo: params.yearTo,
          category: params.category?.join(","),
        },
        apiKey,
      ));
      return textResponse(formatDemographics(data) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: get_infrastructure_signals ───────────────────────

// Format guard only (resolution lives in REST): 4-digit county or 6/7-digit municipality.
const INFRA_TERYT_RE = /^(\d{4}|\d{6,7})$/;

server.tool(
  "get_infrastructure_signals",
  `Signals that a Polish municipality is about to build infrastructure, from three public sources: tenders in the national procurement bulletin (rolling 12 months), membership in an agglomeration of the national urban waste-water programme, and the municipality's planned capital expenditure from its multi-year forecast.
State these limits when reporting: the bulletin has only contracts BELOW EU thresholds (from 2021), so the largest investments are invisible; a tender is attributed to the contracting authority's SEAT, not the works location, so the counters include municipal authorities only while the notice list shows every authority with a flag. Absence of tenders is NOT evidence that a municipality is not investing. Cost: 1 token.`,
  {
    location: z.string().optional().describe(
      "City, county, gmina or district name (e.g. 'Warszawa', 'Krotoszyn'): city/county → every municipality in the county, gmina → that gmina alone, a Warszawa district ('Mokotów') → that gmina, another city's delegatura ('Kraków-Podgórze') → its parent county. Shared name → candidates; pass one as teryt. Use this OR teryt.",
    ),
    teryt: z.string().optional().describe(
      "TERYT code (from list_locations): 6 or 7 digits = one municipality (e.g. 146501), 4 digits = a county aggregate (e.g. 1465). Wins over location.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Infrastructure Signals" },
  async (params) =>
    withErrorHandling("get_infrastructure_signals", apiKey, async () => {
      requireApiKey(apiKey);
      const blank = blankLocationError(params.location, params.teryt);
      if (blank) return errorResponse(blank);
      const location = params.location?.trim();
      const teryt = params.teryt?.trim();
      if (!location && !teryt) {
        return errorResponse(
          'Provide a location (city/county name) or teryt (administrative code). Example: get_infrastructure_signals(location="Krotoszyn"). Use list_locations(search=...) to find codes.',
        );
      }
      // Obvious format error → reject before the API call. A code that is well-formed but
      // nonexistent is left to REST → 404.
      if (teryt && !INFRA_TERYT_RE.test(teryt)) {
        return errorResponse(
          `Invalid teryt '${sanitizeInput(teryt)}'. Use 4 digits (county) or 6-7 digits (municipality). Use list_locations(search=...) to find codes.`,
        );
      }
      const { data, creditInfo } = await withLocationErrors("get_infrastructure_signals", { location }, () => getInfrastructureSignals({ location, teryt }, apiKey));
      return textResponse(formatInfrastructureSignals(data) + formatCreditFooter(creditInfo));
    }),
);
}
