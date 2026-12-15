// Tools behind the experimental flag: rental yield, price spread, offer market, flood risk and coverage.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  getRentalYield,
  getRentalYieldLocations,
  getPriceSpread,
  getPriceSpreadLocations,
  getPriceSpreadSpatial,
  getRentalYieldSpatial,
  getFloodRisk,
  getFloodRiskLocations,
  ApiHttpError,
} from "../api-client.js";
import type { ApiResponse, SpatialAreaParams } from "../api-client.js";
import { formatCreditFooter } from "../credit-footer.js";
import { withLocationErrors } from "../location-errors.js";
import { circleTooLargeError } from "../area-limits.js";
import { OFFER_BUCKETS, formatOfferMarket, getOfferMarket, getOfferMarketSpatial, isAreaMode, offerMarketInputError } from "../offer-market.js";
import {
  formatRentalYield,
  formatRentalYieldLocations,
  formatPriceSpread,
  formatPriceSpreadArea,
  formatRentalYieldArea,
  formatPriceSpreadLocations,
  formatFloodRisk,
  formatFloodRiskLocations,
  COVERAGE_SAMPLE_NOTES,
} from "../formatters.js";
import { MARKET_NOTE, textResponse, errorResponse, blankLocationError, echoValue, requireApiKey, withErrorHandling } from "./shared.js";
import { polygonGeometry, isGiven } from "./params.js";

// The coverage formatters know neither the search nor the metric, so an empty list is annotated here.
function coverageSearchNote(text: string, search: string | undefined, metric?: string): string {
  if (!text.startsWith("No ")) return "";
  const shown = echoValue(search);
  return `\nSearch: ${shown != null ? `"${shown}"` : "none (full catalog)"}${metric ? ` (metric: ${metric})` : ""}`;
}

// ── Area input for get_price_spread / get_rental_yield ─────────────

// Bands by code and by area differ (an area uses its own bands) and do not map onto each other.
const CODE_BUCKETS = ["0-30", "30-40", "40-50", "50-60", "60-80", "80+"] as const;
const AREA_BUCKETS = ["0-35", "35-45", "45-55", "55-65", "65-85", "85+"] as const;

const SPREAD_YIELD_LOCATION = z.string().optional().describe(
  "County-level city or catalog name ('Warszawa', 'Gdańsk'); a Warszawa district ('Mokotów') narrows to it; an osiedle 404s - use teryt.",
);
const SPREAD_YIELD_TERYT = z.string().optional().describe(
  "4 digits = county (1465 = Warszawa); 6 = Warszawa district (146510); longer codes truncate to the county. Wins over location.",
);
const SPREAD_YIELD_AREA_BUCKET = z.enum(["all", ...CODE_BUCKETS, ...AREA_BUCKETS]).optional().describe(
  "Apartment m² band on both sides (default all). By code: 0-30…80+; by area: 0-35…85+.",
);
const AREA_INPUT_FIELDS = {
  polygon: polygonGeometry.optional().describe("Area instead of location/teryt; see instructions."),
  latitude: z.number().min(49).max(55).optional().describe("Circle centre, with longitude and radiusKm."),
  longitude: z.number().min(14).max(25).optional(),
  radiusKm: z.number().positive().optional(),
};

interface SpreadYieldParams {
  location?: string;
  teryt?: string;
  marketType?: string;
  areaBucket?: string;
  polygon?: { type: "Polygon"; coordinates: number[][][] };
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
}

function areaInputOf(p: SpreadYieldParams): SpatialAreaParams | null {
  if (p.polygon === undefined && p.latitude === undefined && p.longitude === undefined && p.radiusKm === undefined) return null;
  return { polygon: p.polygon, latitude: p.latitude, longitude: p.longitude, radiusKm: p.radiusKm, areaBucket: p.areaBucket, marketType: p.marketType };
}

// The rent side of the yield has no market split, so only the spread takes a primary-market area.
const YIELD_AREA_MARKETS = ["secondary"] as const;
const SPREAD_AREA_MARKETS = ["secondary", "primary"] as const;

