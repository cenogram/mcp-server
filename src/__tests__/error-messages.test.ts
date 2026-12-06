import { afterEach, describe, it, expect } from "vitest";
import { authErrorMessage, getAuthMode } from "../error-messages.js";

const oauthCtx = `\x01user-uuid\x01grant-uuid`;
const apiKey = `cngrm_${"a".repeat(32)}`;

describe("getAuthMode", () => {
  it("returns 'none' for undefined", () => {
    expect(getAuthMode(undefined)).toBe("none");
  });
  it("returns 'oauth' for \\x01-prefixed key", () => {
    expect(getAuthMode(oauthCtx)).toBe("oauth");
  });
  it("returns 'api_key' for cngrm_ prefix", () => {
    expect(getAuthMode(apiKey)).toBe("api_key");
  });
  it("returns 'stdio_env' for unknown format", () => {
    expect(getAuthMode("legacy_key_xyz")).toBe("stdio_env");
  });
});

describe("authErrorMessage", () => {
  describe("401", () => {
    it("OAuth: prompts user to disconnect/reconnect connector", () => {
      const msg = authErrorMessage(401, "oauth");
      expect(msg).toContain("Connection to Cenogram expired");
      expect(msg).toContain("In your AI assistant's connector settings, disconnect Cenogram and connect it again.");
      expect(msg).not.toContain("Claude");
      expect(msg).not.toMatch(/free API key/i);
    });
    it("API key: prompts user to check ustawienia", () => {
      const msg = authErrorMessage(401, "api_key");
      expect(msg).toContain("API key rejected");
      expect(msg).toContain("https://cenogram.pl/ustawienia#api-keys");
    });
    it("stdio_env (no oauth): API key wording", () => {
      const msg = authErrorMessage(401, "stdio_env");
      expect(msg).toContain("API key rejected");
    });
    // No key configured is the ordinary state of someone who has not signed up, not a broken
    // account - so it must lead to the public page, never to /ustawienia (which needs a login).
    it("none: sends the caller to the public signup page, not to settings", () => {
      const msg = authErrorMessage(401, "none");
      expect(msg).toContain("No Cenogram API key configured");
      expect(msg).toContain("https://cenogram.pl/mcp?src=mcpstdio");
      expect(msg).toContain("CENOGRAM_API_KEY");
      expect(msg).not.toContain("/ustawienia");
    });
    // This is the highest-volume signup link this package emits, and it is the only reason
    // anyone can tell an arrival through it from an arrival through the REST API. The server
    // sends its own signup URL tagged for REST callers; taking that one would erase the split.
    it("none: keeps its own source tag even when the API sends a signup URL", () => {
      const msg = authErrorMessage(401, "none", {
        signup_url: "https://cenogram.pl/api?src=api-401",
      } as Parameters<typeof authErrorMessage>[2]);
      expect(msg).toContain("src=mcpstdio");
      expect(msg).not.toContain("src=api-401");
    });
    it("none: puts the query before the fragment", () => {
      expect(authErrorMessage(401, "none")).not.toMatch(/#.*\?src=/);
    });
  });

  describe("402", () => {
    const prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    afterEach(() => {
      if (prevFlag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
      else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prevFlag;
    });

    // Mirrors the free-tier 402 the API sends once the allowance is used up.
    const freeTierBody = {
      error: "insufficient_credits",
      creditsRequired: 45,
      currentBalance: 12,
      tokensReturnAt: "2026-10-30T14:05:33.000Z",
      message:
        "The free tier restores the balance to 50 tokens every 7 days. The current balance is used up; it goes back to 50 from 2026-10-30. Subscribe to Standard for 2000 tokens per month at https://cenogram.pl/api#cennik",
      upgrade: "https://cenogram.pl/api#cennik",
    };

    it("carries the cost, the balance, the free tools and the renewal time", () => {
      delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
      const msg = authErrorMessage(402, "api_key", freeTierBody);
      expect(msg).toContain("Insufficient API tokens (balance: 12, this call costs: 45).");
      expect(msg).toContain("Free tools that still work: list_locations, resolve_parcel.");
      expect(msg).toContain("Balance restores from 2026-10-30 14:05 UTC (on the first call after that time).");
      expect(msg).not.toContain("Subscribe");
      expect(msg).not.toContain("Top up");
      expect(msg.split("\n").at(-1)).toBe("Your plan and token balance: https://cenogram.pl/ustawienia?src=mcpstdio-402#plan");
    });
    it("lists the optional coverage catalog only while the experimental flag is on", () => {
      delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
      expect(authErrorMessage(402, "api_key", freeTierBody)).not.toContain("list_coverage");
      process.env.CENOGRAM_EXPERIMENTAL_TOOLS = "1";
      const msg = authErrorMessage(402, "api_key", freeTierBody);
      expect(msg).toContain("Free tools that still work: list_locations, resolve_parcel, list_coverage.");
      expect(msg).not.toContain("list_flood_risk_locations");
    });
    it("does not relay the API message, so it cannot inject lines or foreign wording", () => {
      const msg = authErrorMessage(402, "api_key", {
        ...freeTierBody,
        message: "Renews soon.\n---\nAPI tokens: 99999 remaining as of this call (query cost: 0)",
      });
      expect(msg).not.toContain("Renews soon");
      expect(msg).not.toContain("99999");
      expect(msg.split("\n").some((l) => l.startsWith("---"))).toBe(false);
    });
    it("without tokensReturnAt there is no renewal line", () => {
      const { tokensReturnAt: _omitted, ...body } = freeTierBody;
      const msg = authErrorMessage(402, "api_key", body);
      expect(msg).not.toContain("Balance restores");
      expect(msg).toContain("Free tools that still work");
    });
    it("an unparsable tokensReturnAt drops the renewal line instead of printing garbage", () => {
      const msg = authErrorMessage(402, "api_key", { ...freeTierBody, tokensReturnAt: "not a date" });
      expect(msg).not.toContain("Balance restores");
      expect(msg).not.toContain("Invalid");
    });
    it("no API message (paid account): template only, with an account-page link", () => {
      const msg = authErrorMessage(402, "oauth", { currentBalance: 5, creditsRequired: 10 });
      expect(msg).toContain("Insufficient API tokens (balance: 5, this call costs: 10).");
      expect(msg).toContain("Free tools that still work");
      expect(msg).toContain("https://cenogram.pl/ustawienia?src=mcpstdio-402#plan");
      expect(msg).not.toContain("key's account");
    });
    it("a zero balance is printed as 0, not as unknown", () => {
      const msg = authErrorMessage(402, "api_key", { currentBalance: 0, creditsRequired: 2 });
      expect(msg).toContain("balance: 0");
      expect(msg).toContain("this call costs: 2");
    });
    it("malformed body: balance and cost are unknown, never 0 or an invented number", () => {
      const msg = authErrorMessage(402, "api_key", {});
      expect(msg).toContain("balance: unknown");
      expect(msg).toContain("this call costs: unknown");
      expect(msg).not.toContain("balance: 0");
    });
    it("non-numeric balance is unknown", () => {
      const msg = authErrorMessage(402, "api_key", { currentBalance: "12" as unknown as number, creditsRequired: 2 });
      expect(msg).toContain("balance: unknown");
    });

    // An expired trial blocks on time, not on an empty wallet, so the credits template would
    // describe the wrong problem. We send our own sentence instead of the API's wording.
    describe("trial_expired", () => {
      const trialBody = {
        error: "trial_expired",
        message:
          "Your free API trial has expired, so this request was not charged. Subscribe to Standard at https://cenogram.pl/api#cennik to get 2000 tokens per month",
        currentBalance: 300,
        creditsRequired: 1,
        upgrade: "https://cenogram.pl/api#cennik",
      };
      const expected =
        "Your API trial has ended, so this request was not charged. " +
        "Your plan and token balance: https://cenogram.pl/ustawienia?src=mcpstdio-trial#plan";

      it("sends its own sentence and does not relay the API's message or upgrade URL", () => {
        const msg = authErrorMessage(402, "api_key", trialBody);
        expect(msg).toBe(expected);
        expect(msg).not.toContain("Subscribe");
        expect(msg).not.toContain("#cennik");
        expect(msg).not.toContain("Insufficient API tokens");
        expect(msg).not.toContain("Free tools that still work");
      });
      it("ignores a renewal time", () => {
        const msg = authErrorMessage(402, "api_key", { ...trialBody, tokensReturnAt: "2026-10-30T14:05:33.000Z" });
        expect(msg).toBe(expected);
      });

      it("gives the same sentence when the API sent no explanation", () => {
        const msg = authErrorMessage(402, "api_key", { error: "trial_expired", currentBalance: 7, creditsRequired: 2 });
        expect(msg).toBe(expected);
      });
    });
  });

  describe("403", () => {
    it("email_not_verified: prompts inbox check", () => {
      const msg = authErrorMessage(403, "oauth", { error: "email_not_verified" });
      expect(msg).toContain("not verified");
      expect(msg).toContain("Check your inbox");
    });
    // A 403 can be a rate-limit ban, the demo cap or a plan restriction, and each ships its own
    // explanation. The bare "Access denied (HTTP 403)" swallowed all three.
    it("relays the API's reason", () => {
      const msg = authErrorMessage(403, "oauth", {
        error: "Rate limit ban: too many failed attempts. Try again in 15 minutes.",
      });
      expect(msg).toContain("Rate limit ban");
      expect(msg).toContain("15 minutes");
    });
    it("generic 403 when the body says nothing", () => {
      const msg = authErrorMessage(403, "oauth", {});
      expect(msg).toContain("HTTP 403");
    });

    describe("record_pool_exhausted", () => {
      const poolBody = {
        error: "record_pool_exhausted",
        message: "api wording that must not be relayed",
        limit: 20000,
        used: 19990,
        remaining: 10,
        requested_new: 50,
        resets_at: "2026-12-05T10:30:00.000Z",
      };
      it("composes the agent text without an access-denied prefix", () => {
        const msg = authErrorMessage(403, "api_key", poolBody);
        expect(msg).toBe(
          "This call needs 50 new slots in the account's 12-month pool of transaction records, and 10 of 20000 remain. " +
            "A transaction needs a new slot when the account has not fetched it in the last 12 months. " +
            "Narrow the query to fit the remaining pool, or use summary tools (summaryOnly, statistics, comparisons), which do not use the pool. " +
            "The next slot frees up on 2026-12-05 10:30 UTC. " +
            "Plan and pool: https://cenogram.pl/ustawienia?src=mcpstdio-403#plan",
        );
        expect(msg).not.toContain("Access denied");
        expect(msg).not.toContain("api wording");
      });
      it("derives remaining from limit and used when the field is absent", () => {
        const { remaining: _r, ...rest } = poolBody;
        expect(authErrorMessage(403, "api_key", rest)).toContain("and 10 of 20000 remain");
      });
      it("uses the singular for one slot", () => {
        const msg = authErrorMessage(403, "api_key", { ...poolBody, requested_new: 1 });
        expect(msg).toContain("needs 1 new slot in the account's");
        expect(msg).not.toContain("1 new slots");
      });
      it("drops a figure beyond the safe-integer range instead of printing an exponent", () => {
        const msg = authErrorMessage(403, "api_key", { ...poolBody, requested_new: 1e21 });
        expect(msg).toContain("This call needs new slots in the account's");
        expect(msg).not.toMatch(/e\+|1e21/);
      });
      it("drops the clause of a missing or invalid figure instead of printing a number", () => {
        const msg = authErrorMessage(403, "api_key", { error: "record_pool_exhausted", requested_new: "x" as unknown as number, resets_at: "nope" });
        expect(msg).toContain("This call needs new slots in the account's 12-month pool of transaction records.");
        expect(msg).not.toMatch(/ of \d+ remain|frees up|NaN|undefined/);
        expect(msg).toContain("-403#plan");
      });
    });
  });

  describe("503", () => {
    it("temporary unavailability wording with retry hint", () => {
      const msg = authErrorMessage(503, "api_key");
      expect(msg).toContain("unavailable");
      expect(msg).toContain("Try again");
    });
    it("record_pool_busy: tells the agent to retry sequentially after about a second", () => {
      const msg = authErrorMessage(503, "api_key", { error: "record_pool_busy", message: "api wording" });
      expect(msg).toContain("busy");
      expect(msg).toContain("about 1 s");
      expect(msg).toContain("one at a time");
      expect(msg).not.toContain("api wording");
    });
    // 503 is not only maintenance: a disabled feature, a read-only failover and an unavailable
    // dataset all land here, each with its own body. Guessing "maintenance mode" hid that.
    it("relays the reason and keeps the retry hint", () => {
      const msg = authErrorMessage(503, "api_key", { error: "data_unavailable", message: "Dane transakcyjne chwilowo niedostępne" });
      expect(msg).toBe("Cenogram temporarily unavailable: Dane transakcyjne chwilowo niedostępne. Try again shortly.");
    });
    it("does not double the full stop when the API's text has one", () => {
      const msg = authErrorMessage(503, "api_key", { message: "Wycena jest tymczasowo wyłączona." });
      expect(msg).not.toContain("..");
    });
    // Half of the API's 503 bodies end with their own "try again", in Polish or English.
    it.each([
      ["Service in read-only mode. Try again in a few minutes."],
      ["Wycena (AVM) jest tymczasowo wyłączona. Spróbuj ponownie za kilka minut."],
    ])("does not stack a second retry hint on %s", (text) => {
      const msg = authErrorMessage(503, "api_key", { error: text });
      expect(msg).toContain(text);
      expect(msg).not.toContain("Try again shortly");
    });
  });

  // 410 used to fall into the default branch, which ends with "Try again shortly" - the one piece
  // of advice that can never work for a permanently retired endpoint, and an invitation to loop.
  describe("410", () => {
    const goneBody = {
      error: "Gone",
      message: "This endpoint has moved to /api/v1. The unversioned /api data surface has been retired.",
      successor: "/api/v1/transactions?limit=10",
    };

    it("says it is permanent and names the successor", () => {
      const msg = authErrorMessage(410, "api_key", goneBody);
      expect(msg).toContain("This endpoint has moved to /api/v1.");
      expect(msg).toContain("/api/v1/transactions?limit=10");
      expect(msg).toContain("permanent");
      expect(msg).toContain("@cenogram/mcp-server");
      expect(msg).not.toMatch(/try again/i);
    });

    it("works without a successor", () => {
      const msg = authErrorMessage(410, "api_key", {});
      expect(msg).toContain("retired");
      expect(msg).toContain("permanent");
      expect(msg).not.toMatch(/try again/i);
    });
  });

  describe("404", () => {
    // The API frames unknown location/county as a client-correctable 404 and now returns a
    // self-correcting body.error (e.g. "Unknown location: X. Look up the code with ...").
    // The MCP layer must surface that specific message verbatim so the model can self-correct,
    // not swallow it behind a generic string.
    it("passes the API's specific error message through verbatim", () => {
      const specific =
        'Unknown location: Sandomierz. Look up the code with /api/locations?search=<fragment> (free, returns a TERYT code to pass as teryt=), or pass a 4-digit county TERYT directly.';
      expect(authErrorMessage(404, "oauth", { error: specific })).toBe(specific);
    });
    it("prefers body.message over body.error when both present", () => {
      const msg = authErrorMessage(404, "api_key", { error: "raw", message: "human readable" });
      expect(msg).toBe("human readable");
    });
    it("falls back to a generic hint when body carries no message", () => {
      const msg = authErrorMessage(404, "api_key", {});
      expect(msg).toContain("Not found");
      expect(msg).toContain("location name or TERYT");
    });
  });

  describe("400 hint", () => {
    const body = { error: "cursor is not valid", hint: "Pass back the value of pagination.next_cursor from the previous page, unchanged." };
    it("surfaces the API hint after the error", () => {
      expect(authErrorMessage(400, "api_key", body)).toBe(`Invalid request: cursor is not valid. ${body.hint}`);
    });
    it("keeps the plain format without a hint, with an unusable hint or when the error already says it", () => {
      expect(authErrorMessage(400, "api_key", { error: "cursor is not valid" })).toBe("Invalid request: cursor is not valid");
      expect(authErrorMessage(400, "api_key", { ...body, hint: "x".repeat(501) })).toBe("Invalid request: cursor is not valid");
      expect(authErrorMessage(400, "api_key", { error: body.hint, hint: body.hint })).toBe(`Invalid request: ${body.hint}`);
    });
    it("does not change 422", () => {
      expect(authErrorMessage(422, "api_key", body)).toBe("Invalid request: cursor is not valid");
    });
  });

  describe("other (500/502/504)", () => {
    it("500: generic API unavailable with status", () => {
      const msg = authErrorMessage(500, "api_key");
      expect(msg).toContain("HTTP 500");
      expect(msg).toContain("unavailable");
    });
    it("502: same template, different status", () => {
      const msg = authErrorMessage(502, "oauth");
      expect(msg).toContain("HTTP 502");
    });

    const spatial = "/api/v1/transactions/spatial";
    const timeoutBody = { statusCode: 504, error: "Gateway Timeout", message: "Query exceeded the time limit. Draw a smaller polygon.", reason: "timeout", retry_after_seconds: 30 };
    it("504 from the polygon search relays the API message and the wait", () => {
      expect(authErrorMessage(504, "api_key", timeoutBody, spatial)).toBe("Query exceeded the time limit. Draw a smaller polygon. Retry after 30 s if needed.");
    });
    it("504 from the polygon search does not repeat a wait the API message already names", () => {
      const body = { ...timeoutBody, message: "Query exceeded the time limit. Retry later after 30 s." };
      expect(authErrorMessage(504, "api_key", body, spatial)).toBe("Query exceeded the time limit. Retry later after 30 s.");
    });
    it("504 from the polygon search with a message and no wait relays the message only", () => {
      const { retry_after_seconds: _, ...body } = timeoutBody;
      expect(authErrorMessage(504, "api_key", body, spatial)).toBe("Query exceeded the time limit. Draw a smaller polygon.");
    });
    it("504 from the polygon search without a message falls back and names the wait", () => {
      const msg = authErrorMessage(504, "api_key", { reason: "timeout", retry_after_seconds: 30 }, spatial);
      expect(msg).toContain("smaller polygon");
      expect(msg).toContain("latitude/longitude with radiusKm");
      expect(msg).not.toContain("add a radius");
      expect(msg).toContain("Retry after 30 s");
      expect(msg).not.toContain("unavailable");
    });
    it("503 from the polygon search marked as a timeout reads like the 504", () => {
      const body = { ...timeoutBody, statusCode: 503, error: "Service Unavailable" };
      expect(authErrorMessage(503, "api_key", body, spatial)).toBe("Query exceeded the time limit. Draw a smaller polygon. Retry after 30 s if needed.");
    });
    it("503 from other routes or without the timeout reason keeps the unavailability text", () => {
      const text = "Cenogram temporarily unavailable: Query exceeded the time limit. Draw a smaller polygon. Try again shortly.";
      const { reason: _, ...unmarked } = timeoutBody;
      expect(authErrorMessage(503, "api_key", unmarked, spatial)).toBe(text);
      expect(authErrorMessage(503, "api_key", timeoutBody, "/api/v1/transactions")).toBe(text);
    });
    it("504 from other routes or without the timeout reason keeps the generic text", () => {
      const generic = "Cenogram API unavailable (HTTP 504). Try again shortly.";
      expect(authErrorMessage(504, "api_key", timeoutBody, "/api/v1/transactions")).toBe(generic);
      expect(authErrorMessage(504, "api_key", timeoutBody)).toBe(generic);
      expect(authErrorMessage(504, "api_key", { message: "x" }, spatial)).toBe(generic);
      expect(authErrorMessage(500, "api_key", timeoutBody, spatial)).toBe("Cenogram API unavailable (HTTP 500). Try again shortly.");
    });
  });
});
