import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { formatPrimaryMarketInArea } from "../formatters.js";
import { findGuardToken } from "./guard-tokens.js";
import {
  fullPrimaryMarket, lockedPrimaryMarket, noDataPrimaryMarket, quietPrimaryMarket, scatteredPrimaryMarket,
} from "./fixtures/primary-market-sample.js";

const { mockFetch, mockCaptureException } = vi.hoisted(() => ({ mockFetch: vi.fn(), mockCaptureException: vi.fn() }));
vi.mock("undici", () => ({ fetch: mockFetch }));
vi.mock("../sentry.js", () => ({
  Sentry: {
    withScope: (cb: (scope: { setUser: (u: unknown) => void }) => unknown) => cb({ setUser: () => undefined }),
    captureException: (...args: unknown[]) => mockCaptureException(...args),
  },
}));
vi.mock("../client-id.js", () => ({ getClientId: () => "test-client-uuid-1234" }));

function reply(status: number, body: unknown, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (h: string) => Object.entries(headers).find(([k]) => k.toLowerCase() === h.toLowerCase())?.[1] ?? null },
    json: () => Promise.resolve(body),
  };
}
// Internal wording the public text must not use. Encoded like guard-tokens.ts: this file is public.
const MECHANISM_TERMS = ["cmVidWls", "Y29weQ==", "dGFibGU=", "bmlnaHRseQ==", "cmVmcmVzaA==", "c25hcHNob3Q=", "bWF0ZXJpYWxp", "cGVyaW9kaWM="]
  .map((v) => Buffer.from(v, "base64").toString("utf8"));
const findMechanismTerm = (text: string): string | null => {
  const lower = text.toLowerCase();
  return MECHANISM_TERMS.find((t) => lower.includes(t)) ?? null;
};

const charged = (cost: number, balance: number) => ({ "X-Credits-Cost": String(cost), "X-Credits-Balance": String(balance) });

