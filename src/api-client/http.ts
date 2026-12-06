// HTTP core of the API client: base URL, auth/header building, fetch helpers, error types and
// credit-info parsing. Every endpoint module in this directory goes through fetchApi/fetchApiPost.
import { fetch, type Response } from "undici";
import { getClientId } from "../client-id.js";
import { authErrorMessage, getAuthMode, specificField, specificMessage, type AuthMode, type ErrorBody } from "../error-messages.js";
import { requestContext } from "../request-context.js";
import { ApiShapeError } from "../response-shape.js";

const BASE_URL = process.env.CENOGRAM_API_URL || "https://cenogram.pl";

// ── Credit info types ───────────────────────────────────────────────

export interface CreditInfo {
  balance: number;
  cost: number;
  // Set only when the server refunded the call (X-Credits-Refunded), e.g. an unmatched `street` page.
  refunded?: number;
}

export interface ApiResponse<T> {
  data: T;
  creditInfo: CreditInfo | null;
}

function extractCreditInfo(res: Response): CreditInfo | null {
  if (!res.headers) return null;
  const balance = parseInt(res.headers.get("X-Credits-Balance") ?? "", 10);
  const cost = parseInt(res.headers.get("X-Credits-Cost") ?? "", 10);
  if (isNaN(balance) || isNaN(cost)) return null;
  const refunded = parseInt(res.headers.get("X-Credits-Refunded") ?? "", 10);
  return isNaN(refunded) ? { balance, cost } : { balance, cost, refunded };
}

// ── OAuth internal auth ────────────────────────────────────────────

// SOH char (\x01) is impossible in base64url or ctx_ keys - used as both prefix and separator.
// Exported so the tool layer can gate on the OAuth channel before decoding (identity logging).
export const OAUTH_CTX_PREFIX = "\x01";

export function encodeOAuthCtx(userId: string, grantId: string): string {
  // \x01{userId}\x01{grantId} - \x01 cannot appear in UUIDs (hex + hyphens only)
  return `${OAUTH_CTX_PREFIX}${userId}${OAUTH_CTX_PREFIX}${grantId}`;
}

// Inverse of encodeOAuthCtx. Returns null for anything that is not a well-formed OAuth context key
// (not \x01-prefixed, missing separator, empty userId, or empty grantId). Mirrors buildHeaders'
// parse below, but returns null on malformed input instead of throwing - the identity-logging caller
// must never crash a tool call, it just omits user_id.
export function decodeOAuthCtx(key: string): { userId: string; grantId: string } | null {
  if (!key.startsWith(OAUTH_CTX_PREFIX)) return null;
  const rest = key.slice(OAUTH_CTX_PREFIX.length);
  const sepIdx = rest.indexOf(OAUTH_CTX_PREFIX);
  if (sepIdx <= 0) return null; // no separator, or empty userId
  const grantId = rest.slice(sepIdx + OAUTH_CTX_PREFIX.length);
  if (!grantId) return null; // empty grantId
  return { userId: rest.slice(0, sepIdx), grantId };
}

// ── Shared HTTP helpers ────────────────────────────────────────────

function buildHeaders(apiKey?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "X-Source": "mcp-server",
    "X-Cenogram-Client-Id": getClientId(),
  };
  const ctx = requestContext.getStore();
  if (ctx?.clientUserAgent) headers["X-MCP-User-Agent"] = ctx.clientUserAgent;
  const key = apiKey ?? process.env.CENOGRAM_API_KEY;
  if (key?.startsWith(OAUTH_CTX_PREFIX)) {
    const rest = key.slice(OAUTH_CTX_PREFIX.length);
    const sepIdx = rest.indexOf(OAUTH_CTX_PREFIX);
    if (sepIdx <= 0) {
      throw new Error("BUG: malformed OAuth context key");
    }
    const internalSecret = process.env.INTERNAL_AUTH_SECRET;
    if (internalSecret) {
      headers["X-Internal-Auth"] = internalSecret;
    }
    headers["X-OAuth-User"] = rest.slice(0, sepIdx);
    headers["X-OAuth-Grant"] = rest.slice(sepIdx + OAUTH_CTX_PREFIX.length);
  } else if (key) {
    headers["Authorization"] = `Bearer ${key}`;
  }
  return headers;
}

/**
 * Reads `Retry-After` as whole seconds. Returns null when the header is absent or
 * unusable, so the caller can stay silent about timing rather than invent a number.
 *
 * RFC 7231 allows either a delta in seconds or an HTTP-date; a proxy in front of the
 * API may send the date form even though the API itself always sends seconds.
 */
