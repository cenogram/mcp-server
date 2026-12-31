import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ApiHttpError } from "../api-client.js";
import type { CreditInfo, DeedSheetResponse } from "../api-client.js";
import { DEED_SWITCH_MODE, SWITCH_LEAK_PATTERN } from "./guard-tokens.js";

const getTransactionProperties = vi.fn();
vi.mock("../api-client.js", async () => {
  const actual = await vi.importActual<typeof import("../api-client.js")>("../api-client.js");
  return { ...actual, getTransactionProperties: (...a: unknown[]) => getTransactionProperties(...a) };
});

const captureException = vi.fn();
vi.mock("../sentry.js", () => ({
  Sentry: {
    withScope: (cb: (scope: { setUser: (u: unknown) => void }) => unknown) => cb({ setUser: () => undefined }),
    captureException: (...a: unknown[]) => captureException(...a),
  },
}));

const ID = "11111111-2222-4333-8444-555555555555";

// The sheet text is the API's; the client prints it as given.
const NOT_FOUND =
  "Transaction id not found: no transaction with this id is held, so there is no deed record to show. Copy the id from a search_transactions result.";
const SHEET = "Deed record of transaction x (deed sheet template v2.3).\n\nTransakcje:\n| id |\n|---|\n| x |";

const reply = (sheet: string | null, creditInfo: CreditInfo | null, locked = false): { data: DeedSheetResponse; creditInfo: CreditInfo | null } =>
  ({ data: { data: sheet === null ? null : { sheet }, ...(locked ? { locked: true } : {}) }, creditInfo });

const textOf = (result: unknown): string => (result as { content: { text: string }[] }).content.map((c) => c.text).join("\n");

async function connect(flag: string | undefined): Promise<Client> {
  const prev = process.env.DEED_RECORD_MCP;
  if (flag === undefined) delete process.env.DEED_RECORD_MCP;
  else process.env.DEED_RECORD_MCP = flag;
  try {
    const { createMcpServer } = await import("../index.js");
    const server = createMcpServer("test-api-key");
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    const client = new Client({ name: "deed-layer-client", version: "1.0.0" });
    await client.connect(ct);
    return client;
  } finally {
    if (prev === undefined) delete process.env.DEED_RECORD_MCP;
    else process.env.DEED_RECORD_MCP = prev;
  }
}

interface LayerTool { description: string; layers: string[]; layerDescription: string }

async function layerTool(client: Client): Promise<LayerTool> {
  const { tools } = await client.listTools();
  const tool = tools.find((t) => t.name === "get_transaction_layer")!;
  const layer = (tool.inputSchema as { properties: Record<string, { enum?: string[]; description?: string }> }).properties.layer!;
  return { description: tool.description ?? "", layers: layer.enum ?? [], layerDescription: layer.description ?? "" };
}

beforeEach(() => {
  getTransactionProperties.mockReset();
  captureException.mockReset();
});

