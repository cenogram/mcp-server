import { describe, it, expect, vi, afterEach } from "vitest";
import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import type { JSONRPCMessage } from "@modelcontextprotocol/sdk/types.js";
import type { ListToolsResult } from "@modelcontextprotocol/sdk/types.js";
import {
  rewriteAliasCall, wrapTransportForAliases, filterHiddenTools, hideToolsFromList, HIDDEN_TOOLS, TOOL_ALIASES, type ToolAlias,
} from "../tool-aliases.js";
import { HIDDEN_TEST_TOOL, HIDDEN_TEST_TOOL_REPLY } from "./fixtures/test-aliases.js";

const FORCED_LAYER = "flood";
const aliases = new Map<string, ToolAlias>([
  ["old_flood", { name: "echo", mapArgs: (args) => ({ ...args, layer: FORCED_LAYER }) }],
  ["old_plain", { name: "echo", mapArgs: (args) => args }],
  ["old_missing_target", { name: "tool_that_is_not_registered", mapArgs: (args) => args }],
  ["old_throwing", { name: "echo", mapArgs: () => { throw new Error("mapper bug"); } }],
]);

const call = (name: unknown, args?: unknown, extra: Record<string, unknown> = {}): JSONRPCMessage => ({
  jsonrpc: "2.0",
  id: 7,
  method: "tools/call",
  params: { name, ...(args === undefined ? {} : { arguments: args }), ...extra },
} as JSONRPCMessage);

describe("rewriteAliasCall", () => {
  it("redirects an alias and keeps id, _meta and the rest of the request", () => {
    const message = call("old_flood", { value: "x" }, { _meta: { progressToken: "p1" }, task: { ttl: 1000 } });
    const out = rewriteAliasCall(message, aliases) as unknown as { id: number; jsonrpc: string; params: Record<string, unknown> };
    expect(out.id).toBe(7);
    expect(out.jsonrpc).toBe("2.0");
    expect(out.params).toEqual({
      name: "echo",
      arguments: { value: "x", layer: FORCED_LAYER },
      _meta: { progressToken: "p1" },
      task: { ttl: 1000 },
    });
  });

  it("overrides a fixed argument the caller supplied", () => {
    const out = rewriteAliasCall(call("old_flood", { layer: "roads" }), aliases) as unknown as { params: { arguments: unknown } };
    expect(out.params.arguments).toEqual({ layer: FORCED_LAYER });
  });

  it("treats missing arguments as an empty object", () => {
    const out = rewriteAliasCall(call("old_flood"), aliases) as unknown as { params: { arguments: unknown } };
    expect(out.params.arguments).toEqual({ layer: FORCED_LAYER });
  });

  it("does not mutate the incoming message or its arguments", () => {
    const args = { value: "x" };
    const message = call("old_flood", args);
    const snapshot = JSON.parse(JSON.stringify(message)) as unknown;
    rewriteAliasCall(message, aliases);
    expect(message).toEqual(snapshot);
    expect(args).toEqual({ value: "x" });
  });

  it("returns the very same object for a tool that is not an alias", () => {
    const message = call("echo", { value: "x" });
    expect(rewriteAliasCall(message, aliases)).toBe(message);
  });

  it("returns the same object when the alias map is empty", () => {
    const message = call("old_flood", {});
    expect(rewriteAliasCall(message, new Map())).toBe(message);
  });

  it.each([
    ["tools/list", { name: "old_flood" }],
    ["prompts/get", { name: "old_flood" }],
    ["initialize", { name: "old_flood" }],
  ])("leaves %s untouched even when params.name equals an alias", (method, params) => {
    const message = { jsonrpc: "2.0", id: 1, method, params } as JSONRPCMessage;
    expect(rewriteAliasCall(message, aliases)).toBe(message);
  });

  it("leaves responses and notifications untouched", () => {
    const response = { jsonrpc: "2.0", id: 1, result: { name: "old_flood" } } as JSONRPCMessage;
    const notification = { jsonrpc: "2.0", method: "notifications/initialized" } as JSONRPCMessage;
    expect(rewriteAliasCall(response, aliases)).toBe(response);
    expect(rewriteAliasCall(notification, aliases)).toBe(notification);
  });

  it.each(["constructor", "__proto__", "toString", "hasOwnProperty"])("never resolves %s through the prototype", (name) => {
    const message = call(name, {});
    expect(rewriteAliasCall(message, aliases)).toBe(message);
  });

  it("leaves a non-string tool name alone", () => {
    const message = call(42, {});
    expect(rewriteAliasCall(message, aliases)).toBe(message);
  });

  it("keeps malformed arguments as sent and does not run the mapper on them", () => {
    const mapArgs = vi.fn((args: Record<string, unknown>) => args);
    const out = rewriteAliasCall(call("old", "not-an-object"), new Map([["old", { name: "echo", mapArgs }]])) as unknown as {
      params: { name: string; arguments: unknown };
    };
    expect(out.params).toEqual({ name: "echo", arguments: "not-an-object" });
    expect(mapArgs).not.toHaveBeenCalled();
  });
});

