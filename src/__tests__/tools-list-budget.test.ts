import { readFileSync, writeFileSync } from "node:fs";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Tool } from "@modelcontextprotocol/sdk/types.js";
import { registerTools } from "../tools.js";
import { NON_READ_ONLY_TOOLS } from "./read-only-exceptions.js";

// Every conversation loads the whole tools/list plus `instructions`, so their size is a per-chat cost.
// Budget = JSON.stringify(tools).length + instructions.length; raise it only on purpose, by the measured growth plus <=10%.
// Measured with the spreadsheet recipe of search_transactions (+1_200 chars of tools/list, +82 of instructions), flag off / on:
// tools 47_667 / 60_999 and in total 51_137 / 65_022; the properties layer adds 343 (totals 51_480 / 65_365).
// Flag-on budgets leave headroom for the optional tools.
// Speed and median-scope sentences of three tool descriptions raised the totals: +260 flag off, +401 flag on (all budgets by that growth).
// The price/m² sentences of search_transactions added 168 chars (all budgets raised by that growth plus ~10%).
// The third exclusion class (deeds priced with other property) added 190 flag off / 341 flag on, spent in the totals below.
// The marketType 'unknown' value and its longer descriptions added 491 chars (+540 on every budget).
// get_primary_market_in_area adds 2_529 chars to the flag-on listing (the instructions are unchanged): both flag-on budgets grow by that.
// The unit list and unit price history params of list_developer_investments add 750 chars to the flag-on listing: both flag-on budgets grow by that.
// The get_price_spread marketType sentence now names primary for an area (+16 chars flag on): both flag-on budgets grow by that.
// list_developer_investments now names the 30/90-day change, the unit mix by floor area and the first price list (+78 chars flag on): both flag-on budgets grow by that.
// The search_transactions inline-note sentence names an inferred parcel_id (+43 chars measured): every budget grows by that.
// Net growth of this change over the previous release: +844 chars flag on (1.3%), 0 flag off.
// The expanded workbook recipe and search guidance add 658 chars to each listing; keep the existing headroom.
// Polish workbook values, provenance and completeness rules add exactly 331 chars per listing.
const BUDGET_FLAG_OFF = 54_107;
const BUDGET_FLAG_ON = 71_972;
// tools/list alone (without instructions); the flag-on variant lists the experimental tools too.
// Flag-off budget raised 48_100 -> 48_250 for the per-county floor numbering note (+131 chars measured).
// Raised 48_250 -> 48_450 for the notes column of the spreadsheet recipe (+246 chars measured in the description).
// Raised 48_450 -> 48_710 and the flag-on 61_900 -> 62_301 for the speed and median-scope sentences (+260 / +401 measured).
// Raised 49_047 -> 49_587 and 62_790 -> 63_330 for the marketType 'unknown' descriptions (+491 measured, both).
// Flag-on raised 63_330 -> 65_859 for get_primary_market_in_area (+2_529 measured).
// Flag-on raised 65_859 -> 66_609 for the units, unitId and page params of list_developer_investments (+750 measured).
// Flag-on raised 66_609 -> 66_625 for the get_price_spread marketType area sentence (+16 measured).
// Flag-on raised 66_625 -> 66_703 for the list_developer_investments summary and row wording (+78 measured).
// Flag-off raised 49_587 -> 49_630 and flag-on 66_703 -> 66_746 for the inferred parcel_id sentence (+43 measured).
// Flag-on raised 67_735 -> 67_769 for the user-requested spreadsheet recipe wording (+34 measured).
const TOOLS_BUDGET_FLAG_OFF = 50_619;
const TOOLS_BUDGET_FLAG_ON = 67_769;
// Claude Code cuts `instructions` at this length, so anything past it never reaches the agent.
const INSTRUCTIONS_LIMIT = 4096;
// Measured 3_904 chars / 3_934 bytes with the flag, spreadsheet line included: a new line has to fit under the cap.
const INSTRUCTIONS_MAX_CHARS = 4060;
// Bytes too, so the text survives a client that counts the limit in UTF-8 (arrows, Polish letters cost extra).
const INSTRUCTIONS_MAX_BYTES = 4096;
// One anchor per CRITICAL rule; trimming must never drop one.
const CRITICAL_ANCHORS = ["list_locations(search=", "never a guessed name", "coordinates FROM THE USER"];

interface Listing {
  tools: Tool[];
  instructions: string;
}