export function parseRetryAfterSeconds(headerValue: string | null | undefined): number | null {
  if (!headerValue) return null;
  const raw = headerValue.trim();
  if (/^\d+$/.test(raw)) return Math.max(1, parseInt(raw, 10));
  // Only the date form is left, and every HTTP-date names a weekday and a month. Without that
  // check `Date.parse` happily turns junk like "-5" into a year and invents a wait out of it.
  if (!/[A-Za-z]/.test(raw)) return null;
  const asDate = Date.parse(raw);
  if (Number.isNaN(asDate)) return null;
  return Math.max(1, Math.ceil((asDate - Date.now()) / 1000));
}

/** Turns a delay in seconds into the largest unit that still reads naturally. */
export function formatRetryAfter(seconds: number): string {
  const unit = (value: number, name: string) => `${value} ${name}${value === 1 ? "" : "s"}`;
  if (seconds < 60) return unit(seconds, "second");
  if (seconds < 3600) return unit(Math.ceil(seconds / 60), "minute");
  if (seconds < 86400) return unit(Math.ceil(seconds / 3600), "hour");
  return unit(Math.ceil(seconds / 86400), "day");
}

/**
 * An error response from the API, carrying enough context to tell an expected outcome apart from a
 * failure. The message is unchanged from what the caller has always seen - only the type is new.
 */
export class ApiHttpError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  readonly authMode: AuthMode;
  readonly retryAfterSeconds: number | undefined;
  // 503 `mode` field from the body: lets a handler tell a feature that is switched off apart from
  // other 503s and degrade it on its own terms.
  readonly mode: string | undefined;
  // The API's own sentence, without the "Invalid request:" framing, plus the optional guidance and
  // units it sent along: what a handler needs to rewrite the message for its own channel.
  readonly detail: string | undefined;
  readonly hint: string | undefined;
  readonly candidates: LocationItem[] | undefined;
  // The API sent a full page of candidates, so a longer list may have been cut.
  readonly candidatesCapped: boolean | undefined;
  // Body fields that tell apart answers sharing one status (e.g. two kinds of 429); validated, never free text.
  readonly bodyCode: string | undefined;
  readonly reason: string | undefined;
  readonly reportId: string | undefined;

  constructor(
    message: string,
    opts: {
      status: number;
      code?: string | undefined;
      authMode: AuthMode;
      retryAfterSeconds?: number | undefined;
      mode?: string | undefined;
      detail?: string | undefined;
      hint?: string | undefined;
      candidates?: LocationItem[] | undefined;
      candidatesCapped?: boolean | undefined;
      bodyCode?: string | undefined;
      reason?: string | undefined;
      reportId?: string | undefined;
    },
  ) {
    super(message);
    this.name = "ApiHttpError";
    this.status = opts.status;
    this.code = opts.code;
    this.authMode = opts.authMode;
    this.retryAfterSeconds = opts.retryAfterSeconds;
    this.mode = opts.mode;
    this.detail = opts.detail;
    this.hint = opts.hint;
    this.candidates = opts.candidates;
    this.candidatesCapped = opts.candidatesCapped;
    this.bodyCode = opts.bodyCode;
    this.reason = opts.reason;
    this.reportId = opts.reportId;
  }
}

const MAX_ERROR_CANDIDATES = 5;
const LOCATION_LEVELS: readonly string[] = ["voivodeship", "county", "municipality", "precinct"];
// Codes land inside ready-made tool calls, so anything that does not look like a TERYT code is dropped.
const TERYT_LIKE_CODE = /^\d{2,7}(_\d\.\d{1,5})?$/;

export interface LocationItem {
  code: string;
  name: string;
  typeName: string | null;
  level: "voivodeship" | "county" | "municipality" | "precinct";
  // Name of the parent administrative unit (county for a municipality, etc.); null for voivodeships.
  parent_name: string | null;
}

export interface ParsedLocationCandidates {
  candidates: LocationItem[];
  // Counts the rows received, bad ones included: a full page means the API may have cut a longer list.
  candidatesCapped: boolean;
}

