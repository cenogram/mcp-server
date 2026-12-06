import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ApiHttpError } from "../api-client.js";
import type { OfferMarketResponse } from "../offer-market.js";
import { OFFER_AREA_BUCKETS, OFFER_BUCKETS, OFFER_CODE_BUCKETS, formatOfferMarket } from "../offer-market.js";

const fetchApi = vi.fn();
const fetchApiPost = vi.fn();
vi.mock("../api-client.js", async () => {
  const actual = await vi.importActual<typeof import("../api-client.js")>("../api-client.js");
  return { ...actual, fetchApi: (...a: unknown[]) => fetchApi(...a), fetchApiPost: (...a: unknown[]) => fetchApiPost(...a) };
});

const LADDER = { p10: 9000, p25: 11000, p50: 13000, p75: 15000, p90: 18000 };
const EMPTY_BLOCK = { basis: "active_listings_today", as_of: "2026-11-12", sample_n: 4, coverage: "low_sample", reason: "low_sample" };

function response(over: Partial<OfferMarketResponse> = {}): OfferMarketResponse {
  return {
    location: { name: "Gdańsk", country_code: "PL", location_type: "county", teryt: "2261" },
    metric: "asking_offer_market",
    currency: "PLN",
    segment: { market_type: "all", property_type: "apartment", area_bucket: "40-50" },
    sale: { ...EMPTY_BLOCK, sample_n: 120, coverage: "full", reason: null, asking_sale_per_m2: LADDER, asking_sale_total: { p10: 400000, p25: 480000, p50: 560000, p75: 650000, p90: 780000 } },
    rent: { ...EMPTY_BLOCK, asking_rent_monthly_per_m2: null, asking_rent_monthly_total: null },
    trend: null,
    quality: { coverage: "partial", confidence: "medium", notes: ["sample_n is the number of offers in the sample"] },
    ...over,
  };
}

const ok = (data: OfferMarketResponse) => ({ data, creditInfo: { cost: 1, balance: 99, refunded: 0 } });
const SQUARE = { type: "Polygon" as const, coordinates: [[[18.6, 54.35], [18.61, 54.35], [18.61, 54.36], [18.6, 54.36], [18.6, 54.35]]] };

