import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import {
  AREA_REPORT_DISABLED_MESSAGE,
  AREA_REPORT_TIMEOUT_MS,
  areaReportInputError,
  formatAreaReport,
  formatAreaReportPending,
} from "../area-report.js";
import { SAMPLE_REPORT_ID, fullAreaReport, insufficientAreaReport } from "./fixtures/area-report-sample.js";
import { AREA_REPORT_SWITCH_MODE } from "./guard-tokens.js";

const { mockFetch, mockCaptureException } = vi.hoisted(() => ({ mockFetch: vi.fn(), mockCaptureException: vi.fn() }));
vi.mock("undici", () => ({ fetch: mockFetch }));
vi.mock("../sentry.js", () => ({
  Sentry: {
    withScope: (cb: (scope: { setUser: (u: unknown) => void }) => unknown) => cb({ setUser: () => undefined }),
    captureException: (...args: unknown[]) => mockCaptureException(...args),
  },
}));
vi.mock("../client-id.js", () => ({ getClientId: () => "test-client-uuid-1234" }));

const SQUARE = { type: "Polygon" as const, coordinates: [[[19.93, 50.06], [19.94, 50.06], [19.94, 50.07], [19.93, 50.07], [19.93, 50.06]]] };

function reply(status: number, body: unknown, headers: Record<string, string> = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (h: string) => Object.entries(headers).find(([k]) => k.toLowerCase() === h.toLowerCase())?.[1] ?? null },
    json: () => Promise.resolve(body),
  };
}

const delivered = (cost: number, balance: number) => ({ "X-Credits-Cost": String(cost), "X-Credits-Balance": String(balance) });

describe("get_area_report formatter", () => {
  it("renders the whole report within the size target, with the assumptions on one line", () => {
    const text = formatAreaReport(fullAreaReport());
    expect(text.length).toBeLessThanOrEqual(9000);
    const assumptions = text.split("\n").filter((l) => l.startsWith("Assumptions:"));
    expect(assumptions).toHaveLength(1);
    expect(assumptions[0]).toContain("compared with Kraków (county) (TERYT 1261)");
    expect(assumptions[0]).toContain("2024-11-14 to 2026-11-13");
    expect(assumptions[0]).toContain("held at least 180 days");
    expect(assumptions[0]).toContain("fast resale 30-180 days");
    expect(assumptions[0]).toContain("under 10 deeds or pairs is not published");
    expect(text).toContain("Area report from notarial-deed prices - 3.214 km² around 50.06, 19.94");
    expect(text).toContain("Coverage: full | Confidence: high | Data up to 2026-11-10 | reportId: " + SAMPLE_REPORT_ID);
  });

  it("shows the headline, prices by market, rooms and size, resale and fast resale", () => {
    const text = formatAreaReport(fullAreaReport());
    expect(text).toContain("median return +12.3% on 187 pairs");
    expect(text).toContain("  all: ");
    expect(text).toContain("  primary: ");
    expect(text).toContain("  1 room: all ");
    expect(text).toContain("  rooms unknown: ");
    expect(text).toContain("  45-55 m²: ");
    expect(text).toContain("  size unknown: ");
    expect(text).not.toContain("unknown m²");
    expect(text).toContain("180-365 days: ");
    expect(text).toContain("Fast resale (held 30-180 days)");
    expect(text).toContain("Deeds in the area: 2");
    expect(text).toContain("deeds used in the result: 187");
  });

  it("states the comparison with its direction, and why a card is not compared", () => {
    const text = formatAreaReport(fullAreaReport());
    expect(text).toContain("Area vs Kraków (county):");
    expect(text).toMatch(/Prices \(secondary market, median per m²\): area .* vs reference .* \(\+12\.1%\) - worse \(lower is better\)/);
    expect(text).toMatch(/Resale return: area \+12\.3% vs reference \+7\.1% \(\+5\.2 points\) - better \(higher is better\)/);
    expect(text).toContain("Fast resale return: not compared (too few deeds in the area)");
  });

  it("says a withheld figure is not published instead of printing a number", () => {
    const report = fullAreaReport();
    report.blocks!.resale.summary = { ...report.blocks!.resale.summary, n: 4, median_return_pct: null };
    report.headline = { ...report.headline!, median_return_pct: null, n: 4, unresolved_reason: "below_min_sample" };
    const text = formatAreaReport(report);
    expect(text).toContain("Headline: not published (under 10 resale pairs).");
    expect(text).toContain("not published (n=4, under 10 pairs)");
    expect(text).toContain("under 10 priced");
  });

  it("answers an insufficient-data report plainly, with no sections", () => {
    const text = formatAreaReport(insufficientAreaReport());
    expect(text).toContain("Too few market-price apartment deeds");
    expect(text).toContain("No tokens were charged.");
    expect(text).not.toContain("Prices per m²");
    expect(text).not.toContain("reportId");
  });

  it("builds the pending answer with the id and the wait", () => {
    const text = formatAreaReportPending({ report_id: SAMPLE_REPORT_ID, status: "pending", retry_after_seconds: 20 });
    expect(text).toContain(`get_area_report(reportId="${SAMPLE_REPORT_ID}") again in about 20 s`);
    expect(text).toContain("Nothing is charged until the report is delivered.");
    expect(formatAreaReportPending({ report_id: SAMPLE_REPORT_ID, status: "pending", retry_after_seconds: 0 })).toContain("again shortly");
  });
});

