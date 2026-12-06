// Retired tool names stay callable but out of tools/list, by one of two mechanisms:
// (1) alias: the call is rewritten to the replacement, which answers with its own defaults, validation, price, result;
// (2) hidden registration: the old tool stays registered as is (HIDDEN_TOOLS) when its schema or format does not fit.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { ListToolsRequestSchema, type JSONRPCMessage, type ListToolsResult } from "@modelcontextprotocol/sdk/types.js";

export interface ToolAlias {
  /** Tool that receives the call. */
  name: string;
  /** Maps the caller's arguments to the target's; fixed values must override the caller's. */
  mapArgs: (args: Record<string, unknown>) => Record<string, unknown>;
}

// The twelve per-layer tools folded into get_transaction_layer, with the layer each one used to serve.
const TX_LAYER_ALIASES: ReadonlyArray<readonly [string, string]> = [
  ["get_building_breakdown", "buildings"],
  ["get_transaction_flood", "flood"],
  ["get_transaction_heritage", "heritage"],
  ["get_transaction_landslide", "landslide"],
  ["get_transaction_subsurface", "subsurface"],
  ["get_transaction_roads", "roads"],
  ["get_transaction_surroundings", "surroundings"],
  ["get_transaction_transit", "transit"],
  ["get_transaction_permits", "permits"],
  ["get_transaction_planning", "planning"],
  ["get_transaction_farmland", "farmland"],
  ["get_transaction_nature", "nature"],
];

// A Map, not an object: a client-supplied name such as "constructor" must never resolve to a prototype member.
export const TOOL_ALIASES: Map<string, ToolAlias> = new Map<string, ToolAlias>(
  TX_LAYER_ALIASES.map(([retired, layer]) => [retired, { name: "get_transaction_layer", mapArgs: (args) => ({ ...args, layer }) }]),
);

// Mutable on purpose: transport tests add a real tool name to prove the filter on every transport.
export const HIDDEN_TOOLS: Set<string> = new Set<string>([
  "search_by_area",
  "search_by_polygon",
  "search_parcels",
  "list_rental_yield_locations",
  "list_price_spread_locations",
  "list_flood_risk_locations",
  "get_parcel_mpzp",
  "get_parcel_land_class",
]);

type RegisteredListHandler = (request: unknown, extra: unknown) => Promise<ListToolsResult>;

/** Drops hidden names from a `tools/list` page; the same object comes back when nothing is dropped, other fields untouched. */
export function filterHiddenTools(result: ListToolsResult, hidden: ReadonlySet<string>): ListToolsResult {
  if (hidden.size === 0) return result;
  const tools = result.tools.filter((tool) => !hidden.has(tool.name));
  return tools.length === result.tools.length ? result : { ...result, tools };
}

/**
 * Filters the server's own `tools/list` handler (not a transport), so HTTP, stdio and in-memory pairs all
 * get it from the one `createMcpServer` call, and `tools/call` keeps resolving hidden names.
 * Reads the SDK's stored handler (no public getter) and fails loud if an SDK upgrade moves it.
 */
export function hideToolsFromList(server: McpServer, hidden: ReadonlySet<string> = HIDDEN_TOOLS): void {
  const handlers = (server.server as unknown as { _requestHandlers?: Map<string, RegisteredListHandler> })._requestHandlers;
  const registered = handlers?.get("tools/list");
  if (!registered) throw new Error("hideToolsFromList must run after the tools are registered");
  server.server.setRequestHandler(ListToolsRequestSchema, async (request, extra) =>
    filterHiddenTools(await registered(request, extra), hidden),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Returns the message with an aliased `tools/call` redirected; anything else comes back as the same object. */
export function rewriteAliasCall<T extends JSONRPCMessage>(message: T, aliases: ReadonlyMap<string, ToolAlias>): T {
  if (aliases.size === 0) return message;
  const { method, params } = message as { method?: unknown; params?: unknown };
  if (method !== "tools/call" || !isRecord(params) || typeof params.name !== "string") return message;
  const alias = aliases.get(params.name);
  if (!alias) return message;
  // Malformed `arguments` keep their shape: the SDK rejects them for the target exactly as it would for the original.
  const args = params.arguments === undefined ? {} : params.arguments;
  const mapped = isRecord(args) ? alias.mapArgs({ ...args }) : args;
  return { ...message, params: { ...params, name: alias.name, arguments: mapped } };
}

/**
 * Redirects aliased `tools/call` messages before the connected server sees them.
 * Must run after `server.connect(transport)`, which is what installs `transport.onmessage`.
 */
export function wrapTransportForAliases<T extends Transport>(
  transport: T,
  aliases: ReadonlyMap<string, ToolAlias> = TOOL_ALIASES,
): T {
  const connected = transport.onmessage;
  if (!connected) throw new Error("wrapTransportForAliases must run after server.connect(transport)");
  transport.onmessage = (message, extra) => {
    let forwarded = message;
    try {
      forwarded = rewriteAliasCall(message, aliases);
    } catch {
      // A failing mapper must not drop the request (stdio would leave the caller waiting): forward it untouched.
    }
    connected.call(transport, forwarded, extra);
  };
  return transport;
}
