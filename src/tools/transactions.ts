// Transaction search and aggregate tools: search, price statistics and distribution, radius search, market overview.
import { Sentry } from "../sentry.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  getStats,
  getTransactions,
  getPricePerM2,
  getDistricts,
  getPriceHistogram,
  getTransactionsSummary,
  searchByPolygon,
  searchLocations,
  ApiHttpError,
  isExpectedApiError,
} from "../api-client.js";
import type { ApiResponse, CreditInfo, TransactionParams, TransactionsSummary } from "../api-client.js";
import { formatCreditFooter } from "../credit-footer.js";
import { closestMatchesBlock, withLocationErrors, type CandidateTool } from "../location-errors.js";
import { channelSrc } from "../transport-mode.js";
import { ECHO_MAX_CHARS, sanitizeInput } from "../sanitize-input.js";
import { sheetRecipe } from "../sheet-columns.js";
import {
  formatTransactionList,
  formatTransactionSummaryOnly,
  formatYearSeries,
  formatMarketOverview,
  formatPriceStats,
  type PriceStatsPeriod,
  formatHistogram,
  histogramScopeNote,
  spatialToTransactionsResponse,
  landUseHint,
  fractionalShareNote,
  transactionTypeNote,
  PARCEL_ID_EMPTY_NOTE,
} from "../formatters.js";
import {
  mapPropertyType,
  mapMarketType,
  mapUnitFunction,
  mapBuildingType,
  mapOwnershipTypes,
  mapTransactionTypes,
  radiusKmToBbox,
  filterByLocation,
  resolveDistrict,
  stripDiacritics,
  tryResolveCityKey,
} from "../mappings.js";
import {
  textResponse,
  errorResponse,
  blankLocationError,
  parseIsoDate,
  echoValue,
  listReplyNotes,
  requireApiKey,
  withErrorHandling,
  wordCharCount,
} from "./shared.js";
import {
  mpzpWarning,
  PROPERTY_TYPE_DESCRIPTION,
  unitFunctionParam,
  buildingTypeParam,
  marketTypeParam,
  ownershipTypeParam,
  transactionTypeParam,
  roomsParam,
  floorParam,
  floodRiskParam,
  heritageStatusParam,
  landslideRiskParam,
  mpzpDesignationParam,
  mpzpDesignationBriefParam,
  landUseParam,
  buildingStoreysParam,
  minFootprintAreaParam,
  maxFootprintAreaParam,
  excludeFractionalSharesParam,
  formatParam,
  marketTypeBriefParam,
  unitFunctionBriefParam,
  buildingTypeBriefParam,
  ownershipTypeBriefParam,
  transactionTypeBriefParam,
  roomsBriefParam,
  floorBriefParam,
  floodRiskBriefParam,
  heritageStatusBriefParam,
  landslideRiskBriefParam,
  landUseBriefParam,
  buildingStoreysBriefParam,
  minFootprintAreaBriefParam,
  maxFootprintAreaBriefParam,
  excludeFractionalSharesBriefParam,
  BBOX_NOTE,
  PAGE_SIZE,
  AREA_MAX_PAGE,
  POLYGON_MAX_PAGE,
  AREA_PAGE_COST_NOTE,
  POLYGON_PAGE_COST_NOTE,
  pageParam,
  POINT_DEFAULT_RADIUS_KM,
  pointModeBbox,
  pointModeError,
  polygonGeometry,
  polygonModeError,
  polygonPageUnavailable,
  POLYGON_NO_SUMMARY_NOTE,
  polygonMoreRowsNote,
  polygonPeriodNote,
  spatialFilters,
  TERYT_RE,
  MAX_TERYT_CODES,
} from "./params.js";

