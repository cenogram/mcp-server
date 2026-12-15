import { describe, it, expect, afterEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { registerTools } from "../tools.js";
import { HIDDEN_TOOLS } from "../tool-aliases.js";
import { createMcpServer } from "../index.js";
import { RecordingServer } from "../tool-manifest.js";

// Guards the contract `scripts/generate-tool-reference.ts` relies on: registering tools onto a
// recorder captures name/description/schema, and the experimental flag is the dividing line for
// what the generated TOOLS.md includes. If registerTools' shape or the flag gate changes, the
// docs generator would silently drift — this catches it.

// The recorder is the one the generator itself uses.
function record(): RecordingServer {
  return new RecordingServer();
}

const EXPERIMENTAL = [
  "get_rental_yield", "list_rental_yield_locations",
  "get_price_spread", "list_price_spread_locations",
  "get_offer_market",
  "get_flood_risk", "list_flood_risk_locations",
  "list_coverage",
  "list_developer_investments",
  "get_primary_market_in_area",
  "get_area_report",
];

describe("tool reference generator contract", () => {
  afterEach(() => { delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS; });

  it("captures a non-empty set with usable metadata when the flag is off", () => {
    delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    const rec = record();
    registerTools(rec as unknown as Parameters<typeof registerTools>[0]);

    expect(rec.tools.length).toBeGreaterThan(10);
    const search = rec.tools.find((t) => t.name === "search_transactions");
    expect(search).toBeDefined();
    expect(search!.description.length).toBeGreaterThan(0);
    expect(search!.schema && Object.keys(search!.schema).length).toBeGreaterThan(0);
  });

  it("omits flag-gated tools when the flag is off (what TOOLS.md documents)", () => {
    delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    const rec = record();
    registerTools(rec as unknown as Parameters<typeof registerTools>[0]);
    const names = rec.tools.map((t) => t.name);
    for (const exp of EXPERIMENTAL) expect(names).not.toContain(exp);
  });

  it("includes flag-gated tools when the flag is on (proves the flag is the dividing line)", () => {
    process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
    const rec = record();
    registerTools(rec as unknown as Parameters<typeof registerTools>[0]);
    const names = rec.tools.map((t) => t.name);
    for (const exp of EXPERIMENTAL) expect(names).toContain(exp);
  });

  it("documents exactly the names tools/list shows by default (hidden names filtered like the generator does)", async () => {
    delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    const rec = record();
    registerTools(rec as unknown as Parameters<typeof registerTools>[0]);
    const documented = rec.tools.map((t) => t.name).filter((n) => !HIDDEN_TOOLS.has(n)).sort();

    const server = createMcpServer("test-api-key");
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "reference-client", version: "1.0.0" });
    await client.connect(clientTransport);
    const listed = (await client.listTools()).tools.map((t) => t.name).sort();
    await client.close();

    expect(documented).toEqual(listed);
    for (const hidden of ["search_by_area", "search_by_polygon", "search_parcels"]) expect(documented).not.toContain(hidden);
  });
});
