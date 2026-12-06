// Registration entry point: each tool family lives in tools/<family>.ts and registers in the order below.
// The order of tools/list is part of the contract, so do not reorder the calls.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { experimentalToolsEnabled } from "./free-tools.js";
import { registerTransactionTools } from "./tools/transactions.js";
import { registerLocationTools } from "./tools/locations.js";
import { registerParcelTools } from "./tools/parcels.js";
import { registerPolygonSearchTool } from "./tools/polygon-search.js";
import { registerAreaStatsTools } from "./tools/area-stats.js";
import { registerValuationTools } from "./tools/valuation.js";
import { registerMarketSignalTools } from "./tools/market-signals.js";
import { registerDeveloperAreaTools } from "./tools/developer-area.js";
import { registerTxLayerPermitTools } from "./tools/tx-layer-permits.js";

export { summaryWindowMonths } from "./tools/transactions.js";
export { POINT_EXCLUDED_PARAMS, TERYT_RE, MAX_TERYT_CODES } from "./tools/params.js";

// ── Optional tools flag ────────────────────────────────────────────

// Re-exported: the flag moved to free-tools.ts so error messages can read it without importing the registry.
export { experimentalToolsEnabled };

export function registerTools(server: McpServer, apiKey?: string): void {
  registerTransactionTools(server, apiKey);
  registerLocationTools(server, apiKey);
  registerParcelTools(server, apiKey);
  registerPolygonSearchTool(server, apiKey);
  registerAreaStatsTools(server, apiKey);
  registerValuationTools(server, apiKey);
  // Tools outside the default set (off unless enabled).
  if (experimentalToolsEnabled()) {
    registerMarketSignalTools(server, apiKey);
    registerDeveloperAreaTools(server, apiKey);
  }
  registerTxLayerPermitTools(server, apiKey);
}