/** Candidate units of a failed location=, tolerant of an older or odd API: bad rows are skipped, not fatal. */
export function parseLocationCandidates(raw: unknown): ParsedLocationCandidates | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: LocationItem[] = [];
  for (const row of raw) {
    if (out.length >= MAX_ERROR_CANDIDATES) break;
    if (typeof row !== "object" || row === null) continue;
    const r = row as Record<string, unknown>;
    if (typeof r.code !== "string" || !TERYT_LIKE_CODE.test(r.code)) continue;
    if (typeof r.name !== "string" || r.name === "") continue;
    if (typeof r.level !== "string" || !LOCATION_LEVELS.includes(r.level)) continue;
    out.push({
      code: r.code,
      name: r.name,
      typeName: typeof r.typeName === "string" ? r.typeName : null,
      level: r.level as LocationItem["level"],
      parent_name: typeof r.parent_name === "string" ? r.parent_name : null,
    });
  }
  return out.length > 0 ? { candidates: out, candidatesCapped: raw.length >= MAX_ERROR_CANDIDATES } : undefined;
}

/**
 * Whether an error is worth reporting to error tracking, as opposed to being an ordinary answer the
 * API is expected to give.
 *
 * An unknown location, an expired trial, a spent allowance or a rate limit are all states of the
 * caller's account or query, not faults - and they were drowning the real failures. They stay
 * visible in the per-call log either way, so nothing is lost by not treating them as incidents.
 *
 * A client-side timeout (ApiTimeoutError) is expected too: the message tells the caller to narrow the query.
 * Kept as failures: every 5xx, anything else that is not an HTTP response at all (transport errors,
 * malformed JSON, plain bugs), and rejected authentication on the OAuth path - the OAuth
 * token was already validated before the call, so a 401/403 there points at a configuration drift on
 * our side rather than at the user.
 */
export function isExpectedApiError(error: unknown): boolean {
  if (error instanceof ApiTimeoutError) return true;
  if (!(error instanceof ApiHttpError)) return false;
  const { status, authMode, code } = error;
  // Contention on the account's record pool is a short, retryable state of the caller's own parallelism.
  if (status >= 500) return status === 503 && code === "record_pool_busy";
  switch (status) {
    case 400:
    case 402:
    case 404:
    case 409:
    case 410:
    case 422:
    case 429:
      return true;
    case 401:
      // A key the user configured can be revoked, expired or simply mistyped - their state to fix.
      return authMode !== "oauth";
    case 403:
      return code === "email_not_verified" || code === "record_pool_exhausted";
    default:
      return false;
  }
}

const SNAKE_TOKEN = /^[a-z][a-z0-9_]{0,63}$/;
const REPORT_ID = /^[0-9a-f]{32}$/;

async function readErrorBody(res: Response): Promise<ErrorBody> {
  try {
    // A valid JSON `null` body must not reach property reads.
    return ((await res.json()) ?? {}) as ErrorBody;
  } catch {
    return {};
  }
}

// An empty, HTML or `null` body behind a 200 is a fault on the API side: one readable error, still reported.
async function readJsonBody<T>(res: Response): Promise<T> {
  let body: unknown;
  try {
    body = await res.json();
  } catch (err) {
    // A timeout that fires while the body streams is the caller's slow query, not a malformed answer.
    const name = err instanceof Error || err instanceof DOMException ? err.name : "";
    if (name === "AbortError" || name === "TimeoutError") throw err;
    throw new ApiShapeError("the body is not valid JSON", { cause: err });
  }
  if (body === null || typeof body !== "object") throw new ApiShapeError("the body holds no data");
  return body as T;
}

/** Only well-formed tokens survive, so a body field can be echoed back into a tool call or a message. */
function bodyTokens(body: ErrorBody): { bodyCode?: string; reason?: string; reportId?: string } {
  const code = typeof body.code === "string" && SNAKE_TOKEN.test(body.code) ? body.code : undefined;
  const reason = typeof body.reason === "string" && SNAKE_TOKEN.test(body.reason) ? body.reason : undefined;
  const reportId = typeof body.report_id === "string" && REPORT_ID.test(body.report_id) ? body.report_id : undefined;
  return { bodyCode: code, reason, reportId };
}

