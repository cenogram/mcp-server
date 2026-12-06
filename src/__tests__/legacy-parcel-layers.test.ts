import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetch } from "undici";
import { startParcelLayersStub, PARCEL_KEYS, type ParcelLayersStub } from "./fixtures/legacy-parcel-layers-stub.js";

// Freezes what get_parcel_mpzp and get_parcel_land_class answer (text, error flag, upstream calls and their cost),
// plus get_parcel_report in its default, full and zoning presets, so a later change can prove it left them as they were.
// UPDATE_LEGACY_PARCEL_LAYERS_BASELINE=1 rewrites the fixture.
const BASELINE_PATH = new URL("./fixtures/legacy-parcel-layers-baseline.json", import.meta.url);
const UPDATE = process.env.UPDATE_LEGACY_PARCEL_LAYERS_BASELINE === "1";
const BASELINE: Record<string, Reply> = UPDATE ? {} : JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
const recorded: Record<string, Reply> = {};
let updateOk = true;

interface Reply { isError: boolean; text: string; calls: string[]; cost: number }
interface RawReply { isError: boolean; text: string }
interface Caller { call(name: string, args: Record<string, unknown>): Promise<RawReply> }

interface Case { key: string; tool: string; args: Record<string, unknown> }

// The raw id with a slash is what callers pass; the client turns it into the URL-safe dash form.
const raw = (key: string) => key.replace(/-(\d+)$/, "/$1");
const OUTCOMES = [
  ["positive", PARCEL_KEYS.positive],
  ["negative", PARCEL_KEYS.negative],
  ["absent", PARCEL_KEYS.absent],
  ["timeout", PARCEL_KEYS.timeout],
] as const;

const CASES: Case[] = [
  ...OUTCOMES.map(([label, key]): Case => ({ key: `get_parcel_mpzp|${label}`, tool: "get_parcel_mpzp", args: { parcelId: raw(key) } })),
  { key: "get_parcel_mpzp|dash-form", tool: "get_parcel_mpzp", args: { parcelId: PARCEL_KEYS.positive } },
  { key: "get_parcel_mpzp|invalid-parcel-id", tool: "get_parcel_mpzp", args: { parcelId: "ab" } },
  ...OUTCOMES.map(([label, key]): Case => ({ key: `get_parcel_land_class|${label}`, tool: "get_parcel_land_class", args: { parcelId: raw(key) } })),
  { key: "get_parcel_land_class|dash-form", tool: "get_parcel_land_class", args: { parcelId: PARCEL_KEYS.positive } },
  { key: "get_parcel_land_class|invalid-parcel-id", tool: "get_parcel_land_class", args: { parcelId: "ab" } },
  { key: "get_parcel_report|default", tool: "get_parcel_report", args: { parcelId: raw(PARCEL_KEYS.positive) } },
  { key: "get_parcel_report|full", tool: "get_parcel_report", args: { parcelId: raw(PARCEL_KEYS.positive), preset: "full" } },
  { key: "get_parcel_report|zoning", tool: "get_parcel_report", args: { parcelId: raw(PARCEL_KEYS.positive), preset: "zoning" } },
];

const API_KEY = `cngrm_${"a".repeat(32)}`;
const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

let stub: ParcelLayersStub;
let httpServer: Server;
const prevApiUrl = process.env.CENOGRAM_API_URL;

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
      const env: NodeJS.ProcessEnv = { ...process.env, CENOGRAM_API_KEY: API_KEY, CENOGRAM_API_URL: stub.url };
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
      await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "legacy-parcel-layers-stdio", version: "0.1.0" } });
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
  stub = await startParcelLayersStub();
  // The API url is read when the server module loads, so the module is imported only after it is set.
  process.env.CENOGRAM_API_URL = stub.url;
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
  } else if (UPDATE) process.stderr.write("legacy parcel layers baseline NOT rewritten: update run was filtered or failed\n");
  await new Promise<void>((resolve) => { httpServer.closeAllConnections(); httpServer.close(() => resolve()); });
  await stub.close();
  if (prevApiUrl === undefined) delete process.env.CENOGRAM_API_URL;
  else process.env.CENOGRAM_API_URL = prevApiUrl;
});

// Cases run one at a time, so the calls added between two snapshots belong to the case; sorted because
// one tool call may issue several requests.
async function observe(caller: Caller, c: Case): Promise<Reply> {
  const before = stub.calls.length;
  const raw = await caller.call(c.tool, c.args);
  const made = stub.calls.slice(before);
  return { ...raw, calls: made.map((m) => m.call).sort(), cost: made.reduce((sum, m) => sum + m.cost, 0) };
}

function suite(label: string, getCaller: () => Caller) {
  describe.each(CASES)(`${label}: $key`, (c) => {
    it("answers exactly as recorded", async () => {
      try {
        const actual = await observe(getCaller(), c);
        if (!UPDATE) return expect(actual, c.key).toEqual(BASELINE[c.key]);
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

describe("parcel layer tools, over HTTP", () => {
  suite("http", () => httpCaller());
});

describe("parcel layer tools, over stdio", () => {
  const stdio = stdioCaller();
  beforeAll(() => stdio.start(), 60_000);
  afterAll(() => stdio.stop());
  suite("stdio", () => stdio.caller);
});

describe("baseline sanity", () => {
  it("pins the recorded routes and costs", () => {
    if (UPDATE) return;
    expect(BASELINE["get_parcel_mpzp|positive"]!.calls).toEqual([`GET /api/v1/parcels/${PARCEL_KEYS.positive}/mpzp`]);
    expect(BASELINE["get_parcel_mpzp|positive"]!.cost).toBe(4);
    expect(BASELINE["get_parcel_mpzp|negative"]!.cost).toBe(4);
    expect(BASELINE["get_parcel_mpzp|absent"]!.cost).toBe(0);
    expect(BASELINE["get_parcel_mpzp|timeout"]!.cost).toBe(0);
    expect(BASELINE["get_parcel_land_class|positive"]!.cost).toBe(4);
    expect(BASELINE["get_parcel_land_class|negative"]!.cost).toBe(4);
    expect(BASELINE["get_parcel_land_class|absent"]!.cost).toBe(0);
    expect(BASELINE["get_parcel_mpzp|invalid-parcel-id"]!.calls).toEqual([]);
    expect(BASELINE["get_parcel_mpzp|invalid-parcel-id"]!.isError).toBe(true);
    expect(BASELINE["get_parcel_land_class|invalid-parcel-id"]!.calls).toEqual([]);
    expect(BASELINE["get_parcel_report|default"]!.calls).toEqual([`GET /api/v1/parcels/${PARCEL_KEYS.positive}/report`]);
    expect(BASELINE["get_parcel_report|full"]!.cost).toBe(45);
    expect(BASELINE["get_parcel_report|zoning"]!.calls).toEqual([`GET /api/v1/parcels/${PARCEL_KEYS.positive}/report?preset=zoning`]);
    expect(BASELINE["get_parcel_report|zoning"]!.cost).toBe(11);
  });
});
