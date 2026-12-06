// Captured stats, locations and compare answers (fixtures/stats-contract) through the real client and the tools,
// and checked against specs pinned to the api-client types. Red = a type, a spec or a fixture is out of date.
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  CompareResponse, DistrictCoverageResponse, HistogramBin, LocationItem, LocationSearchItem, PricePerM2Row,
  StatsResponse,
} from "../api-client.js";
import { formatArea, formatNumber, formatPLN } from "../formatters.js";
import { checkSpec } from "./contract/shapeSpec.js";
import {
  COMPARE_ENTRY_SPEC,
  DISTRICT_COVERAGE_RESPONSE_SPEC,
  HISTOGRAM_BIN_SPEC,
  LOCATION_ITEM_SPEC,
  LOCATION_SEARCH_ITEM_SPEC,
  PRICE_PER_M2_ROW_SPEC,
  STATS_RESPONSE_SPEC,
} from "./contract/statsSpec.js";

const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }));
vi.mock("undici", async (importOriginal) => ({ ...(await importOriginal<typeof import("undici")>()), fetch: mockFetch }));

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "stats-contract");
const FIXTURE_FILES = [
  "districts-coverage.json",
  "districts-search.json",
  "locations-counties.json",
  "locations-municipalities.json",
  "locations-precincts.json",
  "locations-search-empty.json",
  "locations-search.json",
  "price-per-m2-county-dated.json",
  "price-per-m2-county.json",
  "stats-overview.json",
  "stats-price-histogram-county.json",
  "transactions-summary-compare.json",
];
const STATS = "/api/v1/stats";
const PRICE_PER_M2 = "/api/v1/price-per-m2";
const HISTOGRAM = "/api/v1/stats/price-histogram";
const LOCATIONS_BROWSE = "/api/v1/locations?parent";
const LOCATIONS_SEARCH = "/api/v1/locations?search";
const DISTRICTS = "/api/v1/districts";
const COVERAGE = "/api/v1/districts/coverage";
const COMPARE = "/api/v1/transactions/summary/compare";

const load = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURE_DIR, `${name}.json`), "utf-8")) as T;

// /locations answers both modes on one path, so its key carries the mode parameter.
function serve(routes: Record<string, string>): void {
  mockFetch.mockImplementation((url: string) => {
    const u = new URL(url);
    const mode = ["search", "parent"].find((k) => u.searchParams.has(k));
    const key = u.pathname === "/api/v1/locations" && mode ? `${u.pathname}?${mode}` : u.pathname;
    const name = routes[key];
    if (!name) return Promise.reject(new Error(`unexpected request to ${key}`));
    return Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: () => Promise.resolve(load(name)) });
  });
}

let client: Client;

beforeAll(async () => {
  const { createMcpServer } = await import("../index.js");
  const server = createMcpServer("test-api-key");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: "stats-contract-client", version: "1.0.0" });
  await client.connect(clientTransport);
});

beforeEach(() => {
  mockFetch.mockReset();
});

