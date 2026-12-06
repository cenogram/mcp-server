import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ALIAS_FORCING_INVALID, ALIAS_FORCING_PARENT, FORCED_PARENT, HIDDEN_TEST_TOOL, HIDDEN_TEST_TOOL_REPLY } from "./fixtures/test-aliases.js";

// Runs the real entry point on stdio (from source via tsx, so no build is needed) with the test
// aliases preloaded: a wrapper missing from the stdio path fails here, not only in production.
const packageRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const entry = join(packageRoot, "src", "index.ts");
const preload = join(packageRoot, "src", "__tests__", "fixtures", "register-test-aliases.ts");

interface Reply {
  id: number;
  result?: { isError?: boolean; content?: Array<{ text: string }>; tools?: Array<{ name: string }> };
}

let upstream: Server;
const upstreamUrls: string[] = [];
let proc: ChildProcess;
const replies = new Map<number, Reply>();
const waiting = new Map<number, (reply: Reply) => void>();
let stdoutBuffer = "";
let nextId = 100;

function deliver(reply: Reply): void {
  replies.set(reply.id, reply);
  waiting.get(reply.id)?.(reply);
}

function request(method: string, params: unknown): Promise<Reply> {
  const id = nextId++;
  const answered = new Promise<Reply>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no reply to ${method} #${id}`)), 20_000);
    waiting.set(id, (reply) => { clearTimeout(timer); resolve(reply); });
    const early = replies.get(id);
    if (early) { clearTimeout(timer); resolve(early); }
  });
  proc.stdin!.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  return answered;
}

const textOf = (reply: Reply) => reply.result!.content![0]!.text;

beforeAll(async () => {
  upstream = createServer((req, res) => {
    upstreamUrls.push(req.url ?? "");
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify([{ code: FORCED_PARENT, name: "Mazowieckie", level: "voivodeship" }]));
  });
  await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));

  const env: NodeJS.ProcessEnv = { ...process.env, CENOGRAM_API_KEY: "cngrm_test_key", CENOGRAM_API_URL: `http://127.0.0.1:${(upstream.address() as AddressInfo).port}` };
  delete env.MCP_TRANSPORT;
  proc = spawn(process.execPath, ["--import", "tsx", "--import", preload, entry], { cwd: packageRoot, env, stdio: ["pipe", "pipe", "pipe"] });
  proc.stdout!.on("data", (chunk: Buffer) => {
    stdoutBuffer += chunk.toString();
    const lines = stdoutBuffer.split("\n");
    stdoutBuffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.trim()) deliver(JSON.parse(line) as Reply);
    }
  });

  await request("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "alias-stdio-test", version: "0.1.0" } });
  proc.stdin!.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
}, 60_000);

afterAll(async () => {
  if (proc && proc.exitCode === null) {
    proc.kill("SIGTERM");
    await Promise.race([new Promise((r) => proc.once("exit", r)), new Promise((r) => setTimeout(r, 5000))]);
  }
  await new Promise<void>((resolve) => { upstream.closeAllConnections(); upstream.close(() => resolve()); });
});

describe("stdio hidden tool aliases", () => {
  it("runs an alias as its target with the alias's fixed argument over the caller's", async () => {
    const reply = await request("tools/call", { name: ALIAS_FORCING_PARENT, arguments: { parent: "abc" } });
    expect(reply.result!.isError).toBeFalsy();
    expect(textOf(reply)).toContain("Mazowieckie");
    expect(upstreamUrls.some((url) => url.includes(`parent=${FORCED_PARENT}`))).toBe(true);
  }, 30_000);

  it("answers an alias with the target's own validation, not the alias's name", async () => {
    const reply = await request("tools/call", { name: ALIAS_FORCING_INVALID, arguments: {} });
    expect(reply.result!.isError).toBe(true);
    expect(textOf(reply)).toContain("Invalid arguments for tool list_locations");
  }, 30_000);

  it("still reports an unknown name as an unknown tool", async () => {
    const reply = await request("tools/call", { name: "no_such_tool", arguments: {} });
    expect(textOf(reply)).toContain("Tool no_such_tool not found");
  }, 30_000);

  it("does not list the aliases", async () => {
    const reply = await request("tools/list", {});
    const names = reply.result!.tools!.map((t) => t.name);
    expect(names).toContain("list_locations");
    expect(names).not.toContain(ALIAS_FORCING_PARENT);
    expect(names).not.toContain(ALIAS_FORCING_INVALID);
  }, 30_000);

  it("leaves a hidden registration out of tools/list yet answers its calls with its own handler", async () => {
    const names = (await request("tools/list", {})).result!.tools!.map((t) => t.name);
    expect(names).toContain("get_market_overview");
    expect(names).not.toContain(HIDDEN_TEST_TOOL);
    const reply = await request("tools/call", { name: HIDDEN_TEST_TOOL, arguments: {} });
    expect(reply.result!.isError).toBe(true);
    expect(textOf(reply)).toContain(HIDDEN_TEST_TOOL_REPLY);
  }, 30_000);
});
