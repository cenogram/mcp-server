import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetch } from "undici";
import { SQUARE_POLYGON } from "./fixtures/compact-fixtures.js";
import { startLegacySearchStub, type LegacySearchStub } from "./fixtures/legacy-search-stub.js";
import { TOOL_REPLY_CASES, type Channel, type ToolReplyCase } from "./fixtures/tool-reply-cases.js";

// Freezes what the tools answer (text, error flag, upstream calls, cost): retired tools, place-mode search, current tools.
// A changed reply text is regenerated in the same commit: UPDATE_LEGACY_SEARCH_BASELINE=1 npx vitest run src/__tests__/legacy-search-tools.test.ts;
// the diff of the fixture must hold the intended change only. A new tool gets at least a success and an empty case here.
// Variables that change a schema are set explicitly by the test, never taken from the shell.
// Numbers are formatted by the runtime's locale data: record on the Node version the test battery runs on.
const BASELINE_PATH = new URL("./fixtures/legacy-search-baseline.json", import.meta.url);
const UPDATE = process.env.UPDATE_LEGACY_SEARCH_BASELINE === "1";
const REGENERATE = "UPDATE_LEGACY_SEARCH_BASELINE=1 npx vitest run src/__tests__/legacy-search-tools.test.ts";
const BASELINE: Record<string, Reply> = UPDATE ? {} : JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
const recorded: Record<string, Reply> = {};
let updateOk = true;

interface Reply { isError: boolean; text: string; calls: string[]; cost: number }
interface RawReply { isError: boolean; text: string }
interface Caller { call(name: string, args: Record<string, unknown>): Promise<RawReply> }

type Case = ToolReplyCase;

const POINT = { latitude: 50.0619, longitude: 19.9368 };
const EMPTY = { minPrice: 999_999_999 };
const oversizedRing = Array.from({ length: 501 }, (_, i) => [19.9 + i * 1e-5, 50.0 + (i % 2) * 1e-5]);
const OVERSIZED_POLYGON = { type: "Polygon", coordinates: [[...oversizedRing, oversizedRing[0]!]] };

const CASES: Case[] = [
  { key: "search_by_area|success", tool: "search_by_area", args: { ...POINT, radiusKm: 1 } },
  { key: "search_by_area|filters", tool: "search_by_area", args: { ...POINT, radiusKm: 0.5, propertyType: "unit", minArea: 30, maxArea: 70, dateFrom: "2023-01-01", limit: 5 } },
  { key: "search_by_area|summaryOnly", tool: "search_by_area", args: { ...POINT, summaryOnly: true } },
  { key: "search_by_area|groupBy", tool: "search_by_area", args: { ...POINT, groupBy: "year" } },
  { key: "search_by_area|page", tool: "search_by_area", args: { ...POINT, page: 2 } },
  { key: "search_by_area|empty", tool: "search_by_area", args: { ...POINT, ...EMPTY } },
  { key: "search_by_polygon|success", tool: "search_by_polygon", args: { polygon: SQUARE_POLYGON } },
  { key: "search_by_polygon|filters", tool: "search_by_polygon", args: { polygon: SQUARE_POLYGON, district: "Kraków-Podgórze", street: "Sikorskiego", propertyType: "unit", limit: 20 } },
  { key: "search_by_polygon|limit-over-50", tool: "search_by_polygon", args: { polygon: SQUARE_POLYGON, limit: 200 } },
  { key: "search_by_polygon|page", tool: "search_by_polygon", args: { polygon: SQUARE_POLYGON, page: 2 } },
  { key: "search_by_polygon|too-many-vertices", tool: "search_by_polygon", args: { polygon: OVERSIZED_POLYGON } },
  { key: "search_by_polygon|empty", tool: "search_by_polygon", args: { polygon: SQUARE_POLYGON, ...EMPTY } },
  { key: "search_parcels|success", tool: "search_parcels", args: { q: "146518_8.01" } },
  { key: "search_parcels|limit", tool: "search_parcels", args: { q: "146518_8.01", limit: 2 } },
  { key: "search_parcels|short-q", tool: "search_parcels", args: { q: "14" } },
  { key: "search_parcels|empty", tool: "search_parcels", args: { q: "999999" } },
  ...["list_rental_yield_locations", "list_price_spread_locations", "list_flood_risk_locations"].flatMap((tool): Case[] => [
    { key: `${tool}|success`, tool, args: {} },
    { key: `${tool}|search`, tool, args: { search: "gda" } },
    { key: `${tool}|short-search`, tool, args: { search: "g" } },
    { key: `${tool}|empty`, tool, args: { search: "zzz" } },
  ]),
  // Place mode of search_transactions must stay untouched by the consolidation.
  { key: "search_transactions|teryt", tool: "search_transactions", args: { teryt: "1465", propertyType: "unit", limit: 5 } },
  { key: "search_transactions|location-street", tool: "search_transactions", args: { location: "Mokotów", street: "Puławska", limit: 5 } },
  { key: "search_transactions|summaryOnly", tool: "search_transactions", args: { location: "Warszawa", summaryOnly: true } },
  { key: "search_transactions|no-location", tool: "search_transactions", args: { propertyType: "unit", minPrice: 500_000, limit: 5 } },
  ...TOOL_REPLY_CASES,
];