async function call(tool: string, args: Record<string, unknown>): Promise<string> {
  const result = await client.callTool({ name: tool, arguments: args });
  const text = (result.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "";
  expect(result.isError, text).toBeFalsy();
  expect(text).not.toMatch(/NaN|undefined|\[object/);
  return text;
}

const violationsOf = (spec: object, values: unknown[]): string[] => [...new Set(values.flatMap((v) => checkSpec(spec, v)))].sort();

interface SpecNode {
  object?: Record<string, SpecNode>;
  items?: SpecNode;
}

// checkSpec ignores extra keys, so a field the API sends and the type lacks needs its own listing.
function extraKeys(spec: Record<string, SpecNode>, value: unknown, path: string, out: Set<string>): void {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const node = spec[key];
    if (!node) {
      out.add(`${path}.${key}`);
      continue;
    }
    walk(node, child, `${path}.${key}`, out);
  }
}
function walk(node: SpecNode, value: unknown, path: string, out: Set<string>): void {
  if (Array.isArray(value) && node.items) for (const el of value) walk(node.items, el, `${path}[]`, out);
  else if (node.object) extraKeys(node.object, value, path, out);
}
function extrasOf(spec: object, value: unknown, path = "$"): string[] {
  const out = new Set<string>();
  if (Array.isArray(value)) walk({ items: { object: spec as Record<string, SpecNode> } }, value, path, out);
  else extraKeys(spec as Record<string, SpecNode>, value, path, out);
  return [...out].sort();
}

// Every key the API sends has a place in the types; a key listed here is a new drift to type or to accept.
const KNOWN_EXTRAS: Record<string, string[]> = {};
const extrasFor = (name: string): string[] => KNOWN_EXTRAS[name] ?? [];

describe("captured answers", () => {
  it("the fixture directory holds exactly the twelve captured files", () => {
    expect(readdirSync(FIXTURE_DIR).sort()).toEqual(FIXTURE_FILES);
  });

  it("stats-overview: matches the spec, with no unlisted extra key", () => {
    const body = load<StatsResponse>("stats-overview");
    expect(body.byDistrict.length).toBeGreaterThan(0);
    expect(body.counts.transactions).toBeGreaterThan(0);
    expect(checkSpec(STATS_RESPONSE_SPEC, body)).toEqual([]);
    expect(extrasOf(STATS_RESPONSE_SPEC, body)).toEqual(extrasFor("stats-overview"));
    // Optional in the type for an older API, so the spec alone would let it go missing.
    expect(body.prices).toHaveProperty("calculation");
  });

  it.each(["price-per-m2-county", "price-per-m2-county-dated"])("%s: every row matches the spec", (name) => {
    const rows = load<PricePerM2Row[]>(name);
    expect(rows.length).toBeGreaterThan(0);
    expect(violationsOf(PRICE_PER_M2_ROW_SPEC, rows)).toEqual([]);
    expect(extrasOf(PRICE_PER_M2_ROW_SPEC, rows)).toEqual(extrasFor(name));
  });

  it("price-per-m2-county-dated: a date range brings the actual span on every row", () => {
    for (const r of load<PricePerM2Row[]>("price-per-m2-county-dated")) {
      expect(r.min_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.max_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("stats-price-histogram-county: every bin matches the spec and the bounds are decimal strings", () => {
    const bins = load<HistogramBin[]>("stats-price-histogram-county");
    expect(bins.length).toBeGreaterThan(0);
    expect(violationsOf(HISTOGRAM_BIN_SPEC, bins)).toEqual([]);
    expect(extrasOf(HISTOGRAM_BIN_SPEC, bins)).toEqual(extrasFor("stats-price-histogram-county"));
    for (const b of bins) {
      expect(b.range_min).toMatch(/^\d+$/);
      expect(b.range_max).toMatch(/^\d+$/);
      expect(Number(b.range_max)).toBeGreaterThan(Number(b.range_min));
    }
  });

  it.each(["locations-counties", "locations-municipalities", "locations-precincts"])("%s: every row matches the spec", (name) => {
    const rows = load<LocationItem[]>(name);
    expect(rows.length).toBeGreaterThan(0);
    expect(violationsOf(LOCATION_ITEM_SPEC, rows)).toEqual([]);
    expect(extrasOf(LOCATION_ITEM_SPEC, rows)).toEqual(extrasFor(name));
  });

  it("locations-search: every row matches the spec", () => {
    const rows = load<LocationSearchItem[]>("locations-search");
    expect(rows.length).toBeGreaterThan(0);
    expect(violationsOf(LOCATION_SEARCH_ITEM_SPEC, rows)).toEqual([]);
    expect(extrasOf(LOCATION_SEARCH_ITEM_SPEC, rows)).toEqual(extrasFor("locations-search"));
  });

  it("locations-search-empty: no match is an empty list", () => {
    expect(load("locations-search-empty")).toEqual([]);
  });

  it("districts-search: a bare list of names", () => {
    const names = load<unknown[]>("districts-search");
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) expect(typeof n).toBe("string");
  });

  it("districts-coverage: matches the spec, gmina both set and null", () => {
    const body = load<DistrictCoverageResponse>("districts-coverage");
    expect(body.data.length).toBeGreaterThan(0);
    expect(checkSpec(DISTRICT_COVERAGE_RESPONSE_SPEC, body)).toEqual([]);
    expect(extrasOf(DISTRICT_COVERAGE_RESPONSE_SPEC, body)).toEqual(extrasFor("districts-coverage"));
    expect(body.data.some((d) => d.gmina === null)).toBe(true);
    expect(body.data.some((d) => d.gmina != null)).toBe(true);
  });

  it("transactions-summary-compare: every entry matches the spec, one median numeric and one suppressed", () => {
    const entries = Object.values(load<CompareResponse>("transactions-summary-compare"));
    expect(entries.length).toBeGreaterThan(1);
    expect(violationsOf(COMPARE_ENTRY_SPEC, entries)).toEqual([]);
    expect(extrasOf(COMPARE_ENTRY_SPEC, entries)).toEqual(extrasFor("transactions-summary-compare"));
    expect(entries.some((e) => typeof e.median_price_m2 === "number")).toBe(true);
    expect(entries.some((e) => e.median_price_m2 === null)).toBe(true);
    for (const e of entries) expect(e).toHaveProperty("calculation");
    // Both captured districts sit below the sample threshold; the suppressed median is flagged.
    expect(entries.find((e) => e.median_price_m2 === null)?.calculation?.low_sample).toBe(true);
  });
});

describe("market tools", () => {
  it("get_market_overview: counts, median, period and top locations reach the output", async () => {
    serve({ [STATS]: "stats-overview" });
    const text = await call("get_market_overview", {});
    const body = load<StatsResponse>("stats-overview");
    expect(text).toContain(`Total transactions: ${formatNumber(body.counts.transactions)}`);
    expect(text).toContain(`Data range: ${body.dateRange.min_date} – ${body.dateRange.max_date}`);
    expect(text).toContain(`Average: ${formatPLN(body.prices.avg_price)} | Median: ${formatPLN(body.prices.median_price)}`);
    for (const t of [...body.byPropertyType, ...body.byMarketType]) expect(text).toContain(`: ${formatNumber(t.total)} (`);
    body.byDistrict.slice(0, 10).forEach((d, i) => {
      expect(text).toContain(`${i + 1}. ${d.district} — ${formatNumber(d.transaction_count)} transactions`);
    });
  });

  it.each([
    ["price-per-m2-county-dated", { teryt: "9967", period: "all" }],
    ["price-per-m2-county", { teryt: "9967", dateFrom: "2024-01-01", dateTo: "2025-12-31" }],
  ])("get_price_statistics %s: every row with its median and count reaches the output", async (name, args) => {
    serve({ [PRICE_PER_M2]: name });
    const text = await call("get_price_statistics", args);
    const rows = load<PricePerM2Row[]>(name);
    expect(text).toContain("Price statistics for TERYT 9967");
    for (const r of rows) {
      expect(text).toContain(`${r.district} | ${formatPLN(r.median_price_m2)} | ${formatPLN(r.avg_price_m2)} | ${formatNumber(r.count)}`);
    }
    // Full history has no requested start, so the line falls back to the earliest span the API reported.
    const from = "dateFrom" in args ? args.dateFrom : rows.map((r) => r.min_date!).sort()[0];
    expect(text).toContain(`Period: ${from} to `);
  });

  it("get_price_distribution: every bin with its bounds and count reaches the output", async () => {
    serve({ [HISTOGRAM]: "stats-price-histogram-county" });
    const text = await call("get_price_distribution", { teryt: "9967" });
    const lines = text.split("\n");
    for (const b of load<HistogramBin[]>("stats-price-histogram-county")) {
      const bounds = `${formatPLN(Number(b.range_min))} - ${formatPLN(Number(b.range_max))}`;
      const line = lines.find((l) => l.includes(bounds));
      expect(line, bounds).toBeDefined();
      expect(line).toMatch(new RegExp(` ${formatNumber(b.count)}$`));
    }
    expect(text).toContain("Scope: teryt 9967");
  });
});

describe("list_locations", () => {
  it.each([
    ["99", "locations-counties"],
    ["9967", "locations-municipalities"],
    ["996707", "locations-precincts"],
  ])("parent=%s: every unit with its code and name reaches the output", async (parent, name) => {
    serve({ [LOCATIONS_BROWSE]: name });
    const text = await call("list_locations", { parent });
    const rows = load<LocationItem[]>(name);
    expect(text).toContain(`Found ${rows.length} `);
    for (const r of rows) expect(text).toContain(`  ${r.code} - ${r.name}${r.typeName ? ` (${r.typeName})` : ""}`);
  });

  it("search: every unit, its code and the coverage of the RCN district reach the output", async () => {
    serve({ [DISTRICTS]: "districts-search", [LOCATIONS_SEARCH]: "locations-search", [COVERAGE]: "districts-coverage" });
    const text = await call("list_locations", { search: "Kontrakt" });
    for (const r of load<LocationSearchItem[]>("locations-search")) {
      expect(text).toContain(r.code);
      expect(text).toContain(r.name);
    }
    const cov = load<DistrictCoverageResponse>("districts-coverage").data.find((d) => d.name === "Kontraktowo")!;
    expect(text).toContain(
      `RCN label "Kontraktowo": ${formatNumber(cov.transactions)} transactions, ${cov.date_from!.slice(0, 7)}..${cov.date_to!.slice(0, 7)}`,
    );
    expect(text).toContain('search_transactions(location="Kontraktowo")');
    const calls = mockFetch.mock.calls.map(([url]) => new URL(url as string).pathname);
    expect(calls).toContain(COVERAGE);
  });

  it("search with no unit and no RCN name: the not-found reply", async () => {
    serve({ [DISTRICTS]: "districts-search", [LOCATIONS_SEARCH]: "locations-search-empty" });
    const text = await call("list_locations", { search: "Nieistniejace" });
    expect(text).toContain('No locations found matching "Nieistniejace"');
  });
});

describe("compare_locations", () => {
  it("every district with its median, area, count and dates reaches the output; a suppressed median is N/A", async () => {
    serve({ [COMPARE]: "transactions-summary-compare" });
    const text = await call("compare_locations", { districts: "Kontraktowo,Próbkowo Dolne", propertyType: "unit" });
    const body = load<CompareResponse>("transactions-summary-compare");
    const lines = text.split("\n");
    for (const [name, e] of Object.entries(body)) {
      const line = lines.find((l) => l.startsWith(name));
      expect(line, name).toBeDefined();
      expect(line).toContain(e.median_price_m2 === null ? "N/A" : formatPLN(e.median_price_m2));
      if (e.avg_area !== null) expect(line).toContain(formatArea(e.avg_area));
      expect(line).toContain(` ${formatNumber(e.total)} |`);
      expect(line).toContain(`${e.min_date} – ${e.max_date}`);
    }
  });
});