describe("wrapTransportForAliases", () => {
  function connectedTransport() {
    const received: Array<{ message: JSONRPCMessage; extra: unknown; self: unknown }> = [];
    const transport = {
      start: async () => {},
      send: async () => {},
      close: async () => {},
      onmessage: function (this: unknown, message: JSONRPCMessage, extra?: unknown) {
        received.push({ message, extra, self: this });
      },
    } as unknown as Transport;
    return { transport, received };
  }

  it("refuses a transport the server has not connected to yet", () => {
    const idle = { start: async () => {}, send: async () => {}, close: async () => {} } as Transport;
    expect(() => wrapTransportForAliases(idle, aliases)).toThrow(/after server\.connect/);
  });

  it("hands the rewritten message and the same extra object to the server", () => {
    const { transport, received } = connectedTransport();
    expect(wrapTransportForAliases(transport, aliases)).toBe(transport);
    const extra = { authInfo: { token: "t", clientId: "c", scopes: [] }, requestInfo: { headers: {} } };
    transport.onmessage!(call("old_flood", {}), extra);
    expect(received).toHaveLength(1);
    expect(received[0]!.extra).toBe(extra);
    expect(received[0]!.self).toBe(transport);
    expect((received[0]!.message as unknown as { params: { name: string } }).params.name).toBe("echo");
  });

  it("passes a non-alias message through unchanged", () => {
    const { transport, received } = connectedTransport();
    wrapTransportForAliases(transport, aliases);
    const message = call("echo", { value: "x" });
    transport.onmessage!(message, undefined);
    expect(received[0]!.message).toBe(message);
  });

  it("forwards the original request when a mapper throws, so the caller still gets an answer", () => {
    const { transport, received } = connectedTransport();
    wrapTransportForAliases(transport, aliases);
    const message = call("old_throwing", {});
    transport.onmessage!(message, undefined);
    expect(received[0]!.message).toBe(message);
  });
});

