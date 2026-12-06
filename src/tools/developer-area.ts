// Tools behind the experimental flag: developer investments and the area report.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ApiHttpError, getDeveloperInvestments } from "../api-client.js";
import { formatCreditFooter } from "../credit-footer.js";
import { withLocationErrors } from "../location-errors.js";
import { areaReportErrorText, areaReportInputError, formatAreaReport, formatAreaReportPending, getAreaReport, isAreaReportFailure, isAreaReportPending, isInsufficientData } from "../area-report.js";
import { formatDeveloperInvestments } from "../formatters.js";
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

server.tool(
  "list_developer_investments",
  `Beta: developers' investments with a current price list in an area, with partial coverage (only price lists matched to an address); at times briefly "temporarily unavailable".
Asking prices from the price lists developers publish by law, NOT transaction prices. Returns a summary over ALL matched investments (investments, units on offer, median PLN/m², unit mix, price range; none below three investments) plus a cursor-paged list (name, brand, company, address, page link when the investment has one, units, PLN/m² median and range, first and last seen).
ONE area: teryt (county, municipality or Warsaw district; codes from list_locations) or location (name; ambiguous → candidates), optional street; or lat + lng + radiusKm (0.1-5, default 2; nearest first, else most units first).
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
      "investment_id from an earlier answer; narrows the list, not the summary.",
    ),
    limit: z.number().int().min(1).max(50).optional().describe("Investments per page, 1-50 (default 20)."),
    cursor: z.string().min(1).max(200).optional().describe(
      "Cursor from the previous answer, unchanged; same area and investmentId.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] Developer Investments in an Area" },
  async (params) =>
    withErrorHandling("list_developer_investments", apiKey, async () => {
      requireApiKey(apiKey);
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
