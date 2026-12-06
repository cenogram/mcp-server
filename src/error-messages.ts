import { freeToolNames } from "./free-tools.js";
import { channelSrc } from "./transport-mode.js";
import { oneLine } from "./sanitize-input.js";

// SOH char (\x01) - must match OAUTH_CTX_PREFIX in api-client/http.ts
const OAUTH_CTX_PREFIX = "\x01";

export type AuthMode = "oauth" | "api_key" | "stdio_env" | "none";

export function getAuthMode(apiKey?: string): AuthMode {
  if (!apiKey) return "none";
  if (apiKey.startsWith(OAUTH_CTX_PREFIX)) return "oauth";
  if (apiKey.startsWith("cngrm_")) return "api_key";
  return "stdio_env";
}

// Informational page with free signup, no checkout - reachable without an account, unlike /ustawienia.
// The `src` tag is built here, not taken from the API's signup_url; a function so it follows the
// active transport at call time.
export function signupUrl(): string {
  return `https://cenogram.pl/mcp?src=${channelSrc()}`;
}

export interface ErrorBody {
  error?: string;
  message?: string;  // validation errors: { statusCode, error: "Bad Request", message: "..." }
  currentBalance?: number;
  creditsRequired?: number;
  tokensReturnAt?: string; // 402: ISO time at which the balance is restored
  upgrade?: string;   // 402 trial_expired: where the caller's owner can lift the block
  successor?: string; // 410: path that replaced the retired one
  mode?: string;      // 503: which feature is switched off
  hint?: string;      // 400: what the caller should change, sent next to `error`
  candidates?: unknown; // 400/404 of a failed location=: units whose name resembles the one asked for
  reason?: string;      // 503 (504 from older API versions) of the polygon search: "timeout"
  retry_after_seconds?: number;
  code?: string;        // machine code next to `error` (429/502/504 of the area report)
  report_id?: string;   // the report a 429/502/504 of the area report refers to
  limit?: number;         // 403 record_pool_exhausted: pool size of the account
  used?: number;
  remaining?: number;
  requested_new?: number; // new slots the call would need
  resets_at?: string;     // ISO time at which the next slot frees up
}

const SPATIAL_PATH = "/api/v1/transactions/spatial";

/**
 * The API's own wording for this failure, when it has one.
 *
 * Convention across the API: `message` is human-readable, `error` is a code or category, so
 * `message` wins and `error` is the fallback. Three body shapes reach us:
 *   1. Custom reply.send: { error: "Maximum 5 districts allowed" } - only `error`
 *   2. Thrown plain obj via the global handler: { statusCode, message: "..." } - only `message`
 *   3. Validation: { statusCode, error: "<ErrorClassName>", message: "body/x ..." } - `error` is a class name
 * Anything longer than 500 chars is dropped rather than truncated - a half-sentence misleads.
 * Line breaks are folded away: the text is echoed into a reply and must not add lines to it.
 * Empty string means "the API said nothing usable", which every branch below treats as its cue
 * to fall back to its own text.
 */
export function specificMessage(body: ErrorBody): string {
  const rawError = typeof body.error === "string" ? oneLine(body.error) : "";
  const rawMessage = typeof body.message === "string" ? oneLine(body.message) : "";
  const candidate = rawMessage || rawError;
  return candidate.length > 0 && candidate.length <= 500 ? candidate : "";
}

function spatialTimeoutMessage(specific: string, retryAfter: unknown): string {
  const seconds = typeof retryAfter === "number" && Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null;
  const text = specific
    ? sentence(specific)
    : "The polygon search exceeded the time limit for this area. Draw a smaller polygon or search by latitude/longitude with radiusKm instead.";
  // Skip the hint when the API wording already names the wait.
  const named = /retry\b[^.]*\bafter\s+\d+\s*s/i.test(text);
  return seconds !== null && !named ? `${text} Retry after ${seconds} s if needed.` : text;
}

/** Lets a relayed sentence sit in front of another one without running into it. */
function sentence(text: string): string {
  return /[.!?]$/.test(text) ? text : `${text}.`;
}

// An absent or non-numeric figure is unknown, never 0: "balance: 0" would tell the caller the account is empty.
function tokenCount(value: unknown): string {
  return typeof value === "number" && Number.isFinite(value) ? String(value) : "unknown";
}

/** "YYYY-MM-DD HH:MM UTC" for a parsable date, "" otherwise (the caller then drops the line). */
function formatReturnAt(value: unknown): string {
  if (typeof value !== "string") return "";
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) return "";
  return `${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

// Safe integers only: a larger figure would print in exponent form, so it is dropped like a missing one.
function count(value: unknown): number | null {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

/** Text for the agent when the 12-month record pool cannot cover a call; a missing figure drops its clause. */
function recordPoolMessage(body: ErrorBody): string {
  const requested = count(body.requested_new);
  const limit = count(body.limit);
  const used = count(body.used);
  const remaining = count(body.remaining) ?? (limit !== null && used !== null ? Math.max(limit - used, 0) : null);
  const need = requested !== null ? `${requested} new ${requested === 1 ? "slot" : "slots"}` : "new slots";
  const left = remaining !== null && limit !== null ? `, and ${remaining} of ${limit} remain` : "";
  const resetsAt = formatReturnAt(body.resets_at);
  return [
    `This call needs ${need} in the account's 12-month pool of transaction records${left}.`,
    "A transaction needs a new slot when the account has not fetched it in the last 12 months.",
    "Narrow the query to fit the remaining pool, or use summary tools (summaryOnly, statistics, comparisons), which do not use the pool.",
    ...(resetsAt ? [`The next slot frees up on ${resetsAt}.`] : []),
    `Plan and pool: https://cenogram.pl/ustawienia?src=${channelSrc()}-403#plan`,
  ].join(" ");
}

