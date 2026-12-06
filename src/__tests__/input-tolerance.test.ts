import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { AREA_LOOKUP_MAX_KM2, circleTooLargeError } from "../area-limits.js";
import { blankLocationError } from "../tools/shared.js";
import { TX_ID } from "./fixtures/tx-layer-cases.js";

// Real SDK in memory, HTTP mocked at the transport: "no HTTP" means no fetch call at all.
const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }));
vi.mock("undici", () => ({ fetch: mockFetch }));
vi.mock("../sentry.js", () => ({
  Sentry: {
    withScope: (cb: (scope: { setUser: (u: unknown) => void }) => unknown) => cb({ setUser: () => undefined }),
    captureException: () => undefined,
  },
}));
vi.mock("../client-id.js", () => ({ getClientId: () => "test-client-uuid-1234" }));

function reply(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.resolve(body),
  };
}

const EMPTY_ROWS = { data: [], pagination: { page: 1, limit: 10, total: 0, pages: 0 } };
const SUMMARY = { median_price_m2: 15200, avg_area: 58.3, min_date: "2024-01-01", max_date: "2024-12-31", total: 0 };
const PRICE_ROWS = [{ district: "Mokotów", avg_price_m2: 16000, median_price_m2: 15200, count: 5000 }];
const SQUARE = { type: "Polygon" as const, coordinates: [[[19.93, 50.06], [19.94, 50.06], [19.94, 50.07], [19.93, 50.07], [19.93, 50.06]]] };

function route(url: string) {
  if (url.includes("/transactions/summary")) return reply(200, SUMMARY);
  if (url.includes("/price-per-m2")) return reply(200, PRICE_ROWS);
  if (url.includes(`/transactions/${TX_ID}/buildings`)) return reply(200, { data: [], truncated: false });
  if (url.includes("/api/v1/transactions")) return reply(200, EMPTY_ROWS);
  return reply(200, {});
}

const fetchedUrls = () => mockFetch.mock.calls.map((c) => new URL(String(c[0])));