// Variables that change the listed schema; each one is set explicitly for a listing and restored afterwards.
const LISTING_ENV_KEYS = ["CENOGRAM_EXPERIMENTAL_TOOLS", "MCP_TRANSPORT", "DEED_RECORD_MCP"] as const;
type ListingEnv = Partial<Record<(typeof LISTING_ENV_KEYS)[number], string | undefined>>;

// The environment is read when tools are registered, so each variant gets its own server built under its env.
async function withListingEnv<T>(env: ListingEnv, run: () => Promise<T>): Promise<T> {
  const prev = Object.fromEntries(LISTING_ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of LISTING_ENV_KEYS) {
    if (env[k] === undefined) delete process.env[k];
    else process.env[k] = env[k];
  }
  try {
    return await run();
  } finally {
    for (const k of LISTING_ENV_KEYS) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

async function listFrom(server: McpServer): Promise<Listing> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "budget-client", version: "1.0.0" });
  await client.connect(clientTransport);
  const { tools } = await client.listTools();
  return { tools, instructions: client.getInstructions() ?? "" };
}

// The listing as a client sees it: hidden tools are filtered out.
function listServer(env: ListingEnv): Promise<Listing> {
  return withListingEnv(env, async () => {
    const { createMcpServer } = await import("../index.js");
    return listFrom(createMcpServer("test-api-key"));
  });
}

// A bare server lists everything registered, hidden tools included.
function listRegistered(env: ListingEnv): Promise<Listing> {
  return withListingEnv(env, () => {
    const server = new McpServer({ name: "budget-bare", version: "1.0.0" });
    registerTools(server, "test-api-key");
    return listFrom(server);
  });
}

// The properties layer is off unless asked for: the frozen listings are the catalog without it.
function listUnderFlag(flag: "1" | undefined, deedLayer: "off" | "on" = "off"): Promise<Listing> {
  return listServer({ CENOGRAM_EXPERIMENTAL_TOOLS: flag, MCP_TRANSPORT: undefined, DEED_RECORD_MCP: deedLayer });
}

function overBudgetMessage(label: string, { tools, instructions }: Listing, budget: number): string {
  const toolsLen = JSON.stringify(tools).length;
  const largest = tools
    .map((t) => ({ name: t.name, size: JSON.stringify(t).length }))
    .sort((a, b) => b.size - a.size)
    .slice(0, 5)
    .map((t) => `${t.name} (${t.size})`)
    .join(", ");
  return (
    `tools/list (${label}) measures ${toolsLen + instructions.length} chars ` +
    `(tools ${toolsLen} + instructions ${instructions.length}), budget ${budget}. ` +
    `Largest tools: ${largest}`
  );
}