describe("get_primary_market_in_area formatter", () => {
  it("prints both windows, the unmarked count, the denominator and the median with its sample", () => {
    const text = formatPrimaryMarketInArea(fullPrimaryMarket());
    expect(text).toContain("within 2 km of 52.0928, 21.0225");
    expect(text).toContain("current window 2025-12-02 to 2026-12-02 (12 months), previous window 2024-12-02 to 2025-12-01");
    expect(text).toContain("registered deeds, not units sold and not unsold supply");
    expect(text).toContain("current window: 64 deeds; previous window: 81 deeds");
    expect(text).toContain("under-counted next to the previous one");
    expect(text).toContain("no market mark in the current window (neither primary nor secondary in the register): 23");
    expect(text).toContain("whatever their market mark: 410.");
    expect(text).toContain("median 15,200 PLN/m² (52 priced deeds)");
  });

  it("lists projects with parcel id, streets, span, medians and distance to the nearest deed", () => {
    const text = formatPrimaryMarketInArea(fullPrimaryMarket());
    expect(text).toContain("1. parcel 146518_8.0108.27/3 (parcel no. 27/3) | streets: Sampleowa | building numbers: 1, 1A | 18 primary deeds, 2025-03-04 to 2026-01-20 | median 14,850 PLN/m² (17 priced deeds, low sample), median area 52.4 m² | ~420 m to the nearest deed");
    // A single date reads as "on", and a suppressed median says why it is missing.
    expect(text).toContain("12 primary deeds on 2026-02-10 | no median: only 3 priced deeds, too few for a median | ~1130 m to the nearest deed");
    expect(text).toContain("A development on several parcels appears as several projects");
    expect(text).toContain("not to the whole development");
    expect(text).toContain("Primary-market deeds not in a listed project: 34");
  });

  it("states freshness per county with a stale marker, and the as-of date", () => {
    const text = formatPrimaryMarketInArea(fullPrimaryMarket());
    expect(text).toContain("Freshness, newest unit deed on file per county (any unit kind): 1465: 2026-11-20; 1401: 2025-06-30 (stale: recent months are probably missing).");
    expect(text).toContain("Data current as of 2026-12-02.");
    expect(text).toMatch(/\nNote: Registered sales deeds from the price register/);
  });

  it("reads a zero denominator as no data for the area, not as no sales", () => {
    const text = formatPrimaryMarketInArea(noDataPrimaryMarket());
    expect(text).toContain("whatever their market mark: 0. We hold no residential-unit deed in this circle in either window; that does not prove nothing was sold.");
    expect(text).toContain("Try a longer `months`, a different centre point or a larger radiusKm (max 3).");
    expect(text).not.toContain("Primary market, current window");
    expect(text).not.toContain("Projects");
    expect(text).toContain("Freshness: unknown.");
    expect(text).toContain("not evidence of a quiet market");
  });

  it("says a quiet window is not a statement that nothing was sold", () => {
    const text = formatPrimaryMarketInArea(quietPrimaryMarket());
    expect(text).toContain("current window: 0 deeds; previous window: 5 deeds");
    expect(text).toContain("No primary-market deed in the current window. That is not a statement that nothing was sold");
    expect(text).toContain("no market mark in the current window (neither primary nor secondary in the register): 9");
    expect(text).toContain("no median: no deed with a usable price");
    expect(text).not.toContain("Primary-market deeds not in a listed project");
  });

  it("counts primary deeds that no parcel concentrates as other", () => {
    const text = formatPrimaryMarketInArea(scatteredPrimaryMarket());
    expect(text).toContain("No project is listed for the current window");
    expect(text).toContain("Primary-market deeds not in a listed project: 4 (deeds on parcels not listed as a project, deeds without a parcel).");
    expect(text).toContain("no median: only 4 priced deeds, too few for a median");
  });

  it("flags truncation and counts the surplus parcels as other", () => {
    const text = formatPrimaryMarketInArea({ ...fullPrimaryMarket(), truncated: true });
    expect(text).toContain("(2 listed, more parcels qualified: use a smaller radiusKm or move the centre point to see the rest)");
    expect(text).toContain("deeds without a parcel, parcels beyond those listed)");
  });

  it("derives known freshness from the rows when an older service sends no state", () => {
    const text = formatPrimaryMarketInArea({ ...fullPrimaryMarket(), freshness_state: null });
    expect(text).toContain("Freshness, newest unit deed on file per county");
  });

  it("treats unknown freshness as unknown even with a state of known and no rows", () => {
    const text = formatPrimaryMarketInArea({ ...fullPrimaryMarket(), freshness: [], freshness_state: "known" });
    expect(text).toContain("Freshness: unknown.");
  });

  it("answers a locked caller with an access message and no figures", () => {
    const text = formatPrimaryMarketInArea(lockedPrimaryMarket());
    expect(text).toContain("not entitled");
    expect(text).toContain("Nothing was charged.");
    expect(text).not.toMatch(/\d{2,} deeds/);
  });

  it("does not read an unreadable body as no sales", () => {
    const text = formatPrimaryMarketInArea({ ...fullPrimaryMarket(), window: null });
    expect(text).toContain("could not read");
    expect(text).not.toContain("0 deeds");
  });

  it("keeps free text from the register on one plain line and drops identifiers outside the code alphabet", () => {
    const body = fullPrimaryMarket();
    body.projects = [{
      ...body.projects[0]!,
      parcel_id: "1465 evil](http://x)",
      parcel_number: "[27](http://x)",
      streets: ["Ulica | **Zła**\nNowa"],
      building_numbers: ["<b>1</b>"],
    }];
    const text = formatPrimaryMarketInArea(body);
    expect(text).toContain("1. parcel (id not readable)");
    expect(text).not.toMatch(/\]\(|\*\*|<b>/);
    expect(text.split("\n").filter((l) => l.startsWith("1. ")).length).toBe(1);
  });
});

