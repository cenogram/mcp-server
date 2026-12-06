import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { oneLine, sanitizeInput } from "../sanitize-input.js";
import { oneLine as rowOneLine } from "../formatters/shared.js";
import { specificField, specificMessage } from "../error-messages.js";

// Real SDK in memory, HTTP mocked at the transport: bodies a broken API could send reach the real client and formatters.
const mocks = vi.hoisted(() => ({ fetch: vi.fn(), captureException: vi.fn() }));
vi.mock("undici", () => ({ fetch: mocks.fetch }));
vi.mock("../sentry.js", () => ({
  Sentry: {
    withScope: (cb: (scope: { setUser: (u: unknown) => void }) => unknown) => cb({ setUser: () => undefined }),
    captureException: (...args: unknown[]) => mocks.captureException(...args),
  },
}));
vi.mock("../client-id.js", () => ({ getClientId: () => "test-client-uuid-1234" }));

function reply(status: number, body: unknown) {
  return { ok: status >= 200 && status < 300, status, headers: { get: () => null }, json: () => Promise.resolve(body) };
}

// A 200 whose body cannot be parsed: undici's json() rejects exactly like this.
function unparsable(message: string) {
  return { ok: true, status: 200, headers: { get: () => null }, json: () => Promise.reject(new SyntaxError(message)) };
}

const EMPTY_ROWS = { data: [], pagination: { page: 1, limit: 20, total: 0, pages: 0 } };
const EMPTY_SUMMARY = { median_price_m2: null, avg_area: null, min_date: null, max_date: null, total: 0 };
const PRICE_ROWS = [{ district: "Mokotów", avg_price_m2: 16000, median_price_m2: 15200, count: 5000 }];
const BIELSKI = [
  { code: "2003", name: "bielski", typeName: "powiat", level: "county", parent_name: "podlaskie", match: "exact" },
  { code: "2402", name: "bielski", typeName: "powiat", level: "county", parent_name: "śląskie", match: "exact" },
  { code: "240201", name: "Bielsko-Biała", typeName: "gmina miejska", level: "municipality", parent_name: "Bielsko-Biała", match: "prefix" },
];
const FLOOD_OK = {
  location: { name: "Wieliczka", teryt: "1213", location_type: "county" },
  metric: "flood_exposure_share",
  result: { flood_share_pct: null, by_severity: { low: null, medium: null, high: null } },
  inputs: { assessed_sample_n: null, window: "all_time" },
  quality: { coverage: "suppressed", confidence: "low", as_of: null, stale: false, notes: [] },
};
const OFFER_OK = {
  location: { name: "Kraków", teryt: "1261", location_type: "city" },
  metric: "asking_prices",
  currency: "PLN",
  segment: { market_type: "all", property_type: "apartment", area_bucket: "all" },
  sale: { basis: "asking", as_of: null, sample_n: null, coverage: "suppressed", reason: "too_few_offers", asking_sale_per_m2: null, asking_sale_total: null },
  rent: { basis: "asking", as_of: null, sample_n: null, coverage: "suppressed", reason: "too_few_offers", asking_rent_monthly_per_m2: null, asking_rent_monthly_total: null },
  trend: null,
  quality: { coverage: "suppressed", confidence: "low", notes: [] },
};

type Handler = (url: URL) => unknown;
let handler: Handler;
const fetchedUrls = () => mocks.fetch.mock.calls.map((c) => new URL(String(c[0])));
const lookups = () => fetchedUrls().filter((u) => u.pathname === "/api/v1/locations" && u.searchParams.has("search"));