/** Pre-flight for an area lookup: mirrors the API's 400s so a bad call costs nothing. */
function areaModeError(p: SpreadYieldParams, markets: readonly string[]): string | null {
  const circle = [p.latitude, p.longitude, p.radiusKm].filter((v) => v !== undefined).length;
  if (p.polygon !== undefined && circle > 0) return "Send either polygon or latitude+longitude+radiusKm, not both.";
  if (p.polygon === undefined && circle < 3) return "A circle needs latitude, longitude and radiusKm together.";
  if (isGiven(p.location) || isGiven(p.teryt)) return "An area (polygon or circle) cannot be combined with location or teryt; send one form.";
  const tooLarge = p.polygon === undefined ? circleTooLargeError(p.radiusKm) : null;
  if (tooLarge) return tooLarge;
  if (p.areaBucket && p.areaBucket !== "all" && !(AREA_BUCKETS as readonly string[]).includes(p.areaBucket)) {
    return `areaBucket for an area must be one of: all, ${AREA_BUCKETS.join(", ")}.`;
  }
  if (p.marketType !== undefined && isGiven(p.marketType) && !markets.includes(p.marketType)) {
    return markets.length === 1
      ? "An area covers the secondary market only: drop marketType or pass 'secondary'."
      : "An area covers the secondary (default) or primary market: drop marketType or pass one of them.";
  }
  return null;
}

// Without this the API would silently read an area band as "all".
function codeModeBucketError(bucket: string | undefined): string | null {
  if (!bucket || !(AREA_BUCKETS as readonly string[]).includes(bucket)) return null;
  return `areaBucket ${bucket} applies to an area only; by location/teryt use one of: all, ${CODE_BUCKETS.join(", ")}.`;
}

const SPATIAL_DISABLED_MESSAGE = "Area lookups for this tool are not available right now. Use location or teryt instead.";
const OFFER_CODE_TIMEOUT_MESSAGE = "The lookup took too long (credits refunded). Retry later.";
const SPATIAL_TIMEOUT_MESSAGE = "The area analysis took too long (credits refunded). Try a smaller area, or retry later.";

async function spatialCall<T>(
  call: () => Promise<ApiResponse<T>>,
  format: (data: T) => string,
): Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }> {
  try {
    const { data, creditInfo } = await call();
    return textResponse(format(data) + formatCreditFooter(creditInfo));
  } catch (error) {
    if (error instanceof ApiHttpError && error.status === 503 && error.mode === "spatial-disabled") {
      return { content: [{ type: "text" as const, text: SPATIAL_DISABLED_MESSAGE }], isError: true };
    }
    if (error instanceof ApiHttpError && error.status === 504) {
      return { content: [{ type: "text" as const, text: SPATIAL_TIMEOUT_MESSAGE }], isError: true };
    }
    throw error;
  }
}

