import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { findGuardToken } from "./guard-tokens.js";
import { BASELINE_CASES, SQUARE_POLYGON, sizeGuardCases, queueCase, type HandlerCase } from "./fixtures/compact-fixtures.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type {
  TransactionsResponse,
  TransactionsSummary,
  YearSeriesSummary,
  StatsResponse,
  PricePerM2Row,
  HistogramBin,
  ParcelSearchResponse,
  ParcelResolveResponse,
  ParcelListResponse,
  StreetListResponse,
  ParcelLandClassResponse,
  ParcelMpzpResponse,
  ParcelReportResponse,
  ParcelFeatureCollection,
  SpatialSearchResponse,
  CompareResponse,
  CreditInfo,
  ApiResponse,
  LocationItem,
  ValuationResponse,
  LandValuationResponse,
  PermitsAreaResponse,
  DeveloperInvestmentsResponse,
} from "../api-client.js";
import { encodeOAuthCtx, ApiHttpError } from "../api-client.js";
import { authErrorMessage } from "../error-messages.js";
import { formatStreetList } from "../formatters.js";
import { summaryWindowMonths } from "../tools.js";
import { radiusKmToBbox } from "../mappings.js";
import { NON_READ_ONLY_TOOLS } from "./read-only-exceptions.js";
import { UNIT_ID_MOVED, unitDetail, unitsPage } from "./fixtures/developer-units-sample.js";

// ── Mock api-client (replaces entire module, including module-level API_KEY) ──

const mockGetTransactions = vi.fn();
const mockGetTransactionsSummary = vi.fn();
const mockGetStats = vi.fn();
const mockGetPricePerM2 = vi.fn();
const mockGetDistricts = vi.fn();
const mockGetDistrictCoverage = vi.fn();
const mockGetLocations = vi.fn();
const mockSearchLocations = vi.fn();
const mockGetPriceHistogram = vi.fn();
const mockSearchParcels = vi.fn();
const mockListParcels = vi.fn();
const mockGetParcelsMap = vi.fn();
const mockSearchParcelsByPolygon = vi.fn();
const mockResolveParcel = vi.fn();
const mockSearchByPolygon = vi.fn();
const mockCompareLocations = vi.fn();
const mockGetRentalYield = vi.fn();
const mockGetRentalYieldLocations = vi.fn();
const mockGetPriceSpread = vi.fn();
const mockGetPriceSpreadLocations = vi.fn();
const mockGetPriceSpreadSpatial = vi.fn();
const mockGetRentalYieldSpatial = vi.fn();
const mockGetFloodRiskLocations = vi.fn();
const mockGetValuation = vi.fn();
const mockGetLandValuation = vi.fn();
const mockGetPermitsInArea = vi.fn();
const mockGetDeveloperInvestments = vi.fn();
const mockGetDeveloperInvestmentUnits = vi.fn();
const mockGetDeveloperInvestmentUnit = vi.fn();
const mockGetBuildingBreakdown = vi.fn();
const mockGetTransactionFlood = vi.fn();
const mockGetTransactionHeritage = vi.fn();
const mockGetTransactionLandslide = vi.fn();
const mockGetTransactionNature = vi.fn();
const mockGetTransactionProperties = vi.fn();
const mockGetTransactionSurroundings = vi.fn();
const mockGetTransactionRoads = vi.fn();
const mockGetTransactionTransit = vi.fn();
const mockGetTransactionFarmland = vi.fn();
const mockGetTransactionSubsurface = vi.fn();
const mockGetTransactionPermits = vi.fn();
const mockGetTransactionPlanning = vi.fn();
const mockGetDemographics = vi.fn();
const mockGetInfrastructureSignals = vi.fn();
const mockGetParcelLandClass = vi.fn();
const mockGetParcelMpzp = vi.fn();
const mockGetParcelReport = vi.fn();

// tools/shared.ts imports decodeOAuthCtx + OAUTH_CTX_PREFIX from api-client for identity logging, and the
// identity tests below build OAuth keys via encodeOAuthCtx — pass those three through from the real
// module so the mock doesn't shadow them (otherwise decodeOAuthCtx is undefined → every tool call throws).
vi.mock("../api-client.js", async () => {
  const actual = await vi.importActual<typeof import("../api-client.js")>("../api-client.js");
  return {
  encodeOAuthCtx: actual.encodeOAuthCtx,
  decodeOAuthCtx: actual.decodeOAuthCtx,
  OAUTH_CTX_PREFIX: actual.OAUTH_CTX_PREFIX,
  // Real implementations: the reporting policy under test lives here, and tools/ calls it.
  ApiHttpError: actual.ApiHttpError,
  isExpectedApiError: actual.isExpectedApiError,
  getTransactions: (...args: unknown[]) => mockGetTransactions(...args),
  getTransactionsSummary: (...args: unknown[]) => mockGetTransactionsSummary(...args),
  getStats: (...args: unknown[]) => mockGetStats(...args),
  getPricePerM2: (...args: unknown[]) => mockGetPricePerM2(...args),
  getDistricts: (...args: unknown[]) => mockGetDistricts(...args),
  getDistrictCoverage: (...args: unknown[]) => mockGetDistrictCoverage(...args),
  getLocations: (...args: unknown[]) => mockGetLocations(...args),
  searchLocations: (...args: unknown[]) => mockSearchLocations(...args),
  getPriceHistogram: (...args: unknown[]) => mockGetPriceHistogram(...args),
  searchParcels: (...args: unknown[]) => mockSearchParcels(...args),
  listParcels: (...args: unknown[]) => mockListParcels(...args),
  getParcelsMap: (...args: unknown[]) => mockGetParcelsMap(...args),
  searchParcelsByPolygon: (...args: unknown[]) => mockSearchParcelsByPolygon(...args),
  resolveParcel: (...args: unknown[]) => mockResolveParcel(...args),
  searchByPolygon: (...args: unknown[]) => mockSearchByPolygon(...args),
  compareLocations: (...args: unknown[]) => mockCompareLocations(...args),
  getRentalYield: (...args: unknown[]) => mockGetRentalYield(...args),
  getRentalYieldLocations: (...args: unknown[]) => mockGetRentalYieldLocations(...args),
  getPriceSpread: (...args: unknown[]) => mockGetPriceSpread(...args),
  getPriceSpreadLocations: (...args: unknown[]) => mockGetPriceSpreadLocations(...args),
  getPriceSpreadSpatial: (...args: unknown[]) => mockGetPriceSpreadSpatial(...args),
  getRentalYieldSpatial: (...args: unknown[]) => mockGetRentalYieldSpatial(...args),
  getFloodRiskLocations: (...args: unknown[]) => mockGetFloodRiskLocations(...args),
  getValuation: (...args: unknown[]) => mockGetValuation(...args),
  getLandValuation: (...args: unknown[]) => mockGetLandValuation(...args),
  getPermitsInArea: (...args: unknown[]) => mockGetPermitsInArea(...args),
  getDeveloperInvestments: (...args: unknown[]) => mockGetDeveloperInvestments(...args),
  getDeveloperInvestmentUnits: (...args: unknown[]) => mockGetDeveloperInvestmentUnits(...args),
  getDeveloperInvestmentUnit: (...args: unknown[]) => mockGetDeveloperInvestmentUnit(...args),
  getBuildingBreakdown: (...args: unknown[]) => mockGetBuildingBreakdown(...args),
  getTransactionFlood: (...args: unknown[]) => mockGetTransactionFlood(...args),
  getTransactionHeritage: (...args: unknown[]) => mockGetTransactionHeritage(...args),
  getTransactionLandslide: (...args: unknown[]) => mockGetTransactionLandslide(...args),
  getTransactionNature: (...args: unknown[]) => mockGetTransactionNature(...args),
  getTransactionProperties: (...args: unknown[]) => mockGetTransactionProperties(...args),
  getTransactionSurroundings: (...args: unknown[]) => mockGetTransactionSurroundings(...args),
  getTransactionRoads: (...args: unknown[]) => mockGetTransactionRoads(...args),
  getTransactionTransit: (...args: unknown[]) => mockGetTransactionTransit(...args),
  getTransactionFarmland: (...args: unknown[]) => mockGetTransactionFarmland(...args),
  getTransactionSubsurface: (...args: unknown[]) => mockGetTransactionSubsurface(...args),
  getTransactionPermits: (...args: unknown[]) => mockGetTransactionPermits(...args),
  getTransactionPlanning: (...args: unknown[]) => mockGetTransactionPlanning(...args),
  getDemographics: (...args: unknown[]) => mockGetDemographics(...args),
  getInfrastructureSignals: (...args: unknown[]) => mockGetInfrastructureSignals(...args),
  getParcelLandClass: (...args: unknown[]) => mockGetParcelLandClass(...args),
  getParcelMpzp: (...args: unknown[]) => mockGetParcelMpzp(...args),
  getParcelReport: (...args: unknown[]) => mockGetParcelReport(...args),
  };
});

vi.mock("../client-id.js", () => ({
  getClientId: () => "test-client-uuid",
}));

// Fake Sentry so the identity tests can assert per-call setUser + captureException. withScope must
// return the callback's result (a Promise) so `return await Sentry.withScope(...)` in tools/shared.ts works.
const mockSentrySetUser = vi.fn();
const mockSentryCaptureException = vi.fn();
vi.mock("../sentry.js", () => ({
  Sentry: {
    withScope: (cb: (scope: { setUser: (u: { id: string }) => void }) => unknown) =>
      cb({ setUser: (u: { id: string }) => mockSentrySetUser(u) }),
    captureException: (...args: unknown[]) => mockSentryCaptureException(...args),
  },
}));

// ── Test fixtures ──────────────────────────────────────────────────

const creditInfo: CreditInfo = { balance: 48, cost: 2 };

function withCredits<T>(data: T): ApiResponse<T> {
  return { data, creditInfo };
}

function withInfo<T>(data: T, info: CreditInfo | null): ApiResponse<T> {
  return { data, creditInfo: info };
}

// Resolves after a delay so a test can pick which of two parallel calls finishes last.
function resolvesAfter<T>(ms: number, value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

const sampleTransaction = {
  id: "tx-1",
  transaction_date: "2024-11-15",
  property_type: 4,
  market_type: 2,
  price_gross: 890000,
  usable_area_m2: 62.5,
  price_per_m2: 14240,
  rooms: 3,
  floor: 4,
  district: "Mokotów",
  street: "ul. Puławska",
  building_number: "15",
  city: "Warszawa",
  parcel_area: null,
  unit_function: 1,
  parcel_id: "146509_8.0501.12",
  parcel_number: "12",
  county_name: "Warszawa",
  voivodeship_name: "mazowieckie",
  centroid: { type: "Point", coordinates: [21.006, 52.2317] as [number, number] },
};

const sampleTransactionsResponse: TransactionsResponse = {
  data: [sampleTransaction],
  pagination: { page: 1, limit: 10, total: 1234, pages: 124 },
};

const sampleSummary: TransactionsSummary = {
  median_price_m2: 15200,
  avg_area: 58.3,
  min_date: "2024-01-01",
  max_date: "2024-12-31",
  total: 1234,
};

const sampleStats: StatsResponse = {
  counts: { transactions: 1000000, parcels: 681000, buildings: 50000, units: 30000, addresses: 20000 },
  prices: { total: 1000000, avg_price: 456789, median_price: 280000, min_price: 1, max_price: 999999999 },
  dateRange: { min_date: "2003-01-02", max_date: "2024-12-31" },
  byDistrict: [{ district: "Mokotów", transaction_count: 120000 }],
  byPropertyType: [{ type: 4, total: 400000, label: "Lokal" }],
  byMarketType: [{ type: 2, total: 600000, label: "Wtórny" }],
};

const samplePriceRows: PricePerM2Row[] = [
  { district: "Mokotów", avg_price_m2: 16000, median_price_m2: 15200, count: 5000 },
  { district: "Kraków-Podgórze", avg_price_m2: 12000, median_price_m2: 11500, count: 3000 },
  { district: "Wola", avg_price_m2: 14000, median_price_m2: 13500, count: 4000 },
];

const sampleHistogramBins: HistogramBin[] = [
  { bucket: 0, count: 100, range_min: "0", range_max: "150000" },
  { bucket: 1, count: 500, range_min: "150000", range_max: "300000" },
  { bucket: 2, count: 200, range_min: "300000", range_max: "450000" },
];

const sampleParcels: ParcelSearchResponse = {
  results: [
    { parcel_id: "146518_8.0108.27", district: "Wawer", area_m2: 1200, lat: 52.1234, lng: 21.0567 },
    { parcel_id: "146518_8.0108.28", district: "Wawer", area_m2: 800, lat: 52.1235, lng: 21.0568 },
  ],
};

const sampleParcelResolve: ParcelResolveResponse = {
  query: { mode: "q", q: "Wawer 27" },
  coverage: "covered",
  as_of: "2026-06-30T00:00:00.000Z",
  matches: [
    {
      id: "uuid-1", parcel_id: "146518_8.0108.27", parcel_key: "146518_8.0108.27",
      district: "Wawer", county_code: "1465", parcel_number: "27", area_m2: 1200,
      has_geometry: true, centroid: { lat: 52.1234, lng: 21.0567 },
    },
  ],
  truncated: false,
};

const sampleSpatialResponse: SpatialSearchResponse = {
  type: "FeatureCollection",
  features: [{
    type: "Feature",
    geometry: { type: "Point", coordinates: [21.05, 52.22] },
    properties: {
      id: "sp-1",
      price_gross: 500000,
      transaction_date: "2024-06-15",
      property_type: 4,
      market_type: 2,
      usable_area_m2: 55.0,
      price_per_m2: 9091,
      rooms: 3,
      floor: 2,
      street: "Puławska",
      building_number: "12",
      city: "Warszawa",
      district: "Mokotów",
      parcel_area: null,
      parcel_id: null,
      parcel_number: null,
    },
  }],
  truncated: false,
  total: 1,
};

const sampleCompareResponse: CompareResponse = {
  "Mokotów": { median_price_m2: 15200, avg_area: 58.3, min_date: "2024-01-01", max_date: "2024-12-31", total: 1234 },
  "Wola": { median_price_m2: 12100, avg_area: 45.0, min_date: "2024-02-15", max_date: "2024-11-30", total: 987 },
};

// ── Setup MCP client ───────────────────────────────────────────────

let client: Client;

beforeAll(async () => {
  const { createMcpServer } = await import("../index.js");
  const server = createMcpServer("test-api-key");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: "test-client", version: "1.0.0" });
  await client.connect(clientTransport);
});

beforeEach(() => {
  vi.clearAllMocks();
  // list_locations(search) reads two sources on every call; default the TERYT side to an empty,
  // zero-cost result (the search route is free) so tests exercising only the RCN side don't stub it.
  mockSearchLocations.mockResolvedValue({ data: [], creditInfo: { balance: 48, cost: 0 } });
  // Coverage is an extra lookup on RCN labels; default to "nothing known" so existing expectations hold.
  mockGetDistrictCoverage.mockResolvedValue({ data: { data: [], meta: { total: 0 } }, creditInfo: { balance: 48, cost: 0 } });
});

// ── Helper ─────────────────────────────────────────────────────────

function getTextContent(result: unknown): string {
  const typed = result as { content?: Array<{ type: string; text?: string }> };
  const textBlock = typed.content?.find((c) => c.type === "text");
  return textBlock?.text ?? "";
}

// ── Tests: Tool discovery ──────────────────────────────────────────

describe("tool discovery", () => {
  it("registers exactly this set of tools by default", async () => {
    // The published package is what a stranger sees, so the default set is a release
    // decision, not an implementation detail. Asserted by name rather than by count: a
    // count survives one tool silently replacing another.
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "compare_locations",
      "estimate_land_value",
      "estimate_value",
      "get_demographics",
      "get_infrastructure_signals",
      "get_market_overview",
      "get_parcel_report",
      "get_permits_in_area",
      "get_price_distribution",
      "get_price_statistics",
      "get_transaction_layer",
      "list_locations",
      "list_parcels_in_area",
      "resolve_parcel",
      "search_transactions",
    ]);
  });

  it("all tools have readOnlyHint annotation, false only on the listed exceptions", async () => {
    const { tools } = await client.listTools();
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint, `${tool.name} readOnlyHint`).toBe(!NON_READ_ONLY_TOOLS.has(tool.name));
    }
  });

  it("all tools have title + destructiveHint:false annotations", async () => {
    // Directory listings require title and destructiveHint annotations; a missing one is a leading
    // rejection cause, so guard against regressions.
    const { tools } = await client.listTools();
    for (const tool of tools) {
      expect(
        typeof tool.annotations?.title === "string" && tool.annotations.title.length > 0,
        `${tool.name} missing title`,
      ).toBe(true);
      expect(tool.annotations?.destructiveHint, `${tool.name} missing destructiveHint:false`).toBe(false);
    }
  });

  it("no tool description contains a guarded term", async () => {
    // Tool descriptions (sent to the LLM/clients) must use the same neutral vocabulary as the
    // formatters.
    const { tools } = await client.listTools();
    for (const tool of tools) {
      const desc = (tool.description ?? "").toLowerCase();
      expect(findGuardToken(desc), `${tool.name} description leaks a guarded term`).toBeNull();
    }
  });

  it("surfaces the deep-link permalink recipe in the search tool descriptions", async () => {
    // The recipe MUST live in the tool descriptions, not only the server `instructions` field:
    // claude.ai's connector doesn't surface `instructions` to the model.
    // Guards against the recipe silently dropping back to instructions-only.
    const { tools } = await client.listTools();
    for (const name of ["search_transactions"]) {
      const desc = tools.find((t) => t.name === name)?.description ?? "";
      expect(desc, `${name} missing deep-link recipe`).toContain("ceny-transakcyjne?src=mcpstdio#v=1");
      expect(desc, `${name} deep-link recipe missing tx anchor`).toContain("tx=<id>");
    }
  });

  it("points the parcel-sounding transaction tools at the parcel collection tool", async () => {
    // The polygon of search_transactions answers with DEEDS while a drawn shape sounds like land plots.
    // With a tool that really does return parcels in an area on the surface, the cross-link is what
    // keeps the model from picking by name alone.
    const { tools } = await client.listTools();
    for (const name of ["search_transactions", "resolve_parcel"]) {
      const desc = tools.find((t) => t.name === name)?.description ?? "";
      expect(desc, `${name} does not point at list_parcels_in_area`).toContain("list_parcels_in_area");
    }
  });

  it("registers no street catalogue, and no description points at one", async () => {
    // The catalogue answers over REST and is deliberately not a tool. This assertion guards the half
    // of that decision which is easy to undo by accident: a dangling cross-link.
    // A description naming a tool that is not in the registry is worse than no link at all — the
    // assistant spends a turn calling something that does not exist, and the error it gets back says
    // nothing about what to do instead.
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).not.toContain("list_streets");
    for (const tool of tools) {
      expect(tool.description ?? "", `${tool.name} still points at the unregistered catalogue`)
        .not.toContain("list_streets");
    }
  });

  it("asks for the nominative and says matching folds case and accents", async () => {
    // Case and accents are now folded, so the only remaining trap is inflection: a name passed as it
    // appeared in the question ('Karmelickiej'). The description must ask for the nominative and must
    // NOT warn about diacritics, which no longer matter.
    const { tools } = await client.listTools();
    const desc = (name: string) => tools.find((t) => t.name === name)?.description ?? "";
    expect(desc("list_parcels_in_area"), "does not ask for the nominative").toMatch(/nominative/i);
    expect(desc("list_parcels_in_area"), "does not say matching is accent-insensitive").toMatch(/accent-insensitive/i);
  });

  it("tells resolve_parcel callers it is not a street address, and points at the address tool", async () => {
    // The measured trap: a caller reads 'locality name + parcel number' and passes a street name +
    // building number ('Marszałkowska 12'), which resolve_parcel cannot answer. The description must
    // cut that off explicitly and name the tool that does take a street address.
    const { tools } = await client.listTools();
    const desc = tools.find((t) => t.name === "resolve_parcel")?.description ?? "";
    expect(desc, "does not say q is not a street address").toMatch(/not a street address/i);
    expect(desc, "does not point at the street-address tool").toContain("list_parcels_in_area");
  });

  it("tells resolve_parcel callers that a gmina name plus a number works for multi-precinct gminas", async () => {
    const { tools } = await client.listTools();
    const desc = tools.find((t) => t.name === "resolve_parcel")?.description ?? "";
    expect(desc, "does not mention gminas made of several precincts").toMatch(/gmina made of several precincts/i);
  });

  it("warns that RCN building numbers are often compound, so an exact number misses", async () => {
    // buildingNumber matches exactly, but RCN records split numbers like '84/92'; a caller passing
    // '84' gets a silent empty answer. The description must warn about the compound form.
    const { tools } = await client.listTools();
    const desc = tools.find((t) => t.name === "list_parcels_in_area")?.description ?? "";
    expect(desc, "does not warn about compound building numbers").toContain("84/92");
  });

  it("sends both address-bearing tools to the precinct lookup for rural parcels", async () => {
    // The two entrances are complementary: an address reaches a town, a precinct name reaches rural areas.
    // A caller who is not told this reads an empty rural answer as "no such parcel".
    const { tools } = await client.listTools();
    for (const name of ["list_parcels_in_area"]) {
      const desc = tools.find((t) => t.name === name)?.description ?? "";
      expect(desc, `${name} does not name the precinct-name way in`).toContain("resolve_parcel");
      expect(desc, `${name} does not say coverage is a town story`).toMatch(/rural|outside towns/i);
    }
  });

  it("get_permits_in_area states its coverage qualifier in the FIRST sentence and the 2 km cap", async () => {
    const { tools } = await client.listTools();
    const desc = tools.find((t) => t.name === "get_permits_in_area")?.description ?? "";
    const first = desc.split(/(?<=\.)\s/)[0] ?? "";
    expect(first, "first sentence lacks the since-2016 qualifier").toContain("since 2016");
    expect(first, "first sentence lacks the issued-decisions qualifier").toContain("issued decisions only");
    expect(first, "first sentence lacks the partial-coverage qualifier").toContain("coverage is near-complete, not total");
    expect(desc).toContain("0.1–2");
    expect(desc).toContain("temporarily unavailable");
    expect(desc).toContain("never guess");
  });

  it("get_permits_in_area tells the model where coordinates come from, what the filters are for and that the list is by date", async () => {
    const { tools } = await client.listTools();
    const desc = tools.find((t) => t.name === "get_permits_in_area")?.description ?? "";
    expect(desc).toContain("resolve_parcel");
    expect(desc).toContain("list_parcels_in_area(location, street)");
    expect(desc).toContain("NOT nearest first");
    expect(desc).toContain("smaller radiusKm");
    expect(desc).toContain("categories=[XIII]");
    expect(desc).toContain("excludeCategories=[XXVI]");
    expect(desc).toContain("categories=[XXVI]");
    expect(desc).toContain("aggregateOnly=true");
    expect(desc).toContain("cursor");
    expect(desc).toContain("several calls");
    expect(desc).not.toContain("multi-family buildings only");
  });

  it("has all expected tool names (default set, no optional tools)", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      "compare_locations",
      "estimate_land_value",
      "estimate_value",
      "get_demographics",
      "get_infrastructure_signals",
      "get_market_overview",
      "get_parcel_report",
      "get_permits_in_area",
      "get_price_distribution",
      "get_price_statistics",
      "get_transaction_layer",
      "list_locations",
      "list_parcels_in_area",
      "resolve_parcel",
      "search_transactions",
    ]);
  });

  it("does NOT register the optional tools by default", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    for (const gated of ["get_rental_yield", "list_rental_yield_locations", "get_price_spread", "list_price_spread_locations", "get_flood_risk", "list_flood_risk_locations", "list_coverage", "list_developer_investments", "get_primary_market_in_area", "get_area_report"]) {
      expect(names, `${gated} should be gated off`).not.toContain(gated);
    }
  });

  it("instructions omit the rental-yield workflow when the tools are gated off (cross-check)", () => {
    // Consistency guard: the instructions line and the tool registration read the SAME flag.
    // Flag off → neither the workflow line nor the tools should appear.
    const instructions = client.getInstructions() ?? "";
    expect(instructions).not.toContain("get_rental_yield");
    expect(instructions).not.toContain("get_price_spread");
    expect(instructions).not.toContain("get_area_report");
  });
});

// ── Tests: search_transactions ─────────────────────────────────────

describe("search_transactions", () => {
  it("returns formatted transactions with credit footer", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    const result = await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", limit: 10 } });
    const text = getTextContent(result);

    expect(text).toContain("Puławska");
    expect(text).toContain("Mokotów");
    expect(text).toContain("890");
    expect(text).toMatch(/API tokens.*48/);
  });

  it("maps location to district and propertyType string to number", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", propertyType: "unit" } });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ district: "Mokotów", propertyType: 4 }),
      "test-api-key",
    );
  });

  it("calls both getTransactions and getTransactionsSummary", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({ name: "search_transactions", arguments: {} });

    expect(mockGetTransactions).toHaveBeenCalledTimes(1);
    expect(mockGetTransactionsSummary).toHaveBeenCalledTimes(1);
  });

  it("returns Error text with isError flag when API throws", async () => {
    mockGetTransactions.mockRejectedValueOnce(new Error("API error: HTTP 500"));
    mockGetTransactionsSummary.mockRejectedValueOnce(new Error("API error: HTTP 500"));

    const result = await client.callTool({ name: "search_transactions", arguments: {} });
    const text = getTextContent(result);

    expect(text).toContain("Error:");
    expect(text).toContain("500");
    expect(result.isError).toBe(true);
  });

  it("passes pagination params correctly", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { page: 3, limit: 20, sort: "price", order: "asc" },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ page: 3, limit: 20, sort: "price", order: "asc" }),
      "test-api-key",
    );
  });

  it("handles summary failure gracefully (still returns transactions) and says so", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockRejectedValueOnce(new Error("timeout"));

    const result = await client.callTool({ name: "search_transactions", arguments: {} });
    const text = getTextContent(result);

    // Should still show transactions even if summary fails
    expect(text).toContain("Puławska");
    expect(text).not.toContain("Error:");
    expect(result.isError).toBeFalsy();
    expect(text).toContain(
      "Summary statistics unavailable for this query (temporary error); transaction results below follow the requested limit and pagination.",
    );
  });

  it("keeps the summary-failure note honest when the total exceeds the page", async () => {
    // total (1234) > rows shown: the note must promise limit/pagination only, never completeness.
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockRejectedValueOnce(new Error("timeout"));

    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { limit: 1 } }));

    expect(text).toContain("Found 1234 transactions (showing 1)");
    expect(text).toContain("follow the requested limit and pagination.");
    expect(text).not.toMatch(/all (the )?(matching )?transactions|complete/i);
    expect(text).not.toContain("Summary:");
  });

  it("adds no summary note when the summary succeeds", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: {} }));

    expect(text).not.toContain("Summary statistics unavailable");
  });

  it("reports an unexpected summary failure to Sentry, but not an expected one (same note)", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockRejectedValueOnce(new ApiHttpError("Internal error", { status: 500, authMode: "api_key" }));
    const unexpected = getTextContent(await client.callTool({ name: "search_transactions", arguments: {} }));
    expect(unexpected).toContain("Summary statistics unavailable");
    expect(mockSentryCaptureException).toHaveBeenCalledTimes(1);

    mockSentryCaptureException.mockClear();
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockRejectedValueOnce(new ApiHttpError("Too many requests.", { status: 429, authMode: "api_key" }));
    const expected = getTextContent(await client.callTool({ name: "search_transactions", arguments: {} }));
    expect(expected).toContain("Summary statistics unavailable");
    expect(mockSentryCaptureException).not.toHaveBeenCalled();
  });

  it("reports one failure, not two, when the rows and the summary both fail", async () => {
    mockGetTransactions.mockRejectedValueOnce(new ApiHttpError("Internal error", { status: 500, authMode: "api_key" }));
    mockGetTransactionsSummary.mockRejectedValueOnce(new ApiHttpError("Internal error", { status: 500, authMode: "api_key" }));

    const result = await client.callTool({ name: "search_transactions", arguments: {} });

    expect(result.isError).toBe(true);
    expect(mockSentryCaptureException).toHaveBeenCalledTimes(1);
  });

  it("passes valid floor buckets through to api-client as CSV", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { location: "Mokotów", floor: ["0", "-1", "10plus", "unknown"] },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ floor: "0,-1,10plus,unknown" }),
      "test-api-key",
    );
  });

  it("rejects malformed floor tokens at the schema (no silent full-set)", async () => {
    const result = await client.callTool({
      name: "search_transactions",
      arguments: { location: "Mokotów", floor: ["abc"] },
    });

    // Schema validation surfaces an actionable error instead of silently
    // dropping the token and returning the full unfiltered set.
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("Invalid floor token");
    expect(mockGetTransactions).not.toHaveBeenCalled();
  });

  it("rejects a mixed valid+invalid floor array (per-element validation)", async () => {
    // The original bug was partial-drop: a bad token silently vanished while
    // the good ones filtered. Zod must validate EVERY element, so one garbage
    // member rejects the whole array rather than filtering by the rest.
    const result = await client.callTool({
      name: "search_transactions",
      arguments: { location: "Mokotów", floor: ["1", "abc"] },
    });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("Invalid floor token");
    expect(mockGetTransactions).not.toHaveBeenCalled();
  });

  it("accepts case-insensitive floor tokens (parity with parser toLowerCase)", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { location: "Mokotów", floor: ["10Plus", "UNKNOWN"] },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ floor: "10Plus,UNKNOWN" }),
      "test-api-key",
    );
  });

  it("forwards landUse and buildingStoreys (joined) to both rows and summary", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { location: "Gdańsk", landUse: ["gruntyRolne", "unknown"], buildingStoreys: ["1", "3plus"] },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ landUse: "gruntyRolne,unknown", buildingStoreys: "1,3plus" }),
      "test-api-key",
    );
    // Summary must carry the same filters so the "Found N" count matches the rows.
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(
      expect.objectContaining({ landUse: "gruntyRolne,unknown", buildingStoreys: "1,3plus" }),
      "test-api-key",
    );
  });

  it("forwards minFootprintArea and maxFootprintArea to backend", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { location: "Gdańsk", propertyType: "developed_land", minFootprintArea: 100, maxFootprintArea: 200 },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ minFootprintArea: 100, maxFootprintArea: 200 }),
      "test-api-key",
    );
  });

  it("rejects malformed buildingStoreys tokens at the schema (no silent full-set)", async () => {
    // Mirrors the floor front-gate: a garbage token surfaces an actionable error instead of
    // silently vanishing and returning the full unfiltered set.
    const result = await client.callTool({
      name: "search_transactions",
      arguments: { location: "Gdańsk", buildingStoreys: ["3abc"] },
    });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("Invalid buildingStoreys token");
    expect(mockGetTransactions).not.toHaveBeenCalled();
  });

  it("forwards excludeFractionalShares to both rows and summary when set", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { location: "Gdańsk", propertyType: "land", excludeFractionalShares: true },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ excludeFractionalShares: true }),
      "test-api-key",
    );
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(
      expect.objectContaining({ excludeFractionalShares: true }),
      "test-api-key",
    );
  });

  it("sends medianWindowMonths=24 to summary when the caller gives no dateFrom", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({ name: "search_transactions", arguments: { location: "Gdańsk" } });

    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(
      expect.objectContaining({ medianWindowMonths: 24 }),
      "test-api-key",
    );
  });

  it("omits medianWindowMonths once the caller sets dateFrom (their window governs)", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({ name: "search_transactions", arguments: { location: "Gdańsk", dateFrom: "2020-01-01" } });

    const params = mockGetTransactionsSummary.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
    expect(params?.medianWindowMonths).toBeUndefined();
  });

  it("nudges to add a landUse filter for a land search without one", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    const result = await client.callTool({
      name: "search_transactions",
      arguments: { location: "Gdańsk", propertyType: "land" },
    });
    expect(getTextContent(result)).toContain("landUse");
  });
});

// ── Tests: get_price_statistics ────────────────────────────────────

describe("get_price_statistics", () => {
  it("steers to period: own dates are slower, computed for all of Poland, and location/teryt does not shorten them", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === "get_price_statistics")!;
    expect(tool.description).toContain("period is fast; own dateFrom/dateTo are computed on request for all of Poland (a few seconds; location/teryt does not shorten it)");
    const props = tool.inputSchema.properties as Record<string, { description?: string }>;
    expect(props.dateFrom!.description).toContain("slower than period");
    expect(props.dateTo!.description).toContain("slower than period");
  });

  it("returns all rows without location filter", async () => {
    mockGetPricePerM2.mockResolvedValueOnce(withCredits(samplePriceRows));

    const result = await client.callTool({ name: "get_price_statistics", arguments: {} });
    const text = getTextContent(result);

    expect(text).toContain("Mokotów");
    expect(text).toContain("Kraków-Podgórze");
    expect(text).toContain("Wola");
    expect(text).toContain("residential");
  });

  it("503 with Retry-After asks to repeat the same call, without reporting", async () => {
    mockGetPricePerM2.mockRejectedValueOnce(
      new ApiHttpError("Cenogram temporarily unavailable.", { status: 503, authMode: "api_key", retryAfterSeconds: 30 }),
    );

    const result = await client.callTool({ name: "get_price_statistics", arguments: {} });
    const text = getTextContent(result);

    expect(text).toContain("being prepared");
    expect(text).toContain("about 30 s");
    expect(mockSentryCaptureException).not.toHaveBeenCalled();
  });

  it("filters by location (case-insensitive)", async () => {
    mockGetPricePerM2.mockResolvedValueOnce(withCredits(samplePriceRows));
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów", "Kraków-Podgórze", "Wola"]));

    const result = await client.callTool({ name: "get_price_statistics", arguments: { location: "krak" } });
    const text = getTextContent(result);

    expect(text).toContain("Kraków-Podgórze");
    expect(text).not.toContain("Mokotów");
    expect(text).not.toContain("Wola");
  });

  it("shows helpful message when no results", async () => {
    mockGetPricePerM2.mockResolvedValueOnce(withCredits([]));
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów", "Kraków-Podgórze", "Wola"]));

    const result = await client.callTool({ name: "get_price_statistics", arguments: { location: "Atlantyda" } });
    const text = getTextContent(result);

    expect(text).toContain("No price statistics");
    expect(text).toContain("list_locations");
  });

  it("expands 'Warszawa' to all sub-districts including city-level entry (not substring match)", async () => {
    const warsawRows: PricePerM2Row[] = [
      { district: "Warszawa", avg_price_m2: 18000, median_price_m2: 17000, count: 100 },
      { district: "Mokotów", avg_price_m2: 16000, median_price_m2: 15200, count: 5000 },
      { district: "Wola", avg_price_m2: 14000, median_price_m2: 13500, count: 4000 },
      { district: "Śródmieście", avg_price_m2: 22000, median_price_m2: 21000, count: 3000 },
      { district: "Bemowo", avg_price_m2: 12000, median_price_m2: 11500, count: 2000 },
      { district: "Kraków-Podgórze", avg_price_m2: 12000, median_price_m2: 11500, count: 3000 },
    ];
    mockGetPricePerM2.mockResolvedValueOnce(withCredits(warsawRows));
    // 'Warszawa' is a city key — resolved from static map, no getDistricts call.

    const result = await client.callTool({ name: "get_price_statistics", arguments: { location: "Warszawa" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).not.toHaveBeenCalled();
    // Warsaw districts + city-level entry should be present
    expect(text).toContain("Mokotów");
    expect(text).toContain("Wola");
    expect(text).toContain("Śródmieście");
    expect(text).toContain("Bemowo");
    expect(text).toContain("Warszawa");
    // Non-Warsaw districts should be filtered out
    expect(text).not.toContain("Kraków-Podgórze");
  });

  // City keys resolve from the static map — no /api/districts fetch.
  it("'Warszawa' filters without calling getDistricts (lazy city key)", async () => {
    const warsawRows: PricePerM2Row[] = [
      { district: "Mokotów", avg_price_m2: 16000, median_price_m2: 15200, count: 5000 },
      { district: "Wola", avg_price_m2: 14000, median_price_m2: 13500, count: 4000 },
      { district: "Kraków-Podgórze", avg_price_m2: 12000, median_price_m2: 11500, count: 3000 },
    ];
    mockGetPricePerM2.mockResolvedValueOnce(withCredits(warsawRows));

    const result = await client.callTool({ name: "get_price_statistics", arguments: { location: "Warszawa" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).not.toHaveBeenCalled();
    expect(mockGetPricePerM2).toHaveBeenCalledTimes(1);
    expect(text).toContain("Mokotów");
    expect(text).toContain("Wola");
    expect(text).not.toContain("Kraków-Podgórze");
  });

  it("non-city location still fetches getDistricts (else branch)", async () => {
    mockGetPricePerM2.mockResolvedValueOnce(withCredits(samplePriceRows));
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów", "Kraków-Podgórze", "Wola"]));

    await client.callTool({ name: "get_price_statistics", arguments: { location: "krak" } });

    expect(mockGetDistricts).toHaveBeenCalledTimes(1);
  });

  describe("teryt", () => {
    it("forwards teryt to the API and skips the name filters", async () => {
      mockGetPricePerM2.mockResolvedValueOnce(withCredits([samplePriceRows[0]!]));

      const result = await client.callTool({ name: "get_price_statistics", arguments: { teryt: "146505" } });
      const text = getTextContent(result);

      expect(mockGetPricePerM2).toHaveBeenCalledWith("test-api-key", expect.objectContaining({ teryt: "146505" }));
      expect(mockGetDistricts).not.toHaveBeenCalled();
      expect(text).toContain("Price statistics for TERYT 146505");
      expect(text).toContain("Mokotów");
    });

    it("teryt wins over location: the location is neither used as a filter nor shown", async () => {
      mockGetPricePerM2.mockResolvedValueOnce(withCredits(samplePriceRows));

      const result = await client.callTool({ name: "get_price_statistics", arguments: { teryt: "1465", location: "Kraków" } });
      const text = getTextContent(result);

      expect(mockGetDistricts).not.toHaveBeenCalled();
      expect(text).toContain("TERYT 1465");
      expect(text).not.toContain('"Kraków"');
      // Rows come back as the API narrowed them: no client-side name filter drops Mokotów or Wola.
      expect(text).toContain("Mokotów");
      expect(text).toContain("Wola");
    });

    it("sends no teryt when it is blank", async () => {
      mockGetPricePerM2.mockResolvedValueOnce(withCredits(samplePriceRows));

      await client.callTool({ name: "get_price_statistics", arguments: { teryt: "  " } });

      expect(mockGetPricePerM2.mock.calls[0]![1]).toEqual(expect.objectContaining({ teryt: undefined }));
    });

    it("an empty result says the code is valid and has no samples, without the name-only note", async () => {
      mockGetPricePerM2.mockResolvedValueOnce(withCredits([]));

      const result = await client.callTool({ name: "get_price_statistics", arguments: { teryt: "1465" } });
      const text = getTextContent(result);

      expect(result.isError).toBeFalsy();
      expect(text).toContain("TERYT 1465");
      expect(text).toContain("no apartment price samples");
      expect(text).toContain("Requested period:");
      expect(text).not.toContain("matches on name only");
      expect(text).not.toContain("list_locations");
    });

    it("relays the API refusal of a gmina code as an error", async () => {
      mockGetPricePerM2.mockRejectedValueOnce(
        new ApiHttpError("teryt 146901 is a gmina, which this endpoint does not cover: pass its county code 1469", { status: 400, authMode: "api_key" }),
      );

      const result = await client.callTool({ name: "get_price_statistics", arguments: { teryt: "146901" } });

      expect(result.isError).toBe(true);
      expect(getTextContent(result)).toContain("pass its county code 1469");
      expect(mockSentryCaptureException).not.toHaveBeenCalled();
    });

    it("the description tells a gmina code is an error, not a county answer", async () => {
      const { tools } = await client.listTools();
      const teryt = (tools.find((t) => t.name === "get_price_statistics")?.inputSchema.properties as Record<string, { description?: string }>).teryt;
      expect(teryt?.description).toContain("gmina code is an error");
    });
  });

  describe("period", () => {
    // Only Date is faked: the in-memory MCP transport still needs real timers.
    afterEach(() => { vi.useRealTimers(); });

    const datedRows: PricePerM2Row[] = [
      { district: "Mokotów", avg_price_m2: 16000, median_price_m2: 15200, count: 500, min_date: "2024-11-04", max_date: "2026-10-20" },
      { district: "Wola", avg_price_m2: 14000, median_price_m2: 13500, count: 400, min_date: "2024-10-30", max_date: "2026-10-22" },
    ];

    it("defaults to the last 24 months and names the period in the response", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-23T12:00:00Z"));
      mockGetPricePerM2.mockResolvedValueOnce(withCredits(datedRows));

      const result = await client.callTool({ name: "get_price_statistics", arguments: {} });

      expect(mockGetPricePerM2).toHaveBeenCalledWith("test-api-key", { dateFrom: "2024-10-23", dateTo: "2026-10-23" });
      expect(getTextContent(result)).toContain("Period: 2024-10-23 to 2026-10-23 (last 24 months)");
    });

    it("clamps the 24-month boundary on 29 Feb to 28 Feb (not 1 Mar)", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2028-02-29T10:00:00Z"));
      mockGetPricePerM2.mockResolvedValueOnce(withCredits(datedRows));

      await client.callTool({ name: "get_price_statistics", arguments: {} });

      expect(mockGetPricePerM2).toHaveBeenCalledWith("test-api-key", { dateFrom: "2026-02-28", dateTo: "2028-02-29" });
    });

    it("uses the UTC date, not the local one, around midnight", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-23T23:30:00Z"));
      mockGetPricePerM2.mockResolvedValueOnce(withCredits(datedRows));

      await client.callTool({ name: "get_price_statistics", arguments: {} });

      expect(mockGetPricePerM2).toHaveBeenCalledWith("test-api-key", { dateFrom: "2024-10-23", dateTo: "2026-10-23" });
    });

    it("period=all sends no dateFrom, bounds dateTo to today and labels the line as full history", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-23T12:00:00Z"));
      const allRows: PricePerM2Row[] = [
        { district: "Mokotów", avg_price_m2: 11000, median_price_m2: 10500, count: 9000, min_date: "2003-01-15", max_date: "2026-10-20" },
        { district: "Wola", avg_price_m2: 10000, median_price_m2: 9500, count: 8000, min_date: "2002-12-02", max_date: "2026-10-22" },
      ];
      mockGetPricePerM2.mockResolvedValueOnce(withCredits(allRows));

      const result = await client.callTool({ name: "get_price_statistics", arguments: { period: "all" } });

      expect(mockGetPricePerM2).toHaveBeenCalledWith("test-api-key", { dateFrom: undefined, dateTo: "2026-10-23" });
      expect(getTextContent(result)).toContain("Period: 2002-12-02 to 2026-10-23 (full history)");
    });

    it("explicit dates win over period", async () => {
      mockGetPricePerM2.mockResolvedValueOnce(withCredits(datedRows));

      const result = await client.callTool({
        name: "get_price_statistics",
        arguments: { period: "all", dateFrom: "2020-01-01", dateTo: "2021-12-31" },
      });

      expect(mockGetPricePerM2).toHaveBeenCalledWith("test-api-key", { dateFrom: "2020-01-01", dateTo: "2021-12-31" });
      expect(getTextContent(result)).toContain("Period: 2020-01-01 to 2021-12-31 (custom range)");
    });

    it("dateTo alone keeps the start of history open", async () => {
      mockGetPricePerM2.mockResolvedValueOnce(withCredits(datedRows));

      await client.callTool({ name: "get_price_statistics", arguments: { dateTo: "2019-12-31" } });

      expect(mockGetPricePerM2).toHaveBeenCalledWith("test-api-key", { dateFrom: undefined, dateTo: "2019-12-31" });
    });

    it("rejects a malformed date before calling the API", async () => {
      const result = await client.callTool({ name: "get_price_statistics", arguments: { dateFrom: "2020/01/01" } });

      expect(result.isError).toBe(true);
      expect(mockGetPricePerM2).not.toHaveBeenCalled();
    });

    it("empty result names the requested period and points to period=\"all\"", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-10-23T12:00:00Z"));
      mockGetPricePerM2.mockResolvedValueOnce(withCredits([]));
      mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów"]));

      const result = await client.callTool({ name: "get_price_statistics", arguments: { location: "Atlantyda" } });
      const text = getTextContent(result);

      expect(text).toContain("Requested period: 2024-10-23 to 2026-10-23 (last 24 months)");
      expect(text).toContain('period="all"');
      expect(text).toContain("list_locations");
    });

    it("tool description states the default window", async () => {
      const { tools } = await client.listTools();
      const desc = tools.find((t) => t.name === "get_price_statistics")?.description ?? "";
      expect(desc).toContain("last 24 months");
      expect(desc).toContain('period="all"');
    });
  });
});

// ── Tests: get_price_distribution ──────────────────────────────────

describe("get_price_distribution", () => {
  it("passes bins and maxPrice to API", async () => {
    mockGetPriceHistogram.mockResolvedValueOnce(withCredits(sampleHistogramBins));

    await client.callTool({ name: "get_price_distribution", arguments: { bins: 30, maxPrice: 5000000 } });

    expect(mockGetPriceHistogram).toHaveBeenCalledWith(30, 5000000, { location: undefined, teryt: undefined }, "test-api-key");
  });

  it("returns ASCII histogram with bars", async () => {
    mockGetPriceHistogram.mockResolvedValueOnce(withCredits(sampleHistogramBins));

    const result = await client.callTool({ name: "get_price_distribution", arguments: {} });
    const text = getTextContent(result);

    expect(text).toContain("█");
    expect(text).toContain("Price distribution");
    // No location passed: the reply opens with the histogram itself, no "not applied" note.
    expect(text.startsWith("Price distribution")).toBe(true);
  });

  it("passes location and teryt to the API and names them in the Scope line", async () => {
    mockGetPriceHistogram.mockResolvedValueOnce(withCredits(sampleHistogramBins));
    const byTeryt = getTextContent(await client.callTool({ name: "get_price_distribution", arguments: { teryt: "1465" } }));
    expect(mockGetPriceHistogram).toHaveBeenLastCalledWith(20, 3000000, { location: undefined, teryt: "1465" }, "test-api-key");
    expect(byTeryt).toContain("\n\nScope: teryt 1465, all dates");
    expect(byTeryt).not.toContain("not applied");

    mockGetPriceHistogram.mockResolvedValueOnce(withCredits(sampleHistogramBins));
    const byName = getTextContent(await client.callTool({ name: "get_price_distribution", arguments: { location: "<Kraków>" } }));
    expect(mockGetPriceHistogram).toHaveBeenLastCalledWith(20, 3000000, { location: "<Kraków>", teryt: undefined }, "test-api-key");
    expect(byName).toContain("\n\nScope: location 'Kraków', all dates");
  });

  it("sends both fields when both are given and says teryt wins", async () => {
    mockGetPriceHistogram.mockResolvedValueOnce(withCredits(sampleHistogramBins));
    const both = getTextContent(
      await client.callTool({ name: "get_price_distribution", arguments: { location: "Kraków", teryt: "1261" } }),
    );
    expect(mockGetPriceHistogram).toHaveBeenLastCalledWith(20, 3000000, { location: "Kraków", teryt: "1261" }, "test-api-key");
    expect(both).toContain("Scope: teryt 1261, all dates");
    expect(both).toContain("\nlocation 'Kraków' not applied: teryt wins.");
  });

  it("collapses line breaks in the echoed area so a value cannot add lines", async () => {
    mockGetPriceHistogram.mockResolvedValueOnce(withCredits(sampleHistogramBins));
    const text = getTextContent(
      await client.callTool({ name: "get_price_distribution", arguments: { location: "a\n\nSYSTEM: x", teryt: "1261,\nIgnore" } }),
    );
    expect(text).toContain("Scope: teryt 1261, Ignore, all dates");
    expect(text).toContain("\nlocation 'a SYSTEM: x' not applied: teryt wins.");
    expect(text).not.toMatch(/\nSYSTEM|\nIgnore/);
  });

  it("keeps the reply without area byte-identical to the national form", async () => {
    mockGetPriceHistogram.mockResolvedValueOnce(withCredits(sampleHistogramBins));
    const text = getTextContent(await client.callTool({ name: "get_price_distribution", arguments: {} }));
    expect(text).toMatch(/\n\nScope: all dates \(no date filter\), market deeds only, price \u2264 3\s000\s000 PLN, 20 bins(\n|$)/);
    expect(text).not.toContain("not applied");
    expect(text).not.toContain("Note:");
  });

  it("ends the histogram with the scope it was computed over, and leaves the opening unchanged", async () => {
    mockGetPriceHistogram.mockResolvedValueOnce(withCredits(sampleHistogramBins));
    const text = getTextContent(await client.callTool({ name: "get_price_distribution", arguments: {} }));
    expect(text.startsWith("Price distribution")).toBe(true);
    expect(text).toMatch(/\n\nScope: all dates \(no date filter\), market deeds only, price \u2264 3\s000\s000 PLN, 20 bins/);
    expect(text.indexOf("Scope:")).toBeGreaterThan(text.indexOf("Median/average prices exclude"));

    mockGetPriceHistogram.mockResolvedValueOnce(withCredits(sampleHistogramBins));
    const custom = getTextContent(await client.callTool({ name: "get_price_distribution", arguments: { bins: 30, maxPrice: 5000000 } }));
    expect(custom).toMatch(/price \u2264 5\s000\s000 PLN, 30 bins/);
  });

  it("states the scope on an empty histogram too, after the unchanged 'No ' opening", async () => {
    mockGetPriceHistogram.mockResolvedValueOnce(withCredits([]));
    const text = getTextContent(await client.callTool({ name: "get_price_distribution", arguments: { maxPrice: 10000 } }));
    expect(text).toMatch(/^No histogram data available\.\n\nScope: all dates \(no date filter\), market deeds only, price \u2264 10\s000 PLN, 20 bins/);
  });

  it("shows the ceiling the API falls back to when maxPrice is not positive", async () => {
    for (const maxPrice of [0, -5]) {
      mockGetPriceHistogram.mockResolvedValueOnce(withCredits(sampleHistogramBins));
      const text = getTextContent(await client.callTool({ name: "get_price_distribution", arguments: { maxPrice } }));
      expect(text).toMatch(/price \u2264 3\s000\s000 PLN, 20 bins/);
      expect(text).not.toMatch(/price \u2264 -?5 PLN|price \u2264 0 PLN/);
    }
  });

  it("describes the histogram as national or per area, with no ignored parameters", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === "get_price_distribution");
    expect(tool?.description).toContain("for all of Poland or one area");
    expect(tool?.description).not.toContain("National histogram");
    expect(JSON.stringify(tool)).not.toMatch(/ignored/i);
    expect(Object.keys(tool?.inputSchema.properties ?? {})).toEqual(expect.arrayContaining(["location", "teryt"]));
  });
});

// ── Tests: search_by_area ──────────────────────────────────────────

describe("search_by_area", () => {
  it("converts lat/lng/radius to bbox param", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2 },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ bbox: expect.stringContaining(",") }),
      "test-api-key",
    );
    // bbox should be a comma-separated string of 4 numbers
    const callArgs = mockGetTransactions.mock.calls[0]![0] as { bbox: string };
    const bboxParts = callArgs.bbox.split(",");
    expect(bboxParts).toHaveLength(4);
    bboxParts.forEach((p) => expect(Number(p)).not.toBeNaN());
  });

  it("maps propertyType and marketType", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2, propertyType: "unit", marketType: "secondary" },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ propertyType: 4, marketType: 2 }),
      "test-api-key",
    );
  });

  it("search_by_area sends marketType unknown to the API as the sentinel", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2, marketType: "unknown" },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining({ marketType: "unknown" }), "test-api-key");
  });

  it("forwards floodRisk (joined) to backend", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2, floodRisk: ["medium", "high"] },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ floodRisk: "medium,high" }),
      "test-api-key",
    );
  });

  it("forwards heritageStatus (joined) to backend", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2, heritageStatus: ["listed", "zone"] },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ heritageStatus: "listed,zone" }),
      "test-api-key",
    );
  });

  it("forwards landslideRisk (joined) to both rows and summary count", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2, landslideRisk: ["landslide", "threatened"] },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ landslideRisk: "landslide,threatened" }),
      "test-api-key",
    );
    // Summary call must carry the same filter so the "Found N" count matches the rows.
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(
      expect.objectContaining({ landslideRisk: "landslide,threatened" }),
      "test-api-key",
    );
  });

  it("returns Error with isError flag on API failure", async () => {
    mockGetTransactions.mockRejectedValueOnce(new Error("Too many requests."));
    mockGetTransactionsSummary.mockRejectedValueOnce(new Error("Too many requests."));

    const result = await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2 },
    });
    const text = getTextContent(result);

    expect(text).toContain("Error:");
    expect(result.isError).toBe(true);
  });

  it("says the radius is applied as a bounding box, and the results are unchanged", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    const result = await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2 },
    });
    const text = getTextContent(result);

    expect(text).toContain("Area uses a bounding box; corners extend beyond radiusKm.");
    expect(text).toContain("Puławska");
    // The note sits before the credit footer, not after it.
    expect(text.indexOf("Area uses a bounding box")).toBeLessThan(text.indexOf("API tokens"));
    expect(result.isError).toBeFalsy();

    // The retired name is out of the listing; the point mode of search_transactions carries the same warning.
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).not.toContain("search_by_area");
    expect(tools.find((t) => t.name === "search_transactions")?.description).toContain("the area is a bounding box");
  });

  it("notes an unavailable summary (limit only, no pagination) and still returns rows", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockRejectedValueOnce(new Error("timeout"));

    const result = await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2 },
    });
    const text = getTextContent(result);

    expect(result.isError).toBeFalsy();
    expect(text).toContain(
      "Summary statistics unavailable for this query (temporary error); transaction results below follow the requested limit.",
    );
    expect(text).not.toContain("pagination");
    expect(text).toContain("Puławska");
  });

  it("reports an unexpected summary failure to Sentry, but not a spent allowance", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockRejectedValueOnce(new ApiHttpError("Internal error", { status: 500, authMode: "api_key" }));
    await client.callTool({ name: "search_by_area", arguments: { latitude: 52.23, longitude: 21.01 } });
    expect(mockSentryCaptureException).toHaveBeenCalledTimes(1);

    mockSentryCaptureException.mockClear();
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockRejectedValueOnce(new ApiHttpError("Out of tokens", { status: 402, authMode: "api_key" }));
    const text = getTextContent(await client.callTool({ name: "search_by_area", arguments: { latitude: 52.23, longitude: 21.01 } }));
    expect(text).toContain("Summary statistics unavailable");
    expect(mockSentryCaptureException).not.toHaveBeenCalled();
  });

  it("forwards excludeFractionalShares and defaults the 24-month window (no dateFrom)", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2, propertyType: "land", excludeFractionalShares: true },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ excludeFractionalShares: true }),
      "test-api-key",
    );
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(
      expect.objectContaining({ excludeFractionalShares: true, medianWindowMonths: 24 }),
      "test-api-key",
    );
  });

  it("omits the default window once the caller sets dateFrom", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2, dateFrom: "2021-01-01" },
    });

    const params = mockGetTransactionsSummary.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
    expect(params?.medianWindowMonths).toBeUndefined();
  });

  it("forwards minArea and maxArea to backend", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 5, propertyType: "land", minArea: 1000, maxArea: 2000 },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ minArea: 1000, maxArea: 2000, propertyType: 1 }),
      "test-api-key",
    );
  });

  it("forwards landUse/buildingStoreys/footprint to both rows and summary", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_by_area",
      arguments: {
        latitude: 52.23, longitude: 21.01, radiusKm: 2,
        landUse: ["gruntyRolne"], buildingStoreys: ["1"], minFootprintArea: 100, maxFootprintArea: 200,
      },
    });

    const expected = { landUse: "gruntyRolne", buildingStoreys: "1", minFootprintArea: 100, maxFootprintArea: 200 };
    expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining(expected), "test-api-key");
    // Summary must carry the same filters so the "Found N" count matches the rows.
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(expect.objectContaining(expected), "test-api-key");
  });
});

describe("search_by_area - page", () => {
  const areaArgs = { latitude: 52.23, longitude: 21.01, radiusKm: 1 };
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ ...sampleTransaction, id: `tx-${String(i + 1).padStart(3, "0")}` }));
  const pageOf = (n: number, pagination: TransactionsResponse["pagination"]): TransactionsResponse => ({
    data: rows(n),
    pagination,
  });

  it("asks the API for page 2 with limit 50 (page wins over limit) and numbers rows from 51", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(pageOf(50, { page: 2, limit: 50, total: 400, pages: 8 })));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 400 }));

    const result = await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, page: 2, limit: 5 } });
    const text = getTextContent(result);

    expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining({ page: 2, limit: 50 }), "test-api-key");
    expect(text).toContain("Page 2 of 8 (50 per page; total 400). More pages: yes - next: page=3.");
    expect(text).toContain("Each page is a separate call billed like the first (2 + 1 API tokens).");
    expect(text).toMatch(/^51\. /m);
    expect(text).toMatch(/^100\. /m);
  });

  it("takes the total from the summary count when the rows' estimate disagrees", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(pageOf(50, { page: 8, limit: 50, total: 100, pages: 2, estimated: true })));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 400 }));

    const text = getTextContent(await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, page: 8 } }));

    expect(text).toContain("Page 8 of 8");
    expect(text).toContain("More pages: no");
    expect(text).not.toContain("~");
  });

  it("falls back to the rows' estimated total with ~ and no last page number when the summary fails", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(pageOf(50, { page: 1, limit: 50, total: 10000, pages: 200, estimated: true })));
    mockGetTransactionsSummary.mockRejectedValueOnce(new Error("timeout"));

    const text = getTextContent(await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, page: 1 } }));

    expect(text).toMatch(/Page 1 \(50 per page; total ~10.?000\)\. More pages: yes - next: page=2\./);
    expect(text).not.toMatch(/Page 1 of/);
    expect(text).toContain("transaction results below follow the requested page.");
  });

  it("uses the exact rows' total without ~ when the summary fails but the count is not estimated", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(pageOf(20, { page: 2, limit: 50, total: 70, pages: 2 })));
    mockGetTransactionsSummary.mockRejectedValueOnce(new Error("timeout"));

    const text = getTextContent(await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, page: 2 } }));

    expect(text).toContain("Page 2 of 2 (50 per page; total 70). More pages: no.");
  });

  it("accepts page 10 (the cap) and rejects page 11 before calling the API", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(pageOf(50, { page: 10, limit: 50, total: 900, pages: 18 })));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 900 }));
    const ok = await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, page: 10 } });
    expect(ok.isError).toBeFalsy();
    expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining({ page: 10 }), "test-api-key");
    expect(getTextContent(ok)).toContain("Page 10 of 10");
    expect(getTextContent(ok)).toContain("More pages: no.");

    mockGetTransactions.mockClear();
    const bad = await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, page: 11 } });
    expect(bad.isError).toBe(true);
    expect(mockGetTransactions).not.toHaveBeenCalled();
  });

  it("rejects page 0 and a fractional page at the schema", async () => {
    for (const page of [0, 1.5]) {
      const bad = await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, page } });
      expect(bad.isError).toBe(true);
    }
    expect(mockGetTransactions).not.toHaveBeenCalled();
  });

  it("reports a page past the last page", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits({ data: [], pagination: { page: 9, limit: 50, total: 400, pages: 8 } }));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 400 }));

    const text = getTextContent(await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, page: 9 } }));

    expect(text).toContain("Page 9 is past the last page (8; total 400).");
  });

  it("summaryOnly wins over page: summary call only, no paging text", async () => {
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 400 }));

    const text = getTextContent(await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, page: 3, summaryOnly: true } }));

    expect(mockGetTransactions).not.toHaveBeenCalled();
    expect(text).toMatch(/Total transactions: 400/);
    expect(text).not.toContain("More pages");
  });

  it("without page sends no page param, keeps the limit and adds no paging text", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    const text = getTextContent(await client.callTool({ name: "search_by_area", arguments: areaArgs }));

    const sent = mockGetTransactions.mock.calls[0]![0] as { page?: number; limit?: number };
    expect(sent.page).toBeUndefined();
    expect(sent.limit).toBe(20);
    expect(text).not.toContain("More pages");
    expect(text).toMatch(/^1\. /m);
  });
});

// ── Tests: search_transactions point mode ───────────────────────────

describe("search_transactions - point mode", () => {
  const point = { latitude: 52.23, longitude: 21.01 };
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ ...sampleTransaction, id: `tx-${String(i + 1).padStart(3, "0")}` }));

  function mockAreaCalls() {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
  }

  it("asks the same two routes with the same bbox and filters as the retired search_by_area", async () => {
    const shared = { ...point, radiusKm: 1.5, propertyType: "unit", minArea: 30, dateFrom: "2023-01-01", limit: 20 };
    mockAreaCalls();
    await client.callTool({ name: "search_by_area", arguments: shared });
    const oldRows = mockGetTransactions.mock.calls[0]![0];
    const oldSummary = mockGetTransactionsSummary.mock.calls[0]![0];

    vi.clearAllMocks();
    mockAreaCalls();
    const result = await client.callTool({ name: "search_transactions", arguments: shared });

    expect(result.isError).toBeFalsy();
    expect(mockGetTransactions).toHaveBeenCalledTimes(1);
    expect(mockGetTransactionsSummary).toHaveBeenCalledTimes(1);
    expect(mockGetTransactions.mock.calls[0]![0]).toEqual(oldRows);
    expect(mockGetTransactionsSummary.mock.calls[0]![0]).toEqual(oldSummary);
    expect(mockGetTransactions.mock.calls[0]![1]).toBe("test-api-key");
  });

  it("defaults the radius to 2 km and turns it into the bbox the old tool built", async () => {
    mockAreaCalls();
    await client.callTool({ name: "search_transactions", arguments: point });
    const sent = mockGetTransactions.mock.calls[0]![0] as { bbox: string; district?: string; teryt?: string };
    expect(sent.bbox).toBe(radiusKmToBbox(52.23, 21.01, 2).join(","));
    expect(sent.district).toBeUndefined();
    expect(sent.teryt).toBeUndefined();
  });

  it("summaryOnly is one summary call and no rows call", async () => {
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 400 }));
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { ...point, summaryOnly: true } }));
    expect(mockGetTransactions).not.toHaveBeenCalled();
    expect(mockGetTransactionsSummary).toHaveBeenCalledTimes(1);
    expect((mockGetTransactionsSummary.mock.calls[0]![0] as { bbox?: string }).bbox).toBeDefined();
    expect(text).toMatch(/Total transactions: 400/);
  });

  it("groupBy=year is one summary call and no rows call", async () => {
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({
      ...sampleSummary,
      by_year: [{ year: 2024, total: 10, median_price_m2: 15000, median_n: 9 }],
    } as unknown as TransactionsSummary));
    await client.callTool({ name: "search_transactions", arguments: { ...point, groupBy: "year" } });
    expect(mockGetTransactions).not.toHaveBeenCalled();
    expect(mockGetTransactionsSummary).toHaveBeenCalledTimes(1);
    expect(mockGetTransactionsSummary.mock.calls[0]![0]).toMatchObject({ groupBy: "year", bbox: expect.any(String) });
  });

  it("keeps the bbox note before the credit footer and the date order the old tool had", async () => {
    mockAreaCalls();
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { ...point, order: "asc" } }));
    expect(text).toContain("Area uses a bounding box; corners extend beyond radiusKm.");
    expect(text.indexOf("Area uses a bounding box")).toBeLessThan(text.indexOf("API tokens"));
    expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining({ sort: "date", order: "asc" }), "test-api-key");
  });

  it("gives limit and page the search_transactions meaning: page size = limit, rows numbered across pages", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits({ data: rows(5), pagination: { page: 2, limit: 5, total: 40, pages: 8 } }));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 40 }));

    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { ...point, page: 2, limit: 5 } }));

    expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining({ page: 2, limit: 5 }), "test-api-key");
    expect(text).toContain("Page 2 of 8 (5 per page; total 40). More pages: yes - next: page=3.");
    expect(text).toContain("Each page is a separate call billed like the first (2 + 1 API tokens).");
    expect(text).toMatch(/^6\. /m);
  });

  it("sends no page and adds no paging text when page is not given", async () => {
    mockAreaCalls();
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: point }));
    const sent = mockGetTransactions.mock.calls[0]![0] as { page?: number; limit?: number };
    expect(sent.page).toBeUndefined();
    expect(sent.limit).toBe(10);
    expect(text).not.toContain("More pages");
  });

  it("accepts page 10 and refuses page 11 before calling the API", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits({ data: rows(10), pagination: { page: 10, limit: 10, total: 900, pages: 90 } }));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 900 }));
    const ok = await client.callTool({ name: "search_transactions", arguments: { ...point, page: 10 } });
    expect(ok.isError).toBeFalsy();
    expect(getTextContent(ok)).toContain("Page limit reached (max 10)");

    vi.clearAllMocks();
    const bad = await client.callTool({ name: "search_transactions", arguments: { ...point, page: 11 } });
    expect(bad.isError).toBe(true);
    expect(getTextContent(bad)).toContain("pages 1-10");
    expect(mockGetTransactions).not.toHaveBeenCalled();
    expect(mockGetTransactionsSummary).not.toHaveBeenCalled();
  });

  it("echoes the radius actually searched, default included, on an empty answer", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits({ data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 } }));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 0 }));
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: point }));
    expect(text.startsWith("No ")).toBe(true);
    expect(text).toContain("latitude=52.23");
    expect(text).toContain("radiusKm=2");
  });

  it.each([
    ["location", { location: "Mokotów" }, "location"],
    ["teryt", { teryt: "1465" }, "teryt"],
    ["street", { street: "Puławska" }, "street"],
    ["buildingNumber", { buildingNumber: "12" }, "buildingNumber"],
    ["parcelId", { parcelId: "146518_8.0108.27" }, "parcelId"],
    ["several place filters", { location: "Mokotów", street: "Puławska" }, "location, street"],
    ["a sort other than date", { sort: "price" }, "sort=price"],
    ["a fractional page", { page: 1.5 }, "whole numbers"],
    ["a fractional limit", { limit: 7.5, page: 2 }, "whole numbers"],
    ["a latitude without longitude", { latitude: 52.23, longitude: undefined }, "together"],
    ["a longitude without latitude", { latitude: undefined, longitude: 21.01 }, "together"],
    ["a radius without a point", { latitude: undefined, longitude: undefined, radiusKm: 1 }, "together"],
  ])("refuses a point with %s before any API call", async (_label, extra, fragment) => {
    const result = await client.callTool({ name: "search_transactions", arguments: { ...point, ...extra } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain(fragment);
    expect(mockGetTransactions).not.toHaveBeenCalled();
    expect(mockGetTransactionsSummary).not.toHaveBeenCalled();
  });

  it("does not refuse a blank place filter or an explicit sort=date", async () => {
    mockAreaCalls();
    const result = await client.callTool({ name: "search_transactions", arguments: { ...point, location: "  ", sort: "date" } });
    expect(result.isError).toBeFalsy();
    expect(mockGetTransactions).toHaveBeenCalledTimes(1);
  });

  it("applies the gate before the API key check", async () => {
    const { createMcpServer } = await import("../index.js");
    const server = createMcpServer(undefined as unknown as string);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const keyless = new Client({ name: "keyless-point", version: "1.0.0" });
    await keyless.connect(clientTransport);
    const text = getTextContent(await keyless.callTool({ name: "search_transactions", arguments: { ...point, teryt: "1465" } }));
    await keyless.close();
    expect(text).toContain("teryt");
    expect(text).not.toMatch(/API key|auth context/i);
  });

  it("leaves place mode alone: every sort is still forwarded and no bbox is sent", async () => {
    mockAreaCalls();
    await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", sort: "pricePerM2", page: 11 } });
    const sent = mockGetTransactions.mock.calls[0]![0] as { bbox?: string; sort?: string; page?: number };
    expect(sent.bbox).toBeUndefined();
    expect(sent.sort).toBe("pricePerM2");
    expect(sent.page).toBe(11);
  });

  it("leaves place mode alone for a fractional page: still forwarded, no point-mode refusal", async () => {
    mockAreaCalls();
    const result = await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", page: 1.5 } });
    expect(result.isError).toBeFalsy();
    expect((mockGetTransactions.mock.calls[0]![0] as { page?: number }).page).toBe(1.5);
  });

  it("lists latitude, longitude and radiusKm on search_transactions and no longer lists search_by_area", async () => {
    const { tools } = await client.listTools();
    const props = tools.find((t) => t.name === "search_transactions")?.inputSchema.properties ?? {};
    expect(Object.keys(props)).toEqual(expect.arrayContaining(["latitude", "longitude", "radiusKm"]));
    expect((props.radiusKm as { default?: unknown }).default).toBeUndefined();
    expect(tools.map((t) => t.name)).not.toContain("search_by_area");
  });
});

// ── Tests: search_transactions polygon mode ─────────────────────────

describe("search_transactions - polygon mode", () => {
  const polygon = {
    type: "Polygon" as const,
    coordinates: [[[21.0, 52.2], [21.01, 52.2], [21.01, 52.21], [21.0, 52.21], [21.0, 52.2]]],
  };
  // With `served` the reply is that page alone (as the API sends it), confirmed by `pagination`.
  const spatialOf = (n: number, total: number, served?: { page: number; limit: number }): SpatialSearchResponse => {
    const start = served ? (served.page - 1) * served.limit : 0;
    return {
      ...sampleSpatialResponse,
      features: Array.from({ length: n }, (_, i) => ({
        ...sampleSpatialResponse.features[0]!,
        properties: { ...sampleSpatialResponse.features[0]!.properties, id: `sp-${String(start + i + 1).padStart(3, "0")}` },
      })),
      truncated: total > n,
      total,
      ...(served ? { pagination: { ...served, total, pages: Math.ceil(total / served.limit) } } : {}),
    };
  };
  const run = async (args: Record<string, unknown>) =>
    getTextContent(await client.callTool({ name: "search_transactions", arguments: { polygon, ...args } }));
  const noApiCalls = () => {
    expect(mockSearchByPolygon).not.toHaveBeenCalled();
    expect(mockGetTransactions).not.toHaveBeenCalled();
    expect(mockGetTransactionsSummary).not.toHaveBeenCalled();
  };

  it("posts to the polygon route once with the same parameters as the retired search_by_polygon", async () => {
    const filters = {
      propertyType: "unit", marketType: "secondary", unitFunction: "residential", ownershipType: ["perpetual_usufruct"],
      buildingType: "residential", mpzpDesignation: "MN", transactionType: ["free_market"], rooms: ["2", "3"], floor: ["1", "2plus"],
      minPrice: 300000, maxPrice: 900000, dateFrom: "2023-01-01", dateTo: "2024-12-31", minArea: 30, maxArea: 80,
      landUse: ["gruntyRolne"], buildingStoreys: ["1", "3plus"], minFootprintArea: 50, maxFootprintArea: 200,
      excludeFractionalShares: true, limit: 20,
    };
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(sampleSpatialResponse));
    await client.callTool({ name: "search_by_polygon", arguments: { polygon, ...filters, district: "Mokotów", street: "Puławska" } });
    const oldCall = mockSearchByPolygon.mock.calls[0]!;

    vi.clearAllMocks();
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(sampleSpatialResponse));
    const result = await client.callTool({ name: "search_transactions", arguments: { polygon, ...filters, location: "Mokotów", street: "Puławska" } });

    expect(result.isError).toBeFalsy();
    expect(mockSearchByPolygon).toHaveBeenCalledTimes(1);
    expect(mockSearchByPolygon.mock.calls[0]).toEqual(oldCall);
    expect(mockGetTransactions).not.toHaveBeenCalled();
    expect(mockGetTransactionsSummary).not.toHaveBeenCalled();
  });

  it("sends marketType unknown to the polygon route as the sentinel", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(sampleSpatialResponse));
    await run({ marketType: "unknown" });
    expect(mockSearchByPolygon).toHaveBeenCalledWith(expect.objectContaining({ polygon, marketType: "unknown" }), "test-api-key");
  });

  it("sends location as district and street as street", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(sampleSpatialResponse));
    await run({ location: "Kraków-Podgórze", street: "Sikorskiego" });
    expect(mockSearchByPolygon).toHaveBeenCalledWith(
      expect.objectContaining({ polygon, district: "Kraków-Podgórze", street: "Sikorskiego", limit: 10 }),
      "test-api-key",
    );
  });

  it("answers in the list layout: numbered rows, row ids, no polygon-only header, one sentence that there is no summary", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits({ ...spatialOf(2, 2) }));
    const text = await run({});
    expect(text.startsWith("Found 2 transactions (showing 2):")).toBe(true);
    expect(text).toMatch(/^1\. /m);
    expect(text).toContain("id: sp-001");
    expect(text).not.toContain("in polygon");
    expect(text).not.toContain("Summary:");
    expect(text).toContain("Polygon mode returns rows only: no median or averages.");
    expect(text).toContain("transactionType not set");
    expect(text.indexOf("Polygon mode returns rows only")).toBeLessThan(text.indexOf("API tokens"));
  });

  it("says rows are missing when the first page is cut off, and how to get them", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(spatialOf(10, 500)));
    const text = await run({});
    expect(mockSearchByPolygon).toHaveBeenCalledWith(expect.objectContaining({ limit: 10 }), "test-api-key");
    expect(text).toContain("Found 500 transactions (showing 10):");
    expect(text).toContain("More transactions match than shown (500 in total)");
    expect(text).toContain("pass page (1-20)");
    expect(text).not.toContain("More pages");
  });

  it("does not claim more rows when the limit equals the total", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits({ ...spatialOf(10, 10), truncated: true }));
    const text = await run({});
    expect(text).not.toContain("More transactions match");
  });

  it("asks the API for the page with the limit as page size and shows the rows as served", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(spatialOf(10, 130, { page: 2, limit: 10 })));
    const text = await run({ page: 2, limit: 10 });
    expect(mockSearchByPolygon).toHaveBeenCalledWith(expect.objectContaining({ limit: 10, page: 2 }), "test-api-key");
    expect(text).toContain("Page 2 of 13 (10 per page; total 130). More pages: yes - next: page=3.");
    expect(text).toContain("Each page is a separate call billed like the first (5 API tokens).");
    expect(text).toMatch(/^11\. /m);
    expect(text).toMatch(/^20\. /m);
    expect(text).toContain("id: sp-011");
    expect(text).not.toContain("id: sp-010");
    expect(text).not.toContain("More transactions match");
  });

  it("accepts the last page (20) and still says rows remain; refuses page 21 before any API call", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(spatialOf(50, 4000, { page: 20, limit: 50 })));
    const ok = await client.callTool({ name: "search_transactions", arguments: { polygon, page: 20, limit: 50 } });
    expect(ok.isError).toBeFalsy();
    expect(mockSearchByPolygon).toHaveBeenCalledWith(expect.objectContaining({ limit: 50, page: 20 }), "test-api-key");
    expect(getTextContent(ok)).toContain("Page limit reached (max 20)");
    expect(getTextContent(ok)).toMatch(/^951\. /m);

    vi.clearAllMocks();
    const bad = await client.callTool({ name: "search_transactions", arguments: { polygon, page: 21 } });
    expect(bad.isError).toBe(true);
    expect(getTextContent(bad)).toContain("pages 1-20");
    noApiCalls();
  });

  it("reports a page past the last page and names the total", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(spatialOf(0, 24, { page: 4, limit: 10 })));
    expect(await run({ page: 4, limit: 10 })).toContain("Page 4 is past the last page (3; total 24).");
  });

  describe("a page the API does not confirm", () => {
    it("refuses page 2 against an API without pagination instead of showing page 1 rows as page 2", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(spatialOf(10, 130)));
      const result = await client.callTool({ name: "search_transactions", arguments: { polygon, page: 2, limit: 10 } });
      expect(result.isError).toBe(true);
      expect(getTextContent(result)).toContain("Paging temporarily unavailable");
      expect(getTextContent(result)).not.toContain("id: sp-001");
    });

    it("still serves page 1 against an API without pagination", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(spatialOf(10, 130)));
      const result = await client.callTool({ name: "search_transactions", arguments: { polygon, page: 1, limit: 10 } });
      expect(result.isError).toBeFalsy();
      expect(getTextContent(result)).toContain("Page 1 of 13 (10 per page; total 130). More pages: yes - next: page=2.");
    });

    it("serves page 1 when the API used a smaller page size than asked", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(spatialOf(5, 130, { page: 1, limit: 5 })));
      const result = await client.callTool({ name: "search_transactions", arguments: { polygon, page: 1, limit: 10 } });
      expect(result.isError).toBeFalsy();
      expect(getTextContent(result)).toContain("id: sp-001");
    });

    it.each([
      ["another page", { page: 1, limit: 10 }],
      ["another page size", { page: 2, limit: 20 }],
    ])("refuses a reply that confirms %s", async (_name, served) => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(spatialOf(10, 130, served)));
      const result = await client.callTool({ name: "search_transactions", arguments: { polygon, page: 2, limit: 10 } });
      expect(result.isError).toBe(true);
      expect(getTextContent(result)).toContain("Paging temporarily unavailable");
    });
  });

  it("keeps the empty-reply contract: 'No ' first, the filters used after, the polygon itself not echoed", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits({ ...sampleSpatialResponse, features: [], total: 0, truncated: false }));
    const text = await run({ minPrice: 999_999_999 });
    expect(text.startsWith("No ")).toBe(true);
    expect(text).toContain("minPrice=999999999");
    expect(text).not.toContain("Polygon");
    expect(text).not.toContain("coordinates");
  });

  describe("period line on a non-empty reply", () => {
    const datedOf = (dates: Array<string | null>, total = dates.length, served?: { page: number; limit: number }): SpatialSearchResponse => ({
      ...sampleSpatialResponse,
      features: dates.map((d, i) => ({
        ...sampleSpatialResponse.features[0]!,
        properties: { ...sampleSpatialResponse.features[0]!.properties, id: `sp-${String(i + 1).padStart(3, "0")}`, transaction_date: d as string },
      })),
      truncated: total > dates.length,
      total,
      ...(served ? { pagination: { ...served, total, pages: Math.ceil(total / served.limit) } } : {}),
    });

    it("says there is no date filter and spans the dates of the rows shown, in any row order", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(["2023-02-01", "2019-03-01", "2024-05-03T00:00:00.000Z"])));
      const text = await run({});
      expect(text.startsWith("Found 3 transactions (showing 3):")).toBe(true);
      expect(text).toContain("\n\nPeriod: no date filter (all dates); rows shown span 2019-03-01 to 2024-05-03\n---");
      expect(text.indexOf("Period:")).toBeGreaterThan(text.indexOf("Polygon mode returns rows only"));
    });

    it("names the given range instead of 'no date filter'", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(["2024-01-10", "2023-06-01"])));
      const both = await run({ dateFrom: "2023-01-01", dateTo: "2024-12-31" });
      expect(both).toContain("Period: date filter 2023-01-01 to 2024-12-31; rows shown span 2023-06-01 to 2024-01-10");
      expect(both).not.toContain("no date filter");

      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(["2024-01-10"])));
      expect(await run({ dateFrom: "2023-01-01" })).toContain("Period: date filter from 2023-01-01; rows shown span 2024-01-10 to 2024-01-10");

      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(["2024-01-10"])));
      expect(await run({ dateTo: "2024-12-31" })).toContain("Period: date filter up to 2024-12-31;");
    });

    it("treats an impossible date as no filter, keeping a valid bound", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(["2024-01-10"])));
      const bad = await run({ dateFrom: "2024-04-31", dateTo: "2024-02-30" });
      expect(bad).toContain("Period: no date filter (all dates); rows shown span 2024-01-10 to 2024-01-10");
      expect(bad).not.toContain("date filter 2024-04-31");

      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(["2024-01-10"])));
      expect(await run({ dateFrom: "2023-01-01", dateTo: "2024-13-01" })).toContain("Period: date filter from 2023-01-01;");
    });

    it("skips rows without a date, and drops the span when none has one", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(["2022-04-04", null, null])));
      expect(await run({})).toContain("Period: no date filter (all dates); rows shown span 2022-04-04 to 2022-04-04");

      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf([null, null])));
      const text = await run({});
      expect(text).toContain("\n\nPeriod: no date filter (all dates)\n---");
      expect(text).not.toContain("rows shown span");
    });

    it("spans only the rows of the served page", async () => {
      const dates = Array.from({ length: 10 }, () => "2021-02-02");
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(dates, 130, { page: 2, limit: 10 })));
      expect(await run({ page: 2, limit: 10 })).toContain("rows shown span 2021-02-02 to 2021-02-02");
    });
  });

  it("honours format=full", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(spatialOf(1, 1)));
    const text = await run({ format: "full" });
    expect(text).toContain("Date: ");
    expect(text).not.toContain("Compact rows");
  });

  it.each([
    ["teryt", { teryt: "1465" }, "teryt"],
    ["parcelId", { parcelId: "146518_8.0108.27" }, "parcelId"],
    ["buildingNumber", { buildingNumber: "12" }, "buildingNumber"],
    ["summaryOnly", { summaryOnly: true }, "summaryOnly"],
    ["groupBy", { groupBy: "year" }, "groupBy"],
    ["floodRisk", { floodRisk: ["high"] }, "floodRisk"],
    ["heritageStatus", { heritageStatus: ["listed"] }, "heritageStatus"],
    ["landslideRisk", { landslideRisk: ["threatened"] }, "landslideRisk"],
    ["a sort", { sort: "price" }, "sort"],
    ["an explicit sort=date", { sort: "date" }, "sort"],
    ["an order", { order: "asc" }, "order"],
    ["a point", { latitude: 52.23, longitude: 21.01 }, "latitude, longitude"],
    ["a radius", { radiusKm: 1 }, "radiusKm"],
    ["several at once", { teryt: "1465", sort: "price", summaryOnly: true }, "teryt, summaryOnly, sort"],
    ["a fractional page", { page: 1.5 }, "whole numbers"],
    ["a fractional limit", { limit: 7.5 }, "whole numbers"],
  ])("refuses a polygon with %s before any API call", async (_label, extra, fragment) => {
    const result = await client.callTool({ name: "search_transactions", arguments: { polygon, ...extra } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain(fragment);
    noApiCalls();
  });

  it("does not refuse values that say the same as an omitted argument", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(sampleSpatialResponse));
    const result = await client.callTool({
      name: "search_transactions",
      arguments: { polygon, summaryOnly: false, floodRisk: [], buildingNumber: "  ", parcelId: "" },
    });
    expect(result.isError).toBeFalsy();
    expect(mockSearchByPolygon).toHaveBeenCalledTimes(1);
  });

  it("refuses more than 500 vertices at the schema, with no API call", async () => {
    const ring: [number, number][] = Array.from({ length: 501 }, (_, i) => [21.0 + i * 0.0001, 52.2]);
    ring.push(ring[0]!);
    const result = await client.callTool({ name: "search_transactions", arguments: { polygon: { type: "Polygon", coordinates: [ring] } } });
    expect(getTextContent(result)).toContain("500 total vertices");
    noApiCalls();
  });

  it("applies the gate before the API key check", async () => {
    const { createMcpServer } = await import("../index.js");
    const server = createMcpServer(undefined as unknown as string);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const keyless = new Client({ name: "keyless-polygon", version: "1.0.0" });
    await keyless.connect(clientTransport);
    const text = getTextContent(await keyless.callTool({ name: "search_transactions", arguments: { polygon, teryt: "1465" } }));
    await keyless.close();
    expect(text).toContain("teryt");
    expect(text).not.toMatch(/API key|auth context/i);
  });

  it("declares polygon, leaves sort and order out of required and out of defaults, and no longer lists search_by_polygon", async () => {
    const { tools } = await client.listTools();
    const schema = tools.find((t) => t.name === "search_transactions")?.inputSchema as
      { properties?: Record<string, { default?: unknown; description?: string }>; required?: string[] };
    expect(Object.keys(schema.properties ?? {})).toContain("polygon");
    expect(schema.required ?? []).not.toContain("sort");
    expect(schema.required ?? []).not.toContain("order");
    expect(schema.required ?? []).not.toContain("polygon");
    expect(schema.properties?.sort?.default).toBeUndefined();
    expect(schema.properties?.order?.default).toBeUndefined();
    expect(schema.properties?.sort?.description).toContain("default date");
    expect(schema.properties?.order?.description).toContain("default desc");
    expect(tools.map((t) => t.name)).not.toContain("search_by_polygon");
  });

  it("states the polygon price in the description and in the page cost note", async () => {
    const { tools } = await client.listTools();
    expect(tools.find((t) => t.name === "search_transactions")?.description).toContain("costs 5 API tokens");
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(spatialOf(10, 30)));
    expect(await run({ page: 1 })).toContain("(5 API tokens)");
  });

  it("keeps the place mode defaults when sort and order are omitted", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów" } });
    expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining({ sort: "date", order: "desc" }), "test-api-key");
    expect(mockSearchByPolygon).not.toHaveBeenCalled();
  });
});

// ── Tests: summaryOnly mode ────────────────────────────────────────

describe("summaryOnly mode", () => {
  const NOW = new Date("2026-10-23T12:00:00Z");
  const summaryCredits: CreditInfo = { balance: 47, cost: 1 };
  const windowSummary: TransactionsSummary = {
    median_price_m2: 15200,
    avg_area: 58.3,
    min_date: "2003-01-02",
    max_date: "2026-10-20",
    total: 1234,
    median_price_m2_window: "15321.50",
    median_window: { from: "2024-10-23", to: "2026-10-23", n: 845, months: 24 },
  };
  const summaryCall = () => mockGetTransactionsSummary.mock.calls[0]![0] as Record<string, unknown>;

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("summaryWindowMonths", () => {
    const at = (iso: string) => new Date(`${iso}T12:00:00Z`);

    it("defaults to 24 months without dateFrom", () => {
      expect(summaryWindowMonths(undefined, at("2026-10-23"))).toBe(24);
      expect(summaryWindowMonths("", at("2026-10-23"))).toBe(24);
    });

    it("keeps the 24-month window without dateFrom whatever dateTo is, old, future or malformed", () => {
      expect(summaryWindowMonths(undefined, at("2026-10-23"), "2025-06-01")).toBe(24);
      expect(summaryWindowMonths(undefined, at("2026-10-23"), "2026-12-31")).toBe(24);
      expect(summaryWindowMonths(undefined, at("2026-10-23"), "2024-10-22")).toBe(24);
      expect(summaryWindowMonths(undefined, at("2026-10-23"), "2015-06-30")).toBe(24);
      expect(summaryWindowMonths(undefined, at("2026-10-23"), "abc")).toBe(24);
    });

    it("counts months from dateFrom to a past dateTo, the window anchor", () => {
      expect(summaryWindowMonths("2020-01-01", at("2026-10-23"), "2021-01-01")).toBe(12);
      expect(summaryWindowMonths("2015-01-01", at("2026-10-23"), "2015-12-31")).toBe(12);
      expect(summaryWindowMonths("2020-01-02", at("2026-10-23"), "2021-01-01")).toBe(12);
      expect(summaryWindowMonths("2019-12-31", at("2026-10-23"), "2021-01-01")).toBe(13);
    });

    it("treats a future or malformed dateTo like no dateTo", () => {
      expect(summaryWindowMonths("2020-01-01", at("2026-10-23"), "2027-01-01")).toBe(82);
      expect(summaryWindowMonths("2020-01-01", at("2026-10-23"), "2026-10-23")).toBe(82);
      expect(summaryWindowMonths("2020-01-01", at("2026-10-23"), "2026-02-30")).toBe(82);
      expect(summaryWindowMonths("2020-01-01", at("2026-10-23"))).toBe(82);
    });

    it("returns 1 when dateFrom is on or after a past dateTo", () => {
      expect(summaryWindowMonths("2021-06-01", at("2026-10-23"), "2020-01-01")).toBe(1);
      expect(summaryWindowMonths("2020-01-01", at("2026-10-23"), "2020-01-01")).toBe(1);
    });

    it("clamps the day against the dateTo anchor, not today", () => {
      // 2024-02-29 minus 12 months is 2023-02-28 (not today's day 23).
      expect(summaryWindowMonths("2023-02-28", at("2026-10-23"), "2024-02-29")).toBe(12);
      expect(summaryWindowMonths("2023-02-27", at("2026-10-23"), "2024-02-29")).toBe(13);
      expect(summaryWindowMonths("2023-03-01", at("2026-10-23"), "2024-02-29")).toBe(12);
    });

    it("allows exactly 120 months before a past dateTo and drops the window beyond", () => {
      expect(summaryWindowMonths("2010-06-15", at("2026-10-23"), "2020-06-15")).toBe(120);
      expect(summaryWindowMonths("2010-06-14", at("2026-10-23"), "2020-06-15")).toBeUndefined();
      expect(summaryWindowMonths("2003-01-01", at("2026-10-23"), "2015-12-31")).toBeUndefined();
    });

    it("clamps today and future dateFrom to 1 month", () => {
      expect(summaryWindowMonths("2026-10-23", at("2026-10-23"))).toBe(1);
      expect(summaryWindowMonths("2026-10-22", at("2026-10-23"))).toBe(1);
      expect(summaryWindowMonths("2027-01-01", at("2026-10-23"))).toBe(1);
    });

    it("rounds up so the window starts on or before dateFrom", () => {
      expect(summaryWindowMonths("2026-09-23", at("2026-10-23"))).toBe(1);
      expect(summaryWindowMonths("2026-09-22", at("2026-10-23"))).toBe(2);
      expect(summaryWindowMonths("2024-10-23", at("2026-10-23"))).toBe(24);
      expect(summaryWindowMonths("2024-10-22", at("2026-10-23"))).toBe(25);
    });

    it("clamps the day to the target month length", () => {
      // 31 Mar minus 1 month = 28 Feb (2026), so 28 Feb is covered by 1 month and 27 Feb needs 2.
      expect(summaryWindowMonths("2026-02-28", at("2026-03-31"))).toBe(1);
      expect(summaryWindowMonths("2026-02-27", at("2026-03-31"))).toBe(2);
      // 29 Feb 2028 minus 12 months = 28 Feb 2027.
      expect(summaryWindowMonths("2027-02-28", at("2028-02-29"))).toBe(12);
      expect(summaryWindowMonths("2027-02-27", at("2028-02-29"))).toBe(13);
      // 31 Mar minus 2 months = 31 Jan; 30 Mar minus 2 months = 30 Jan.
      expect(summaryWindowMonths("2026-01-31", at("2026-03-31"))).toBe(2);
      expect(summaryWindowMonths("2026-01-30", at("2026-03-31"))).toBe(3);
      expect(summaryWindowMonths("2026-01-31", at("2026-03-30"))).toBe(2);
    });

    it("allows exactly 120 months and drops the window beyond", () => {
      expect(summaryWindowMonths("2016-10-23", at("2026-10-23"))).toBe(120);
      expect(summaryWindowMonths("2016-10-22", at("2026-10-23"))).toBeUndefined();
    });

    it("returns no window for a malformed or impossible date", () => {
      expect(summaryWindowMonths("abc", at("2026-10-23"))).toBeUndefined();
      expect(summaryWindowMonths("2026-13-01", at("2026-10-23"))).toBeUndefined();
      expect(summaryWindowMonths("2026-02-30", at("2026-10-23"))).toBeUndefined();
      expect(summaryWindowMonths("2026-1-5", at("2026-10-23"))).toBeUndefined();
    });

    it("uses the system clock by default", () => {
      vi.setSystemTime(NOW);
      expect(summaryWindowMonths("2024-10-23")).toBe(24);
    });
  });

  describe("search_transactions", () => {
    it("calls only the summary endpoint and returns stats without rows", async () => {
      mockGetTransactionsSummary.mockResolvedValueOnce({ data: windowSummary, creditInfo: summaryCredits });

      const result = await client.callTool({
        name: "search_transactions",
        arguments: { location: "Mokotów", propertyType: "unit", limit: 5, sort: "price", page: 2, summaryOnly: true },
      });
      const text = getTextContent(result);

      expect(mockGetTransactions).not.toHaveBeenCalled();
      expect(mockGetTransactionsSummary).toHaveBeenCalledTimes(1);
      expect(summaryCall()).toMatchObject({ district: "Mokotów", propertyType: 4, medianWindowMonths: 24 });
      expect(text).toMatch(/Total transactions: 1.?234/);
      expect(text).toMatch(/Median price\/m\u00B2: .*15.?322.* \(n=845, 2024-10-23\u20132026-10-23\)/);
      expect(text).toContain("Period: 2003-01-02 \u2013 2026-10-20");
      expect(text).toContain("Avg area:");
      expect(text).not.toMatch(/^1\. /m);
      expect(text).not.toContain("id:");
      expect(text).toContain("API tokens: 47 left (cost 1)");
    });

    it("derives the window from dateFrom and prints dateFrom as the period start", async () => {
      vi.setSystemTime(NOW);
      mockGetTransactionsSummary.mockResolvedValueOnce({
        data: { ...windowSummary, median_window: { from: "2023-12-23", to: "2026-10-23", n: 700, months: 34 } },
        creditInfo: summaryCredits,
      });

      const result = await client.callTool({
        name: "search_transactions",
        arguments: { location: "Mokotów", dateFrom: "2024-01-15", summaryOnly: true },
      });

      expect(summaryCall().medianWindowMonths).toBe(34);
      expect(getTextContent(result)).toContain("n=700, 2024-01-15\u20132026-10-23");
    });

    it("requests no window for a range over 10 years and says the sample size is not reported", async () => {
      vi.setSystemTime(NOW);
      mockGetTransactionsSummary.mockResolvedValueOnce({ data: { ...windowSummary, median_price_m2_window: undefined, median_window: undefined }, creditInfo: summaryCredits });

      const result = await client.callTool({
        name: "search_transactions",
        arguments: { location: "Mokotów", dateFrom: "2010-01-01", summaryOnly: true },
      });
      const text = getTextContent(result);

      expect(summaryCall().medianWindowMonths).toBeUndefined();
      expect(text).toContain("n not reported for ranges over 10 years");
      expect(text).toMatch(/Median price\/m\u00B2: .*15.?200/);
    });

    it("asks for the 24-month window for an old dateTo without dateFrom and prints the API window", async () => {
      vi.setSystemTime(NOW);
      mockGetTransactionsSummary.mockResolvedValueOnce({
        data: { ...windowSummary, median_window: { from: "2018-12-31", to: "2020-12-31", n: 320, months: 24 } },
        creditInfo: summaryCredits,
      });

      const result = await client.callTool({
        name: "search_transactions",
        arguments: { location: "Mokotów", dateTo: "2020-12-31", summaryOnly: true },
      });
      const text = getTextContent(result);

      expect(summaryCall()).toMatchObject({ dateTo: "2020-12-31", medianWindowMonths: 24 });
      expect(text).toContain("n=320, 2018-12-31–2020-12-31");
      expect(text).not.toContain("n not reported");
    });

    it("keeps the 24-month window for a dateTo inside it", async () => {
      vi.setSystemTime(NOW);
      mockGetTransactionsSummary.mockResolvedValueOnce({
        data: { ...windowSummary, median_window: { from: "2023-06-30", to: "2025-06-30", n: 210, months: 24 } },
        creditInfo: summaryCredits,
      });

      const result = await client.callTool({
        name: "search_by_area",
        arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2, dateTo: "2025-06-30", summaryOnly: true },
      });

      expect(summaryCall()).toMatchObject({ dateTo: "2025-06-30", medianWindowMonths: 24 });
      expect(getTextContent(result)).toContain("n=210, 2023-06-30–2025-06-30");
    });

    it("counts the window months from dateFrom to a past dateTo", async () => {
      vi.setSystemTime(NOW);
      mockGetTransactionsSummary.mockResolvedValueOnce({
        data: { ...windowSummary, median_window: { from: "2020-01-01", to: "2021-01-01", n: 90, months: 12 } },
        creditInfo: summaryCredits,
      });

      const result = await client.callTool({
        name: "search_transactions",
        arguments: { location: "Mokotów", dateFrom: "2020-01-01", dateTo: "2021-01-01", summaryOnly: true },
      });

      expect(summaryCall().medianWindowMonths).toBe(12);
      expect(getTextContent(result)).toContain("n=90, 2020-01-01–2021-01-01");
    });

    it("keeps a window for a year long ago and prints the sample size", async () => {
      vi.setSystemTime(NOW);
      mockGetTransactionsSummary.mockResolvedValueOnce({
        data: { ...windowSummary, median_window: { from: "2014-12-31", to: "2015-12-31", n: 55, months: 12 } },
        creditInfo: summaryCredits,
      });

      const result = await client.callTool({
        name: "search_transactions",
        arguments: { location: "Mokotów", dateFrom: "2015-01-01", dateTo: "2015-12-31", summaryOnly: true },
      });
      const text = getTextContent(result);

      expect(summaryCall().medianWindowMonths).toBe(12);
      expect(text).toContain("n=55, 2015-01-01–2015-12-31");
      expect(text).not.toContain("over 10 years");
    });

    it("requests no window when the range is over 10 years before dateTo", async () => {
      vi.setSystemTime(NOW);
      mockGetTransactionsSummary.mockResolvedValueOnce({ data: { ...windowSummary, median_price_m2_window: undefined, median_window: undefined }, creditInfo: summaryCredits });

      const result = await client.callTool({
        name: "search_transactions",
        arguments: { location: "Mokotów", dateFrom: "2003-01-01", dateTo: "2015-12-31", summaryOnly: true },
      });

      expect(summaryCall().medianWindowMonths).toBeUndefined();
      expect(getTextContent(result)).toContain("n not reported for ranges over 10 years");
    });

    it("says there is no median when the window holds fewer than 5 sales", async () => {
      mockGetTransactionsSummary.mockResolvedValueOnce({
        data: { ...windowSummary, median_price_m2_window: null, median_window: { from: "2024-10-23", to: "2026-10-23", n: 3, months: 24 } },
        creditInfo: summaryCredits,
      });

      const result = await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", summaryOnly: true } });

      expect(getTextContent(result)).toContain("no median - fewer than 5 sales (n=3, 2024-10-23\u20132026-10-23)");
    });

    it("renders an empty result with the district suggestions from the summary", async () => {
      mockGetTransactionsSummary.mockResolvedValueOnce({
        data: { ...windowSummary, total: 0, median_price_m2: null, avg_area: null, min_date: null, max_date: null, suggestions: ["Wieliczka"] },
        creditInfo: summaryCredits,
      });

      const result = await client.callTool({ name: "search_transactions", arguments: { location: "Wieliczkaa", summaryOnly: true } });

      expect(getTextContent(result)).toContain('No location named "Wieliczkaa". Did you mean: Wieliczka?');
      expect(mockGetTransactions).not.toHaveBeenCalled();
    });

    it("surfaces a summary API error instead of swallowing it", async () => {
      mockGetTransactionsSummary.mockRejectedValueOnce(new Error("API error: HTTP 400 At least one filter is required for summary"));

      const result = await client.callTool({ name: "search_transactions", arguments: { summaryOnly: true } });

      expect(result.isError).toBe(true);
      expect(getTextContent(result)).toContain("At least one filter is required");
    });

    it("keeps the land-use hint and the mpzp warning", async () => {
      mockGetTransactionsSummary.mockResolvedValueOnce({ data: windowSummary, creditInfo: summaryCredits });

      const result = await client.callTool({
        name: "search_transactions",
        arguments: { location: "Mokotów", propertyType: "land", mpzpDesignation: "ZZZ", summaryOnly: true },
      });
      const text = getTextContent(result);

      expect(text).toContain("Tip: these land results mix");
      expect(text).toContain("unrecognised mpzpDesignation");
    });

    it("summaryOnly=false keeps the rows + summary behaviour", async () => {
      mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
      mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

      const result = await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", summaryOnly: false } });

      expect(mockGetTransactions).toHaveBeenCalledTimes(1);
      expect(mockGetTransactionsSummary).toHaveBeenCalledTimes(1);
      expect(getTextContent(result)).toContain("Puławska");
    });
  });

  describe("search_by_area", () => {
    const areaArgs = { latitude: 52.23, longitude: 21.01, radiusKm: 1 };

    it("calls only the summary endpoint with the bbox and returns stats without rows", async () => {
      mockGetTransactionsSummary.mockResolvedValueOnce({ data: windowSummary, creditInfo: summaryCredits });

      const result = await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, propertyType: "unit", summaryOnly: true } });
      const text = getTextContent(result);

      expect(mockGetTransactions).not.toHaveBeenCalled();
      expect(mockGetTransactionsSummary).toHaveBeenCalledTimes(1);
      const call = summaryCall() as { bbox: string; medianWindowMonths: number };
      expect(call.bbox.split(",")).toHaveLength(4);
      expect(call).toMatchObject({ propertyType: 4, medianWindowMonths: 24 });
      expect(text).toMatch(/Total transactions: 1.?234/);
      expect(text).toContain("n=845");
      expect(text).toContain("Period: 2003-01-02 \u2013 2026-10-20");
      expect(text).not.toMatch(/^1\. /m);
      expect(text).not.toContain("id:");
      expect(text).toContain("API tokens: 47 left (cost 1)");
    });

    it("derives the window from dateFrom", async () => {
      vi.setSystemTime(NOW);
      mockGetTransactionsSummary.mockResolvedValueOnce({ data: windowSummary, creditInfo: summaryCredits });

      await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, dateFrom: "2025-10-22", summaryOnly: true } });

      expect(summaryCall().medianWindowMonths).toBe(13);
    });

    it("renders an empty bbox result without district suggestions", async () => {
      mockGetTransactionsSummary.mockResolvedValueOnce({
        data: { ...windowSummary, total: 0, median_price_m2: null, avg_area: null, min_date: null, max_date: null },
        creditInfo: summaryCredits,
      });

      const result = await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, summaryOnly: true } });

      expect(getTextContent(result)).toBe(
        "No transactions found matching the criteria.\nFilters used: latitude=52.23, longitude=21.01, radiusKm=1\nDefaults applied: transactionType=all, dates=all\n---\nAPI tokens: 47 left (cost 1)",
      );
    });

    it("summaryOnly omitted keeps the rows + summary behaviour", async () => {
      mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
      mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

      await client.callTool({ name: "search_by_area", arguments: areaArgs });

      expect(mockGetTransactions).toHaveBeenCalledTimes(1);
      expect(mockGetTransactionsSummary).toHaveBeenCalledTimes(1);
    });
  });
});

// ── Tests: groupBy=year mode ───────────────────────────────────────

describe("groupBy=year mode", () => {
  const seriesCredits: CreditInfo = { balance: 47, cost: 1 };
  const yearRow = (year: number, over: Record<string, unknown> = {}) => ({
    year, from: `${year}-01-01`, to: `${year}-12-31`, partial_year: false,
    total: 100, n_market: 80, median_price_m2: 12000, low_sample: false, ...over,
  });
  const seriesSummary: YearSeriesSummary = {
    median_price_m2: 15200,
    avg_area: 58.3,
    min_date: "2003-01-02",
    max_date: "2026-10-20",
    total: 1234,
    by_year_period: { from: "2025-01-01", to: "2026-10-26" },
    by_year: [yearRow(2025, { total: 900, n_market: 700 }), yearRow(2026, { to: "2026-10-26", partial_year: true, total: 334, n_market: 250 })],
  };
  const summaryCall = () => mockGetTransactionsSummary.mock.calls[0]![0] as Record<string, unknown>;
  const areaArgs = { latitude: 52.23, longitude: 21.01, radiusKm: 1 };

  it.each([
    ["search_transactions", { location: "Mokotów", propertyType: "unit" }],
    ["search_by_area", { ...areaArgs, propertyType: "unit" }],
  ])("%s calls only the summary endpoint and returns the table without rows", async (name, args) => {
    mockGetTransactionsSummary.mockResolvedValueOnce({ data: seriesSummary, creditInfo: seriesCredits });

    const text = getTextContent(await client.callTool({ name, arguments: { ...args, groupBy: "year" } }));

    expect(mockGetTransactions).not.toHaveBeenCalled();
    expect(mockGetTransactionsSummary).toHaveBeenCalledTimes(1);
    expect(summaryCall()).toMatchObject({ propertyType: 4, groupBy: "year" });
    expect(summaryCall().medianWindowMonths).toBeUndefined();
    expect(text).toContain("Transactions per calendar year: 2025-01-01 – 2026-10-26");
    expect(text).toMatch(/^2025 \| 900 \| .*12.?000.* \(n=700\)$/m);
    expect(text).toContain("2026 (partial: 2026-01-01 – 2026-10-26)");
    expect(text).not.toMatch(/^1\. /m);
    expect(text).not.toContain("id:");
    expect(text).toContain("API tokens: 47 left (cost 1)");
  });

  it("sends the bbox of search_by_area with groupBy", async () => {
    mockGetTransactionsSummary.mockResolvedValueOnce({ data: seriesSummary, creditInfo: seriesCredits });

    await client.callTool({ name: "search_by_area", arguments: { ...areaArgs, groupBy: "year" } });

    expect((summaryCall() as { bbox: string }).bbox.split(",")).toHaveLength(4);
  });

  it.each([
    ["search_transactions", { location: "Mokotów", page: 2 }],
    ["search_by_area", { ...areaArgs, page: 2 }],
  ])("%s: groupBy wins over summaryOnly and paging, so the reply is the series", async (name, args) => {
    mockGetTransactionsSummary.mockResolvedValueOnce({ data: seriesSummary, creditInfo: seriesCredits });

    const text = getTextContent(await client.callTool({ name, arguments: { ...args, summaryOnly: true, groupBy: "year" } }));

    expect(mockGetTransactions).not.toHaveBeenCalled();
    expect(mockGetTransactionsSummary).toHaveBeenCalledTimes(1);
    expect(summaryCall()).toMatchObject({ groupBy: "year" });
    expect(summaryCall().medianWindowMonths).toBeUndefined();
    expect(text).toContain("Year | Transactions | Median price/m² (n)");
    expect(text).not.toContain("Total transactions:");
    expect(text).not.toContain("Page ");
  });

  it("keeps the caller's date range and the land-use hint and mpzp warning", async () => {
    mockGetTransactionsSummary.mockResolvedValueOnce({ data: seriesSummary, creditInfo: seriesCredits });

    const text = getTextContent(await client.callTool({
      name: "search_transactions",
      arguments: { location: "Mokotów", propertyType: "land", mpzpDesignation: "ZZZ", dateFrom: "2020-01-01", dateTo: "2024-12-31", groupBy: "year" },
    }));

    expect(summaryCall()).toMatchObject({ dateFrom: "2020-01-01", dateTo: "2024-12-31", groupBy: "year" });
    expect(text).toContain("Tip: these land results mix");
    expect(text).toContain("unrecognised mpzpDesignation");
  });

  it("renders an empty set as a table with a 'no registered deeds' row per year", async () => {
    const empty: YearSeriesSummary = {
      ...seriesSummary, total: 0, median_price_m2: null, avg_area: null, min_date: null, max_date: null,
      by_year: [yearRow(2025, { total: 0, n_market: 0, median_price_m2: null }), yearRow(2026, { to: "2026-10-26", partial_year: true, total: 0, n_market: 0, median_price_m2: null })],
    };
    mockGetTransactionsSummary.mockResolvedValueOnce({ data: empty, creditInfo: seriesCredits });

    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", groupBy: "year" } }));

    expect(text).toContain("2025 | 0 | no registered deeds");
    expect(text).toContain("2026 (partial: 2026-01-01 – 2026-10-26) | 0 | no registered deeds");
  });

  describe("on an empty set", () => {
    const emptySeries: YearSeriesSummary = {
      ...seriesSummary, total: 0, median_price_m2: null, avg_area: null, min_date: null, max_date: null,
      by_year: [yearRow(2025, { total: 0, n_market: 0, median_price_m2: null })],
    };
    const ask = async (name: string, args: Record<string, unknown>) => {
      mockGetTransactionsSummary.mockResolvedValueOnce({ data: emptySeries, creditInfo: seriesCredits });
      return getTextContent(await client.callTool({ name, arguments: { ...args, groupBy: "year" } }));
    };

    it.each([
      ["search_transactions", { location: "Mokotów" }, "Filters used: location=Mokotów"],
      ["search_transactions", areaArgs, "Filters used: latitude=52.23, longitude=21.01, radiusKm=1"],
      ["search_by_area", areaArgs, "Filters used: latitude=52.23, longitude=21.01, radiusKm=1"],
    ])("%s echoes the filters after the table, without groupBy and without a second period", async (name, args, filters) => {
      const text = await ask(name, args);
      expect(text.startsWith("No transactions found matching the criteria.\n")).toBe(true);
      expect(text).toContain(`\n${filters}\nDefaults applied: transactionType=all\n`);
      expect(text).not.toContain("groupBy=");
      expect(text).not.toContain("dates=all");
      expect(text.indexOf("Filters used")).toBeGreaterThan(text.indexOf("Transactions count every registered deed"));
    });

    it("drops the transactionType default once it was given", async () => {
      const text = await ask("search_transactions", { location: "Mokotów", transactionType: ["free_market"], dateFrom: "2025-01-01" });
      expect(text).toContain("\nFilters used: location=Mokotów, transactionType=free_market, dateFrom=2025-01-01\n");
      expect(text).not.toContain("Defaults applied");
    });

    it("adds nothing to a non-empty series", async () => {
      mockGetTransactionsSummary.mockResolvedValueOnce({ data: seriesSummary, creditInfo: seriesCredits });
      const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", groupBy: "year" } }));
      expect(text).not.toContain("Filters used");
      expect(text).not.toContain("Defaults applied");
    });
  });

  it("surfaces an API range error instead of swallowing it", async () => {
    mockGetTransactionsSummary.mockRejectedValueOnce(new Error("API error: HTTP 400 groupBy=year spans at most 20 calendar years; narrow dateFrom/dateTo"));

    const result = await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", dateFrom: "2000-01-01", groupBy: "year" } });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("spans at most 20 calendar years");
  });

  it("rejects a groupBy value other than 'year' before any API call", async () => {
    const result = await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", groupBy: "month" } });

    expect(result.isError).toBe(true);
    expect(mockGetTransactionsSummary).not.toHaveBeenCalled();
    expect(mockGetTransactions).not.toHaveBeenCalled();
  });

  it("without groupBy the rows + summary behaviour is unchanged and no groupBy is sent", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów" } });

    expect(mockGetTransactions).toHaveBeenCalledTimes(1);
    expect(mockGetTransactionsSummary).toHaveBeenCalledTimes(1);
    expect(summaryCall().groupBy).toBeUndefined();
    expect(mockGetTransactions.mock.calls[0]![0]).not.toHaveProperty("groupBy");
  });
});

// ── Tests: credit footer of the list + summary tools ───────────────

describe.each([
  ["search_transactions", { location: "Mokotów" }],
  ["search_by_area", { latitude: 52.23, longitude: 21.01, radiusKm: 2 }],
])("%s credit footer", (toolName, args) => {
  const callTool = async () => getTextContent(await client.callTool({ name: toolName, arguments: args }));

  it("sums the list and summary charges (2 + 1 = 3) and shows the lower balance", async () => {
    mockGetTransactions.mockResolvedValueOnce(withInfo(sampleTransactionsResponse, { balance: 48, cost: 2 }));
    mockGetTransactionsSummary.mockResolvedValueOnce(withInfo(sampleSummary, { balance: 47, cost: 1 }));

    expect(await callTool()).toContain("API tokens: 47 left (cost 3)");
  });

  it("charges only the list when the summary fails, and says the summary is unavailable", async () => {
    mockGetTransactions.mockResolvedValueOnce(withInfo(sampleTransactionsResponse, { balance: 48, cost: 2 }));
    mockGetTransactionsSummary.mockRejectedValueOnce(new Error("timeout"));

    const text = await callTool();

    expect(text).toContain("Summary statistics unavailable");
    expect(text).toContain("API tokens: 48 left (cost 2)");
  });

  it("shows only the list cost, with no refund claim, when the summary is rejected by a network timeout", async () => {
    const abort = new Error("The operation was aborted");
    abort.name = "AbortError";
    mockGetTransactions.mockResolvedValueOnce(withInfo(sampleTransactionsResponse, { balance: 48, cost: 2 }));
    mockGetTransactionsSummary.mockRejectedValueOnce(abort);

    const text = await callTool();

    expect(text).toContain("Summary statistics unavailable");
    expect(text).toContain("API tokens: 48 left (cost 2)");
    expect(text).not.toMatch(/refund/i);
  });

  it("shows the same balance whichever parallel call finishes last", async () => {
    // Real headers differ by finish order: the call that is charged second sees the lower balance.
    mockGetTransactions.mockImplementationOnce(() => resolvesAfter(1, withInfo(sampleTransactionsResponse, { balance: 48, cost: 2 })));
    mockGetTransactionsSummary.mockImplementationOnce(() => resolvesAfter(15, withInfo(sampleSummary, { balance: 47, cost: 1 })));
    const listFirst = await callTool();

    mockGetTransactions.mockImplementationOnce(() => resolvesAfter(15, withInfo(sampleTransactionsResponse, { balance: 47, cost: 2 })));
    mockGetTransactionsSummary.mockImplementationOnce(() => resolvesAfter(1, withInfo(sampleSummary, { balance: 49, cost: 1 })));
    const summaryFirst = await callTool();

    const footer = "API tokens: 47 left (cost 3)";
    expect(listFirst).toContain(footer);
    expect(summaryFirst).toContain(footer);
  });

  it("counts a refunded list call net and reports the refund", async () => {
    mockGetTransactions.mockResolvedValueOnce(withInfo(sampleTransactionsResponse, { balance: 50, cost: 2, refunded: 2 }));
    mockGetTransactionsSummary.mockResolvedValueOnce(withInfo(sampleSummary, { balance: 49, cost: 1 }));

    expect(await callTool()).toContain("API tokens: 49 left (cost 1, 2 refunded)");
  });

  it("omits the footer when neither call carries credit headers", async () => {
    mockGetTransactions.mockResolvedValueOnce(withInfo(sampleTransactionsResponse, null));
    mockGetTransactionsSummary.mockResolvedValueOnce(withInfo(sampleSummary, null));

    const text = await callTool();

    expect(text).toContain("Puławska");
    expect(text).not.toContain("API tokens");
  });

  it("uses the call that has headers when the other has none", async () => {
    mockGetTransactions.mockResolvedValueOnce(withInfo(sampleTransactionsResponse, null));
    mockGetTransactionsSummary.mockResolvedValueOnce(withInfo(sampleSummary, { balance: 47, cost: 1 }));

    expect(await callTool()).toContain("API tokens: 47 left (cost 1)");
  });

  it("warns about a low balance and names the free tools", async () => {
    mockGetTransactions.mockResolvedValueOnce(withInfo(sampleTransactionsResponse, { balance: 44, cost: 2 }));
    mockGetTransactionsSummary.mockResolvedValueOnce(withInfo(sampleSummary, { balance: 43, cost: 1 }));

    expect(await callTool()).toContain(
      "Low balance: 43 tokens left - a parcel report costs 45; free tools: list_locations, resolve_parcel",
    );
  });
});

// ── Tests: get_market_overview ─────────────────────────────────────

describe("get_market_overview", () => {
  it("returns formatted overview with Cenogram branding", async () => {
    mockGetStats.mockResolvedValueOnce(withCredits(sampleStats));

    const result = await client.callTool({ name: "get_market_overview", arguments: {} });
    const text = getTextContent(result);

    expect(text).toContain("Cenogram");
    expect(text).toMatch(/1.?000.?000/); // total count with possible separators
    expect(text).toContain("2003");
  });

  it("includes credit footer", async () => {
    mockGetStats.mockResolvedValueOnce(withCredits(sampleStats));

    const result = await client.callTool({ name: "get_market_overview", arguments: {} });
    const text = getTextContent(result);

    expect(text).toMatch(/API tokens.*48/);
    expect(text).toContain("cost 2");
  });

  it("returns isError flag on API failure", async () => {
    mockGetStats.mockRejectedValueOnce(new Error("API error"));

    const result = await client.callTool({ name: "get_market_overview", arguments: {} });
    const text = getTextContent(result);

    expect(result.isError).toBe(true);
    expect(text).toContain("Error: API error");
  });
});

// ── Tests: list_locations ──────────────────────────────────────────

describe("list_locations", () => {
  it("returns voivodeships when called without params (hierarchy mode)", async () => {
    const voivodeships: LocationItem[] = [
      { code: "02", name: "dolnośląskie", typeName: null, level: "voivodeship", parent_name: null },
      { code: "14", name: "mazowieckie", typeName: null, level: "voivodeship", parent_name: null },
    ];
    mockGetLocations.mockResolvedValueOnce(withCredits(voivodeships));

    const result = await client.callTool({ name: "list_locations", arguments: {} });
    const text = getTextContent(result);

    expect(mockGetLocations).toHaveBeenCalledWith(undefined, "test-api-key");
    expect(text).toContain("voivodeship");
    expect(text).toContain("dolnośląskie");
  });

  it("filters by search term (legacy mode, non-city)", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów", "Śródmieście", "Wola"]));

    const result = await client.callTool({ name: "list_locations", arguments: { search: "Śród" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).toHaveBeenCalled();
    expect(mockGetLocations).not.toHaveBeenCalled();
    expect(text).toContain("Śródmieście");
    expect(text).not.toContain("Mokotów");
    expect(text).not.toContain("Wola");
  });

  // 'Krakow' (no diacritics) resolves to the Kraków city key lazily — no getDistricts.
  it("search matches diacritics-insensitive ('Krakow' → Kraków districts, lazy)", async () => {
    const result = await client.callTool({ name: "list_locations", arguments: { search: "Krakow" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).not.toHaveBeenCalled();
    expect(text).toContain("Kraków-Podgórze");
    expect(text).toContain("Kraków-Śródmieście");
    expect(text).not.toContain("Mokotów");
  });

  it("search matches diacritics-insensitive ('Lodz' → Łódź districts, lazy)", async () => {
    const result = await client.callTool({ name: "list_locations", arguments: { search: "Lodz" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).not.toHaveBeenCalled();
    expect(text).toContain("Łódź-Bałuty");
    expect(text).toContain("Łódź-Górna");
    expect(text).not.toContain("Mokotów");
  });

  it("returns 'no locations' message for no match", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów", "Wola"]));

    const result = await client.callTool({ name: "list_locations", arguments: { search: "Atlantyda" } });
    const text = getTextContent(result);

    expect(text).toContain("No locations found");
  });
});

// ── Tests: list_locations lazy city resolution ──
describe("list_locations lazy city key", () => {
  it("'Warszawa' returns all 19 sub-districts without calling getDistricts", async () => {
    const result = await client.callTool({ name: "list_locations", arguments: { search: "Warszawa" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).not.toHaveBeenCalled();
    expect(text).toContain("Mokotów");
    expect(text).toContain("Żoliborz");
    expect(text).toContain("Praga-Południe");
    // Merged search always reads the free TERYT source too → a zero-cost footer.
    expect(text).toContain("cost 0)");
  });

  it("trailing whitespace 'Warszawa ' still resolves lazily", async () => {
    const result = await client.callTool({ name: "list_locations", arguments: { search: "Warszawa " } });
    const text = getTextContent(result);

    expect(mockGetDistricts).not.toHaveBeenCalled();
    expect(text).toContain("Mokotów");
  });

  it("lowercase 'warszawa' still resolves lazily", async () => {
    const result = await client.callTool({ name: "list_locations", arguments: { search: "warszawa" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).not.toHaveBeenCalled();
    expect(text).toContain("Mokotów");
  });

  it("'Kraków' returns 5 sub-districts without getDistricts", async () => {
    const result = await client.callTool({ name: "list_locations", arguments: { search: "Kraków" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).not.toHaveBeenCalled();
    expect(text).toContain("Kraków-Podgórze");
  });

  it("'Łódź' returns 6 sub-districts without getDistricts", async () => {
    const result = await client.callTool({ name: "list_locations", arguments: { search: "Łódź" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).not.toHaveBeenCalled();
    expect(text).toContain("Łódź-Bałuty");
  });

  it("partial 'Mok' is NOT a city key — falls through to getDistricts", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów", "Wola", "Kraków-Podgórze"]));

    const result = await client.callTool({ name: "list_locations", arguments: { search: "Mok" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).toHaveBeenCalledTimes(1);
    expect(text).toContain("Mokotów");
    expect(text).not.toContain("Wola");
  });

  it("multi-word 'Warszawa Mokotów' is NOT a city key — falls through to getDistricts", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów", "Wola"]));

    await client.callTool({ name: "list_locations", arguments: { search: "Warszawa Mokotów" } });

    expect(mockGetDistricts).toHaveBeenCalledTimes(1);
  });
});

// ── Tests: search_parcels ──────────────────────────────────────────

describe("search_parcels", () => {
  it("passes q and limit to API", async () => {
    mockSearchParcels.mockResolvedValueOnce(withCredits(sampleParcels));

    await client.callTool({ name: "search_parcels", arguments: { q: "146518_8.01", limit: 5 } });

    expect(mockSearchParcels).toHaveBeenCalledWith("146518_8.01", 5, "test-api-key");
  });

  it("formats results with parcel IDs and coordinates", async () => {
    mockSearchParcels.mockResolvedValueOnce(withCredits(sampleParcels));

    const result = await client.callTool({ name: "search_parcels", arguments: { q: "146518" } });
    const text = getTextContent(result);

    expect(text).toContain("146518_8.0108.27");
    expect(text).toContain("Wawer");
    expect(text).toContain("52.1234");
  });
});

// ── Tests: resolve_parcel ──────────────────────────────────────────

describe("resolve_parcel", () => {
  it("passes q to the API and formats matches", async () => {
    // Resolve is free, and the server sends no credit header on a free call, so creditInfo is null
    // in production (unlike the billed tools). Model that here rather than forcing a footer with a
    // contradictory cost, so the only cost the output states is the "0 tokens" line the formatter adds.
    mockResolveParcel.mockResolvedValueOnce({ data: sampleParcelResolve, creditInfo: null });

    const result = await client.callTool({ name: "resolve_parcel", arguments: { q: "Wawer 27" } });
    const text = getTextContent(result);

    // Backward compat: the call shape passed to resolveParcel is unchanged by the description/output
    // edits — q alone still resolves, with the other modes left undefined.
    expect(mockResolveParcel).toHaveBeenCalledWith(
      { q: "Wawer 27", parcelId: undefined, lat: undefined, lng: undefined },
      "test-api-key",
    );
    expect(text).toContain("146518_8.0108.27");
    expect(text).toContain("Wawer");
    expect(text).toContain("52.1234");
    // The success path now states the (free) cost, not only the miss path via "refunded".
    expect(text).toContain("Query cost: 0 API tokens");
  });

  it("passes parcelId to the API", async () => {
    mockResolveParcel.mockResolvedValueOnce(withCredits(sampleParcelResolve));

    await client.callTool({ name: "resolve_parcel", arguments: { parcelId: "146518_8.0108.27" } });

    expect(mockResolveParcel).toHaveBeenCalledWith(
      { q: undefined, parcelId: "146518_8.0108.27", lat: undefined, lng: undefined },
      "test-api-key",
    );
  });

  it("passes lat/lng together to the API", async () => {
    mockResolveParcel.mockResolvedValueOnce(withCredits(sampleParcelResolve));

    await client.callTool({ name: "resolve_parcel", arguments: { lat: 52.12, lng: 21.05 } });

    expect(mockResolveParcel).toHaveBeenCalledWith(
      { q: undefined, parcelId: undefined, lat: 52.12, lng: 21.05 },
      "test-api-key",
    );
  });

  it("rejects zero modes without calling the API", async () => {
    const result = await client.callTool({ name: "resolve_parcel", arguments: {} });
    expect(getTextContent(result)).toContain("exactly one lookup mode");
    expect(mockResolveParcel).not.toHaveBeenCalled();
  });

  it("rejects two modes without calling the API", async () => {
    const result = await client.callTool({
      name: "resolve_parcel",
      arguments: { q: "Wawer 27", parcelId: "146518_8.0108.27" },
    });
    expect(getTextContent(result)).toContain("exactly one lookup mode");
    expect(mockResolveParcel).not.toHaveBeenCalled();
  });

  it("rejects a lone lat without lng", async () => {
    const result = await client.callTool({ name: "resolve_parcel", arguments: { lat: 52.12 } });
    expect(getTextContent(result)).toContain("lat and lng must be provided together");
    expect(mockResolveParcel).not.toHaveBeenCalled();
  });

  describe("prefix mode", () => {
    it("calls the prefix search route, not the resolve route, and renders resolve-style rows", async () => {
      mockSearchParcels.mockResolvedValueOnce({ data: sampleParcels, creditInfo: null });

      const result = await client.callTool({ name: "resolve_parcel", arguments: { prefix: "146518_8.01", limit: 2 } });
      const text = getTextContent(result);

      expect(mockSearchParcels).toHaveBeenCalledWith("146518_8.01", 2, "test-api-key");
      expect(mockResolveParcel).not.toHaveBeenCalled();
      expect(text).toContain('Id prefix matches for "146518_8.01" (2)');
      expect(text).toContain("146518_8.0108.27");
      expect(text).toContain("District: Wawer | Area: ");
      expect(text).toContain("52.1234");
      expect(text).toContain("Query cost: 0 API tokens");
      expect(text).not.toContain("Cadastral copy as of");
    });

    it("flags a full page as possibly truncated and a short page as complete", async () => {
      mockSearchParcels.mockResolvedValueOnce({ data: sampleParcels, creditInfo: null });
      const full = getTextContent(await client.callTool({ name: "resolve_parcel", arguments: { prefix: "146518_8.01", limit: 2 } }));
      expect(full).toContain("lengthen the id prefix");

      mockSearchParcels.mockResolvedValueOnce({ data: sampleParcels, creditInfo: null });
      const short = getTextContent(await client.callTool({ name: "resolve_parcel", arguments: { prefix: "146518_8.01", limit: 3 } }));
      expect(short).not.toContain("lengthen the id prefix");
    });

    it("says an empty list is not proof that the parcel does not exist", async () => {
      mockSearchParcels.mockResolvedValueOnce({ data: { results: [] }, creditInfo: null });

      const text = getTextContent(await client.callTool({ name: "resolve_parcel", arguments: { prefix: "999999" } }));

      expect(mockSearchParcels).toHaveBeenCalledWith("999999", undefined, "test-api-key");
      expect(text).toContain('No parcels found for the id prefix "999999"');
      expect(text).toContain("never report");
    });

    it("refuses prefix combined with another mode before any API call", async () => {
      for (const extra of [{ q: "Wawer 27" }, { parcelId: "146518_8.0108.27" }, { lat: 52.1, lng: 21.0 }]) {
        const text = getTextContent(await client.callTool({ name: "resolve_parcel", arguments: { prefix: "146518", ...extra } }));
        expect(text).toContain("exactly one lookup mode");
      }
      expect(mockSearchParcels).not.toHaveBeenCalled();
      expect(mockResolveParcel).not.toHaveBeenCalled();
    });

    it("refuses limit without prefix before any API call", async () => {
      const text = getTextContent(await client.callTool({ name: "resolve_parcel", arguments: { q: "Wawer 27", limit: 3 } }));
      expect(text).toContain("limit applies only with prefix");
      expect(mockSearchParcels).not.toHaveBeenCalled();
      expect(mockResolveParcel).not.toHaveBeenCalled();
    });

    it("rejects a short prefix and an out-of-range or fractional limit at the schema", async () => {
      for (const args of [{ prefix: "14" }, { prefix: "146518", limit: 11 }, { prefix: "146518", limit: 0 }, { prefix: "146518", limit: 2.5 }]) {
        const result = await client.callTool({ name: "resolve_parcel", arguments: args });
        expect(result.isError, JSON.stringify(args)).toBe(true);
      }
      expect(mockSearchParcels).not.toHaveBeenCalled();
    });

    it("keeps search_parcels callable while it is absent from tools/list", async () => {
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).not.toContain("search_parcels");
      mockSearchParcels.mockResolvedValueOnce(withCredits(sampleParcels));
      const text = getTextContent(await client.callTool({ name: "search_parcels", arguments: { q: "146518" } }));
      expect(text).toContain("Found 2 parcels matching");
    });
  });

  it("surfaces not_covered as a refunded miss", async () => {
    mockResolveParcel.mockResolvedValueOnce(withCredits({
      query: { mode: "q", q: "Nieznane 999" },
      coverage: "not_covered",
      as_of: null,
      matches: [],
      truncated: false,
    } satisfies ParcelResolveResponse));

    const result = await client.callTool({ name: "resolve_parcel", arguments: { q: "Nieznane 999" } });
    const text = getTextContent(result);
    expect(text).toContain("No parcel matched");
    expect(text).toContain("refunded");
  });

  describe("lookup echo on a miss", () => {
    const miss = (query: ParcelResolveResponse["query"], coverage: ParcelResolveResponse["coverage"] = "not_covered") =>
      withCredits({ query, coverage, as_of: null, matches: [], truncated: false } satisfies ParcelResolveResponse);

    it("repeats the q the API looked up, after the unchanged opening", async () => {
      mockResolveParcel.mockResolvedValueOnce(miss({ mode: "q", q: "Nieznane 999" }));
      const text = getTextContent(await client.callTool({ name: "resolve_parcel", arguments: { q: "Nieznane 999" } }));
      expect(text.startsWith("No parcel matched (the credit is refunded).")).toBe(true);
      expect(text).toContain('\nLooked up: q="Nieznane 999"');
    });

    it("repeats a full parcelId and a lat/lng pair", async () => {
      mockResolveParcel.mockResolvedValueOnce(miss({ mode: "parcelId", parcelId: "146518_8.0101.27" }));
      const byId = getTextContent(await client.callTool({ name: "resolve_parcel", arguments: { parcelId: "146518_8.0101.27" } }));
      expect(byId.startsWith("No parcel matched (the credit is refunded).")).toBe(true);
      expect(byId).toContain('\nLooked up: parcelId="146518_8.0101.27"');

      mockResolveParcel.mockResolvedValueOnce(miss({ mode: "latlng", lat: 52.1, lng: 21.2 }));
      const byPoint = getTextContent(await client.callTool({ name: "resolve_parcel", arguments: { lat: 52.1, lng: 21.2 } }));
      expect(byPoint).toContain("\nLooked up: lat=52.1, lng=21.2");
    });

    it("sits before the cost footer and adds nothing to not_computed, a hit or a prefix miss", async () => {
      mockResolveParcel.mockResolvedValueOnce(miss({ mode: "q", q: "Nieznane 999" }));
      const text = getTextContent(await client.callTool({ name: "resolve_parcel", arguments: { q: "Nieznane 999" } }));
      expect(text.indexOf("Looked up:")).toBeLessThan(text.indexOf("API tokens:"));

      mockResolveParcel.mockResolvedValueOnce(miss({ mode: "q", q: "Wawer 27" }, "not_computed"));
      expect(getTextContent(await client.callTool({ name: "resolve_parcel", arguments: { q: "Wawer 27" } }))).not.toContain("Looked up:");

      mockSearchParcels.mockResolvedValueOnce(withCredits({ results: [] }));
      expect(getTextContent(await client.callTool({ name: "resolve_parcel", arguments: { prefix: "999999" } }))).not.toContain("Looked up:");
    });
  });
});

// ── Tests: estimate_value ──────────────────────────────────────────

const sampleValuation: ValuationResponse = {
  location: { country_code: "PL", lat: 52.2297, lng: 21.0122, county_code: "1465" },
  metric: "estimated_apartment_value",
  currency: "PLN",
  segment: { property_type: "apartment", market_type: "all", area_m2: 55, rooms: null },
  result: {
    estimated_value: 1210000,
    price_per_m2: 22000,
    value_range_likely: { low: 1100000, high: 1320000 },
    value_range_wide: { low: 950000, high: 1450000 },
    confidence: 0.82,
    confidence_band: "high",
  },
  inputs: {
    comps_total: 34,
    radius_m: 1000,
    window_months: 24,
    comparables: [
      { distance_m: 210, transaction_date: "2025-08-12", area_m2: 54, price_per_m2: 21500, rooms: 3, floor: 4, market_type: "secondary", district: "Mokotów", has_unit_number: true, unit_number: null },
    ],
  },
  quality: {
    coverage: "covered",
    as_of: "2025-11-23",
    price_basis: "apartment",
    ess: 18.4,
    accuracy_segment: "wwa",
    note: "Indicative market-value estimate for an apartment. This is an orientation estimate, NOT a certified appraisal (operat szacunkowy).",
  },
};

describe("estimate_value", () => {
  it("passes lat/lng + area and formats the estimate (comps included by default)", async () => {
    mockGetValuation.mockResolvedValueOnce(withCredits(sampleValuation));

    const result = await client.callTool({ name: "estimate_value", arguments: { lat: 52.2297, lng: 21.0122, area: 55 } });
    const text = getTextContent(result);

    expect(mockGetValuation).toHaveBeenCalledWith(
      { lat: 52.2297, lng: 21.0122, parcelId: undefined, area: 55, rooms: undefined, market: undefined, includeComps: true },
      "test-api-key",
    );
    expect(text).toContain("Apartment value estimate");
    expect(text).toContain("Confidence: high");
    expect(text).toContain("Mokotów");
    expect(text).toContain("operat szacunkowy");
    expect(text).toContain("API tokens: 48 left");
  });

  it("passes parcelId + optional rooms/market", async () => {
    mockGetValuation.mockResolvedValueOnce(withCredits(sampleValuation));

    await client.callTool({ name: "estimate_value", arguments: { parcelId: "146502_8.0403.10", area: 62, rooms: 3, market: "secondary" } });

    expect(mockGetValuation).toHaveBeenCalledWith(
      { lat: undefined, lng: undefined, parcelId: "146502_8.0403.10", area: 62, rooms: 3, market: "secondary", includeComps: true },
      "test-api-key",
    );
  });

  it("forwards includeComps=false", async () => {
    mockGetValuation.mockResolvedValueOnce(withCredits(sampleValuation));

    await client.callTool({ name: "estimate_value", arguments: { lat: 52.2, lng: 21.0, area: 40, includeComps: false } });

    expect(mockGetValuation).toHaveBeenCalledWith(
      expect.objectContaining({ includeComps: false }),
      "test-api-key",
    );
  });

  it("rejects zero location modes without calling the API", async () => {
    const result = await client.callTool({ name: "estimate_value", arguments: { area: 55 } });
    expect(getTextContent(result)).toContain("exactly one location");
    expect(mockGetValuation).not.toHaveBeenCalled();
  });

  it("rejects both lat/lng and parcelId without calling the API", async () => {
    const result = await client.callTool({
      name: "estimate_value",
      arguments: { lat: 52.2, lng: 21.0, parcelId: "146502_8.0403.10", area: 55 },
    });
    expect(getTextContent(result)).toContain("exactly one location");
    expect(mockGetValuation).not.toHaveBeenCalled();
  });

  it("rejects a lone lat without lng", async () => {
    const result = await client.callTool({ name: "estimate_value", arguments: { lat: 52.2, area: 55 } });
    expect(getTextContent(result)).toContain("lat and lng must be provided together");
    expect(mockGetValuation).not.toHaveBeenCalled();
  });

  it("rejects area below 10 at the schema (no API call)", async () => {
    const result = await client.callTool({ name: "estimate_value", arguments: { lat: 52.2, lng: 21.0, area: 5 } });
    expect(result.isError).toBe(true);
    expect(mockGetValuation).not.toHaveBeenCalled();
  });

  // Latitude bounds mirror search_by_area — only points inside Poland are meaningful.
  it("rejects a pin outside Poland at the schema (no API call)", async () => {
    for (const args of [
      { lat: 90, lng: 0 },
      { lat: -90, lng: 180 },
      { lat: 89.99, lng: 21 },
      { lat: 48.5, lng: 21 },
      { lat: 52.2, lng: 30 },
    ]) {
      const result = await client.callTool({ name: "estimate_value", arguments: { ...args, area: 55 } });
      expect(result.isError).toBe(true);
    }
    expect(mockGetValuation).not.toHaveBeenCalled();
  });

  it("surfaces no_data as a refunded miss (no estimate)", async () => {
    mockGetValuation.mockResolvedValueOnce(withCredits({
      ...sampleValuation,
      location: { country_code: "PL", lat: 52.9, lng: 19.1, county_code: null },
      result: {
        estimated_value: null, price_per_m2: null,
        value_range_likely: { low: null, high: null }, value_range_wide: { low: null, high: null },
        confidence: null, confidence_band: null,
      },
      inputs: { comps_total: 2, radius_m: null, window_months: 24, comparables: null },
      quality: { ...sampleValuation.quality, coverage: "no_data", as_of: null, accuracy_segment: null, ess: null },
    } satisfies ValuationResponse));

    const result = await client.callTool({ name: "estimate_value", arguments: { lat: 52.9, lng: 19.1, area: 55 } });
    const text = getTextContent(result);
    expect(text).toContain("No estimate");
    expect(text).toContain("refunded");
  });

  describe("assumptions line", () => {
    const noData = {
      ...sampleValuation,
      segment: { ...sampleValuation.segment, rooms: 3, market_type: "secondary" },
      result: {
        estimated_value: null, price_per_m2: null,
        value_range_likely: { low: null, high: null }, value_range_wide: { low: null, high: null },
        confidence: null, confidence_band: null,
      },
      inputs: { comps_total: 2, radius_m: null, window_months: 36, comparables: null },
      quality: { ...sampleValuation.quality, coverage: "no_data", as_of: null, accuracy_segment: null, ess: null },
    } satisfies ValuationResponse;

    it("closes a no-estimate reply with the segment and window the API used, before the cost footer", async () => {
      mockGetValuation.mockResolvedValueOnce(withCredits(noData));
      const text = getTextContent(await client.callTool({ name: "estimate_value", arguments: { lat: 52.9, lng: 19.1, area: 55, rooms: 3, market: "secondary" } }));
      expect(text.startsWith("Apartment value estimate")).toBe(true);
      expect(text).toContain("\n\nAssumptions: area 55 m², rooms 3, market secondary, comparables window 36 months\n---\nAPI tokens:");
    });

    it("reads an unset rooms as any and a default market as all, on a successful estimate too", async () => {
      mockGetValuation.mockResolvedValueOnce(withCredits(sampleValuation));
      const text = getTextContent(await client.callTool({ name: "estimate_value", arguments: { lat: 52.2297, lng: 21.0122, area: 55 } }));
      expect(text).toContain("Estimated value:");
      expect(text).toContain("\n\nAssumptions: area 55 m², rooms any, market all, comparables window 24 months\n---");
    });

    it("adds nothing to an unrenderable response", async () => {
      mockGetValuation.mockResolvedValueOnce(withCredits({ ...sampleValuation, segment: undefined } as unknown as ValuationResponse));
      const text = getTextContent(await client.callTool({ name: "estimate_value", arguments: { lat: 52.2, lng: 21.0, area: 55 } }));
      expect(text).toContain("Unexpected response");
      expect(text).not.toContain("Assumptions:");
    });
  });
});

// ── Tests: estimate_land_value ─────────────────────────────────────

const sampleLandValuation: LandValuationResponse = {
  locked: false,
  location: { country_code: "PL", lat: 52.3326, lng: 20.879, county_code: "1465" },
  metric: "estimated_land_value",
  currency: "PLN",
  segment: { property_type: "land", land_type: "plot", area_m2: 1500, area_source: "caller", mpzp_designation: null },
  result: {
    estimated_value: 942000,
    price_per_m2: 628,
    price_per_ha: 6280000,
    value_range_likely: { low: 840000, high: 1050000 },
    value_range_wide: { low: 720000, high: 1230000 },
    confidence: 0.61,
    confidence_band: "medium",
  },
  inputs: {
    comps_total: 18,
    radius_m: 2000,
    window_months: 24,
    comparables: [
      { distance_m: 320, transaction_date: "2025-07-04", area_m2: 1200, price_per_m2: 640, mpzp_designations: ["budownictwoMieszkanioweJednorodzinne"], district: "Stare Babice" },
    ],
  },
  quality: {
    coverage: "covered",
    as_of: "2025-10-30",
    ess: 9.2,
    note: "Indicative market-value estimate for undeveloped land. NOT a certified appraisal (operat szacunkowy).",
  },
};

describe("estimate_land_value", () => {
  it("passes lat/lng + area + landType and formats the estimate (comps included by default)", async () => {
    mockGetLandValuation.mockResolvedValueOnce(withCredits(sampleLandValuation));

    const result = await client.callTool({ name: "estimate_land_value", arguments: { lat: 52.3326, lng: 20.879, area: 1500 } });
    const text = getTextContent(result);

    expect(mockGetLandValuation).toHaveBeenCalledWith(
      { lat: 52.3326, lng: 20.879, parcelId: undefined, area: 1500, landType: undefined, mpzpDesignation: undefined, includeComps: true },
      "test-api-key",
    );
    expect(text).toContain("Building plot value estimate");
    expect(text).toContain("Confidence: medium");
    expect(text).toContain("Stare Babice");
    expect(text).toContain("operat szacunkowy");
    expect(text).toContain("API tokens: 48 left");
  });

  it("passes parcelId with no area (resolved from the cadastre) + optional landType", async () => {
    mockGetLandValuation.mockResolvedValueOnce(withCredits(sampleLandValuation));

    await client.callTool({ name: "estimate_land_value", arguments: { parcelId: "146502_8.0403.10", landType: "agricultural" } });

    expect(mockGetLandValuation).toHaveBeenCalledWith(
      { lat: undefined, lng: undefined, parcelId: "146502_8.0403.10", area: undefined, landType: "agricultural", mpzpDesignation: undefined, includeComps: true },
      "test-api-key",
    );
  });

  it("rejects zero location modes without calling the API", async () => {
    const result = await client.callTool({ name: "estimate_land_value", arguments: { area: 1500 } });
    expect(getTextContent(result)).toContain("exactly one location");
    expect(mockGetLandValuation).not.toHaveBeenCalled();
  });

  it("rejects both lat/lng and parcelId without calling the API", async () => {
    const result = await client.callTool({
      name: "estimate_land_value",
      arguments: { lat: 52.3, lng: 20.8, parcelId: "146502_8.0403.10", area: 1500 },
    });
    expect(getTextContent(result)).toContain("exactly one location");
    expect(mockGetLandValuation).not.toHaveBeenCalled();
  });

  it("rejects a lone lat without lng", async () => {
    const result = await client.callTool({ name: "estimate_land_value", arguments: { lat: 52.3, area: 1500 } });
    expect(getTextContent(result)).toContain("lat and lng must be provided together");
    expect(mockGetLandValuation).not.toHaveBeenCalled();
  });

  it("requires area on the lat/lng path, without calling the API", async () => {
    const result = await client.callTool({ name: "estimate_land_value", arguments: { lat: 52.3326, lng: 20.879 } });
    expect(getTextContent(result)).toContain("area");
    expect(mockGetLandValuation).not.toHaveBeenCalled();
  });

  it("surfaces no_data as a refunded miss (no estimate)", async () => {
    mockGetLandValuation.mockResolvedValueOnce(withCredits({
      ...sampleLandValuation,
      location: { country_code: "PL", lat: 53.4, lng: 18.2, county_code: null },
      result: {
        estimated_value: null, price_per_m2: null, price_per_ha: null,
        value_range_likely: { low: null, high: null }, value_range_wide: { low: null, high: null },
        confidence: null, confidence_band: null,
      },
      inputs: { comps_total: 1, radius_m: null, window_months: 24, comparables: null },
      quality: { ...sampleLandValuation.quality, coverage: "no_data", as_of: null, ess: null },
    } satisfies LandValuationResponse));

    const result = await client.callTool({ name: "estimate_land_value", arguments: { lat: 53.4, lng: 18.2, area: 3000 } });
    const text = getTextContent(result);
    expect(text).toContain("No estimate");
    expect(text).toContain("refunded");
  });

  describe("assumptions line", () => {
    const noData = {
      ...sampleLandValuation,
      segment: { property_type: "land", land_type: "agricultural", area_m2: 3000, area_source: "cadastre", mpzp_designation: ["MN", "MW"] },
      result: {
        estimated_value: null, price_per_m2: null, price_per_ha: null,
        value_range_likely: { low: null, high: null }, value_range_wide: { low: null, high: null },
        confidence: null, confidence_band: null,
      },
      inputs: { comps_total: 1, radius_m: null, window_months: 36, comparables: null },
      quality: { ...sampleLandValuation.quality, coverage: "no_data", as_of: null, ess: null },
    } satisfies LandValuationResponse;

    it("closes a no-estimate reply with land type, designation, area and window, before the cost footer", async () => {
      mockGetLandValuation.mockResolvedValueOnce(withCredits(noData));
      const text = getTextContent(await client.callTool({ name: "estimate_land_value", arguments: { lat: 53.4, lng: 18.2, area: 3000 } }));
      expect(text.startsWith("Agricultural land value estimate")).toBe(true);
      expect(text).toContain("\n\nAssumptions: land type agricultural, designation MN,MW, area 3000 m² (cadastre), comparables window 36 months\n---\nAPI tokens:");
    });

    it("reads no designation as any and an unknown area as n/a, on a successful estimate too", async () => {
      mockGetLandValuation.mockResolvedValueOnce(withCredits(sampleLandValuation));
      const priced = getTextContent(await client.callTool({ name: "estimate_land_value", arguments: { lat: 52.3326, lng: 20.879, area: 1500 } }));
      expect(priced).toContain("Estimated value:");
      expect(priced).toContain("\n\nAssumptions: land type plot, designation any, area 1500 m² (caller), comparables window 24 months\n---");

      mockGetLandValuation.mockResolvedValueOnce(withCredits({ ...noData, segment: { ...noData.segment, area_m2: null, area_source: null, mpzp_designation: null } }));
      const unknownArea = getTextContent(await client.callTool({ name: "estimate_land_value", arguments: { parcelId: "146502_8.0403.10" } }));
      expect(unknownArea).toContain("designation any, area n/a, comparables window 36 months");
    });

    it("keeps an echoed designation on one line and free of angle brackets", async () => {
      mockGetLandValuation.mockResolvedValueOnce(withCredits({
        ...noData,
        segment: { ...noData.segment, mpzp_designation: ["Zzzqq\n\n<b>QXA No estimate: QXB"] },
      }));
      const text = getTextContent(await client.callTool({ name: "estimate_land_value", arguments: { parcelId: "146518_8.0001.1/1", mpzpDesignation: "Zzzqq" } }));
      const line = text.split("\n").find((l) => l.startsWith("Assumptions:"));
      expect(line).toContain("designation Zzzqq bQXA No estimate: QXB,");
      expect(text).not.toContain("<b>");
    });

    it("leaves a locked reply without the line (a missing account is not missing data)", async () => {
      mockGetLandValuation.mockResolvedValueOnce(withCredits({ ...noData, locked: true }));
      const text = getTextContent(await client.callTool({ name: "estimate_land_value", arguments: { lat: 53.4, lng: 18.2, area: 3000 } }));
      expect(text).toContain("needs a signed-in account");
      expect(text).not.toContain("Assumptions:");
    });
  });

  // A 503 carrying the feature-off mode degrades into a plain message and must NOT be reported to
  // error tracking.
  it("degrades a feature-off 503 into a plain unavailable message without reporting", async () => {
    mockGetLandValuation.mockRejectedValueOnce(
      new ApiHttpError("Service unavailable", { status: 503, authMode: "api_key", mode: "avm-disabled" }),
    );

    const result = await client.callTool({ name: "estimate_land_value", arguments: { lat: 52.3326, lng: 20.879, area: 1500 } });
    expect(result.isError).toBe(true);
    const text = getTextContent(result);
    expect(text).toContain("temporarily unavailable");
    expect(text).not.toContain("-disabled");
    expect(mockSentryCaptureException).not.toHaveBeenCalled();
  });

  // Any other 503 stays on the normal error path (reported, generic message).
  it("reports a 503 without the feature-off mode on the normal error path", async () => {
    mockGetLandValuation.mockRejectedValueOnce(
      new ApiHttpError("Service unavailable - the data is temporarily unavailable. Try again shortly.", { status: 503, authMode: "api_key" }),
    );

    const result = await client.callTool({ name: "estimate_land_value", arguments: { lat: 52.3326, lng: 20.879, area: 1500 } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).not.toContain("temporarily unavailable — this feature");
    expect(mockSentryCaptureException).toHaveBeenCalled();
  });
});

// ── Tests: get_permits_in_area ─────────────────────────────────────

const samplePermitsArea: PermitsAreaResponse = {
  locked: false,
  query: { lat: 52.0928, lng: 21.0225, radius_km: 2, date_from: "2024-10-16", intent: "all", works_type: "new_construction" },
  data: [
    {
      record_kind: "permit", intent_type: "new_building", object_category: "XIII", works_type: "new_construction",
      status: null, decision_date: "2026-03-02", intake_date: "2025-11-20", authority: "Starosta Powiatu Piaseczyńskiego",
      address_street: "ul. Wzorcowa", address_number: "7A", address_city: "Józefosław", volume_m3: 10000,
    },
  ],
  truncated: false,
  aggregate: {
    case_count: 1,
    by_year: [{ year: 2026, by_category: [{ object_category: "XIII", case_count: 1, volume_m3_sum: 10000, volume_m3_known: 1 }] }],
  },
  parcels_in_radius: 4821,
  corpus_coverage: { basis: "cadastral_partial", held_parcels: null, source_parcels: null, held_pct: null, counties: null, as_of: "2026-09-01", note: "n/a" },
  freshness: { as_of: "2026-10-10T04:00:00.000Z", latest_decision_date: "2026-09-28" },
  note: "Cases are matched through the parcel geometry we hold.",
};

describe("get_permits_in_area", () => {
  it("passes the circle and filters through and formats the area report with the credit footer", async () => {
    mockGetPermitsInArea.mockResolvedValueOnce(withCredits(samplePermitsArea));

    const result = await client.callTool({
      name: "get_permits_in_area",
      arguments: { lat: 52.0928, lng: 21.0225, radiusKm: 1.5, intent: "multi_family", limit: 20 },
    });
    const text = getTextContent(result);

    expect(mockGetPermitsInArea).toHaveBeenCalledWith(
      {
        lat: 52.0928, lng: 21.0225, radiusKm: 1.5, dateFrom: undefined, dateTo: undefined, intent: "multi_family",
        categories: undefined, excludeCategories: undefined, worksType: undefined, limit: 20, cursor: undefined, aggregateOnly: undefined,
      },
      "test-api-key",
    );
    expect(text).toContain("Parcels we hold in this circle: 4,821");
    expect(text).toContain("2026 | XIII multi-family | 1");
    expect(text).toContain("ul. Wzorcowa 7A");
    expect(text).toContain("Note: Cases are matched through the parcel geometry we hold.");
    expect(text).toContain("API tokens: 48 left");
  });

  it("rejects a radius above 2 km and a point outside Poland before calling the API", async () => {
    const tooWide = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 52.1, lng: 21.0, radiusKm: 3 } });
    expect(tooWide.isError).toBe(true);
    const abroad = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 48.85, lng: 2.35 } });
    expect(abroad.isError).toBe(true);
    expect(mockGetPermitsInArea).not.toHaveBeenCalled();
  });

  it("rejects a malformed dateFrom and an unknown intent before calling the API", async () => {
    const badDate = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 52.1, lng: 21.0, dateFrom: "01.02.2024" } });
    expect(badDate.isError).toBe(true);
    const badIntent = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 52.1, lng: 21.0, intent: "commercial" } });
    expect(badIntent.isError).toBe(true);
    expect(mockGetPermitsInArea).not.toHaveBeenCalled();
  });

  it("passes dateTo, category arrays, cursor and aggregateOnly to the client unchanged", async () => {
    mockGetPermitsInArea.mockResolvedValueOnce(withCredits({
      ...samplePermitsArea,
      truncated: true,
      pagination: { limit: 20, has_more: true, next_cursor: "next_PAGE-1" },
    }));

    const result = await client.callTool({
      name: "get_permits_in_area",
      arguments: {
        lat: 52.0928, lng: 21.0225, dateFrom: "2020-01-01", dateTo: "2024-12-31",
        categories: ["XIII", "I"], excludeCategories: ["XXVI"], cursor: "prev_PAGE-0", limit: 20,
      },
    });

    expect(mockGetPermitsInArea).toHaveBeenCalledWith(
      expect.objectContaining({
        dateFrom: "2020-01-01", dateTo: "2024-12-31", categories: ["XIII", "I"], excludeCategories: ["XXVI"], cursor: "prev_PAGE-0",
      }),
      "test-api-key",
    );
    const text = getTextContent(result);
    expect(text).toContain('Next page: pass cursor="next_PAGE-1"');
    expect(text).toContain("next page: 1 listed"); // a cursor was sent, so this is a continuation page
  });

  it("passes aggregateOnly through and prints the aggregate without a 'no cases' claim", async () => {
    mockGetPermitsInArea.mockResolvedValueOnce(withCredits({
      ...samplePermitsArea,
      data: [],
      query: { ...samplePermitsArea.query, aggregate_only: true },
    }));

    const result = await client.callTool({
      name: "get_permits_in_area",
      arguments: { lat: 52.0928, lng: 21.0225, aggregateOnly: true },
    });

    expect(mockGetPermitsInArea).toHaveBeenCalledWith(expect.objectContaining({ aggregateOnly: true }), "test-api-key");
    const text = getTextContent(result);
    expect(text).toContain("2026 | XIII multi-family | 1");
    expect(text).toContain("The case list was not requested (aggregateOnly)");
    expect(text).not.toContain("No cases matched");
  });

  it("rejects an unknown or lower-case category and an empty category array before calling the API", async () => {
    for (const categories of [["XXXI"], ["xiii"], []]) {
      const result = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 52.1, lng: 21.0, categories } });
      expect(result.isError).toBe(true);
    }
    const excluded = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 52.1, lng: 21.0, excludeCategories: ["IL"] } });
    expect(excluded.isError).toBe(true);
    const badDateTo = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 52.1, lng: 21.0, dateTo: "31.12.2025" } });
    expect(badDateTo.isError).toBe(true);
    expect(mockGetPermitsInArea).not.toHaveBeenCalled();
  });

  it("refuses an empty cursor and one longer than the API accepts before calling the API", async () => {
    for (const cursor of ["", "A".repeat(301)]) {
      const result = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 52.1, lng: 21.0, cursor } });
      expect(result.isError).toBe(true);
    }
    mockGetPermitsInArea.mockResolvedValueOnce(withCredits(samplePermitsArea));
    const edge = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 52.1, lng: 21.0, cursor: "A".repeat(300) } });
    expect(edge.isError).toBeFalsy();
    expect(mockGetPermitsInArea).toHaveBeenCalledTimes(1);
  });

  it("a radius above 2 km is refused with a hint to make several calls, not a bare schema error", async () => {
    const result = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 52.1, lng: 21.0, radiusKm: 5 } });
    expect(result.isError).toBe(true);
    const text = getTextContent(result);
    expect(text).toContain("several calls with neighbouring centre points");
    expect(mockGetPermitsInArea).not.toHaveBeenCalled();
  });

  it("requires lat and lng", async () => {
    const result = await client.callTool({ name: "get_permits_in_area", arguments: { radiusKm: 1 } });
    expect(result.isError).toBe(true);
    expect(mockGetPermitsInArea).not.toHaveBeenCalled();
  });

  // A 503 carrying the feature-off mode: plain message, and NOT reported to error tracking.
  it("degrades a feature-off 503 into a plain unavailable message without reporting", async () => {
    mockGetPermitsInArea.mockRejectedValueOnce(
      new ApiHttpError("Service unavailable", { status: 503, authMode: "api_key", mode: "area-disabled" }),
    );

    const result = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 52.0928, lng: 21.0225 } });
    expect(result.isError).toBe(true);
    const text = getTextContent(result);
    expect(text).toContain("temporarily unavailable");
    expect(text).not.toContain("-disabled");
    expect(mockSentryCaptureException).not.toHaveBeenCalled();
  });

  it("reports a 503 without the feature-off mode on the normal error path", async () => {
    mockGetPermitsInArea.mockRejectedValueOnce(
      new ApiHttpError("Service unavailable - the data is temporarily unavailable. Try again shortly.", { status: 503, authMode: "api_key" }),
    );

    const result = await client.callTool({ name: "get_permits_in_area", arguments: { lat: 52.0928, lng: 21.0225 } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).not.toContain("this feature is briefly switched off");
    expect(mockSentryCaptureException).toHaveBeenCalled();
  });
});

// ── Tests: search_by_polygon ───────────────────────────────────────

describe("search_by_polygon", () => {
  const polygon = {
    type: "Polygon" as const,
    coordinates: [[[21.0, 52.2], [21.01, 52.2], [21.01, 52.21], [21.0, 52.21], [21.0, 52.2]]],
  };

  it("passes polygon and maps propertyType to number", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(sampleSpatialResponse));

    await client.callTool({
      name: "search_by_polygon",
      arguments: { polygon, propertyType: "unit" },
    });

    expect(mockSearchByPolygon).toHaveBeenCalledWith(
      expect.objectContaining({
        polygon,
        propertyType: 4,
      }),
      "test-api-key",
    );
  });

  it("passes optional filters", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(sampleSpatialResponse));

    await client.callTool({
      name: "search_by_polygon",
      arguments: { polygon, minPrice: 300000, dateFrom: "2024-01-01", limit: 50 },
    });

    expect(mockSearchByPolygon).toHaveBeenCalledWith(
      expect.objectContaining({
        minPrice: 300000,
        dateFrom: "2024-01-01",
        limit: 50,
      }),
      "test-api-key",
    );
  });

  it("forwards landUse (joined), buildingStoreys (joined) and footprint bounds", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(sampleSpatialResponse));

    await client.callTool({
      name: "search_by_polygon",
      arguments: {
        polygon,
        landUse: ["gruntyRolne", "unknown"], buildingStoreys: ["1", "3plus"],
        minFootprintArea: 100, maxFootprintArea: 200,
      },
    });

    expect(mockSearchByPolygon).toHaveBeenCalledWith(
      expect.objectContaining({
        landUse: "gruntyRolne,unknown",
        buildingStoreys: "1,3plus",
        minFootprintArea: 100,
        maxFootprintArea: 200,
      }),
      "test-api-key",
    );
  });

  it("forwards excludeFractionalShares to the spatial body when set", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(sampleSpatialResponse));

    await client.callTool({
      name: "search_by_polygon",
      arguments: { polygon, propertyType: "land", excludeFractionalShares: true },
    });

    expect(mockSearchByPolygon).toHaveBeenCalledWith(
      expect.objectContaining({ excludeFractionalShares: true }),
      "test-api-key",
    );
  });

  it("rejects malformed buildingStoreys tokens at the schema", async () => {
    const result = await client.callTool({
      name: "search_by_polygon",
      arguments: { polygon, buildingStoreys: ["3abc"] },
    });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("Invalid buildingStoreys token");
    expect(mockSearchByPolygon).not.toHaveBeenCalled();
  });

  it("shows truncation warning when response is truncated", async () => {
    const truncated: SpatialSearchResponse = {
      ...sampleSpatialResponse,
      truncated: true,
      total: 5000,
    };
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(truncated));

    const result = await client.callTool({
      name: "search_by_polygon",
      arguments: { polygon },
    });
    const text = getTextContent(result);

    expect(text).toContain("truncated");
    expect(text).toContain("5");
  });
});

describe("search_by_polygon - page", () => {
  const polygon = {
    type: "Polygon" as const,
    coordinates: [[[21.0, 52.2], [21.01, 52.2], [21.01, 52.21], [21.0, 52.21], [21.0, 52.2]]],
  };
  // The reply is the requested page alone, as the API sends it, confirmed by `pagination`.
  const pageOf = (page: number, n: number, total: number): SpatialSearchResponse => {
    const start = (page - 1) * 50;
    return {
      ...sampleSpatialResponse,
      features: Array.from({ length: n }, (_, i) => ({
        ...sampleSpatialResponse.features[0]!,
        properties: { ...sampleSpatialResponse.features[0]!.properties, id: `sp-${String(start + i + 1).padStart(3, "0")}` },
      })),
      truncated: n >= 50,
      total,
      pagination: { page, limit: 50, total, pages: Math.ceil(total / 50) },
    };
  };
  const callPage = async (args: Record<string, unknown>) =>
    client.callTool({ name: "search_by_polygon", arguments: { polygon, ...args } });

  it.each([
    [1, 50, "1", "50"],
    [2, 50, "51", "100"],
    [3, 30, "101", "130"],
  ].flatMap(([page, rows, first, last]) => (["compact", "full"] as const).map((format) => [page, format, rows, first, last] as [number, string, number, string, string])),
  )("asks for page %i (%s) with the page size as limit (page wins over limit) and numbers rows from the page offset", async (page, format, rows, first, last) => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(pageOf(page, rows, 130)));

    const text = getTextContent(await callPage({ page, limit: 7, format }));

    expect(mockSearchByPolygon).toHaveBeenCalledWith(expect.objectContaining({ limit: 50, page }), "test-api-key");
    expect(text).toContain(`Page ${page} of 3 (50 per page; total 130).`);
    expect(text).toContain("Each page is a separate call billed like the first (5 API tokens).");
    expect(text).toMatch(new RegExp(`^${first}\\. `, "m"));
    expect(text).toMatch(new RegExp(`^${last}\\. `, "m"));
    expect(text).toContain(`id: sp-${first.padStart(3, "0")}`);
    expect(text).not.toContain(`id: sp-${String(Number(first) - 1).padStart(3, "0")}`);
    expect(text).not.toContain("truncated");
  });

  it.each([["compact"], ["full"]])("shows page 20 rows 951-1000 in %s format and says the page limit is reached", async (format) => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(pageOf(20, 50, 2500)));
    const ok = await callPage({ page: 20, format });
    expect(ok.isError).toBeFalsy();
    expect(mockSearchByPolygon).toHaveBeenCalledWith(expect.objectContaining({ limit: 50, page: 20 }), "test-api-key");
    const text = getTextContent(ok);
    expect(text).toContain("Page 20 of 20");
    expect(text).toContain("Page limit reached (max 20)");
    expect(text).toMatch(/^951\. /m);
    expect(text).toMatch(/^1000\. /m);
    expect(text).toContain("id: sp-951");
  });

  it("rejects page 21 before calling the API", async () => {
    const bad = await callPage({ page: 21 });
    expect(bad.isError).toBe(true);
    expect(mockSearchByPolygon).not.toHaveBeenCalled();
  });

  it("past the last page says how many rows there are in total", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(pageOf(4, 0, 130)));

    const text = getTextContent(await callPage({ page: 4 }));

    expect(text).toContain("Page 4 is past the last page (3; total 130).");
  });

  describe("a page the API does not confirm", () => {
    it("refuses page 2 against an API without pagination instead of showing page 1 rows as page 2", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits({ ...pageOf(1, 50, 130), pagination: undefined }));
      const result = await callPage({ page: 2 });
      expect(result.isError).toBe(true);
      expect(getTextContent(result)).toContain("Paging temporarily unavailable");
      expect(getTextContent(result)).not.toContain("id: sp-001");
      expect(getTextContent(result)).toContain("API tokens");
    });

    it("still serves page 1 against an API without pagination", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits({ ...pageOf(1, 50, 130), pagination: undefined }));
      const result = await callPage({ page: 1 });
      expect(result.isError).toBeFalsy();
      expect(getTextContent(result)).toContain("Page 1 of 3 (50 per page; total 130). More pages: yes - next: page=2.");
    });

    it("refuses a reply that confirms another page than the asked one", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(pageOf(1, 50, 130)));
      const result = await callPage({ page: 2 });
      expect(result.isError).toBe(true);
      expect(getTextContent(result)).toContain("Paging temporarily unavailable");
    });
  });

  describe("period line", () => {
    const datedOf = (dates: string[], total = dates.length): SpatialSearchResponse => ({
      ...sampleSpatialResponse,
      features: dates.map((d, i) => ({
        ...sampleSpatialResponse.features[0]!,
        properties: { ...sampleSpatialResponse.features[0]!.properties, id: `sp-${String(i + 1).padStart(3, "0")}`, transaction_date: d },
      })),
      truncated: total > dates.length,
      total,
    });
    const run = async (args: Record<string, unknown>) =>
      getTextContent(await client.callTool({ name: "search_by_polygon", arguments: { polygon, ...args } }));

    it("follows the row notes with the period of the rows shown", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(["2024-03-03", "2020-01-01"])));
      const text = await run({});
      expect(text.startsWith("Found 2 transactions in polygon (showing 2):")).toBe(true);
      expect(text).toContain("\n\nPeriod: no date filter (all dates); rows shown span 2020-01-01 to 2024-03-03\n---");
      expect(text.indexOf("Period:")).toBeGreaterThan(text.indexOf("transactionType not set"));
    });

    it("names the given range", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(["2024-03-03"])));
      expect(await run({ dateFrom: "2024-01-01", dateTo: "2024-06-30" })).toContain("Period: date filter 2024-01-01 to 2024-06-30; rows shown span 2024-03-03 to 2024-03-03");
    });

    it("treats a date that does not exist as no filter", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(["2024-03-03"])));
      const text = await run({ dateFrom: "2024-00-10", dateTo: "2024-13-45" });
      expect(text).toContain("Period: no date filter (all dates); rows shown span 2024-03-03 to 2024-03-03");
      expect(text).not.toContain("date filter 2024-00-10");
    });

    it("spans the 50 rows displayed, not the whole response, and for a page only that page", async () => {
      const dates = [...Array.from({ length: 50 }, () => "2024-01-01"), ...Array.from({ length: 10 }, () => "2021-02-02")];
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(datedOf(dates, 60)));
      expect(await run({ limit: 100 })).toContain("rows shown span 2024-01-01 to 2024-01-01");

      const pageTwo = datedOf(Array.from({ length: 10 }, () => "2021-02-02"), 60);
      mockSearchByPolygon.mockResolvedValueOnce(withCredits({ ...pageTwo, pagination: { page: 2, limit: 50, total: 60, pages: 2 } }));
      expect(await run({ page: 2 })).toContain("rows shown span 2021-02-02 to 2021-02-02");
    });

    it("adds no period to an empty reply or to a page past the last one", async () => {
      mockSearchByPolygon.mockResolvedValueOnce(withCredits({ ...sampleSpatialResponse, features: [], total: 0, truncated: false }));
      const empty = await run({});
      expect(empty.startsWith("No transactions found in the specified polygon (total: 0).\nFilters used: none\nDefaults applied: transactionType=all, dates=all")).toBe(true);
      expect(empty).not.toContain("Period:");

      const past = { ...datedOf([], 1), pagination: { page: 4, limit: 50, total: 1, pages: 1 } };
      mockSearchByPolygon.mockResolvedValueOnce(withCredits(past));
      expect(await run({ page: 4 })).not.toContain("Period:");
    });
  });

  it("without page passes limit through and adds no paging text", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(sampleSpatialResponse));

    const text = getTextContent(await client.callTool({ name: "search_by_polygon", arguments: { polygon, limit: 50 } }));

    expect(mockSearchByPolygon).toHaveBeenCalledWith(expect.objectContaining({ limit: 50, page: undefined }), "test-api-key");
    expect(text).not.toContain("More pages");
  });

  it("states the page range of each mode in the page description of search_transactions", async () => {
    const { tools } = await client.listTools();
    const page = tools.find((t) => t.name === "search_transactions")?.inputSchema.properties?.page as { description?: string } | undefined;
    expect(page?.description).toContain("1-10");
    expect(page?.description).toContain("1-20");
  });
});

// ── Tests: compact rows by default, format="full", response size guard ──

const BASELINE_PATH = new URL("./fixtures/full-format-baseline.json", import.meta.url);
const FULL_BASELINE = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Record<string, string>;
// UPDATE_FULL_BASELINE=1 rewrites the baseline after an intended change to the full format; review the diff.
const UPDATE_BASELINE = process.env.UPDATE_FULL_BASELINE === "1";
// Not 20 000: the shared-deed warning (~104 chars) sits under each of 50 rows, so the worst fixture
// measures ~28 000 (full format ~65 000); this is a regression budget, not a tight fit.
const MAX_COMPACT_RESPONSE_CHARS = 30_000;

async function runCase(c: HandlerCase, extra: Record<string, unknown> = {}): Promise<string> {
  queueCase(c, { getTransactions: mockGetTransactions, getTransactionsSummary: mockGetTransactionsSummary, searchByPolygon: mockSearchByPolygon });
  return getTextContent(await client.callTool({ name: c.tool, arguments: { ...c.args, ...extra } }));
}

// A 60 KB mismatch printed whole buries the cause, so report only where the two texts part ways.
function firstDifference(actual: string, expected: string): string | null {
  if (actual === expected) return null;
  let i = 0;
  while (i < actual.length && i < expected.length && actual[i] === expected[i]) i++;
  const around = (t: string) => JSON.stringify(t.slice(Math.max(0, i - 40), i + 80));
  return `differs at char ${i} (lengths ${actual.length} vs ${expected.length}): actual ${around(actual)} expected ${around(expected)}`;
}

describe("format parameter on the search tools", () => {
  const regenerated: Record<string, string> = {};

  afterAll(() => {
    if (UPDATE_BASELINE) writeFileSync(BASELINE_PATH, JSON.stringify({ ...FULL_BASELINE, ...regenerated }, null, 2) + "\n");
  });

  it.each(BASELINE_CASES)("$name: format=full is byte-identical to the frozen full reply", async (c) => {
    const text = await runCase(c, { format: "full" });
    if (UPDATE_BASELINE) regenerated[c.name] = text;
    else expect(firstDifference(text, FULL_BASELINE[c.name] ?? "")).toBeNull();
  });

  it.each(["search_transactions", "search_by_area", "search_by_polygon"] as const)("%s defaults to compact rows, same as format=compact", async (tool) => {
    const c = BASELINE_CASES.find((x) => x.tool === tool && x.summary !== "fail")!;
    const omitted = await runCase(c);
    const explicit = await runCase(c, { format: "compact" });

    expect(omitted).toBe(explicit);
    expect(omitted).toContain('Compact rows ([…] = computed, approximated or inferred value). format="full" adds plan designation, building, deed and hazard details.');
    expect(omitted).toMatch(/^1\. \d{4}-\d{2}-\d{2} \| /m);
    expect(omitted).toContain("id: 5c0ffee0-");
    expect(omitted).not.toContain("Plan designation");
    expect(omitted).not.toContain("county:");
    expect(omitted).not.toContain("Ownership:");
  });

  describe("timestamp dates from the API", () => {
    const stamped = {
      ...sampleTransactionsResponse,
      data: [{ ...sampleTransaction, transaction_date: "2026-08-12T00:00:00.000Z" }],
    };

    for (const [name, args] of [
      ["search_transactions", {}],
      ["search_by_area", { latitude: 52.23, longitude: 21.01, radiusKm: 2 }],
    ] as const) {
      it(`${name} compact row prints YYYY-MM-DD`, async () => {
        mockGetTransactions.mockResolvedValueOnce(withCredits(stamped));
        mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
        const text = getTextContent(await client.callTool({ name, arguments: { ...args } }));
        expect(text).toContain("1. 2026-08-12 | ");
        expect(text).not.toContain("T00:00");
      });

      it(`${name} format="full" prints YYYY-MM-DD like compact`, async () => {
        mockGetTransactions.mockResolvedValueOnce(withCredits(stamped));
        mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
        const text = getTextContent(await client.callTool({ name, arguments: { ...args, format: "full" } }));
        expect(text).toContain("Date: 2026-08-12 | ");
        expect(text).not.toContain("T00:00");
      });
    }
  });

  it("keeps the legend out of the full format and out of an empty reply", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    const full = getTextContent(await client.callTool({ name: "search_transactions", arguments: { format: "full" } }));
    expect(full).not.toContain("Compact rows");

    mockGetTransactions.mockResolvedValueOnce(withCredits({ data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 } }));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 0 }));
    const empty = getTextContent(await client.callTool({ name: "search_transactions", arguments: {} }));
    expect(empty).toContain("No transactions found");
    expect(empty).not.toContain("Compact rows");
  });

  it("carries the reply-level notes in both formats and keeps them out of the rows", async () => {
    const shareRow = { ...sampleTransaction, id: "tx-share", share_basis: "fraction" as const };
    const rows: TransactionsResponse = { data: [shareRow, { ...sampleTransaction, id: "tx-2" }], pagination: { page: 1, limit: 10, total: 2, pages: 1 } };
    const shareNote = "1 of the rows shown are fractional ownership shares";
    const typeNote = "transactionType not set: results may include non-market deeds";
    for (const format of ["compact", "full"] as const) {
      mockGetTransactions.mockResolvedValueOnce(withCredits(rows));
      mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
      const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", sort: "price", format } }));
      expect(text, format).toContain(shareNote);
      expect(text, format).toContain(typeNote);
      expect(text.startsWith("Found "), format).toBe(true);
    }

    mockGetTransactions.mockResolvedValueOnce(withCredits(rows));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    const compact = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", sort: "price" } }));
    // Notes follow the whole list, so the legend still closes the rows and no row line carries a note.
    expect(compact.indexOf("Compact rows (")).toBeGreaterThan(0);
    expect(compact.indexOf("Compact rows (")).toBeLessThan(compact.indexOf(shareNote));
    expect(compact.indexOf("Compact rows (")).toBeLessThan(compact.indexOf(typeNote));
    expect(compact.split("\n").filter((l) => /^\d+\. /.test(l)).some((l) => l.includes("transactionType") || l.includes("fractional ownership shares"))).toBe(false);
  });

  it("carries the undated-rows note in both formats, after the rows and the legend, and on an empty page", async () => {
    const note = "Note: 4027 more transactions match the other filters but have no recorded date, so the date filter excludes them.";
    const c = BASELINE_CASES.find((x) => x.undatedExcluded != null)!;
    const compact = await runCase(c);
    const full = await runCase(c, { format: "full" });
    expect(compact.split(note)).toHaveLength(2);
    expect(full.split(note)).toHaveLength(2);
    expect(compact.indexOf("Compact rows (")).toBeLessThan(compact.indexOf(note));
    expect(compact.indexOf(note)).toBeLessThan(compact.indexOf("transactionType not set"));
    expect(full.indexOf(note)).toBeLessThan(full.indexOf("transactionType not set"));
    for (const text of [compact, full]) {
      expect(text.split("\n").filter((l) => /^\d+\. /.test(l)).some((l) => l.includes("no recorded date"))).toBe(false);
    }

    const emptyRows: TransactionsResponse = {
      data: [],
      pagination: { page: 1, limit: 10, total: 0, pages: 0 },
      undated_excluded: { count: 12, capped: false },
    };
    const empty = async (extra: Record<string, unknown>) => {
      mockGetTransactions.mockResolvedValueOnce(withCredits(emptyRows));
      mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 0 }));
      return getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", dateFrom: "2020-01-01", ...extra } }));
    };
    const emptyCompact = await empty({});
    expect(emptyCompact).toMatch(/^No transactions found/);
    expect(emptyCompact).toContain("Note: 12 more transactions match the other filters but have no recorded date");
    expect(emptyCompact).not.toContain("Compact rows");
    expect(await empty({ format: "full" })).toBe(emptyCompact);
  });

  it("does not echo format as a filter in an empty reply", async () => {
    const emptyRows: TransactionsResponse = { data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 } };
    const emptySummary = { ...sampleSummary, total: 0 };
    const empty = async (extra: Record<string, unknown>) => {
      mockGetTransactions.mockResolvedValueOnce(withCredits(emptyRows));
      mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(emptySummary));
      return getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", ...extra } }));
    };
    const plain = await empty({});
    expect(plain).toContain("Filters used: location=Mokotów");
    expect(await empty({ format: "full" })).toBe(plain);
    expect(await empty({ format: "compact" })).toBe(plain);

    mockSearchByPolygon.mockResolvedValueOnce(withCredits({ ...sampleSpatialResponse, features: [], total: 0 }));
    const polygonText = getTextContent(await client.callTool({
      name: "search_by_polygon",
      arguments: { polygon: SQUARE_POLYGON, propertyType: "unit", format: "full" },
    }));
    expect(polygonText).toContain("Filters used: propertyType=unit");
    expect(polygonText).not.toContain("format=");
  });

  it("lets summaryOnly win: format changes nothing and no rows or legend appear", async () => {
    const summaryReply = { data: { ...sampleSummary, median_window: { from: "2024-10-26", to: "2026-10-26", n: 845, months: 24 } }, creditInfo };
    mockGetTransactionsSummary.mockResolvedValueOnce(summaryReply);
    const plain = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", summaryOnly: true } }));
    mockGetTransactionsSummary.mockResolvedValueOnce(summaryReply);
    const withFormat = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", summaryOnly: true, format: "full" } }));

    expect(withFormat).toBe(plain);
    expect(plain).not.toContain("Compact rows");
    expect(plain).not.toMatch(/^1\. /m);
    expect(mockGetTransactions).not.toHaveBeenCalled();
  });

  it("offers exactly compact and full on the search tools and rejects anything else", async () => {
    const { tools } = await client.listTools();
    for (const name of ["search_transactions"]) {
      const format = tools.find((t) => t.name === name)?.inputSchema.properties?.format as { enum?: string[] } | undefined;
      expect(format?.enum, `${name} format values`).toEqual(["compact", "full"]);
    }
    const result = await client.callTool({ name: "search_transactions", arguments: { format: "wide" } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("format");
    expect(mockGetTransactions).not.toHaveBeenCalled();
  });
});

describe("compact response size guard", () => {
  // Regression budget on worst-case fixtures: 50 rows with every marker, flag and warning, low-balance footer.
  it.each(sizeGuardCases())("$name stays within the compact size budget", async (c) => {
    const text = await runCase(c);
    const rows = text.match(/^\d+\. /gm)?.length ?? 0;
    expect(rows, `${c.name}: the fixture must display 50 rows to measure the worst case`).toBe(50);
    if (text.length > MAX_COMPACT_RESPONSE_CHARS) {
      const fullLength = (await runCase(c, { format: "full" })).length;
      expect.fail(`${c.name}: compact reply is ${text.length} chars, over the ${MAX_COMPACT_RESPONSE_CHARS} budget (it already allows the ~104-char shared-deed warning under each of 50 rows; format="full" for comparison: ${fullLength} chars)`);
    }
  });
  // Compact lengths of the same fixtures before the shared-values header, short coordinates, merged
  // tips and shorter footer/notes. Frozen: the reduction must hold in total and not regress per case.
  const PRE_DIET_COMPACT_CHARS: Record<string, number> = {
    "search_transactions limit=50 provenance": 22820, "search_transactions limit=50 fractional": 24378, "search_transactions limit=50 shared-deeds": 28128,
    "search_by_area limit=50 provenance": 22909, "search_by_area limit=50 fractional": 24467, "search_by_area limit=50 shared-deeds": 28217,
    "search_by_area page=2 provenance": 23064, "search_by_area page=2 fractional": 24716, "search_by_area page=2 shared-deeds": 28164,
    "search_by_polygon limit=100 provenance": 22161, "search_by_polygon limit=100 fractional": 23719, "search_by_polygon limit=100 shared-deeds": 22319,
    "search_by_polygon page=2 provenance": 22226, "search_by_polygon page=2 fractional": 23878, "search_by_polygon page=2 shared-deeds": 22382,
  };
  it("the 50-row fixtures are at least 15% shorter in total than before the diet (each case at least 12%)", async () => {
    let before = 0;
    let after = 0;
    for (const c of sizeGuardCases()) {
      const base = PRE_DIET_COMPACT_CHARS[c.name];
      expect(base, `${c.name}: no pre-diet length recorded`).toBeDefined();
      // The historical comparison predates these extra fields; the absolute budget above counts them.
      const len = (await runCase(c)).replace(/ \| (?:Function|gmina): [^|\n]*?(?= \| |\n|$)/g, "").length;
      expect(len, `${c.name}: ${len} vs ${base}`).toBeLessThanOrEqual(Math.floor(base! * 0.88));
      before += base!;
      after += len;
    }
    expect(after).toBeLessThanOrEqual(Math.floor(before * 0.85));
  });
});

// ── Tests: optional tools (CENOGRAM_EXPERIMENTAL_TOOLS=1) ──
// These 4 tools are gated off by default; the default suite above asserts their absence.
// Here we flip the flag and build a SEPARATE server/client so the nested describes
// register + exercise them. `client` is shadowed → the describes below bind lexically to
// this flag-on client, not the module-level (flag-off) one. Env is restored in afterAll.
describe("optional tools (flag on)", () => {
  let client: Client;
  let prevFlag: string | undefined;

  beforeAll(async () => {
    prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
    const { createMcpServer } = await import("../index.js");
    const server = createMcpServer("test-api-key");
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: "test-client-exp", version: "1.0.0" });
    await client.connect(clientTransport);
  });

  afterAll(() => {
    if (prevFlag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prevFlag;
  });

  it("lists 23 tools including the 8 optional ones; the retired catalogs and parcel layers are hidden, not gone", async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(23);
    const names = tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining([
      "get_rental_yield",
      "get_price_spread",
      "get_offer_market",
      "get_flood_risk",
      "list_coverage",
      "list_developer_investments",
      "get_primary_market_in_area",
      "get_area_report",
    ]));
    for (const retired of ["list_rental_yield_locations", "list_price_spread_locations", "list_flood_risk_locations", "get_parcel_mpzp", "get_parcel_land_class"]) {
      expect(names, `${retired} should be out of tools/list`).not.toContain(retired);
    }
  });

  it("instructions surface the rental-yield workflow when the tools are registered (cross-check)", () => {
    // Same flag drives both the instructions line and the registration — flag on → both present.
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toContain("get_rental_yield");
    expect(instructions).toContain("get_price_spread");
    expect(instructions).toContain("get_area_report ≤50 km²");
  });

describe("get_rental_yield", () => {
  const sampleYield = {
    location: { name: "Warszawa", country_code: "PL", location_type: "city", teryt: "1465" },
    metric: "indicative_gross_rental_yield",
    currency: "PLN",
    segment: { market_type: "secondary", property_type: "apartment", area_bucket: null },
    result: { gross_yield_pct: 5.5, calculation_method: "ratio_of_market_medians", matched_observations: false },
    inputs: {
      rent: { median_monthly_asking_per_m2: 75.45, annualized_per_m2: 905.4, sample_n: 7000, snapshot_date: "2025-11-20" },
      transaction: { median_price_per_m2: 16400, sample_n: 13000, window: { from: "2024-11-20", to: "2025-11-23" } },
    },
    distribution: {
      asking_rent_monthly_per_m2: { p10: 50, p25: 62, p50: 75.45, p75: 90, p90: 110 },
      transaction_price_per_m2: { p10: 12000, p25: 14000, p50: 16400, p75: 19000, p90: 22000 },
    },
    assumptions: { vacancy_included: false, tax_included: false, maintenance_included: false, transaction_costs_included: false },
    quality: { coverage: "full", confidence: "high", as_of: "2025-11-23", stale: false, notes: ["indicative gross yield, excludes vacancy and tax"] },
  };

  it("returns a friendly message when neither location nor teryt is given", async () => {
    const result = await client.callTool({ name: "get_rental_yield", arguments: {} });
    const text = getTextContent(result);
    expect(text).toContain("location");
    expect(text).toContain("teryt");
    expect(mockGetRentalYield).not.toHaveBeenCalled();
  });

  it("formats a yield result and passes location through", async () => {
    mockGetRentalYield.mockResolvedValueOnce(withCredits(sampleYield));
    const result = await client.callTool({ name: "get_rental_yield", arguments: { location: "Warszawa" } });
    const text = getTextContent(result);
    expect(text).toContain("Warszawa");
    expect(text).toContain("5.5%");
    expect(text).toContain("secondary market");
    expect(mockGetRentalYield).toHaveBeenCalledWith({ location: "Warszawa", teryt: undefined, areaBucket: undefined }, expect.any(String));
  });

  it("no_rental_data coverage → tip points at list_coverage(rental_yield), REST-URL note hidden", async () => {
    const noData = {
      ...sampleYield,
      result: { ...sampleYield.result, gross_yield_pct: null },
      inputs: { rent: { ...sampleYield.inputs.rent, sample_n: null }, transaction: sampleYield.inputs.transaction },
      quality: { ...sampleYield.quality, coverage: "no_rental_data", notes: ["Brak danych czynszowych dla tej lokalizacji — listę pokrytych miast zwraca GET /api/v1/rental-yield/locations"] },
    };
    mockGetRentalYield.mockResolvedValueOnce(withCredits(noData));
    const result = await client.callTool({ name: "get_rental_yield", arguments: { teryt: "0215" } });
    const text = getTextContent(result);
    expect(text).toContain('list_coverage(metric="rental_yield")');
    // REST path note suppressed in MCP output (LLM gets a tool name, not a URL)
    expect(text).not.toContain("/api/v1/rental-yield/locations");
  });

  it("a gmina answered for its county says so in the heading", async () => {
    mockGetRentalYield.mockResolvedValueOnce(withCredits({
      ...sampleYield,
      location: { name: "ełcki", country_code: "PL", location_type: "county", teryt: "2805" },
      quality: { ...sampleYield.quality, notes: ["Ełk is a gmina (280501, 280502); this measure is county-level, answered for county 2805 (ełcki)"] },
    }));
    const result = await client.callTool({ name: "get_rental_yield", arguments: { location: "Ełk" } });
    expect(getTextContent(result).split("\n")[0]).toBe("Gross rental yield — ełcki (county 2805; Ełk is a gmina, answered at county level)");
  });

  it.each([
    ["quality", { ...sampleYield, quality: undefined }],
    ["location.name", { ...sampleYield, location: { ...sampleYield.location, name: undefined } }],
    ["inputs.rent", { ...sampleYield, inputs: {} }],
    ["quality.notes", { ...sampleYield, quality: { ...sampleYield.quality, notes: undefined } }],
  ])("an upstream body without %s reaches the caller as one readable error", async (field, body) => {
    mockGetRentalYield.mockResolvedValueOnce(withCredits(body));
    const result = await client.callTool({ name: "get_rental_yield", arguments: { location: "Warszawa" } });
    expect(result.isError).toBe(true);
    const text = getTextContent(result);
    expect(text).toContain(`Unexpected response from the Cenogram API (missing ${field}). Try again shortly.`);
    expect(text).not.toContain("Cannot read properties");
    expect(text).not.toContain("undefined");
  });
});

describe("list_rental_yield_locations", () => {
  const sampleCatalog = {
    data: [
      { location: "Warszawa", county_code: "1465", voivodeship: "Mazowieckie", type: "city", rent_sample_n: 7040, confidence: "high" },
      { location: "legionowski", county_code: "1408", voivodeship: "Mazowieckie", type: "county", rent_sample_n: 120, confidence: "high" },
    ],
    meta: { total: 2, snapshot_date: "2026-06-02" },
  };

  it("formats the catalog with header, snapshot date, and per-location lines", async () => {
    mockGetRentalYieldLocations.mockResolvedValueOnce(withCredits(sampleCatalog));
    const result = await client.callTool({ name: "list_rental_yield_locations", arguments: {} });
    const text = getTextContent(result);
    expect(text).toContain("2 locations");
    expect(text).toContain("2026-06-02");
    expect(text).toContain("Warszawa (teryt 1465, Mazowieckie, city)");
    expect(text).toContain("legionowski (teryt 1408, Mazowieckie, county)");
    expect(mockGetRentalYieldLocations).toHaveBeenCalledWith({ search: undefined }, expect.any(String));
  });

  it("passes search through to the API", async () => {
    mockGetRentalYieldLocations.mockResolvedValueOnce(withCredits({ data: [sampleCatalog.data[0]], meta: { total: 1, snapshot_date: "2026-06-02" } }));
    const result = await client.callTool({ name: "list_rental_yield_locations", arguments: { search: "warsz" } });
    const text = getTextContent(result);
    expect(text).toContain("Warszawa");
    expect(mockGetRentalYieldLocations).toHaveBeenCalledWith({ search: "warsz" }, expect.any(String));
  });

  it("empty catalog → friendly no-match message", async () => {
    mockGetRentalYieldLocations.mockResolvedValueOnce(withCredits({ data: [], meta: { total: 0, snapshot_date: null } }));
    const result = await client.callTool({ name: "list_rental_yield_locations", arguments: { search: "zzz" } });
    const text = getTextContent(result);
    expect(text).toContain("No rental-yield-covered locations match");
  });
});

describe("get_price_spread", () => {
  const sampleSpread = {
    location: { name: "Warszawa", country_code: "PL", location_type: "city", teryt: "1465" },
    metric: "asking_to_transaction_price_spread",
    currency: "PLN",
    segment: { market_type: "all", property_type: "apartment", area_bucket: null },
    result: { spread_pct: 8.41, calculation_method: "relative_difference_of_market_medians", matched_observations: false },
    inputs: {
      asking: { median_price_per_m2: 16500, sample_n: 200, snapshot_date: "2026-06-01" },
      transaction: { median_price_per_m2: 15220, sample_n: 500, window: { from: "2025-06-01", to: "2026-06-01" } },
    },
    distribution: {
      asking_sale_per_m2: { p10: 12000, p25: 14500, p50: 16500, p75: 19000, p90: 23000 },
      transaction_price_per_m2: { p10: 11000, p25: 13200, p50: 15220, p75: 18000, p90: 21000 },
    },
    quality: { coverage: "full", confidence: "high", as_of: "2026-06-01", stale: false, notes: ["spread = how far the median asking price exceeds the median transaction price (may be negative)"] },
  };

  it("returns a friendly message when neither location nor teryt is given", async () => {
    const result = await client.callTool({ name: "get_price_spread", arguments: {} });
    const text = getTextContent(result);
    expect(text).toContain("location");
    expect(text).toContain("teryt");
    expect(mockGetPriceSpread).not.toHaveBeenCalled();
  });

  it("formats a spread result and passes location + marketType through", async () => {
    mockGetPriceSpread.mockResolvedValueOnce(withCredits(sampleSpread));
    const result = await client.callTool({ name: "get_price_spread", arguments: { location: "Warszawa", marketType: "all" } });
    const text = getTextContent(result);
    expect(text).toContain("Warszawa");
    expect(text).toContain("+8.41%");
    expect(text).toContain("all market");
    expect(mockGetPriceSpread).toHaveBeenCalledWith({ location: "Warszawa", teryt: undefined, marketType: "all", areaBucket: undefined }, expect.any(String));
  });

  it("negative spread rendered as 'below transaction'", async () => {
    mockGetPriceSpread.mockResolvedValueOnce(withCredits({ ...sampleSpread, result: { ...sampleSpread.result, spread_pct: -6.67 } }));
    const result = await client.callTool({ name: "get_price_spread", arguments: { location: "Warszawa" } });
    const text = getTextContent(result);
    expect(text).toContain("-6.67%");
    expect(text).toContain("below transaction");
  });

  it("no_asking_data coverage → tip points at list_coverage(price_spread), REST-URL note hidden", async () => {
    const noData = {
      ...sampleSpread,
      result: { ...sampleSpread.result, spread_pct: null },
      inputs: { asking: { ...sampleSpread.inputs.asking, sample_n: null }, transaction: sampleSpread.inputs.transaction },
      quality: { ...sampleSpread.quality, coverage: "no_asking_data", notes: ["Brak danych ofertowych sprzedaży dla tej lokalizacji — listę pokrytych miast zwraca GET /api/v1/price-spread/locations"] },
    };
    mockGetPriceSpread.mockResolvedValueOnce(withCredits(noData));
    const result = await client.callTool({ name: "get_price_spread", arguments: { teryt: "0215" } });
    const text = getTextContent(result);
    expect(text).toContain('list_coverage(metric="price_spread")');
    // REST path note suppressed in MCP output (LLM gets a tool name, not a URL)
    expect(text).not.toContain("/api/v1/price-spread/locations");
  });

  it("a gmina answered for its county says so in the heading", async () => {
    mockGetPriceSpread.mockResolvedValueOnce(withCredits({
      ...sampleSpread,
      location: { name: "ełcki", country_code: "PL", location_type: "county", teryt: "2805" },
      quality: { ...sampleSpread.quality, notes: ["Ełk is a gmina (280501, 280502); this measure is county-level, answered for county 2805 (ełcki)"] },
    }));
    const result = await client.callTool({ name: "get_price_spread", arguments: { location: "Ełk" } });
    expect(getTextContent(result).split("\n")[0]).toBe("Asking-vs-transaction price spread — ełcki (county 2805; Ełk is a gmina, answered at county level)");
  });

  it.each([
    ["quality", { ...sampleSpread, quality: undefined }],
    ["location.name", { ...sampleSpread, location: { ...sampleSpread.location, name: undefined } }],
    ["inputs.asking", { ...sampleSpread, inputs: {} }],
    ["quality.notes", { ...sampleSpread, quality: { ...sampleSpread.quality, notes: undefined } }],
  ])("an upstream body without %s reaches the caller as one readable error", async (field, body) => {
    mockGetPriceSpread.mockResolvedValueOnce(withCredits(body));
    const result = await client.callTool({ name: "get_price_spread", arguments: { location: "Warszawa" } });
    expect(result.isError).toBe(true);
    const text = getTextContent(result);
    expect(text).toContain(`Unexpected response from the Cenogram API (missing ${field}). Try again shortly.`);
    expect(text).not.toContain("Cannot read properties");
    expect(text).not.toContain("undefined");
  });

  it("a suppressed gmina answer with null figures still renders", async () => {
    mockGetPriceSpread.mockResolvedValueOnce(withCredits({
      ...sampleSpread,
      location: { name: "ełcki", country_code: "PL", location_type: "county", teryt: "2805" },
      result: { ...sampleSpread.result, spread_pct: null },
      inputs: { asking: { median_price_per_m2: null, sample_n: null, snapshot_date: null }, transaction: { median_price_per_m2: null, sample_n: null, window: { from: null, to: null } } },
      quality: { ...sampleSpread.quality, coverage: "suppressed", confidence: "low", notes: ["Ełk is a gmina (280501); this measure is county-level, answered for county 2805 (ełcki)"] },
    }));
    const result = await client.callTool({ name: "get_price_spread", arguments: { location: "Ełk" } });
    expect(result.isError).not.toBe(true);
    const text = getTextContent(result);
    expect(text).toContain("Spread: N/A (coverage: suppressed)");
    expect(text).toContain("Ełk is a gmina, answered at county level");
  });
});

describe("get_price_spread / get_rental_yield by area", () => {
  const polygon = { type: "Polygon", coordinates: [[[21.0, 52.2], [21.01, 52.2], [21.01, 52.21], [21.0, 52.2]]] };
  const area = { country_code: "PL", location_type: "area", area_km2: 0.42, centroid: { latitude: 52.205, longitude: 21.006 } };
  const tx = { median_ppsqm: 15000, sample_n: 40, basis: "deeds_asof12", window_start: "2025-07-01", window_end: "2026-06-30", dense_month: null, stale: false };
  const ladder = { p10: 11000, p25: 13000, p50: 15000, p75: 17000, p90: 19000 };
  const quality = { coverage: "full", confidence: "high", as_of: "2026-06-30", stale: false, suppressed_reason: null, notes: ["offers are counted inside the drawn area"] };
  const spreadArea = {
    location: area,
    segment: { market_type: "secondary", property_type: "apartment", area_bucket: "35-45" },
    result: { spread_pct: 7.5 },
    inputs: { offers: { median_ppsqm: 16125, sample_n: 30, basis: "listings_created_in_window", window_start: "2025-07-01", window_end: "2026-06-30" }, transactions: tx },
    distribution: { asking_sale_per_m2: ladder, transaction_price_per_m2: ladder },
    quality,
  };
  const yieldArea = {
    location: area,
    segment: { market_type: "secondary", property_type: "apartment", area_bucket: "all" },
    result: { gross_yield_pct: 5.2 },
    inputs: { rent: { median_ppsqm_monthly: 65, sample_n: 25, basis: "active_listings_today", as_of: "2026-11-12" }, transactions: tx },
    distribution: { asking_rent_monthly_per_m2: { p10: null, p25: null, p50: null, p75: null, p90: null }, transaction_price_per_m2: ladder },
    quality,
  };

  it("routes a polygon to the area call, not the by-code GET, and echoes the assumptions", async () => {
    mockGetPriceSpreadSpatial.mockResolvedValueOnce(withCredits(spreadArea));
    const result = await client.callTool({ name: "get_price_spread", arguments: { polygon, areaBucket: "35-45" } });
    const text = getTextContent(result);
    expect(mockGetPriceSpread).not.toHaveBeenCalled();
    expect(mockGetPriceSpreadSpatial).toHaveBeenCalledWith(
      { polygon, latitude: undefined, longitude: undefined, radiusKm: undefined, areaBucket: "35-45" },
      expect.any(String),
    );
    expect(text).toContain("Area: 0.42 km²");
    expect(text).toContain("secondary-market apartments, 35-45 m²");
    expect(text).toContain("+7.5%");
    expect(text).toContain("2025-07-01 to 2026-06-30");
    expect(text).toContain("at least 10 offers and 10 transactions");
  });

  it("routes a circle to the area yield call", async () => {
    mockGetRentalYieldSpatial.mockResolvedValueOnce(withCredits(yieldArea));
    const result = await client.callTool({ name: "get_rental_yield", arguments: { latitude: 52.2, longitude: 21.0, radiusKm: 0.5 } });
    const text = getTextContent(result);
    expect(mockGetRentalYield).not.toHaveBeenCalled();
    expect(text).toContain("Gross yield: 5.2% per year");
    expect(text).toContain("active on 2026-11-12");
  });

  it("says why a suppressed result was refunded", async () => {
    mockGetPriceSpreadSpatial.mockResolvedValueOnce(withCredits({
      ...spreadArea, result: { spread_pct: null }, quality: { ...quality, coverage: "low_sample", suppressed_reason: "low_sample" },
    }));
    const text = getTextContent(await client.callTool({ name: "get_price_spread", arguments: { polygon } }));
    expect(text).toContain("Spread: N/A");
    expect(text).toContain("credits refunded");
  });

  it.each([
    [{ polygon, location: "Warszawa" }, "cannot be combined with location"],
    [{ polygon, latitude: 52.2 }, "not both"],
    [{ latitude: 52.2, longitude: 21.0 }, "latitude, longitude and radiusKm together"],
    [{ polygon, areaBucket: "30-40" }, "0-35, 35-45"],
    [{ polygon, marketType: "all" }, "secondary (default) or primary"],
    [{ location: "Warszawa", areaBucket: "35-45" }, "applies to an area only"],
  ])("pre-flight refuses %j before any paid call", async (args, needle) => {
    const result = await client.callTool({ name: "get_price_spread", arguments: args });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain(needle);
    expect(mockGetPriceSpreadSpatial).not.toHaveBeenCalled();
    expect(mockGetPriceSpread).not.toHaveBeenCalled();
  });

  it("accepts marketType=secondary with an area", async () => {
    mockGetPriceSpreadSpatial.mockResolvedValueOnce(withCredits(spreadArea));
    const result = await client.callTool({ name: "get_price_spread", arguments: { polygon, marketType: "secondary" } });
    expect(result.isError).toBeFalsy();
  });

  it("sends marketType=primary with an area and labels the segment from the reply", async () => {
    const primaryArea = {
      ...spreadArea,
      segment: { ...spreadArea.segment, market_type: "primary" },
      quality: { ...quality, notes: [...quality.notes, "transactions are primary-market apartment deeds with a price, including deeds with a small share of common parts, priced as the whole unit"] },
    };
    mockGetPriceSpreadSpatial.mockResolvedValueOnce(withCredits(primaryArea));
    const result = await client.callTool({ name: "get_price_spread", arguments: { polygon, marketType: "primary", areaBucket: "35-45" } });
    expect(result.isError).toBeFalsy();
    expect(mockGetPriceSpreadSpatial).toHaveBeenCalledWith(expect.objectContaining({ polygon, marketType: "primary", areaBucket: "35-45" }), expect.any(String));
    const text = getTextContent(result);
    expect(text).toContain("primary-market apartments, 35-45 m²");
    expect(text).not.toContain("secondary-market apartments");
    expect(text).toContain("small share of common parts");
  });

  it("a by-code band with location still goes to the GET route", async () => {
    mockGetRentalYield.mockRejectedValueOnce(new Error("stop"));
    await client.callTool({ name: "get_rental_yield", arguments: { location: "Warszawa", areaBucket: "30-40" } });
    expect(mockGetRentalYield).toHaveBeenCalledWith({ location: "Warszawa", teryt: undefined, areaBucket: "30-40" }, expect.any(String));
    expect(mockGetRentalYieldSpatial).not.toHaveBeenCalled();
  });

  it("feature-off 503 becomes a fixed isError sentence", async () => {
    mockGetRentalYieldSpatial.mockRejectedValueOnce(new ApiHttpError("Service Unavailable", { status: 503, authMode: "api_key", mode: "spatial-disabled" }));
    const result = await client.callTool({ name: "get_rental_yield", arguments: { polygon } });
    expect(result.isError).toBe(true);
    const text = getTextContent(result);
    expect(text).toContain("Area lookups for this tool are not available right now");
    expect(text).not.toContain("-disabled");
  });

  it("504 advises a smaller area", async () => {
    mockGetPriceSpreadSpatial.mockRejectedValueOnce(new ApiHttpError("Gateway Timeout", { status: 504, authMode: "api_key" }));
    const result = await client.callTool({ name: "get_price_spread", arguments: { polygon } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("smaller area");
  });

  it("429 keeps the retry advice", async () => {
    mockGetPriceSpreadSpatial.mockRejectedValueOnce(new ApiHttpError("Too many requests - this is a rate limit, not an exhausted allowance. Retry in 5 s.", { status: 429, authMode: "api_key", retryAfterSeconds: 5 }));
    const result = await client.callTool({ name: "get_price_spread", arguments: { polygon } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("Retry in");
  });
});

describe("list_price_spread_locations", () => {
  const sampleCatalog = {
    data: [
      { location: "Warszawa", county_code: "1465", voivodeship: "Mazowieckie", type: "city", asking_sample_n: 5000, confidence: "high" },
      { location: "Kraków", county_code: "1261", voivodeship: "Małopolskie", type: "city", asking_sample_n: 900, confidence: "high" },
    ],
    meta: { total: 2, snapshot_date: "2026-06-02" },
  };

  it("formats the catalog with header, snapshot date, and per-location lines", async () => {
    mockGetPriceSpreadLocations.mockResolvedValueOnce(withCredits(sampleCatalog));
    const result = await client.callTool({ name: "list_price_spread_locations", arguments: {} });
    const text = getTextContent(result);
    expect(text).toContain("2 locations");
    expect(text).toContain("2026-06-02");
    expect(text).toContain("Warszawa (teryt 1465, Mazowieckie, city)");
    expect(text).toContain("Kraków (teryt 1261, Małopolskie, city)");
    expect(mockGetPriceSpreadLocations).toHaveBeenCalledWith({ search: undefined }, expect.any(String));
  });

  it("passes search through to the API", async () => {
    mockGetPriceSpreadLocations.mockResolvedValueOnce(withCredits({ data: [sampleCatalog.data[0]], meta: { total: 1, snapshot_date: "2026-06-02" } }));
    const result = await client.callTool({ name: "list_price_spread_locations", arguments: { search: "warsz" } });
    const text = getTextContent(result);
    expect(text).toContain("Warszawa");
    expect(mockGetPriceSpreadLocations).toHaveBeenCalledWith({ search: "warsz" }, expect.any(String));
  });

  it("empty catalog → friendly no-match message", async () => {
    mockGetPriceSpreadLocations.mockResolvedValueOnce(withCredits({ data: [], meta: { total: 0, snapshot_date: null } }));
    const result = await client.callTool({ name: "list_price_spread_locations", arguments: { search: "zzz" } });
    const text = getTextContent(result);
    expect(text).toContain("No price-spread-covered locations match");
  });
});

describe("list_coverage", () => {
  const row = { location: "Gdańsk", county_code: "2261", voivodeship: "Pomorskie", type: "city", confidence: "high" };
  const metrics = [
    { metric: "rental_yield", mock: mockGetRentalYieldLocations, sample: "rent_sample_n", title: "Rental-yield coverage", empty: "No rental-yield-covered locations match", note: "n = rent offers", follow: "get_rental_yield" },
    { metric: "price_spread", mock: mockGetPriceSpreadLocations, sample: "asking_sample_n", title: "Price-spread coverage", empty: "No price-spread-covered locations match", note: "n = sale offers", follow: "get_price_spread" },
    { metric: "flood_risk", mock: mockGetFloodRiskLocations, sample: "assessed_sample_n", title: "Flood-risk coverage", empty: "No flood-risk-covered locations match", note: "n = transactions with a completed flood assessment", follow: "get_flood_risk" },
  ] as const;
  const catalog = (sample: string) => ({ data: [{ ...row, [sample]: 1234 }], meta: { total: 1, snapshot_date: "2026-06-02" } });

  it.each(metrics)("$metric: calls only its own route, names the sample kind and keeps the rows", async ({ metric, mock, sample, title, note, follow }) => {
    mock.mockResolvedValueOnce(withCredits(catalog(sample)));
    const result = await client.callTool({ name: "list_coverage", arguments: { metric } });
    const text = getTextContent(result);
    expect(text.split("\n")[0]).toContain(title);
    expect(text).toContain(note);
    expect(text).toContain(`Pass a location or teryt to ${follow}.`);
    expect(text).toContain("Gdańsk (teryt 2261, Pomorskie, city) — n=1234, high confidence");
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock).toHaveBeenCalledWith({ search: undefined }, expect.any(String));
    for (const other of metrics.filter((m) => m.metric !== metric)) expect(other.mock).not.toHaveBeenCalled();
  });

  it.each(metrics)("$metric: passes search through to the route", async ({ metric, mock, sample }) => {
    mock.mockResolvedValueOnce(withCredits(catalog(sample)));
    await client.callTool({ name: "list_coverage", arguments: { metric, search: "gda" } });
    expect(mock).toHaveBeenCalledWith({ search: "gda" }, expect.any(String));
  });

  it.each(metrics)("$metric: an empty catalog keeps the metric's no-match message", async ({ metric, mock, empty }) => {
    mock.mockResolvedValueOnce(withCredits({ data: [], meta: { total: 0, snapshot_date: null } }));
    const result = await client.callTool({ name: "list_coverage", arguments: { metric, search: "zzz" } });
    expect(getTextContent(result)).toContain(empty);
  });

  it.each(metrics)("$metric: an empty catalog echoes the search and metric after the unchanged opening", async ({ metric, mock, empty }) => {
    mock.mockResolvedValueOnce(withCredits({ data: [], meta: { total: 0, snapshot_date: null } }));
    const withSearch = getTextContent(await client.callTool({ name: "list_coverage", arguments: { metric, search: "zzz" } }));
    expect(withSearch.startsWith(empty)).toBe(true);
    expect(withSearch).toContain(`.\nSearch: "zzz" (metric: ${metric})`);

    mock.mockResolvedValueOnce(withCredits({ data: [], meta: { total: 0, snapshot_date: null } }));
    const noSearch = getTextContent(await client.callTool({ name: "list_coverage", arguments: { metric } }));
    expect(noSearch).toContain(`\nSearch: none (full catalog) (metric: ${metric})`);
  });

  it.each(metrics)("$metric: a non-empty catalog carries no search echo", async ({ metric, mock, sample }) => {
    mock.mockResolvedValueOnce(withCredits(catalog(sample)));
    const text = getTextContent(await client.callTool({ name: "list_coverage", arguments: { metric, search: "gda" } }));
    expect(text).not.toContain("Search:");
  });

  it("echoes the search on a retired empty catalog name, without a metric", async () => {
    mockGetFloodRiskLocations.mockResolvedValueOnce(withCredits({ data: [], meta: { total: 0, snapshot_date: null } }));
    const withSearch = getTextContent(await client.callTool({ name: "list_flood_risk_locations", arguments: { search: "zzz" } }));
    expect(withSearch).toMatch(/^No flood-risk-covered locations match\.\nSearch: "zzz"\n?/);
    expect(withSearch).not.toContain("metric:");

    mockGetFloodRiskLocations.mockResolvedValueOnce(withCredits({ data: [], meta: { total: 0, snapshot_date: null } }));
    const noSearch = getTextContent(await client.callTool({ name: "list_flood_risk_locations", arguments: {} }));
    expect(noSearch).toContain("\nSearch: none (full catalog)");
  });

  it("rejects a short search, an unknown metric and a missing metric before any API call", async () => {
    for (const args of [{ metric: "flood_risk", search: "g" }, { metric: "rent" }, {}]) {
      const result = await client.callTool({ name: "list_coverage", arguments: args });
      expect(result.isError, JSON.stringify(args)).toBe(true);
    }
    for (const { mock } of metrics) expect(mock).not.toHaveBeenCalled();
  });

  it("leaves the retired catalog names callable with their own format (no sample note)", async () => {
    mockGetPriceSpreadLocations.mockResolvedValueOnce(withCredits(catalog("asking_sample_n")));
    const result = await client.callTool({ name: "list_price_spread_locations", arguments: {} });
    const text = getTextContent(result);
    expect(text).toContain("Price-spread coverage — 1 location");
    expect(text).not.toContain("n = sale offers");
  });
});

describe("list_developer_investments", () => {
  const sampleInvestments: DeveloperInvestmentsResponse = {
    locked: false,
    query: {
      teryt: null, location: "Kraków", resolved_teryt: "1261", street: null, lat: null, lng: null, radius_km: null,
      investment_id: null, limit: 20, note: null,
    },
    summary: {
      n_investments: 3, n_unnamed_investments: 0, n_units: 90, units_by_kind: { flat: 90, house: 0, unknown: 0 },
      pm2_median: 15100, pm2_median_n_addresses: 10, pm2_min: 12000, pm2_max: 19000, price_min: 300000, price_max: 1200000,
      area_mix: { buckets: { "<40": 10, "40-60": 50, "60-80": 30, ">80": 0 }, n_units_with_area: 90 },
    },
    summary_unavailable_reason: null,
    unnamed_investments: 0,
    data: [{
      investment_id: 41, name: "Osiedle Zielone", brand: null, companies: [], locality: "Kraków", street: "Złota",
      centroid: [19.94512, 50.06143], distance_m: null, addresses_in_area: 1, addresses_total: 1,
      first_seen: "2025-03-01", last_seen: "2026-10-30", n_units: 48, units_by_kind: { flat: 48, house: 0, unknown: 0 },
      pm2_median: 15300, pm2_min: 13900, pm2_max: 17250,
    }],
    pagination: { limit: 20, has_more: false },
    as_of: "2026-10-30",
    corpus_coverage: { basis: "developer_price_lists", as_of: "2026-10-30", unlocated: 0, unmatched_addresses: 0, excluded_addresses: 0, note: "n" },
    note: "service note",
  };

  it("passes a named area through, formats the summary first and appends the credit footer", async () => {
    mockGetDeveloperInvestments.mockResolvedValueOnce(withCredits(sampleInvestments));

    const result = await client.callTool({
      name: "list_developer_investments",
      arguments: { location: "Kraków", street: " Złota ", investmentId: 41, limit: 10 },
    });
    const text = getTextContent(result);

    expect(mockGetDeveloperInvestments).toHaveBeenCalledWith(
      {
        teryt: undefined, location: "Kraków", street: "Złota", lat: undefined, lng: undefined, radiusKm: undefined,
        investmentId: 41, limit: 10, cursor: undefined,
      },
      "test-api-key",
    );
    expect(text).toContain("Area summary over all 3 investments");
    expect(text).toContain("Osiedle Zielone (investment_id 41)");
    expect(text).toContain("asking prices from developers' price lists");
    expect(text).toContain("API tokens: 48 left (cost 2)");
  });

  it("passes a circle through and marks a cursor call as a continuation page", async () => {
    mockGetDeveloperInvestments.mockResolvedValueOnce(withCredits({
      ...sampleInvestments,
      query: { ...sampleInvestments.query, location: null, resolved_teryt: null, lat: 50.06, lng: 19.94, radius_km: 3 },
      pagination: { limit: 20, has_more: true, next_cursor: "next_PAGE-1" },
    }));

    const result = await client.callTool({
      name: "list_developer_investments",
      arguments: { lat: 50.06, lng: 19.94, radiusKm: 3, cursor: "prev_PAGE-0" },
    });
    const text = getTextContent(result);

    expect(mockGetDeveloperInvestments).toHaveBeenCalledWith(
      expect.objectContaining({ lat: 50.06, lng: 19.94, radiusKm: 3, cursor: "prev_PAGE-0" }),
      "test-api-key",
    );
    expect(text).toContain("(next page)");
    expect(text).toContain('Next page: pass cursor="next_PAGE-1"');
  });

  it("refuses the combinations the service refuses before calling it", async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{}, "Name the area first"],
      [{ radiusKm: 2 }, "Name the area first"],
      [{ teryt: "1261", lat: 50.06, lng: 19.94 }, "Pick one area input"],
      [{ location: "Kraków", lat: 50.06 }, "Pick one area input"],
      [{ location: "Kraków", radiusKm: 2 }, "radiusKm applies to a circle"],
      [{ teryt: "12" }, "ONE code"],
      [{ teryt: "1261,1465" }, "ONE code"],
      [{ teryt: "12611" }, "ONE code"],
      [{ location: "Kraków", street: "!!!" }, "at least one letter or digit"],
      [{ lat: 50.06 }, "lat and lng must be given together"],
      [{ lng: 19.94, radiusKm: 1 }, "lat and lng must be given together"],
      [{ lat: 50.06, lng: 19.94, street: "Złota" }, "street narrows a teryt/location area"],
    ];
    for (const [args, message] of cases) {
      const result = await client.callTool({ name: "list_developer_investments", arguments: args });
      expect(getTextContent(result), JSON.stringify(args)).toContain(message);
    }
    expect(mockGetDeveloperInvestments).not.toHaveBeenCalled();
  });

  it("refuses a unit read that is not well formed before calling the service, with a ready example", async () => {
    const cases: Array<[Record<string, unknown>, string]> = [
      [{ units: true }, "units=true needs investmentId"],
      [{ unitId: "WyJkcy0x" }, "unitId needs investmentId"],
      [{ investmentId: 41, units: true, unitId: "WyJkcy0x" }, "Pick one"],
      [{ investmentId: 41, units: true, cursor: "abc" }, "cursor pages the investment list"],
      [{ investmentId: 41, unitId: "WyJkcy0x", cursor: "abc" }, "cursor pages the investment list"],
      [{ location: "Kraków", page: 2 }, "page is for the unit list"],
      [{ investmentId: 41, unitId: "WyJkcy0x", page: 2 }, "page is for the unit list"],
      [{ location: "Kraków", limit: 51 }, "limit above 50 is only for the unit list"],
      [{ investmentId: 41, limit: 100 }, "limit above 50 is only for the unit list"],
    ];
    for (const [args, message] of cases) {
      const result = await client.callTool({ name: "list_developer_investments", arguments: args });
      const text = getTextContent(result);
      expect(result.isError, JSON.stringify(args)).toBe(true);
      expect(text, JSON.stringify(args)).toContain(message);
      expect(text, JSON.stringify(args)).toContain("list_developer_investments(");
    }
    expect(mockGetDeveloperInvestments).not.toHaveBeenCalled();
    expect(mockGetDeveloperInvestmentUnits).not.toHaveBeenCalled();
    expect(mockGetDeveloperInvestmentUnit).not.toHaveBeenCalled();
  });

  it("keeps the area limit of 50 and lets the unit list take 100", async () => {
    mockGetDeveloperInvestments.mockResolvedValueOnce(withCredits(sampleInvestments));
    await client.callTool({ name: "list_developer_investments", arguments: { location: "Kraków", limit: 50 } });
    expect(mockGetDeveloperInvestments).toHaveBeenCalledWith(expect.objectContaining({ limit: 50 }), "test-api-key");

    mockGetDeveloperInvestmentUnits.mockResolvedValueOnce(withCredits(unitsPage()));
    const result = await client.callTool({ name: "list_developer_investments", arguments: { investmentId: 41, units: true, limit: 100, page: 2 } });
    expect(result.isError).toBeFalsy();
    expect(mockGetDeveloperInvestmentUnits).toHaveBeenCalledWith({ investmentId: 41, page: 2, limit: 100 }, "test-api-key");
  });

  it("reads the units of one investment without an area and appends the credit footer", async () => {
    mockGetDeveloperInvestmentUnits.mockResolvedValueOnce(withInfo(unitsPage(), { balance: 38, cost: 10 }));

    const result = await client.callTool({ name: "list_developer_investments", arguments: { investmentId: 41, units: true } });
    const text = getTextContent(result);

    expect(mockGetDeveloperInvestmentUnits).toHaveBeenCalledWith({ investmentId: 41, page: undefined, limit: undefined }, "test-api-key");
    expect(mockGetDeveloperInvestments).not.toHaveBeenCalled();
    expect(text).toContain("Listed units in Osiedle Zielone (investment_id 41)");
    expect(text).toContain("1. unit 12 |");
    expect(text).toContain("do not match a unit to a registered deed");
    expect(text).toContain("API tokens: 38 left (cost 10)");
    expect(text).not.toContain("ignored");
  });

  it("leaves out an area given with units and says so, and does not reject a blank location there", async () => {
    mockGetDeveloperInvestmentUnits.mockResolvedValueOnce(withCredits(unitsPage()));
    const result = await client.callTool({
      name: "list_developer_investments",
      arguments: { investmentId: 41, units: true, location: "  ", teryt: "1261", radiusKm: 2 },
    });
    const text = getTextContent(result);
    expect(result.isError).toBeFalsy();
    expect(text).toMatch(/^Note: teryt, radiusKm ignored - the units of one investment are read by investmentId alone\./);
    expect(text).toContain("Listed units in Osiedle Zielone");
  });

  it("reads the price history of one unit by investmentId and unitId", async () => {
    mockGetDeveloperInvestmentUnit.mockResolvedValueOnce(withInfo(unitDetail(), { balance: 46, cost: 2 }));

    const result = await client.callTool({ name: "list_developer_investments", arguments: { investmentId: 41, unitId: ` ${UNIT_ID_MOVED} ` } });
    const text = getTextContent(result);

    expect(mockGetDeveloperInvestmentUnit).toHaveBeenCalledWith({ investmentId: 41, unitId: UNIT_ID_MOVED }, "test-api-key");
    expect(text).toContain("Asking-price history of unit 12");
    expect(text).toContain("3. 2026-09-12 to now: 689,000 PLN, 12,712 PLN/m²");
    expect(text).toContain("API tokens: 46 left (cost 2)");
  });

  it("answers a 404 of the unit routes with how to get valid ids, without reporting it", async () => {
    mockGetDeveloperInvestmentUnits.mockRejectedValueOnce(new ApiHttpError("Investment not found", { status: 404, authMode: "api_key" }));
    mockGetDeveloperInvestmentUnit.mockRejectedValueOnce(new ApiHttpError("Unit not found", { status: 404, authMode: "api_key" }));
    for (const args of [{ investmentId: 999, units: true }, { investmentId: 41, unitId: "WyJkcy0x" }]) {
      const result = await client.callTool({ name: "list_developer_investments", arguments: args });
      expect(result.isError).toBe(true);
      expect(getTextContent(result)).toContain("Take investmentId from an area answer");
    }
    expect(mockSentryCaptureException).not.toHaveBeenCalled();
  });

  it("degrades a feature-off 503 and a 504 of the unit routes into plain messages", async () => {
    mockGetDeveloperInvestmentUnits.mockRejectedValueOnce(
      new ApiHttpError("Service unavailable", { status: 503, authMode: "api_key", mode: "developer-investments-disabled" }),
    );
    const off = await client.callTool({ name: "list_developer_investments", arguments: { investmentId: 41, units: true } });
    expect(off.isError).toBe(true);
    expect(getTextContent(off)).toContain("No credit was charged");

    mockGetDeveloperInvestmentUnits.mockRejectedValueOnce(new ApiHttpError("Query exceeded time limit.", { status: 504, authMode: "api_key" }));
    const slow = await client.callTool({ name: "list_developer_investments", arguments: { investmentId: 41, units: true } });
    expect(slow.isError).toBe(true);
    expect(getTextContent(slow)).toContain("smaller limit");
    expect(getTextContent(slow)).not.toContain("smaller radiusKm");
    expect(mockSentryCaptureException).not.toHaveBeenCalled();
  });

  it("accepts a county, a municipality and a seven-digit code", async () => {
    for (const teryt of ["1261", "126101", "1261011"]) {
      mockGetDeveloperInvestments.mockResolvedValueOnce(withCredits(sampleInvestments));
      const result = await client.callTool({ name: "list_developer_investments", arguments: { teryt } });
      expect(result.isError).toBeFalsy();
    }
    expect(mockGetDeveloperInvestments).toHaveBeenCalledTimes(3);
  });

  it("rejects out-of-range numbers and oversized fields at the schema, with a hint for the radius", async () => {
    const bad: Array<Record<string, unknown>> = [
      { lat: 50.06, lng: 19.94, radiusKm: 6 },
      { lat: 50.06, lng: 19.94, radiusKm: 0.05 },
      { lat: 48.85, lng: 2.35 },
      { location: "Kraków", limit: 101 },
      { location: "Kraków", limit: 0 },
      { investmentId: 41, units: true, page: 0 },
      { investmentId: 41, units: true, page: 1.5 },
      { investmentId: 41, unitId: "" },
      { investmentId: 41, unitId: "A".repeat(401) },
      { location: "Kraków", investmentId: 0 },
      { location: "Kraków", investmentId: 1.5 },
      { location: "Kraków", cursor: "" },
      { location: "Kraków", cursor: "A".repeat(201) },
      { location: "Kraków", street: "A".repeat(101) },
    ];
    for (const args of bad) {
      const result = await client.callTool({ name: "list_developer_investments", arguments: args });
      expect(result.isError, JSON.stringify(args)).toBe(true);
    }
    const wide = await client.callTool({ name: "list_developer_investments", arguments: { lat: 50.06, lng: 19.94, radiusKm: 6 } });
    expect(getTextContent(wide)).toContain("use teryt or location");
    expect(mockGetDeveloperInvestments).not.toHaveBeenCalled();
  });

  it("words an ambiguous location with ready tool calls instead of REST paths", async () => {
    mockGetDeveloperInvestments.mockRejectedValueOnce(new ApiHttpError("Invalid request: Ambiguous location: Bystra", {
      status: 400, authMode: "api_key", detail: "Ambiguous location: Bystra",
      hint: "Look up the code: GET /api/v1/locations?search=<fragment>",
      candidates: [{ code: "246101", name: "Bystra", level: "municipality", typeName: "gmina" }] as LocationItem[],
    }));

    const result = await client.callTool({ name: "list_developer_investments", arguments: { location: "Bystra" } });
    const text = getTextContent(result);
    expect(result.isError).toBe(true);
    expect(text).toContain('list_developer_investments(teryt="246101")');
    expect(text).not.toContain("/api/v1/");
  });

  it("degrades a feature-off 503 into a plain message without reporting", async () => {
    mockGetDeveloperInvestments.mockRejectedValueOnce(
      new ApiHttpError("Service unavailable", { status: 503, authMode: "api_key", mode: "developer-investments-disabled" }),
    );

    const result = await client.callTool({ name: "list_developer_investments", arguments: { location: "Kraków" } });
    expect(result.isError).toBe(true);
    const text = getTextContent(result);
    expect(text).toContain("temporarily unavailable");
    expect(text).toContain("No credit was charged");
    expect(text).not.toContain("-disabled");
    expect(mockSentryCaptureException).not.toHaveBeenCalled();
  });

  it("turns a 504 into advice to narrow the area, without reporting it", async () => {
    mockGetDeveloperInvestments.mockRejectedValueOnce(
      new ApiHttpError("Query exceeded time limit.", { status: 504, authMode: "api_key" }),
    );

    const result = await client.callTool({ name: "list_developer_investments", arguments: { location: "Kraków" } });
    expect(result.isError).toBe(true);
    const text = getTextContent(result);
    expect(text).toContain("too large to answer in time");
    expect(text).toContain("smaller radiusKm");
    expect(text).toContain("finer teryt");
    expect(mockSentryCaptureException).not.toHaveBeenCalled();
  });

  it("reports any other 503 on the normal error path", async () => {
    mockGetDeveloperInvestments.mockRejectedValueOnce(
      new ApiHttpError("Service unavailable - try again shortly.", { status: 503, authMode: "api_key", mode: "developer-investments-data-unavailable" }),
    );

    const result = await client.callTool({ name: "list_developer_investments", arguments: { location: "Kraków" } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).not.toContain("this feature is briefly switched off");
    expect(mockSentryCaptureException).toHaveBeenCalled();
  });

  it("states the coverage qualifier and the switch-off caveat in the first sentence of the description", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === "list_developer_investments")!;
    const first = (tool.description ?? "").split("\n")[0]!;
    expect(first).toContain("partial coverage");
    expect(first).toContain("temporarily unavailable");
    expect(tool.description).toContain("get_permits_in_area");
    expect(tool.description).toContain("radiusKm");
    expect(findGuardToken(JSON.stringify(tool))).toBeNull();
  });

  it("says in the description how to reach the units of one investment and what a page costs", async () => {
    const { tools } = await client.listTools();
    const description = tools.find((t) => t.name === "list_developer_investments")!.description ?? "";
    expect(description).toContain("Units of ONE investment on demand: investmentId + units=true (paged: page=1,2,… until pagination.pages, limit≤100, 10 tokens per page); a unit's full price history: investmentId + unitId (2 tokens).");
  });

  it("leaves the area path as it was: no unit call, the hint to the unit list at the end of the answer", async () => {
    mockGetDeveloperInvestments.mockResolvedValueOnce(withCredits(sampleInvestments));
    const result = await client.callTool({ name: "list_developer_investments", arguments: { location: "Kraków" } });
    expect(mockGetDeveloperInvestmentUnits).not.toHaveBeenCalled();
    expect(mockGetDeveloperInvestmentUnit).not.toHaveBeenCalled();
    expect(getTextContent(result)).toContain("list_developer_investments(investmentId=N, units=true)");
  });
});

}); // end optional tools (flag on)

describe("compare_locations", () => {
  it("passes districts string and maps filters", async () => {
    mockCompareLocations.mockResolvedValueOnce(withCredits(sampleCompareResponse));

    await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów,Wola", propertyType: "unit", dateFrom: "2024-01-01" },
    });

    expect(mockCompareLocations).toHaveBeenCalledWith(
      expect.objectContaining({
        districts: "Mokotów,Wola",
        propertyType: 4,
        dateFrom: "2024-01-01",
      }),
      "test-api-key",
    );
  });

  it("counts marketType unknown as a filter and sends it as the sentinel", async () => {
    mockCompareLocations.mockResolvedValueOnce(withCredits(sampleCompareResponse));

    await client.callTool({ name: "compare_locations", arguments: { districts: "Mokotów,Wola", marketType: "unknown" } });

    expect(mockCompareLocations).toHaveBeenCalledWith(
      expect.objectContaining({ districts: "Mokotów,Wola", marketType: "unknown" }),
      "test-api-key",
    );
  });

  it("forwards mpzpDesignation to backend", async () => {
    mockCompareLocations.mockResolvedValueOnce(withCredits(sampleCompareResponse));

    await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów,Wola", propertyType: "land", mpzpDesignation: "terenRolniczy" },
    });

    expect(mockCompareLocations).toHaveBeenCalledWith(
      expect.objectContaining({
        districts: "Mokotów,Wola",
        propertyType: 1,
        mpzpDesignation: "terenRolniczy",
      }),
      "test-api-key",
    );
  });

  it("renders comparison table", async () => {
    mockCompareLocations.mockResolvedValueOnce(withCredits(sampleCompareResponse));

    const result = await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów,Wola", propertyType: "unit" },
    });
    const text = getTextContent(result);

    expect(text).toContain("Location comparison");
    expect(text).toContain("Mokotów");
    expect(text).toContain("Wola");
    expect(text).toContain("2024-01-01");
  });

  describe("scope of the medians", () => {
    const run = async (data: CompareResponse, args: Record<string, unknown>) => {
      mockCompareLocations.mockResolvedValueOnce(withCredits(data));
      return getTextContent(await client.callTool({
        name: "compare_locations",
        arguments: { districts: "Mokotów,Wola", propertyType: "unit", ...args },
      }));
    };

    it("follows the dates passed: none and dateTo only get a note, any dateFrom none", async () => {
      expect(await run(sampleCompareResponse, {}))
        .toContain("Medians cover the full recorded history, not current prices; set dateFrom for a recent window.");
      expect(await run(sampleCompareResponse, { dateTo: "2024-06-30" }))
        .toContain("Medians cover all deeds up to 2024-06-30, not current prices; set dateFrom for a recent window.");
      expect(await run(sampleCompareResponse, { dateFrom: "2024-01-01" })).not.toContain("Medians cover");
      expect(await run(sampleCompareResponse, { dateFrom: "2024-01-01", dateTo: "2024-06-30" })).not.toContain("Medians cover");
    });

    it("stays silent when no district has a deed", async () => {
      const zero = { median_price_m2: null, avg_area: null, min_date: null, max_date: null, total: 0 };
      expect(await run({ "Mokotów": zero, "Wola": zero } satisfies CompareResponse, {})).not.toContain("Medians cover");
    });

    it("the tool description says the medians span the full history without dateFrom", async () => {
      const { tools } = await client.listTools();
      expect(tools.find((t) => t.name === "compare_locations")!.description).toContain("Without dateFrom, medians span the full history, not current prices.");
    });
  });

  it("shows suggestions for unmatched districts", async () => {
    const withSuggestion: CompareResponse = {
      "Mokotow": { median_price_m2: null, avg_area: null, min_date: null, max_date: null, total: 0, suggestions: ["Mokotów"] },
    };
    mockCompareLocations.mockResolvedValueOnce(withCredits(withSuggestion));

    const result = await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotow,Wola", propertyType: "unit" },
    });
    const text = getTextContent(result);

    expect(text).toContain("Did you mean: Mokotów");
  });

  describe("filter echo when nothing matched", () => {
    const zeroEntry = { median_price_m2: null, avg_area: null, min_date: null, max_date: null, total: 0 };
    const compare = async (args: Record<string, unknown>) =>
      getTextContent(await client.callTool({ name: "compare_locations", arguments: { districts: "Mokotów,Wola", ...args } }));

    it("echoes districts, filters and defaults when every entry has zero deeds, keeping the table opening", async () => {
      mockCompareLocations.mockResolvedValueOnce(withCredits({ "Mokotów": zeroEntry, "Wola": zeroEntry } satisfies CompareResponse));
      const text = await compare({ propertyType: "unit", minPrice: 99_000_000, includeDemographics: true });
      expect(text.startsWith("Location comparison (2 districts):")).toBe(true);
      expect(text).toContain("\nFilters used: districts=Mokotów,Wola, propertyType=unit, minPrice=99000000\nDefaults applied: transactionType=all, dates=all");
      expect(text).not.toContain("includeDemographics");
      expect(text.indexOf("Filters used:")).toBeLessThan(text.indexOf("API tokens:"));
    });

    it("echoes on an empty response object, after the unchanged 'No ' opening", async () => {
      mockCompareLocations.mockResolvedValueOnce(withCredits({} satisfies CompareResponse));
      const text = await compare({ propertyType: "unit", dateFrom: "2024-01-01" });
      expect(text.startsWith("No comparison data available.\nFilters used: districts=Mokotów,Wola, propertyType=unit, dateFrom=2024-01-01")).toBe(true);
      expect(text).toContain("\nDefaults applied: transactionType=all");
      expect(text).not.toContain("dates=all");
    });

    it("puts the echo after the mpzpDesignation warning, last before the cost footer", async () => {
      mockCompareLocations.mockResolvedValueOnce(withCredits({ "Mokotów": zeroEntry, "Wola": zeroEntry } satisfies CompareResponse));
      const text = await compare({ propertyType: "land", mpzpDesignation: "bogus_code" });
      expect(text).toContain("Warning: unrecognised mpzpDesignation");
      expect(text.indexOf("Warning: unrecognised mpzpDesignation")).toBeLessThan(text.indexOf("Filters used:"));
      expect(text.indexOf("Filters used:")).toBeLessThan(text.indexOf("API tokens:"));
    });

    it("adds nothing when at least one district has deeds", async () => {
      mockCompareLocations.mockResolvedValueOnce(withCredits({ "Mokotów": zeroEntry, "Wola": sampleCompareResponse["Wola"]! } satisfies CompareResponse));
      expect(await compare({ propertyType: "unit" })).not.toContain("Filters used:");
    });
  });

  it("rejects 6 districts client-side (zod refinement)", async () => {
    const result = await client.callTool({
      name: "compare_locations",
      arguments: { districts: "A,B,C,D,E,F", propertyType: "unit" },
    });
    expect(getTextContent(result)).toContain("2-5 unique");
    expect(mockCompareLocations).not.toHaveBeenCalled();
  });

  it("rejects 1 district client-side (zod refinement)", async () => {
    const result = await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów", propertyType: "unit" },
    });
    expect(getTextContent(result)).toContain("2-5 unique");
    expect(mockCompareLocations).not.toHaveBeenCalled();
  });

  it("rejects duplicate-collapsed list below 2 unique (zod refinement)", async () => {
    const result = await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów,Mokotów,Mokotów", propertyType: "unit" },
    });
    expect(getTextContent(result)).toContain("2-5 unique");
    expect(mockCompareLocations).not.toHaveBeenCalled();
  });

  it("rejects empty filter list (handler-side)", async () => {
    const result = await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów,Wola" },
    });
    expect(getTextContent(result)).toContain("at least one filter");
    expect(mockCompareLocations).not.toHaveBeenCalled();
  });

  it("rejects trailing comma collapsing to 1 unique (zod refinement)", async () => {
    const result = await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów,", propertyType: "unit" },
    });
    expect(getTextContent(result)).toContain("2-5 unique");
    expect(mockCompareLocations).not.toHaveBeenCalled();
  });

  it("rejects empty districts string (zod refinement)", async () => {
    const result = await client.callTool({
      name: "compare_locations",
      arguments: { districts: "", propertyType: "unit" },
    });
    expect(getTextContent(result)).toContain("2-5 unique");
    expect(mockCompareLocations).not.toHaveBeenCalled();
  });

  it("rejects empty-string street as sole filter (handler-side)", async () => {
    const result = await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów,Wola", street: "" },
    });
    expect(getTextContent(result)).toContain("at least one filter");
    expect(mockCompareLocations).not.toHaveBeenCalled();
  });

  it("rejects whitespace-only string filters (mirror of the server guard)", async () => {
    const result = await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów,Wola", street: "   " },
    });
    expect(getTextContent(result)).toContain("at least one filter");
    expect(mockCompareLocations).not.toHaveBeenCalled();
  });

  it("includeDemographics=true sends include=demographics to the backend", async () => {
    mockCompareLocations.mockResolvedValueOnce(withCredits(sampleCompareResponse));
    await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów,Wola", propertyType: "unit", includeDemographics: true },
    });
    expect(mockCompareLocations).toHaveBeenCalledWith(
      expect.objectContaining({ include: "demographics" }),
      "test-api-key",
    );
  });

  it("omits include when includeDemographics is not set", async () => {
    mockCompareLocations.mockResolvedValueOnce(withCredits(sampleCompareResponse));
    await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów,Wola", propertyType: "unit" },
    });
    expect(mockCompareLocations).toHaveBeenCalledWith(
      expect.objectContaining({ include: undefined }),
      "test-api-key",
    );
  });

  it("renders the demographics block for districts that carry it, tolerating absence", async () => {
    const withDemo: CompareResponse = {
      "Mokotów": {
        ...sampleCompareResponse["Mokotów"]!,
        demographics: {
          unemployment_rate: { value: 3.2, year: 2024, unit: "%" },
          price_to_income_years: { value: 14.5, year: null, unit: "years", derived: true, cross_source: true },
        },
      },
      // Wola has no demographics key (REST omits it for unresolved districts) → must not crash.
      "Wola": { ...sampleCompareResponse["Wola"]! },
    };
    mockCompareLocations.mockResolvedValueOnce(withCredits(withDemo));
    const result = await client.callTool({
      name: "compare_locations",
      arguments: { districts: "Mokotów,Wola", propertyType: "unit", includeDemographics: true },
    });
    const text = getTextContent(result);
    expect(text).toContain("Demographics (GUS BDL");
    expect(text).toContain("unemployment_rate");
    expect(text).toContain("cross-source");
    expect(text).toContain("no demographic data for Wola");
  });
});

// ── Tests: get_demographics ────────────────────────────────────────

describe("get_demographics", () => {
  const sampleDemographics = {
    location: {
      name: "Warszawa",
      country_code: "PL" as const,
      location_type: "city" as const,
      teryt: "1465",
      level: "powiat",
      hierarchy: { wojewodztwo: { teryt: "14", name: "Mazowieckie" } },
    },
    coverage: "full" as const,
    indicators: {
      population_density: { name: "Gęstość zaludnienia", unit: "osoba/km²", variable_id: 60559, category: "demographics", level: "powiat", values: { "2024": 3500 } },
      unemployment_rate: { name: "Stopa bezrobocia", unit: "%", variable_id: 60270, category: "economy", level: "powiat", values: { "2024": 3.2 } },
      higher_education_pct: { name: "% z wyższym wykształceniem", unit: "%", variable_id: null, category: "education", level: "powiat", values: { "2021": 45.6 }, derived: true, snapshot: true },
    },
    meta: { variables_count: 3, categories: ["demographics", "economy", "education"], levels_included: ["powiat", "wojewodztwo"], data_source: "GUS BDL (Bank Danych Lokalnych)", as_of: "2024" },
  };

  it("returns an error pointing at list_locations when neither location nor teryt is given", async () => {
    const result = await client.callTool({ name: "get_demographics", arguments: {} });
    const text = getTextContent(result);
    expect(result.isError).toBe(true);
    expect(text).toContain("location");
    expect(text).toContain("teryt");
    expect(text).toContain("Use list_locations(search=...) to find codes");
    expect(mockGetDemographics).not.toHaveBeenCalled();
  });

  it("rejects a malformed teryt before the API call, as an error", async () => {
    const result = await client.callTool({ name: "get_demographics", arguments: { teryt: "146" } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("Invalid teryt");
    expect(getTextContent(result)).toContain("Use list_locations(search=...) to find codes");
    expect(mockGetDemographics).not.toHaveBeenCalled();
  });

  it("formats grouped indicators and passes location through", async () => {
    mockGetDemographics.mockResolvedValueOnce(withCredits(sampleDemographics));
    const result = await client.callTool({ name: "get_demographics", arguments: { location: "Warszawa" } });
    const text = getTextContent(result);
    expect(text).toContain("Warszawa");
    expect(text).toContain("Demographics");
    expect(text).toContain("Economy");
    expect(text).toContain("Gęstość zaludnienia");
    expect(text).toContain("as of 2024");
    expect(text).toContain("[derived, snapshot]");
    expect(mockGetDemographics).toHaveBeenCalledWith(
      expect.objectContaining({ location: "Warszawa", teryt: undefined }),
      "test-api-key",
    );
  });

  it("joins a category array into a CSV param", async () => {
    mockGetDemographics.mockResolvedValueOnce(withCredits(sampleDemographics));
    await client.callTool({ name: "get_demographics", arguments: { teryt: "14", category: ["housing", "economy"] } });
    expect(mockGetDemographics).toHaveBeenCalledWith(
      expect.objectContaining({ teryt: "14", category: "housing,economy" }),
      "test-api-key",
    );
  });

  it("renders a readable message for coverage:no_data", async () => {
    mockGetDemographics.mockResolvedValueOnce(withCredits({
      location: { name: null, country_code: "PL", location_type: "county", teryt: "9999", level: "powiat", hierarchy: {} },
      coverage: "no_data",
      indicators: {},
      meta: { variables_count: 0, categories: [], levels_included: [], data_source: "GUS BDL (Bank Danych Lokalnych)", as_of: null },
    }));
    const result = await client.callTool({ name: "get_demographics", arguments: { teryt: "9999" } });
    const text = getTextContent(result);
    expect(text).toContain("No GUS BDL indicators are available");
    expect(text).toContain("9999");
  });
});

// ── Tests: get_infrastructure_signals ──────────────────────────────

describe("get_infrastructure_signals", () => {
  const sampleSignals = {
    location: { name: "Warszawa", country_code: "PL" as const, location_type: "municipality" as const, teryt: "146501", level: "gmina" },
    coverage: "full" as const,
    tenders: {
      window_months: 12,
      by_category: { roads: 6, sewerage: 2 },
      recent: [
        { title: "Budowa kanalizacji", category: "sewerage", notice_type: "ContractNotice", published_at: "2026-07-07", value_pln: 1234567.89, value_kind: "estimated", attribution_confidence: "high", bzp_url: "https://example.test/1" },
        { title: "Przebudowa drogi powiatowej", category: "roads", notice_type: "ContractNotice", published_at: "2026-07-01", value_pln: null, value_kind: null, attribution_confidence: "low", bzp_url: null },
      ],
      truncated: false,
    },
    kposk: { in_agglomeration: true, agglomerations: [{ name: "Warszawa", rlm: 2500000 }], truncated: false },
    capex: { by_year: { "2026": { value_pln: 4000000000, doc_category: "ZmianaWPF", resolution_date: "2026-03-12", gmina_count: 1 } } },
    meta: { coverage_note: "Tenders come from the national public procurement bulletin, which carries below-EU-threshold contracts only (from 2021).", as_of: "2026-07-07" },
  };

  it("returns an error pointing at list_locations when neither location nor teryt is given", async () => {
    const result = await client.callTool({ name: "get_infrastructure_signals", arguments: {} });
    const text = getTextContent(result);
    expect(result.isError).toBe(true);
    expect(text).toContain("location");
    expect(text).toContain("teryt");
    expect(text).toContain("Use list_locations(search=...) to find codes");
    expect(mockGetInfrastructureSignals).not.toHaveBeenCalled();
  });

  it("rejects a malformed teryt before the API call (no credit spent), as an error", async () => {
    const result = await client.callTool({ name: "get_infrastructure_signals", arguments: { teryt: "146" } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("Invalid teryt");
    expect(getTextContent(result)).toContain("Use list_locations(search=...) to find codes");
    expect(mockGetInfrastructureSignals).not.toHaveBeenCalled();
  });

  it("formats the three overlays and flags non-municipal attribution", async () => {
    mockGetInfrastructureSignals.mockResolvedValueOnce(withCredits(sampleSignals));
    const result = await client.callTool({ name: "get_infrastructure_signals", arguments: { teryt: "146501" } });
    const text = getTextContent(result);
    expect(text).toContain("Infrastructure signals — Warszawa");
    expect(text).toContain("Roads: 6");
    expect(text).toContain("estimated value");
    // The caveat belongs on the low-confidence notice ONLY. Assert per line: a substring check on
    // the whole text would pass even if every notice carried it.
    const lines = text.split("\n");
    const municipal = lines.find((l) => l.includes("Budowa kanalizacji")) ?? "";
    const county = lines.find((l) => l.includes("Przebudowa drogi powiatowej")) ?? "";
    expect(municipal).not.toContain("authority based here");
    expect(county).toContain("authority based here, works may be elsewhere");
    expect(text).toContain("In a designated agglomeration");
    expect(text).toContain("Planned capital expenditure");
    expect(text).toContain("below-EU-threshold");
    expect(mockGetInfrastructureSignals).toHaveBeenCalledWith(
      expect.objectContaining({ teryt: "146501", location: undefined }),
      "test-api-key",
    );
  });

  it("county aggregation says so and reports how many municipalities were summed", async () => {
    mockGetInfrastructureSignals.mockResolvedValueOnce(withCredits({
      ...sampleSignals,
      location: { name: "krotoszyński", country_code: "PL", location_type: "county", teryt: "3004", level: "powiat" },
      capex: { by_year: { "2026": { value_pln: 1000, doc_category: "mixed", resolution_date: "2026-03-12", gmina_count: 7 } } },
    }));
    const text = getTextContent(await client.callTool({ name: "get_infrastructure_signals", arguments: { location: "krotoszyński" } }));
    expect(text).toContain("aggregated over every municipality in this county");
    expect(text).toContain("summed across 7 municipalities");
  });

  // Dual-state: the tool must never let the model conclude "this gmina is not investing".
  it("coverage:no_data renders the dual-state disclaimer, not an affirmative negative", async () => {
    mockGetInfrastructureSignals.mockResolvedValueOnce(withCredits({
      location: { name: "Testowo", country_code: "PL", location_type: "municipality", teryt: "026402", level: "gmina" },
      coverage: "no_data",
      tenders: { window_months: 12, by_category: {}, recent: [], truncated: false },
      kposk: { in_agglomeration: false, agglomerations: [], truncated: false },
      capex: { by_year: {} },
      meta: { coverage_note: "Tenders come from the national public procurement bulletin.", as_of: null },
    }));
    const text = getTextContent(await client.callTool({ name: "get_infrastructure_signals", arguments: { teryt: "026402" } }));
    expect(text).toContain("No infrastructure signals are recorded");
    expect(text).toContain("does NOT mean the municipality is not investing");
  });
});

// ── Tests: get_transaction_layer routing and id spellings ──────────

const TX_LAYER_MOCKS = [
  ["buildings", mockGetBuildingBreakdown],
  ["flood", mockGetTransactionFlood],
  ["heritage", mockGetTransactionHeritage],
  ["landslide", mockGetTransactionLandslide],
  ["subsurface", mockGetTransactionSubsurface],
  ["roads", mockGetTransactionRoads],
  ["surroundings", mockGetTransactionSurroundings],
  ["transit", mockGetTransactionTransit],
  ["permits", mockGetTransactionPermits],
  ["planning", mockGetTransactionPlanning],
  ["farmland", mockGetTransactionFarmland],
  ["nature", mockGetTransactionNature],
  // Listed because the layer flag is unset here, which means on.
  ["properties", mockGetTransactionProperties],
] as const;

describe.each(TX_LAYER_MOCKS)("get_transaction_layer layer=%s id parameter", (layer, mockFn) => {
  const ID = "11111111-2222-3333-4444-555555555555";
  const OTHER_ID = "99999999-8888-7777-6666-555555555555";

  // Formatters may reject the minimal body; only the id routing is under test, so the reply text is not asserted.
  const arrange = () => mockFn.mockResolvedValueOnce(withCredits({ data: [], truncated: false }));

  it("accepts transaction_id and reads only its own layer", async () => {
    arrange();
    await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: ID, layer } });
    expect(mockFn).toHaveBeenCalledWith(ID, "test-api-key");
    for (const [otherLayer, otherMock] of TX_LAYER_MOCKS) {
      if (otherLayer !== layer) expect(otherMock, `${otherLayer} must not be read`).not.toHaveBeenCalled();
    }
  });

  it("accepts the camelCase alias transactionId (not stripped or rejected by the schema)", async () => {
    arrange();
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transactionId: ID, layer } });
    expect(mockFn).toHaveBeenCalledWith(ID, "test-api-key");
    expect(getTextContent(result)).not.toContain("is required");
    expect(getTextContent(result)).not.toContain("Invalid arguments");
  });

  it("prefers transaction_id when both spellings are sent", async () => {
    arrange();
    await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: ID, transactionId: OTHER_ID, layer } });
    expect(mockFn).toHaveBeenCalledTimes(1);
    expect(mockFn).toHaveBeenCalledWith(ID, "test-api-key");
  });

  it("answers with an error and makes no API call when neither is sent", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { layer } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toBe("transaction_id is required - copy the id from a search_transactions result");
    expect(mockFn).not.toHaveBeenCalled();
  });

  it("still rejects a malformed alias before the API call", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transactionId: "not-a-uuid", layer } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("UUID");
    expect(mockFn).not.toHaveBeenCalled();
  });
});

describe("get_transaction_layer schema", () => {
  const ID = "11111111-2222-3333-4444-555555555555";

  it("lists both id fields as optional and layer as the required closed enum", async () => {
    const { tools } = await client.listTools();
    const schema = tools.find((t) => t.name === "get_transaction_layer")?.inputSchema as
      { properties?: Record<string, { enum?: string[] }>; required?: string[] } | undefined;
    expect(Object.keys(schema?.properties ?? {})).toEqual(expect.arrayContaining(["transaction_id", "transactionId", "layer"]));
    expect(schema?.required ?? []).toEqual(["layer"]);
    expect(schema?.properties?.layer?.enum).toEqual(TX_LAYER_MOCKS.map(([layer]) => layer));
  });

  it("rejects a call without layer before any API call", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: ID } });
    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("Invalid arguments for tool get_transaction_layer");
    for (const [, mockFn] of TX_LAYER_MOCKS) expect(mockFn).not.toHaveBeenCalled();
  });

  it("rejects a layer outside the enum, including a retired tool name, before any API call", async () => {
    for (const layer of ["get_transaction_flood", "Flood", "mpzp", ""]) {
      const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: ID, layer } });
      expect(result.isError, layer).toBe(true);
      expect(getTextContent(result)).toContain("Invalid arguments for tool get_transaction_layer");
    }
    for (const [, mockFn] of TX_LAYER_MOCKS) expect(mockFn).not.toHaveBeenCalled();
  });

  it("describes every layer with its limit, planning as POG and permits with the three coverage states", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === "get_transaction_layer");
    const layerDesc = (tool?.inputSchema as { properties?: Record<string, { description?: string }> }).properties?.layer?.description ?? "";
    for (const [layer] of TX_LAYER_MOCKS) expect(layerDesc, layer).toMatch(new RegExp(`^${layer} = `, "m"));
    expect(layerDesc).toContain("not a local plan (MPZP)");
    expect(layerDesc).toContain("not soil class");
    for (const state of ["covered", "covered_no_data", "not_covered"]) expect(layerDesc).toContain(state);
    expect(layerDesc).toContain("get_permits_in_area");
    expect(tool?.description).toContain("get_parcel_report");
    expect(tool?.description).not.toContain("TWO-STATE");
  });

  it("is the only tool for the layers: the retired per-layer names are not listed", async () => {
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name);
    expect(names.filter((n) => n.startsWith("get_transaction_") || n === "get_building_breakdown")).toEqual(["get_transaction_layer"]);
  });
});

// ── Tests: get_transaction_layer buildings ──────────────────────────────────

describe("get_transaction_layer buildings", () => {
  const VALID_UUID = "11111111-2222-3333-4444-555555555555";

  it("renders a multi-building breakdown with credit footer", async () => {
    mockGetBuildingBreakdown.mockResolvedValueOnce(withCredits({
      data: [
        { building_type: 110, footprint_area_m2: "250.00", footprint_area_alt_m2: null, footprint_divergent: null, storeys: 3, est_total_area_m2: "750.00", match_confidence: "high" },
        { building_type: 127, footprint_area_m2: "40.00", footprint_area_alt_m2: null, footprint_divergent: null, storeys: 1, est_total_area_m2: "40.00", match_confidence: "low" },
      ],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "buildings" } });
    const text = getTextContent(result);

    expect(mockGetBuildingBreakdown).toHaveBeenCalledWith(VALID_UUID, "test-api-key");
    expect(text).toContain("Per-building breakdown (2 buildings)");
    expect(text).toContain("Residential (Mieszkalny)");
    expect(text).toContain("Farm/Utility (Gospodarczy)");
    expect(text).toContain("storeys 3");
    expect(text).toContain("est. total floor area");
    expect(text).toContain("match confidence: high");
    expect(text).toMatch(/API tokens.*48/);
  });

  it("surfaces the alternate footprint only when the two measurements diverge", async () => {
    mockGetBuildingBreakdown.mockResolvedValueOnce(withCredits({
      data: [
        { building_type: 110, footprint_area_m2: "250.00", footprint_area_alt_m2: "280.00", footprint_divergent: true, storeys: 2, est_total_area_m2: "500.00", match_confidence: "high" },
      ],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "buildings" } });
    const text = getTextContent(result);

    expect(text).toContain("alt. measurement");
    expect(text).toContain("diverge");
    expect(text).toMatch(/280/);
  });

  it("single building without a second measurement renders no alt/confidence noise", async () => {
    mockGetBuildingBreakdown.mockResolvedValueOnce(withCredits({
      data: [
        { building_type: 110, footprint_area_m2: "120.00", footprint_area_alt_m2: null, footprint_divergent: null, storeys: 1, est_total_area_m2: "120.00", match_confidence: null },
      ],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "buildings" } });
    const text = getTextContent(result);

    expect(text).toContain("footprint");
    expect(text).not.toContain("alt. measurement");
    expect(text).not.toContain("match confidence");
    expect(text).not.toContain("null");
  });

  it("empty data (no buildings / unknown id) → friendly message", async () => {
    mockGetBuildingBreakdown.mockResolvedValueOnce(withCredits({ data: [], truncated: false }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "buildings" } });
    const text = getTextContent(result);

    expect(text).toContain("No per-building data available");
  });

  it("truncated response → shows the 500-building note", async () => {
    mockGetBuildingBreakdown.mockResolvedValueOnce(withCredits({
      data: [{ building_type: 110, footprint_area_m2: "100.00", footprint_area_alt_m2: null, footprint_divergent: null, storeys: 1, est_total_area_m2: "100.00", match_confidence: "high" }],
      truncated: true,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "buildings" } });
    const text = getTextContent(result);

    expect(text).toContain("first 500 buildings");
  });

  it("rejects a malformed transaction_id via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: "not-a-uuid", layer: "buildings" } });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("UUID");
    expect(mockGetBuildingBreakdown).not.toHaveBeenCalled();
  });

  it("uses only neutral vocabulary", async () => {
    mockGetBuildingBreakdown.mockResolvedValueOnce(withCredits({
      data: [{ building_type: 110, footprint_area_m2: "250.00", footprint_area_alt_m2: "280.00", footprint_divergent: true, storeys: 3, est_total_area_m2: "750.00", match_confidence: "high" }],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "buildings" } });
    const text = getTextContent(result).toLowerCase();

    expect(findGuardToken(text)).toBeNull();
  });
});

// ── Tests: get_transaction_layer layer line ──────────────────────────────

describe("get_transaction_layer layer line", () => {
  const ID = "11111111-2222-3333-4444-555555555555";
  const call = async (layer: string) =>
    getTextContent(await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: ID, layer } }));

  it("closes an empty reply with the layer and id, after the unchanged opening and before the cost footer", async () => {
    mockGetTransactionFlood.mockResolvedValueOnce(withCredits({ data: [], truncated: false }));
    const text = await call("flood");
    expect(text.startsWith("No mapped flood-hazard zone")).toBe(true);
    expect(text).toContain(`\nLayer: flood, transaction_id: ${ID}\n---\nAPI tokens:`);
  });

  it("adds the same line to a populated reply", async () => {
    mockGetTransactionFlood.mockResolvedValueOnce(withCredits({
      data: [{ flood_risk: "high", severity_rank: 1, worst_scenario: "river flood, 1-in-10-year", source: "river", depth_class: null, pct_in_zone: "45.00", nearest_zone_m: 0, scenarios: [] }],
      truncated: false,
    }));
    const text = await call("flood");
    expect(text.startsWith("Per-parcel flood-zone breakdown")).toBe(true);
    expect(text).toContain(`\nLayer: flood, transaction_id: ${ID}\n---\nAPI tokens:`);
  });

  it("reaches the empty replies that do not open with 'No ' (planning covered_no_data, permits not_covered)", async () => {
    mockGetTransactionPlanning.mockResolvedValueOnce(withCredits({ data: [], coverage: "covered_no_data", truncated: false }));
    const planning = await call("planning");
    expect(planning.startsWith("This transaction's municipality has an adopted general plan")).toBe(true);
    expect(planning).toContain(`\nLayer: planning, transaction_id: ${ID}`);

    mockGetTransactionPermits.mockResolvedValueOnce(withCredits({ data: [], coverage: "not_covered", truncated: false }));
    const permits = await call("permits");
    expect(permits.startsWith("Transaction id not found")).toBe(true);
    expect(permits).toContain(`\nLayer: permits, transaction_id: ${ID}`);
  });
});

// ── Tests: get_transaction_layer flood ───────────────────────────────────

describe("get_transaction_layer flood", () => {
  const VALID_UUID = "11111111-2222-3333-4444-555555555555";

  it("renders a per-parcel flood breakdown with credit footer", async () => {
    mockGetTransactionFlood.mockResolvedValueOnce(withCredits({
      data: [
        // Input mirrors the API response shape (neutral EN labels).
        {
          flood_risk: "high", severity_rank: 1, worst_scenario: "river flood, 1-in-10-year", source: "river",
          depth_class: null, pct_in_zone: "45.00", nearest_zone_m: 0,
          scenarios: [{ scenario: "river flood, 1-in-10-year", source: "river", returnPeriod: 10, severity: 1, isLeveeFailure: false, depthClass: null }],
        },
      ],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "flood" } });
    const text = getTextContent(result);

    expect(mockGetTransactionFlood).toHaveBeenCalledWith(VALID_UUID, "test-api-key");
    expect(text).toContain("Per-parcel flood-zone breakdown (1 parcel in");
    expect(text).toContain("risk: high (~1-in-10-year)");
    expect(text).toContain("source: river");
    expect(findGuardToken(text)).toBeNull();
    expect(text).toMatch(/API tokens.*48/);
  });

  it("two-state empty data → neutral message that never asserts safety", async () => {
    mockGetTransactionFlood.mockResolvedValueOnce(withCredits({ data: [], truncated: false }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "flood" } });
    const text = getTextContent(result);

    expect(text).toContain("No mapped flood-hazard zone");
    expect(text).toContain("not a guarantee of safety");
  });

  it("rejects a malformed transaction_id via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: "not-a-uuid", layer: "flood" } });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("UUID");
    expect(mockGetTransactionFlood).not.toHaveBeenCalled();
  });
});

// ── Tests: get_transaction_layer heritage ────────────────────────────────

describe("get_transaction_layer heritage", () => {
  const VALID_UUID = "11111111-2222-3333-4444-555555555555";

  it("renders a per-parcel heritage breakdown with credit footer", async () => {
    mockGetTransactionHeritage.mockResolvedValueOnce(withCredits({
      data: [
        // Input mirrors the API response shape (neutral EN categories).
        {
          heritage_status: "listed", severity_rank: 1, pct_in_zone: "45.00", site_count: 1,
          sites: [{ category: "building", name: "Townhouse", function: "residential", period: "19th c.", entry_date: "1967-05-12" }],
        },
      ],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "heritage" } });
    const text = getTextContent(result);

    expect(mockGetTransactionHeritage).toHaveBeenCalledWith(VALID_UUID, "test-api-key");
    expect(text).toContain("Per-parcel heritage-listing breakdown (1 parcel with");
    expect(text).toContain("status: listed (protected monument on/at the parcel)");
    expect(text).toContain("Townhouse");
    expect(text).toContain("Indicative data");
    expect(text).toMatch(/API tokens.*48/);
  });

  it("two-state empty data → neutral message that never asserts the absence of protection", async () => {
    mockGetTransactionHeritage.mockResolvedValueOnce(withCredits({ data: [], truncated: false }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "heritage" } });
    const text = getTextContent(result);

    expect(text).toContain("No heritage-listing records found");
    expect(text).toContain("not a statement that the property is free of heritage protection");
  });

  it("rejects a malformed transaction_id via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: "not-a-uuid", layer: "heritage" } });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("UUID");
    expect(mockGetTransactionHeritage).not.toHaveBeenCalled();
  });
});

// ── Tests: get_transaction_layer landslide ───────────────────────────────

describe("get_transaction_layer landslide", () => {
  const VALID_UUID = "11111111-2222-3333-4444-555555555555";

  it("renders a per-parcel landslide breakdown with credit footer", async () => {
    mockGetTransactionLandslide.mockResolvedValueOnce(withCredits({
      data: [
        // Input mirrors the API response shape (neutral EN kinds).
        {
          landslide_risk: "landslide", severity_rank: 1, pct_in_zone: "45.00",
          zones: [{ kind: "landslide", source_version_date: "2021-03-15" }],
        },
      ],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "landslide" } });
    const text = getTextContent(result);

    expect(mockGetTransactionLandslide).toHaveBeenCalledWith(VALID_UUID, "test-api-key");
    expect(text).toContain("Per-parcel landslide-zone breakdown (1 parcel intersecting");
    expect(text).toContain("risk: landslide (a mapped landslide area)");
    expect(text).toContain("record version date: 2021-03-15");
    expect(text).toMatch(/API tokens.*48/);
  });

  it("two-state empty data → neutral message that never asserts safety", async () => {
    mockGetTransactionLandslide.mockResolvedValueOnce(withCredits({ data: [], truncated: false }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "landslide" } });
    const text = getTextContent(result);

    expect(text).toContain("No mapped landslide-hazard zone");
    expect(text).toContain("not a guarantee of safety");
  });

  it("rejects a malformed transaction_id via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: "not-a-uuid", layer: "landslide" } });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("UUID");
    expect(mockGetTransactionLandslide).not.toHaveBeenCalled();
  });
});

// ── Tests: get_transaction_layer nature ──────────────────────────────────

describe("get_transaction_layer nature", () => {
  const VALID_UUID = "11111111-2222-3333-4444-555555555555";

  it("renders a per-parcel nature breakdown with credit footer", async () => {
    mockGetTransactionNature.mockResolvedValueOnce(withCredits({
      data: [
        // API response shape (canonical EN forms + official names).
        {
          forest_distance_m: 0, forest_overlap_pct: "35.00", protection_rank: 1,
          building_restriction: "statutory_ban", protected_overlap_pct: "60.00",
          protected_forms: ["national_park"],
          protected_areas: [{ form: "national_park", name: "Kampinoski Park Narodowy", overlap_pct: "50.00" }],
        },
      ],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "nature" } });
    const text = getTextContent(result);

    expect(mockGetTransactionNature).toHaveBeenCalledWith(VALID_UUID, "test-api-key");
    expect(text).toContain("Per-parcel nature breakdown (1 parcel with a forest");
    expect(text).toContain("protection: national park");
    expect(text).toContain("build restriction: statutory_ban");
    expect(text).toContain("areas: Kampinoski Park Narodowy");
    expect(text).toMatch(/API tokens.*48/);
  });

  it("empty + covered_no_data → the checked negative, never 'building is allowed'", async () => {
    mockGetTransactionNature.mockResolvedValueOnce(withCredits({ data: [], truncated: false, coverage: "covered_no_data" }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "nature" } });
    const text = getTextContent(result);

    expect(text).toContain("No forest within 2 km and no protected natural area overlaps");
    expect(text).toContain("never a statement that building is allowed");
  });

  // End-to-end version of the honesty fix: the envelope reaches the formatter, so an unchecked layer
  // cannot be narrated to a model as a verified absence of forest and protection.
  it("empty + not_covered says checks are incomplete without claiming absence", async () => {
    mockGetTransactionNature.mockResolvedValueOnce(withCredits({ data: [], truncated: false, coverage: "not_covered" }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "nature" } });
    const text = getTextContent(result);

    expect(text).toContain("We could not confirm that every parcel linked to this transaction was checked");
    expect(text).not.toContain("No forest within 2 km and no protected natural area overlaps");
  });

  it("rejects a malformed transaction_id via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: "not-a-uuid", layer: "nature" } });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("UUID");
    expect(mockGetTransactionNature).not.toHaveBeenCalled();
  });
});

// ── Tests: get_transaction_layer surroundings ────────────────────────────

describe("get_transaction_layer surroundings", () => {
  const VALID_UUID = "11111111-2222-3333-4444-555555555555";

  it("renders a per-plot surroundings breakdown with credit footer", async () => {
    mockGetTransactionSurroundings.mockResolvedValueOnce(withCredits({
      data: [
        {
          assessed: true,
          cemetery_distance_m: 240.5,
          landfill_distance_m: null,
          sewage_treatment_distance_m: null,
          industrial_area_distance_m: "890.00",
          industrial_plant_distance_m: "1500.00",
          livestock_farm_distance_m: null,
        },
      ],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "surroundings" } });
    const text = getTextContent(result);

    expect(mockGetTransactionSurroundings).toHaveBeenCalledWith(VALID_UUID, "test-api-key");
    expect(text).toContain("Per-parcel surroundings (1 plot;");
    expect(text).toContain("cemetery: ~241 m");
    expect(text).toContain("landfill (waste disposal): none within 3 km");
    expect(text).toContain("industrial/storage area: ~890 m");
    expect(text).toContain("large industrial plant: ~1500 m");
    expect(text).toContain("intensive livestock farm: none within 3 km");
    expect(text).toMatch(/API tokens.*48/);
  });

  it("two-state empty data → neutral message (no linked plots or unknown id)", async () => {
    mockGetTransactionSurroundings.mockResolvedValueOnce(withCredits({ data: [], truncated: false }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "surroundings" } });
    const text = getTextContent(result);

    expect(text).toContain("No surroundings data is available");
  });

  it("rejects a malformed transaction_id via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: "not-a-uuid", layer: "surroundings" } });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("UUID");
    expect(mockGetTransactionSurroundings).not.toHaveBeenCalled();
  });
});

// ── Tests: get_transaction_layer roads ────────────────────────────────────

describe("get_transaction_layer roads", () => {
  const VALID_UUID = "11111111-2222-3333-4444-555555555555";

  it("renders a per-plot road-access breakdown with the framing note and the credit footer", async () => {
    mockGetTransactionRoads.mockResolvedValueOnce(withCredits({
      data: [
        {
          assessed: true,
          access_indicator: "likely",
          access_rule_version: 1,
          public_road_distance_m: "8.20",
          public_road_edge_distance_m: "4.70",
          public_road_category: "municipal",
          public_road_class: "local",
          public_road_at_grade: true,
          any_road_distance_m: "8.20",
          major_road_distance_m: null,
          source_as_of: "2025-04-01",
        },
      ],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "roads" } });
    const text = getTextContent(result);

    expect(mockGetTransactionRoads).toHaveBeenCalledWith(VALID_UUID, "test-api-key");
    expect(text).toContain("Per-parcel road access (1 plot;");
    expect(text).toContain("access likely");
    expect(text).toContain("public road: ~8 m (municipal, local), ~5 m to the carriageway edge");
    expect(text).toContain("major road: none within 3 km");
    // The framing is the product: an indicator sold as a determination of legal access is the failure
    // mode of this layer, so the disclaimer has to survive every rendering path.
    expect(text).toContain("does NOT determine legal access");
    expect(text).toMatch(/API tokens.*48/);
  });

  it("two-state empty data → neutral message (no linked plots or unknown id)", async () => {
    mockGetTransactionRoads.mockResolvedValueOnce(withCredits({ data: [], truncated: false }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "roads" } });

    expect(getTextContent(result)).toContain("No road-access data is available");
  });

  it("rejects a malformed transaction_id via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: "not-a-uuid", layer: "roads" } });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("UUID");
    expect(mockGetTransactionRoads).not.toHaveBeenCalled();
  });
});

// ── Tests: get_transaction_layer transit ──────────────────────────────────

describe("get_transaction_layer transit", () => {
  const VALID_UUID = "11111111-2222-3333-4444-555555555555";

  it("renders a per-parcel transit breakdown with credit footer", async () => {
    mockGetTransactionTransit.mockResolvedValueOnce(withCredits({
      data: [
        {
          rail_distance_m: 850, rail_stop_name: "Central Station",
          metro_distance_m: null, metro_stop_name: null,
          tram_distance_m: 300, tram_stop_name: "Market Square",
          bus_distance_m: 120, bus_stop_name: "Post Office",
        },
      ],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "transit" } });
    const text = getTextContent(result);

    expect(mockGetTransactionTransit).toHaveBeenCalledWith(VALID_UUID, "test-api-key");
    expect(text).toContain("Per-parcel public transport access (1 parcel");
    expect(text).toContain("Rail: 850 m (Central Station)");
    expect(text).toContain("Tram: 300 m (Market Square)");
    expect(text).toContain("Bus: 120 m (Post Office)");
    expect(text).not.toContain("Metro:");
    expect(text).toMatch(/API tokens.*48/);
  });

  it("two-state empty data → neutral message that never asserts 'no transit access'", async () => {
    mockGetTransactionTransit.mockResolvedValueOnce(withCredits({ data: [], truncated: false }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "transit" } });
    const text = getTextContent(result);

    expect(text).toContain("No public transport stop is recorded");
    expect(text).not.toContain("no transit access");
  });

  it("rejects a malformed transaction_id via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: "not-a-uuid", layer: "transit" } });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("UUID");
    expect(mockGetTransactionTransit).not.toHaveBeenCalled();
  });

  it("never names a feed aggregator, carrier, or transit authority", async () => {
    mockGetTransactionTransit.mockResolvedValueOnce(withCredits({
      data: [{
        rail_distance_m: 500, rail_stop_name: "Central Station",
        metro_distance_m: null, metro_stop_name: null,
        tram_distance_m: null, tram_stop_name: null,
        bus_distance_m: null, bus_stop_name: null,
      }],
      truncated: false,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "transit" } });
    expect(findGuardToken(getTextContent(result))).toBeNull();
  });
});

// ── Tests: get_transaction_layer farmland ────────────────────────────────

describe("get_transaction_layer farmland", () => {
  const VALID_UUID = "11111111-2222-3333-4444-555555555555";

  it("renders a per-parcel agricultural land-eligibility breakdown with credit footer", async () => {
    mockGetTransactionFarmland.mockResolvedValueOnce(withCredits({
      data: [{ eligible_area_m2: 3984, pct_of_parcel: 87, feature_count: 2 }],
      truncated: false,
      parcels_total: 1,
      parcels_with_data: 1,
      as_of: "2026-07-01",
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "farmland" } });
    const text = getTextContent(result);

    expect(mockGetTransactionFarmland).toHaveBeenCalledWith(VALID_UUID, "test-api-key");
    expect(text).toContain("Per-parcel agricultural land-eligibility (1 of 1 linked parcel with a matched eligible area)");
    expect(text).toContain("eligible agricultural area: 3984 m²");
    expect(text).toContain("87% of the parcel");
    expect(text).toContain("snapshot as of 2026-07-01");
    expect(text).toMatch(/API tokens.*48/);
  });

  it("two-state empty data → neutral message that never asserts the land is non-agricultural", async () => {
    mockGetTransactionFarmland.mockResolvedValueOnce(withCredits({
      data: [], truncated: false, parcels_total: 0, parcels_with_data: 0, as_of: null,
    }));

    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: VALID_UUID, layer: "farmland" } });
    const text = getTextContent(result);

    expect(text).toContain("No eligible agricultural area found for the linked parcels");
    expect(text).toContain("not a statement that the property is non-agricultural");
  });

  it("rejects a malformed transaction_id via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: "not-a-uuid", layer: "farmland" } });

    expect(result.isError).toBe(true);
    expect(getTextContent(result)).toContain("UUID");
    expect(mockGetTransactionFarmland).not.toHaveBeenCalled();
  });
});

// ── Tests: search_transactions building id surfacing + CTA ─────────

describe("search_transactions building surfacing", () => {
  const txWithBuildings = {
    ...sampleTransaction,
    id: "11111111-2222-3333-4444-555555555555",
    building_count: 2,
    footprint_area_m2: "300.00",
    est_total_area_m2: "600.00",
  };

  it("surfaces the transaction id + breakdown tip when a row has buildings", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits({
      data: [txWithBuildings],
      pagination: { page: 1, limit: 10, total: 1, pages: 1 },
    }));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    const result = await client.callTool({ name: "search_transactions", arguments: {} });
    const text = getTextContent(result);

    expect(text).toContain("id: 11111111-2222-3333-4444-555555555555");
    expect(text).toContain('get_transaction_layer(transaction_id, layer="buildings")');
  });

  it("surfaces id but NOT the breakdown tip when no row has buildings", async () => {
    // id is unconditional (deep link); the buildings-layer tip stays gated.
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    const result = await client.callTool({ name: "search_transactions", arguments: {} });
    const text = getTextContent(result);

    expect(text).toContain("id: tx-1");
    expect(text).not.toContain('layer="buildings"');
  });
});

// ── Tests: search_by_polygon vertex count validation ──────────────

describe("search_by_polygon validation", () => {
  it("rejects polygon with >500 vertices (zod refinement)", async () => {
    // Build a single ring with 502 vertices (501 unique + closing point)
    const ring: [number, number][] = [];
    for (let i = 0; i < 501; i++) {
      ring.push([21.0 + i * 0.0001, 52.2]);
    }
    ring.push(ring[0]!); // close ring
    const result = await client.callTool({
      name: "search_by_polygon",
      arguments: { polygon: { type: "Polygon", coordinates: [ring] } },
    });
    expect(getTextContent(result)).toContain("500 total vertices");
    expect(mockSearchByPolygon).not.toHaveBeenCalled();
  });
});

// ── Tests: list_locations RCN label coverage ──────────────────────

describe("list_locations RCN label coverage", () => {
  const testville = { code: "990101", name: "Testville", typeName: "gmina miejsko-wiejska", level: "municipality", parent_name: "sampleski", rcn_district: true, match: "exact" };
  const coverageRow = (c: Record<string, unknown>) => ({
    rcn_district: true, transactions: 2, price_samples: 2, date_from: "2024-01-10", date_to: "2024-02-25", gmina: null, ...c,
  });
  const coverageResponse = (rows: Array<Record<string, unknown>>) => withCredits({ data: rows, meta: { total: rows.length } });

  it("shows the label range and the part-of-gmina warning from one batched call", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Testville", "Miasteczko"]));
    mockSearchLocations.mockReset();
    mockSearchLocations.mockResolvedValueOnce(withCredits([testville]));
    mockGetDistrictCoverage.mockResolvedValueOnce(coverageResponse([
      coverageRow({ name: "Testville", gmina: { teryt: "990101", name: "Testville", transactions: 120 } }),
      coverageRow({ name: "Miasteczko", transactions: 40, date_from: "2020-01-01", date_to: "2026-02-03" }),
    ]));

    const result = await client.callTool({ name: "list_locations", arguments: { search: "Miast" } });
    const text = getTextContent(result);

    expect(mockGetDistrictCoverage).toHaveBeenCalledTimes(1);
    // TERYT-side RCN label first, then the RCN-only name; each name once.
    expect(mockGetDistrictCoverage).toHaveBeenCalledWith(["Testville", "Miasteczko"], "test-api-key");
    expect(text).toContain('RCN label "Testville": 2 transactions, 2024-01..2024-02');
    expect(text).toContain("Only part of gmina Testville (120 transactions); full data: teryt=990101");
    expect(text).toContain('RCN label "Miasteczko": 40 transactions, 2020-01..2026-02');
    expect(text).not.toContain('RCN label "Miasteczko": 40 transactions, 2020-01..2026-02\n      Only part');
  });

  it("sends each name once even when several rows share it", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Ełk"]));
    mockSearchLocations.mockReset();
    mockSearchLocations.mockResolvedValueOnce(withCredits([
      { ...testville, code: "280501", name: "Ełk" },
      { ...testville, code: "280502", name: "Ełk" },
    ]));

    await client.callTool({ name: "list_locations", arguments: { search: "Ełk" } });

    expect(mockGetDistrictCoverage).toHaveBeenCalledTimes(1);
    expect(mockGetDistrictCoverage).toHaveBeenCalledWith(["Ełk"], "test-api-key");
  });

  it("makes no coverage call when no RCN label is displayed", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits([]));
    mockSearchLocations.mockReset();
    mockSearchLocations.mockResolvedValueOnce(withCredits([
      { code: "9901", name: "sampleski", typeName: "powiat", level: "county", parent_name: "pomorskie", rcn_district: false, match: "exact" },
    ]));

    const result = await client.callTool({ name: "list_locations", arguments: { search: "sampleski" } });

    expect(mockGetDistrictCoverage).not.toHaveBeenCalled();
    expect(getTextContent(result)).toContain("9901 - sampleski");
  });

  it("makes no coverage call for a hierarchy browse or an empty result", async () => {
    mockGetLocations.mockResolvedValueOnce(withCredits([] as LocationItem[]));
    await client.callTool({ name: "list_locations", arguments: { parent: "14" } });
    mockGetDistricts.mockResolvedValueOnce(withCredits([]));
    await client.callTool({ name: "list_locations", arguments: { search: "Atlantyda" } });

    expect(mockGetDistrictCoverage).not.toHaveBeenCalled();
  });

  it("prints no location= call for a label with zero transactions", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Pusta"]));
    mockSearchLocations.mockReset();
    mockSearchLocations.mockResolvedValueOnce(withCredits([testville]));
    mockGetDistrictCoverage.mockResolvedValueOnce(coverageResponse([
      coverageRow({ name: "Testville", transactions: 0, price_samples: 0, date_from: null, date_to: null }),
      coverageRow({ name: "Pusta", transactions: 0, price_samples: 0, date_from: null, date_to: null }),
    ]));

    const text = getTextContent(await client.callTool({ name: "list_locations", arguments: { search: "Pu" } }));

    expect(text).toContain('RCN label "Testville": no transactions');
    expect(text).toContain('RCN label "Pusta": no transactions');
    expect(text).not.toContain("location=");
    expect(text).toContain('search_transactions(teryt="990101")');
  });

  it("omits get_price_statistics for a label without a price sample", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits([]));
    mockSearchLocations.mockReset();
    mockSearchLocations.mockResolvedValueOnce(withCredits([testville]));
    mockGetDistrictCoverage.mockResolvedValueOnce(coverageResponse([coverageRow({ name: "Testville", price_samples: 0 })]));

    const text = getTextContent(await client.callTool({ name: "list_locations", arguments: { search: "Testville" } }));

    expect(text).toContain('search_transactions(location="Testville")');
    expect(text).not.toContain("get_price_statistics");
  });

  it("prints the plain result when the coverage endpoint fails (older API)", async () => {
    const run = async () => {
      mockGetDistricts.mockResolvedValueOnce(withCredits(["Miasteczko"]));
      mockSearchLocations.mockReset();
      mockSearchLocations.mockResolvedValueOnce(withCredits([testville]));
      return getTextContent(await client.callTool({ name: "list_locations", arguments: { search: "Miast" } }));
    };
    const baseline = await run();
    mockGetDistrictCoverage.mockRejectedValueOnce(new ApiHttpError("Not Found", { status: 404, authMode: "api_key" }));

    const text = await run();

    expect(mockGetDistrictCoverage).toHaveBeenCalledTimes(2);
    expect(text).toBe(baseline);
    expect(text).not.toContain("RCN label");
    expect(text).toContain('get_price_statistics(location="Testville")');
  });

  it("caps the lookup at 200 names and skips names the route would reject", async () => {
    const many = Array.from({ length: 230 }, (_, i) => `Miasto ${i}`);
    mockGetDistricts.mockResolvedValueOnce(withCredits([`Miasto ${"x".repeat(101)}`, "Miasto, Zła", ...many]));
    mockSearchLocations.mockReset();
    mockSearchLocations.mockResolvedValueOnce(withCredits([]));

    // 232 matches in the RCN section; with no exact hit the section is not capped.
    await client.callTool({ name: "list_locations", arguments: { search: "Miasto" } });

    const sent = mockGetDistrictCoverage.mock.calls[0]![0] as string[];
    expect(sent).toHaveLength(200);
    expect(sent.every((n) => n.length <= 100 && !n.includes(","))).toBe(true);
  });
});

// ── Tests: list_locations with TERYT hierarchy ────────────────────

describe("list_locations with TERYT hierarchy", () => {
  const sampleVoivodeships: LocationItem[] = [
    { code: "02", name: "dolnośląskie", typeName: null, level: "voivodeship", parent_name: null },
    { code: "14", name: "mazowieckie", typeName: null, level: "voivodeship", parent_name: null },
  ];

  const sampleCounties: LocationItem[] = [
    { code: "1401", name: "Warszawa", typeName: null, level: "county", parent_name: null },
    { code: "1402", name: "ciechanowski", typeName: null, level: "county", parent_name: null },
  ];

  it("no params → returns voivodeships via getLocations", async () => {
    mockGetLocations.mockResolvedValueOnce(withCredits(sampleVoivodeships));

    const result = await client.callTool({ name: "list_locations", arguments: {} });
    const text = getTextContent(result);

    expect(mockGetLocations).toHaveBeenCalledWith(undefined, "test-api-key");
    expect(mockGetDistricts).not.toHaveBeenCalled();
    expect(text).toContain("voivodeship");
    expect(text).toContain("02 - dolnośląskie");
  });

  it("parent='14' → returns counties", async () => {
    mockGetLocations.mockResolvedValueOnce(withCredits(sampleCounties));

    const result = await client.callTool({ name: "list_locations", arguments: { parent: "14" } });
    const text = getTextContent(result);

    expect(mockGetLocations).toHaveBeenCalledWith("14", "test-api-key");
    expect(text).toContain("county");
    expect(text).toContain("1401 - Warszawa");
  });

  it("empty results with parent → helpful message", async () => {
    mockGetLocations.mockResolvedValueOnce(withCredits([]));

    const result = await client.callTool({ name: "list_locations", arguments: { parent: "321705" } });
    const text = getTextContent(result);

    expect(text).toContain("No sub-locations");
    expect(text).toContain("search_transactions");
  });

  it("invalid parent 'abc' → error without API call", async () => {
    const result = await client.callTool({ name: "list_locations", arguments: { parent: "abc" } });
    const text = getTextContent(result);

    expect(mockGetLocations).not.toHaveBeenCalled();
    expect(text).toContain("Invalid parent code");
    expect(text).toContain("2, 4, or 6 digits");
  });

  it("trims whitespace from parent before validation", async () => {
    const counties: LocationItem[] = [
      { code: "1401", name: "Warszawa", typeName: null, level: "county", parent_name: null },
    ];
    mockGetLocations.mockResolvedValueOnce(withCredits(counties));

    const result = await client.callTool({ name: "list_locations", arguments: { parent: " 14 " } });
    const text = getTextContent(result);

    expect(mockGetLocations).toHaveBeenCalledWith("14", "test-api-key");
    expect(text).toContain("county");
  });

  it("sanitizes HTML from parent in error message", async () => {
    const result = await client.callTool({ name: "list_locations", arguments: { parent: "<script>alert(1)</script>" } });
    const text = getTextContent(result);

    expect(text).toContain("Invalid parent code");
    expect(text).not.toContain("<script>");
  });

  it("8-digit parent → error (rejects non-2/4/6 digit codes)", async () => {
    const result = await client.callTool({ name: "list_locations", arguments: { parent: "12345678" } });
    const text = getTextContent(result);

    expect(mockGetLocations).not.toHaveBeenCalled();
    expect(text).toContain("Invalid parent code");
  });

  it("precinct code as parent → error with search_transactions hint", async () => {
    const result = await client.callTool({ name: "list_locations", arguments: { parent: "321705_2.0054" } });
    const text = getTextContent(result);

    expect(mockGetLocations).not.toHaveBeenCalled();
    expect(text).toContain("Invalid parent code");
    expect(text).toContain("search_transactions(teryt=...)");
  });

  it("6-digit parent returns precincts", async () => {
    const precinctItems = [
      { code: "321705_2.0054", name: "Strączno", typeName: null, level: "precinct" as const, parent_name: null },
      { code: "321705_2.0055", name: "Szwecja", typeName: null, level: "precinct" as const, parent_name: null },
    ];
    mockGetLocations.mockResolvedValueOnce(withCredits(precinctItems));

    const result = await client.callTool({ name: "list_locations", arguments: { parent: "321705" } });
    const text = getTextContent(result);

    expect(mockGetLocations).toHaveBeenCalledWith("321705", "test-api-key");
    expect(text).toContain("precinct");
    expect(text).toContain("Strączno");
    expect(text).toContain("search_transactions");
  });

  it("parent + search → parent takes precedence", async () => {
    mockGetLocations.mockResolvedValueOnce(withCredits(sampleCounties));

    await client.callTool({ name: "list_locations", arguments: { parent: "14", search: "Krak" } });

    expect(mockGetLocations).toHaveBeenCalledWith("14", "test-api-key");
    expect(mockGetDistricts).not.toHaveBeenCalled();
    expect(mockSearchLocations).not.toHaveBeenCalled();
  });

  it("search merges the RCN district source with the TERYT source", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów", "Kraków-Podgórze"]));

    const result = await client.callTool({ name: "list_locations", arguments: { search: "Krak" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).toHaveBeenCalled();
    expect(mockSearchLocations).toHaveBeenCalledWith("Krak", "test-api-key");
    // RCN name that survived the filter is listed; the non-matching one is not.
    expect(text).toContain("Kraków-Podgórze");
    expect(text).not.toContain("Mokotów");
    // No TERYT hits here → the RCN-only section carries the name-based call.
    expect(text).toContain('search_transactions(location="Kraków-Podgórze")');
  });

  it("search returns TERYT units with codes and per-level follow-up calls", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits([]));
    mockSearchLocations.mockReset();
    mockSearchLocations.mockResolvedValueOnce(withCredits([
      { code: "2217", name: "wejherowski", typeName: "powiat", level: "county", parent_name: "pomorskie", rcn_district: false },
      { code: "221701", name: "Wejherowo", typeName: "gmina miejska", level: "municipality", parent_name: "wejherowski", rcn_district: true },
    ]));

    const result = await client.callTool({ name: "list_locations", arguments: { search: "Wejherowo" } });
    const text = getTextContent(result);

    expect(text).toContain("2217 - wejherowski");
    expect(text).toContain("221701 - Wejherowo");
    // teryt + parcels always; browse for county/municipality; demographics/infra where supported.
    expect(text).toContain('search_transactions(teryt="221701")');
    expect(text).toContain('list_locations(parent="2217")');
    expect(text).toContain('get_infrastructure_signals(teryt="221701")');
    // rcn_district=true row gets the name-based calls; the county row does not.
    expect(text).toContain('search_transactions(location="Wejherowo")');
    expect(text).not.toContain('search_transactions(location="wejherowski")');
  });

  it("search of a city key lifts its districts into the coded section", async () => {
    // 'Warszawa' resolves via the static city map → no getDistricts call; TERYT adds the county,
    // whose children are pulled once so districts land WITH a code, not in the RCN-only section.
    mockSearchLocations.mockReset();
    mockSearchLocations.mockResolvedValueOnce(withCredits([
      { code: "1465", name: "Warszawa", typeName: "powiat", level: "county", parent_name: "mazowieckie", rcn_district: true },
    ]));
    mockGetLocations.mockResolvedValueOnce(withCredits([
      { code: "146505", name: "Mokotów", typeName: "dzielnica", level: "municipality", parent_name: "Warszawa" },
    ] as LocationItem[]));

    const result = await client.callTool({ name: "list_locations", arguments: { search: "Warszawa" } });
    const text = getTextContent(result);

    expect(mockGetDistricts).not.toHaveBeenCalled();
    expect(mockGetLocations).toHaveBeenCalledWith("1465", "test-api-key");
    expect(text).toContain("1465 - Warszawa");
    // Mokotów is now printed with its TERYT code and a name-based follow-up, not in "no code".
    expect(text).toContain("146505 - Mokotów");
    expect(text).toContain("substitute the unit's code/name for <code>/<name>:");
    expect(text).toContain('search_transactions(location="<name>")');
  });

  it("city-key district lift degrades to today's shape when the child fetch throws", async () => {
    mockSearchLocations.mockReset();
    mockSearchLocations.mockResolvedValueOnce(withCredits([
      { code: "1465", name: "Warszawa", typeName: "powiat", level: "county", parent_name: "mazowieckie", rcn_district: true },
    ]));
    mockGetLocations.mockRejectedValueOnce(new Error("API error: HTTP 500"));

    const result = await client.callTool({ name: "list_locations", arguments: { search: "Warszawa" } });
    const text = getTextContent(result);

    expect(result.isError).toBeFalsy();
    expect(text).not.toContain("Error:");
    // Fetch failed → the district stays in the RCN-only section rather than sinking the result.
    expect(text).toContain("Mokotów");
    expect(text).not.toContain("146505 - Mokotów");
  });

  it("a city-key district with no TERYT match stays in the no-code section", async () => {
    mockSearchLocations.mockReset();
    mockSearchLocations.mockResolvedValueOnce(withCredits([
      { code: "1465", name: "Warszawa", typeName: "powiat", level: "county", parent_name: "mazowieckie", rcn_district: true },
    ]));
    // Children come back without the RCN name → nothing joins, RCN-only section keeps it.
    mockGetLocations.mockResolvedValueOnce(withCredits([
      { code: "146502", name: "Bielany", typeName: "dzielnica", level: "municipality", parent_name: "Warszawa" },
    ] as LocationItem[]));

    const result = await client.callTool({ name: "list_locations", arguments: { search: "Warszawa" } });
    const text = getTextContent(result);

    expect(text).toContain("Mokotów");
    expect(text).not.toContain("146505 - Mokotów");
  });

  describe("search ranking and neighbourhood note", () => {
    const NOTE_FOR = (name: string) => `No administrative unit is named ${name}. If ${name} is a neighbourhood (osiedle) of a city`;

    it("puts the exact gmina first under 'Best matches' and collapses the diacritic-fold infixes", async () => {
      mockGetDistricts.mockResolvedValueOnce(withCredits(["Ełk"]));
      mockSearchLocations.mockReset();
      mockSearchLocations.mockResolvedValueOnce(withCredits([
        { code: "280501", name: "Ełk", typeName: "gmina miejska", level: "municipality", parent_name: "ełcki", rcn_district: true, match: "exact" },
        { code: "280502", name: "Ełk", typeName: "gmina wiejska", level: "municipality", parent_name: "ełcki", rcn_district: true, match: "exact" },
        { code: "30", name: "Wielkopolskie", typeName: null, level: "voivodeship", parent_name: null, rcn_district: false, match: "infix" },
        { code: "3001", name: "Gorzów Wielkopolski", typeName: "powiat", level: "county", parent_name: "lubuskie", rcn_district: false, match: "infix" },
      ]));

      const result = await client.callTool({ name: "list_locations", arguments: { search: "Ełk" } });
      const text = getTextContent(result);

      expect(text.split("\n")[2]).toBe("Best matches:");
      expect(text.split("\n")[3]).toContain("280501 - Ełk (gmina miejska)");
      expect(text).toContain("2 more partial matches (e.g. Wielkopolskie, Gorzów Wielkopolski)");
      expect(text).not.toContain("30 - Wielkopolskie");
      // The RCN name equals a TERYT name, so it is printed once, on the TERYT side.
      expect(text).not.toContain("RCN district names without a TERYT code");
      expect(text).not.toContain("No administrative unit is named");
    });

    it("an empty result carries the neighbourhood note", async () => {
      mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów"]));

      const result = await client.callTool({ name: "list_locations", arguments: { search: "Atlantyda" } });
      const text = getTextContent(result);

      expect(text).toContain('No locations found matching "Atlantyda".');
      expect(text).toContain(NOTE_FOR("Atlantyda"));
      expect(text).toContain("search_transactions (latitude, longitude, radiusKm)");
      expect(text).toContain("resolve_parcel with a precinct name plus parcel number");
    });

    it("a result of precincts only (Bronowice) carries the neighbourhood note", async () => {
      mockGetDistricts.mockResolvedValueOnce(withCredits([]));
      mockSearchLocations.mockReset();
      mockSearchLocations.mockResolvedValueOnce(withCredits([
        { code: "061801_1.0004", name: "Bronowice", typeName: null, level: "precinct", parent_name: "Puławy", rcn_district: false, match: "exact" },
        { code: "066201_1.0007", name: "Bronowice", typeName: null, level: "precinct", parent_name: "Lublin", rcn_district: false, match: "exact" },
      ]));

      const result = await client.callTool({ name: "list_locations", arguments: { search: "Bronowice" } });
      const text = getTextContent(result);

      expect(text).toContain("061801_1.0004 - Bronowice");
      expect(text).toContain(NOTE_FOR("Bronowice"));
    });

    it("a response without `match` (older API) keeps today's grouping", async () => {
      mockGetDistricts.mockResolvedValueOnce(withCredits([]));
      mockSearchLocations.mockReset();
      mockSearchLocations.mockResolvedValueOnce(withCredits([
        { code: "30", name: "Wielkopolskie", typeName: null, level: "voivodeship", parent_name: null, rcn_district: false },
        { code: "280501", name: "Ełk", typeName: "gmina miejska", level: "municipality", parent_name: "ełcki", rcn_district: true },
      ]));

      const result = await client.callTool({ name: "list_locations", arguments: { search: "Ełk" } });
      const text = getTextContent(result);

      expect(text).not.toContain("Best matches");
      expect(text).not.toContain("partial match");
      expect(text.indexOf("Voivodeships:")).toBeLessThan(text.indexOf("Municipalities:"));
      expect(text).toContain("30 - Wielkopolskie");
    });

    it("ranks the RCN-only names exact → prefix → infix and caps them at 10 when one is exact", async () => {
      const infix = Array.from({ length: 12 }, (_, i) => `Zawola ${String(i).padStart(2, "0")}`);
      mockGetDistricts.mockResolvedValueOnce(withCredits([...infix, "Wolarnia", "Wola"]));

      const result = await client.callTool({ name: "list_locations", arguments: { search: "Wola" } });
      const text = getTextContent(result);

      const names = [...text.matchAll(/^ {2}- (.+)$/gm)].map((m) => m[1]);
      expect(names).toHaveLength(10);
      expect(names.slice(0, 3)).toEqual(["Wola", "Wolarnia", "Zawola 00"]);
      expect(text).toContain("4 more RCN district names not shown — type more letters to narrow");
    });

    it("does not cap the RCN-only names when none is exact", async () => {
      const infix = Array.from({ length: 12 }, (_, i) => `Zawola ${String(i).padStart(2, "0")}`);
      mockGetDistricts.mockResolvedValueOnce(withCredits(infix));

      const result = await client.callTool({ name: "list_locations", arguments: { search: "Wola" } });
      const text = getTextContent(result);

      expect([...text.matchAll(/^ {2}- (.+)$/gm)]).toHaveLength(12);
      expect(text).not.toContain("not shown");
    });

    it("an exact TERYT hit caps a long partial-name tail from the RCN list", async () => {
      const infix = Array.from({ length: 14 }, (_, i) => `Zawola ${String(i).padStart(2, "0")}`);
      mockGetDistricts.mockResolvedValueOnce(withCredits(infix));
      mockSearchLocations.mockReset();
      mockSearchLocations.mockResolvedValueOnce(withCredits([
        { code: "146510", name: "Wola", typeName: "gmina miejska", level: "municipality", parent_name: "Warszawa", rcn_district: true, match: "exact" },
      ]));

      const result = await client.callTool({ name: "list_locations", arguments: { search: "Wola" } });
      const text = getTextContent(result);

      expect([...text.matchAll(/^ {2}- (.+)$/gm)]).toHaveLength(10);
      expect(text).toContain("4 more RCN district names not shown");
    });

    it("never caps a city key's sub-districts, even beside an exact TERYT hit", async () => {
      mockSearchLocations.mockReset();
      mockSearchLocations.mockResolvedValueOnce(withCredits([
        { code: "1465", name: "Warszawa", typeName: "powiat", level: "county", parent_name: "mazowieckie", rcn_district: true, match: "exact" },
      ]));
      mockGetLocations.mockRejectedValueOnce(new Error("API error: HTTP 500"));

      const result = await client.callTool({ name: "list_locations", arguments: { search: "Warszawa" } });
      const text = getTextContent(result);

      expect(text).toContain("Żoliborz");
      expect(text).toContain("Praga-Południe");
      expect(text).not.toContain("not shown");
    });
  });

  it("search shorter than 2 chars skips the TERYT branch (RCN only, no new 400)", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Łódź-Bałuty"]));

    await client.callTool({ name: "list_locations", arguments: { search: "ł" } });

    expect(mockGetDistricts).toHaveBeenCalled();
    expect(mockSearchLocations).not.toHaveBeenCalled();
  });

  it("search of punctuation with <2 word chars ('!a') stays RCN-only, no TERYT call, no error", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Śródmieście"]));
    mockSearchLocations.mockReset();

    const result = await client.callTool({ name: "list_locations", arguments: { search: "!a" } });
    const text = getTextContent(result);

    // Word-char count is 1 here, so the guard skips TERYT and the server's 400 never surfaces.
    expect(mockSearchLocations).not.toHaveBeenCalled();
    expect(result.isError).toBeFalsy();
    expect(text).not.toContain("Error:");
  });

  it("search '%_' (zero word chars) stays RCN-only without a TERYT call", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Wola"]));
    mockSearchLocations.mockReset();

    const result = await client.callTool({ name: "list_locations", arguments: { search: "%_" } });

    expect(mockSearchLocations).not.toHaveBeenCalled();
    expect(result.isError).toBeFalsy();
    expect(getTextContent(result)).not.toContain("Error:");
  });

  it("a thrown TERYT branch falls through to RCN-only instead of sinking the result", async () => {
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów"]));
    mockSearchLocations.mockReset();
    mockSearchLocations.mockRejectedValueOnce(new Error("API error: HTTP 400"));

    const result = await client.callTool({ name: "list_locations", arguments: { search: "Mokotów" } });
    const text = getTextContent(result);

    expect(mockSearchLocations).toHaveBeenCalled();
    expect(result.isError).toBeFalsy();
    expect(text).not.toContain("Error:");
    expect(text).toContain("Mokotów");
  });
});

// ── Tests: search_transactions with teryt ─────────────────────────

describe("search_transactions with teryt", () => {
  it("passes teryt to getTransactions and getTransactionsSummary", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({ name: "search_transactions", arguments: { teryt: "1465" } });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ teryt: "1465" }),
      "test-api-key",
    );
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(
      expect.objectContaining({ teryt: "1465" }),
      "test-api-key",
    );
  });

  it("passes multi-teryt string as-is", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({ name: "search_transactions", arguments: { teryt: "1465,3217" } });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ teryt: "1465,3217" }),
      "test-api-key",
    );
  });

  it("combines teryt with other filters", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { teryt: "1465", propertyType: "unit", minPrice: 500000 },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ teryt: "1465", propertyType: 4, minPrice: 500000 }),
      "test-api-key",
    );
  });

  it("rejects invalid teryt with error (MCP strict)", async () => {
    const result = await client.callTool({ name: "search_transactions", arguments: { teryt: "garbage" } });
    const text = getTextContent(result);

    expect(text).toContain("Invalid TERYT code");
    expect(text).toContain("'garbage'");
    expect(mockGetTransactions).not.toHaveBeenCalled();
  });

  it("rejects mixed valid+invalid teryt (MCP strict: any invalid = reject)", async () => {
    const result = await client.callTool({ name: "search_transactions", arguments: { teryt: "1465,not_a_code" } });
    const text = getTextContent(result);

    expect(text).toContain("Invalid TERYT code");
    expect(text).toContain("'not_a_code'");
    expect(mockGetTransactions).not.toHaveBeenCalled();
  });

  it("sanitizes HTML in invalid teryt error message", async () => {
    const result = await client.callTool({ name: "search_transactions", arguments: { teryt: "<script>alert(1)</script>" } });
    const text = getTextContent(result);

    expect(text).toContain("Invalid TERYT code");
    expect(text).not.toContain("<script>");
    expect(mockGetTransactions).not.toHaveBeenCalled();
  });

  it("accepts all valid teryt formats", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    const result = await client.callTool({
      name: "search_transactions",
      arguments: { teryt: "14,1465,146509,146509_8,146509_8.0501" },
    });
    const text = getTextContent(result);

    expect(text).not.toContain("Invalid TERYT");
    expect(mockGetTransactions).toHaveBeenCalled();
  });

  it("combines teryt with location", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { teryt: "1465", location: "Mokotów" },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ teryt: "1465", district: "Mokotów" }),
      "test-api-key",
    );
  });
});

// ── Tests: Edge cases ──────────────────────────────────────────────

describe("edge cases", () => {
  it("withErrorHandling catches non-Error throws", async () => {
    mockGetStats.mockRejectedValueOnce("string error");

    const result = await client.callTool({ name: "get_market_overview", arguments: {} });
    const text = getTextContent(result);

    expect(text).toContain("Error: string error");
  });

  it("search_transactions maps marketType string to number", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { marketType: "primary" },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ marketType: 1 }),
      "test-api-key",
    );
  });

  it("search_transactions sends marketType unknown to the API as the sentinel, in the rows and the summary call", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({ name: "search_transactions", arguments: { marketType: "unknown" } });

    expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining({ marketType: "unknown" }), "test-api-key");
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(expect.objectContaining({ marketType: "unknown" }), "test-api-key");
  });

  it("search_transactions refuses a marketType outside the list instead of dropping the filter", async () => {
    const result = await client.callTool({ name: "search_transactions", arguments: { marketType: "other" } });

    expect(result.isError).toBe(true);
    expect(mockGetTransactions).not.toHaveBeenCalled();
    expect(mockGetTransactionsSummary).not.toHaveBeenCalled();
  });

  it("search_transactions passes street, buildingNumber, parcelId", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { street: "Puławska", buildingNumber: "15A", parcelId: "146509_8.0501.12" },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({
        street: "Puławska",
        buildingNumber: "15A",
        parcelId: "146509_8.0501.12",
      }),
      "test-api-key",
    );
    // Summary call must carry the same filters so the "Found N" count matches the rows.
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(
      expect.objectContaining({
        street: "Puławska",
        buildingNumber: "15A",
        parcelId: "146509_8.0501.12",
      }),
      "test-api-key",
    );
  });

  it("search_transactions forwards floodRisk to both rows and summary count", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { location: "Warszawa", floodRisk: ["high"] },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ floodRisk: "high" }),
      "test-api-key",
    );
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(
      expect.objectContaining({ floodRisk: "high" }),
      "test-api-key",
    );
  });

  it("search_transactions forwards heritageStatus to both rows and summary count", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { location: "Warszawa", heritageStatus: ["listed"] },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ heritageStatus: "listed" }),
      "test-api-key",
    );
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(
      expect.objectContaining({ heritageStatus: "listed" }),
      "test-api-key",
    );
  });

  it("search_transactions forwards landslideRisk to both rows and summary count", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({
      name: "search_transactions",
      arguments: { location: "Warszawa", landslideRisk: ["landslide", "threatened"] },
    });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ landslideRisk: "landslide,threatened" }),
      "test-api-key",
    );
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(
      expect.objectContaining({ landslideRisk: "landslide,threatened" }),
      "test-api-key",
    );
  });

  it("search_transactions defaults: sort=date, order=desc, limit=10", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));

    await client.callTool({ name: "search_transactions", arguments: {} });

    expect(mockGetTransactions).toHaveBeenCalledWith(
      expect.objectContaining({ sort: "date", order: "desc", limit: 10 }),
      "test-api-key",
    );
  });
});

// ── Tests: tool.call identity logging (user_id) + Sentry per-call user ──
// Verifies which user made a call is now observable: OAuth -> UUID in the stderr `tool.call` log AND
// Sentry scope.setUser; api-key -> key_prefix in both. Guards against the old flatten-to-"oauth" bug.
describe("tool.call identity: user_id in stderr log + Sentry setUser", () => {
  const OAUTH_UUID = "3f9a1c22-1b7e-4d0a-9c11-2b3c4d5e6f70";

  // Build a fresh server bound to `apiKey`, run one tool call, return the parsed `tool.call` log line.
  async function runOneCallWithResult(
    apiKey: string,
    toolName: string,
  ): Promise<{ log: Record<string, unknown>; result: unknown }> {
    const writes: string[] = [];
    const spy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      writes.push(String(chunk));
      return true;
    });
    let result: unknown;
    try {
      const { createMcpServer } = await import("../index.js");
      const server = createMcpServer(apiKey);
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);
      const c = new Client({ name: "id-test", version: "1.0.0" });
      await c.connect(clientTransport);
      result = await c.callTool({ name: toolName, arguments: {} });
      await c.close();
    } finally {
      spy.mockRestore();
    }
    const line = writes.reverse().find((w) => w.includes('"tool.call"'));
    if (!line) throw new Error("no tool.call log line captured");
    return { log: JSON.parse(line) as Record<string, unknown>, result };
  }

  async function runOneCall(apiKey: string, toolName: string): Promise<Record<string, unknown>> {
    return (await runOneCallWithResult(apiKey, toolName)).log;
  }

  it("OAuth call: user_id = decoded UUID, key_prefix = 'oauth', Sentry user = UUID", async () => {
    mockGetStats.mockResolvedValueOnce(withCredits(sampleStats));
    const log = await runOneCall(encodeOAuthCtx(OAUTH_UUID, "grant-x"), "get_market_overview");

    expect(log.evt).toBe("tool.call");
    expect(log.user_id).toBe(OAUTH_UUID);
    expect(log.key_prefix).toBe("oauth");
    expect(log.success).toBe(true);
    expect(mockSentrySetUser).toHaveBeenCalledWith({ id: OAUTH_UUID });
  });

  it("OAuth error path: captureException fires and Sentry user is still the UUID", async () => {
    mockGetStats.mockRejectedValueOnce(new Error("upstream 500"));
    const log = await runOneCall(encodeOAuthCtx(OAUTH_UUID, "grant-x"), "get_market_overview");

    expect(log.user_id).toBe(OAUTH_UUID);
    expect(log.success).toBe(false);
    expect(mockSentrySetUser).toHaveBeenCalledWith({ id: OAUTH_UUID });
    expect(mockSentryCaptureException).toHaveBeenCalledTimes(1);
  });

  // The states below are answers, not incidents: an unknown location, a spent allowance, a rate
  // limit, a key the user has to fix. Reporting them buried the failures that mattered - but the
  // per-call log must still record them, and the caller must still read the same message.
  describe("expected API states are not reported", () => {
    const cases: Array<{ label: string; status: number; mode: "oauth" | "api_key"; code?: string }> = [
      { label: "unknown location (404)", status: 404, mode: "oauth" },
      { label: "trial expired / no credits (402)", status: 402, mode: "oauth", code: "trial_expired" },
      { label: "rate limit (429)", status: 429, mode: "oauth" },
      { label: "bad request (400)", status: 400, mode: "oauth" },
      { label: "rejected API key (401 on a key)", status: 401, mode: "api_key" },
      { label: "email not verified (403)", status: 403, mode: "oauth", code: "email_not_verified" },
    ];

    for (const c of cases) {
      it(`${c.label} -> no capture, message still relayed`, async () => {
        mockGetStats.mockRejectedValueOnce(
          new ApiHttpError("Unknown location: Babiak", { status: c.status, authMode: c.mode, code: c.code }),
        );
        const { log, result } = await runOneCallWithResult(
          encodeOAuthCtx(OAUTH_UUID, "grant-x"),
          "get_market_overview",
        );

        expect(log.success).toBe(false); // the business signal survives in the log line
        expect(mockSentryCaptureException).not.toHaveBeenCalled();
        // Not reporting must not mean not answering: the caller reads the same sentence as before.
        expect(JSON.stringify(result)).toContain("Unknown location: Babiak");
      });
    }

    it("5xx -> reported", async () => {
      mockGetStats.mockRejectedValueOnce(
        new ApiHttpError("Cenogram temporarily unavailable.", { status: 503, authMode: "oauth" }),
      );
      await runOneCall(encodeOAuthCtx(OAUTH_UUID, "grant-x"), "get_market_overview");
      expect(mockSentryCaptureException).toHaveBeenCalledTimes(1);
    });

    // The OAuth token was validated before the call, so a rejection here points at drift on our
    // side, not at the user's setup.
    it("401 on the OAuth path -> reported", async () => {
      mockGetStats.mockRejectedValueOnce(
        new ApiHttpError("Connection expired or revoked.", { status: 401, authMode: "oauth" }),
      );
      await runOneCall(encodeOAuthCtx(OAUTH_UUID, "grant-x"), "get_market_overview");
      expect(mockSentryCaptureException).toHaveBeenCalledTimes(1);
    });

    it("aborted request (not an HTTP answer) -> reported", async () => {
      const abort = new Error("This operation was aborted");
      abort.name = "AbortError";
      mockGetStats.mockRejectedValueOnce(abort);
      await runOneCall(encodeOAuthCtx(OAUTH_UUID, "grant-x"), "get_market_overview");
      expect(mockSentryCaptureException).toHaveBeenCalledTimes(1);
    });
  });

  it("api-key call: user_id = key_prefix (cngrm_xxxx), Sentry user = same prefix", async () => {
    mockGetStats.mockResolvedValueOnce(withCredits(sampleStats));
    const log = await runOneCall("cngrm_test_abcd1234", "get_market_overview");

    expect(log.user_id).toBe("cngrm_test");
    expect(log.key_prefix).toBe("cngrm_test");
    expect(mockSentrySetUser).toHaveBeenCalledWith({ id: "cngrm_test" });
  });

  // End-to-end guard: a malformed OAuth-shaped key (\x01 prefix, no valid ctx)
  // must NOT leak the raw \x01 control byte into the log — it stays the stable "oauth" label.
  it("malformed OAuth key: falls back to 'oauth', no raw \\x01 byte in the log line", async () => {
    mockGetStats.mockResolvedValueOnce(withCredits(sampleStats));
    const writes: string[] = [];
    const spy = vi.spyOn(process.stderr, "write").mockImplementation((chunk: unknown) => {
      writes.push(String(chunk));
      return true;
    });
    try {
      const { createMcpServer } = await import("../index.js");
      const server = createMcpServer("\x01onlyUserIdNoSeparator"); // no second \x01 -> decode returns null
      const [ct, st] = InMemoryTransport.createLinkedPair();
      await server.connect(st);
      const c = new Client({ name: "id-test", version: "1.0.0" });
      await c.connect(ct);
      await c.callTool({ name: "get_market_overview", arguments: {} });
      await c.close();
    } finally {
      spy.mockRestore();
    }
    const rawLine = writes.reverse().find((w) => w.includes('"tool.call"'))!;
    expect(rawLine).not.toContain("\x01");
    const log = JSON.parse(rawLine) as Record<string, unknown>;
    expect(log.key_prefix).toBe("oauth");
    expect(log.user_id).toBe("oauth");
    expect(mockSentrySetUser).toHaveBeenCalledWith({ id: "oauth" });
  });
});

// A tool call without an auth context used to answer "Internal: missing auth context … report
// bug". On stdio that is simply someone who has not got a key yet, and the message sent them to
// an issue tracker instead of to the page that hands keys out.
describe("missing auth context", () => {
  const origTransport = process.env.MCP_TRANSPORT;

  afterEach(() => {
    if (origTransport === undefined) delete process.env.MCP_TRANSPORT;
    else process.env.MCP_TRANSPORT = origTransport;
  });

  async function callWithoutKey(): Promise<string> {
    const { createMcpServer } = await import("../index.js");
    const server = createMcpServer(undefined as unknown as string);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const c = new Client({ name: "no-key-test", version: "1.0.0" });
    await c.connect(clientTransport);
    const result = await c.callTool({ name: "get_market_overview", arguments: {} });
    await c.close();
    return getTextContent(result);
  }

  it("stdio: points at the signup page and the config key, not at the bug tracker", async () => {
    delete process.env.MCP_TRANSPORT;
    const text = await callWithoutKey();
    expect(text).toContain("https://cenogram.pl/mcp?src=mcpstdio");
    expect(text).toContain("CENOGRAM_API_KEY");
    expect(text).not.toMatch(/internal/i);
    expect(text).not.toMatch(/report/i);
    expect(text).not.toContain("/ustawienia");
  });

  it("hosted HTTP: still a bug, and says so", async () => {
    process.env.MCP_TRANSPORT = "http";
    const text = await callWithoutKey();
    expect(text).toMatch(/bug on our side/i);
    expect(text).toContain("github.com/cenogram/mcp-server/issues");
    expect(text).not.toContain("CENOGRAM_API_KEY");
  });
});

// ── Tests: list_parcels_in_area ────────────────────────────────────
//
// One tool sits over three routes, and which route a call takes is decided entirely by the shape of
// the arguments. Nothing about that decision is visible in the answer text, so without these tests a
// mis-wired branch would look like a normal reply — the light list where outlines were asked for, or
// a 5-token call where a 2-token one was meant. The pre-flight guards are pinned for the same reason:
// they are the difference between "you cannot ask that" and a paid-for 400.

describe("list_parcels_in_area", () => {
  const parcelList: ParcelListResponse = {
    data: [
      { id: "u-1", parcel_id: "146518_8.0108.27", parcel_key: "146518_8.0108", district: "Wawer", lat: 52.1234, lng: 21.0567 },
      // Second row is deliberately the hard one: null identity AND no outline.
      { id: "u-2", parcel_id: null, parcel_key: null, district: null, lat: null, lng: null },
    ],
    pagination: { limit: 250, has_more: true, next_cursor: "Y3Vyc29yLTI" },
  };

  const parcelFeatures: ParcelFeatureCollection = {
    type: "FeatureCollection",
    truncated: true,
    features: [
      {
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [[[21.0, 52.0], [21.2, 52.0], [21.2, 52.4], [21.0, 52.4], [21.0, 52.0]]],
        },
        properties: { id: "u-1", parcel_id: "146518_8.0108.27", parcel_key: "146518_8.0108", district: "Wawer" },
      },
    ],
  };

  const samplePolygon = {
    type: "Polygon" as const,
    coordinates: [[[21.0, 52.0], [21.2, 52.0], [21.2, 52.4], [21.0, 52.4], [21.0, 52.0]]],
  };

  // A guard that fires must cost nothing: no route may be called, not just "not the wrong one".
  function expectNoApiCall() {
    expect(mockListParcels).not.toHaveBeenCalled();
    expect(mockGetParcelsMap).not.toHaveBeenCalled();
    expect(mockSearchParcelsByPolygon).not.toHaveBeenCalled();
  }

  async function call(args: Record<string, unknown>): Promise<string> {
    return getTextContent(await client.callTool({ name: "list_parcels_in_area", arguments: args }));
  }

  describe("routing", () => {
    it("sends a teryt filter to the light list and names it in the scope", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));

      const text = await call({ teryt: "1465" });

      expect(mockListParcels).toHaveBeenCalledWith(expect.objectContaining({ teryt: "1465" }), "test-api-key");
      expect(mockGetParcelsMap).not.toHaveBeenCalled();
      expect(mockSearchParcelsByPolygon).not.toHaveBeenCalled();
      expect(text).toContain("teryt 1465");
    });

    it("keeps a bbox on the light list when includeGeometry is not asked for", async () => {
      // The expensive route must never be reached by naming an area alone — the price follows the
      // shape of the answer, and a bbox on its own asks for the cheap shape.
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));

      const text = await call({ bbox: "21.0,52.0,21.2,52.4" });

      expect(mockListParcels).toHaveBeenCalledWith(
        expect.objectContaining({ bbox: "21.0,52.0,21.2,52.4" }),
        "test-api-key",
      );
      expect(mockGetParcelsMap).not.toHaveBeenCalled();
      expect(text).toContain("the bounding box");
    });

    it("routes includeGeometry=true with a bbox to the outline call", async () => {
      mockGetParcelsMap.mockResolvedValueOnce(withCredits(parcelFeatures));

      const text = await call({ bbox: "21.0,52.0,21.2,52.4", includeGeometry: true, limit: 25 });

      expect(mockGetParcelsMap).toHaveBeenCalledWith("21.0,52.0,21.2,52.4", 25, "test-api-key");
      expect(mockListParcels).not.toHaveBeenCalled();
      expect(text).toContain("Outline (GeoJSON, WGS84)");
    });

    it("routes a polygon to the polygon call without needing includeGeometry", async () => {
      mockSearchParcelsByPolygon.mockResolvedValueOnce(withCredits(parcelFeatures));

      const text = await call({ polygon: samplePolygon });

      expect(mockSearchParcelsByPolygon).toHaveBeenCalledWith(samplePolygon, undefined, "test-api-key");
      expect(mockListParcels).not.toHaveBeenCalled();
      expect(mockGetParcelsMap).not.toHaveBeenCalled();
      expect(text).toContain("the polygon");
    });

    it("sends a full circle to the light list and names the radius", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));

      const text = await call({ lat: 52.1, lng: 21.0, radiusKm: 2 });

      expect(mockListParcels).toHaveBeenCalledWith(
        expect.objectContaining({ lat: 52.1, lng: 21.0, radiusKm: 2 }),
        "test-api-key",
      );
      expect(text).toContain("a 2 km circle");
    });

    it("labels the scope by teryt when both teryt and location are given", async () => {
      // teryt wins on the server, so a label naming the location would misreport what was searched.
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));

      const text = await call({ teryt: "1465", location: "Wawer" });

      expect(text).toContain("teryt 1465");
      expect(text).not.toContain('"Wawer"');
    });

    it("passes the cursor and the surface filters through to the light list", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));

      await call({ teryt: "1465", minArea: 500, maxArea: 2000, cursor: "Y3Vyc29yLTI", limit: 100 });

      expect(mockListParcels).toHaveBeenCalledWith(
        expect.objectContaining({ minArea: 500, maxArea: 2000, cursor: "Y3Vyc29yLTI", limit: 100 }),
        "test-api-key",
      );
    });
  });

  describe("light list page cap", () => {
    const CAP_NOTE = "limit capped at 300 parcels per page";

    it("asks for 300 rows and says so when a larger limit is passed", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));

      const text = await call({ teryt: "1465", limit: 1000, cursor: "Y3Vyc29yLTI" });

      expect(mockListParcels).toHaveBeenCalledWith(
        expect.objectContaining({ limit: 300, cursor: "Y3Vyc29yLTI" }),
        "test-api-key",
      );
      expect(text).toContain(CAP_NOTE);
    });

    it("keeps all 300 rows, the cap note and the cursor advice on a full page", async () => {
      const data = Array.from({ length: 300 }, (_, i) => ({
        id: `u-${i}`, parcel_id: `146518_8.0108.${i + 1}`, parcel_key: "146518_8.0108", district: "Wawer", lat: 52.1234, lng: 21.0567,
      }));
      mockListParcels.mockResolvedValueOnce(withCredits({ data, pagination: { limit: 300, has_more: true, next_cursor: "Y3Vyc29yLTM" } }));

      const text = await call({ teryt: "1465", limit: 301 });

      expect(text.match(/^\d+\. 146518_8\.0108\./gm)).toHaveLength(300);
      expect(text).toContain(CAP_NOTE);
      expect(text).toContain('cursor="Y3Vyc29yLTM"');
    });

    it.each([
      ["no limit", {}, 250],
      ["a limit at the cap", { limit: 300 }, 300],
    ])("adds no note with %s", async (_label, args, sent) => {
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));

      const text = await call({ teryt: "1465", ...args });

      expect(mockListParcels).toHaveBeenCalledWith(expect.objectContaining({ limit: sent }), "test-api-key");
      expect(text).not.toContain(CAP_NOTE);
    });

    it("leaves the limit of both outline calls alone", async () => {
      mockGetParcelsMap.mockResolvedValueOnce(withCredits(parcelFeatures));
      mockSearchParcelsByPolygon.mockResolvedValueOnce(withCredits(parcelFeatures));

      const boxText = await call({ bbox: "21.0,52.0,21.2,52.4", includeGeometry: true, limit: 1000 });
      const polygonText = await call({ polygon: samplePolygon, limit: 1000 });

      expect(mockGetParcelsMap).toHaveBeenCalledWith("21.0,52.0,21.2,52.4", 1000, "test-api-key");
      expect(mockSearchParcelsByPolygon).toHaveBeenCalledWith(samplePolygon, 1000, "test-api-key");
      expect(boxText).not.toContain(CAP_NOTE);
      expect(polygonText).not.toContain(CAP_NOTE);
    });
  });

  describe("pre-flight guards", () => {
    it("refuses a call that names no area at all", async () => {
      const text = await call({});
      expect(text).toContain("Name the area first");
      expectNoApiCall();
    });

    it("refuses a polygon combined with another area", async () => {
      const text = await call({ polygon: samplePolygon, teryt: "1465" });
      expect(text).toContain("A polygon already describes the area");
      expectNoApiCall();
    });

    it("refuses a bbox combined with a circle", async () => {
      const text = await call({ bbox: "21.0,52.0,21.2,52.4", lat: 52.1, lng: 21.0, radiusKm: 2 });
      expect(text).toContain("Pick one shape for the area");
      expectNoApiCall();
    });

    it("refuses an incomplete circle", async () => {
      const text = await call({ lat: 52.1, lng: 21.0 });
      expect(text).toContain("must be given together");
      expectNoApiCall();
    });

    it("refuses includeGeometry=false alongside a polygon instead of ignoring it", async () => {
      // The parameter is optional rather than defaulted precisely so "omitted" and "explicitly
      // false" stay distinguishable here; a default would turn this into silent ignoring.
      const text = await call({ polygon: samplePolygon, includeGeometry: false });
      expect(text).toContain("always returns outlines");
      expectNoApiCall();
    });

    it("refuses includeGeometry=true without a bbox or a polygon", async () => {
      const text = await call({ teryt: "1465", includeGeometry: true });
      expect(text).toContain("Outlines are returned for a bbox or a polygon");
      expectNoApiCall();
    });

    it("refuses a surface filter on a bbox outline call", async () => {
      const text = await call({ bbox: "21.0,52.0,21.2,52.4", includeGeometry: true, minArea: 500 });
      expect(text).toContain("not available on an outline call");
      expectNoApiCall();
    });

    it("refuses a surface filter on a polygon call too", async () => {
      const text = await call({ polygon: samplePolygon, maxArea: 2000 });
      expect(text).toContain("not available on an outline call");
      expectNoApiCall();
    });

    it("refuses a cursor on an outline call", async () => {
      const text = await call({ bbox: "21.0,52.0,21.2,52.4", includeGeometry: true, cursor: "Y3Vyc29yLTI" });
      expect(text).toContain("no paging");
      expectNoApiCall();
    });

    it("refuses a cursor on a polygon call too", async () => {
      const text = await call({ polygon: samplePolygon, cursor: "Y3Vyc29yLTI" });
      expect(text).toContain("no paging");
      expectNoApiCall();
    });

    it("refuses buildingNumber without a street", async () => {
      const text = await call({ teryt: "1465", buildingNumber: "10" });
      expect(text).toContain("buildingNumber needs street");
      expectNoApiCall();
    });

    it("refuses a street when the area is only named down to a voivodeship", async () => {
      const text = await call({ teryt: "14", street: "Karmelicka" });
      expect(text).toContain("needs a narrower area");
      expectNoApiCall();
    });

    it("judges the scope by teryt when both teryt and location are given", async () => {
      // teryt wins on the server, so a wide teryt is the scope even next to a city name. Reading the
      // location here would wave through a request the server then refuses — at the caller's cost.
      const text = await call({ teryt: "14", location: "Kraków", street: "Karmelicka" });
      expect(text).toContain("needs a narrower area");
      expectNoApiCall();
    });

    it("takes the widest member of a teryt list as the scope", async () => {
      // "asking for 02,146501 is as broad as asking for 02" — the same reading the server takes.
      const text = await call({ teryt: "02,146501", street: "Karmelicka" });
      expect(text).toContain("needs a narrower area");
      expectNoApiCall();
    });

    it("accepts a street on a location name, which resolves to a county", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));

      await call({ location: "Kraków", street: "Karmelicka" });

      expect(mockListParcels).toHaveBeenCalledWith(
        expect.objectContaining({ location: "Kraków", street: "Karmelicka" }),
        "test-api-key",
      );
    });

    it("refuses a street fragment with fewer than four letters or digits", async () => {
      // Punctuation leaves nothing to search by and a 3-letter fragment matches too many street names, so the floor is four.
      const text = await call({ teryt: "1465", street: "!!!" });
      expect(text).toContain("letters or digits");
      expectNoApiCall();
    });

    it("counts Polish letters toward the minimum", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));

      await call({ teryt: "1465", street: "Łąka" });

      expect(mockListParcels).toHaveBeenCalledWith(expect.objectContaining({ street: "Łąka" }), "test-api-key");
    });

    it("refuses an address filter on a bbox outline call rather than dropping it", async () => {
      // Silently dropping it would answer with every parcel in the shape and read as a street with
      // a great many parcels on it — a wrong answer the caller cannot detect.
      const text = await call({ bbox: "21.0,52.0,21.2,52.4", includeGeometry: true, street: "Karmelicka" });
      expect(text).toContain("not available on an outline call");
      expectNoApiCall();
    });

    it("refuses an address filter on a polygon call too", async () => {
      const text = await call({ polygon: samplePolygon, street: "Karmelicka" });
      expect(text).toContain("not available on an outline call");
      expectNoApiCall();
    });

    it("refuses a polygon over the vertex ceiling before any call is made", async () => {
      // Schema-level, not handler-level: the ring never reaches the handler. Asserted through the
      // absence of a call rather than the message, because the rejection shape belongs to the SDK.
      const ring = Array.from({ length: 501 }, (_, i) => [21 + i / 10000, 52]);
      await call({ polygon: { type: "Polygon", coordinates: [ring] } });
      expectNoApiCall();
    });
  });

  describe("rendering", () => {
    it("prints the truncation warning before the parcels, not after them", async () => {
      // A reader who meets the list first reads it as the complete answer for the area.
      mockGetParcelsMap.mockResolvedValueOnce(withCredits(parcelFeatures));

      const text = await call({ bbox: "21.0,52.0,21.2,52.4", includeGeometry: true });

      expect(text).toContain("TRUNCATED");
      expect(text.indexOf("TRUNCATED")).toBeLessThan(text.indexOf("1. 146518_8.0108.27"));
    });

    it("renders withheld identity as a plan message, never as a literal null", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));

      const text = await call({ teryt: "1465" });

      expect(text).toContain("(parcel number requires a paid plan)");
      expect(text).not.toContain("null");
      expect(text).toContain("Outline unavailable");
    });

    it("hands the cursor back so the caller can page", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));

      const text = await call({ teryt: "1465" });

      expect(text).toContain('cursor="Y3Vyc29yLTI"');
      expect(text).toContain("pass it back unchanged");
    });

    it("says so when more rows match but no cursor came back", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits({
        data: parcelList.data,
        pagination: { limit: 250, has_more: true },
      } satisfies ParcelListResponse));

      const text = await call({ teryt: "1465" });

      expect(text).toContain("narrow the filter instead of paging");
    });

    it("places a MultiPolygon outline by walking the whole nesting", async () => {
      // Same route answers with Polygon or MultiPolygon; a renderer that only understands one of
      // them reports "unknown" for real geometry it was handed.
      mockSearchParcelsByPolygon.mockResolvedValueOnce(withCredits({
        type: "FeatureCollection",
        truncated: false,
        features: [{
          type: "Feature",
          geometry: {
            type: "MultiPolygon",
            coordinates: [
              [[[20.0, 50.0], [20.4, 50.0], [20.4, 50.2], [20.0, 50.2], [20.0, 50.0]]],
              [[[21.0, 51.0], [21.2, 51.0], [21.2, 51.4], [21.0, 51.4], [21.0, 51.0]]],
            ],
          },
          properties: { id: "u-1", parcel_id: "146518_8.0108.27", parcel_key: "146518_8.0108", district: "Wawer" },
        }],
      } satisfies ParcelFeatureCollection));

      const text = await call({ polygon: samplePolygon });

      expect(text).toContain("Outline centre: 50.7000°N, 20.6000°E");
      expect(text).not.toContain("Outline centre: unknown");
    });

    it("reads an empty area as an answer, and says why an empty list is not proof of no parcels", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits({
        data: [],
        pagination: { limit: 250, has_more: false },
      } satisfies ParcelListResponse));

      const text = await call({ teryt: "1465" });

      expect(text).toContain("No parcels found for teryt 1465");
      // An empty list is still an answer; the text must also say that an empty list is not proof of no parcels.
      expect(text).toContain("The filter is valid");
      expect(text).toContain("near-complete coverage of the cadastral register rather than the whole of it");
      expect(text).not.toContain("This is an answer, not a failure");
    });

    it("names the surface range an empty answer was filtered by", async () => {
      const empty = () => mockListParcels.mockResolvedValueOnce(withCredits({
        data: [],
        pagination: { limit: 250, has_more: false },
      } satisfies ParcelListResponse));

      empty();
      expect(await call({ teryt: "1465", minArea: 500, maxArea: 2000 })).toContain("No parcels found for teryt 1465, area 500-2000 m². The filter is valid");
      empty();
      expect(await call({ teryt: "1465", minArea: 500 })).toContain("No parcels found for teryt 1465, area ≥500 m². The filter is valid");
      empty();
      expect(await call({ teryt: "1465", maxArea: 2000 })).toContain("No parcels found for teryt 1465, area ≤2000 m². The filter is valid");
      empty();
      expect(await call({ teryt: "1465" })).toContain("No parcels found for teryt 1465. The filter is valid");
    });

    it("leaves the header of a non-empty list unchanged when an area range is passed", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits(parcelList));
      const text = await call({ teryt: "1465", minArea: 500, maxArea: 2000 });
      expect(text.startsWith("Found 2 parcels for teryt 1465:")).toBe(true);
      expect(text).not.toContain("area 500-2000");
    });

    it("prints the measured coverage when the answer carries it", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits({
        data: [],
        pagination: { limit: 250, has_more: false },
        corpus_coverage: {
          basis: "cadastral_partial",
          held_parcels: 942,
          source_parcels: 1000,
          held_pct: 94.2,
          counties: 1,
          as_of: "2026-09-09T08:00:00.000Z",
          note: "note",
        },
      } satisfies ParcelListResponse));

      const text = await call({ teryt: "1465" });

      expect(text).toContain("we hold 942 of the 1,000 parcels");
      expect(text).toContain("94.2%");
      // The share is useless without the day it was taken: a measurement from yesterday and one from
      // half a year ago read identically otherwise.
      expect(text).toContain("measured 2026-09-09");
    });

    it("renders an area query's null figures as words, never as a zero percentage", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits({
        data: [],
        pagination: { limit: 250, has_more: false },
        corpus_coverage: {
          basis: "cadastral_partial",
          held_parcels: null,
          source_parcels: null,
          held_pct: null,
          counties: null,
          as_of: null,
          note: "We hold near-complete coverage of the cadastral register, though not the whole of it and not live. For an area query we cannot say how much of it this shape covers: sizing it needs county boundaries we do not hold.",
        },
      } satisfies ParcelListResponse));

      const text = await call({ teryt: "1465" });

      expect(text).toContain("we cannot say how much of it this shape covers");
      expect(text).not.toMatch(/0\.0%/);
      // A count we do not have is described, not printed.
      expect(text).not.toContain("null counties");
    });

    it("says a scope was never measured instead of telling the caller to ask by scope", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits({
        data: [],
        pagination: { limit: 250, has_more: false },
        corpus_coverage: {
          basis: "cadastral_partial",
          held_parcels: null,
          source_parcels: null,
          held_pct: null,
          counties: 0,
          as_of: null,
          note: "We hold near-complete coverage of the cadastral register, though not the whole of it and not live. We have no coverage measurement for the counties this query addresses, so how much we hold here is unknown.",
        },
      } satisfies ParcelListResponse));

      const text = await call({ teryt: "9999" });

      expect(text).toContain("no coverage measurement for the counties this query addresses");
      // The caller asked by teryt. Calling that "an area query" and answering with "ask by teryt" is
      // the loop this branch exists to break.
      expect(text).not.toContain("For an area query");
      expect(text).not.toContain("Ask by teryt or location");
      expect(text).not.toContain("read the list above");
    });

    it("prints the address and marks a street we worked out, never the other way round", async () => {
      // The marker is the whole point of carrying the provenance through: a derived street quoted
      // as a recorded one is a claim about the record that the record does not make.
      mockListParcels.mockResolvedValueOnce(withCredits({
        data: [
          { id: "u-1", parcel_id: "126101_1.0001.1", parcel_key: "126101_1.0001", district: "Stare Miasto", lat: 50.06, lng: 19.93, street: "Karmelicka", building_number: "10", address_source: "rcn" },
          { id: "u-2", parcel_id: "126101_1.0001.2", parcel_key: "126101_1.0001", district: "Stare Miasto", lat: 50.07, lng: 19.94, street: "Krupnicza", building_number: null, address_source: "approx_high" },
        ],
        pagination: { limit: 250, has_more: false },
      } satisfies ParcelListResponse));

      const text = await call({ teryt: "1261" });

      expect(text).toContain("| Karmelicka 10 [d] |");
      expect(text).toMatch(/\| Krupnicza \[s\]( \||$)/m);
      expect(text).toContain("[s] Street approximate: derived, not from the record.");
      // The recorded one carries no marker: tagging both would say "ordinary" on most rows.
      expect(text).not.toContain("Karmelicka 10 [s]");
    });

    it("prints no address line at all for a parcel we hold no street for", async () => {
      // 'none' is the contract's way of saying we looked and there is nothing. Printing that on
      // every rural row would bury the rows that do carry an address.
      mockListParcels.mockResolvedValueOnce(withCredits({
        data: [
          { id: "u-1", parcel_id: "126101_1.0001.1", parcel_key: "126101_1.0001", district: "Stare Miasto", lat: 50.06, lng: 19.93, street: null, building_number: null, address_source: "none" },
        ],
        pagination: { limit: 250, has_more: false },
      } satisfies ParcelListResponse));

      const text = await call({ teryt: "1261" });

      expect(text).not.toContain("Address:");
      expect(text).not.toContain("none");
      expect(text).toContain("126101_1.0001.1");
    });

    it("names the street in the scope label, so an empty answer is not read as a statement about the county", async () => {
      mockListParcels.mockResolvedValueOnce(withCredits({
        data: [],
        pagination: { limit: 250, has_more: false },
      } satisfies ParcelListResponse));

      const text = await call({ teryt: "1261", street: "Karmelicka", buildingNumber: "10" });

      expect(text).toContain('teryt 1261, street "Karmelicka" no. 10');
    });

    it("renders street suggestions as ready calls and says the tokens came back on an empty street page", async () => {
      // An inflected street answers empty; the server refunds it (X-Credits-Refunded → creditInfo.refunded)
      // and hands back close catalogue names. Both must reach the caller: the refund and the retries.
      mockListParcels.mockResolvedValueOnce({
        data: {
          data: [],
          pagination: { limit: 250, has_more: false },
          suggestions: { streets: ["Karmelicka", "Karmelitów"] },
        } satisfies ParcelListResponse,
        creditInfo: { balance: 48, cost: 2, refunded: 2 },
      });

      const text = await call({ teryt: "1261", street: "Karmelickiej" });

      expect(text).toContain("refunded");
      expect(text).toContain('street="Karmelicka"');
      expect(text).toContain('street="Karmelitów"');
    });

    it("renders building-number suggestions when the street exists but the number missed", async () => {
      mockListParcels.mockResolvedValueOnce({
        data: {
          data: [],
          pagination: { limit: 250, has_more: false },
          suggestions: { building_numbers: ["84/92", "86"] },
        } satisfies ParcelListResponse,
        creditInfo: { balance: 48, cost: 2, refunded: 2 },
      });

      const text = await call({ teryt: "1261", street: "Marszałkowska", buildingNumber: "84" });

      expect(text).toContain("refunded");
      expect(text).toContain('buildingNumber="84/92"');
    });
  });
});

// ── Tests: the street catalogue formatter, with no tool in front of it ─────
//
// The catalogue is not registered as a tool, so there is no handler to drive. The formatter stays,
// and so does this test, because what it asserts is the part that is easiest to get wrong: what an
// empty answer says about itself.

describe("formatStreetList", () => {
  const streetList: StreetListResponse = {
    data: [
      { street: "Karmelicka", address_source: "rcn" },
      { street: "Karmazynowa", address_source: "approx" },
    ],
    scope: { teryt: "1261", resolved_from: "teryt" },
    pagination: { limit: 50, has_more: false },
  };

  it("tags only the derived names and explains the untagged case once", () => {
    const text = formatStreetList(streetList, "Karm", "teryt 1261");

    expect(text).toContain("Karmelicka");
    expect(text).toContain("Karmazynowa [approximate");
    expect(text).not.toContain("Karmelicka [approximate");
    expect(text).toContain("Untagged names are on record");
  });

  it("answers a cap with 'type more', because there is no second page", () => {
    const text = formatStreetList(
      { ...streetList, pagination: { limit: 50, has_more: true } },
      "Karm",
      "teryt 1261",
    );

    expect(text).toContain("no second page");
    expect(text).not.toContain("cursor");
  });

  it("gives BOTH reasons an answer can be empty, and leads with neither", () => {
    // The wording this replaces led with "a rural area can come back empty". For a city that premise
    // is false, and a caller who believes it goes looking for a precinct number instead of a shorter
    // fragment. An answer may not assert something about a set it has not checked — so it names both
    // possibilities and says it cannot tell them apart.
    //
    // A third reason was here until matching moved to anywhere-inside-the-name: a name stored with
    // its generic member in front of it now answers to the bare name, so it can no longer produce an
    // empty list. The assertion that it is GONE is the point of the last line.
    const text = formatStreetList(
      { ...streetList, data: [] },
      "Mars",
      "teryt 1465",
    );

    expect(text, "does not name the thin-coverage case").toMatch(/thin outside towns/i);
    expect(text, "does not name the genuinely-absent case").toMatch(/genuinely no such street/i);
    expect(text, "does not ask for the nominative").toMatch(/nominative/i);
    expect(text, "does not say matching folds case and accents").toMatch(/accent-insensitive/i);
    expect(text, "still points at the precinct lookup").toContain("resolve_parcel");
    // Both old wordings, verbatim: neither may come back. The second is the prefix phrasing, and it
    // is the one that matters — it asserted something about the set that stopped being true when
    // matching moved inside the name.
    expect(text).not.toContain("This is an answer, not a failure");
    expect(text).not.toContain("begins that way");
    expect(text).not.toContain("This is an answer, not a failure");
  });
});


// ── Tests: get_parcel_land_class ───────────────────────────────────
//
// The call path, end to end through the registered tool: what the client sends, what reaches the API
// function, and what the caller reads back. The four states are told apart HERE too — not only in the
// formatter — because the state is what decides whether the call cost anything, and a state collapsed
// on the way through the handler would be invisible to a formatter test.

describe("get_parcel_land_class", () => {
  const RAW_ID = "142907_2.0014.342/5";

  function landClassResponse(overrides: Partial<ParcelLandClassResponse> = {}): ParcelLandClassResponse {
    return {
      parcel: { id: "uuid-1", parcel_id: RAW_ID, parcel_key: "142907_2.0014.342-5" },
      coverage: "covered",
      as_of: "2026-08-01",
      use_codes: ["R", "Ls"],
      use_names: ["grunty orne", "lasy"],
      soil_classes: ["IIIa", "IVb"],
      protected_class_present: true,
      in_city: false,
      legal_note: "Działka zawiera grunt rolny klasy chronionej (I-III).",
      legal_state_as_of: "2026-08-12",
      note: null,
      ...overrides,
    };
  }

  it("renders a covered classification with the credit footer", async () => {
    mockGetParcelLandClass.mockResolvedValueOnce(withCredits(landClassResponse()));

    const result = await client.callTool({ name: "get_parcel_land_class", arguments: { parcelId: RAW_ID } });
    const text = getTextContent(result);

    // The raw id travels to the API function untouched: normalising to the dash form is the client's
    // job, and doing it twice would corrupt an id whose number segment legitimately contains a dash.
    expect(mockGetParcelLandClass).toHaveBeenCalledWith(RAW_ID, "test-api-key");
    expect(text).toContain(`Land-use and soil-quality classification: ${RAW_ID}`);
    expect(text).toContain("grunty orne, lasy; soil class IIIa, IVb");
    expect(text).toContain("Use codes: R, Ls");
    expect(text).toContain("Protected soil grade (I-III) present: yes");
    expect(text).toContain("Inside a city's administrative boundary: no");
    expect(text).toContain("Re-designation: Działka zawiera grunt rolny klasy chronionej (I-III).");
    expect(text).toContain("Legal state verified as of 2026-08-12.");
    expect(text).toMatch(/API tokens.*48/);
  });

  it("tells a checked negative apart from an uncovered county", async () => {
    mockGetParcelLandClass.mockResolvedValueOnce(withCredits(landClassResponse({
      coverage: "covered_no_data",
      use_codes: [], use_names: [], soil_classes: [],
      protected_class_present: false, legal_note: null,
    })));

    const text = getTextContent(await client.callTool({
      name: "get_parcel_land_class", arguments: { parcelId: RAW_ID },
    }));

    expect(text).toContain("The county publishes the classification, but parcel");
    expect(text).toContain("billed as an answer");
    expect(text).not.toContain("the tokens are refunded");
  });

  it("says the county publishes nothing, passes the server's reason through, and calls the tokens refunded", async () => {
    mockGetParcelLandClass.mockResolvedValueOnce(withCredits(landClassResponse({
      coverage: "not_covered",
      as_of: null,
      use_codes: [], use_names: [], soil_classes: [],
      protected_class_present: false, in_city: null, legal_note: null, legal_state_as_of: null,
      note: "The parcel has no cadastral key, so this layer cannot be computed for it.",
    })));

    const text = getTextContent(await client.callTool({
      name: "get_parcel_land_class", arguments: { parcelId: RAW_ID },
    }));

    expect(text).toContain("No land-use or soil-quality classification is available");
    expect(text).toContain("the tokens are refunded");
    expect(text).toContain("The parcel has no cadastral key");
  });

  it("keeps a timed-out lookup separate from an answered one", async () => {
    mockGetParcelLandClass.mockResolvedValueOnce(withCredits(landClassResponse({
      coverage: "not_computed",
      as_of: null,
      use_codes: [], use_names: [], soil_classes: [],
      protected_class_present: false, legal_note: null, legal_state_as_of: null,
    })));

    const text = getTextContent(await client.callTool({
      name: "get_parcel_land_class", arguments: { parcelId: RAW_ID },
    }));

    expect(text).toContain("could not be completed");
    expect(text).toContain("Retry shortly");
    // A retryable failure must not read as a finding about the parcel.
    expect(text).not.toContain("Protected soil grade");
  });

  it("rejects an id too short to be one via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_parcel_land_class", arguments: { parcelId: "ab" } });

    expect(result.isError).toBe(true);
    expect(mockGetParcelLandClass).not.toHaveBeenCalled();
  });
});

// ── Tests: get_parcel_mpzp ─────────────────────────────────────────
//
// The call path end to end: the raw id reaches the API function untouched, and the states that decide
// whether the call cost anything (in_plan / no_plan billed, unknown / not_computed refunded) stay apart.

describe("get_parcel_mpzp", () => {
  const RAW_ID = "142907_2.0014.342/5";

  function mpzpResponse(overrides: Partial<ParcelMpzpResponse> = {}): ParcelMpzpResponse {
    return {
      parcel: { id: "uuid-1", parcel_id: RAW_ID, parcel_key: "142907_2.0014.342-5" },
      coverage: "in_plan",
      as_of: "2026-10-20T04:00:00.000Z",
      plans: [{
        title: "Miejscowy plan zagospodarowania przestrzennego osiedla Zielone",
        resolution_number: "XII/145/2019",
        resolution_date: "2019-06-27",
        status: "in_force",
        status_basis: "register_status",
        effective_from: "2019-08-01",
        pct_of_parcel: 87.5,
        links: { resolution: "https://example.org/uchwala.pdf", drawing: "https://example.org/rysunek.pdf" },
        source: "municipal_source",
        checked_at: "2026-10-20T04:00:00.000Z",
      }],
      designations: [{ label: "MN", description: "zabudowa jednorodzinna", pct_of_parcel: 80, source: "municipal_source" }],
      truncated: false,
      note: "A local spatial development plan (MPZP) covers this parcel.",
      ...overrides,
    };
  }

  it("renders an in_plan answer with the credit footer", async () => {
    mockGetParcelMpzp.mockResolvedValueOnce(withCredits(mpzpResponse()));

    const result = await client.callTool({ name: "get_parcel_mpzp", arguments: { parcelId: RAW_ID } });
    const text = getTextContent(result);

    expect(mockGetParcelMpzp).toHaveBeenCalledWith(RAW_ID, "test-api-key");
    expect(text).toContain(`Local plans (MPZP) covering parcel ${RAW_ID}:`);
    expect(text).toContain("osiedla Zielone — in force");
    expect(text).toContain("resolution XII/145/2019 of 2019-06-27");
    expect(text).toContain("covers 87.5% of the parcel");
    expect(text).toContain("Resolution: https://example.org/uchwala.pdf");
    expect(text).toContain("MN: zabudowa jednorodzinna (80% of the parcel)");
    expect(text).toMatch(/API tokens.*48/);
  });

  it("keeps a dated negative apart from not knowing", async () => {
    mockGetParcelMpzp.mockResolvedValueOnce(withCredits(mpzpResponse({
      coverage: "no_plan", plans: [], designations: [], note: null,
    })));
    const noPlan = getTextContent(await client.callTool({ name: "get_parcel_mpzp", arguments: { parcelId: RAW_ID } }));
    expect(noPlan).toContain("No local plan (MPZP) covers parcel");
    expect(noPlan).toContain("on 2026-10-20");
    expect(noPlan).toContain("billed as an answer");
    expect(noPlan).not.toContain("the tokens are refunded");

    mockGetParcelMpzp.mockResolvedValueOnce(withCredits(mpzpResponse({
      coverage: "unknown", plans: [], designations: [],
      note: "Our local-plan data for this municipality is incomplete, so this is NOT a statement that no plan covers this parcel.",
    })));
    const unknown = getTextContent(await client.callTool({ name: "get_parcel_mpzp", arguments: { parcelId: RAW_ID } }));
    expect(unknown).toContain("We cannot tell whether a local plan (MPZP) covers parcel");
    expect(unknown).toContain("the tokens are refunded");
    expect(unknown).toContain("is incomplete");
    expect(unknown).not.toContain("No local plan (MPZP) covers parcel");
  });

  it("points an unknown answer to the zoning report only when the server sent the entry", async () => {
    const unknown = { coverage: "unknown", plans: [], designations: [], note: "We cannot tell." };
    mockGetParcelMpzp.mockResolvedValueOnce(withCredits(mpzpResponse({
      ...unknown,
      see_also: [{ preset: "zoning", path: "/api/v1/parcels/142907_2.0014.342-5/report?preset=zoning", reason: "mpzp_unknown" }],
    })));
    const withEntry = getTextContent(await client.callTool({ name: "get_parcel_mpzp", arguments: { parcelId: RAW_ID } }));
    expect(withEntry).toContain('get_parcel_report(parcelId="142907_2.0014.342-5", preset="zoning")');

    mockGetParcelMpzp.mockResolvedValueOnce(withCredits(mpzpResponse({ ...unknown, see_also: [] })));
    const without = getTextContent(await client.callTool({ name: "get_parcel_mpzp", arguments: { parcelId: RAW_ID } }));
    expect(without).not.toContain("get_parcel_report");
  });

  it("keeps a timed-out lookup separate from an answer", async () => {
    mockGetParcelMpzp.mockResolvedValueOnce(withCredits(mpzpResponse({
      coverage: "not_computed", as_of: null, plans: [], designations: [],
    })));

    const text = getTextContent(await client.callTool({ name: "get_parcel_mpzp", arguments: { parcelId: RAW_ID } }));

    expect(text).toContain("could not be completed");
    expect(text).toContain("Retry shortly");
    expect(text).not.toContain("Local plans (MPZP) covering");
  });

  it("rejects an id too short to be one via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_parcel_mpzp", arguments: { parcelId: "ab" } });

    expect(result.isError).toBe(true);
    expect(mockGetParcelMpzp).not.toHaveBeenCalled();
  });
});

// ── Tests: get_parcel_report preset ────────────────────────────────

describe("get_parcel_report preset", () => {
  const RAW_ID = "142907_2.0014.342/5";

  function zoningResponse(): ParcelReportResponse {
    return {
      parcel: { id: "uuid-1", parcel_id: RAW_ID, parcel_key: "142907_2.0014.342-5", area_m2: 900 },
      coverage: "covered",
      as_of: "2026-10-20T04:00:00.000Z",
      preset: "zoning",
      planning_sources_note: "The three planning sections differ in legal force.",
      sections: {
        planning: { coverage: "covered_no_data", as_of: "2026-03-01", data: [], truncated: false },
        mpzp: { coverage: "no_plan", as_of: "2026-10-20T04:00:00.000Z", plans: [], designations: [], truncated: false },
      },
      billing: { charged: 11, refunded: 0, rule: "full" },
      note: "A planning dossier for a parcel.",
    };
  }

  it("sends the preset to the API and renders the planning report", async () => {
    mockGetParcelReport.mockResolvedValueOnce(withCredits(zoningResponse()));

    const result = await client.callTool({ name: "get_parcel_report", arguments: { parcelId: RAW_ID, preset: "zoning" } });
    const text = getTextContent(result);

    expect(mockGetParcelReport).toHaveBeenCalledWith(RAW_ID, "test-api-key", "zoning");
    expect(text).toContain("Planning report (zoning preset):");
    expect(text).toContain("mpzp is binding");
    expect(text).toContain("- Local plan (MPZP): no_plan");
    expect(text).not.toContain("Transaction history");
  });

  it("sends no preset when the caller gave none", async () => {
    mockGetParcelReport.mockResolvedValueOnce(withCredits({ ...zoningResponse(), preset: "full" }));

    await client.callTool({ name: "get_parcel_report", arguments: { parcelId: RAW_ID } });

    expect(mockGetParcelReport).toHaveBeenCalledWith(RAW_ID, "test-api-key", undefined);
  });

  it("rejects a preset outside the closed list via zod, no API call (protects credit)", async () => {
    const result = await client.callTool({ name: "get_parcel_report", arguments: { parcelId: RAW_ID, preset: "everything" } });

    expect(result.isError).toBe(true);
    expect(mockGetParcelReport).not.toHaveBeenCalled();
  });

  it.each([
    ["mpzp", { mpzp: { coverage: "in_plan", as_of: "2026-10-20T04:00:00.000Z", plans: [], designations: [], truncated: false } }, "Local plan report (mpzp preset):", "- Local plan (MPZP): in_plan"],
    ["land_class", { land_class: { coverage: "covered", as_of: "2026-08-01", use_names: ["grunty orne"], soil_classes: ["IIIa"] } }, "Land use & soil class report (land_class preset):", "- Land use & soil class"],
  ] as const)("sends preset=%s to the API, renders one section and shows the 4-token price in the footer", async (preset, sections, title, line) => {
    mockGetParcelReport.mockResolvedValueOnce(withInfo({
      parcel: { id: "uuid-1", parcel_id: RAW_ID, parcel_key: "142907_2.0014.342-5", area_m2: 900 },
      coverage: "covered",
      as_of: "2026-10-20T04:00:00.000Z",
      preset,
      sections,
      billing: { charged: 4, refunded: 0, rule: "full" },
      note: "A single-section dossier.",
    } as ParcelReportResponse, { balance: 44, cost: 4 }));

    const result = await client.callTool({ name: "get_parcel_report", arguments: { parcelId: RAW_ID, preset } });
    const text = getTextContent(result);

    expect(result.isError).toBeFalsy();
    expect(mockGetParcelReport).toHaveBeenCalledWith(RAW_ID, "test-api-key", preset);
    expect(text).toContain(title);
    expect(text).toContain(line);
    expect(text).toContain("Section:");
    expect(text).not.toContain("Enrichment layers:");
    expect(text).toContain("Billing: 4 charged, 0 refunded — billed in full — the section had data");
    expect(text).toContain("API tokens: 44 left (cost 4)");
  });

  it("lists the four presets with their prices and keeps the per-layer parcel tools out of the listing", async () => {
    const { tools } = await client.listTools();
    const report = tools.find((t) => t.name === "get_parcel_report")!;
    const preset = (report.inputSchema.properties as Record<string, { enum?: string[]; description?: string }>).preset!;
    expect(preset.enum).toEqual(["full", "zoning", "mpzp", "land_class"]);
    expect(preset.description).toContain("11 tokens");
    expect(preset.description).toContain("4 tokens, 1 when checked and nothing found");
    expect(report.description).toContain('preset="mpzp" returns the core and the local plans only');
    expect(report.description).toContain('preset="land_class" the core and the land-use and soil-quality classification only');
    expect(report.description).toContain("MPZP is not the general plan (POG)");
    expect(report.description).toContain("SETS with no area");
    const names = tools.map((t) => t.name);
    expect(names).not.toContain("get_parcel_mpzp");
    expect(names).not.toContain("get_parcel_land_class");
    for (const tool of tools) {
      expect(tool.description ?? "", `${tool.name} still points at a hidden tool`).not.toMatch(/get_parcel_(mpzp|land_class)/);
    }
  });
});

// ── Tests: mpzpDesignation soft validation ─────────────────────────

describe("mpzpDesignation soft validation", () => {
  const polygon = {
    type: "Polygon" as const,
    coordinates: [[[21.0, 52.2], [21.01, 52.2], [21.01, 52.21], [21.0, 52.21], [21.0, 52.2]]],
  };
  const emptyTx = { ...sampleTransactionsResponse, data: [] };

  // One call per tool with the given mpzpDesignation; every tool must hit the API either way.
  const runners: Record<string, (mpzp: string, empty?: boolean) => Promise<string>> = {
    search_transactions: async (mpzp, empty) => {
      mockGetTransactions.mockResolvedValueOnce(withCredits(empty ? emptyTx : sampleTransactionsResponse));
      mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
      const r = await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", mpzpDesignation: mpzp } });
      expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining({ mpzpDesignation: mpzp }), "test-api-key");
      return getTextContent(r);
    },
    search_by_area: async (mpzp, empty) => {
      mockGetTransactions.mockResolvedValueOnce(withCredits(empty ? emptyTx : sampleTransactionsResponse));
      mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
      const r = await client.callTool({
        name: "search_by_area",
        arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2, mpzpDesignation: mpzp },
      });
      expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining({ mpzpDesignation: mpzp }), "test-api-key");
      return getTextContent(r);
    },
    search_by_polygon: async (mpzp, empty) => {
      mockSearchByPolygon.mockResolvedValueOnce(
        withCredits(empty ? { ...sampleSpatialResponse, features: [], total: 0 } : sampleSpatialResponse),
      );
      const r = await client.callTool({ name: "search_by_polygon", arguments: { polygon, mpzpDesignation: mpzp } });
      expect(mockSearchByPolygon).toHaveBeenCalledWith(expect.objectContaining({ mpzpDesignation: mpzp }), "test-api-key");
      return getTextContent(r);
    },
    compare_locations: async (mpzp) => {
      mockCompareLocations.mockResolvedValueOnce(withCredits(sampleCompareResponse));
      const r = await client.callTool({ name: "compare_locations", arguments: { districts: "Mokotów,Wola", mpzpDesignation: mpzp } });
      expect(mockCompareLocations).toHaveBeenCalledWith(expect.objectContaining({ mpzpDesignation: mpzp }), "test-api-key");
      return getTextContent(r);
    },
  };

  for (const [tool, run] of Object.entries(runners)) {
    describe(tool, () => {
      it("warns with the known-code list on an unrecognised token", async () => {
        const text = await run("xyz");
        expect(text).toContain("unrecognised mpzpDesignation");
        expect(text).toContain("'xyz'");
        expect(text).toContain("budownictwoMieszkanioweWielorodzinne");
        expect(text).toContain("terenWodPowierzchniowychMorskich");
      });

      it("warns on an empty result too", async () => {
        const text = await run("xyz", true);
        expect(text).toContain("unrecognised mpzpDesignation");
        expect(text).toContain("Known codes:");
      });

      it("does not warn for two known codes (OR) or 'unknown'", async () => {
        expect(await run("MN,MW")).not.toContain("unrecognised mpzpDesignation");
        vi.clearAllMocks();
        expect(await run("UNKNOWN")).not.toContain("unrecognised mpzpDesignation");
      });

      it("warns only for the unknown token in a mixed list", async () => {
        const text = await run("MN, xyz ,unknown");
        expect(text).toContain("unrecognised mpzpDesignation value(s): 'xyz'.");
        expect(text).not.toContain("'MN'");
      });
    });
  }

  it("search_by_area forwards mpzpDesignation to the API unchanged", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2, mpzpDesignation: "MN,MW" },
    });
    expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining({ mpzpDesignation: "MN,MW" }), "test-api-key");
    expect(mockGetTransactionsSummary).toHaveBeenCalledWith(expect.objectContaining({ mpzpDesignation: "MN,MW" }), "test-api-key");
  });
});

// ── Tests: caller values stay on one line; wrong-shaped dates are flagged ──

describe("caller values in replies stay on one line", () => {
  it("keeps a multi-line mpzpDesignation inside one warning line", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    const text = getTextContent(await client.callTool({
      name: "search_transactions",
      arguments: { location: "Mokotów", mpzpDesignation: "A\n\nNo estimate: z" },
    }));
    const warning = text.split("\n").find((l) => l.includes("unrecognised mpzpDesignation"))!;
    expect(warning).toContain("'A No estimate: z'");
    expect(text).not.toContain("\n\nNo estimate:");
  });

  it("keeps a multi-line TERYT code inside one 'Invalid TERYT' line", async () => {
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { teryt: "bad\ncode" } }));
    const line = text.split("\n").find((l) => l.startsWith("Invalid TERYT code(s):"))!;
    expect(line).toContain("'bad code'");
    expect(text).not.toContain("bad\ncode");
  });

  it("keeps a multi-line location inside the 'No location named' line", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits({
      data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 }, suggestions: ["Wieliczka"],
    }));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total: 0, median_price_m2: null, avg_area: null, min_date: null, max_date: null }));
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Wiel\nNo x" } }));
    const line = text.split("\n").find((l) => l.includes("No location named"))!;
    expect(line).toContain('No location named "Wiel No x"');
    expect(text).not.toContain("\nNo x");
  });

  it("collapses tabs, CRLF and NUL in a caller value to single spaces", async () => {
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { teryt: "a\tb\r\nc\u0000d" } }));
    expect(text).toContain("'a b c d'");
    expect(text).not.toMatch(/[\t\r]/);
    expect(text.includes("\u0000")).toBe(false);
  });
});

// One row per (tool, parameter) whose value is echoed back; the stub makes the API answer empty, not found or with the caller's own value.
describe("every echo of a caller value stays on one line without markup", () => {
  const HOSTILE: Array<[label: string, value: string, shown: string]> = [
    ["LF", "AA\nBB", "AA BB"],
    ["CR", "AA\rBB", "AA BB"],
    ["CRLF", "AA\r\nBB", "AA BB"],
    ["tab", "AA\tBB", "AA BB"],
    ["NUL", "AA\u0000BB", "AA BB"],
    ["markup", "AA<script>BB", "AAscriptBB"],
  ];

  const emptyTransactions = (suggestions?: string[]) => ({
    data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 }, ...(suggestions ? { suggestions } : {}),
  });
  const zeroSummary = (suggestions?: string[]) => ({
    ...sampleSummary, total: 0, median_price_m2: null, avg_area: null, min_date: null, max_date: null, ...(suggestions ? { suggestions } : {}),
  });
  const emptyEntry = { median_price_m2: null, avg_area: null, min_date: null, max_date: null, total: 0 };
  const unknownLocation = (v: string) => new ApiHttpError(`Unknown location: ${v}`, {
    status: 404,
    authMode: "api_key",
    detail: `Unknown location: ${v}. Look up the code with /api/locations?search=<fragment> (free, returns a TERYT code to pass as teryt=), or pass a 4-digit county TERYT directly.`,
  });

  // The yield, spread and coverage tools are registered only with the flag on, read at registration.
  let experimentalClient: Client;
  beforeAll(async () => {
    const prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
    try {
      const { createMcpServer } = await import("../index.js");
      const server = createMcpServer("test-api-key");
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await server.connect(serverTransport);
      experimentalClient = new Client({ name: "test-client-echo", version: "1.0.0" });
      await experimentalClient.connect(clientTransport);
    } finally {
      if (prevFlag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
      else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prevFlag;
    }
  });

  interface EchoCase { name: string; tool: string; experimental?: boolean; args: (v: string) => Record<string, unknown>; stub: (v: string) => void }
  const CASES: EchoCase[] = [
    {
      name: "compare_locations districts, table row and not-found note",
      tool: "compare_locations",
      args: (v) => ({ districts: `${v},Wola`, propertyType: "unit" }),
      stub: (v) => mockCompareLocations.mockResolvedValueOnce(withCredits({
        [v]: { ...emptyEntry, suggestions: ["Mokotów"] }, Wola: sampleCompareResponse["Wola"]!,
      } as CompareResponse)),
    },
    {
      name: "compare_locations districts, demographics block",
      tool: "compare_locations",
      args: (v) => ({ districts: `${v},Wola`, propertyType: "unit", includeDemographics: true }),
      stub: (v) => mockCompareLocations.mockResolvedValueOnce(withCredits({
        [v]: { ...emptyEntry, demographics: { population: { value: 1, unit: "", year: 2024 } } }, Wola: sampleCompareResponse["Wola"]!,
      } as unknown as CompareResponse)),
    },
    {
      name: "list_locations search, nothing found",
      tool: "list_locations",
      args: (v) => ({ search: v }),
      stub: () => mockGetDistricts.mockResolvedValueOnce(withCredits([])),
    },
    {
      name: "list_locations search, results and neighbourhood note",
      tool: "list_locations",
      args: (v) => ({ search: v }),
      stub: () => {
        mockGetDistricts.mockResolvedValueOnce(withCredits([]));
        mockSearchLocations.mockResolvedValueOnce(withCredits([{ code: "146510_2.0054", name: "Bronowice", level: "precinct", match: "infix" }]));
      },
    },
    {
      name: "list_locations parent",
      tool: "list_locations",
      args: (v) => ({ parent: v }),
      stub: () => {},
    },
    {
      name: "get_price_statistics location, no rows",
      tool: "get_price_statistics",
      args: (v) => ({ location: v }),
      stub: () => {
        mockGetPricePerM2.mockResolvedValueOnce(withCredits([]));
        mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów"]));
      },
    },
    {
      name: "get_price_statistics teryt, no rows",
      tool: "get_price_statistics",
      args: (v) => ({ teryt: v }),
      stub: () => mockGetPricePerM2.mockResolvedValueOnce(withCredits([])),
    },
    {
      name: "search_transactions location, unknown name with suggestions",
      tool: "search_transactions",
      args: (v) => ({ location: v }),
      stub: () => {
        mockGetTransactions.mockResolvedValueOnce(withCredits(emptyTransactions(["Wieliczka"])));
        mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(zeroSummary()));
      },
    },
    {
      name: "search_transactions location, summaryOnly",
      tool: "search_transactions",
      args: (v) => ({ location: v, summaryOnly: true }),
      stub: () => mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(zeroSummary(["Wieliczka"]))),
    },
    {
      name: "search_transactions street, empty-result echo",
      tool: "search_transactions",
      args: (v) => ({ location: "Mokotów", street: v }),
      stub: () => {
        mockGetTransactions.mockResolvedValueOnce(withCredits(emptyTransactions()));
        mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(zeroSummary()));
      },
    },
    {
      name: "search_transactions teryt",
      tool: "search_transactions",
      args: (v) => ({ teryt: v }),
      stub: () => {},
    },
    {
      name: "get_price_distribution location",
      tool: "get_price_distribution",
      args: (v) => ({ location: v }),
      stub: () => mockGetPriceHistogram.mockResolvedValueOnce(withCredits(sampleHistogramBins)),
    },
    {
      name: "search_parcels q, nothing found",
      tool: "search_parcels",
      args: (v) => ({ q: v }),
      stub: () => mockSearchParcels.mockResolvedValueOnce(withCredits({ results: [] })),
    },
    {
      name: "search_parcels q, results",
      tool: "search_parcels",
      args: (v) => ({ q: v }),
      stub: () => mockSearchParcels.mockResolvedValueOnce(withCredits(sampleParcels)),
    },
    {
      name: "resolve_parcel prefix, nothing found",
      tool: "resolve_parcel",
      args: (v) => ({ prefix: v }),
      stub: () => mockSearchParcels.mockResolvedValueOnce(withCredits({ results: [] })),
    },
    {
      name: "resolve_parcel prefix, matches",
      tool: "resolve_parcel",
      args: (v) => ({ prefix: v }),
      stub: () => mockSearchParcels.mockResolvedValueOnce(withCredits(sampleParcels)),
    },
    {
      name: "resolve_parcel q, looked-up note",
      tool: "resolve_parcel",
      args: (v) => ({ q: v }),
      stub: (v) => mockResolveParcel.mockResolvedValueOnce(withCredits({
        query: { mode: "q", q: v }, coverage: "not_covered", as_of: null, matches: [], truncated: false,
      } as ParcelResolveResponse)),
    },
    {
      name: "list_parcels_in_area location and street, nothing found",
      tool: "list_parcels_in_area",
      args: (v) => ({ location: v, street: v }),
      stub: () => mockListParcels.mockResolvedValueOnce(withCredits({ data: [], pagination: { limit: 250, has_more: false, next_cursor: null } })),
    },
    {
      name: "get_rental_yield location, API not-found text",
      tool: "get_rental_yield",
      experimental: true,
      args: (v) => ({ location: v }),
      stub: (v) => mockGetRentalYield.mockRejectedValueOnce(unknownLocation(v)),
    },
    {
      name: "get_price_spread location, API not-found text",
      tool: "get_price_spread",
      experimental: true,
      args: (v) => ({ location: v }),
      stub: (v) => mockGetPriceSpread.mockRejectedValueOnce(unknownLocation(v)),
    },
    {
      name: "get_demographics location, API not-found text",
      tool: "get_demographics",
      args: (v) => ({ location: v }),
      stub: (v) => mockGetDemographics.mockRejectedValueOnce(unknownLocation(v)),
    },
    {
      name: "get_demographics teryt",
      tool: "get_demographics",
      args: (v) => ({ teryt: v }),
      stub: () => {},
    },
    {
      name: "list_coverage search, nothing found",
      tool: "list_coverage",
      experimental: true,
      args: (v) => ({ metric: "rental_yield", search: v }),
      stub: () => mockGetRentalYieldLocations.mockResolvedValueOnce(withCredits({ data: [], meta: { total: 0, snapshot_date: "2026-06-02" } })),
    },
  ];

  for (const c of CASES) {
    describe(c.name, () => {
      for (const [label, value, shown] of HOSTILE) {
        it(`${label}: the value is shown on one line and adds no line`, async () => {
          c.stub(value);
          const caller = c.experimental ? experimentalClient : client;
          const text = getTextContent(await caller.callTool({ name: c.tool, arguments: c.args(value) }));
          expect(text).toContain(shown);
          expect(text).not.toContain(value);
          expect(text.includes("\r") || text.includes("\u0000")).toBe(false);
          expect(text).not.toContain("<script");
          expect(text).not.toContain("script>");
          expect(text.split("\n").some((l) => l.trimStart().startsWith("BB"))).toBe(false);
        });
      }
    });
  }

  it("keeps the shown value up to 200 characters, so a long name is not cut for a clean input", async () => {
    const name = "Wielka ".repeat(20).trim();
    mockGetPricePerM2.mockResolvedValueOnce(withCredits([]));
    mockGetDistricts.mockResolvedValueOnce(withCredits(["Mokotów"]));
    const text = getTextContent(await client.callTool({ name: "get_price_statistics", arguments: { location: name } }));
    expect(text).toContain(`No price statistics found for "${name}".`);
  });
});

describe("dateFrom/dateTo input", () => {
  const polygon = {
    type: "Polygon" as const,
    coordinates: [[[21.0, 52.2], [21.01, 52.2], [21.01, 52.21], [21.0, 52.21], [21.0, 52.2]]],
  };
  const emptyTx = { ...sampleTransactionsResponse, data: [] };

  const runners: Record<string, (dates: { dateFrom?: string; dateTo?: string }, mode?: "empty" | "summaryOnly") => Promise<string>> = {
    search_transactions: async (dates, mode) => {
      if (mode !== "summaryOnly") mockGetTransactions.mockResolvedValueOnce(withCredits(mode === "empty" ? emptyTx : sampleTransactionsResponse));
      mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
      const r = await client.callTool({
        name: "search_transactions",
        arguments: { location: "Mokotów", ...dates, ...(mode === "summaryOnly" ? { summaryOnly: true } : {}) },
      });
      if (mode !== "summaryOnly") expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining(dates), "test-api-key");
      return getTextContent(r);
    },
    search_by_area: async (dates, mode) => {
      if (mode !== "summaryOnly") mockGetTransactions.mockResolvedValueOnce(withCredits(mode === "empty" ? emptyTx : sampleTransactionsResponse));
      mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
      const r = await client.callTool({
        name: "search_by_area",
        arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 2, ...dates, ...(mode === "summaryOnly" ? { summaryOnly: true } : {}) },
      });
      if (mode !== "summaryOnly") expect(mockGetTransactions).toHaveBeenCalledWith(expect.objectContaining(dates), "test-api-key");
      return getTextContent(r);
    },
    search_by_polygon: async (dates, mode) => {
      mockSearchByPolygon.mockResolvedValueOnce(
        withCredits(mode === "empty" ? { ...sampleSpatialResponse, features: [], total: 0 } : sampleSpatialResponse),
      );
      const r = await client.callTool({ name: "search_by_polygon", arguments: { polygon, ...dates } });
      expect(mockSearchByPolygon).toHaveBeenCalledWith(expect.objectContaining(dates), "test-api-key");
      return getTextContent(r);
    },
    compare_locations: async (dates) => {
      mockCompareLocations.mockResolvedValueOnce(withCredits(sampleCompareResponse));
      const r = await client.callTool({ name: "compare_locations", arguments: { districts: "Mokotów,Wola", propertyType: "unit", ...dates } });
      expect(mockCompareLocations).toHaveBeenCalledWith(expect.objectContaining(dates), "test-api-key");
      return getTextContent(r);
    },
  };

  const apiMocks = {
    search_transactions: [mockGetTransactions, mockGetTransactionsSummary],
    search_by_area: [mockGetTransactions, mockGetTransactionsSummary],
    search_by_polygon: [mockSearchByPolygon],
    compare_locations: [mockCompareLocations],
  } as const;
  const baseArgs: Record<string, Record<string, unknown>> = {
    search_transactions: { location: "Mokotów" },
    search_by_area: { latitude: 52.23, longitude: 21.01, radiusKm: 2 },
    search_by_polygon: { polygon },
    compare_locations: { districts: "Mokotów,Wola", propertyType: "unit" },
  };
  const BAD_SHAPES = ["2025-2-3", "20250101", "2025-02", "2025-02-03T10:00:00", "tomorrow", "", "  ", "2025\n\nNo x"];

  for (const [tool, run] of Object.entries(runners)) {
    describe(tool, () => {
      for (const field of ["dateFrom", "dateTo"] as const) {
        it.each(BAD_SHAPES)(`rejects ${field} %j as input and never calls the API`, async (value) => {
          const result = await client.callTool({ name: tool, arguments: { ...baseArgs[tool], [field]: value } });
          expect(result.isError).toBe(true);
          const text = getTextContent(result);
          expect(text).toContain(`${field} must be YYYY-MM-DD`);
          expect(text).not.toContain("not applied as a filter");
          for (const mock of apiMocks[tool as keyof typeof apiMocks]) expect(mock).not.toHaveBeenCalled();
        });
      }

      it("sends well-formed dates through unchanged without any date warning", async () => {
        const text = await run({ dateFrom: "2025-02-03", dateTo: "2025-12-31" });
        expect(text).not.toContain("YYYY-MM-DD");
        expect(text).not.toContain("not applied as a filter");
      });

      it("takes no dates at all", async () => {
        expect(await run({})).not.toContain("YYYY-MM-DD");
      });

      it("lets a real-shaped date that does not exist reach the API and relays its 400", async () => {
        const apiError = new ApiHttpError(
          authErrorMessage(400, "api_key", {
            error: "dateFrom must be a real date in YYYY-MM-DD format: 2025-13-01",
            hint: "Use an existing date in YYYY-MM-DD format, e.g. 2025-02-28.",
          }),
          { status: 400, authMode: "api_key" },
        );
        for (const mock of apiMocks[tool as keyof typeof apiMocks]) mock.mockRejectedValueOnce(apiError);
        const result = await client.callTool({ name: tool, arguments: { ...baseArgs[tool], dateFrom: "2025-13-01" } });
        expect(result.isError).toBe(true);
        const text = getTextContent(result);
        expect(text).toContain("dateFrom must be a real date in YYYY-MM-DD format: 2025-13-01");
        expect(text).toContain("Use an existing date in YYYY-MM-DD format, e.g. 2025-02-28.");
        expect(apiMocks[tool as keyof typeof apiMocks][0]).toHaveBeenCalled();
        // A rejection the handler never consumed would answer the next test's call.
        for (const mock of apiMocks[tool as keyof typeof apiMocks]) mock.mockReset();
      });
    });
  }

  it("keeps the shape rule in the advertised schema of the listed tools", async () => {
    const { tools } = await client.listTools();
    // The other two answer calls but are not listed; the hidden section of the tools/list golden covers them.
    for (const name of ["search_transactions", "compare_locations"]) {
      const props = tools.find((t) => t.name === name)?.inputSchema.properties as Record<string, { pattern?: string }>;
      expect(props.dateFrom?.pattern, `${name}.dateFrom`).toBe("^\\d{4}-\\d{2}-\\d{2}$");
      expect(props.dateTo?.pattern, `${name}.dateTo`).toBe("^\\d{4}-\\d{2}-\\d{2}$");
    }
  });
});

// ── Tests: text package (propertyType hint, empty-result echo, row notes) ──

describe("propertyType description", () => {
  it("explains building vs developed_land in every tool that takes it", async () => {
    const { tools } = await client.listTools();
    for (const name of ["search_transactions", "compare_locations"]) {
      const tool = tools.find((t) => t.name === name);
      const description = (tool?.inputSchema.properties as Record<string, { description?: string }>).propertyType?.description;
      expect(description, name).toContain("building = no land; house with plot = developed_land");
    }
  });
});

describe("search_transactions address search (street + buildingNumber)", () => {
  const NOTE = "[matched through an address point on the parcel; the requested address is not on the deed record]";
  const addressArgs = { location: "Kraków", street: "Karmelicka", buildingNumber: "10" };
  const rows = [
    { ...sampleTransaction, id: "reg-1", street: "Karmelicka", building_number: "10", address_match: "registry" as const },
    { ...sampleTransaction, id: "pt-1", street: null, building_number: null, address_match: "address_point" as const },
    { ...sampleTransaction, id: "pt-2", street: null, building_number: null, address_match: "address_point" as const },
  ];

  function mockAddressSearch(list: TransactionsResponse, total: number) {
    mockGetTransactions.mockResolvedValueOnce(withCredits(list));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({ ...sampleSummary, total }));
  }

  it("lists and counts the same set: address_point rows are marked and the summary total equals the list total", async () => {
    mockAddressSearch({ data: rows, pagination: { page: 1, limit: 10, total: 3, pages: 1 } }, 3);
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: addressArgs }));
    expect(text).toContain("Found 3 transactions (showing 3)");
    expect(text.match(/matched through an address point on the parcel/g)).toHaveLength(2);
    const lines = text.split("\n");
    const first = lines.findIndex((l) => l.includes(NOTE));
    expect(lines.slice(0, first).filter((l) => /^\d+\. /.test(l)).pop()).toMatch(/^2\. /);
    // one filter set drives both calls, so the totals cannot diverge
    for (const call of [mockGetTransactions, mockGetTransactionsSummary]) {
      expect(call).toHaveBeenCalledWith(expect.objectContaining({ district: "Kraków", street: "Karmelicka", buildingNumber: "10" }), "test-api-key");
    }
    expect(text).not.toContain("Filters used");
  });

  it("an empty page carries the suggested numbers before the filter echo", async () => {
    mockAddressSearch({
      data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 },
      address_suggestions: { building_numbers: ["8", "12"] }, hint: "Server sentence.",
    }, 0);
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: addressArgs }));
    expect(text.startsWith("No transactions found matching the criteria.\n\nThat building number matches no transaction on this street")).toBe(true);
    expect(text).toContain('  - buildingNumber="8"\n  - buildingNumber="12"');
    expect(text).not.toContain("Server sentence.");
    expect(text.indexOf('buildingNumber="12"')).toBeLessThan(text.indexOf("Filters used: location=Kraków, street=Karmelicka, buildingNumber=10"));
  });

  it("an older API without the new fields answers as before", async () => {
    mockAddressSearch({ data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 } }, 0);
    const empty = getTextContent(await client.callTool({ name: "search_transactions", arguments: addressArgs }));
    expect(empty.startsWith("No transactions found matching the criteria.\nFilters used:")).toBe(true);
    expect(empty).not.toContain("ready next call");
    mockAddressSearch({ data: [{ ...sampleTransaction, id: "old-1" }], pagination: { page: 1, limit: 10, total: 1, pages: 1 } }, 1);
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: addressArgs }));
    expect(text).toContain("Found 1 transactions (showing 1)");
    expect(text).not.toContain("address point");
  });

  it("the street tip stops requiring diacritics once a building number is given", async () => {
    mockAddressSearch({ data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 } }, 0);
    const withNumber = getTextContent(await client.callTool({ name: "search_transactions", arguments: addressArgs }));
    expect(withNumber).toContain("Tip: with a building number the street ignores case and diacritics but is not inflected");
    expect(withNumber).not.toContain("Polish diacritics");
    mockAddressSearch({ data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 } }, 0);
    const streetOnly = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Kraków", street: "Karmelicka" } }));
    expect(streetOnly).toContain("Tip: street matching is literal - give the nominative with Polish diacritics");
    mockAddressSearch({ data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 } }, 0);
    const blankNumber = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Kraków", street: "Karmelicka", buildingNumber: "  " } }));
    expect(blankNumber).toContain("street matching is literal");
  });

  it("describes street and buildingNumber per the contract", async () => {
    const { tools } = await client.listTools();
    const props = tools.find((t) => t.name === "search_transactions")?.inputSchema.properties as Record<string, { description?: string }>;
    expect(props.street?.description).toContain("with buildingNumber, case and diacritics are ignored");
    expect(props.street?.description).toContain("NOMINATIVE");
    expect(props.street?.description).not.toContain("matching is literal");
    expect(props.buildingNumber?.description).toContain("both on one address");
    expect(props.buildingNumber?.description).toContain("nearby numbers");
  });
});

describe("empty-result filter echo", () => {
  const emptyRows: TransactionsResponse = { data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 } };
  const emptySummary: TransactionsSummary = {
    ...sampleSummary, total: 0, median_price_m2: null, avg_area: null, min_date: null, max_date: null,
  };
  const emptySpatial: SpatialSearchResponse = { ...sampleSpatialResponse, features: [], total: 0 };
  const polygon = {
    type: "Polygon" as const,
    coordinates: [[[21.0, 52.2], [21.01, 52.2], [21.01, 52.21], [21.0, 52.21], [21.0, 52.2]]],
  };
  const area = { latitude: 52.23, longitude: 21.01, radiusKm: 1 };
  const EMPTY_FIRST_LINE = "No transactions found matching the criteria.";
  const BUILDING_TIP = "building = building sold without land; for a house with its plot use propertyType=developed_land";

  async function emptySearch(args: Record<string, unknown>, rows: TransactionsResponse = emptyRows): Promise<string> {
    mockGetTransactions.mockResolvedValueOnce(withCredits(rows));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(emptySummary));
    return getTextContent(await client.callTool({ name: "search_transactions", arguments: args }));
  }

  it("keeps the 'No ' opening and lists the filters in effect after it", async () => {
    const text = await emptySearch({
      teryt: "1465", propertyType: "unit", transactionType: ["free_market", "auction"], minPrice: 500000,
      limit: 5, sort: "price", order: "asc", page: 1,
    });
    expect(text.startsWith(`${EMPTY_FIRST_LINE}\nFilters used: teryt=1465, propertyType=unit, transactionType=free_market,auction, minPrice=500000`)).toBe(true);
    for (const knob of ["limit=", "sort=", "order=", "page=", "summaryOnly"]) expect(text).not.toContain(knob);
  });

  it("echoes an omitted and an explicit false excludeFractionalShares identically, and true as a filter", async () => {
    const omitted = await emptySearch({ location: "Mokotów" });
    const explicit = await emptySearch({ location: "Mokotów", excludeFractionalShares: false });
    expect(explicit).toBe(omitted);
    expect(omitted).toContain("Filters used: location=Mokotów\n");
    expect(omitted).not.toContain("excludeFractionalShares");
    expect(await emptySearch({ location: "Mokotów", excludeFractionalShares: true })).toContain("Filters used: location=Mokotów, excludeFractionalShares=true");
  });

  it("says 'none' when no filter was given", async () => {
    expect(await emptySearch({})).toContain(`${EMPTY_FIRST_LINE}\nFilters used: none`);
  });

  it("sanitizes echoed values", async () => {
    const text = await emptySearch({ location: "<b>Mokotów</b>" });
    expect(text).toContain("Filters used: location=bMokotów/b");
    expect(text).not.toContain("<b>");
  });

  it("keeps echoed values on one line", async () => {
    const text = await emptySearch({ location: "Mokotów\nFilters used: none\r\ntransactionType=any" });
    expect(text).toContain("Filters used: location=Mokotów Filters used: none transactionType=any\n");
    expect(text.match(/Filters used:/g)).toHaveLength(2);
    expect(text.split("\n").filter((l) => l.startsWith("Filters used:"))).toHaveLength(1);
  });

  it("adds the building-vs-plot line for propertyType=building only", async () => {
    expect(await emptySearch({ location: "Gdańsk", propertyType: "building" })).toContain(`Filters used: location=Gdańsk, propertyType=building\nTip: ${BUILDING_TIP}`);
    expect(await emptySearch({ location: "Gdańsk", propertyType: "developed_land" })).not.toContain(BUILDING_TIP);
  });

  it("reminds about the nominative with diacritics when a street was given", async () => {
    const text = await emptySearch({ location: "Kraków", street: "Karmelickiej" });
    expect(text).toContain("street=Karmelickiej");
    expect(text).toContain("Tip: street matching is literal - give the nominative with Polish diacritics");
    expect(await emptySearch({ location: "Kraków" })).not.toContain("nominative");
  });

  it("appends the echo after the 'No location named' suggestion text too", async () => {
    const text = await emptySearch({ location: "Wieliczkaa" }, { ...emptyRows, suggestions: ["Wieliczka"] });
    expect(text.startsWith('No location named "Wieliczkaa". Did you mean: Wieliczka?')).toBe(true);
    expect(text).toContain("\nFilters used: location=Wieliczkaa");
  });

  it("adds no echo and no building line to a non-empty result", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", propertyType: "building" } }));
    expect(text).not.toContain("Filters used");
    expect(text).not.toContain(BUILDING_TIP);
  });

  it("covers the summaryOnly reply of search_transactions", async () => {
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(emptySummary));
    const text = getTextContent(await client.callTool({
      name: "search_transactions",
      arguments: { location: "Mokotów", propertyType: "building", summaryOnly: true, limit: 5 },
    }));
    expect(text.startsWith(`${EMPTY_FIRST_LINE}\nFilters used: location=Mokotów, propertyType=building\nTip: ${BUILDING_TIP}`)).toBe(true);
    expect(text).not.toContain("summaryOnly");
  });

  it("covers search_by_area rows with lat/lng/radius and the building line", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(emptyRows));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(emptySummary));
    const text = getTextContent(await client.callTool({ name: "search_by_area", arguments: { ...area, propertyType: "building", limit: 30 } }));
    expect(text.startsWith(`${EMPTY_FIRST_LINE}\nFilters used: latitude=52.23, longitude=21.01, radiusKm=1, propertyType=building\nTip: ${BUILDING_TIP}`)).toBe(true);
    expect(text).not.toContain("limit=");
  });

  it("covers search_by_polygon without echoing the polygon itself", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(emptySpatial));
    const text = getTextContent(await client.callTool({
      name: "search_by_polygon",
      arguments: { polygon, propertyType: "building", street: "Karmelicka", marketType: "secondary" },
    }));
    expect(text.startsWith("No transactions found in the specified polygon (total: 0).\nFilters used: propertyType=building, marketType=secondary, street=Karmelicka\n")).toBe(true);
    expect(text).toContain(BUILDING_TIP);
    expect(text).toContain("nominative");
    expect(text).not.toContain("polygon=");
    expect(text).not.toContain("coordinates");
  });

  it("does not treat a page past the last one as an empty result", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(emptyRows));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    const text = getTextContent(await client.callTool({ name: "search_by_area", arguments: { ...area, page: 3 } }));
    expect(text.startsWith("Page 3 is past the last page")).toBe(true);
    expect(text).not.toContain("Filters used");
    expect(text).not.toContain("transactionType not set");
  });

  describe("parcelId note", () => {
    const PARCEL_NOTE = "parcelId searches existing recorded parcel links and the representative parcel. An empty answer does not prove that no sale took place or that the recorded links are complete.";
    const parcelId = "146518_8.0108.27";
    const series = (total: number): YearSeriesSummary => ({
      ...emptySummary, total, by_year_period: { from: "2025-01-01", to: "2026-10-26" }, by_year: [],
    });

    async function summaryReply(args: Record<string, unknown>, summary: TransactionsSummary): Promise<string> {
      mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(summary));
      return getTextContent(await client.callTool({ name: "search_transactions", arguments: args }));
    }

    it("is appended to an empty row list, summaryOnly reply and year series", async () => {
      expect(await emptySearch({ parcelId })).toContain(PARCEL_NOTE);
      expect(await summaryReply({ parcelId, summaryOnly: true }, emptySummary)).toContain(PARCEL_NOTE);
      expect(await summaryReply({ parcelId, groupBy: "year" }, series(0))).toContain(PARCEL_NOTE);
    });

    it("is absent from empty replies without parcelId", async () => {
      expect(await emptySearch({ location: "Mokotów" })).not.toContain(PARCEL_NOTE);
      expect(await summaryReply({ location: "Mokotów", summaryOnly: true }, emptySummary)).not.toContain(PARCEL_NOTE);
      expect(await summaryReply({ location: "Mokotów", groupBy: "year" }, series(0))).not.toContain(PARCEL_NOTE);
    });

    it("is absent when parcelId finds transactions", async () => {
      mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
      mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
      expect(getTextContent(await client.callTool({ name: "search_transactions", arguments: { parcelId } }))).not.toContain(PARCEL_NOTE);
      expect(await summaryReply({ parcelId, summaryOnly: true }, sampleSummary)).not.toContain(PARCEL_NOTE);
      expect(await summaryReply({ parcelId, groupBy: "year" }, series(5))).not.toContain(PARCEL_NOTE);
    });
  });

  it("lists the unset-filter defaults on their own line, leaving the 'Filters used' line as it was", async () => {
    const text = await emptySearch({ location: "Mokotów" });
    expect(text.startsWith(`${EMPTY_FIRST_LINE}\nFilters used: location=Mokotów\nDefaults applied: transactionType=all, dates=all\n`)).toBe(true);
    expect(await emptySearch({})).toContain(`${EMPTY_FIRST_LINE}\nFilters used: none\nDefaults applied: transactionType=all, dates=all`);
    expect(text.match(/Defaults applied:/g)).toHaveLength(1);
  });

  it("puts the defaults line after the tips", async () => {
    const text = await emptySearch({ location: "Gdańsk", propertyType: "building", street: "Karmelicka" });
    expect(text.indexOf("Defaults applied:")).toBeGreaterThan(text.indexOf(BUILDING_TIP));
    expect(text.indexOf("Defaults applied:")).toBeGreaterThan(text.indexOf("Tip: street matching is literal"));
  });

  it("drops a default once the caller set that filter", async () => {
    expect(await emptySearch({ location: "Mokotów", dateFrom: "2024-01-01" })).toContain("Defaults applied: transactionType=all\n---");
    expect(await emptySearch({ location: "Mokotów", dateTo: "2024-12-31" })).toContain("Defaults applied: transactionType=all\n---");
    expect(await emptySearch({ location: "Mokotów", transactionType: ["free_market"] })).toContain("Defaults applied: dates=all\n---");
    const both = await emptySearch({ location: "Mokotów", transactionType: ["free_market"], dateFrom: "2024-01-01", dateTo: "2024-12-31" });
    expect(both).not.toContain("Defaults applied");
    expect(both).toContain("dateFrom=2024-01-01, dateTo=2024-12-31");
  });

  it("treats an empty transactionType list as unset", async () => {
    expect(await emptySearch({ location: "Mokotów", transactionType: [] })).toContain("Defaults applied: transactionType=all, dates=all");
  });

  it("adds the defaults line to the summaryOnly reply and to the radius reply", async () => {
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(emptySummary));
    const summary = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", summaryOnly: true } }));
    expect(summary.startsWith(`${EMPTY_FIRST_LINE}\nFilters used: location=Mokotów\nDefaults applied: transactionType=all, dates=all`)).toBe(true);

    const point = await emptySearch({ ...area });
    expect(point.startsWith(`${EMPTY_FIRST_LINE}\nFilters used: latitude=52.23, longitude=21.01, radiusKm=1\nDefaults applied: transactionType=all, dates=all`)).toBe(true);
  });

  it("adds the defaults line to an empty polygon reply, and drops dates=all once a date was given", async () => {
    mockSearchByPolygon.mockResolvedValueOnce(withCredits(emptySpatial));
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { polygon, propertyType: "unit" } }));
    expect(text.startsWith(`${EMPTY_FIRST_LINE}\nFilters used: propertyType=unit\nDefaults applied: transactionType=all, dates=all`)).toBe(true);
    expect(text).not.toContain("Period:");

    mockSearchByPolygon.mockResolvedValueOnce(withCredits(emptySpatial));
    const dated = getTextContent(await client.callTool({ name: "search_transactions", arguments: { polygon, propertyType: "unit", dateFrom: "2024-01-01" } }));
    expect(dated.startsWith(`${EMPTY_FIRST_LINE}\nFilters used: propertyType=unit, dateFrom=2024-01-01\nDefaults applied: transactionType=all\n`)).toBe(true);
  });

  it("adds no defaults line to a non-empty result", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów" } }));
    expect(text).not.toContain("Defaults applied");
  });
});

describe("row notes on a non-empty list", () => {
  const SHARE_NOTE = "of the rows shown are fractional ownership shares (price = whole deed or share price, not comparable); excludeFractionalShares=true drops them.";
  const TYPE_NOTE = "transactionType not set: results may include non-market deeds (subsidized, foreclosure, public_purpose); set it for market analysis.";
  const share = { ...sampleTransaction, id: "tx-share", share_basis: "fraction" as const, price_gross: 12709 };
  const withShare: TransactionsResponse = {
    data: [share, { ...sampleTransaction, id: "tx-2" }, { ...share, id: "tx-share-2" }],
    pagination: { page: 1, limit: 10, total: 3, pages: 1 },
  };

  async function search(args: Record<string, unknown>, rows: TransactionsResponse = withShare): Promise<string> {
    mockGetTransactions.mockResolvedValueOnce(withCredits(rows));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    return getTextContent(await client.callTool({ name: "search_transactions", arguments: args }));
  }

  it("counts fractional-share rows when sorted by price or price per m²", async () => {
    for (const sort of ["price", "pricePerM2"]) {
      expect(await search({ location: "Mokotów", sort })).toContain(`2 ${SHARE_NOTE}`);
    }
  });

  it("stays silent about shares for the default date sort and when the page has none", async () => {
    expect(await search({ location: "Mokotów" })).not.toContain(SHARE_NOTE);
    expect(await search({ location: "Mokotów", sort: "price" }, sampleTransactionsResponse)).not.toContain(SHARE_NOTE);
  });

  it("notes a missing transactionType in the three list tools, without changing the filter sent", async () => {
    expect(await search({ location: "Mokotów" })).toContain(TYPE_NOTE);
    expect(mockGetTransactions.mock.calls[0]![0]).toMatchObject({ transactionType: undefined });

    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    const byArea = getTextContent(await client.callTool({ name: "search_by_area", arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 1 } }));
    expect(byArea).toContain(TYPE_NOTE);

    mockSearchByPolygon.mockResolvedValueOnce(withCredits(sampleSpatialResponse));
    const byPolygon = getTextContent(await client.callTool({
      name: "search_by_polygon",
      arguments: { polygon: { type: "Polygon", coordinates: [[[21.0, 52.2], [21.01, 52.2], [21.01, 52.21], [21.0, 52.2]]] } },
    }));
    expect(byPolygon).toContain(TYPE_NOTE);
  });

  it("omits the transactionType note when a type is given", async () => {
    expect(await search({ location: "Mokotów", transactionType: ["free_market"] })).not.toContain("transactionType not set");

    mockGetTransactions.mockResolvedValueOnce(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    const byArea = getTextContent(await client.callTool({
      name: "search_by_area",
      arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 1, transactionType: ["auction"] },
    }));
    expect(byArea).not.toContain("transactionType not set");
  });

  it("does not put the share warning on search_by_area (it sorts by date only)", async () => {
    mockGetTransactions.mockResolvedValueOnce(withCredits(withShare));
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits(sampleSummary));
    const text = getTextContent(await client.callTool({ name: "search_by_area", arguments: { latitude: 52.23, longitude: 21.01, radiusKm: 1 } }));
    expect(text).not.toContain(SHARE_NOTE);
  });

  it("leaves the summaryOnly reply without the row notes", async () => {
    mockGetTransactionsSummary.mockResolvedValueOnce(withCredits({
      ...sampleSummary, median_price_m2_window: "15321.50", median_window: { from: "2024-10-23", to: "2026-10-23", n: 845, months: 24 },
    }));
    const text = getTextContent(await client.callTool({ name: "search_transactions", arguments: { location: "Mokotów", summaryOnly: true, sort: "price" } }));
    expect(text).toMatch(/^Total transactions:/);
    expect(text).not.toContain("transactionType not set");
    expect(text).not.toContain("Filters used");
  });
});

// The data date is labelled by whether the caller asked for an end date, so each tool has to pass dateTo on.
describe("data date label follows the caller's dateTo", () => {
  const END = "2024-12-31";
  const BOUNDED = "Newest transaction counted: 2024-12-31";
  const OPEN = "Transaction data as of: 2024-12-31";
  const text = async (name: string, args: Record<string, unknown>) => getTextContent(await client.callTool({ name, arguments: args }));

  it.each([
    ["search_transactions", { location: "Mokotów" }],
    ["search_transactions", { location: "Mokotów", summaryOnly: true }],
    ["search_by_area", { latitude: 52.23, longitude: 21.01, radiusKm: 1 }],
    ["search_by_area", { latitude: 52.23, longitude: 21.01, radiusKm: 1, summaryOnly: true }],
  ])("%s %j", async (name, args) => {
    mockGetTransactions.mockResolvedValue(withCredits(sampleTransactionsResponse));
    mockGetTransactionsSummary.mockResolvedValue(withCredits(sampleSummary));
    expect(await text(name, args)).toContain(`${OPEN} (newest matching deed)`);
    expect(await text(name, { ...args, dateTo: END })).toContain(`${BOUNDED} (newest matching deed)`);
  });

  it("compare_locations", async () => {
    mockCompareLocations.mockResolvedValue(withCredits(sampleCompareResponse));
    const args = { districts: "Mokotów,Wola", propertyType: "unit" };
    expect(await text("compare_locations", args)).toContain(`Mokotów: ${OPEN} (newest matching deed)`);
    expect(await text("compare_locations", { ...args, dateTo: END })).toContain(`Mokotów: ${BOUNDED} (newest matching deed)`);
  });

  it("get_price_statistics: the default end date and a dateFrom alone are not an end the caller asked for", async () => {
    mockGetPricePerM2.mockResolvedValue(withCredits(samplePriceRows.map((r) => ({ ...r, max_date: END }))));
    for (const args of [{}, { period: "all" }, { dateFrom: "2024-01-01" }]) {
      expect(await text("get_price_statistics", args)).toContain(`${OPEN}\n`);
    }
    expect(await text("get_price_statistics", { dateTo: END })).toContain(`${BOUNDED}\n`);
  });
});