// Today (UTC) minus N calendar months as YYYY-MM-DD, day clamped to the target month's length
// (2028-02-29 - 24 months = 2026-02-28), matching the server-side search_transactions median window.
function utcMonthsBack(now: Date, months: number): string {
  const total = now.getUTCFullYear() * 12 + now.getUTCMonth() - months;
  const year = Math.floor(total / 12);
  const month = total % 12;
  const day = Math.min(now.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  return new Date(Date.UTC(year, month, day)).toISOString().slice(0, 10);
}

// Explicit dates win over `period`; default is the last 24 months (the search_transactions median window).
// dateTo is always sent (today when absent) so the API reports the actual span and drops future-dated deeds.
function resolvePriceStatsPeriod(
  p: { period?: "24m" | "all"; dateFrom?: string; dateTo?: string },
  now: Date = new Date(),
): PriceStatsPeriod {
  const today = now.toISOString().slice(0, 10);
  if (p.dateFrom || p.dateTo) {
    return { kind: "custom", dateFrom: p.dateFrom, dateTo: p.dateTo ?? today, callerDateTo: Boolean(p.dateTo) };
  }
  if (p.period === "all") return { kind: "full_history", dateTo: today };
  return { kind: "last_24_months", dateFrom: utcMonthsBack(now, 24), dateTo: today };
}

type SummaryOutcome =
  | { failed: false; summary: TransactionsSummary; creditInfo: CreditInfo | null }
  | { failed: true; error: unknown };

// The summary only enriches the list, so its failure degrades the reply instead of failing it. The
// error is reported after the rows arrive, so one outage that fails both calls is not reported twice.
function settleSummary(call: Promise<ApiResponse<TransactionsSummary>>): Promise<SummaryOutcome> {
  return call.then(
    (res): SummaryOutcome => ({ failed: false, summary: res.data, creditInfo: res.creditInfo }),
    (error: unknown): SummaryOutcome => ({ failed: true, error }),
  );
}

function summaryNote(outcome: SummaryOutcome, toolName: string, follows: string): string {
  if (!outcome.failed) return "";
  if (!isExpectedApiError(outcome.error)) {
    Sentry.captureException(outcome.error, { tags: { tool: toolName, error_layer: "summary" } });
  }
  return `Summary statistics unavailable for this query (temporary error); transaction results below follow the requested ${follows}.\n\n`;
}

// Only successful responses carry credit metadata; a failed summary's charge is unknown, so only the list's cost is shown.
function listAndSummaryFooter(list: CreditInfo | null, summary: SummaryOutcome): string {
  return formatCreditFooter(list, summary.failed ? null : summary.creditInfo);
}

const SUMMARY_ONLY_DESCRIPTION =
  "Aggregates only (total, median price/m² with sample size, period), no rows; cheapest call. limit/sort/page/format ignored.";
const GROUP_BY_DESCRIPTION =
  "Per-year series (median price/m², sample size, deed count; up to 20 years, default last 10) instead of rows. Same filters; one summary call.";
const DEFAULT_WINDOW_MONTHS = 24;
const MAX_WINDOW_MONTHS = 120;

// summaryOnly asks for a median window because only it carries a sample size; the API anchors it at min(today, dateTo).
// Months run from dateFrom to that anchor, rounded up so the window starts on or before dateFrom; undefined = bad date or over 10 years.
export function summaryWindowMonths(
  dateFrom: string | undefined,
  now: Date = new Date(),
  dateTo?: string,
): number | undefined {
  const today = { y: now.getUTCFullYear(), m: now.getUTCMonth() + 1, d: now.getUTCDate() };
  const to = dateTo ? parseIsoDate(dateTo) : null;
  const dateKey = (p: { y: number; m: number; d: number }): number => p.y * 10000 + p.m * 100 + p.d;
  const anchor = to && dateKey(to) < dateKey(today) ? to : today;
  const startKey = (months: number): number => {
    const idx = anchor.y * 12 + (anchor.m - 1) - months;
    const y = Math.floor(idx / 12), m = idx - y * 12 + 1;
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return y * 10000 + m * 100 + Math.min(anchor.d, daysInMonth);
  };
  if (!dateFrom) return DEFAULT_WINDOW_MONTHS;
  const from = parseIsoDate(dateFrom);
  if (!from) return undefined;
  const fromKey = dateKey(from);
  if (fromKey >= dateKey(anchor)) return 1;
  let months = Math.max(1, (anchor.y - from.y) * 12 + (anchor.m - from.m));
  while (startKey(months) > fromKey) months++;
  return months <= MAX_WINDOW_MONTHS ? months : undefined;
}

// The TERYT name search answers only queries of at least this many letters or digits.
const NAME_LOOKUP_MIN_WORD_CHARS = 2;
const NAME_CANDIDATES_MAX = 5;

// A name that is no district gets the TERYT candidates for it, so the caller can pass a code. Nothing is re-run
// with a guessed place, and a failed lookup leaves the reply as it was.
async function placeCandidatesBlock(tool: CandidateTool, location: string, apiKey: string): Promise<string> {
  const name = sanitizeInput(location, ECHO_MAX_CHARS);
  if (wordCharCount(name) < NAME_LOOKUP_MIN_WORD_CHARS) return "";
  try {
    const items = (await searchLocations(name, apiKey)).data;
    if (items.length === 0) return "";
    const block = closestMatchesBlock(tool, name, items.slice(0, NAME_CANDIDATES_MAX), items.length > NAME_CANDIDATES_MAX);
    return `\n\n${JSON.stringify(name)} is not an RCN district name.\n${block.join("\n")}`;
  } catch {
    return "";
  }
}

// A district name holding the asked text filters like a district (partial match), so its empty page says nothing about
// the name; the API's did-you-mean list has no such entry only when the name is no district (or a misspelt one).
function isUnknownDistrictName(location: string | undefined, suggestions: readonly unknown[] | undefined): location is string {
  const asked = location?.trim();
  if (!asked || tryResolveCityKey(asked)) return false;
  const norm = (v: string) => stripDiacritics(v.trim().toLowerCase());
  return !(suggestions ?? []).some((s) => typeof s === "string" && norm(s).includes(norm(asked)));
}

async function unknownPlaceNote(
  empty: boolean,
  location: string | undefined,
  teryt: string | undefined,
  suggestions: readonly unknown[] | undefined,
  apiKey: string,
): Promise<string> {
  if (!empty || teryt?.trim() || !isUnknownDistrictName(location, suggestions)) return "";
  return placeCandidatesBlock("search_transactions", location, apiKey);
}

function parcelIdNote(empty: boolean, parcelId: string | undefined): string {
  return empty && parcelId?.trim() ? PARCEL_ID_EMPTY_NOTE : "";
}

// summaryOnly branch shared by search_transactions and search_by_area: one summary call, no rows, no
// error swallowing (an API error should reach the caller rather than read as an empty result).
async function summaryOnlyResponse(
  txParams: TransactionParams,
  hints: { propertyType?: string; landUse?: string[]; mpzpDesignation?: string; [param: string]: unknown },
  apiKey: string,
  location?: string,
) {
  const summary = await getTransactionsSummary(
    { ...txParams, medianWindowMonths: summaryWindowMonths(txParams.dateFrom, new Date(), txParams.dateTo) },
    apiKey,
  );
  const dateFrom = txParams.dateFrom && parseIsoDate(txParams.dateFrom) ? txParams.dateFrom : undefined;
  const dateTo = txParams.dateTo && parseIsoDate(txParams.dateTo) ? txParams.dateTo : undefined;
  const text = formatTransactionSummaryOnly(summary.data, location, dateFrom, dateTo);
  const placeNote = await unknownPlaceNote(summary.data.total === 0, location, txParams.teryt, summary.data.suggestions, apiKey);
  return textResponse(
    text +
    listReplyNotes(text, hints, "") +
    parcelIdNote(summary.data.total === 0, txParams.parcelId) +
    placeNote +
    landUseHint(hints.propertyType, hints.landUse?.join(",")) +
    mpzpWarning(hints.mpzpDesignation) +
    formatCreditFooter(summary.creditInfo),
  );
}

// groupBy=year branch (wins over summaryOnly and rows): one summary call returns the whole series. The
// median window is dropped because the series carries its own n; API range errors propagate unswallowed.
async function yearSeriesResponse(
  txParams: TransactionParams,
  hints: { propertyType?: string; landUse?: string[]; mpzpDesignation?: string; [param: string]: unknown },
  apiKey: string,
  location?: string,
) {
  const summary = await getTransactionsSummary({ ...txParams, medianWindowMonths: undefined, groupBy: "year" }, apiKey);
  const text = formatYearSeries(summary.data, location);
  const placeNote = await unknownPlaceNote(summary.data.total === 0, location, txParams.teryt, summary.data.suggestions, apiKey);
  return textResponse(
    text +
    listReplyNotes(text, hints, "", { dates: false }) +
    parcelIdNote(summary.data.total === 0, txParams.parcelId) +
    placeNote +
    landUseHint(hints.propertyType, hints.landUse?.join(",")) +
    mpzpWarning(hints.mpzpDesignation) +
    formatCreditFooter(summary.creditInfo),
  );
}

export function registerTransactionTools(server: McpServer, apiKey?: string): void {
// ── Tool 1: search_transactions ─────────────────────────────────────

server.tool(
  "search_transactions",
  `Use for what flats, houses, plots, offices and halls sold for in Poland (po ile mieszkania, domy, działki; ceny transakcyjne, transakcje porównawcze). Sold by a developer: marketType="primary".
Find individual Polish real-estate transactions from the national RCN registry (9M+ notarial deeds, not asking prices) by place, property type, price, area, date or street. Returns address, date, price, area, price/m² and property type.
Resolve the place first: list_locations(search=...), then pass its TERYT code as teryt= (exact match). location= takes a city name or a name list_locations flags rcn_district; a guessed name returns no rows.
Neighborhoods (osiedla) are not TERYT districts: pass latitude + longitude (+ radiusKm, default 2) instead of a place. Radius 0.3-0.5 km for a street, 0.5-1 km for a neighborhood, 2-5 km for a city area; the area is a bounding box, so corners extend beyond radiusKm. Take coordinates from the user, never invent them. A point excludes location, teryt, street, buildingNumber and parcelId, and is sorted by date only (pages 1-10).
For an exact boundary pass polygon instead of a place or a point: rows only (no summary), newest first, pages 1-20, costs 5 API tokens. location (as district) and street narrow it; teryt, parcelId, buildingNumber, summaryOnly, groupBy, flood/heritage/landslide filters, sort and order are refused. For the land plots inside a shape (not deeds) pass the same polygon to list_parcels_in_area.
Data note: transaction_date is not recorded for every record.
Permalink: https://cenogram.pl/ceny-transakcyjne?src=${channelSrc()}#v=1&lat=<A>&lng=<B>&z=16&tx=<id> (use row id and coordinates A,B = lat,lng; omit &tx=<id> for area only).
Inline [...] notes flag computed values (summed or converted parcel area, inferred property type, the part of the deed price a price/m² divides), approximated streets and an inferred parcel_id (not from the deed); all else is as recorded in the deed, but building numbers omit any flat part.
Price is always the whole deed's. When it covers another unit and is not split, price/m² is absent: do not divide it.
${sheetRecipe()}`,
  {
    location: z.string().optional().describe(
      "City (e.g. 'Warszawa') or RCN district (e.g. 'Mokotów', 'Kraków-Podgórze'); 'Warszawa', 'Kraków', 'Łódź' expand to all sub-districts.",
    ),
    teryt: z.string().min(1).optional().describe(
      "TERYT code(s), comma-separated, max 10: 2-digit (voivodeship), 4 (county), 6 (municipality) or a precinct code (e.g. '321705_2.0054').",
    ),
    propertyType: z.enum(["land", "building", "developed_land", "unit"]).optional()
      .describe(PROPERTY_TYPE_DESCRIPTION),
    marketType: marketTypeParam,
    unitFunction: unitFunctionParam,
    buildingType: buildingTypeParam,
    ownershipType: ownershipTypeParam,
    mpzpDesignation: mpzpDesignationParam,
    transactionType: transactionTypeParam,
    rooms: roomsParam,
    floor: floorParam,
    floodRisk: floodRiskParam,
    heritageStatus: heritageStatusParam,
    landslideRisk: landslideRiskParam,
    minPrice: z.number().optional().describe("Minimum price in PLN"),
    maxPrice: z.number().optional().describe("Maximum price in PLN"),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateFrom must be YYYY-MM-DD").optional().describe("Start date (YYYY-MM-DD)"),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateTo must be YYYY-MM-DD").optional().describe("End date (YYYY-MM-DD)"),
    street: z.string().optional().describe("Street name (partial match). Give the NOMINATIVE ('Karmelickiej' misses 'Karmelicka'); with buildingNumber, case and diacritics are ignored."),
    buildingNumber: z.string().optional().describe("Building number (e.g. '12A'). Needs location or street; with street, both on one address. An empty page may list nearby numbers."),
    parcelId: z.string().optional().describe("Exact parcel ID, copied from a search result's parcel_id field (e.g. '146518_8.0108.27'); '-' may replace '/'."),
    latitude: z.number().min(49).max(55).optional()
      .describe("Latitude of the search point; pair with longitude. Replaces the place filters."),
    longitude: z.number().min(14).max(25).optional()
      .describe("Longitude of the search point; pair with latitude."),
    radiusKm: z.number().min(0.1).max(50).optional()
      .describe("Search radius in km around the point (default 2)."),
    polygon: polygonGeometry.optional()
      .describe("GeoJSON Polygon: [longitude, latitude] pairs, first and last point identical, max 500 vertices total. Replaces the point; of the place filters only location and street apply."),
    minArea: z.number().optional().describe("Minimum area in m²"),
    maxArea: z.number().optional().describe("Maximum area in m²"),
    landUse: landUseParam,
    buildingStoreys: buildingStoreysParam,
    minFootprintArea: minFootprintAreaParam,
    maxFootprintArea: maxFootprintAreaParam,
    excludeFractionalShares: excludeFractionalSharesParam,
    limit: z.number().min(1).max(50).default(10)
      .describe("Number of results."),
    // No schema default: a given sort/order must be told apart from an omitted one (polygon mode refuses a given one).
    sort: z.enum(["price", "date", "area", "pricePerM2", "district", "rooms", "floor"]).optional()
      .describe("Sort by field, default date; a point is sorted by date only, a polygon takes no sort."),
    order: z.enum(["asc", "desc"]).optional()
      .describe("Sort order, default desc; a polygon takes no order."),
    page: z.number().min(1).default(1).optional()
      .describe("Page number; a point serves pages 1-10, a polygon 1-20."),
    format: formatParam,
    summaryOnly: z.boolean().optional().describe(SUMMARY_ONLY_DESCRIPTION),
    groupBy: z.enum(["year"]).optional().describe(GROUP_BY_DESCRIPTION),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Search Real Estate Transactions" },
  async (params) =>
    withErrorHandling("search_transactions", apiKey, async () => {
      const modeRefusal = params.polygon !== undefined ? polygonModeError(params) : pointModeError(params);
      if (modeRefusal) return errorResponse(modeRefusal);
      // parcelId and street narrow the search on their own, so a blank location beside them stays tolerated.
      const blank = blankLocationError(params.location, params.teryt, params.polygon, params.latitude, params.longitude, params.parcelId, params.street);
      if (blank) return errorResponse(blank);
      // Trimmed only after the blank guard, so a blank-only name still reads as an input error.
      const location = params.location?.trim() || undefined;
      requireApiKey(apiKey);

      if (params.polygon !== undefined) {
        const pageSize = params.limit;
        const { data, creditInfo } = await searchByPolygon({
          polygon: params.polygon as { type: "Polygon"; coordinates: number[][][] },
          ...spatialFilters(params),
          district: location,
          street: params.street,
          limit: pageSize,
          page: params.page,
        }, apiKey);
        const unavailable = polygonPageUnavailable(data, params.page, pageSize);
        if (unavailable) return errorResponse(unavailable + formatCreditFooter(creditInfo));
        const paging = params.page
          ? { page: params.page, pageSize, maxPage: POLYGON_MAX_PAGE, total: data.total, costNote: POLYGON_PAGE_COST_NOTE }
          : undefined;
        const rows = spatialToTransactionsResponse(data, paging && { page: paging.page, size: pageSize });
        const list = formatTransactionList(rows, null, location, paging, params.format);
        // With a page the paging line already says whether rows remain.
        const rowNotes = transactionTypeNote(params.transactionType) + POLYGON_NO_SUMMARY_NOTE + (paging ? "" : polygonMoreRowsNote(rows.data.length, data.total))
          + polygonPeriodNote(params, rows.data.map((r) => r.transaction_date));
        return textResponse(list + listReplyNotes(list, params, rowNotes) + landUseHint(params.propertyType, params.landUse?.join(",")) + mpzpWarning(params.mpzpDesignation) + formatCreditFooter(creditInfo));
      }

      const bbox = pointModeBbox(params);

      if (params.teryt) {
        const codes = params.teryt.split(",").map((c) => c.trim());
        if (codes.length > MAX_TERYT_CODES) {
          return textResponse(`Too many TERYT codes (max ${MAX_TERYT_CODES}). Narrow your selection.`);
        }
        const invalid = codes.filter((c) => !TERYT_RE.test(c));
        if (invalid.length > 0) {
          return textResponse(
            `Invalid TERYT code(s): ${invalid.map((c) => `'${sanitizeInput(c)}'`).join(", ")}. ` +
            "Valid formats: 2-digit (voivodeship), 4-digit (county), 6-digit (municipality), " +
            "or precinct (e.g. '321705_2.0054'). Use list_locations to find codes.",
          );
        }
      }

      const txParams = {
        district: location,
        teryt: params.teryt,
        bbox,
        propertyType: mapPropertyType(params.propertyType),
        marketType: mapMarketType(params.marketType),
        unitFunction: mapUnitFunction(params.unitFunction),
        ownershipType: mapOwnershipTypes(params.ownershipType),
        buildingType: mapBuildingType(params.buildingType),
        mpzpDesignation: params.mpzpDesignation,
        transactionType: mapTransactionTypes(params.transactionType),
        rooms: params.rooms?.join(","),
        floor: params.floor?.join(","),
        floodRisk: params.floodRisk?.join(","),
        heritageStatus: params.heritageStatus?.join(","),
        landslideRisk: params.landslideRisk?.join(","),
        minPrice: params.minPrice,
        maxPrice: params.maxPrice,
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
        street: params.street,
        buildingNumber: params.buildingNumber,
        parcelId: params.parcelId,
        minArea: params.minArea,
        maxArea: params.maxArea,
        landUse: params.landUse?.join(","),
        buildingStoreys: params.buildingStoreys?.join(","),
        minFootprintArea: params.minFootprintArea,
        maxFootprintArea: params.maxFootprintArea,
        excludeFractionalShares: params.excludeFractionalShares,
        // Default the summary median to a 24-month window UNLESS the caller set their own dateFrom
        // (then their window governs). The rows endpoint ignores this param.
        medianWindowMonths: params.dateFrom ? undefined : 24,
        limit: params.limit,
        sort: params.sort ?? "date",
        order: params.order ?? "desc",
        page: params.page,
      };
      // The empty-result echo lists the radius actually searched, including the default.
      const echoed = bbox === undefined ? params : { ...params, radiusKm: params.radiusKm ?? POINT_DEFAULT_RADIUS_KM };
      if (params.groupBy) return yearSeriesResponse(txParams, echoed, apiKey, location);
      if (params.summaryOnly) return summaryOnlyResponse(txParams, echoed, apiKey, location);
      const [txResult, summaryOutcome] = await Promise.all([
        getTransactions(txParams, apiKey),
        settleSummary(getTransactionsSummary(txParams, apiKey)),
      ]);
      const note = summaryNote(summaryOutcome, "search_transactions", "limit and pagination");
      // Page navigation is a point-mode feature (place mode never had it); the exact total comes from the summary count.
      const pagination = txResult.data.pagination;
      const paging = bbox !== undefined && params.page
        ? {
            page: params.page,
            pageSize: params.limit,
            maxPage: AREA_MAX_PAGE,
            total: summaryOutcome.failed ? pagination.total : summaryOutcome.summary.total,
            estimated: summaryOutcome.failed && pagination.estimated === true,
            costNote: AREA_PAGE_COST_NOTE,
          }
        : undefined;
      const list = formatTransactionList(txResult.data, summaryOutcome.failed ? null : summaryOutcome.summary, location, paging, params.format, txParams.dateTo);
      const rowNotes = transactionTypeNote(params.transactionType) + fractionalShareNote(txResult.data.data, params.sort);
      const emptyPage = txResult.data.data.length === 0 && pagination.total === 0;
      const placeNote = await unknownPlaceNote(emptyPage, location, params.teryt, txResult.data.suggestions, apiKey);
      return textResponse(note + list + listReplyNotes(list, echoed, rowNotes) + parcelIdNote(emptyPage, params.parcelId) + placeNote + landUseHint(params.propertyType, params.landUse?.join(",")) + mpzpWarning(params.mpzpDesignation) + (bbox === undefined ? "" : BBOX_NOTE) + listAndSummaryFooter(txResult.creditInfo, summaryOutcome));
    }),
);

// ── Tool 2: get_price_statistics ────────────────────────────────────

server.tool(
  "get_price_statistics",
  `Price per m² statistics for residential apartments by location; for other property types use search_transactions.
Default window: last 24 months (same as the search_transactions median); period="all" for full history. The response states the period used. period is fast; own dateFrom/dateTo are computed on request for all of Poland (a few seconds; location/teryt does not shorten it), so use them only for a range the user asks for. Notarial-deed prices, not asking prices; coverage varies by county (some have data gaps of 5+ years).`,
  {
    location: z.string().optional().describe(
      "Location name; 'Warszawa'/'Kraków'/'Łódź' expand to all sub-districts, other names use case-insensitive partial match (e.g. 'Wrocł' matches 'Wrocław'). Omit for all Poland.",
    ),
    period: z.enum(["24m", "all"]).optional().describe(
      'Window: "24m" (default) = last 24 months, "all" = full history. Ignored when dateFrom or dateTo is set.',
    ),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateFrom must be YYYY-MM-DD").optional().describe(
      "Custom window start, YYYY-MM-DD; slower than period. Overrides period.",
    ),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateTo must be YYYY-MM-DD").optional().describe(
      "Custom window end, YYYY-MM-DD, inclusive (default today); slower than period. Overrides period.",
    ),
    teryt: z.string().optional().describe(
      "TERYT: 4 digits = county (1465 = Warszawa), 6 = Warszawa district (146505 = Mokotów). A gmina code is an error, unlike get_price_spread (narrows to county): pass the county. Wins over location.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Price per m² Statistics" },
  async (params) =>
    withErrorHandling("get_price_statistics", apiKey, async () => {
      requireApiKey(apiKey);
      const blank = blankLocationError(params.location, params.teryt);
      if (blank) return errorResponse(blank);
      const period = resolvePriceStatsPeriod(params);
      const teryt = params.teryt?.trim() || undefined;
      let priceRows;
      try {
        priceRows = await getPricePerM2(apiKey, { dateFrom: period.dateFrom, dateTo: period.dateTo, teryt });
      } catch (error) {
        // 503 + Retry-After: a retry will succeed.
        if (error instanceof ApiHttpError && error.status === 503 && error.retryAfterSeconds !== undefined) {
          return textResponse(
            `Figures for this period are being prepared right now. Repeat the same call in about ${error.retryAfterSeconds} s.`,
          );
        }
        throw error;
      }
      const { data: allRows, creditInfo } = priceRows;
      let rows = allRows;
      let placeNote = "";
      // With a teryt the API has already narrowed the rows, so the name filters below do not run.
      if (!teryt && params.location) {
        // City keys (Warszawa/Kraków/Łódź) resolve from the static
        // sub-district map — skip the /api/districts fetch. getPricePerM2 still runs.
        const city = tryResolveCityKey(params.location);
        if (city) {
          const allowed = new Set(city);
          rows = rows.filter((r) => allowed.has(r.district));
        } else {
          const { data: allDistricts } = await getDistricts(apiKey);
          const resolved = resolveDistrict(params.location, allDistricts);
          const isCityExpansion = resolved.length > 1;
          if (isCityExpansion) {
            const allowed = new Set(resolved);
            rows = rows.filter((r) => allowed.has(r.district));
          } else {
            rows = rows.filter((r) =>
              filterByLocation(params.location!, [r.district]).length > 0,
            );
          }
          // Empty rows for a known district only mean no samples; candidates are for a name no district carries.
          if (rows.length === 0 && filterByLocation(params.location, allDistricts).length === 0) {
            placeNote = await placeCandidatesBlock("get_price_statistics", params.location, apiKey);
          }
        }
      }
      return textResponse(formatPriceStats(rows, teryt ? undefined : params.location, period, teryt) + placeNote + formatCreditFooter(creditInfo));
    }),
);

// ── Tool 3: get_price_distribution ──────────────────────────────────

server.tool(
  "get_price_distribution",
  `Histogram of transactions per price range, for all of Poland or one area (location or teryt) - use it for the price structure of a market. For apartment price per m² in a place use get_price_statistics.`,
  {
    bins: z.number().min(5).max(50).default(20)
      .describe("Number of price bins (5-50, default 20)"),
    maxPrice: z.number().default(3_000_000)
      .describe("Maximum price to include (default 3,000,000 PLN)"),
    location: z.string().optional().describe(
      "County or city name ('Kraków'), a Warszawa district ('Mokotów') or a gmina name; a delegatura name ('Kraków-Podgórze') resolves to its county; an osiedle 404s - use teryt from list_locations. This OR teryt; teryt wins.",
    ),
    teryt: z.string().optional().describe(
      "TERYT code, voivodeship to precinct (14 = Mazowieckie, 1261 = Kraków, 146510 = Śródmieście); up to 10 comma-separated.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Price Distribution Histogram" },
  async (params) =>
    withErrorHandling("get_price_distribution", apiKey, async () => {
      requireApiKey(apiKey);
      const blank = blankLocationError(params.location, params.teryt);
      if (blank) return errorResponse(blank);
      const area = { location: params.location, teryt: params.teryt };
      const { data: bins, creditInfo } = await withLocationErrors("get_price_distribution", { location: params.location }, () =>
        getPriceHistogram(params.bins, params.maxPrice, area, apiKey));
      return textResponse(formatHistogram(bins) + histogramScopeNote(params.bins, params.maxPrice, {
        location: echoValue(area.location) ?? undefined,
        teryt: echoValue(area.teryt) ?? undefined,
      }) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool 4: search_by_area ──────────────────────────────────────────

server.tool(
  "search_by_area",
  `Find transactions within a radius of a point - the tool for neighborhoods/osiedla (not TERYT districts) and street-level searches. Returns TRANSACTIONS (deeds and prices), despite the name; for the land plots themselves in an area use list_parcels_in_area.
Radius: 0.3-0.5 km for a street, 0.5-1 km for a neighborhood, 2-5 km for a city area; the area is a bounding box around the radius, so corners extend beyond radiusKm. Take coordinates from the user, never invent them. minArea/maxArea work for every propertyType. Costs 3 API tokens (1 with summaryOnly).
Filters drop rows lacking the value unless 'unknown' is listed.
Permalink: https://cenogram.pl/ceny-transakcyjne?src=${channelSrc()}#v=1&lat=<A>&lng=<B>&z=16&tx=<id> (use row id and coordinates A,B = lat,lng; omit &tx=<id> for area only).`,
  {
    latitude: z.number().min(49).max(55)
      .describe("Latitude."),
    longitude: z.number().min(14).max(25)
      .describe("Longitude."),
    radiusKm: z.number().min(0.1).max(50).default(2)
      .describe("Search radius in km."),
    propertyType: z.enum(["land", "building", "developed_land", "unit"]).optional()
      .describe(PROPERTY_TYPE_DESCRIPTION),
    marketType: marketTypeBriefParam,
    unitFunction: unitFunctionBriefParam,
    buildingType: buildingTypeBriefParam,
    ownershipType: ownershipTypeBriefParam,
    mpzpDesignation: mpzpDesignationBriefParam,
    minPrice: z.number().optional().describe("Minimum price in PLN"),
    maxPrice: z.number().optional().describe("Maximum price in PLN"),
    minArea: z.number().optional()
      .describe("Minimum area in m² (usable area for units, parcel area for land)"),
    maxArea: z.number().optional()
      .describe("Maximum area in m²"),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateFrom must be YYYY-MM-DD").optional().describe("Start date (YYYY-MM-DD)"),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "dateTo must be YYYY-MM-DD").optional().describe("End date (YYYY-MM-DD)"),
    transactionType: transactionTypeBriefParam,
    rooms: roomsBriefParam,
    floor: floorBriefParam,
    floodRisk: floodRiskBriefParam,
    heritageStatus: heritageStatusBriefParam,
    landslideRisk: landslideRiskBriefParam,
    landUse: landUseBriefParam,
    buildingStoreys: buildingStoreysBriefParam,
    minFootprintArea: minFootprintAreaBriefParam,
    maxFootprintArea: maxFootprintAreaBriefParam,
    excludeFractionalShares: excludeFractionalSharesBriefParam,
    limit: z.number().min(1).max(50).default(20)
      .describe("Number of results."),
    page: pageParam(AREA_MAX_PAGE),
    format: formatParam,
    summaryOnly: z.boolean().optional().describe(SUMMARY_ONLY_DESCRIPTION),
    groupBy: z.enum(["year"]).optional().describe(GROUP_BY_DESCRIPTION),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Search Transactions by Radius" },
  async (params) =>
    withErrorHandling("search_by_area", apiKey, async () => {
      requireApiKey(apiKey);
      const bbox = radiusKmToBbox(params.latitude, params.longitude, params.radiusKm);
      const txParams = {
        bbox: bbox.join(","),
        propertyType: mapPropertyType(params.propertyType),
        marketType: mapMarketType(params.marketType),
        unitFunction: mapUnitFunction(params.unitFunction),
        ownershipType: mapOwnershipTypes(params.ownershipType),
        buildingType: mapBuildingType(params.buildingType),
        mpzpDesignation: params.mpzpDesignation,
        transactionType: mapTransactionTypes(params.transactionType),
        rooms: params.rooms?.join(","),
        floor: params.floor?.join(","),
        floodRisk: params.floodRisk?.join(","),
        heritageStatus: params.heritageStatus?.join(","),
        landslideRisk: params.landslideRisk?.join(","),
        minPrice: params.minPrice,
        maxPrice: params.maxPrice,
        minArea: params.minArea,
        maxArea: params.maxArea,
        landUse: params.landUse?.join(","),
        buildingStoreys: params.buildingStoreys?.join(","),
        minFootprintArea: params.minFootprintArea,
        maxFootprintArea: params.maxFootprintArea,
        dateFrom: params.dateFrom,
        dateTo: params.dateTo,
        excludeFractionalShares: params.excludeFractionalShares,
        // Default the summary median to a 24-month window UNLESS the caller set their own dateFrom.
        medianWindowMonths: params.dateFrom ? undefined : 24,
        limit: params.limit,
        sort: "date",
        order: "desc" as const,
      };
      if (params.groupBy) return yearSeriesResponse(txParams, params, apiKey);
      if (params.summaryOnly) return summaryOnlyResponse(txParams, params, apiKey);
      const rowParams = params.page ? { ...txParams, limit: PAGE_SIZE, page: params.page } : txParams;
      const [txResult, summaryOutcome] = await Promise.all([
        getTransactions(rowParams, apiKey),
        settleSummary(getTransactionsSummary(txParams, apiKey)),
      ]);
      const note = summaryNote(summaryOutcome, "search_by_area", params.page ? "page" : "limit");
      // Exact total comes from the summary count; without it the rows' own (possibly estimated) total stands in.
      const pagination = txResult.data.pagination;
      const paging = params.page
        ? {
            page: params.page,
            pageSize: PAGE_SIZE,
            maxPage: AREA_MAX_PAGE,
            total: summaryOutcome.failed ? pagination.total : summaryOutcome.summary.total,
            estimated: summaryOutcome.failed && pagination.estimated === true,
            costNote: AREA_PAGE_COST_NOTE,
          }
        : undefined;
      const list = formatTransactionList(txResult.data, summaryOutcome.failed ? null : summaryOutcome.summary, undefined, paging, params.format, txParams.dateTo);
      return textResponse(note + list + listReplyNotes(list, params, transactionTypeNote(params.transactionType)) + landUseHint(params.propertyType, params.landUse?.join(",")) + mpzpWarning(params.mpzpDesignation) + BBOX_NOTE + listAndSummaryFooter(txResult.creditInfo, summaryOutcome));
    }),
);

// ── Tool 5: get_market_overview ─────────────────────────────────────

server.tool(
  "get_market_overview",
  `Start here for the shape of the whole Polish transaction database (not one place; for a place use get_price_statistics or search_transactions): total count, date range, breakdown by property and market type, top locations, price statistics. marketType and transaction_date are not recorded for every record.`,
  {},
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "Market Overview" },
  async () =>
    withErrorHandling("get_market_overview", apiKey, async () => {
      requireApiKey(apiKey);
      const { data: stats, creditInfo } = await getStats(apiKey);
      return textResponse(formatMarketOverview(stats) + formatCreditFooter(creditInfo));
    }),
);
}