describe("input tolerance", () => {
  let client: Client;
  let prevFlag: string | undefined;

  beforeAll(async () => {
    prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
    const { createMcpServer } = await import("../index.js");
    const server = createMcpServer("cngrm_test_key");
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    client = new Client({ name: "input-tolerance-test", version: "1.0.0" });
    await client.connect(ct);
  }, 30_000);

  afterAll(() => {
    if (prevFlag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prevFlag;
  });

  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockImplementation((url: unknown) => Promise.resolve(route(String(url))));
  });

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args });
    return { text: (r.content as { text: string }[])[0]!.text, isError: r.isError === true };
  };

  describe("get_transaction_layer: layer=building", () => {
    it("reads the buildings layer, answering exactly as layer=buildings", async () => {
      const alias = await call("get_transaction_layer", { transaction_id: TX_ID, layer: "building" });
      const canonical = await call("get_transaction_layer", { transaction_id: TX_ID, layer: "buildings" });
      expect(alias.isError).toBe(false);
      expect(alias.text).toBe(canonical.text);
      expect(alias.text).toContain("Layer: buildings");
      const urls = fetchedUrls().map((u) => u.pathname);
      expect(urls).toEqual([`/api/v1/transactions/${TX_ID}/buildings`, `/api/v1/transactions/${TX_ID}/buildings`]);
    });

    it("still refuses an unknown layer, and lists the enum unchanged", async () => {
      const bad = await call("get_transaction_layer", { transaction_id: TX_ID, layer: "buildingz" });
      expect(bad.isError).toBe(true);
      expect(bad.text).toContain("Invalid arguments for tool get_transaction_layer");
      expect(mockFetch).not.toHaveBeenCalled();

      const tool = (await client.listTools()).tools.find((t) => t.name === "get_transaction_layer")!;
      const schema = tool.inputSchema as unknown as { properties: { layer: { enum: string[] } }; required?: string[] };
      expect(schema.properties.layer.enum).toContain("buildings");
      expect(schema.properties.layer.enum).not.toContain("building");
      expect(schema.required).toContain("layer");
    });

    it("refuses a missing layer", async () => {
      const missing = await call("get_transaction_layer", { transaction_id: TX_ID });
      expect(missing.isError).toBe(true);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe("search_transactions: transactionType as a string", () => {
    const sentType = async (args: Record<string, unknown>) => {
      mockFetch.mockClear();
      const r = await call("search_transactions", { teryt: "1465", ...args });
      const rows = fetchedUrls().find((u) => u.pathname === "/api/v1/transactions");
      return { ...r, sent: rows?.searchParams.get("transactionType") ?? null };
    };

    it("sends a lone string as the one-item list, and an omitted parameter as nothing", async () => {
      const asList = await sentType({ transactionType: ["free_market"] });
      const asString = await sentType({ transactionType: "free_market" });
      const omitted = await sentType({});
      expect(asList.isError).toBe(false);
      expect(asList.sent).not.toBeNull();
      expect(asString.isError).toBe(false);
      expect(asString.sent).toBe(asList.sent);
      expect(omitted.isError).toBe(false);
      expect(omitted.sent).toBeNull();
    });

    it("refuses a string that is not a transaction type, without any HTTP", async () => {
      const bad = await sentType({ transactionType: "auctions" });
      expect(bad.isError).toBe(true);
      expect(bad.text).toContain("Invalid arguments for tool search_transactions");
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("keeps the listed schema an optional array", async () => {
      const tool = (await client.listTools()).tools.find((t) => t.name === "search_transactions")!;
      const schema = tool.inputSchema as unknown as { properties: { transactionType: { type: string; items: { enum: string[] } } }; required?: string[] };
      expect(schema.properties.transactionType.type).toBe("array");
      expect(schema.properties.transactionType.items.enum).toContain("free_market");
      expect(schema.required ?? []).not.toContain("transactionType");
    });
  });

  describe("circle size in spread, yield and asking-price lookups", () => {
    const RADIUS_LIMIT_KM = Math.sqrt(AREA_LOOKUP_MAX_KM2 / Math.PI);
    const EPS = 1e-6;
    const circle = (radiusKm: number) => ({ latitude: 50.06, longitude: 19.94, radiusKm });

    it("is 10 km², radius up to 1.784", () => {
      expect(AREA_LOOKUP_MAX_KM2).toBe(10);
      expect(circleTooLargeError(RADIUS_LIMIT_KM - EPS)).toBeNull();
      expect(circleTooLargeError(RADIUS_LIMIT_KM + EPS)).toContain("more than 10 km² (radiusKm up to 1.784)");
      expect(circleTooLargeError(undefined)).toBeNull();
    });

    it.each(["get_price_spread", "get_rental_yield", "get_offer_market"])(
      "%s: sends a radius at the limit and refuses one just past it, before any HTTP",
      async (tool) => {
        await call(tool, circle(RADIUS_LIMIT_KM - EPS));
        expect(mockFetch).toHaveBeenCalledTimes(1);

        mockFetch.mockClear();
        const over = await call(tool, circle(RADIUS_LIMIT_KM + EPS));
        expect(over.isError).toBe(true);
        expect(over.text).toContain("more than 10 km²");
        expect(over.text).not.toContain("50 km²");
        expect(mockFetch).not.toHaveBeenCalled();
      },
    );

    it.each(["get_price_spread", "get_rental_yield", "get_offer_market"])(
      "%s: a large radius is refused with the limit, a polygon is left to the server",
      async (tool) => {
        const over = await call(tool, circle(5));
        expect(over.isError).toBe(true);
        expect(over.text).toContain("radiusKm up to 1.784");
        expect(mockFetch).not.toHaveBeenCalled();

        await call(tool, { polygon: SQUARE });
        expect(mockFetch).toHaveBeenCalledTimes(1);
      },
    );

    it("keeps radiusKm without a maximum in the listed schema", async () => {
      for (const name of ["get_price_spread", "get_rental_yield", "get_offer_market"]) {
        const tool = (await client.listTools()).tools.find((t) => t.name === name)!;
        const schema = tool.inputSchema as unknown as { properties: { radiusKm: Record<string, unknown> } };
        expect(schema.properties.radiusKm, name).not.toHaveProperty("maximum");
      }
    });
  });

  describe("a blank location", () => {
    const WITH_LOCATION: Array<[string, Record<string, unknown>]> = [
      ["search_transactions", {}],
      ["get_price_statistics", {}],
      ["get_price_distribution", {}],
      ["get_demographics", {}],
      ["get_infrastructure_signals", {}],
      ["get_price_spread", {}],
      ["get_rental_yield", {}],
      ["get_offer_market", {}],
      ["get_flood_risk", {}],
      ["list_parcels_in_area", {}],
      ["list_developer_investments", {}],
    ];

    it.each(WITH_LOCATION)("%s: an empty or whitespace location is an input error, before any HTTP", async (tool, extra) => {
      for (const location of ["", "   "]) {
        const r = await call(tool, { ...extra, location });
        expect(r.isError, `${tool} location=${JSON.stringify(location)}`).toBe(true);
        expect(r.text).toContain("location is blank");
      }
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("lets a teryt carry the call: search_transactions and get_price_statistics answer", async () => {
      const search = await call("search_transactions", { location: "", teryt: "1465" });
      expect(search.isError).toBe(false);
      expect(search.text).not.toContain("location is blank");
      expect(fetchedUrls().some((u) => u.pathname === "/api/v1/transactions" && u.searchParams.get("teryt") === "1465")).toBe(true);

      mockFetch.mockClear();
      const stats = await call("get_price_statistics", { location: " ", teryt: "1465" });
      expect(stats.isError).toBe(false);
      expect(stats.text).toContain("Mokotów");
      expect(fetchedUrls().some((u) => u.pathname === "/api/v1/price-per-m2" && u.searchParams.get("teryt") === "1465")).toBe(true);
    });

    it.each(WITH_LOCATION.map(([tool]) => tool))("%s: a blank location beside a teryt is not an input error", async (tool) => {
      const r = await call(tool, { location: "", teryt: "1465" });
      expect(r.text).not.toContain("location is blank");
      expect(mockFetch).toHaveBeenCalled();
    });

    it("lets a point or a shape carry the call", async () => {
      const point = await call("search_transactions", { location: "", latitude: 50.06, longitude: 19.94 });
      expect(point.text).not.toContain("location is blank");
      expect(mockFetch).toHaveBeenCalled();

      mockFetch.mockClear();
      const shape = await call("get_price_spread", { location: "", polygon: SQUARE });
      expect(shape.text).not.toContain("location is blank");
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("lets a parcelId or a street carry the call: a blank location beside them is tolerated", async () => {
      const parcel = await call("search_transactions", { location: "", parcelId: "146518_8.0108.27" });
      expect(parcel.isError).toBe(false);
      expect(parcel.text).not.toContain("location is blank");
      expect(fetchedUrls().some((u) => u.pathname === "/api/v1/transactions" && u.searchParams.get("parcelId") === "146518_8.0108.27")).toBe(true);

      mockFetch.mockClear();
      const street = await call("search_transactions", { location: "", street: "Karmelicka" });
      expect(street.isError).toBe(false);
      expect(street.text).not.toContain("location is blank");
      expect(fetchedUrls().some((u) => u.pathname === "/api/v1/transactions" && u.searchParams.get("street") === "Karmelicka")).toBe(true);
    });

    it("still refuses a blank location when nothing else names the area", async () => {
      for (const extra of [{}, { buildingNumber: "12A" }, { parcelId: " ", street: "  " }]) {
        const r = await call("search_transactions", { location: "", ...extra });
        expect(r.isError, JSON.stringify(extra)).toBe(true);
        expect(r.text).toContain("location is blank");
      }
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("list_parcels_in_area: a whitespace location beside a teryt is not sent to the server", async () => {
      const r = await call("list_parcels_in_area", { location: "   ", teryt: "1465" });
      expect(r.text).not.toContain("location is blank");
      const parcelCalls = fetchedUrls().filter((u) => u.pathname === "/api/v1/parcels");
      expect(parcelCalls).toHaveLength(1);
      expect(parcelCalls[0]!.searchParams.get("teryt")).toBe("1465");
      expect(parcelCalls[0]!.searchParams.has("location")).toBe(false);
    });

    it("search_transactions: a whitespace location beside a parcelId or a polygon never reaches the API", async () => {
      await call("search_transactions", { location: "  ", parcelId: "146518_8.0108.27" });
      const rows = fetchedUrls().filter((u) => u.pathname === "/api/v1/transactions");
      expect(rows).toHaveLength(1);
      expect(rows[0]!.searchParams.get("parcelId")).toBe("146518_8.0108.27");
      expect(rows[0]!.searchParams.has("district")).toBe(false);

      mockFetch.mockClear();
      await call("search_transactions", { location: "  ", polygon: SQUARE });
      const post = mockFetch.mock.calls.find((c) => new URL(String(c[0])).pathname === "/api/v1/transactions/spatial");
      expect(post).toBeDefined();
      expect(Object.keys(JSON.parse(String((post![1] as { body: string }).body)))).not.toContain("district");
    });

    it.each(["get_price_spread", "get_offer_market"])("%s: a whitespace location beside a teryt is dropped", async (tool) => {
      await call(tool, { location: "  ", teryt: "1465" });
      expect(mockFetch).toHaveBeenCalledTimes(1);
      const url = fetchedUrls()[0]!;
      expect(url.searchParams.get("teryt")).toBe("1465");
      expect(url.searchParams.has("location")).toBe(false);
    });

    it("sends a padded place name trimmed, in every route that carries it", async () => {
      await call("search_transactions", { location: " Mokotów " });
      expect(fetchedUrls().find((u) => u.pathname === "/api/v1/transactions")!.searchParams.get("district")).toBe("Mokotów");

      mockFetch.mockClear();
      await call("search_transactions", { location: " Mokotów ", polygon: SQUARE });
      const post = mockFetch.mock.calls.find((c) => new URL(String(c[0])).pathname === "/api/v1/transactions/spatial");
      expect(JSON.parse(String((post![1] as { body: string }).body)).district).toBe("Mokotów");

      for (const tool of ["get_price_spread", "get_offer_market"]) {
        mockFetch.mockClear();
        await call(tool, { location: " Mokotów " });
        expect(fetchedUrls()[0]!.searchParams.get("location"), tool).toBe("Mokotów");
      }
    });

    it("keeps a blank value of a non-place key as given: parcelId stays a filter", async () => {
      await call("search_transactions", { location: "Kraków", parcelId: "  " });
      const rows = fetchedUrls().find((u) => u.pathname === "/api/v1/transactions")!;
      expect(rows.searchParams.get("parcelId")).toBe("  ");
    });

    it("leaves an omitted location as it was", async () => {
      const all = await call("search_transactions", {});
      expect(all.isError).toBe(false);
      expect(mockFetch).toHaveBeenCalled();

      mockFetch.mockClear();
      const prompt = await call("get_rental_yield", {});
      expect(prompt.isError).toBe(false);
      expect(prompt.text).toContain("Provide a location");
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("helper: only an explicit blank string without another locator is refused", () => {
      expect(blankLocationError(undefined)).toBeNull();
      expect(blankLocationError("Warszawa")).toBeNull();
      expect(blankLocationError("")).toContain("location is blank");
      expect(blankLocationError(" \t")).toContain("location is blank");
      expect(blankLocationError("", "1465")).toBeNull();
      expect(blankLocationError("", " ", undefined)).toContain("location is blank");
      expect(blankLocationError("", undefined, SQUARE)).toBeNull();
    });
  });
});