describe("get_primary_market_in_area tool", () => {
  let client: Client;
  let prevFlag: string | undefined;

  beforeAll(async () => {
    prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
    const { createMcpServer } = await import("../index.js");
    const server = createMcpServer("cngrm_test_key");
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    client = new Client({ name: "primary-market-test", version: "1.0.0" });
    await client.connect(ct);
  }, 30_000);

  afterAll(() => {
    if (prevFlag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prevFlag;
  });

  beforeEach(() => {
    mockFetch.mockReset();
    mockCaptureException.mockReset();
  });

  const call = async (args: Record<string, unknown>) => {
    const r = await client.callTool({ name: "get_primary_market_in_area", arguments: args });
    return { text: (r.content as { text: string }[])[0]!.text, isError: r.isError === true };
  };
  const requestedUrl = () => new URL(String(mockFetch.mock.calls[0]![0]));

  it("is listed read-only with a beta title; the first sentence carries the coverage qualifier and the switch-off caveat", async () => {
    const tool = (await client.listTools()).tools.find((t) => t.name === "get_primary_market_in_area")!;
    expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: false });
    expect(tool.annotations?.title).toMatch(/^\[Beta\]/);
    const first = (tool.description ?? "").split("\n")[0]!;
    expect(first).toContain("only deeds the register marked as primary market");
    expect(first).toContain("temporarily unavailable");
  });

  it("describes deeds rather than units, the unmarked count, the lag, the coordinates rule and the price", async () => {
    const tool = (await client.listTools()).tools.find((t) => t.name === "get_primary_market_in_area")!;
    const d = tool.description ?? "";
    expect(d).toContain("Counts are DEEDS");
    expect(d).toContain("not units sold and not unsold supply");
    expect(d).toContain("list_developer_investments");
    expect(d).toContain("counted separately");
    expect(d).toContain("0 deeds held in the circle = no data for the area, not no sales");
    expect(d).toContain("resolve_parcel");
    expect(d).toContain("never guess them");
    expect(d).toContain("5 API tokens per call, also for an empty result");
    expect(tool.inputSchema.required).toEqual(["lat", "lng"]);
  });

  it("sends the circle and the window to the versioned route and nothing else", async () => {
    mockFetch.mockResolvedValue(reply(200, fullPrimaryMarket(), charged(5, 95)));
    await call({ lat: 52.0928, lng: 21.0225, radiusKm: 1.5, months: 6 });
    const url = requestedUrl();
    expect(url.pathname).toBe("/api/v1/transactions/primary-projects");
    expect(Object.fromEntries(url.searchParams)).toEqual({ lat: "52.0928", lng: "21.0225", radiusKm: "1.5", months: "6" });
    mockFetch.mockClear();
    await call({ lat: 52.0928, lng: 21.0225 });
    expect(Object.fromEntries(requestedUrl().searchParams)).toEqual({ lat: "52.0928", lng: "21.0225" });
  });

  it("200: the answer, then the real cost and balance from the headers", async () => {
    mockFetch.mockResolvedValue(reply(200, fullPrimaryMarket(), charged(5, 95)));
    const { text, isError } = await call({ lat: 52.0928, lng: 21.0225 });
    expect(isError).toBe(false);
    expect(text).toContain("Primary-market sales deeds of residential units");
    expect(text).toContain("API tokens: 95 left (cost 5)");
  });

  it("an empty 200 is an answer that stays charged", async () => {
    mockFetch.mockResolvedValue(reply(200, noDataPrimaryMarket(), charged(5, 95)));
    const { text, isError } = await call({ lat: 52.0928, lng: 21.0225 });
    expect(isError).toBe(false);
    expect(text).toContain("that does not prove nothing was sold");
    expect(text).toContain("API tokens: 95 left (cost 5)");
  });

  it("a locked answer carries the access message and no charge", async () => {
    mockFetch.mockResolvedValue(reply(200, lockedPrimaryMarket(), charged(0, 100)));
    const { text, isError } = await call({ lat: 52.0928, lng: 21.0225 });
    expect(isError).toBe(false);
    expect(text).toContain("not entitled");
    expect(text).toContain("API tokens: 100 left (cost 0)");
  });

  it("503 area-disabled becomes a plain unavailable message without a reason, and is not reported", async () => {
    mockFetch.mockResolvedValue(reply(503, { error: "Service Unavailable", message: "internal wording", mode: "area-disabled" }));
    const { text, isError } = await call({ lat: 52.0928, lng: 21.0225 });
    expect(isError).toBe(true);
    expect(text).toContain("temporarily unavailable");
    expect(text).toContain("No credit was charged");
    expect(text).not.toMatch(/area-disabled|internal wording|switched off/i);
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it("504 asks for a smaller radius or fewer months, without reporting it", async () => {
    mockFetch.mockResolvedValue(reply(504, { error: "Gateway Timeout", message: "Query exceeded time limit." }));
    const { text, isError } = await call({ lat: 52.0928, lng: 21.0225, radiusKm: 3, months: 24 });
    expect(isError).toBe(true);
    expect(text).toContain("too large to answer in time");
    expect(text).toContain("smaller radiusKm or fewer months");
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it("reports any other 503 on the normal error path", async () => {
    mockFetch.mockResolvedValue(reply(503, { error: "Service unavailable", mode: "data-unavailable" }));
    const { text, isError } = await call({ lat: 52.0928, lng: 21.0225 });
    expect(isError).toBe(true);
    expect(text).not.toContain("No credit was charged");
    expect(mockCaptureException).toHaveBeenCalled();
  });

  it.each([
    [{ lat: 52.09, lng: 21.02, radiusKm: 4 }, "radiusKm must be between 0.1 and 3 km"],
    [{ lat: 52.09, lng: 21.02, radiusKm: 0.05 }, "radiusKm must be between 0.1 and 3 km"],
    [{ lat: 52.09, lng: 21.02, months: 2 }, "months must be a whole number between 3 and 24"],
    [{ lat: 52.09, lng: 21.02, months: 25 }, "months must be a whole number between 3 and 24"],
    [{ lat: 52.09, lng: 21.02, months: 6.5 }, "months must be a whole number between 3 and 24"],
  ])("refuses %j before any request", async (args, message) => {
    const { text, isError } = await call(args);
    expect(isError).toBe(true);
    expect(text).toContain(message);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("refuses a centre outside Poland and a missing coordinate before any request", async () => {
    expect((await call({ lat: 40, lng: 21 })).isError).toBe(true);
    expect((await call({ lat: 52 })).isError).toBe(true);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("no internal wording in the description or any text the tool renders", async () => {
    const tool = (await client.listTools()).tools.find((t) => t.name === "get_primary_market_in_area")!;
    const texts = [JSON.stringify(tool)];
    for (const body of [fullPrimaryMarket(), noDataPrimaryMarket(), quietPrimaryMarket(), scatteredPrimaryMarket(), lockedPrimaryMarket()]) {
      mockFetch.mockResolvedValueOnce(reply(200, body, charged(5, 95)));
      texts.push((await call({ lat: 52.0928, lng: 21.0225 })).text);
    }
    mockFetch.mockResolvedValueOnce(reply(503, { mode: "area-disabled" }));
    texts.push((await call({ lat: 52.0928, lng: 21.0225 })).text);
    mockFetch.mockResolvedValueOnce(reply(504, { error: "Gateway Timeout" }));
    texts.push((await call({ lat: 52.0928, lng: 21.0225 })).text);
    // Text says what a figure is, not how it is computed.
    const thresholdWording = /\b(at least|fewer than|more than|below|under|rounded to|needs|from)\s+\d/i;
    for (const text of texts) {
      expect(findGuardToken(text)).toBeNull();
      expect(findMechanismTerm(text)).toBeNull();
      expect(text).not.toMatch(thresholdWording);
    }
  });
});