describe("get_area_report pre-flight", () => {
  it.each([
    [{ reportId: SAMPLE_REPORT_ID, polygon: SQUARE }, "either reportId or an area"],
    [{ reportId: SAMPLE_REPORT_ID, radiusKm: 1 }, "either reportId or an area"],
    [{ reportId: "ABC" }, "32 lowercase hex"],
    [{}, "Name the area"],
    [{ polygon: SQUARE, latitude: 50, longitude: 19, radiusKm: 1 }, "either polygon or latitude"],
    [{ latitude: 50, longitude: 19 }, "needs latitude, longitude and radiusKm together"],
    [{ latitude: 50, longitude: 19, radiusKm: 4 }, "more than 50 km²"],
    [{ polygon: { type: "Polygon" as const, coordinates: [SQUARE.coordinates[0]!, SQUARE.coordinates[0]!] } }, "holes"],
    [{ polygon: { type: "Polygon" as const, coordinates: [[[19.93, 50.06], [19.94, 50.06], [19.93, 50.06]]] } }, "at least 4 coordinates"],
    [{ polygon: { type: "Polygon" as const, coordinates: [[[19.93, 50.06], [19.94, 50.06], [19.94, 50.07], [19.93, 50.07]]] } }, "must be closed"],
  ])("refuses %j", (args, message) => {
    expect(areaReportInputError(args)).toContain(message);
  });

  it.each([
    [{ polygon: SQUARE }],
    [{ latitude: 50.06, longitude: 19.94, radiusKm: 3.9 }],
    [{ reportId: SAMPLE_REPORT_ID }],
  ])("lets %j through", (args) => {
    expect(areaReportInputError(args)).toBeNull();
  });
});