async function handleErrorResponse(res: Response, apiKey?: string, path?: string): Promise<never> {
  const mode = getAuthMode(apiKey ?? process.env.CENOGRAM_API_KEY);
  // 429 has special Retry-After handling - keep dedicated path
  if (res.status === 429) {
    const seconds = parseRetryAfterSeconds(res.headers?.get?.("Retry-After"));
    // Every 429 the API emits is a short rate limit; an exhausted allowance is a 402.
    // Spelling that out stops the caller from reporting a few seconds' wait as "come back later".
    const wait = seconds !== null ? ` Retry in ${formatRetryAfter(seconds)}.` : " Retry shortly.";
    throw new ApiHttpError(
      `Too many requests - this is a rate limit, not an exhausted allowance.${wait}`,
      { status: 429, authMode: mode, retryAfterSeconds: seconds ?? undefined, ...bodyTokens(await readErrorBody(res)) },
    );
  }
  const body = ((await res.json().catch(() => ({}))) ?? {}) as ErrorBody;
  // A 502 (failed compute), 503 (data being prepared, query timeout) or 504 (gateway timeout) may carry Retry-After; keep it on the error, message unchanged.
  const retryAfter = res.status === 502 || res.status === 503 || res.status === 504 ? parseRetryAfterSeconds(res.headers?.get?.("Retry-After")) : null;
  const parsed = parseLocationCandidates(body.candidates);
  throw new ApiHttpError(authErrorMessage(res.status, mode, body, path), {
    status: res.status,
    retryAfterSeconds: retryAfter ?? undefined,
    code: typeof body.error === "string" ? body.error : undefined,
    authMode: mode,
    mode: typeof body.mode === "string" ? body.mode : undefined,
    detail: specificMessage(body) || undefined,
    hint: specificField(body.hint) || undefined,
    candidates: parsed?.candidates,
    candidatesCapped: parsed?.candidatesCapped,
    ...bodyTokens(body),
  });
}

// Only the place keys are trimmed: a blank-only one is dropped, while other keys keep their value as given
// (dropping e.g. parcelId="  " would widen the query to the whole country).
const TRIMMED_PLACE_KEYS: ReadonlySet<string> = new Set(["location", "district"]);

export function toQueryParams(obj: Record<string, string | number | undefined | null>): Record<string, string> {
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v == null) continue;
    const value = TRIMMED_PLACE_KEYS.has(k) && typeof v === "string" ? v.trim() : v;
    if (value !== "") params[k] = String(value);
  }
  return params;
}

// ── HTTP client ─────────────────────────────────────────────────────

// Must exceed the server-side query limit, or the server's error with its narrowing hint never arrives.
export const GET_TIMEOUT_MS = 15_000;

export async function fetchApi<T>(
  path: string,
  params?: Record<string, string>,
  apiKey?: string,
): Promise<ApiResponse<T>> {
  const url = new URL(path, BASE_URL);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== "") url.searchParams.set(k, v);
    }
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), GET_TIMEOUT_MS);

  try {
    const res = await fetch(url.toString(), { signal: controller.signal, headers: buildHeaders(apiKey) });
    if (!res.ok) await handleErrorResponse(res, apiKey);
    return { data: await readJsonBody<T>(res), creditInfo: extractCreditInfo(res) };
  } catch (err) {
    throw toTimeoutError(err, controller.signal, GET_TIMEOUT_MS);
  } finally {
    clearTimeout(timeout);
  }
}

export async function fetchApiPost<T>(
  path: string,
  body: unknown,
  apiKey?: string,
  timeoutMs = 30_000,
): Promise<ApiResponse<T>> {
  const url = new URL(path, BASE_URL);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const headers = buildHeaders(apiKey);
    headers["Content-Type"] = "application/json";

    const res = await fetch(url.toString(), {
      method: "POST",
      signal: controller.signal,
      headers,
      body: JSON.stringify(body),
    });
    if (!res.ok) await handleErrorResponse(res, apiKey, path);
    return { data: await readJsonBody<T>(res), creditInfo: extractCreditInfo(res) };
  } catch (err) {
    throw toTimeoutError(err, controller.signal, timeoutMs);
  } finally {
    clearTimeout(timeout);
  }
}

/** The request outlived its client-side limit: a slow query to narrow, not a fault to report. */
export class ApiTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(
      `The Cenogram API did not answer within ${Math.ceil(timeoutMs / 1000)} s. Narrow the query (add a location, teryt or date range) and retry.`,
    );
    this.name = "ApiTimeoutError";
  }
}

// Our own abort (or a runtime-level timeout) becomes a readable error; anything else passes through untouched.
function toTimeoutError(err: unknown, signal: AbortSignal, timeoutMs: number): unknown {
  const name = err instanceof Error || err instanceof DOMException ? err.name : "";
  if (signal.aborted || name === "AbortError" || name === "TimeoutError") return new ApiTimeoutError(timeoutMs);
  return err;
}