describe("get_offer_market", () => {
  let client: Client;
  let prevFlag: string | undefined;

  beforeAll(async () => {
    prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
    const { createMcpServer } = await import("../index.js");
    const server = createMcpServer("test-api-key");
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    client = new Client({ name: "offer-market-test", version: "1.0.0" });
    await client.connect(ct);
  }, 30_000);

  afterAll(() => {
    if (prevFlag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prevFlag;
  });

  beforeEach(() => {
    fetchApi.mockReset();
    fetchApiPost.mockReset();
  });

  const call = async (args: Record<string, unknown>) => {
    const r = await client.callTool({ name: "get_offer_market", arguments: args });
    return { text: (r.content as { text: string }[])[0]!.text, isError: r.isError === true };
  };

  it("routes a code lookup to GET with the key and default timeout", async () => {
    fetchApi.mockResolvedValueOnce(ok(response()));
    const { text, isError } = await call({ location: "Gdańsk", areaBucket: "40-50", marketType: "secondary" });
    expect(isError).toBe(false);
    expect(fetchApi).toHaveBeenCalledWith("/api/v1/offer-market", { location: "Gdańsk", areaBucket: "40-50", marketType: "secondary" }, "test-api-key");
    expect(fetchApiPost).not.toHaveBeenCalled();
    expect(text).toContain("Gdańsk");
    expect(text).toContain("p25 11");
  });

  it("sends a padded place name trimmed and drops a blank one beside a teryt", async () => {
    fetchApi.mockResolvedValue(ok(response()));
    await call({ location: " Gdańsk " });
    expect(fetchApi).toHaveBeenLastCalledWith("/api/v1/offer-market", { location: "Gdańsk" }, "test-api-key");
    await call({ location: "  ", teryt: "2261" });
    expect(fetchApi).toHaveBeenLastCalledWith("/api/v1/offer-market", { teryt: "2261" }, "test-api-key");
  });

  it("says which lookups are fast and which are computed on request", async () => {
    const { tools } = await client.listTools();
    const tool = tools.find((t) => t.name === "get_offer_market")!;
    expect(tool.description).toContain('Fast by code with areaBucket "all" or none; a specific areaBucket or an area is computed on request from current listings (a few seconds).');
  });

  it("routes an area lookup to POST with the key and a 45 s timeout", async () => {
    fetchApiPost.mockResolvedValueOnce(ok(response({
      location: { country_code: "PL", location_type: "area", area_km2: 1.2, centroid: { latitude: 54.355, longitude: 18.605 } },
      segment: { market_type: "primary", property_type: "apartment", area_bucket: "35-45" },
    })));
    const { text } = await call({ polygon: SQUARE, areaBucket: "35-45", marketType: "primary" });
    expect(fetchApiPost).toHaveBeenCalledWith(
      "/api/v1/offer-market/spatial",
      { polygon: SQUARE, areaBucket: "35-45", marketType: "primary" },
      "test-api-key",
      45_000,
    );
    expect(text).toContain("1.2 km² around 54.355, 18.605");
    expect(text).toContain("sale market primary");
  });

  it.each([
    [{ location: "Gdańsk", areaBucket: "35-45" }, "use one of: all, 0-30"],
    [{ polygon: SQUARE, areaBucket: "40-50" }, "use one of: all, 0-35"],
    [{ polygon: SQUARE, teryt: "2261" }, "cannot be combined"],
    [{ latitude: 54.3, longitude: 18.6 }, "needs latitude, longitude and radiusKm"],
    [{}, "Provide location or teryt"],
  ])("refuses %j before any paid call", async (args, message) => {
    const { text, isError } = await call(args);
    expect(isError).toBe(true);
    expect(text).toContain(message);
    expect(fetchApi).not.toHaveBeenCalled();
    expect(fetchApiPost).not.toHaveBeenCalled();
  });

  it("turns a switched-off endpoint into a fixed error sentence", async () => {
    fetchApi.mockRejectedValueOnce(new ApiHttpError("off", { status: 503, authMode: "api_key", mode: "offer-market-disabled" }));
    const { text, isError } = await call({ teryt: "2261" });
    expect(isError).toBe(true);
    expect(text).toBe("Asking-price lookups are not available right now. Retry later.");
  });

  it("tells a by-code 504 to retry later without blaming the area size", async () => {
    fetchApi.mockRejectedValueOnce(new ApiHttpError("timeout", { status: 504, authMode: "api_key" }));
    const { text, isError } = await call({ teryt: "2261" });
    expect(isError).toBe(true);
    expect(text).toBe("The lookup took too long (credits refunded). Retry later.");
    expect(text).not.toMatch(/smaller area/);
  });

  it("tells an area 504 to try a smaller area", async () => {
    fetchApiPost.mockRejectedValueOnce(new ApiHttpError("timeout", { status: 504, authMode: "api_key" }));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(true);
    expect(text).toContain("smaller area");
  });

  it("prints the sale ladder and the rent outage reason for a partial answer", async () => {
    const r = response();
    fetchApi.mockResolvedValueOnce(ok({ ...r, rent: { ...r.rent, coverage: "feed_unavailable", reason: "feed_unavailable", sample_n: 0 } }));
    const { text, isError } = await call({ location: "Gdańsk" });
    expect(isError).toBe(false);
    expect(text).toContain("p25 11");
    expect(text).toContain("Not published: feed_unavailable");
    expect(text).not.toContain("credits refunded");
  });

  it("offers every API band and nothing else (code ∪ area)", async () => {
    expect(OFFER_BUCKETS).toHaveLength(13);
    expect(new Set(OFFER_BUCKETS)).toEqual(new Set([...OFFER_CODE_BUCKETS, ...OFFER_AREA_BUCKETS]));
    const { tools } = await client.listTools();
    const schema = tools.find((t) => t.name === "get_offer_market")!.inputSchema.properties as Record<string, { enum?: string[] }>;
    expect(schema.areaBucket!.enum).toHaveLength(13);
  });
});

describe("formatOfferMarket", () => {
  it("prints both ladders of a published block and the reason of an unpublished one", () => {
    const text = formatOfferMarket(response());
    expect(text).toContain("Per m²: p10");
    expect(text).toContain("Total: p10");
    expect(text).toContain("Not published: low_sample");
    expect(text).toContain("not transaction prices");
    expect(text).not.toContain("credits refunded");
  });

  it("states the refund when neither block is published", () => {
    const r = response();
    const text = formatOfferMarket({ ...r, sale: { ...r.sale, asking_sale_per_m2: null, asking_sale_total: null } });
    expect(text).toContain("No published figure = credits refunded.");
  });

  it("keeps two decimals on rent per m²", () => {
    const r = response();
    const text = formatOfferMarket({ ...r, rent: { ...r.rent, asking_rent_monthly_per_m2: { p10: 50.5, p25: 60, p50: 70.25, p75: 80, p90: 90 }, asking_rent_monthly_total: null } });
    expect(text).toContain("p50 70.25 zł · p75 80.00 zł");
  });
});
