import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ApiHttpError } from "../api-client.js";
import type { CreditInfo, DeedRecord, DeedRecordResponse } from "../api-client.js";
import { DEED_SWITCH_MODE, SWITCH_DELIVERY_TERM, SWITCH_LEAK_PATTERN } from "./guard-tokens.js";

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

function loaded(): DeedRecord {
  const parcel = {
    object_key: "parcel:k-1", kind: "parcel" as const, registry_id: "140101_1.0001.1", parcel_number: "1", area: 500, area_unit: "m2" as const, area_m2: 500,
    land_use: null, mpzp: [], building_type: null, unit_function: null, rooms: null, floor: null, ancillary_area: null,
    building_usable_area: null, price: null, vat: null, address: null,
  };
  const property = (lp: number, share: string, price: number) => ({
    lp, property_type: 1, ownership_type: 1, ownership_share: share, land_area: null,
    land_area_unit: null, land_area_unit_basis: "file" as const, land_area_m2: null, property_price: price,
    property_vat: null, objects: [parcel],
  });
  return {
    id: ID, source_id: "SRC-1", transaction_number: null, state: "loaded", deed: { date: "2025-05-05" },
    header: {
      price_gross: 300000, vat: null, transaction_date: "2025-05-05", transaction_type: 1, market_type: 2,
      seller_type: 3, buyer_type: 3,
    },
    header_mismatch: [],
    source: { version_date: "2026-11-01" },
    property_count: 2, property_count_basis: "explicit", objects_skipped_count: 0,
    properties: [property(1, "1/2", 100000), property(2, "1/4", 200000)] as DeedRecord["properties"],
    representative: null, truncated: false, properties_count: 2, objects_count: 2,
  };
}

const notLoaded = (): DeedRecord => ({
  ...loaded(), state: "not_loaded", header: null, source: null, property_count: null, property_count_basis: null, properties: [],
  properties_count: 0, objects_count: 0,
  representative: {
    price_gross: 300000, vat: null, transaction_type: 1, market_type: 2, seller_type: 3, buyer_type: 3,
    property_type: 1, ownership_type: 1, ownership_share: "1/2", property_area: 500, property_price: 100000,
  },
});

const reply = (data: DeedRecord | null, creditInfo: CreditInfo | null, gated: string[] = []): { data: DeedRecordResponse; creditInfo: CreditInfo | null } =>
  ({ data: { data, gated_fields: gated }, creditInfo });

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

  it("answers with the three tables, the layer line and the cost of four", async () => {
    getTransactionProperties.mockResolvedValueOnce(reply(loaded(), { balance: 96, cost: 4 }));
    const result = await call({ transaction_id: ID });
    expect(result.isError).toBeFalsy();
    const text = textOf(result);
    expect(getTransactionProperties).toHaveBeenCalledWith(ID, "test-api-key");
    expect(text).toContain("This transaction has 2 properties; a search_transactions row shows 1 of 2.");
    for (const name of ["Transakcje:", "Nieruchomości:", "Obiekty:"]) expect(text).toContain(`\n${name}\n|`);
    expect(text).toContain("| 1/2; 1/4 |");
    expect(text).toContain(`\nLayer: properties, transaction_id: ${ID}\n---\nAPI tokens: 96 left (cost 4)`);
    expect(text).not.toContain(SWITCH_DELIVERY_TERM);
    expect(text).not.toContain("parcel:k-1");
    expect(text).not.toContain("undefined");
  });

  it("accepts the camelCase id", async () => {
    getTransactionProperties.mockResolvedValueOnce(reply(loaded(), { balance: 96, cost: 4 }));
    await call({ transactionId: ID });
    expect(getTransactionProperties).toHaveBeenCalledWith(ID, "test-api-key");
  });

  it("shows the refund for a transaction whose deed data is not loaded", async () => {
    getTransactionProperties.mockResolvedValueOnce(reply(notLoaded(), { balance: 100, cost: 4, refunded: 4 }));
    const text = textOf(await call({ transaction_id: ID }));
    expect(text).toContain("is not loaded");
    expect(text).not.toContain("\nNieruchomości:\n|");
    expect(text).toContain("API tokens: 100 left (cost 0, 4 refunded)");
  });

  it("shows the refund for an id no transaction has, as an answer and not an error", async () => {
    getTransactionProperties.mockResolvedValueOnce(reply(null, { balance: 100, cost: 4, refunded: 4 }));
    const result = await call({ transaction_id: ID });
    expect(result.isError).toBeFalsy();
    const text = textOf(result);
    expect(text).toMatch(/^Transaction id not found: /);
    expect(text).toContain("API tokens: 100 left (cost 0, 4 refunded)");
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
