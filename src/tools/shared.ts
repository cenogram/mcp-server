// Helpers used by more than one tool family: reply builders, error handling and the empty-result echo.
import { Sentry } from "../sentry.js";
import { decodeOAuthCtx, isExpectedApiError, OAUTH_CTX_PREFIX } from "../api-client.js";
import { signupUrl } from "../error-messages.js";
import { isHttpMode } from "../transport-mode.js";
import { sanitizeForLog } from "../auth-dispatch.js";
import { sanitizeInput } from "../sanitize-input.js";

// Short stand-in for the registry-wide price caveat inside tool descriptions.
export const MARKET_NOTE = "Price stats exclude fractional-share deeds, non-market deeds and deeds whose price also covers other property and cannot be split off.";

export function textResponse(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

export function errorResponse(text: string) {
  return { content: [{ type: "text" as const, text }], isError: true };
}

const hasValue = (v: unknown) => (typeof v === "string" ? v.trim() !== "" : v !== undefined && v !== null && v !== false);

// An explicit blank name (not an omitted one) must not read as "no place": the call would run unscoped.
// Another locator in the same call (teryt, a point, a shape) already names the area, so it wins.
export function blankLocationError(location: unknown, ...otherLocators: unknown[]): string | null {
  if (typeof location !== "string" || location.trim() !== "") return null;
  if (otherLocators.some(hasValue)) return null;
  return "location is blank. Pass a place name (e.g. 'Warszawa') or a TERYT code in teryt, or leave location out.";
}

export function parseIsoDate(s: string): { y: number; m: number; d: number } | null {
  const mt = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!mt) return null;
  const y = Number(mt[1]), m = Number(mt[2]), d = Number(mt[3]);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? { y, m, d } : null;
}

// Paging/ordering/row-detail knobs do not narrow the matched set; every other tool parameter is a filter.
const NON_FILTER_PARAMS = new Set(["limit", "sort", "order", "page", "summaryOnly", "groupBy", "polygon", "format"]);
const FILTER_ECHO_MAX_CHARS = 80;
const BUILDING_NOT_PLOT_TIP =
  "Tip: building = building sold without land; for a house with its plot use propertyType=developed_land.";
const STREET_LITERAL_TIP =
  "Tip: street matching is literal - give the nominative with Polish diacritics (e.g. 'Karmelicka', not 'Karmelickiej').";
// With a building number the API folds case and diacritics, so only inflection still misses.
const STREET_NOMINATIVE_TIP =
  "Tip: with a building number the street ignores case and diacritics but is not inflected - give the nominative (e.g. 'Karmelicka', not 'Karmelickiej').";

// Unset values and a boolean false are the same as omitted, so they echo identically.
export function echoValue(v: unknown): string | null {
  if (v == null || v === false) return null;
  if (v === true) return "true";
  if (Array.isArray(v)) {
    const items = v.map(echoValue).filter((x): x is string => x != null);
    return items.length > 0 ? items.join(",") : null;
  }
  const s = sanitizeInput(String(v), FILTER_ECHO_MAX_CHARS);
  return s === "" ? null : s;
}

// Appended after an empty result: shows the filters that were actually applied, so a wrong value is visible.
// Defaults of unset filters get their own line; dates:false when the reply already prints its period (groupBy).
export function emptyResultEcho(params: Record<string, unknown>, opts: { dates?: boolean } = {}): string {
  const used: string[] = [];
  for (const [name, value] of Object.entries(params)) {
    if (NON_FILTER_PARAMS.has(name)) continue;
    const shown = echoValue(value);
    if (shown != null) used.push(`${name}=${shown}`);
  }
  const lines = [`Filters used: ${used.length > 0 ? used.join(", ") : "none"}`];
  if (params.propertyType === "building") lines.push(BUILDING_NOT_PLOT_TIP);
  if (typeof params.street === "string" && params.street.trim() !== "") {
    const hasNumber = typeof params.buildingNumber === "string" && params.buildingNumber.trim() !== "";
    lines.push(hasNumber ? STREET_NOMINATIVE_TIP : STREET_LITERAL_TIP);
  }
  const defaults: string[] = [];
  if (echoValue(params.transactionType) == null) defaults.push("transactionType=all");
  if (opts.dates !== false && echoValue(params.dateFrom) == null && echoValue(params.dateTo) == null) defaults.push("dates=all");
  if (defaults.length > 0) lines.push(`Defaults applied: ${defaults.join(", ")}`);
  return `\n${lines.join("\n")}`;
}

// An empty reply must keep opening with "No " (clients tell empty from non-empty by that prefix), so
// notes go after the formatter's text; row notes apply only to a reply that lists rows.
export function listReplyNotes(list: string, params: Record<string, unknown>, rowNotes: string, echo?: { dates?: boolean }): string {
  if (list.startsWith("No ")) return emptyResultEcho(params, echo);
  return list.startsWith("Found ") ? rowNotes : "";
}

