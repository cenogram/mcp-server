import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fetch } from "undici";
import { TX_ID, TX_ID_EMPTY, TX_ID_OTHER, TX_ID_UNKNOWN, TX_LAYER_CASES } from "./fixtures/tx-layer-cases.js";
import { startTxLayerStub, type TxLayerStub } from "./fixtures/tx-layer-stub.js";

// Each retired per-layer tool name must answer byte-for-byte as it did before get_transaction_layer
// replaced it. The baseline was recorded from the pre-merge tools; UPDATE_TX_LAYER_BASELINE=1 rewrites it.
const BASELINE_PATH = new URL("./fixtures/tx-layer-alias-baseline.json", import.meta.url);
const UPDATE = process.env.UPDATE_TX_LAYER_BASELINE === "1";
const BASELINE: Record<string, Reply> = UPDATE ? {} : JSON.parse(readFileSync(BASELINE_PATH, "utf8"));
const recorded: Record<string, Reply> = {};

// Full validation text of the target tool: an alias must report get_transaction_layer, never its retired name.
const MALFORMED_ID_ERROR = "MCP error -32602: Input validation error: Invalid arguments for tool get_transaction_layer: " + JSON.stringify([
  { validation: "regex", code: "invalid_string", message: "transaction_id must be a UUID — copy the id from a search_transactions result", path: ["transaction_id"] },
], null, 2);

interface Reply { isError: boolean; text: string }
interface Caller { call(name: string, args: Record<string, unknown>): Promise<Reply> }

const API_KEY = `cngrm_${"a".repeat(32)}`;
const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

let stub: TxLayerStub;
let httpServer: Server;
const prevApiUrl = process.env.CENOGRAM_API_URL;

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
      const body = JSON.parse(frame ? frame.slice("data: ".length) : raw) as { result: { isError?: boolean; content: Array<{ text: string }> } };
      return { isError: body.result.isError === true, text: body.result.content[0]!.text };
    },
  };
}

function stdioCaller(): { caller: Caller; start(): Promise<void>; stop(): Promise<void> } {
  let proc: ChildProcess;
  let buffer = "";
  let nextId = 100;
  const waiting = new Map<number, (message: { result: { isError?: boolean; content: Array<{ text: string }> } }) => void>();
  const send = (message: unknown) => proc.stdin!.write(JSON.stringify(message) + "\n");
  const request = (method: string, params: unknown) => new Promise<{ result: { isError?: boolean; content: Array<{ text: string }> } }>((resolve, reject) => {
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
      await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "tx-layer-stdio", version: "0.1.0" } });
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
  stub = await startTxLayerStub();
  // The API base URL is read when api-client loads, so the server module is imported only after this.
  process.env.CENOGRAM_API_URL = stub.url;
  const { handleHttpRequest } = await import("../index.js");
  httpServer = createServer((req, res) => {
    handleHttpRequest(req, res).catch((err) => { process.stderr.write(`test handler error: ${String(err)}\n`); });
  });
  await new Promise<void>((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
}, 60_000);

afterAll(async () => {
  if (UPDATE) writeFileSync(BASELINE_PATH, JSON.stringify(recorded, null, 2) + "\n");
  await new Promise<void>((resolve) => { httpServer.closeAllConnections(); httpServer.close(() => resolve()); });
  await stub.close();
  if (prevApiUrl === undefined) delete process.env.CENOGRAM_API_URL;
  else process.env.CENOGRAM_API_URL = prevApiUrl;
});

function suite(label: string, getCaller: () => Caller) {
  // Recording (HTTP run) keeps what the old tools answered; every other run compares to it.
  const check = (key: string, actual: Reply, record: boolean) => {
    if (UPDATE && record) recorded[key] = actual;
    expect(actual, key).toEqual(UPDATE ? recorded[key] : BASELINE[key]);
  };

  describe.each(TX_LAYER_CASES)(`${label}: $alias`, ({ alias, layer }) => {
    const call = (args: Record<string, unknown>) => getCaller().call(alias, args);
    const record = label === "http";
    const otherLayer = TX_LAYER_CASES.find((c) => c.layer !== layer)!.layer;

    it("answers a populated layer exactly as before", async () => {
      check(`${alias}|populated`, await call({ transaction_id: TX_ID }), record);
    });

    it("answers an empty layer exactly as before", async () => {
      check(`${alias}|empty`, await call({ transaction_id: TX_ID_EMPTY }), record);
    });

    it("answers an unknown transaction exactly as before", async () => {
      check(`${alias}|unknown`, await call({ transaction_id: TX_ID_UNKNOWN }), record);
    });

    it("answers a call without an id exactly as before", async () => {
      const reply = await call({});
      check(`${alias}|missing`, reply, record);
      expect(reply.isError).toBe(true);
      expect(reply.text).toBe("transaction_id is required - copy the id from a search_transactions result");
    });

    it("accepts transactionId and returns the same result", async () => {
      expect(await call({ transactionId: TX_ID })).toEqual(await call({ transaction_id: TX_ID }));
    });

    it("prefers transaction_id when both spellings are sent", async () => {
      const before = stub.paths.length;
      const reply = await call({ transaction_id: TX_ID, transactionId: TX_ID_OTHER });
      expect(reply).toEqual(await call({ transaction_id: TX_ID }));
      expect(stub.paths.slice(before).some((p) => p.includes(TX_ID_OTHER))).toBe(false);
    });

    it("keeps its own layer when the caller names another one", async () => {
      expect(await call({ transaction_id: TX_ID, layer: otherLayer })).toEqual(await call({ transaction_id: TX_ID }));
    });

    it("rejects a malformed id before any upstream call", async () => {
      const before = stub.paths.length;
      const reply = await call({ transaction_id: "not-a-uuid" });
      expect(reply.isError).toBe(true);
      expect(reply.text).toBe(MALFORMED_ID_ERROR);
      expect(stub.paths.length).toBe(before);
    });
  });

  // The error names the target tool, not the retired alias; this pins that for the tool itself too.
  describe(`${label}: get_transaction_layer`, () => {
    it.each(TX_LAYER_CASES.map((c) => c.layer))("rejects a malformed id for layer %s with the same error", async (layer) => {
      const before = stub.paths.length;
      const reply = await getCaller().call("get_transaction_layer", { transaction_id: "not-a-uuid", layer });
      expect(reply.isError).toBe(true);
      expect(reply.text).toBe(MALFORMED_ID_ERROR);
      expect(stub.paths.length).toBe(before);
    });
  });
}

describe("transaction-layer aliases over HTTP", () => {
  suite("http", () => httpCaller());
});

describe("transaction-layer aliases over stdio", () => {
  const stdio = stdioCaller();
  beforeAll(() => stdio.start(), 60_000);
  afterAll(() => stdio.stop());
  suite("stdio", () => stdio.caller);
});