describe("aliases through a connected server", () => {
  const prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
  afterEach(() => {
    if (prevFlag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prevFlag;
  });

  function echoServer(): McpServer {
    const server = new McpServer({ name: "alias-test", version: "1.0.0" });
    server.tool(
      "echo",
      { value: z.string().default("dflt"), layer: z.string().optional() },
      (args) => ({ content: [{ type: "text" as const, text: JSON.stringify(args) }] }),
    );
    return server;
  }

  async function connect(server: McpServer, map: ReadonlyMap<string, ToolAlias> = aliases) {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    wrapTransportForAliases(serverTransport, map);
    const client = new Client({ name: "alias-client", version: "1.0.0" });
    await client.connect(clientTransport);
    return client;
  }

  const textOf = (result: Awaited<ReturnType<Client["callTool"]>>) =>
    (result.content as Array<{ text: string }>)[0]!.text;

  it("answers an alias exactly like the target, defaults included", async () => {
    const client = await connect(echoServer());
    const viaAlias = await client.callTool({ name: "old_plain", arguments: {} });
    const direct = await client.callTool({ name: "echo", arguments: {} });
    expect(viaAlias).toEqual(direct);
    expect(JSON.parse(textOf(viaAlias))).toEqual({ value: "dflt" });
  });

  it("applies the alias's fixed argument over the caller's", async () => {
    const client = await connect(echoServer());
    const result = await client.callTool({ name: "old_flood", arguments: { value: "v", layer: "roads" } });
    expect(JSON.parse(textOf(result))).toEqual({ value: "v", layer: FORCED_LAYER });
  });

  it("keeps the target's validation: a bad argument is rejected naming the target", async () => {
    const client = await connect(echoServer());
    const result = await client.callTool({ name: "old_plain", arguments: { value: 5 } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toMatch(/Invalid arguments for tool echo/);
  });

  it("does not list aliases", async () => {
    const client = await connect(echoServer());
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["echo"]);
  });

  it("keeps every concurrent call bound to its own arguments", async () => {
    const client = await connect(echoServer());
    const results = await Promise.all(
      Array.from({ length: 24 }, (_, i) =>
        client.callTool({ name: i % 2 === 0 ? "old_flood" : "echo", arguments: { value: `v${i}` } }),
      ),
    );
    results.forEach((result, i) => {
      expect(JSON.parse(textOf(result))).toEqual(i % 2 === 0 ? { value: `v${i}`, layer: FORCED_LAYER } : { value: `v${i}` });
    });
  });

  it("answers an alias to a tool the server does not register like any unknown tool", async () => {
    const client = await connect(echoServer());
    const viaAlias = await client.callTool({ name: "old_missing_target", arguments: {} });
    const unknown = await client.callTool({ name: "never_existed", arguments: {} });
    expect(viaAlias.isError).toBe(true);
    expect(textOf(viaAlias)).toMatch(/MCP error -32602: Tool \S+ not found/);
    expect(textOf(unknown)).toMatch(/MCP error -32602: Tool \S+ not found/);
  });

  it("does not expose a beta tool through an alias while the beta flag is off", async () => {
    const betaAlias = new Map<string, ToolAlias>([["old_yield", { name: "get_rental_yield", mapArgs: (args) => ({ ...args, location: 5 }) }]]);
    const { createMcpServer } = await import("../index.js");

    delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    const off = await connect(createMcpServer("test-key"), betaAlias);
    const blocked = await off.callTool({ name: "old_yield", arguments: {} });
    expect(blocked.isError).toBe(true);
    expect(textOf(blocked)).toMatch(/Tool get_rental_yield not found/);

    // With the flag on, the same alias reaches the tool (its own validation answers, no upstream call).
    process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
    const on = await connect(createMcpServer("test-key"), betaAlias);
    const reached = await on.callTool({ name: "old_yield", arguments: {} });
    expect(textOf(reached)).toMatch(/Invalid arguments for tool get_rental_yield/);
  });
});

describe("production alias map", () => {
  const RETIRED_LAYER_TOOLS = {
    get_building_breakdown: "buildings",
    get_transaction_flood: "flood",
    get_transaction_heritage: "heritage",
    get_transaction_landslide: "landslide",
    get_transaction_subsurface: "subsurface",
    get_transaction_roads: "roads",
    get_transaction_surroundings: "surroundings",
    get_transaction_transit: "transit",
    get_transaction_permits: "permits",
    get_transaction_planning: "planning",
    get_transaction_farmland: "farmland",
    get_transaction_nature: "nature",
  };

  it("maps each retired per-layer tool to get_transaction_layer with its own layer, over the caller's", () => {
    const id = "11111111-2222-3333-4444-555555555555";
    expect([...TOOL_ALIASES.keys()].sort()).toEqual(Object.keys(RETIRED_LAYER_TOOLS).sort());
    for (const [oldName, layer] of Object.entries(RETIRED_LAYER_TOOLS)) {
      const alias = TOOL_ALIASES.get(oldName)!;
      expect(alias.name, oldName).toBe("get_transaction_layer");
      expect(alias.mapArgs({ transaction_id: id }), oldName).toEqual({ transaction_id: id, layer });
      expect(alias.mapArgs({ transactionId: id, layer: "roads" }), oldName).toEqual({ transactionId: id, layer });
    }
  });

  it("is keyed by retired names that no registered tool uses", async () => {
    const { createMcpServer } = await import("../index.js");
    const prev = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
    try {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await createMcpServer("test-key").connect(serverTransport);
      const client = new Client({ name: "alias-client", version: "1.0.0" });
      await client.connect(clientTransport);
      const listed = new Set((await client.listTools()).tools.map((t) => t.name));
      for (const [oldName, alias] of TOOL_ALIASES) {
        expect(listed.has(oldName), `${oldName} must not be listed`).toBe(false);
        expect(listed.has(alias.name), `${oldName} targets unregistered ${alias.name}`).toBe(true);
      }
    } finally {
      if (prev === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
      else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prev;
    }
  });
});

describe("filterHiddenTools", () => {
  const page = (names: string[], extra: Record<string, unknown> = {}): ListToolsResult =>
    ({ tools: names.map((name) => ({ name, inputSchema: { type: "object" as const } })), ...extra });

  it("returns the very same object when nothing is hidden", () => {
    const result = page(["a", "b"]);
    expect(filterHiddenTools(result, new Set())).toBe(result);
  });

  it("returns the very same object when no listed name is hidden", () => {
    const result = page(["a", "b"]);
    expect(filterHiddenTools(result, new Set(["c"]))).toBe(result);
  });

  it("drops hidden names, keeps the order of the rest and every other field of the page", () => {
    const result = page(["a", "hidden", "b"], { nextCursor: "page-2", _meta: { source: "test" } });
    const out = filterHiddenTools(result, new Set(["hidden"]));
    expect(out.tools.map((t) => t.name)).toEqual(["a", "b"]);
    expect(out.nextCursor).toBe("page-2");
    expect(out._meta).toEqual({ source: "test" });
    expect(result.tools).toHaveLength(3);
  });
});

describe("hideToolsFromList on a connected server", () => {
  function twoToolServer(): McpServer {
    const server = new McpServer({ name: "hide-test", version: "1.0.0" });
    server.tool("shown", { value: z.string().default("s") }, (args) => ({ content: [{ type: "text" as const, text: `shown:${args.value}` }] }));
    server.tool("secret", { value: z.string().default("x") }, (args) => ({ content: [{ type: "text" as const, text: `secret:${args.value}` }] }));
    return server;
  }

  async function clientFor(server: McpServer) {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "hide-client", version: "1.0.0" });
    await client.connect(clientTransport);
    return client;
  }

  it("lists everything but the hidden names while the hidden tool stays callable", async () => {
    const server = twoToolServer();
    hideToolsFromList(server, new Set(["secret"]));
    const client = await clientFor(server);
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["shown"]);
    const result = await client.callTool({ name: "secret", arguments: { value: "v" } });
    expect((result.content as Array<{ text: string }>)[0]!.text).toBe("secret:v");
  });

  it("reads the hidden set when a request arrives, not when the filter is installed", async () => {
    const hidden = new Set<string>();
    const server = twoToolServer();
    hideToolsFromList(server, hidden);
    const client = await clientFor(server);
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["shown", "secret"]);
    hidden.add("secret");
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["shown"]);
  });

  it("leaves tools/list byte for byte as it was while nothing is hidden", async () => {
    const plain = await clientFor(twoToolServer());
    const filtered = twoToolServer();
    hideToolsFromList(filtered, new Set());
    expect(JSON.stringify((await (await clientFor(filtered)).listTools()).tools)).toBe(JSON.stringify((await plain.listTools()).tools));
  });

  it("still answers a request that carries a cursor", async () => {
    const server = twoToolServer();
    hideToolsFromList(server, new Set(["secret"]));
    const client = await clientFor(server);
    expect((await client.listTools({ cursor: "page-2" })).tools.map((t) => t.name)).toEqual(["shown"]);
  });

  it("refuses to run before any tool is registered, because there is no list handler to wrap yet", () => {
    expect(() => hideToolsFromList(new McpServer({ name: "empty", version: "1.0.0" }), new Set())).toThrow(/after the tools are registered/);
  });
});