const API_KEY = `cngrm_${"a".repeat(32)}`;
const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

let stub: LegacySearchStub;
let httpServer: Server;
const prevApiUrl = process.env.CENOGRAM_API_URL;
const prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;

type RpcResult = { result: { isError?: boolean; content: Array<{ text: string }> } };

function httpCaller(): Caller {
  const baseUrl = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
  let id = 1;
  return {
    async call(name, args) {
      const res = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: id++, method: "tools/call", params: { name, arguments: args } }),
      });
      const raw = await res.text();
      const frame = raw.split("\n").find((line) => line.startsWith("data: "));
      const body = JSON.parse(frame ? frame.slice("data: ".length) : raw) as RpcResult;
      return { isError: body.result.isError === true, text: body.result.content[0]!.text };
    },
  };
}

function stdioCaller(): { caller: Caller; start(): Promise<void>; stop(): Promise<void> } {
  let proc: ChildProcess;
  let buffer = "";
  let nextId = 100;
  const waiting = new Map<number, (message: RpcResult) => void>();
  const send = (message: unknown) => proc.stdin!.write(JSON.stringify(message) + "\n");
  const request = (method: string, params: unknown) => new Promise<RpcResult>((resolve, reject) => {
    const id = nextId++;
    const timer = setTimeout(() => reject(new Error(`no reply to ${method} #${id}`)), 20_000);
    waiting.set(id, (message) => { clearTimeout(timer); resolve(message); });
    send({ jsonrpc: "2.0", id, method, params });
  });
  return {
    caller: {
      async call(name, args) {
        const { result } = await request("tools/call", { name, arguments: args });
        return { isError: result.isError === true, text: result.content[0]!.text };
      },
    },
    async start() {
      const env: NodeJS.ProcessEnv = { ...process.env, CENOGRAM_API_KEY: API_KEY, CENOGRAM_API_URL: stub.url, CENOGRAM_EXPERIMENTAL_TOOLS: "1" };
      delete env.MCP_TRANSPORT;
      proc = spawn(process.execPath, ["--import", "tsx", join(packageRoot, "src", "index.ts")], { cwd: packageRoot, env, stdio: ["pipe", "pipe", "pipe"] });
      proc.stdout!.on("data", (chunk: Buffer) => {
        buffer += chunk.toString();
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const message = JSON.parse(line) as { id: number };
          waiting.get(message.id)?.(message as never);
        }
      });
      await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "legacy-search-stdio", version: "0.1.0" } });
      send({ jsonrpc: "2.0", method: "notifications/initialized" });
    },
    async stop() {
      if (proc && proc.exitCode === null) {
        proc.kill("SIGTERM");
        await Promise.race([new Promise((r) => proc.once("exit", r)), new Promise((r) => setTimeout(r, 5000))]);
      }
    },
  };
}

