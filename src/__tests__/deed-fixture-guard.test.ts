import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { DEED_SHEET_SPEC } from "../deed-sheet/spec.js";
import { DEED_FIELD_TOKENS, DEED_FIXTURE_TOKENS } from "./guard-tokens.js";

// Companion of leak-guard.test.ts for the deed-sheet fixtures, which ship with the package:
// the fixtures carry only public fields.

const DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "deed-sheet");

function collect(dir: string): string[] {
  return readdirSync(dir).flatMap((e) => (statSync(join(dir, e)).isDirectory() ? collect(join(dir, e)) : [join(dir, e)]));
}

const VECTORS_FILE = join(DIR, "..", "price-m2-vectors.json");
const sheetFiles = collect(DIR);
const files = [...sheetFiles, VECTORS_FILE];
const caseFiles = sheetFiles.filter((f) => f.endsWith(".json") && !f.endsWith(".api.json"));
const rel = (f: string): string => relative(DIR, f);
const read = (f: string): string => readFileSync(f, "utf-8");

const NON_PUBLIC = [...DEED_FIELD_TOKENS, ...DEED_FIXTURE_TOKENS];
const SIGNATURE_LIKE = /\b(?:rep\.?\s*)?[a-z]{1,4}[\s.-]*(?:nr\.?\s*)?\d{1,6}\/(?:19|20)\d\d\b/i;
const UNIT_ID_TAIL = /_BUD\.([^"\s;|_]+)_LOK(\.[^"\s;|]*)?/g;

type Json = null | string | number | boolean | Json[] | { [k: string]: Json };

function walk(v: Json, visit: (key: string | null, value: Json) => void, key: string | null = null): void {
  visit(key, v);
  if (Array.isArray(v)) v.forEach((x) => walk(x, visit));
  else if (v !== null && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, visit, k);
}

const json = (f: string): Json => JSON.parse(read(f)) as Json;

describe("deed-sheet fixtures (published with the package)", () => {
  it("scans every fixture, not nothing", () => {
    expect(files.length).toBeGreaterThanOrEqual(29);
    expect(caseFiles).toHaveLength(14);
  });

  it("recognises the usual signature shapes and passes ordinary text", () => {
    for (const t of ["RN 12/2024", "A-12/2024", "K 12/2024", "Rep. A nr 12/2024", "Rep A 345/2019", "A.12/2024", "nr 7/2021"]) {
      expect(SIGNATURE_LIKE.test(t), t).toBe(true);
    }
    for (const t of ["since 03/2020 onwards", "1/4", "price 12/2024 m2 total", "2024/2025"]) expect(SIGNATURE_LIKE.test(t), t).toBe(false);
  });

  it("holds no signature key with a value and no signature-like text", () => {
    const found: string[] = [];
    for (const f of files) {
      walk(json(f), (key, v) => {
        if (key !== null && /signature/i.test(key) && v !== null && v !== "") found.push(`${rel(f)}: key ${key}`);
        if (typeof v === "string" && SIGNATURE_LIKE.test(v)) found.push(`${rel(f)}: ${v.slice(0, 40)}`);
      });
    }
    expect(found).toEqual([]);
  });

  it("leaves the signature cells of every Transakcje row empty or gated", () => {
    const tx = DEED_SHEET_SPEC.sheets.find((s) => s.key === "tx")!;
    const at = ["tx.deed_signature", "tx.same_signature_count"].map((id) => tx.columns.findIndex((c) => c.id === id));
    expect(at).not.toContain(-1);
    for (const f of caseFiles) {
      const rows = (json(f) as { expected: Record<string, { rows: Json[][] }> }).expected[tx.name]!.rows;
      expect(rows.length, rel(f)).toBeGreaterThan(0);
      for (const row of rows) for (const i of at) expect([null, "GATED"], `${rel(f)} column ${i}`).toContain(row[i]);
    }
  });

  it("holds only synthetic unit ids: the number of a real unit is the tail of its id", () => {
    const real: string[] = [];
    let seen = 0;
    for (const f of files) {
      for (const m of read(f).matchAll(UNIT_ID_TAIL)) {
        seen += 1;
        if (!/^U\d\d$/.test(m[1]!) || m[2] !== undefined) real.push(`${rel(f)}: ${m[0]}`);
      }
    }
    expect(seen, "no unit id found, the pattern would pass vacuously").toBeGreaterThan(0);
    expect(real).toEqual([]);
  });

  it("holds only public fields in every fixture", () => {
    const found: string[] = [];
    for (const f of files) {
      walk(json(f), (key) => {
        if (key !== null && NON_PUBLIC.some((t) => key.toLowerCase().includes(t))) found.push(`${rel(f)}: key ${key}`);
      });
    }
    expect(found).toEqual([]);
  });

  it("answers carry no source but its version date", () => {
    for (const f of files.filter((x) => x.endsWith(".api.json"))) {
      for (const r of (json(f) as { responses: { data: { source: object | null } }[] }).responses) {
        if (r.data.source !== null) expect(Object.keys(r.data.source), rel(f)).toEqual(["version_date"]);
      }
    }
  });

  it("keeps the price vectors to neutral keys and the public answer", () => {
    const f = json(VECTORS_FILE) as { vectors: { key: string; answer: { data: { id: string; deed: object; source: object } } }[] };
    expect(f.vectors.length).toBeGreaterThan(0);
    for (const v of f.vectors) {
      expect(v.key).toMatch(/^v\d\d$/);
      expect(v.answer.data.id).toBe(v.key);
      expect(Object.keys(v.answer.data.deed)).toEqual(["date"]);
      expect(Object.keys(v.answer.data.source)).toEqual(["version_date"]);
    }
  });

  it("keeps only the id of each input transaction and a neutral description", () => {
    for (const f of caseFiles) {
      const c = json(f) as { description: string; input: { [k: string]: Json }[] };
      expect(c.input.map((t) => Object.keys(t)), rel(f)).toEqual(c.input.map(() => ["id"]));
      expect(NON_PUBLIC.filter((t) => c.description.toLowerCase().includes(t)), rel(f)).toEqual([]);
    }
  });
});
