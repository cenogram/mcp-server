// Optional-tools flag and the tools that stay usable at an empty balance. Lives apart from tools.ts so
// error messages and the credit footer can name the same set without importing the tool registry.

/** Whether tools outside the default set are registered. Read once, at registration time. */
export function experimentalToolsEnabled(): boolean {
  return process.env.CENOGRAM_EXPERIMENTAL_TOOLS === "1";
}

/**
 * Whether the per-transaction properties layer is offered. Read once, at registration time.
 * Unset = on; `accounts` = on (the API decides per account); any other value = off, with a warning.
 */
export function deedRecordLayerEnabled(): boolean {
  const raw = process.env.DEED_RECORD_MCP;
  if (raw === undefined) return true;
  const value = raw.trim().toLowerCase();
  if (value === "on" || value === "accounts") return true;
  if (value !== "off") console.error(`DEED_RECORD_MCP=${JSON.stringify(raw)} is not one of off, accounts, on; the properties layer stays off.`);
  return false;
}

const BASE_FREE_TOOLS = ["list_locations", "resolve_parcel"];
// Only listed names: the three retired catalogs stay free and callable but are not advertised here.
const EXPERIMENTAL_FREE_TOOLS = ["list_coverage"];

// Each of these calls a discovery route the server prices at 0, so an empty balance does not stop it.
// Add a tool here only after checking its route's price; the list is shown to users who ran out of tokens.
export function freeToolNames(): string[] {
  return experimentalToolsEnabled() ? [...BASE_FREE_TOOLS, ...EXPERIMENTAL_FREE_TOOLS] : [...BASE_FREE_TOOLS];
}