describe("hidden registrations in the real server", () => {
  const prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
  const prevHidden = [...HIDDEN_TOOLS];
  afterEach(() => {
    HIDDEN_TOOLS.clear();
    prevHidden.forEach((name) => HIDDEN_TOOLS.add(name));
    if (prevFlag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prevFlag;
  });

  async function listed(build: () => Promise<McpServer>) {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = await build();
    await server.connect(serverTransport);
    const client = new Client({ name: "real-client", version: "1.0.0" });
    await client.connect(clientTransport);
    return { client, tools: (await client.listTools()).tools };
  }
  const realServer = async () => (await import("../index.js")).createMcpServer("test-key");
  // The same registration with no filter installed: what tools/list answered before the filter existed.
  async function unfilteredServer() {
    const { registerTools } = await import("../tools.js");
    const server = new McpServer({ name: "cenogram-mcp-server", version: "0.0.0" });
    registerTools(server, "test-key");
    return server;
  }

  it.each(["1", undefined])("lists exactly what the bare registration lists while nothing is hidden (experimental flag %s)", async (flag) => {
    if (flag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = flag;
    HIDDEN_TOOLS.clear();
    const real = await listed(realServer);
    const bare = await listed(unfilteredServer);
    expect(real.tools.length).toBeGreaterThan(10);
    expect(JSON.stringify(real.tools)).toBe(JSON.stringify(bare.tools));
  });

  it("hides a name added to HIDDEN_TOOLS on the in-memory transport and still runs its calls", async () => {
    HIDDEN_TOOLS.clear();
    HIDDEN_TOOLS.add(HIDDEN_TEST_TOOL);
    const { client, tools } = await listed(realServer);
    const names = tools.map((t) => t.name);
    expect(names).toContain("get_market_overview");
    expect(names).not.toContain(HIDDEN_TEST_TOOL);
    const result = await client.callTool({ name: HIDDEN_TEST_TOOL, arguments: {} });
    expect(result.isError).toBe(true);
    expect((result.content as Array<{ text: string }>)[0]!.text).toContain(HIDDEN_TEST_TOOL_REPLY);
  });
});
