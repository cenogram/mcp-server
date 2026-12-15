import { describe, it, expect } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { NON_READ_ONLY_TOOLS } from "./read-only-exceptions.js";

// Explicit annotation booleans are expected on every tool; a new tool without them fails here.
// Parcel tools that may look a parcel up in an external source on a miss declare openWorldHint true.
// The flag is read at registration time, so the server is built after setting the env.
const OPEN_WORLD_TOOLS = new Set(["resolve_parcel", "get_parcel_report"]);

async function listWithExperimentalTools(): Promise<Tool[]> {
  const prev = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
  process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
  try {
    const { createMcpServer } = await import("../index.js");
    const server = createMcpServer("test-api-key");
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "annotations-client", version: "1.0.0" });
    await client.connect(clientTransport);
    const { tools } = await client.listTools();
    return tools;
  } finally {
    if (prev === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prev;
  }
}

describe("tool annotations", () => {
  it("declares a title and explicit boolean read/destructive/open-world hints on every tool, openWorldHint true only on parcel tools with an external lookup", async () => {
    const tools = await listWithExperimentalTools();
    expect(tools.length).toBe(23);
    // Experimental tools must be in the listing, otherwise the guard silently skips them.
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(["get_rental_yield", "list_coverage", "get_primary_market_in_area", "get_area_report"]));

    for (const tool of tools) {
      const a = tool.annotations ?? {};
      for (const key of ["readOnlyHint", "destructiveHint", "openWorldHint"] as const) {
        expect(typeof a[key], `${tool.name}: annotations.${key} must be a boolean`).toBe("boolean");
      }
      expect(typeof a.title === "string" && a.title.trim().length > 0, `${tool.name}: annotations.title must be a non-empty string`).toBe(true);
      const expected = OPEN_WORLD_TOOLS.has(tool.name);
      expect(a.openWorldHint, `${tool.name}: openWorldHint must be ${expected}`).toBe(expected);
    }
    for (const name of OPEN_WORLD_TOOLS) expect(tools.map((t) => t.name)).toContain(name);
  });

  it("declares readOnlyHint false on exactly the listed exceptions and destructiveHint false everywhere", async () => {
    const tools = await listWithExperimentalTools();
    const notReadOnly = tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => t.name);
    expect(new Set(notReadOnly)).toEqual(NON_READ_ONLY_TOOLS);
    for (const tool of tools) expect(tool.annotations?.destructiveHint, `${tool.name}: destructiveHint`).toBe(false);
  });
});