/** Same guard as above for the auxiliary URL/path fields. */
export function specificField(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = oneLine(value);
  return trimmed.length > 0 && trimmed.length <= 500 ? trimmed : "";
}

function isSpatialTimeout(path: string | undefined, body: ErrorBody): boolean {
  return path === SPATIAL_PATH && body.reason === "timeout";
}

export function authErrorMessage(status: number, mode: AuthMode, body: ErrorBody = {}, path?: string): string {
  const specific = specificMessage(body);

  switch (status) {
    case 401:
      if (mode === "oauth") {
        return "Connection to Cenogram expired or was revoked. In your AI assistant's connector settings, disconnect Cenogram and connect it again.";
      }
      if (mode === "none") {
        // No key was configured at all, so this is not a broken account - it is a caller who has
        // not got one yet. Sending them to /ustawienia (behind a login) would be a dead end.
        return (
          `No Cenogram API key configured. Get a free key at ${signupUrl()}, ` +
          "then set it as the CENOGRAM_API_KEY environment variable of this MCP server."
        );
      }
      return "API key rejected. Check https://cenogram.pl/ustawienia#api-keys if it's still active.";

    case 402: {
      // The API's body.message/upgrade are not relayed: our own sentences point at the account page only.
      // The trial gate freezes an account instead of emptying it, so balance-vs-cost would mislead.
      if (body.error === "trial_expired") {
        return (
          "Your API trial has ended, so this request was not charged. " +
          `Your plan and token balance: https://cenogram.pl/ustawienia?src=${channelSrc()}-trial#plan`
        );
      }
      const lines = [
        `Insufficient API tokens (balance: ${tokenCount(body.currentBalance)}, this call costs: ${tokenCount(body.creditsRequired)}).`,
        `Free tools that still work: ${freeToolNames().join(", ")}.`,
      ];
      const returnAt = formatReturnAt(body.tokensReturnAt);
      if (returnAt) lines.push(`Balance restores from ${returnAt} (on the first call after that time).`);
      lines.push(`Your plan and token balance: https://cenogram.pl/ustawienia?src=${channelSrc()}-402#plan`);
      return lines.join("\n");
    }

    case 403:
      if (body.error === "email_not_verified") {
        return "Account email not verified. Check your inbox, click the activation link, then retry.";
      }
      if (body.error === "record_pool_exhausted") return recordPoolMessage(body);
      // 403 covers unrelated causes - a rate-limit ban, a plan restriction - and
      // each of them ships its own explanation. Swallowing them left the caller guessing.
      return specific ? `Access denied: ${specific}` : "Access denied (HTTP 403).";

    case 503: {
      // Another request of the same account holds the pool; nothing was returned or charged.
      if (body.error === "record_pool_busy") {
        return "The account's record pool is busy with another request, so no data was returned. Retry after about 1 s, and send requests one at a time.";
      }
      // The polygon search reports its time limit as a 503 marked reason "timeout"; see case 504.
      if (isSpatialTimeout(path, body)) return spatialTimeoutMessage(specific, body.retry_after_seconds);
      // Not always maintenance: also a disabled feature or an unavailable dataset. Keep the English
      // frame (the API's own text may be Polish) but relay the reason.
      if (!specific) return "Cenogram temporarily unavailable. Try again shortly.";
      // Several of these bodies already end with their own "try again in a few minutes", in
      // Polish or English. Adding ours on top would put two retry hints in one sentence.
      const saysRetry = /try again|retry|spr[oó]buj ponownie/i.test(specific);
      return `Cenogram temporarily unavailable: ${sentence(specific)}${saysRetry ? "" : " Try again shortly."}`;
    }

    case 410: {
      // Permanent by definition - the one status where "try again shortly" is actively harmful,
      // because a retry loop can never succeed. Reaching it means this package is calling an
      // endpoint that no longer exists, so the fix is an upgrade, not a retry.
      const successor = specificField(body.successor);
      const reason = sentence(specific || "This endpoint has been retired.");
      const where = successor ? ` It was replaced by ${successor}.` : "";
      return `${reason}${where} This is permanent - retrying will not help. Update @cenogram/mcp-server to the latest version.`;
    }

    case 404:
      // 404 from this API is always an unknown resource (e.g. a location/county code that
      // does not exist), never a transient outage — so frame it as a client error the caller
      // should correct, not a "retry later". The API's message echoes only the caller's own
      // input, e.g. "Unknown location: X".
      return specific || "Not found (HTTP 404). Check the location name or TERYT code.";

    case 400: {
      // The API's hint tells the model how to fix the call, e.g. to pass a paging cursor back unchanged.
      const hint = specificField(body.hint);
      if (specific && hint && !specific.includes(hint)) return `Invalid request: ${sentence(specific)} ${hint}`;
      return specific ? `Invalid request: ${specific}` : `Invalid request (HTTP ${status}). Check parameters.`;
    }

    case 422:
      return specific ? `Invalid request: ${specific}` : `Invalid request (HTTP ${status}). Check parameters.`;

    case 504:
      // The polygon search can exceed its time limit; the API says what to change, so relay it verbatim
      // rather than suggest an outage that a blind retry would fix. Older API versions answer 504 here.
      if (isSpatialTimeout(path, body)) return spatialTimeoutMessage(specific, body.retry_after_seconds);
      return `Cenogram API unavailable (HTTP ${status}). Try again shortly.`;

    default:
      return `Cenogram API unavailable (HTTP ${status}). Try again shortly.`;
  }
}
