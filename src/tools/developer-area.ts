// Tools behind the experimental flag: developer investments, primary-market sales in a radius and the area report.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiHttpError, getDeveloperInvestments, getDeveloperInvestmentUnit, getDeveloperInvestmentUnits, getPrimaryMarketInArea } from "../api-client.js";
import { formatCreditFooter } from "../credit-footer.js";
import { withLocationErrors } from "../location-errors.js";
import { areaReportErrorText, areaReportInputError, formatAreaReport, formatAreaReportPending, getAreaReport, isAreaReportFailure, isAreaReportPending, isInsufficientData } from "../area-report.js";
import { formatDeveloperInvestments, formatDeveloperInvestmentUnit, formatDeveloperInvestmentUnits, formatPrimaryMarketInArea } from "../formatters.js";
import { textResponse, errorResponse, blankLocationError, requireApiKey, HandledToolFailure, withErrorHandling, wordCharCount } from "./shared.js";
import { polygonGeometry } from "./params.js";

export function registerDeveloperAreaTools(server: McpServer, apiKey?: string): void {
// ── Tool: list_developer_investments ────────────────────────────────
// Collection over an area. The route can be switched off, so the handler turns that 503 into a plain
// message (as get_permits_in_area does). Pre-flight checks mirror the service's own 400s: keep in sync.

const DEVELOPER_INVESTMENTS_DISABLED_MESSAGE =
  "Developer investments are temporarily unavailable — this feature is briefly switched off. No credit was charged; please try again later.";

const DEVELOPER_INVESTMENTS_TIMEOUT_MESSAGE =
  "The area was too large to answer in time. Narrow it: a smaller radiusKm, a street, or a finer teryt (a municipality instead of a county), then retry.";

const DEVELOPER_RADIUS_MESSAGE =
  "radiusKm must be between 0.1 and 5 km. For a wider area use teryt or location, or make several calls with neighbouring centre points.";

// One code: county (4 digits), municipality or Warsaw district (6-7 digits).
const DEVELOPER_TERYT_RE = /^(\d{4}|\d{6,7})$/;

// Units of ONE investment: a different read on the same tool, so the area is not needed. Limits mirror the service's own 400s.
const DEVELOPER_AREA_LIMIT_MAX = 50;
const DEVELOPER_UNITS_TIMEOUT_MESSAGE =
  "The unit list took too long to answer. Retry with a smaller limit (for example limit=25) or the same page again.";
const DEVELOPER_UNITS_NOT_FOUND_MESSAGE =
  "Not found: no listed investment has this investmentId, or the unitId belongs to another investment. Take investmentId from an area answer of list_developer_investments and unitId from the unit list of the same investment, unchanged.";

interface DeveloperUnitsInput {
  units?: boolean; unitId?: string; investmentId?: number; page?: number; limit?: number; cursor?: string;
}

// null = the call is allowed. Every refusal names the fix with a ready call.
function developerUnitsInputError(p: DeveloperUnitsInput): string | null {
  const units = p.units === true;
  const unit = p.unitId !== undefined;
  if (units && unit) {
    return "Pick one: units=true lists the units of an investment, unitId reads the price history of one unit. Example: list_developer_investments(investmentId=41, units=true).";
  }
  if (units && p.investmentId === undefined) {
    return "units=true needs investmentId: the units of ONE investment, taken from an area answer. Example: list_developer_investments(investmentId=41, units=true).";
  }
  if (unit && p.investmentId === undefined) {
    return 'unitId needs investmentId of the same investment. Example: list_developer_investments(investmentId=41, unitId="<unit_id from the unit list>").';
  }
  if ((units || unit) && p.cursor !== undefined) {
    return "cursor pages the investment list. The unit list is paged with page=2, 3, ...: drop cursor. Example: list_developer_investments(investmentId=41, units=true, page=2).";
  }
  if (!units && p.page !== undefined) {
    return "page is for the unit list: add units=true with investmentId. The investment list is paged with cursor. Example: list_developer_investments(investmentId=41, units=true, page=2).";
  }
  if (!units && p.limit !== undefined && p.limit > DEVELOPER_AREA_LIMIT_MAX) {
    return `limit above ${DEVELOPER_AREA_LIMIT_MAX} is only for the unit list (up to 100): add units=true with investmentId. The investment list takes at most ${DEVELOPER_AREA_LIMIT_MAX}. Example: list_developer_investments(investmentId=41, units=true, limit=100).`;
  }
  return null;
}

// The area inputs have no meaning for one investment: say they were left out instead of silently dropping them.
function ignoredAreaNote(p: { teryt?: string; location?: string; street?: string; lat?: number; lng?: number; radiusKm?: number }): string {
  const given = (["teryt", "location", "street", "lat", "lng", "radiusKm"] as const).filter((k) => {
    const v = p[k];
    return typeof v === "string" ? v.trim() !== "" : v !== undefined;
  });
  return given.length === 0 ? "" : `Note: ${given.join(", ")} ignored - the units of one investment are read by investmentId alone.\n\n`;
}

async function readInvestmentUnits(p: DeveloperUnitsInput & { investmentId?: number; teryt?: string; location?: string; street?: string; lat?: number; lng?: number; radiusKm?: number }) {
  const investmentId = p.investmentId!;
  const note = ignoredAreaNote(p);
  try {
    if (p.unitId !== undefined) {
      const { data, creditInfo } = await getDeveloperInvestmentUnit({ investmentId, unitId: p.unitId }, apiKey);
      return textResponse(note + formatDeveloperInvestmentUnit(data) + formatCreditFooter(creditInfo));
    }
    const { data, creditInfo } = await getDeveloperInvestmentUnits({ investmentId, page: p.page, limit: p.limit }, apiKey);
    return textResponse(note + formatDeveloperInvestmentUnits(data) + formatCreditFooter(creditInfo));
  } catch (error) {
    if (error instanceof ApiHttpError && error.status === 503 && error.mode === "developer-investments-disabled") {
      return { content: [{ type: "text" as const, text: DEVELOPER_INVESTMENTS_DISABLED_MESSAGE }], isError: true };
    }
    if (error instanceof ApiHttpError && error.status === 404) {
      return { content: [{ type: "text" as const, text: DEVELOPER_UNITS_NOT_FOUND_MESSAGE }], isError: true };
    }
    if (error instanceof ApiHttpError && error.status === 504) {
      return { content: [{ type: "text" as const, text: DEVELOPER_UNITS_TIMEOUT_MESSAGE }], isError: true };
    }
    throw error;
  }
}

server.tool(
  "list_developer_investments",
  `Beta: developers' investments with a current price list in an area, with partial coverage (only price lists matched to an address); at times briefly "temporarily unavailable".
Asking prices from the price lists developers publish by law, NOT transaction prices. Returns a summary over ALL matched investments (investments, units on offer, median PLN/m² and its 30/90-day change, unit mix, price range; none below three investments) plus a cursor-paged list (name, brand, company, address, page link when the investment has one, units, PLN/m² median, range and 30/90-day change, unit mix by floor area, first price list and last seen).
ONE area: teryt (county, municipality or Warsaw district; codes from list_locations) or location (name; ambiguous → candidates), optional street; or lat + lng + radiusKm (0.1-5, default 2; nearest first, else most units first).
Units of ONE investment on demand: investmentId + units=true (paged: page=1,2,… until pagination.pages, limit≤100, 10 tokens per page); a unit's full price history: investmentId + unitId (2 tokens).
Natural persons and partnerships are never listed (counted as unnamed). Entries may carry no name, brand or company: their developer is not identified here. Count them and say how many; never infer the developer from the street. A short or empty list never proves nothing is being built (permits: get_permits_in_area; deeds: search_transactions with latitude, longitude, radiusKm). Cost: 10 API tokens per call, also when empty.`,
  {
    teryt: z.string().max(20).optional().describe(
      "One TERYT code: 4 digits county, 6-7 digits municipality or Warsaw district. Wins over location.",
    ),
    location: z.string().max(200).optional().describe("City, county, municipality or district name. This OR teryt."),
    street: z.string().max(100).optional().describe("Narrows teryt/location to this street."),
    lat: z.number().min(49).max(55).optional().describe("Circle centre latitude (WGS84, Poland); never guessed. Needs lng."),
    lng: z.number().min(14).max(25).optional().describe("Circle centre longitude (WGS84, Poland); never guessed. Needs lat."),
    radiusKm: z.number().min(0.1, DEVELOPER_RADIUS_MESSAGE).max(5, DEVELOPER_RADIUS_MESSAGE).optional().describe(
      "Radius in km, 0.1-5 (default 2); with lat and lng.",
    ),
    investmentId: z.number().int().min(1).max(9_999_999_999).optional().describe(
      "investment_id from an earlier answer; narrows the list, not the summary. Required with units or unitId.",
    ),
    limit: z.number().int().min(1).max(100).optional().describe(
      "Investments per page, 1-50 (default 20); with units=true units per page, 1-100 (default 50).",
    ),
    cursor: z.string().min(1).max(200).optional().describe(
      "Cursor from the previous answer, unchanged; same area and investmentId.",
    ),
    units: z.boolean().optional().describe(
      "true with investmentId: the units of that ONE investment, paged by page and limit. Needs no area.",
    ),
    unitId: z.string().min(1).max(400).optional().describe(
      "unit_id from the unit list, unchanged, with investmentId: that unit's full asking-price history.",
    ),
    page: z.number().int().min(1).max(9_999_999).optional().describe(
      "Page of the unit list from 1 (with units=true); read pages up to pagination.pages.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] Developer Investments in an Area" },
  async (params) =>
    withErrorHandling("list_developer_investments", apiKey, async () => {
      requireApiKey(apiKey);
      const unitId = params.unitId?.trim() || undefined;
      const unitsRefusal = developerUnitsInputError({ ...params, unitId });
      if (unitsRefusal) return errorResponse(unitsRefusal);
      if (params.units === true || unitId !== undefined) return readInvestmentUnits({ ...params, unitId });

      const blank = blankLocationError(params.location, params.teryt, params.lat, params.lng);
      if (blank) return errorResponse(blank);

      const teryt = params.teryt?.trim() || undefined;
      const location = params.location?.trim() || undefined;
      const street = params.street?.trim() || undefined;
      const named = teryt !== undefined || location !== undefined;
      const point = params.lat != null || params.lng != null;

      if (named && point) {
        return textResponse("Pick one area input: teryt/location, or lat+lng(+radiusKm). Passing both is refused.");
      }
      if (!named && !point) {
        return textResponse(
          'Name the area first: pass teryt, location, or lat+lng (with radiusKm). Example: list_developer_investments(location="Kraków").',
        );
      }
      if (named) {
        if (params.radiusKm != null) {
          return textResponse("radiusKm applies to a circle: drop it for teryt/location, or pass lat+lng instead.");
        }
        if (teryt !== undefined && !DEVELOPER_TERYT_RE.test(teryt)) {
          return textResponse(
            "teryt must be ONE code: 4 digits (county) or 6-7 digits (municipality or Warsaw district); no lists and no voivodeship codes. Look codes up with list_locations.",
          );
        }
        if (street !== undefined && wordCharCount(street) === 0) {
          return textResponse("street needs at least one letter or digit.");
        }
      } else {
        if (params.lat == null || params.lng == null) {
          return textResponse("lat and lng must be given together — a circle needs a centre.");
        }
        if (street !== undefined) {
          return textResponse("street narrows a teryt/location area; with lat+lng use a smaller radiusKm instead.");
        }
      }

      try {
        const { data, creditInfo } = await withLocationErrors("list_developer_investments", { location }, () => getDeveloperInvestments(
          {
            teryt,
            location,
            street,
            lat: params.lat,
            lng: params.lng,
            radiusKm: params.radiusKm,
            investmentId: params.investmentId,
            limit: params.limit,
            cursor: params.cursor,
          },
          apiKey,
        ));
        return textResponse(formatDeveloperInvestments(data, { continued: Boolean(params.cursor) }) + formatCreditFooter(creditInfo));
      } catch (error) {
        // Feature-off 503: plain message, not reported to error tracking. Other 503s take the normal path.
        if (error instanceof ApiHttpError && error.status === 503 && error.mode === "developer-investments-disabled") {
          return { content: [{ type: "text" as const, text: DEVELOPER_INVESTMENTS_DISABLED_MESSAGE }], isError: true };
        }
        if (error instanceof ApiHttpError && error.status === 504) {
          return { content: [{ type: "text" as const, text: DEVELOPER_INVESTMENTS_TIMEOUT_MESSAGE }], isError: true };
        }
        throw error;
      }
    }),
);

// ── Tool: get_primary_market_in_area ────────────────────────────────
// Collection over a circle; the route can be unavailable, so its 503 becomes a plain message that gives no reason.
// The schema bounds mirror the service's own 400s: keep in sync.

const PRIMARY_MARKET_DISABLED_MESSAGE =
  "Primary-market sales within a radius are temporarily unavailable. No credit was charged; please try again later.";

const PRIMARY_MARKET_TIMEOUT_MESSAGE =
  "The area was too large to answer in time. Narrow it: a smaller radiusKm or fewer months, then retry. No credit was charged.";

const PRIMARY_MARKET_RADIUS_MESSAGE =
  "radiusKm must be between 0.1 and 3 km. For a wider area, make several calls with neighbouring centre points.";

const PRIMARY_MARKET_WINDOW_MESSAGE =
  "months must be a whole number between 3 and 24: the length of one window (the previous window has the same length).";

server.tool(
  "get_primary_market_in_area",
  `Beta: registered primary-market sales deeds of residential units within a radius of a point over the last 3-24 months, set against the previous window of the same length and grouped by parcel into projects - only deeds the register marked as primary market, which is not the whole market; at times briefly "temporarily unavailable".
Counts are DEEDS (one deed can cover several units), not units sold and not unsold supply or asking prices; for apartments on offer use list_developer_investments, for individual deeds search_transactions with latitude, longitude, radiusKm. Deeds the register left unmarked (neither primary nor secondary) are counted separately: read that count next to the primary one, because a low primary count can mean missing marks, not missing sales. A development on several parcels shows as several projects; primary deeds outside the listed projects are counted as "other". A median PLN/m² is shown only when enough deeds carry a market price.
The register lags by months, so the latest months are under-counted: the answer gives the newest deed date per county and the date the data is current as of. 0 deeds held in the circle = no data for the area, not no sales; a short or empty result proves nothing. radiusKm is 0.1-3 (default 2), months 3-24 (default 12).
Coordinates: for a parcel use resolve_parcel (or resolve_parcel(prefix)); for a street list_parcels_in_area(location, street) and a returned row's centre point; otherwise from the user - never guess them.
Cost: 5 API tokens per call, also for an empty result; refunded when the call fails. Can be switched off for maintenance ("temporarily unavailable").`,
  {
    // Bounds are the Poland bbox, same as get_permits_in_area: a point outside it only buys a round-trip.
    lat: z.number().min(49).max(55).describe(
      "Circle centre latitude (WGS84, Poland); never guessed.",
    ),
    lng: z.number().min(14).max(25).describe(
      "Circle centre longitude (WGS84, Poland); never guessed.",
    ),
    // Custom messages: the default zod text would not tell the caller what to do instead.
    radiusKm: z.number().min(0.1, PRIMARY_MARKET_RADIUS_MESSAGE).max(3, PRIMARY_MARKET_RADIUS_MESSAGE).optional().describe(
      "Radius in km, 0.1-3 (default 2).",
    ),
    months: z.number().int(PRIMARY_MARKET_WINDOW_MESSAGE).min(3, PRIMARY_MARKET_WINDOW_MESSAGE).max(24, PRIMARY_MARKET_WINDOW_MESSAGE).optional().describe(
      "Length of one window in months, 3-24 (default 12); the previous window has the same length.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] Primary-Market Sales in an Area" },
  async (params) =>
    withErrorHandling("get_primary_market_in_area", apiKey, async () => {
      requireApiKey(apiKey);
      try {
        const { data, creditInfo } = await getPrimaryMarketInArea(
          { lat: params.lat, lng: params.lng, radiusKm: params.radiusKm, months: params.months },
          apiKey,
        );
        return textResponse(formatPrimaryMarketInArea(data) + formatCreditFooter(creditInfo));
      } catch (error) {
        // Unavailable 503: plain message, not reported to error tracking. Other 503s take the normal path.
        if (error instanceof ApiHttpError && error.status === 503 && error.mode === "area-disabled") {
          return { content: [{ type: "text" as const, text: PRIMARY_MARKET_DISABLED_MESSAGE }], isError: true };
        }
        if (error instanceof ApiHttpError && error.status === 504) {
          return { content: [{ type: "text" as const, text: PRIMARY_MARKET_TIMEOUT_MESSAGE }], isError: true };
        }
        throw error;
      }
    }),
);

// ── Tool: get_area_report ───────────────────────────────────────────
// Two-step route: a cold area answers "pending" (no charge) and is fetched again by reportId.
// Pre-flight mirrors the service's own 400s: keep in sync.

server.tool(
  "get_area_report",
  `Beta: may change or be withdrawn.
Report for a drawn area from notarial-deed prices, not asking prices: apartment price/m² by rooms and size, resale pairs on the same apartment (profit or loss, return, hold time), and how the area compares with its county or Warszawa district. Area: polygon or latitude+longitude+radiusKm, up to 50 km² (see instructions).
It computes in the background: a new area first answers "still computing" with a reportId; call again with that reportId after the wait it names. Cost: 30 API tokens at the first delivery of a report, 0 for the same report again within 24 h, while computing, and for an area with too few deeds. Can be briefly "temporarily unavailable".`,
  {
    polygon: polygonGeometry.optional().describe("GeoJSON Polygon [lng,lat], outer ring only. Or a circle, or reportId."),
    latitude: z.number().min(49).max(55).optional().describe("Circle centre, with longitude and radiusKm."),
    longitude: z.number().min(14).max(25).optional(),
    radiusKm: z.number().positive().optional().describe("Circle radius in km, up to about 3.9."),
    reportId: z.string().max(64).optional().describe("reportId of an earlier answer: fetches that report. Not with an area."),
  },
  { readOnlyHint: false, destructiveHint: false, openWorldHint: false, title: "[Beta] Area Report from Deed Prices" },
  async (params) =>
    withErrorHandling("get_area_report", apiKey, async () => {
      requireApiKey(apiKey);
      const refusal = areaReportInputError(params);
      if (refusal) return { content: [{ type: "text" as const, text: refusal }], isError: true };
      try {
        const { data, creditInfo } = await getAreaReport(params, apiKey);
        if (isAreaReportPending(data)) return textResponse(formatAreaReportPending(data));
        // Too few deeds is free: no footer, whatever the headers say.
        return textResponse(formatAreaReport(data) + (isInsufficientData(data) ? "" : formatCreditFooter(creditInfo)));
      } catch (error) {
        const text = areaReportErrorText(error);
        // 402/429/503 are answers; a failed compute or a client timeout is a failure the log must show.
        if (text && isAreaReportFailure(error)) throw new HandledToolFailure(text, error);
        if (text) return { content: [{ type: "text" as const, text }], isError: true };
        throw error;
      }
    }),
);
}