describe("response resilience", () => {
  let client: Client;
  let prevFlag: string | undefined;

  beforeAll(async () => {
    prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
    const { createMcpServer } = await import("../index.js");
    const server = createMcpServer("cngrm_test_key");
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    client = new Client({ name: "response-resilience-test", version: "1.0.0" });
    await client.connect(ct);
  }, 30_000);

  afterAll(() => {
    if (prevFlag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prevFlag;
  });

  beforeEach(() => {
    mocks.fetch.mockReset();
    mocks.captureException.mockReset();
    handler = () => reply(200, {});
    mocks.fetch.mockImplementation((url: unknown) => Promise.resolve(handler(new URL(String(url)))));
  });

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args });
    return { text: (r.content as { text: string }[])[0]!.text, isError: r.isError === true };
  };

  describe("a 200 that is not the JSON the formatter reads", () => {
    const CALLS: Array<[string, Record<string, unknown>]> = [
      ["get_flood_risk", { location: "Wieliczka" }],
      ["get_offer_market", { location: "Kraków" }],
      ["search_transactions", { location: "Mokotów" }],
      ["get_price_statistics", { location: "Mokotów" }],
      ["list_locations", { parent: "14" }],
    ];

    it.each(CALLS)("%s: an empty body answers in words, not 'Unexpected end of JSON input'", async (tool, args) => {
      handler = () => unparsable("Unexpected end of JSON input");
      const out = await call(tool, args);
      expect(out.isError).toBe(true);
      expect(out.text).toBe("Error: Unexpected response from the Cenogram API (the body is not valid JSON). Try again shortly.");
    });

    it.each(CALLS)("%s: an HTML page answers in words, not a parser message", async (tool, args) => {
      handler = () => unparsable("Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON");
      const out = await call(tool, args);
      expect(out.isError).toBe(true);
      expect(out.text).toContain("Unexpected response from the Cenogram API (the body is not valid JSON)");
      expect(out.text).not.toContain("DOCTYPE");
    });

    it.each(CALLS)("%s: a JSON null answers in words, not a TypeError", async (tool, args) => {
      handler = () => reply(200, null);
      const out = await call(tool, args);
      expect(out.isError).toBe(true);
      expect(out.text).toBe("Error: Unexpected response from the Cenogram API (the body holds no data). Try again shortly.");
    });

    it.each([
      ["get_flood_risk", { location: "Wieliczka" }, "missing location"],
      ["get_offer_market", { location: "Kraków" }, "missing location"],
      ["search_transactions", { location: "Mokotów" }, "missing data"],
      ["get_price_statistics", { location: "Mokotów" }, "expected a list of price rows"],
      ["list_locations", { parent: "14" }, "expected a list of locations"],
    ] as Array<[string, Record<string, unknown>, string]>)("%s: a body without its container names what is missing", async (tool, args, missing) => {
      handler = () => reply(200, {});
      const out = await call(tool, args);
      expect(out.isError).toBe(true);
      expect(out.text).toBe(`Error: Unexpected response from the Cenogram API (${missing}). Try again shortly.`);
    });

    it("still reports the fault, since a broken body is not an expected API answer", async () => {
      handler = () => unparsable("Unexpected end of JSON input");
      await call("get_flood_risk", { location: "Wieliczka" });
      expect(mocks.captureException).toHaveBeenCalledTimes(1);
      const [error, context] = mocks.captureException.mock.calls[0]!;
      expect((error as Error).name).toBe("ApiShapeError");
      expect(((error as Error).cause as Error).message).toBe("Unexpected end of JSON input");
      expect(context).toMatchObject({ tags: { tool: "get_flood_risk" } });
    });

    it("keeps a timeout that fires while the body streams a timeout, not a malformed body", async () => {
      handler = () => ({
        ok: true, status: 200, headers: { get: () => null },
        json: () => Promise.reject(new DOMException("The operation was aborted", "AbortError")),
      });
      const out = await call("get_flood_risk", { location: "Wieliczka" });
      expect(out.text).toContain("did not answer within");
      expect(out.text).not.toContain("not valid JSON");
    });

    it("renders nullable fields as unknown instead of a false error", async () => {
      handler = (url) => (url.pathname.includes("flood-risk") ? reply(200, FLOOD_OK) : reply(200, OFFER_OK));
      const flood = await call("get_flood_risk", { location: "Wieliczka" });
      expect(flood.isError).toBe(false);
      expect(flood.text).toContain("Share: N/A (coverage: suppressed)");
      expect(flood.text).toContain("Assessed transactions: N/A");

      handler = () => reply(200, OFFER_OK);
      const offer = await call("get_offer_market", { location: "Kraków" });
      expect(offer.isError).toBe(false);
      expect(offer.text).toContain("Not published: too_few_offers.");
      expect(mocks.captureException).not.toHaveBeenCalled();
    });

    it("answers an area lookup without a place name from its centroid", async () => {
      handler = () => reply(200, {
        ...OFFER_OK,
        location: { area_km2: 3.1, centroid: { latitude: 50.06, longitude: 19.94 } },
      });
      const out = await call("get_offer_market", { latitude: 50.06, longitude: 19.94, radiusKm: 1 });
      expect(out.isError).toBe(false);
      expect(out.text).toContain("3.1 km² around 50.06, 19.94");
    });
  });

  describe("a name no district carries", () => {
    const place = (url: URL): unknown => {
      if (url.pathname === "/api/v1/locations") return reply(200, BIELSKI);
      if (url.pathname.endsWith("/transactions/summary")) return reply(200, EMPTY_SUMMARY);
      if (url.pathname.endsWith("/transactions")) return reply(200, EMPTY_ROWS);
      if (url.pathname.endsWith("/price-per-m2")) return reply(200, PRICE_ROWS);
      if (url.pathname.endsWith("/districts")) return reply(200, ["Mokotów", "Wola"]);
      return reply(200, {});
    };

    it("search_transactions: lists the TERYT candidates with ready calls, after the empty answer", async () => {
      handler = place;
      const out = await call("search_transactions", { location: "bielski" });
      expect(out.isError).toBe(false);
      expect(out.text.startsWith("No transactions found matching the criteria.")).toBe(true);
      expect(out.text).toContain('"bielski" is not an RCN district name.');
      expect(out.text).toContain("Closest matches by name:");
      expect(out.text).toContain('2003 - bielski (powiat), podlaskie\n      search_transactions(teryt="2003")');
      expect(out.text).toContain('search_transactions(teryt="2402")');
      expect(lookups()).toHaveLength(1);
      expect(lookups()[0]!.searchParams.get("search")).toBe("bielski");
    });

    it.each([{ summaryOnly: true }, { groupBy: "year" }])("search_transactions %o: the aggregate replies get the same candidates", async (extra) => {
      handler = (url) => (url.pathname.endsWith("/transactions/summary")
        ? reply(200, { ...EMPTY_SUMMARY, by_year: [], by_year_period: { from: 2016, to: 2026 } })
        : place(url));
      const out = await call("search_transactions", { location: "bielski", ...extra });
      expect(out.text).toContain("Closest matches by name:");
      expect(out.text).toContain('search_transactions(teryt="2003")');
    });

    it("get_price_statistics: lists candidates a price call accepts, none for a gmina", async () => {
      handler = place;
      const out = await call("get_price_statistics", { location: "bielski" });
      expect(out.isError).toBe(false);
      expect(out.text).toContain('No price statistics found for "bielski".');
      expect(out.text).toContain("Closest matches by name:");
      expect(out.text).toContain('get_price_statistics(teryt="2003")');
      expect(out.text).toContain('get_price_statistics(teryt="2402")');
      expect(out.text).toContain("240201 - Bielsko-Biała (gmina miejska), Bielsko-Biała");
      expect(out.text).not.toContain('get_price_statistics(teryt="240201")');
      expect(lookups()).toHaveLength(1);
    });

    it("never re-runs the query with a guessed place", async () => {
      handler = place;
      await call("search_transactions", { location: "bielski" });
      const rowCalls = fetchedUrls().filter((u) => u.pathname === "/api/v1/transactions");
      expect(rowCalls).toHaveLength(1);
      expect(rowCalls[0]!.searchParams.get("district")).toBe("bielski");
      expect(rowCalls[0]!.searchParams.has("teryt")).toBe(false);
    });

    it("an empty page for a known district is no proof of a wrong name: no lookup, no candidates", async () => {
      handler = (url) => (url.pathname === "/api/v1/transactions"
        ? reply(200, { ...EMPTY_ROWS, suggestions: ["Mokotów"] })
        : place(url));
      const rows = await call("search_transactions", { location: "mokotow", minPrice: 99_000_000 });
      expect(rows.text).not.toContain("Closest matches");
      expect(lookups()).toHaveLength(0);

      handler = (url) => (url.pathname === "/api/v1/transactions"
        ? reply(200, { ...EMPTY_ROWS, suggestions: ["Mokotów"] })
        : place(url));
      const partial = await call("search_transactions", { location: "mokot", minPrice: 99_000_000 });
      expect(partial.text).not.toContain("Closest matches");
      expect(lookups()).toHaveLength(0);

      handler = (url) => (url.pathname.endsWith("/price-per-m2") ? reply(200, []) : place(url));
      const stats = await call("get_price_statistics", { location: "Mokotów" });
      expect(stats.text).toContain("No price statistics found");
      expect(stats.text).not.toContain("Closest matches");
      expect(lookups()).toHaveLength(0);
    });

    it("a city key and an explicit teryt are never looked up", async () => {
      handler = place;
      await call("search_transactions", { location: "Warszawa", minPrice: 99_000_000 });
      await call("search_transactions", { location: "bielski", teryt: "2003" });
      expect(lookups()).toHaveLength(0);
    });

    it("a lookup that fails leaves the reply as it was", async () => {
      handler = (url) => (url.pathname === "/api/v1/locations" ? unparsable("Unexpected end of JSON input") : place(url));
      const out = await call("search_transactions", { location: "bielski" });
      expect(out.isError).toBe(false);
      expect(out.text.startsWith("No transactions found matching the criteria.")).toBe(true);
      expect(out.text).not.toContain("Closest matches");
      expect(mocks.captureException).not.toHaveBeenCalled();
    });

    it("a name too short for the TERYT search is not sent to it", async () => {
      handler = place;
      const out = await call("search_transactions", { location: "!x" });
      expect(out.text).not.toContain("Closest matches");
      expect(lookups()).toHaveLength(0);
    });

    it("shows at most five candidates and points at the full list", async () => {
      const many = Array.from({ length: 7 }, (_, i) => ({ code: `20${10 + i}`, name: `bielski ${i}`, typeName: "powiat", level: "county", parent_name: "x" }));
      handler = (url) => (url.pathname === "/api/v1/locations" ? reply(200, many) : place(url));
      const out = await call("search_transactions", { location: "bielski" });
      expect(out.text).toContain("2014 - bielski 4");
      expect(out.text).not.toContain("2015 - bielski 5");
      expect(out.text).toContain('More matches may exist: list_locations(search="bielski")');
    });
  });

  describe("invisible and multi-line text in what is echoed", () => {
    it("sanitizeInput and oneLine drop zero-width and bidi characters instead of spacing them", () => {
      const dirty = "War\u200Bsz\u202Eawa\u2066";
      expect(sanitizeInput(dirty)).toBe("Warszawa");
      expect(oneLine(dirty)).toBe("Warszawa");
      expect(rowOneLine(dirty)).toBe("Warszawa");
      expect(oneLine("a\u200B b\n\n\tc\u0000d")).toBe("a b c d");
    });

    it("a name echoed by a reply carries neither the invisible characters nor a line break", async () => {
      handler = (url) => (url.pathname === "/api/v1/transactions" ? reply(200, { ...EMPTY_ROWS, suggestions: ["Wieliczka"] }) : reply(200, EMPTY_SUMMARY));
      const out = await call("search_transactions", { location: "Wiel\u200Bicz\u202Ekaa\nNew line" });
      expect(out.text).not.toMatch(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/);
      expect(out.text.split("\n").find((l) => l.includes("No location named"))).toContain('"Wieliczkaa New line"');
    });
  });

  describe("a multi-line sentence from the API", () => {
    it("specificMessage and specificField fold it into one line", () => {
      expect(specificMessage({ message: "Invalid dateFrom\n  use YYYY-MM-DD\r\nor omit it" })).toBe("Invalid dateFrom use YYYY-MM-DD or omit it");
      expect(specificMessage({ error: "Too\u200B many\ndistricts" })).toBe("Too many districts");
      expect(specificField("Pass the code\nas teryt=")).toBe("Pass the code as teryt=");
    });

    it("a 400 reaches the caller on one line", async () => {
      handler = () => reply(400, { error: "Bad Request", message: "dateFrom is not a date\nuse YYYY-MM-DD", hint: "Fix the range\nand retry" });
      const out = await call("search_transactions", { location: "Mokotów" });
      expect(out.isError).toBe(true);
      expect(out.text.trim().split("\n")).toHaveLength(1);
      expect(out.text).toContain("dateFrom is not a date use YYYY-MM-DD");
      expect(out.text).toContain("Fix the range and retry");
    });

    it("a 404 reaches the caller on one line", async () => {
      handler = () => reply(404, { error: "Unknown location: Foo\nbar" });
      const out = await call("get_flood_risk", { location: "Foo" });
      expect(out.isError).toBe(true);
      expect(out.text.trim().split("\n").filter((l) => l.trim() !== "")[0]).toContain("Unknown location: Foo bar");
    });
  });
});