beforeAll(async () => {
  stub = await startLegacySearchStub();
  // Both are read when the server module loads, so it is imported only after they are set.
  process.env.CENOGRAM_API_URL = stub.url;
  process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
  const { handleHttpRequest } = await import("../index.js");
  httpServer = createServer((req, res) => {
    handleHttpRequest(req, res).catch((err) => { process.stderr.write(`test handler error: ${String(err)}\n`); });
  });
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
}, 60_000);

afterAll(async () => {
  // A filtered or failed update run must not clobber the fixture; keys are written in CASES order for a stable diff.
  if (UPDATE && updateOk && CASES.every((c) => recorded[c.key])) {
    writeFileSync(BASELINE_PATH, JSON.stringify(Object.fromEntries(CASES.map((c) => [c.key, recorded[c.key]])), null, 2) + "\n");
  } else if (UPDATE) process.stderr.write("legacy search baseline NOT rewritten: update run was filtered or failed\n");
  await new Promise<void>((resolve) => { httpServer.closeAllConnections(); httpServer.close(() => resolve()); });
  await stub.close();
  if (prevApiUrl === undefined) delete process.env.CENOGRAM_API_URL;
  else process.env.CENOGRAM_API_URL = prevApiUrl;
  if (prevFlag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
  else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prevFlag;
});

// Cases run one at a time, so the calls added between two snapshots belong to the case; sorted because
// the list and summary requests of one tool call run in parallel.
async function observe(caller: Caller, c: Case): Promise<Reply> {
  const before = stub.calls.length;
  const raw = await caller.call(c.tool, c.args);
  const made = stub.calls.slice(before);
  return { ...raw, calls: made.map((m) => m.call).sort(), cost: made.reduce((sum, m) => sum + m.cost, 0) };
}

function suite(label: Channel, getCaller: () => Caller) {
  describe.each(CASES.filter((c) => !c.channels || c.channels.includes(label)))(`${label}: $key`, (c) => {
    it("answers exactly as the baseline", async () => {
      try {
        const actual = await observe(getCaller(), c);
        if (!UPDATE) return expect(actual, `${c.key}; if intended, ${REGENERATE}`).toEqual(BASELINE[c.key]);
        // Update run: the first transport to answer records, the other must match it (http/stdio parity).
        recorded[c.key] ??= actual;
        expect(actual, c.key).toEqual(recorded[c.key]);
      } catch (err) {
        updateOk = false;
        throw err;
      }
    });
  });
}

describe("tool replies, over HTTP", () => {
  suite("http", () => httpCaller());
});

describe("tool replies, over stdio", () => {
  const stdio = stdioCaller();
  beforeAll(() => stdio.start(), 60_000);
  afterAll(() => stdio.stop());
  suite("stdio", () => stdio.caller);
});

describe("baseline sanity", () => {
  it("holds exactly one entry per case, in case order", () => {
    if (UPDATE) return;
    const keys = CASES.map((c) => c.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(Object.keys(BASELINE)).toEqual(keys);
  });

  it("pins the recorded costs of the retired tools", () => {
    if (UPDATE) return;
    expect(BASELINE["search_by_area|success"]!.cost).toBe(3);
    expect(BASELINE["search_by_area|summaryOnly"]!.cost).toBe(1);
    expect(BASELINE["search_by_polygon|success"]!.cost).toBe(5);
    expect(BASELINE["search_parcels|success"]!.cost).toBe(0);
    expect(BASELINE["list_flood_risk_locations|success"]!.cost).toBe(0);
    expect(BASELINE["search_by_polygon|too-many-vertices"]!.calls).toEqual([]);
    expect(BASELINE["search_parcels|short-q"]!.calls).toEqual([]);
    expect(BASELINE["list_rental_yield_locations|short-search"]!.calls).toEqual([]);
  });
});