export function registerMarketSignalTools(server: McpServer, apiKey?: string): void {
// ── Tool: get_rental_yield ──────────────────────────────────────────

server.tool(
  "get_rental_yield",
  `Beta: may change or be withdrawn.
Gross rental yield of apartments: annualized median asking rent (PLN/m²/month × 12) / median secondary-market RCN transaction price per m². Top-line only (no vacancy, management, tax, maintenance), indicative, not investment advice; different sources, so an approximation, not comparable across different as_of dates.
By code: counties (miasta na prawach powiatu) and Warszawa's 18 districts with asking-rent data, n≥5 per side; a gmina name resolves to its county, a shared name returns candidates. By area: see instructions. ${MARKET_NOTE}`,
  {
    location: SPREAD_YIELD_LOCATION,
    teryt: SPREAD_YIELD_TERYT,
    areaBucket: SPREAD_YIELD_AREA_BUCKET,
    ...AREA_INPUT_FIELDS,
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] Rental Yield Estimate" },
  async (params) =>
    withErrorHandling("get_rental_yield", apiKey, async () => {
      requireApiKey(apiKey);
      const blank = blankLocationError(params.location, params.teryt, params.polygon, params.latitude, params.longitude);
      if (blank) return errorResponse(blank);
      const area = areaInputOf(params);
      if (area) {
        const refusal = areaModeError(params, YIELD_AREA_MARKETS);
        if (refusal) return { content: [{ type: "text" as const, text: refusal }], isError: true };
        return spatialCall(() => getRentalYieldSpatial(area, apiKey), formatRentalYieldArea);
      }
      const bandRefusal = codeModeBucketError(params.areaBucket);
      if (bandRefusal) return { content: [{ type: "text" as const, text: bandRefusal }], isError: true };
      if (!params.location?.trim() && !params.teryt?.trim()) {
        return textResponse(
          'Provide a location (city name) or teryt (county code). Example: get_rental_yield(location="Warszawa").',
        );
      }
      const { data, creditInfo } = await withLocationErrors("get_rental_yield", { location: params.location }, () => getRentalYield(
        { location: params.location, teryt: params.teryt, areaBucket: params.areaBucket },
        apiKey,
      ));
      return textResponse(formatRentalYield(data) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: list_rental_yield_locations ───────────────────────────────

server.tool(
  "list_rental_yield_locations",
  "Beta. Cities get_rental_yield covers, with sample size: valid location/teryt values. Optional search (min 2 chars). Free.",
  {
    search: z.string().min(2, "search must be at least 2 characters").optional().describe(
      "City name substring, diacritic-insensitive (e.g. 'gda' → Gdańsk). Omit for the full catalog.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] List Rental Yield Locations" },
  async (params) =>
    withErrorHandling("list_rental_yield_locations", apiKey, async () => {
      requireApiKey(apiKey);
      const { data, creditInfo } = await getRentalYieldLocations(
        { search: params.search },
        apiKey,
      );
      const text = formatRentalYieldLocations(data);
      return textResponse(text + coverageSearchNote(text, params.search) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: get_price_spread ──────────────────────────────────────────

server.tool(
  "get_price_spread",
  `Beta: may change or be withdrawn.
Asking-vs-transaction price spread of apartments: (median asking price/m² − median RCN transaction price/m²) / transaction × 100; can be NEGATIVE in premium-secondary cities (a valid answer). Different sources, so an approximation, not comparable across different as_of dates.
By code: counties (miasta na prawach powiatu) and Warszawa's 18 districts with asking-sale data, n≥5 per side; a gmina name resolves to its county, a shared name returns candidates. By area: see instructions. ${MARKET_NOTE}`,
  {
    location: SPREAD_YIELD_LOCATION,
    teryt: SPREAD_YIELD_TERYT,
    marketType: z.enum(["primary", "secondary", "all"]).optional().describe(
      "Narrows both sides: 'all' (default), 'secondary' or 'primary'. An area takes secondary (default) or primary.",
    ),
    areaBucket: SPREAD_YIELD_AREA_BUCKET,
    ...AREA_INPUT_FIELDS,
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] Asking vs Transaction Price Spread" },
  async (params) =>
    withErrorHandling("get_price_spread", apiKey, async () => {
      requireApiKey(apiKey);
      const blank = blankLocationError(params.location, params.teryt, params.polygon, params.latitude, params.longitude);
      if (blank) return errorResponse(blank);
      const area = areaInputOf(params);
      if (area) {
        const refusal = areaModeError(params, SPREAD_AREA_MARKETS);
        if (refusal) return { content: [{ type: "text" as const, text: refusal }], isError: true };
        return spatialCall(() => getPriceSpreadSpatial(area, apiKey), formatPriceSpreadArea);
      }
      const bandRefusal = codeModeBucketError(params.areaBucket);
      if (bandRefusal) return { content: [{ type: "text" as const, text: bandRefusal }], isError: true };
      if (!params.location?.trim() && !params.teryt?.trim()) {
        return textResponse(
          'Provide a location (city name) or teryt (county code). Example: get_price_spread(location="Warszawa").',
        );
      }
      const { data, creditInfo } = await withLocationErrors("get_price_spread", { location: params.location }, () => getPriceSpread(
        { location: params.location, teryt: params.teryt, marketType: params.marketType, areaBucket: params.areaBucket },
        apiKey,
      ));
      return textResponse(formatPriceSpread(data) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: get_offer_market ──────────────────────────────────────────

const OFFER_MARKET_DISABLED_MESSAGE = "Asking-price lookups are not available right now. Retry later.";

server.tool(
  "get_offer_market",
  `Beta: may change or be withdrawn.
Asking prices of apartments from listings active today, not transaction prices: sale and monthly rent, each a p10-p90 ladder per m² and in total PLN, with sample_n (offers in the sample, not market supply) and as_of; a block under 10 offers is not published. By code or by area (see instructions); marketType narrows the sale side only. Fast by code with areaBucket "all" or none; a specific areaBucket or an area is computed on request from current listings (a few seconds).
To judge a listing, compare its price per m² with asking_sale_per_m2 for the areaBucket of its size: below p25 is cheap, above p75 expensive relative to listings. Transaction prices: get_price_statistics or get_price_spread.`,
  {
    location: SPREAD_YIELD_LOCATION,
    teryt: SPREAD_YIELD_TERYT,
    marketType: z.enum(["primary", "secondary", "all"]).optional().describe("Sale side only; default all."),
    areaBucket: z.enum(OFFER_BUCKETS).optional().describe(
      "Apartment m² band (default all). By code: 0-30…80+; by area: 0-35…85+.",
    ),
    ...AREA_INPUT_FIELDS,
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] Asking Prices of Active Listings" },
  async (params) =>
    withErrorHandling("get_offer_market", apiKey, async () => {
      requireApiKey(apiKey);
      const blank = blankLocationError(params.location, params.teryt, params.polygon, params.latitude, params.longitude);
      if (blank) return errorResponse(blank);
      const refusal = offerMarketInputError(params);
      if (refusal) return { content: [{ type: "text" as const, text: refusal }], isError: true };
      try {
        const { data, creditInfo } = isAreaMode(params)
          ? await getOfferMarketSpatial(params, apiKey)
          : await withLocationErrors("get_offer_market", { location: params.location }, () => getOfferMarket(params, apiKey));
        return textResponse(formatOfferMarket(data) + formatCreditFooter(creditInfo));
      } catch (error) {
        if (error instanceof ApiHttpError && error.status === 503 && error.mode === "offer-market-disabled") {
          return { content: [{ type: "text" as const, text: OFFER_MARKET_DISABLED_MESSAGE }], isError: true };
        }
        if (error instanceof ApiHttpError && error.status === 504) {
          const text = isAreaMode(params) ? SPATIAL_TIMEOUT_MESSAGE : OFFER_CODE_TIMEOUT_MESSAGE;
          return { content: [{ type: "text" as const, text }], isError: true };
        }
        throw error;
      }
    }),
);

// ── Tool: list_price_spread_locations ───────────────────────────────

server.tool(
  "list_price_spread_locations",
  "Beta. Cities get_price_spread covers, with sample size: valid location/teryt values. Optional search (min 2 chars). Free.",
  {
    search: z.string().min(2, "search must be at least 2 characters").optional().describe(
      "City name substring, diacritic-insensitive (e.g. 'gda' → Gdańsk). Omit for the full catalog.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] List Price Spread Locations" },
  async (params) =>
    withErrorHandling("list_price_spread_locations", apiKey, async () => {
      requireApiKey(apiKey);
      const { data, creditInfo } = await getPriceSpreadLocations(
        { search: params.search },
        apiKey,
      );
      const text = formatPriceSpreadLocations(data);
      return textResponse(text + coverageSearchNote(text, params.search) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: get_flood_risk ────────────────────────────────────────────

server.tool(
  "get_flood_risk",
  `Beta: may change or be withdrawn.
What share of a Polish county's real-estate transactions sit on land in a mapped flood-hazard zone, by severity, from the RCN registry. Bands are return periods: high = most frequent (~1-in-10-year), medium ~1-in-100, low = rarest (~1-in-500). Counts land in a mapped zone only; absence of a zone is never asserted as 'safe' (an area may be unmapped).
All-time, no date window; suppressed below 5 assessed transactions. Coverage is county-level: unless the location is a major city you know is covered, call list_coverage(metric="flood_risk") FIRST or pass a 4-digit county TERYT.`,
  {
    location: z.string().optional().describe(
      "City or county name (e.g. 'Warszawa', 'Gdańsk'). District and gmina names are accepted ('Kraków-Podgórze', 'Wieliczka'), answered at the parent county with a note; a gmina name shared by counties returns candidates. A town within a larger powiat or an osiedle may 404 - check the catalog or use teryt. This OR teryt.",
    ),
    teryt: z.string().optional().describe(
      "TERYT code. 4 digits = county (e.g. 1465 = Warszawa). Longer codes (gmina/precinct/district) resolve to the county. Wins over location.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] Flood-Hazard Exposure Share" },
  async (params) =>
    withErrorHandling("get_flood_risk", apiKey, async () => {
      requireApiKey(apiKey);
      const blank = blankLocationError(params.location, params.teryt);
      if (blank) return errorResponse(blank);
      if (!params.location?.trim() && !params.teryt?.trim()) {
        return textResponse(
          'Provide a location (city/county name) or teryt (county code). Example: get_flood_risk(location="Warszawa").',
        );
      }
      const { data, creditInfo } = await withLocationErrors("get_flood_risk", { location: params.location }, () => getFloodRisk(
        { location: params.location, teryt: params.teryt },
        apiKey,
      ));
      return textResponse(formatFloodRisk(data) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: list_flood_risk_locations ─────────────────────────────────

server.tool(
  "list_flood_risk_locations",
  "Beta. Counties get_flood_risk covers, with sample size: valid location/teryt values. Optional search (min 2 chars). Free.",
  {
    search: z.string().min(2, "search must be at least 2 characters").optional().describe(
      "County name substring, diacritic-insensitive (e.g. 'gda' → Gdańsk). Omit for the full catalog.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] List Flood-Risk Locations" },
  async (params) =>
    withErrorHandling("list_flood_risk_locations", apiKey, async () => {
      requireApiKey(apiKey);
      const { data, creditInfo } = await getFloodRiskLocations(
        { search: params.search },
        apiKey,
      );
      const text = formatFloodRiskLocations(data);
      return textResponse(text + coverageSearchNote(text, params.search) + formatCreditFooter(creditInfo));
    }),
);

// ── Tool: list_coverage ─────────────────────────────────────────────
// One catalog over the three metric catalogs above, which stay registered (hidden from tools/list) as they were.

server.tool(
  "list_coverage",
  "Beta. Cities or counties a beta metric covers, with the sample behind each: valid location/teryt values for get_rental_yield, get_price_spread or get_flood_risk. Optional search (min 2 chars). Free.",
  {
    metric: z.enum(["rental_yield", "price_spread", "flood_risk"]).describe(
      "Whose coverage to list: rental_yield (n = rent offers), price_spread (n = sale offers), flood_risk (n = flood-assessed transactions; counties).",
    ),
    search: z.string().min(2, "search must be at least 2 characters").optional().describe(
      "Name substring, diacritic-insensitive (e.g. 'gda' → Gdańsk). Omit for the full catalog.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "[Beta] List Metric Coverage" },
  async (params) =>
    withErrorHandling("list_coverage", apiKey, async () => {
      requireApiKey(apiKey);
      const note = COVERAGE_SAMPLE_NOTES[params.metric];
      switch (params.metric) {
        case "rental_yield": {
          const { data, creditInfo } = await getRentalYieldLocations({ search: params.search }, apiKey);
          const text = formatRentalYieldLocations(data, note);
          return textResponse(text + coverageSearchNote(text, params.search, params.metric) + formatCreditFooter(creditInfo));
        }
        case "price_spread": {
          const { data, creditInfo } = await getPriceSpreadLocations({ search: params.search }, apiKey);
          const text = formatPriceSpreadLocations(data, note);
          return textResponse(text + coverageSearchNote(text, params.search, params.metric) + formatCreditFooter(creditInfo));
        }
        case "flood_risk": {
          const { data, creditInfo } = await getFloodRiskLocations({ search: params.search }, apiKey);
          const text = formatFloodRiskLocations(data, note);
          return textResponse(text + coverageSearchNote(text, params.search, params.metric) + formatCreditFooter(creditInfo));
        }
      }
    }),
);
}