describe.each([["on", "on"], ["accounts", "accounts"], ["unset", undefined]] as const)("get_transaction_layer layer=properties, flag %s", (_label, flag) => {
  let client: Client;
  beforeAll(async () => { client = await connect(flag); });
  afterAll(async () => { await client.close(); });

  const call = (args: Record<string, unknown>) => client.callTool({ name: "get_transaction_layer", arguments: { layer: "properties", ...args } });

  it("lists the layer last, describes it with its availability and prices the refund", async () => {
    const tool = await layerTool(client);
    expect(tool.layers.at(-1)).toBe("properties");
    expect(tool.layers).toHaveLength(13);
    expect(tool.description).toContain("farmland, nature or properties.");
    expect(tool.description).toContain("Cost: 4 tokens per call");
    expect(tool.description).toContain("properties: refunded when the deed data is not loaded or the id is unknown");
    const line = tool.layerDescription.split("\n").find((l) => l.startsWith("properties = "))!;
    expect(line).toContain("share, price and objects");
    expect(line).toContain("at times unavailable, and then the tool says so");
    // The tool has no batch input.
    expect(JSON.stringify(await client.listTools())).not.toContain("transaction_ids");
  });

  it("prints the sheet as the API gave it, then the layer line and the cost of four", async () => {
    getTransactionProperties.mockResolvedValueOnce(reply(SHEET, { balance: 96, cost: 4 }));
    const result = await call({ transaction_id: ID });
    expect(result.isError).toBeFalsy();
    expect(getTransactionProperties).toHaveBeenCalledWith(ID, "test-api-key");
    expect(textOf(result)).toBe(`${SHEET}\nLayer: properties, transaction_id: ${ID}\n---\nAPI tokens: 96 left (cost 4)`);
  });

  it("accepts the camelCase id", async () => {
    getTransactionProperties.mockResolvedValueOnce(reply(SHEET, { balance: 96, cost: 4 }));
    await call({ transactionId: ID });
    expect(getTransactionProperties).toHaveBeenCalledWith(ID, "test-api-key");
  });

  it("shows the refund for a transaction whose deed data is not loaded", async () => {
    getTransactionProperties.mockResolvedValueOnce(reply("Deed record of transaction x: not loaded.", { balance: 100, cost: 4, refunded: 4 }));
    const text = textOf(await call({ transaction_id: ID }));
    expect(text).toContain("not loaded");
    expect(text).toContain("API tokens: 100 left (cost 0, 4 refunded)");
  });

  it("shows the refund for an id no transaction has, as an answer and not an error", async () => {
    getTransactionProperties.mockResolvedValueOnce(reply(NOT_FOUND, { balance: 100, cost: 4, refunded: 4 }));
    const result = await call({ transaction_id: ID });
    expect(result.isError).toBeFalsy();
    const text = textOf(result);
    expect(text).toMatch(/^Transaction id not found: /);
    expect(text).toContain("API tokens: 100 left (cost 0, 4 refunded)");
  });

  it("reads a locked envelope as before: the not-found sentence, no error", async () => {
    getTransactionProperties.mockResolvedValueOnce(reply(null, null, true));
    const result = await call({ transaction_id: ID });
    expect(result.isError).toBeFalsy();
    expect(textOf(result)).toBe(`${NOT_FOUND}\nLayer: properties, transaction_id: ${ID}`);
  });

  it("rejects a missing or malformed id before the API call", async () => {
    const missing = await call({});
    expect(missing.isError).toBe(true);
    expect(textOf(missing)).toBe("transaction_id is required - copy the id from a search_transactions result");
    const malformed = await call({ transaction_id: "not-a-uuid" });
    expect(malformed.isError).toBe(true);
    expect(textOf(malformed)).toContain("UUID");
    expect(getTransactionProperties).not.toHaveBeenCalled();
  });

  it("turns the switched-off layer into a plain message, without the response body and without reporting", async () => {
    getTransactionProperties.mockRejectedValueOnce(
      new ApiHttpError("Service unavailable: internal body text", { status: 503, authMode: "api_key", mode: DEED_SWITCH_MODE }),
    );
    const result = await call({ transaction_id: ID });
    expect(result.isError).toBe(true);
    const text = textOf(result);
    expect(text).toContain("The properties layer is not available right now. No credit was charged");
    expect(text).not.toContain("internal body text");
    expect(text).not.toMatch(SWITCH_LEAK_PATTERN);
    expect(captureException).not.toHaveBeenCalled();
  });

  it("leaves any other 503 on the normal error path", async () => {
    getTransactionProperties.mockRejectedValueOnce(new ApiHttpError("Service unavailable - try again shortly.", { status: 503, authMode: "api_key" }));
    const result = await call({ transaction_id: ID });
    expect(result.isError).toBe(true);
    expect(textOf(result)).not.toContain("The properties layer is not available right now");
    expect(captureException).toHaveBeenCalled();
  });
  it("turns an API without the route into a plain update message, without flag names and without reporting", async () => {
    getTransactionProperties.mockRejectedValueOnce(new ApiHttpError("Not found", { status: 404, authMode: "api_key" }));
    const result = await call({ transaction_id: ID });
    expect(result.isError).toBe(true);
    const text = textOf(result);
    expect(text).toContain("update the Cenogram MCP server or try this one again later");
    expect(text).toContain("No credit was charged");
    expect(text).not.toMatch(SWITCH_LEAK_PATTERN);
    expect(text).not.toMatch(/DEED_|\/properties|route/);
    expect(captureException).not.toHaveBeenCalled();
  });
});

describe.each(["off", "OFF ", "typo"])("get_transaction_layer with the layer flag %j", (flag) => {
  let client: Client;
  beforeAll(async () => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => undefined);
    client = await connect(flag);
    warn.mockRestore();
  });
  afterAll(async () => { await client.close(); });

  it("does not list or describe the layer", async () => {
    const tool = await layerTool(client);
    expect(tool.layers).toHaveLength(12);
    expect(tool.layers).not.toContain("properties");
    expect(tool.description).toContain("farmland or nature.");
    expect(`${tool.description}\n${tool.layerDescription}`).not.toMatch(/properties|deed/);
  });

  it("rejects the value as outside the enum before any API call", async () => {
    const result = await client.callTool({ name: "get_transaction_layer", arguments: { transaction_id: ID, layer: "properties" } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("Invalid arguments for tool get_transaction_layer");
    expect(getTransactionProperties).not.toHaveBeenCalled();
  });
});
