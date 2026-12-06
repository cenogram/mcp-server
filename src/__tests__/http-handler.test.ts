import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { fetch } from "undici";
import { handleHttpRequest } from "../index.js";
import {
  ALIAS_FORCING_INVALID, ALIAS_FORCING_PARENT, HIDDEN_TEST_TOOL, HIDDEN_TEST_TOOL_REPLY, registerTestAliases, unregisterTestAliases,
} from "./fixtures/test-aliases.js";

// Drives the exported handler through a real in-process HTTP server (real request/response
// streams, no child process, no dist build) so the streamable transport path is exercised the
// same way it is in production. An API key (cngrm_) passes auth without any OAuth env.
let server: Server;
let baseUrl: string;
const API_KEY = `cngrm_${"a".repeat(32)}`;

beforeAll(async () => {
  server = createServer((req, res) => {
    handleHttpRequest(req, res).catch((err) => {
      process.stderr.write(`test handler error: ${String(err)}\n`);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("handleHttpRequest /mcp GET guard", () => {
  it("returns 405 listing the served methods in Allow, with a JSON-RPC body and no SSE stream", async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "GET",
      headers: { Authorization: `Bearer ${API_KEY}`, Accept: "text/event-stream" },
    });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST, DELETE");
    const contentType = res.headers.get("content-type") ?? "";
    expect(contentType).toContain("application/json");
    // No standalone stream was opened: the response is a plain JSON body, not an SSE stream.
    expect(contentType).not.toContain("text/event-stream");
    const body = (await res.json()) as { jsonrpc: string; id: unknown; error: { code: number } };
    expect(body.jsonrpc).toBe("2.0");
    expect(body.id).toBeNull();
    expect(body.error.code).toBe(-32000);
  });

  it("still returns 401 for GET without a bearer token (auth not relaxed)", async () => {
    const res = await fetch(`${baseUrl}/mcp`, { method: "GET" });
    expect(res.status).toBe(401);
    const wwwAuth = res.headers.get("www-authenticate") ?? "";
    expect(wwwAuth).toMatch(/^Bearer realm="cenogram"/);
    const body = (await res.json()) as { error: string };
    expect(body.error).toBe("missing_token");
  });
});

describe("handleHttpRequest /mcp POST", () => {
  it("still reaches the transport path (initialize returns a JSON-RPC response)", async () => {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "test", version: "0.1.0" },
        },
      }),
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain("cenogram-mcp-server");
  });
});

describe("handleHttpRequest untouched routes", () => {
  it("/health and /.well-known/oauth-protected-resource still answer as before", async () => {
    const health = await fetch(`${baseUrl}/health`);
    expect(health.status).toBe(200);
    expect(await health.text()).toBe("ok");

    const wellKnown = await fetch(`${baseUrl}/.well-known/oauth-protected-resource`);
    expect(wellKnown.status).toBe(200);
    const body = (await wellKnown.json()) as { resource: string; authorization_servers: string[] };
    expect(body.resource).toBe("https://mcp.cenogram.pl");
    expect(body.authorization_servers).toContain("https://api.cenogram.pl");
  });
});

describe("handleHttpRequest /mcp hidden tool aliases", () => {
  beforeAll(registerTestAliases);
  afterAll(unregisterTestAliases);

  // Stateless transport: every POST is answered on its own, as an SSE frame or a plain JSON body.
  interface Reply {
    id: number;
    result: { isError?: boolean; content: Array<{ text: string }>; tools: Array<{ name: string }> };
  }
  async function rpc(id: number, method: string, params: unknown): Promise<Reply> {
    const res = await fetch(`${baseUrl}/mcp`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    expect(res.status).toBe(200);
    const text = await res.text();
    const frame = text.split("\n").find((line) => line.startsWith("data: "));
    return JSON.parse(frame ? frame.slice("data: ".length) : text);
  }
  const textOf = (reply: Reply) => reply.result.content[0]!.text;

  it("redirects an alias to its target: the target's own validation answers, under the caller's request id", async () => {
    const reply = await rpc(4242, "tools/call", { name: ALIAS_FORCING_INVALID, arguments: { search: "x" } });
    expect(reply.id).toBe(4242);
    expect(reply.result.isError).toBe(true);
    expect(textOf(reply)).toContain("Invalid arguments for tool list_locations");
    expect(textOf(reply)).not.toContain(ALIAS_FORCING_INVALID);
  });

  it("gives the alias the same result as calling the target with the same effective arguments", async () => {
    const viaAlias = await rpc(1, "tools/call", { name: ALIAS_FORCING_INVALID, arguments: {} });
    const direct = await rpc(1, "tools/call", { name: "list_locations", arguments: { parent: 42 } });
    expect(viaAlias).toEqual(direct);
  });

  it("still reports an unknown name as an unknown tool", async () => {
    const reply = await rpc(2, "tools/call", { name: "no_such_tool", arguments: {} });
    expect(reply.result.isError).toBe(true);
    expect(textOf(reply)).toContain("Tool no_such_tool not found");
  });

  it("does not list the aliases", async () => {
    const reply = await rpc(3, "tools/list", {});
    const names = reply.result.tools.map((t) => t.name);
    expect(names).toContain("list_locations");
    expect(names).not.toContain(ALIAS_FORCING_PARENT);
    expect(names).not.toContain(ALIAS_FORCING_INVALID);
  });

  it("leaves a hidden registration out of tools/list yet answers its calls with its own handler", async () => {
    const names = (await rpc(5, "tools/list", {})).result.tools.map((t) => t.name);
    expect(names).toContain("get_market_overview");
    expect(names).not.toContain(HIDDEN_TEST_TOOL);
    const reply = await rpc(6, "tools/call", { name: HIDDEN_TEST_TOOL, arguments: {} });
    expect(reply.result.isError).toBe(true);
    expect(textOf(reply)).toContain(HIDDEN_TEST_TOOL_REPLY);
  });
});