describe("tools/list size budget", () => {
  let prevFlag: string | undefined;
  let flagOff: Listing;
  let flagOn: Listing;

  beforeAll(async () => {
    prevFlag = process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    flagOff = await listUnderFlag(undefined);
    flagOn = await listUnderFlag("1");
  });

  afterAll(() => {
    if (prevFlag === undefined) delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
    else process.env.CENOGRAM_EXPERIMENTAL_TOOLS = prevFlag;
  });

  it("lists 15 tools with the optional tools off and 23 with them on", () => {
    expect(flagOff.tools).toHaveLength(15);
    expect(flagOn.tools).toHaveLength(23);
  });

  it("stays within the budget with the optional tools off", () => {
    const total = JSON.stringify(flagOff.tools).length + flagOff.instructions.length;
    expect(total, overBudgetMessage("flag off", flagOff, BUDGET_FLAG_OFF)).toBeLessThanOrEqual(BUDGET_FLAG_OFF);
  });

  it("stays within the budget with the optional tools on", () => {
    const total = JSON.stringify(flagOn.tools).length + flagOn.instructions.length;
    expect(total, overBudgetMessage("flag on", flagOn, BUDGET_FLAG_ON)).toBeLessThanOrEqual(BUDGET_FLAG_ON);
  });

  it("keeps tools/list alone within its own budget, flag off and on", () => {
    expect(JSON.stringify(flagOff.tools).length, "flag off: tools/list").toBeLessThanOrEqual(TOOLS_BUDGET_FLAG_OFF);
    expect(JSON.stringify(flagOn.tools).length, "flag on: tools/list").toBeLessThanOrEqual(TOOLS_BUDGET_FLAG_ON);
  });

  it("keeps instructions under the length Claude Code truncates at, flag off and on", () => {
    expect(flagOff.instructions.length, "flag off: instructions").toBeLessThan(INSTRUCTIONS_LIMIT);
    expect(flagOn.instructions.length, "flag on: instructions").toBeLessThan(INSTRUCTIONS_LIMIT);
  });

  it("keeps instructions within the trimmed char and UTF-8 byte caps, flag off and on", () => {
    for (const [label, listing] of [["flag off", flagOff], ["flag on", flagOn]] as const) {
      expect(listing.instructions.length, `${label}: instructions chars`).toBeLessThanOrEqual(INSTRUCTIONS_MAX_CHARS);
      expect(Buffer.byteLength(listing.instructions, "utf8"), `${label}: instructions bytes`).toBeLessThanOrEqual(INSTRUCTIONS_MAX_BYTES);
    }
  });

  it("keeps every CRITICAL addressing rule in the instructions, flag off and on", () => {
    for (const [label, listing] of [["flag off", flagOff], ["flag on", flagOn]] as const) {
      const critical = listing.instructions.split("\n\n").find((block) => block.startsWith("CRITICAL"));
      expect(critical, `${label}: CRITICAL block`).toBeDefined();
      for (const anchor of CRITICAL_ANCHORS) expect(critical, `${label}: ${anchor}`).toContain(anchor);
    }
  });

  // The properties layer of get_transaction_layer costs 343 chars of tools/list and none of the instructions.
  it("stays within the same budgets with the properties layer listed, optional tools off and on", async () => {
    const variants = [
      ["flag off + layer", await listUnderFlag(undefined, "on"), flagOff, BUDGET_FLAG_OFF, TOOLS_BUDGET_FLAG_OFF],
      ["flag on + layer", await listUnderFlag("1", "on"), flagOn, BUDGET_FLAG_ON, TOOLS_BUDGET_FLAG_ON],
    ] as const;
    for (const [label, listing, without, budget, toolsBudget] of variants) {
      const toolsLen = JSON.stringify(listing.tools).length;
      expect(toolsLen + listing.instructions.length, overBudgetMessage(label, listing, budget)).toBeLessThanOrEqual(budget);
      expect(toolsLen, `${label}: tools/list`).toBeLessThanOrEqual(toolsBudget);
      expect(listing.instructions, `${label}: instructions`).toBe(without.instructions);
      // Only the one tool differs from the listing without the layer.
      const changed = listing.tools.filter((t, i) => JSON.stringify(t) !== JSON.stringify(without.tools[i])).map((t) => t.name);
      expect(changed, label).toEqual(["get_transaction_layer"]);
      expect(listing.tools.map((t) => t.name), label).toEqual(without.tools.map((t) => t.name));
    }
  });

  it("keeps every tool non-destructive and read-only except the listed ones, flag off and on", () => {
    for (const [label, listing] of [["flag off", flagOff], ["flag on", flagOn]] as const) {
      expect(listing.tools.length, `${label}: no tools listed`).toBeGreaterThan(0);
      for (const tool of listing.tools) {
        expect(tool.annotations?.readOnlyHint, `${label}: ${tool.name} readOnlyHint`).toBe(!NON_READ_ONLY_TOOLS.has(tool.name));
        expect(tool.annotations?.destructiveHint, `${label}: ${tool.name} destructiveHint`).toBe(false);
      }
    }
  });
});

// ── Golden tools/list ────────────────────────────────────────────────
// Regenerate in the same commit as the change: UPDATE_TOOLS_LIST_BASELINE=1 npx vitest run src/__tests__/tools-list-budget.test.ts.
// A variable that changes a schema is set explicitly in every variant; the frozen listings have the properties layer off.

const GOLDEN_PATH = new URL("./fixtures/tools-list-baseline.json", import.meta.url);
const UPDATE = process.env.UPDATE_TOOLS_LIST_BASELINE === "1";
const REGENERATE =
  "A change to the tool surface (name, description, schema, order, annotations, instructions, new tool) " +
  "regenerates the golden in the same commit: " +
  "UPDATE_TOOLS_LIST_BASELINE=1 npx vitest run src/__tests__/tools-list-budget.test.ts - and review the fixture diff.";

interface Golden {
  flagOff: Listing;
  flagOn: Listing;
  hidden: { tools: Tool[] };
}
const GOLDEN_KEYS = ["flagOff", "flagOn", "hidden"] as const;