describe("get_area_report tool", () => {
  let client: Client;
  let prevFlag: string | undefined;

  beforeAll(async () => {
    prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
    const { createMcpServer } = await import("../index.js");
    const server = createMcpServer("cngrm_test_key");
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    client = new Client({ name: "area-report-test", version: "1.0.0" });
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
    const r = await client.callTool({ name: "get_area_report", arguments: args });
    return { text: (r.content as { text: string }[])[0]!.text, isError: r.isError === true };
  };
  // The call log line is the only place a failed call differs from an answered one.
  const loggedSuccess = async (args: Record<string, unknown>) => {
    const write = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    try {
      const out = await call(args);
      const line = write.mock.calls.map((c) => String(c[0])).find((l) => l.includes('"evt":"tool.call"'));
      return { ...out, success: (JSON.parse(line!) as { success: boolean }).success };
    } finally {
      write.mockRestore();
    }
  };
  const sentBody = () => JSON.parse((mockFetch.mock.calls[0]![1] as { body: string }).body) as Record<string, unknown>;

  it("is listed as not read-only with a title, and its description states the price", async () => {
    const tool = (await client.listTools()).tools.find((t) => t.name === "get_area_report")!;
    expect(tool.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false, openWorldHint: false });
    expect(tool.annotations?.title).toMatch(/^\[Beta\]/);
    expect(tool.description).toContain("Beta: may change or be withdrawn.");
    expect(tool.description).toContain("30 API tokens");
    expect(tool.description).toContain("temporarily unavailable");
  });

  it("posts a polygon, a circle or a reportId, and nothing else", async () => {
    mockFetch.mockResolvedValue(reply(202, { report_id: SAMPLE_REPORT_ID, status: "pending", retry_after_seconds: 20 }));
    await call({ polygon: SQUARE });
    expect(String(mockFetch.mock.calls[0]![0])).toContain("/api/v1/area-reports");
    expect((mockFetch.mock.calls[0]![1] as { method: string }).method).toBe("POST");
    expect(sentBody()).toEqual({ polygon: SQUARE });
    mockFetch.mockClear();
    await call({ latitude: 50.06, longitude: 19.94, radiusKm: 2 });
    expect(sentBody()).toEqual({ latitude: 50.06, longitude: 19.94, radiusKm: 2 });
    mockFetch.mockClear();
    await call({ reportId: SAMPLE_REPORT_ID });
    expect(sentBody()).toEqual({ reportId: SAMPLE_REPORT_ID });
    expect(AREA_REPORT_TIMEOUT_MS).toBe(40_000);
  });

  it("200: the report, then the real cost and balance from the headers", async () => {
    mockFetch.mockResolvedValueOnce(reply(200, fullAreaReport(), delivered(30, 70)));
    const { text, isError } = await call({ reportId: SAMPLE_REPORT_ID });
    expect(isError).toBe(false);
    expect(text).toContain("Area report from notarial-deed prices");
    expect(text).toContain("API tokens: 70 left (cost 30)");
  });

  it("200 again within 24 h: same report, cost 0 in the footer", async () => {
    mockFetch.mockResolvedValueOnce(reply(200, fullAreaReport(), delivered(0, 70)));
    const { text } = await call({ reportId: SAMPLE_REPORT_ID });
    expect(text).toContain("API tokens: 70 left (cost 0)");
  });

  it("200 insufficient_data: says so plainly, not an error, no footer", async () => {
    mockFetch.mockResolvedValueOnce(reply(200, insufficientAreaReport()));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(false);
    expect(text).toContain("nothing was computed");
    expect(text).toContain("No tokens were charged.");
    expect(text).not.toContain("API tokens:");
  });

  it("200 insufficient_data: no footer even when the balance headers are present", async () => {
    mockFetch.mockResolvedValueOnce(reply(200, insufficientAreaReport(), delivered(0, 100)));
    const { text } = await call({ polygon: SQUARE });
    expect(text).not.toContain("API tokens:");
  });

  it("202: tells the caller to come back with the reportId, no error, no footer", async () => {
    mockFetch.mockResolvedValueOnce(reply(202, { report_id: SAMPLE_REPORT_ID, status: "pending", retry_after_seconds: 20 }, { "Retry-After": "20" }));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(false);
    expect(text).toContain(`get_area_report(reportId="${SAMPLE_REPORT_ID}") again in about 20 s`);
    expect(text).not.toContain("API tokens:");
  });

  it("402 without currentBalance: names the price, charges nothing, says what to do", async () => {
    mockFetch.mockResolvedValueOnce(reply(402, { error: "Niewystarczające tokeny API", creditsRequired: 30, upgrade: "https://example.test/x" }));
    const { text, isError } = await call({ reportId: SAMPLE_REPORT_ID });
    expect(isError).toBe(true);
    expect(text).toContain("this call costs: 30");
    expect(text).not.toContain("balance: 0");
    expect(text).toContain("Nothing was charged and no report was delivered. After topping up, repeat the same call.");
  });

  it("402 trial_expired keeps the trial wording and gets no top-up hint", async () => {
    mockFetch.mockResolvedValueOnce(reply(402, { error: "trial_expired" }));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(true);
    expect(text).toContain("Your API trial has ended");
    expect(text).not.toContain("After topping up");
  });

  it("429 with a report already computing: points to that report", async () => {
    mockFetch.mockResolvedValueOnce(reply(429, { error: "Too Many Requests", code: "area_report_in_progress", report_id: SAMPLE_REPORT_ID, retry_after_seconds: 20 }, { "Retry-After": "20" }));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(true);
    expect(text).toContain("only one can run at a time");
    expect(text).toContain(`get_area_report(reportId="${SAMPLE_REPORT_ID}") in about 20 s`);
    expect(text).toContain("Nothing was charged.");
  });

  it("429 from a plain rate limit keeps the generic wording", async () => {
    mockFetch.mockResolvedValueOnce(reply(429, {}, { "Retry-After": "7" }));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(true);
    expect(text).toContain("Too many requests");
    expect(text).toContain("Retry in 7 seconds");
  });

  it("502 failed compute: remembered failure, when to retry, no charge", async () => {
    mockFetch.mockResolvedValueOnce(reply(502, { error: "Bad Gateway", code: "area_report_failed", reason: "error", report_id: SAMPLE_REPORT_ID, retry_after_seconds: 180 }, { "Retry-After": "180" }));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(true);
    expect(text).toContain("could not be computed");
    expect(text).toContain("Retry in about 180 s");
    expect(text).toContain(SAMPLE_REPORT_ID);
    expect(text).toContain("Nothing was charged.");
  });

  it("504 failed compute by time budget: suggests a smaller area", async () => {
    mockFetch.mockResolvedValueOnce(reply(504, { error: "Gateway Timeout", code: "area_report_failed", reason: "timeout", report_id: SAMPLE_REPORT_ID, retry_after_seconds: 300 }, { "Retry-After": "300" }));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(true);
    expect(text).toContain("did not fit its time budget");
    expect(text).toContain("smaller area");
    expect(text).toContain("retried in about 300 s");
  });

  it("504 from the query limit (no failure code): same advice", async () => {
    mockFetch.mockResolvedValueOnce(reply(504, { error: "Gateway Timeout", reason: "timeout", retry_after_seconds: 30 }, { "Retry-After": "30" }));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(true);
    expect(text).toContain("did not fit its time budget");
    expect(text).toContain("in about 30 s");
  });

  it("503 route switched off: a fixed sentence, no flag name, no body relayed", async () => {
    mockFetch.mockResolvedValueOnce(reply(503, { error: "Service Unavailable", message: "Raport obszaru przez API jest tymczasowo niedostępny.", mode: AREA_REPORT_SWITCH_MODE }));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(true);
    expect(text).toBe(AREA_REPORT_DISABLED_MESSAGE);
    expect(text).not.toContain(AREA_REPORT_SWITCH_MODE);
  });

  it("another 503 takes the normal error path", async () => {
    mockFetch.mockResolvedValueOnce(reply(503, { error: "Service Unavailable", message: "busy, try again", reason: "busy" }, { "Retry-After": "15" }));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(true);
    expect(text).toContain("temporarily unavailable");
    expect(text).not.toContain("Nothing was charged");
  });

  it("an unknown reportId (404) relays the fix", async () => {
    mockFetch.mockResolvedValueOnce(reply(404, { error: "no area with this reportId has been submitted; send the polygon or radius again", code: "unknown_report" }));
    const { text, isError } = await call({ reportId: SAMPLE_REPORT_ID });
    expect(isError).toBe(true);
    expect(text).toContain("send the polygon or radius again");
  });

  it("a client-side timeout says the report may still be computing", async () => {
    mockFetch.mockRejectedValueOnce(new DOMException("aborted", "AbortError"));
    const { text, isError } = await call({ polygon: SQUARE });
    expect(isError).toBe(true);
    expect(text).toContain("may still be computing");
    expect(text).not.toContain("add a location");
  });

  it("logs a failed compute and a client timeout as failed calls, with the same text and no prefix", async () => {
    mockFetch.mockResolvedValueOnce(reply(502, { error: "Bad Gateway", code: "area_report_failed", reason: "error", report_id: SAMPLE_REPORT_ID, retry_after_seconds: 180 }, { "Retry-After": "180" }));
    const failed = await loggedSuccess({ polygon: SQUARE });
    expect(failed.success).toBe(false);
    expect(failed.isError).toBe(true);
    expect(failed.text).toBe(`The report for this area could not be computed (reportId: ${SAMPLE_REPORT_ID}). Retry in about 180 s, or try a different area. Nothing was charged.`);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);

    mockCaptureException.mockReset();
    mockFetch.mockResolvedValueOnce(reply(504, { error: "Gateway Timeout", code: "area_report_failed", reason: "timeout", report_id: SAMPLE_REPORT_ID, retry_after_seconds: 300 }, { "Retry-After": "300" }));
    const slow = await loggedSuccess({ polygon: SQUARE });
    expect(slow.success).toBe(false);
    expect(slow.text.startsWith("The report for this area did not fit its time budget")).toBe(true);
    expect(mockCaptureException).toHaveBeenCalledTimes(1);

    mockCaptureException.mockReset();
    mockFetch.mockRejectedValueOnce(new DOMException("aborted", "AbortError"));
    const timeout = await loggedSuccess({ polygon: SQUARE });
    expect(timeout.success).toBe(false);
    expect(timeout.text.startsWith("The request did not finish in time.")).toBe(true);
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it("logs 402, 429 and the 503 route switched off as answered calls", async () => {
    mockFetch.mockResolvedValueOnce(reply(402, { error: "Niewystarczające tokeny API", creditsRequired: 30 }));
    expect((await loggedSuccess({ reportId: SAMPLE_REPORT_ID })).success).toBe(true);
    mockFetch.mockResolvedValueOnce(reply(429, { error: "Too Many Requests", code: "area_report_in_progress", report_id: SAMPLE_REPORT_ID, retry_after_seconds: 20 }, { "Retry-After": "20" }));
    expect((await loggedSuccess({ polygon: SQUARE })).success).toBe(true);
    mockFetch.mockResolvedValueOnce(reply(503, { error: "Service Unavailable", mode: AREA_REPORT_SWITCH_MODE }));
    const off = await loggedSuccess({ polygon: SQUARE });
    expect(off.success).toBe(true);
    expect(off.text).toBe(AREA_REPORT_DISABLED_MESSAGE);
    expect(mockCaptureException).not.toHaveBeenCalled();
  });

  it("refuses a bad call before any request", async () => {
    const { text, isError } = await call({ reportId: SAMPLE_REPORT_ID, polygon: SQUARE });
    expect(isError).toBe(true);
    expect(text).toContain("either reportId or an area");
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
