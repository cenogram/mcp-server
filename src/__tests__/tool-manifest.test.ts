import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect, beforeAll } from "vitest";
import { HIDDEN_TOOLS } from "../tool-aliases.js";
import {
  MANIFEST_REGEN_COMMAND,
  collectToolManifest,
  renderToolManifest,
  type ToolManifest,
} from "../tool-manifest.js";

// tool-manifest.json is committed and read by tooling outside this package. This pins it to what
// registerTools declares now; the catalog below changes only together with a deliberate tool change.

const manifestPath = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "tool-manifest.json");

// Every registered tool, hidden ones and flag-gated ones included.
const ALL_TOOLS = [
  "compare_locations", "estimate_land_value", "estimate_value", "get_area_report", "get_demographics",
  "get_flood_risk", "get_infrastructure_signals", "get_market_overview", "get_offer_market",
  "get_parcel_land_class", "get_parcel_mpzp", "get_parcel_report", "get_permits_in_area",
  "get_price_distribution", "get_price_spread", "get_price_statistics", "get_primary_market_in_area", "get_rental_yield",
  "get_transaction_layer", "list_coverage", "list_developer_investments", "list_flood_risk_locations",
  "list_locations", "list_parcels_in_area", "list_price_spread_locations", "list_rental_yield_locations",
  "resolve_parcel", "search_by_area", "search_by_polygon", "search_parcels", "search_transactions",
];

// Registered only inside the flag gate. get_permits_in_area and get_transaction_layer register after
// that block, so they are default tools; a text scan from the gate to end of file wrongly counts them.
const EXPERIMENTAL_TOOLS = [
  "get_area_report", "get_flood_risk", "get_offer_market", "get_price_spread", "get_primary_market_in_area", "get_rental_yield",
  "list_coverage", "list_developer_investments", "list_flood_risk_locations",
  "list_price_spread_locations", "list_rental_yield_locations",
];

describe("tool manifest", () => {
  let manifest: ToolManifest;

  beforeAll(async () => {
    manifest = await collectToolManifest();
  });

  it("matches the committed tool-manifest.json byte for byte", () => {
    const onDisk = readFileSync(manifestPath, "utf8");
    const fresh = renderToolManifest(manifest);
    expect(onDisk === fresh, `tool-manifest.json is stale; regenerate it with: ${MANIFEST_REGEN_COMMAND}`).toBe(true);
  });

  it("lists every registered tool, sorted by name", () => {
    const names = manifest.tools.map((t) => t.name);
    expect(names).toEqual([...ALL_TOOLS].sort());
    expect(names).toEqual([...names].sort());
  });

  it("marks exactly the flag-gated tools as experimental", () => {
    const experimental = manifest.tools.filter((t) => t.experimental).map((t) => t.name);
    expect(experimental).toEqual([...EXPERIMENTAL_TOOLS].sort());
  });

  it("marks exactly the tools hidden from tools/list as hidden", () => {
    const hidden = manifest.tools.filter((t) => t.hidden).map((t) => t.name);
    expect(hidden).toEqual([...HIDDEN_TOOLS].sort());
  });

  it("carries a JSON Schema object for every tool, hidden and experimental ones included", () => {
    for (const tool of manifest.tools) {
      expect(tool.inputSchema, tool.name).toMatchObject({ type: "object" });
    }
    const byArea = manifest.tools.find((t) => t.name === "search_by_area");
    expect(byArea?.hidden).toBe(true);
    expect(Object.keys((byArea?.inputSchema as { properties: object }).properties).length).toBeGreaterThan(0);
  });

  it("exposes the validation constants the handlers use", () => {
    expect(manifest.constants).toEqual({
      pointExcludedParams: ["location", "teryt", "street", "buildingNumber", "parcelId"],
      terytPattern: String.raw`^(\d{2}|\d{4}|\d{6}|\d{6}_\d|\d{6}_\d\.\d{4})$`,
      maxTerytCodes: 10,
    });
  });

  it("ignores the caller's environment and restores it", async () => {
    const keys = ["CENOGRAM_EXPERIMENTAL_TOOLS", "DEED_RECORD_MCP", "MCP_TRANSPORT"] as const;
    const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "0";
    process.env.DEED_RECORD_MCP = "off";
    process.env.MCP_TRANSPORT = "http";
    try {
      const again = await collectToolManifest();
      expect(renderToolManifest(again)).toBe(renderToolManifest(manifest));
      expect(process.env.CENOGRAM_EXPERIMENTAL_TOOLS).toBe("0");
      expect(process.env.DEED_RECORD_MCP).toBe("off");
      expect(process.env.MCP_TRANSPORT).toBe("http");
    } finally {
      for (const k of keys) {
        if (prev[k] === undefined) delete process.env[k];
        else process.env[k] = prev[k];
      }
    }
  });

  it("leaves unset variables unset after the run", async () => {
    const keys = ["CENOGRAM_EXPERIMENTAL_TOOLS", "DEED_RECORD_MCP", "MCP_TRANSPORT"] as const;
    const prev = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    for (const k of keys) delete process.env[k];
    try {
      const again = await collectToolManifest();
      expect(renderToolManifest(again)).toBe(renderToolManifest(manifest));
      for (const k of keys) expect(process.env[k]).toBeUndefined();
    } finally {
      for (const k of keys) {
        if (prev[k] === undefined) delete process.env[k];
        else process.env[k] = prev[k];
      }
    }
  });
});
