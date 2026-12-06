import { describe, it, expect, vi, afterEach } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeedRecordResponse } from "../api-client.js";
import { DEED_SHEET_SPEC, deedSheet } from "../deed-sheet/spec.js";
import { deedRecordLayerEnabled } from "../free-tools.js";

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "deed-sheet");
const readJson = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURE_DIR, name), "utf-8")) as T;

interface SheetFixture {
  templateVersion: string;
  case: string;
  input: { id: string }[];
  expected: Record<string, { headers: string[]; rows: unknown[][] }>;
}
interface ApiFixture { templateVersion: string; case: string; responses: DeedRecordResponse[] }

const CASES = readdirSync(FIXTURE_DIR).filter((f) => f.endsWith(".json") && !f.endsWith(".api.json")).map((f) => f.slice(0, -5)).sort();

describe("deed sheet spec", () => {
  it("names the three tables in order", () => {
    expect(DEED_SHEET_SPEC.sheets.map((s) => [s.key, s.name])).toEqual([["tx", "Transakcje"], ["prop", "Nieruchomości"], ["obj", "Obiekty"]]);
    expect(deedSheet("prop").columns[0]).toMatchObject({ id: "prop.tx_lp", type: "n" });
    expect(DEED_SHEET_SPEC.cellStates.gated.cell).toBe("GATED");
  });

  it("has unique column ids and a header for every column", () => {
    const ids = DEED_SHEET_SPEC.sheets.flatMap((s) => s.columns.map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of DEED_SHEET_SPEC.sheets) for (const c of s.columns) expect(c.header).not.toBe("");
  });
});

describe("deed sheet fixtures", () => {
  it("covers fourteen cases", () => {
    expect(CASES).toHaveLength(14);
  });

  it.each(CASES)("%s: the expected tables carry the spec's headers at the spec's version", (id) => {
    const f = readJson<SheetFixture>(`${id}.json`);
    expect(f.templateVersion).toBe(DEED_SHEET_SPEC.templateVersion);
    for (const sheet of DEED_SHEET_SPEC.sheets) expect(f.expected[sheet.name]!.headers).toEqual(sheet.columns.map((c) => c.header));
  });

  it.each(CASES)("%s: one API answer per input transaction, without signature fields", (id) => {
    const f = readJson<SheetFixture>(`${id}.json`);
    const api = readJson<ApiFixture>(`${id}.api.json`);
    expect(api.responses.map((r) => r.data?.source_id)).toEqual(f.input.map((t) => t.id));
    for (const r of api.responses) {
      expect(Object.keys(r.data!.deed)).toEqual(["date"]);
      expect(Array.isArray(r.gated_fields)).toBe(true);
    }
  });
});

describe("deedRecordLayerEnabled", () => {
  const prev = process.env.DEED_RECORD_MCP;
  afterEach(() => {
    if (prev === undefined) delete process.env.DEED_RECORD_MCP;
    else process.env.DEED_RECORD_MCP = prev;
    vi.restoreAllMocks();
  });

  it("is on when the variable is not set", () => {
    delete process.env.DEED_RECORD_MCP;
    expect(deedRecordLayerEnabled()).toBe(true);
  });

  it.each([["on", true], ["accounts", true], ["off", false]])("%s -> %s, without a warning", (value, expected) => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.DEED_RECORD_MCP = value;
    expect(deedRecordLayerEnabled()).toBe(expected);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(["onn", "true", "1", ""])("an unknown value %j is off and warns on stderr", (value) => {
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.DEED_RECORD_MCP = value;
    expect(deedRecordLayerEnabled()).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain("DEED_RECORD_MCP");
  });
});