// Two very different situations produce a missing key, and the old wording described both as
// a defect. On stdio it is the ordinary state of someone who has not got a key yet - telling
// them to file a bug sends them nowhere. Over HTTP the auth context is established before any
// tool runs, so its absence really is a defect on our side.
export function requireApiKey(apiKey: string | undefined): asserts apiKey is string {
  if (!apiKey) {
    if (isHttpMode()) {
      throw new Error(
        "Missing auth context on the hosted server - this is a bug on our side, not something " +
        "you can fix. Please report it: https://github.com/cenogram/mcp-server/issues",
      );
    }
    throw new Error(
      `No Cenogram API key configured. Get a free key at ${signupUrl()}, then add it to your ` +
      'MCP config: "env": { "CENOGRAM_API_KEY": "cngrm_..." }',
    );
  }
}

// Decode the caller identity from the auth context, for logging + Sentry only.
// user_id carries two shapes: a UUID for OAuth callers, the key prefix otherwise. key_prefix stays a
// separate field so a log consumer can tell the channel apart; the two shapes are visually distinct too.
function decodeAuthIdentity(apiKey: string | undefined): { userId: string | null; keyPrefix: string | null } {
  if (!apiKey) return { userId: null, keyPrefix: null };
  // Gate on the \x01 prefix BEFORE the slice fallback: a malformed OAuth ctx (decode = null) must not fall
  // through to apiKey.slice(0,4), which would leak the raw \x01 control byte into the logs/Sentry. Keep the
  // stable "oauth" label (the previous extractKeyPrefix returned "oauth" for any \x01-prefixed key).
  if (apiKey.startsWith(OAUTH_CTX_PREFIX)) {
    const oauth = decodeOAuthCtx(apiKey);
    return { userId: oauth ? sanitizeForLog(oauth.userId) : null, keyPrefix: "oauth" };
  }
  if (apiKey.startsWith("cngrm_")) return { userId: null, keyPrefix: apiKey.slice(0, 10) };
  return { userId: null, keyPrefix: apiKey.slice(0, 4) };
}

// A real failure whose text is already written for the model: thrown so the call log says
// success=false, answered verbatim (no "Error: " prefix). `cause` decides if it goes to Sentry.
export class HandledToolFailure extends Error {
  constructor(text: string, readonly cause: unknown) {
    super(text);
  }
}

// `fn` may set isError itself. That is not a protocol failure: the JSON-RPC call succeeded and the
// text says what went wrong. A handler uses it to answer a condition it recognises — a source it
// depends on being temporarily unavailable, say — in words the caller can act on, instead of
// throwing and being reported as a fault of ours.
export async function withErrorHandling(
  toolName: string,
  apiKey: string | undefined,
  fn: () => Promise<{ content: { type: "text"; text: string }[]; isError?: boolean }>,
) {
  const start = Date.now();
  let success = true;
  const { userId, keyPrefix } = decodeAuthIdentity(apiKey);
  // Per-call scope (NOT global Sentry.setUser): the process is shared across concurrent HTTP requests.
  // withScope forks the current scope, kept per-call via the OTel async-context strategy, so
  // captureException inside binds the right user even across awaits; withScope returns the callback's
  // return value (incl. the Promise).
  return await Sentry.withScope(async (scope) => {
    const identity = userId ?? keyPrefix;
    if (identity) scope.setUser({ id: identity });
    try {
      return await fn();
    } catch (error) {
      success = false;
      // An unknown location, a spent allowance or a rate limit is an answer, not an incident, and
      // reporting them made the genuine failures impossible to spot. The stderr line below still
      // records every one of them with success=false.
      const original = error instanceof HandledToolFailure ? error.cause : error;
      if (!isExpectedApiError(original)) {
        Sentry.captureException(original, { tags: { tool: toolName, error_layer: "tool_execution" } });
      }
      if (error instanceof HandledToolFailure) {
        return { content: [{ type: "text" as const, text: error.message }], isError: true };
      }
      const message = error instanceof Error ? error.message : String(error);
      return { content: [{ type: "text" as const, text: `Error: ${message}` }], isError: true };
    } finally {
      process.stderr.write(
        JSON.stringify({
          level: "info",
          evt: "tool.call",
          tool: toolName,
          key_prefix: keyPrefix,
          user_id: userId ?? keyPrefix,
          duration_ms: Date.now() - start,
          success,
        }) + "\n",
      );
    }
  });
}

/** The part of `s` that can be searched: letters and digits. */
export function wordCharCount(s: string): number {
  return (s.match(/[\p{L}\p{N}]/gu) ?? []).length;
}
