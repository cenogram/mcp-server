import { ApiHttpError, type LocationItem } from "./api-client.js";
import { requiresCountyCode, terytArgForTool, type TerytTool } from "./teryt-calls.js";
import { ECHO_MAX_CHARS, oneLine, sanitizeInput } from "./sanitize-input.js";

// The API words a failed location= neutrally and points at REST paths this channel does not have.
// Here those paths become tool calls, and the units the API names get ready-to-run calls.

export type LocationErrorTool = Exclude<TerytTool, "search_transactions"> | "resolve_parcel";
// Also covers search_transactions: its unknown name is an empty 200 page, never a 400.
export type CandidateTool = TerytTool | "resolve_parcel";

export interface LocationErrorQuery {
  location?: string | undefined;
}

type FailedCall = Pick<ApiHttpError, "status" | "detail" | "hint" | "candidates"> & { candidatesCapped?: boolean | undefined };

const LOOKUP_PATH_RE = /\/api(?:\/v1)?\/locations\?search=<fragment>/g;
const PARCELS_PATH_RE = /(?:GET )?\/api(?:\/v1)?\/parcels\?([^\s)]+)/g;
const UNKNOWN_LOCATION_RE = /^(Unknown location: )(.+?)((?:\. Look up .*)?)$/s;

// Metric of the one coverage catalog (list_coverage) that lists the places each tool answers for.
const CATALOG_METRIC: Partial<Record<LocationErrorTool, string>> = {
  get_rental_yield: "rental_yield",
  get_price_spread: "price_spread",
};

function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

// The API echoes the name the caller sent, so it is a caller value: one line and no <> wherever it is printed.
function unknownName(detail: string, query: LocationErrorQuery): string | undefined {
  const raw = UNKNOWN_LOCATION_RE.exec(detail)?.[2] ?? query.location;
  const name = raw === undefined ? "" : sanitizeInput(raw, ECHO_MAX_CHARS);
  return name || undefined;
}

function echoedAsOneLine(detail: string): string {
  return detail.replace(UNKNOWN_LOCATION_RE, (_m, head: string, name: string, tail: string) => head + sanitizeInput(name, ECHO_MAX_CHARS) + tail);
}

function searchCall(name: string | undefined): string {
  return `list_locations(search=${name !== undefined ? JSON.stringify(name) : '"<name>"'})`;
}

// The replacement is a callback: a name containing $&, $' or $$ must come out verbatim.
function translatePaths(text: string, name: string | undefined): string {
  return text
    .replace(LOOKUP_PATH_RE, () => searchCall(name))
    .replace(PARCELS_PATH_RE, (_m, qs: string) => {
      const args = qs.split("&").map((pair) => {
        const eq = pair.indexOf("=");
        return eq < 0 ? pair : `${pair.slice(0, eq)}="${pair.slice(eq + 1)}"`;
      });
      return `list_parcels_in_area(${args.join(", ")})`;
    });
}

function candidateLines(tool: CandidateTool, candidates: LocationItem[]): string[] {
  const lines: string[] = [];
  for (const c of candidates) {
    const typeSuffix = c.typeName ? ` (${c.typeName})` : "";
    const parentSuffix = c.parent_name ? `, ${c.parent_name}` : "";
    lines.push(`  ${c.code} - ${c.name}${typeSuffix}${parentSuffix}`);
    if (tool === "resolve_parcel") continue;
    const arg = terytArgForTool(tool, c, "municipality");
    if (arg) lines.push(`      ${tool}(teryt="${arg}")`);
  }
  return lines;
}

/** The "closest matches" block of a failed location=, shared with replies that only suspect a wrong name. */
export function closestMatchesBlock(tool: CandidateTool, name: string | undefined, candidates: LocationItem[], capped: boolean): string[] {
  const lines = ["Closest matches by name:", ...candidateLines(tool, candidates)];
  // A full page from the API may be only the head of a longer list.
  if (capped) lines.push(`More matches may exist: ${searchCall(name)}`);
  return lines;
}

/** Tool-channel wording of a failed location= (400/404); null when the API's text needs no
 * rewriting and the caller keeps the message it has. */
export function formatLocationError(tool: LocationErrorTool, query: LocationErrorQuery, err: FailedCall): string | null {
  if (err.status !== 400 && err.status !== 404) return null;

  const terytTool = tool === "resolve_parcel" ? undefined : tool;
  const received = terytTool ? (err.candidates ?? []) : [];
  // A voivodeship code is no use to a tool that starts at county level.
  const usable = received.filter((c) => !(c.level === "voivodeship" && terytTool && requiresCountyCode(terytTool)));
  // Without the API's sentence (dropped as too long, or absent) the candidates still carry the answer.
  if (!err.detail && usable.length === 0) return null;

  const detail = err.detail ?? "";
  const name = unknownName(detail, query);
  const base = err.detail
    ? translatePaths(echoedAsOneLine(oneLine(err.detail)), name)
    : err.status === 404 ? "Location not found." : "ambiguous location.";
  // With candidates the generic "pass the code" hint is superseded by the ready calls below.
  const translatedHint = received.length === 0 && err.hint ? translatePaths(oneLine(err.hint), name) : undefined;
  const hint = translatedHint && !base.includes(translatedHint) ? translatedHint : undefined;

  const rewritten = base !== err.detail || usable.length > 0 || (hint !== undefined && hint !== err.hint);
  if (!rewritten) return null;

  const first = err.status === 400 ? `Invalid request: ${base}` : base;
  const lines = [hint ? `${sentence(first)} ${hint}` : first];
  if (usable.length > 0) lines.push(...closestMatchesBlock(tool, name, usable, err.candidatesCapped === true));

  // Only an unknown name (404) needs the catalog; a 400 is an ambiguous name and the candidates are the way out.
  const metric = CATALOG_METRIC[tool];
  if (metric && err.status === 404) {
    const search = JSON.stringify(name ?? "<name>");
    lines.push(`list_coverage(metric="${metric}", search=${search}) lists the cities with data; a county or gmina teryt= also works.`);
  }
  return lines.join("\n");
}

/** Runs one API call and, on a 400/404 about the location, rethrows it worded for tool callers. */
export async function withLocationErrors<T>(
  tool: LocationErrorTool,
  query: LocationErrorQuery,
  fn: () => Promise<T>,
): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ApiHttpError) {
      const text = formatLocationError(tool, query, error);
      if (text) {
        throw new ApiHttpError(text, {
          status: error.status,
          code: error.code,
          authMode: error.authMode,
          retryAfterSeconds: error.retryAfterSeconds,
          mode: error.mode,
          detail: error.detail,
          hint: error.hint,
          candidates: error.candidates,
          candidatesCapped: error.candidatesCapped,
        });
      }
    }
    throw error;
  }
}
