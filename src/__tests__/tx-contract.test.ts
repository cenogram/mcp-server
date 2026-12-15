// Captured transactions answers (fixtures/tx-contract) through the real client and the search tools, and
// checked against specs pinned to the api-client types. Red = a type, a spec or a fixture is out of date.
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { formatArea, formatNumber, formatPLN } from "../formatters.js";
import { checkSpec } from "./contract/shapeSpec.js";
import type { Spec } from "./contract/shapeSpec.js";
import {
  SPATIAL_RESPONSE_SPEC,
  TRANSACTIONS_RESPONSE_SPEC,
  TRANSACTIONS_SUMMARY_SPEC,
  YEAR_SERIES_SUMMARY_SPEC,
} from "./contract/transactionsSpec.js";

const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }));
vi.mock("undici", async (importOriginal) => ({ ...(await importOriginal<typeof import("undici")>()), fetch: mockFetch }));

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "tx-contract");
const FIXTURE_FILES = [
  "transactions-list-key-address-miss.json",
  "transactions-list-key-address.json",
  "transactions-list-key-empty.json",
  "transactions-list-key-undated.json",
  "transactions-list-key.json",
  "transactions-spatial-key.json",
  "transactions-summary-by-year.json",
  "transactions-summary-empty.json",
  "transactions-summary-plain.json",
  "transactions-summary-window.json",
];
const POLYGON = { type: "Polygon", coordinates: [[[19.4, 51.75], [19.5, 51.75], [19.5, 51.8], [19.4, 51.8], [19.4, 51.75]]] };

type Row = Record<string, unknown>;
const load = (name: string): unknown => JSON.parse(readFileSync(join(FIXTURE_DIR, `transactions-${name}.json`), "utf-8"));
const spatialRows = (name: string): Row[] => (load(name) as { features: { properties: Row }[] }).features.map((f) => f.properties);
const listRows = (name: string): Row[] => (load(name) as { data: Row[] }).data;
const num = (v: unknown): number | null => (v == null ? null : Number(v));

function serve(answers: { spatial?: string; list?: string; summary?: string }): void {
  mockFetch.mockImplementation((url: string) => {
    const path = new URL(url).pathname;
    const name = path === "/api/v1/transactions/spatial" ? answers.spatial
      : path === "/api/v1/transactions/summary" ? answers.summary
      : path === "/api/v1/transactions" ? answers.list
      : undefined;
    if (!name) return Promise.reject(new Error(`unexpected request to ${path}`));
    return Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: () => Promise.resolve(load(name)) });
  });
}

let client: Client;

beforeAll(async () => {
  const { createMcpServer } = await import("../index.js");
  const server = createMcpServer("test-api-key");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: "tx-contract-client", version: "1.0.0" });
  await client.connect(clientTransport);
});

beforeEach(() => {
  mockFetch.mockReset();
});