function firstDifference(actual: string, expected: string): string | null {
  if (actual === expected) return null;
  let i = 0;
  while (i < actual.length && i < expected.length && actual[i] === expected[i]) i++;
  const around = (t: string) => JSON.stringify(t.slice(Math.max(0, i - 40), i + 80));
  return `differs at char ${i} (lengths ${actual.length} vs ${expected.length}): actual ${around(actual)} expected ${around(expected)}`;
}

// Per tool first, then the name order, then the instructions: names the first tool that changed, not a 60 KB dump.
function listingDifference(actual: { tools: Tool[]; instructions?: string }, expected: { tools: Tool[]; instructions?: string }): string | null {
  const byName = (tools: Tool[]) => new Map(tools.map((t) => [t.name, JSON.stringify(t)]));
  const a = byName(actual.tools);
  const e = byName(expected.tools);
  for (const [name, json] of e) {
    if (!a.has(name)) return `tool ${name} is missing from the listing`;
    const diff = firstDifference(a.get(name)!, json);
    if (diff) return `tool ${name} ${diff}`;
  }
  for (const name of a.keys()) if (!e.has(name)) return `tool ${name} is not in the golden`;
  const actualNames = actual.tools.map((t) => t.name);
  const expectedNames = expected.tools.map((t) => t.name);
  if (actualNames.join() !== expectedNames.join()) return `tool order differs: actual ${actualNames.join(",")} expected ${expectedNames.join(",")}`;
  const instructions = firstDifference(actual.instructions ?? "", expected.instructions ?? "");
  return instructions ? `instructions ${instructions}` : null;
}

describe("tools/list golden", () => {
  const golden: Golden | undefined = UPDATE ? undefined : JSON.parse(readFileSync(GOLDEN_PATH, "utf8"));
  let actual: Golden;
  let http: Listing;
  let updateOk = true;
  let ran = 0;

  beforeAll(async () => {
    const flagOff = await listUnderFlag(undefined);
    const flagOn = await listUnderFlag("1");
    const registered = await listRegistered({ CENOGRAM_EXPERIMENTAL_TOOLS: "1", MCP_TRANSPORT: undefined, DEED_RECORD_MCP: "off" });
    const listed = new Set(flagOn.tools.map((t) => t.name));
    actual = { flagOff, flagOn, hidden: { tools: registered.tools.filter((t) => !listed.has(t.name)) } };
    http = await listServer({ CENOGRAM_EXPERIMENTAL_TOOLS: "1", MCP_TRANSPORT: "http", DEED_RECORD_MCP: "off" });
  });

  // A filtered or failed update run must not clobber the fixture.
  afterAll(() => {
    if (!UPDATE) return;
    if (updateOk && ran === GOLDEN_KEYS.length + 2) {
      const { flagOff, flagOn, hidden } = actual;
      writeFileSync(GOLDEN_PATH, JSON.stringify({ flagOff, flagOn, hidden }, null, 2) + "\n");
    } else process.stderr.write("tools/list golden NOT rewritten: update run was filtered or failed\n");
  });

  function guard(run: () => void): void {
    ran++;
    try {
      run();
    } catch (err) {
      updateOk = false;
      throw err;
    }
  }

  it.each(GOLDEN_KEYS)("matches the frozen %s listing", (key) => {
    guard(() => {
      if (UPDATE) return;
      const diff = listingDifference(actual[key], golden![key]);
      expect(diff === null ? "" : `${key}: ${diff}. ${REGENERATE}`).toBe("");
    });
  });

  it("freezes 15, 23 and 8 tools", () => {
    guard(() => {
      // A new tool must not block the update run: the counts are fixed in the same commit.
      if (UPDATE) return;
      expect(actual.flagOff.tools).toHaveLength(15);
      expect(actual.flagOn.tools).toHaveLength(23);
      expect(actual.hidden.tools).toHaveLength(8);
    });
  });

  it("lists over HTTP like the stdio listing apart from the transport name", () => {
    guard(() => {
      const swapped = JSON.parse(JSON.stringify(actual.flagOn).replaceAll("mcpstdio", "mcphttp")) as Listing;
      const diff = listingDifference(http, swapped);
      expect(diff, `http listing differs beyond the transport name: ${diff}`).toBeNull();
    });
  });
});
