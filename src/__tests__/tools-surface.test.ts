// Safety net for splitting tools.ts: the public export surface and the tool registration order.
// Pitfall: tools/list order is a contract, so the expected lists below are literal, never derived.
import { describe, it, expect, afterEach } from "vitest";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as toolsModule from "../tools.js";
import { RecordingServer } from "../tool-manifest.js";

const PINNED_ENV = ["CENOGRAM_EXPERIMENTAL_TOOLS", "DEED_RECORD_MCP", "MCP_TRANSPORT"] as const;

const EXPECTED_EXPORTS: Record<string, string> = {
  MAX_TERYT_CODES: "number",
  POINT_EXCLUDED_PARAMS: "object",
  TERYT_RE: "object",
  experimentalToolsEnabled: "function",
  registerTools: "function",
  summaryWindowMonths: "function",
};

const DEFAULT_ORDER = [
  "search_transactions",
  "get_price_statistics",
  "get_price_distribution",
  "search_by_area",
  "get_market_overview",
  "list_locations",
  "search_parcels",
  "resolve_parcel",
  "get_parcel_report",
  "get_parcel_land_class",
  "get_parcel_mpzp",
  "list_parcels_in_area",
  "search_by_polygon",
  "compare_locations",
  "get_demographics",
  "get_infrastructure_signals",
  "estimate_value",
  "estimate_land_value",
  "get_transaction_layer",
  "get_permits_in_area",
];

const EXPERIMENTAL_ORDER = [
  "search_transactions",
  "get_price_statistics",
  "get_price_distribution",
  "search_by_area",
  "get_market_overview",
  "list_locations",
  "search_parcels",
  "resolve_parcel",
  "get_parcel_report",
  "get_parcel_land_class",
  "get_parcel_mpzp",
  "list_parcels_in_area",
  "search_by_polygon",
  "compare_locations",
  "get_demographics",
  "get_infrastructure_signals",
  "estimate_value",
  "estimate_land_value",
  "get_rental_yield",
  "list_rental_yield_locations",
  "get_price_spread",
  "get_offer_market",
  "list_price_spread_locations",
  "get_flood_risk",
  "list_flood_risk_locations",
  "list_coverage",
  "list_developer_investments",
  "get_primary_market_in_area",
  "get_area_report",
  "get_transaction_layer",
  "get_permits_in_area",
];

const saved = Object.fromEntries(PINNED_ENV.map((k) => [k, process.env[k]]));

afterEach(() => {
  for (const k of PINNED_ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

// Flags are read at registration time, so each recording pins the env it runs under.
function recordOrder(experimental: boolean): string[] {
  for (const k of PINNED_ENV) delete process.env[k];
  if (experimental) process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
  const recorder = new RecordingServer();
  toolsModule.registerTools(recorder as unknown as McpServer);
  return recorder.tools.map((t) => t.name);
}

describe("tools module surface", () => {
  it("exports exactly the documented names with their runtime types", () => {
    const actual = Object.fromEntries(Object.keys(toolsModule).sort().map((k) => [k, typeof (toolsModule as Record<string, unknown>)[k]]));
    expect(actual).toEqual(EXPECTED_EXPORTS);
  });
});

describe("registerTools registration order", () => {
  it("registers the default set in a fixed order with the flag off", () => {
    expect(recordOrder(false)).toEqual(DEFAULT_ORDER);
  });

  it("registers flagged tools between the valuation and transaction-layer tools with the flag on", () => {
    expect(recordOrder(true)).toEqual(EXPERIMENTAL_ORDER);
  });
});