async function call(tool: string, args: Record<string, unknown>): Promise<string> {
  const result = await client.callTool({ name: tool, arguments: args });
  const text = (result.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "";
  expect(result.isError, text).toBeFalsy();
  return text;
}

// Numbered rows of a list reply, in the order the API sent them.
const rowChunks = (text: string): string[] => text.split(/\n(?=\d+\. )/).filter((c) => /^\d+\. /.test(c));

function expectRowsShown(rows: Row[], text: string): void {
  const chunks = rowChunks(text);
  expect(chunks).toHaveLength(rows.length);
  for (const [i, row] of rows.entries()) {
    const chunk = chunks[i]!;
    const price = num(row.price_gross);
    expect(chunk).toContain(`Price: ${price === null ? "N/A" : formatPLN(price)}`);
    const area = num(row.usable_area_m2 ?? row.parcel_area);
    if (area !== null) expect(chunk).toContain(formatArea(area));
    if (typeof row.transaction_date === "string") expect(chunk).toContain(row.transaction_date.slice(0, 10));
  }
  expect(text).not.toMatch(/NaN|undefined|\[object/);
}

describe("captured answers", () => {
  it("the fixture directory holds exactly the captured files", () => {
    expect(readdirSync(FIXTURE_DIR).sort()).toEqual(FIXTURE_FILES);
  });

  it("spatial-key: matches the spatial spec", () => {
    const body = load("spatial-key") as { features: unknown[] };
    expect(body.features.length).toBeGreaterThan(0);
    expect(checkSpec(SPATIAL_RESPONSE_SPEC, body)).toEqual([]);
  });

  it.each(["list-key", "list-key-address", "list-key-undated"])("%s: matches the list spec", (name) => {
    expect(listRows(name).length).toBeGreaterThan(0);
    expect(checkSpec(TRANSACTIONS_RESPONSE_SPEC, load(name))).toEqual([]);
  });

  it.each(["list-key-empty", "list-key-address-miss"])("%s: an empty page with hints matches the list spec", (name) => {
    expect(listRows(name)).toEqual([]);
    expect(checkSpec(TRANSACTIONS_RESPONSE_SPEC, load(name))).toEqual([]);
  });

  it.each(["summary-plain", "summary-window", "summary-empty"])("%s: matches the summary spec", (name) => {
    expect(checkSpec(TRANSACTIONS_SUMMARY_SPEC, load(name))).toEqual([]);
  });

  it("summary-by-year: matches the year-series spec", () => {
    const body = load("summary-by-year") as { by_year: unknown[] };
    expect(body.by_year.length).toBeGreaterThan(0);
    expect(checkSpec(YEAR_SERIES_SUMMARY_SPEC, body)).toEqual([]);
  });

  it("the fixtures still carry the wire forms the types describe", () => {
    const rows = [...spatialRows("spatial-key"), ...listRows("list-key")];
    // The spec also allows a JSON number for these, so a regression from the decimal string would pass it.
    for (const field of ["price_gross", "usable_area_m2", "price_per_m2", "parcel_area", "unit_price"]) {
      const strings = rows.map((r) => r[field]).filter((v) => typeof v === "string");
      expect(strings.length, `${field} carried as a string`).toBeGreaterThan(0);
      for (const v of strings) expect(v, field).toMatch(/^-?\d+(\.\d+)?$/);
    }
    expect(rows.some((r) => r.transaction_date === null)).toBe(true);
    expect(rows.some((r) => r.price_gross === null)).toBe(true);
    expect(rows.some((r) => r.area_basis === "oversized")).toBe(true);
  });
});

describe("polygon search", () => {
  it("search_transactions spatial-key: every row reaches the output", async () => {
    for (const format of ["compact", "full"]) {
      serve({ spatial: "spatial-key" });
      const text = await call("search_transactions", { polygon: POLYGON, limit: 50, format });
      expectRowsShown(spatialRows("spatial-key"), text);
    }
  });

  it("search_by_polygon spatial-key: every row reaches the output", async () => {
    for (const format of ["compact", "full"]) {
      serve({ spatial: "spatial-key" });
      const text = await call("search_by_polygon", { polygon: POLYGON, format });
      expectRowsShown(spatialRows("spatial-key"), text);
    }
  });

  it("an undated row does not break the full format of search_by_polygon", async () => {
    serve({ spatial: "spatial-key" });
    const text = await call("search_by_polygon", { polygon: POLYGON, format: "full" });
    expect(text).toContain("Date: not recorded");
    expect(text).not.toContain("Date: null");
  });

  it("the rows carry the parcel_id", async () => {
    serve({ spatial: "spatial-key" });
    expect(await call("search_by_polygon", { polygon: POLYGON })).toContain("parcel_id:");
  });
});

describe("rows and summary", () => {
  it.each([
    ["list-key", "summary-plain", {}],
    ["list-key", "summary-window", {}],
    ["list-key-address", "summary-plain", { street: "Example", buildingNumber: "1" }],
  ])("search_transactions %s with %s: every row and the median reach the output", async (list, summary, extra) => {
    for (const format of ["compact", "full"]) {
      serve({ list, summary });
      const text = await call("search_transactions", { teryt: "9967", limit: 50, format, ...extra });
      expectRowsShown(listRows(list), text);
      const body = load(summary) as { total: number; median_price_m2: number; median_price_m2_window?: number };
      expect(text).toContain(`Found ${formatNumber(body.total)} transactions`);
      expect(text).toContain(formatPLN(body.median_price_m2_window ?? body.median_price_m2));
    }
  });

  it.each(["summary-plain", "summary-window"])("summaryOnly %s: total, median, period and area reach the output", async (name) => {
    serve({ summary: name });
    const text = await call("search_transactions", { teryt: "9967", summaryOnly: true });
    const body = load(name) as { total: number; median_price_m2: number; median_price_m2_window?: number; min_date: string; max_date: string; avg_area: number };
    expect(text).toContain(`Total transactions: ${formatNumber(body.total)}`);
    expect(text).toContain(formatPLN(body.median_price_m2_window ?? body.median_price_m2));
    expect(text).toContain(`Period: ${body.min_date} – ${body.max_date}`);
    expect(text).toContain(`Avg area: ${formatArea(body.avg_area)}`);
  });

  it("groupBy=year: every year row reaches the output", async () => {
    serve({ summary: "summary-by-year" });
    const text = await call("search_transactions", { teryt: "9967", groupBy: "year" });
    const body = load("summary-by-year") as { by_year: { year: number; total: number; median_price_m2: number | null }[]; by_year_period: { from: string; to: string } };
    expect(text).toContain(`${body.by_year_period.from} – ${body.by_year_period.to}`);
    for (const r of body.by_year) {
      const line = text.split("\n").find((l) => l.startsWith(String(r.year)));
      expect(line, `row for ${r.year}`).toBeDefined();
      if (r.median_price_m2 !== null) expect(line).toContain(formatPLN(r.median_price_m2));
      if (r.total > 0) expect(line).toContain(`| ${formatNumber(r.total)} |`);
    }
  });
});

describe("checkSpec", () => {
  interface Probe {
    id: string;
    price: number | null;
    basis?: "parcel" | "unit" | null;
    rows: { n: number }[];
  }
  const spec = {
    id: { kinds: { string: true } },
    price: { kinds: { number: true, null: true }, decimal: true },
    basis: { kinds: { string: true, null: true }, values: { parcel: true, unit: true }, optional: true },
    rows: { kinds: { array: true }, items: { kinds: { object: true }, object: { n: { kinds: { number: true } } } } },
  } satisfies Spec<Probe>;
  const good = { id: "a", price: "12.50", rows: [{ n: 1 }], extra: 1 };

  it("accepts a conforming value, absent optional keys and unknown extra keys", () => {
    expect(checkSpec(spec, good)).toEqual([]);
    expect(checkSpec(spec, { ...good, basis: null, price: null })).toEqual([]);
    expect(checkSpec(spec, { ...good, basis: undefined })).toEqual([]);
  });

  it("flags a missing required key, but not null where null is allowed", () => {
    expect(checkSpec(spec, { ...good, id: undefined })).toEqual(["$.id: missing"]);
    expect(checkSpec(spec, { ...good, id: null })).toEqual(["$.id: null is not one of string"]);
  });

  it("flags a value outside the literal union", () => {
    expect(checkSpec(spec, { ...good, basis: "building" })).toEqual(['$.basis: "building" is not one of parcel|unit']);
  });

  it("reports nested problems under one path with the array index merged", () => {
    expect(checkSpec(spec, { ...good, rows: [{ n: 1 }, { n: "2" }, {}] })).toEqual(["$.rows[].n: missing", "$.rows[].n: string is not one of number"]);
  });

  it("pins the wire form of a decimal field: a decimal string only", () => {
    expect(checkSpec(spec, { ...good, price: 12.5 })).toEqual(["$.price: number, the spec says the wire carries a decimal string"]);
    expect(checkSpec(spec, { ...good, price: "12,50" })).toEqual(['$.price: "12,50" is not a decimal string']);
  });

  it("an unknown field takes any value, including null, but must be present unless optional", () => {
    interface Loose {
      raw: unknown;
      extra?: unknown;
    }
    const loose = {
      raw: { kinds: { unknown: true } },
      extra: { kinds: { unknown: true }, optional: true },
    } satisfies Spec<Loose>;
    for (const raw of [null, 1, "x", true, [1], { a: 1 }]) expect(checkSpec(loose, { raw })).toEqual([]);
    expect(checkSpec(loose, {})).toEqual(["$.raw: missing"]);
  });
});
