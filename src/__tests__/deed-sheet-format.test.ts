import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeedRecord, DeedRecordObject, DeedRecordProperty, DeedRecordResponse } from "../api-client.js";
import {
  DEED_COLUMN_MAP, DEED_GATED_TEXT, DEED_HELPER_COLUMNS, DEED_SHEET_MAX_CHARS, DEED_TABLE_COLUMNS, deedPricePerM2, escapeDeedCell, formatTransactionProperties,
  voivodeshipName,
} from "../deed-sheet/format.js";
import { DEED_SHEET_SPEC, type DeedSheetKey } from "../deed-sheet/spec.js";

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "deed-sheet");
const readJson = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURE_DIR, name), "utf-8")) as T;

type ExpectedCell = null | "GATED" | { t: string; v: string };
interface SheetFixture {
  case: string;
  input: { id: string }[];
  expected: Record<string, { headers: string[]; rows: ExpectedCell[][] }>;
}
interface ApiFixture { responses: DeedRecordResponse[] }

const CASES = readdirSync(FIXTURE_DIR).filter((f) => f.endsWith(".json") && !f.endsWith(".api.json")).map((f) => f.slice(0, -5)).sort();
const SHEETS = DEED_SHEET_SPEC.sheets;
const HELPERS = new Set<string>(Object.values(DEED_HELPER_COLUMNS));
// The transaction id sits at a different place in each sheet.
const txIdAt = (s: (typeof SHEETS)[number]): number => s.columns.findIndex((c) => c.id === (s.key === "tx" ? "tx.id" : `${s.key}.tx_id`));

// ── a reader of the answer, independent of the formatter ─────────────────

const unescapeCell = (v: string): string => v.replace(/\\(.)/g, (_, c: string) => (c === "n" ? "\n" : c === "r" ? "\r" : c));

function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === "\\") { cur += ch + (line[i + 1] ?? ""); i++; }
    else if (ch === "|") { cells.push(cur); cur = ""; }
    else cur += ch;
  }
  cells.push(cur);
  // One space pads each side of a cell; anything more belongs to the value.
  return cells.slice(1, -1).map((c) => unescapeCell(c.slice(1, -1)));
}

interface ParsedSheet {
  rows: Record<string, string>[]; // header → cell text
  headers: string[];
  noRows: boolean;
  empty: string[]; // headers named as empty in every row shown
  mapped: string[]; // headers the answer sends elsewhere
  leftOut: string[]; // the mapped ones that were dropped for size
}

const MAP_MARKER = "Columns of the deed sheet";

function parseAnswer(answer: string): Record<string, ParsedSheet> {
  const lines = answer.split("\n");
  const mapAt = lines.findIndex((l) => l.startsWith(MAP_MARKER));
  expect(mapAt).toBeGreaterThan(0);
  const out: Record<string, ParsedSheet> = {};
  for (const s of SHEETS) {
    const sheet: ParsedSheet = { rows: [], headers: [], noRows: false, empty: [], mapped: [], leftOut: [] };
    const at = lines.findIndex((l, i) => i < mapAt && l === `${s.name}:`);
    if (at >= 0) {
      sheet.headers = splitRow(lines[at + 1]!);
      expect(lines[at + 2]).toMatch(/^\|(---\|)+$/);
      for (let i = at + 3; lines[i]?.startsWith("| "); i++) {
        const cells = splitRow(lines[i]!);
        expect(cells).toHaveLength(sheet.headers.length);
        sheet.rows.push(Object.fromEntries(sheet.headers.map((h, j) => [h, cells[j]!])));
      }
    }
    const mapStart = lines.findIndex((l, i) => i > mapAt && (l === `${s.name}:` || l.startsWith(`${s.name}: no rows`)));
    expect(mapStart).toBeGreaterThan(mapAt);
    sheet.noRows = lines[mapStart] !== `${s.name}:`;
    for (let i = mapStart + 1; lines[i]?.startsWith("- "); i++) {
      const m = /^- ((?:"[^"]+"(?:, )?)+): (.*)$/.exec(lines[i]!);
      expect(m).not.toBeNull();
      const headers = [...m![1]!.matchAll(/"([^"]+)"/g)].map((x) => x[1]!);
      (m![2] === "empty in every row shown" ? sheet.empty : sheet.mapped).push(...headers);
      if (m![2]!.startsWith("left out for size")) sheet.leftOut.push(...headers);
    }
    out[s.name] = sheet;
  }
  return out;
}

// ── fixtures against the formatter ───────────────────────────────────────

// `sheet` and `answer` are the cells of the column in row order, " / " between rows, "" for an empty cell.
interface Difference { case: string; tx: string; column: string; sheet: string; answer: string; reason: string }

// What the API element cannot say the way the recorded sheet does. Each entry must still differ, or the test fails.
const RATE_AS_NUMBER = "the element carries VAT as a number, so a rate the source wrote as \"23.00\" is named as 23";
const NO_DANGLING_MARKER = "a property reference pointing at no property has no marker in the element, so the split basis and the counts are the recorded ones";
const SEARCH_ROW_TYPE = "the sheet takes the type of a not loaded row from its search row; the answer shows that row apart and leaves the type cells empty";
const KNOWN_DIFFERENCES: Difference[] = [
  { case: "county_vat_rates", tx: "26B3B420-E02B-8D81-E84C-A56625D1DBD4", column: "tx.notes", sheet: "VAT nieruchomości w pliku: 23.00 (stawka); VAT składowych w pliku: 23 (stawka)", answer: "VAT nieruchomości w pliku: 23 (stawka); VAT składowych w pliku: 23 (stawka)", reason: RATE_AS_NUMBER },
  { case: "county_vat_rates", tx: "527B3969-87CF-F7A2-079E-1379BE9CACC8", column: "tx.notes", sheet: "VAT transakcji w pliku: 23.00 (stawka); VAT nieruchomości w pliku: 23.00 (stawka)", answer: "VAT transakcji w pliku: 23 (stawka); VAT nieruchomości w pliku: 23 (stawka)", reason: RATE_AS_NUMBER },
  { case: "county_vat_rates", tx: "3499ADE8-D97C-4C5D-F670-2E48B3DA22A4", column: "tx.notes", sheet: "VAT nieruchomości w pliku: 23.00 (stawka); VAT składowych w pliku: 23 (stawka)", answer: "VAT nieruchomości w pliku: 23 (stawka); VAT składowych w pliku: 23 (stawka)", reason: RATE_AS_NUMBER },
  { case: "county_multi_property", tx: "8554D412-21B9-86FD-84EF-F92B78C34096", column: "tx.notes", sheet: "VAT nieruchomości w pliku: 0.23 (stawka), 23.00 (stawka)", answer: "VAT nieruchomości w pliku: 0.23 (stawka), 23 (stawka)", reason: RATE_AS_NUMBER },
  { case: "synthetic_prices", tx: "SYN-Z-4", column: "tx.notes", sheet: "VAT transakcji w pliku: 23 (stawka); VAT nieruchomości w pliku: 0.23 (stawka); VAT składowych w pliku: 23.00 (stawka)", answer: "VAT transakcji w pliku: 23 (stawka); VAT nieruchomości w pliku: 0.23 (stawka); VAT składowych w pliku: 23 (stawka)", reason: RATE_AS_NUMBER },
  { case: "synthetic_dangling", tx: "SYN-D-1", column: "tx.notes", sheet: DEED_SHEET_SPEC.notes.state.uncertain, answer: DEED_SHEET_SPEC.notes.price.sumMismatch, reason: NO_DANGLING_MARKER },
  { case: "synthetic_dangling", tx: "SYN-D-1", column: "tx.property_count", sheet: "", answer: "1", reason: NO_DANGLING_MARKER },
  { case: "synthetic_dangling", tx: "SYN-D-1", column: "tx.parcel_count", sheet: "", answer: "1", reason: NO_DANGLING_MARKER },
  { case: "synthetic_dangling", tx: "SYN-D-1", column: "tx.building_count", sheet: "", answer: "0", reason: NO_DANGLING_MARKER },
  { case: "synthetic_dangling", tx: "SYN-D-1", column: "tx.unit_count", sheet: "", answer: "0", reason: NO_DANGLING_MARKER },
  ...([["SYN-N-3", "lokalowa"], ["SYN-N-4", "lokalowa"], ["SYN-N-5", "gruntowa niezabudowana"]] as const).flatMap(([tx, type]) =>
    ["tx.property_types"].map((column): Difference => ({ case: "synthetic_not_loaded", tx, column, sheet: type, answer: "", reason: SEARCH_ROW_TYPE }))),
  {
    case: "synthetic_shares", tx: "SYN-S-5", column: "obj.area_unit", sheet: "ar", answer: "",
    reason: "the element carries only m2 and ha: another unit comes as no unit and no square metres, the native value stays",
  },
];

const key = (d: Omit<Difference, "reason">): string => `${d.case} | ${d.tx} | ${d.column} | ${d.sheet} -> ${d.answer}`;
const cellText = (c: ExpectedCell): string => (c === null ? "" : c === "GATED" ? "GATED" : c.v);

function sameNumber(a: string, b: string): boolean {
  return a !== "" && b !== "" && Number(a.replace(",", ".")) === Number(b.replace(",", "."));
}

function matches(expected: ExpectedCell, actual: string, list: boolean): boolean {
  if (expected === null) return actual === "";
  if (expected === "GATED") return actual === DEED_GATED_TEXT;
  if (expected.t === "n") return sameNumber(expected.v, actual);
  if (!list) return actual === expected.v;
  const [e, a] = [expected.v.split("; "), actual.split("; ")];
  return e.length === a.length && e.every((slot, i) => slot === a[i] || sameNumber(slot, a[i]!));
}

function differences(id: string): string[] {
  const f = readJson<SheetFixture>(`${id}.json`);
  const api = readJson<ApiFixture>(`${id}.api.json`);
  const found: string[] = [];
  api.responses.forEach((res, i) => {
    const tx = f.input[i]!.id;
    const parsed = parseAnswer(formatTransactionProperties(res));
    for (const s of SHEETS) {
      const exp = f.expected[s.name]!;
      const rows = exp.rows.filter((r) => (r[txIdAt(s)] as { v: string }).v === tx);
      const got = parsed[s.name]!;
      if (got.rows.length !== rows.length) {
        found.push(key({ case: id, tx, column: `${s.key}.rows`, sheet: String(rows.length), answer: String(got.rows.length) }));
        continue;
      }
      for (const colId of DEED_TABLE_COLUMNS[s.key].filter((c) => !HELPERS.has(c))) {
        const col = s.columns.find((c) => c.id === colId)!;
        const at = s.columns.indexOf(col);
        const answer = rows.map((_, n) => got.rows[n]![col.header] ?? "");
        const same = rows.every((r, n) => matches(r[at]!, answer[n]!, col.list === true));
        if (!same) found.push(key({ case: id, tx, column: colId, sheet: rows.map((r) => cellText(r[at]!)).join(" / "), answer: answer.join(" / ") }));
      }
    }
  });
  return found;
}

describe("deed record answer against the shared sheet fixtures", () => {
  it.each(CASES)("%s: every filled column equals the recorded sheet, apart from the named differences", (id) => {
    const known = KNOWN_DIFFERENCES.filter((d) => d.case === id).map(key).sort();
    expect(differences(id).sort()).toEqual(known);
  });

  it("every named difference has a reason", () => {
    for (const d of KNOWN_DIFFERENCES) expect(d.reason.length).toBeGreaterThan(20);
  });

  it.each(CASES)("%s: every sheet header is in a table, named as empty or sent elsewhere, exactly once", (id) => {
    for (const res of readJson<ApiFixture>(`${id}.api.json`).responses) {
      const parsed = parseAnswer(formatTransactionProperties(res));
      for (const s of SHEETS) {
        const got = parsed[s.name]!;
        const core = got.headers.filter((h) => !HELPERS.has(h));
        if (got.noRows) {
          expect([...core, ...got.empty, ...got.mapped]).toEqual([]);
          continue;
        }
        expect([...core, ...got.empty, ...got.mapped].sort()).toEqual(s.columns.map((c) => c.header).sort());
      }
    }
  });

  it("the tables and the column map split the spec's columns between them", () => {
    for (const s of SHEETS) {
      const filled = DEED_TABLE_COLUMNS[s.key as DeedSheetKey].filter((c) => !HELPERS.has(c));
      const mapped = DEED_COLUMN_MAP[s.key as DeedSheetKey].flatMap(([ids]) => ids);
      expect([...filled, ...mapped].sort()).toEqual(s.columns.map((c) => c.id).sort());
      expect(new Set(s.columns.map((c) => c.header)).size).toBe(s.columns.length);
    }
  });
});

// ── the column map's rules, applied by a reader ──────────────────────────

const H = (id: string): string => SHEETS.flatMap((s) => s.columns).find((c) => c.id === id)!.header;
type ObjRow = Record<string, string>;

function distinctObjects(rows: ObjRow[], kind: string): ObjRow[] {
  const seen = new Map<string, ObjRow>();
  for (const r of rows) if (r[H("obj.kind")] === kind && !seen.has(r.object_no!)) seen.set(r.object_no!, r);
  return [...seen.values()];
}

const dec = (v: string): number => Number(v.replace(",", "."));

function shareSide(share: string): "full" | "partial" | "unreadable" {
  const m = /^(\d+)\/(\d+)$/.exec(share.trim());
  if (!m) return "unreadable";
  const [n, d] = [Number(m[1]), Number(m[2])];
  return d === 0 || n === 0 || n > d ? "unreadable" : n === d ? "full" : "partial";
}
const total = (values: number[]): string => String(Number(values.reduce((a, b) => a + b, 0).toFixed(4)));

/** The Transakcje cells a reader gets by following the column map, keyed by column id; a rule the map does not state is absent. */
function followColumnMap(obj: ObjRow[], prop: Record<string, string>[]): Record<string, string> {
  const cell = (r: ObjRow | undefined, id: string): string => r?.[H(id)] ?? "";
  const [parcels, buildings, units] = ["działka", "budynek", "lokal"].map((k) => distinctObjects(obj, k)) as [ObjRow[], ObjRow[], ObjRow[]];
  const out: Record<string, string> = {};

  out["tx.precinct"] = [...new Set(parcels.map((r) => cell(r, "obj.id").split(".")[1]?.slice(0, 4) ?? "").filter(Boolean))].join("; ");
  const codes = [...new Set(parcels.map((r) => /^\d{2}/.exec(cell(r, "obj.id"))?.[0] ?? "").filter(Boolean))];
  out["tx.voivodeship"] = codes.map((c) => voivodeshipName(c)).join("; ");
  out["tx.precinct_name"] = [...new Set(parcels.map((r) => r[DEED_HELPER_COLUMNS.precinctName] ?? "").filter(Boolean))].join("; ");
  const ordered = ["lokal", "budynek", "działka"].flatMap((k) => obj.filter((r) => r[H("obj.kind")] === k));
  const addressed = ordered.find((r) => cell(r, "obj.city") || cell(r, "obj.street") || cell(r, "obj.building_number"));
  out["tx.city"] = cell(addressed, "obj.city");
  out["tx.street"] = cell(addressed, "obj.street");
  out["tx.building_number"] = cell(addressed, "obj.building_number");
  out["tx.parcel_ids"] = parcels.map((r) => cell(r, "obj.id")).join("; ");
  out["tx.unit_ids"] = units.map((r) => cell(r, "obj.id")).join("; ");

  const shareOf = new Map(prop.map((p) => [p[H("prop.lp")]!, p[H("prop.share")] ?? ""]));
  for (const [kind, rows] of [["parcel", parcels], ["unit", units]] as const) {
    const areas = rows.map((r) => cell(r, "obj.area_m2"));
    const known = rows.length > 0 && areas.every(Boolean);
    out[`tx.${kind}_area_sum`] = known ? total(areas.map(dec)) : "";
    // Every share the object is listed under, over all its Obiekty rows.
    const sides = rows.map((r) => new Set(obj.filter((o) => o.object_no === r.object_no).map((o) => shareSide(shareOf.get(cell(o, "obj.property_lp")) ?? ""))));
    const readable = known && sides.every((s) => s.size === 1 && !s.has("unreadable"));
    const part = (side: "full" | "partial"): string => (readable ? total(areas.filter((_, i) => sides[i]!.has(side)).map(dec)) : "");
    out[`tx.${kind}_area_full`] = part("full");
    out[`tx.${kind}_area_partial`] = part("partial");
  }

  // The distinct values in row order, rows without one skipped: one value as it is, two or more joined with "; " (a number with a decimal comma).
  const common = (rows: ObjRow[], id: string, kind: "text" | "number" | "set"): string => {
    const key = (v: string): string => (kind === "number" ? String(dec(v)) : kind === "set" ? [...new Set(v.split(", ").filter(Boolean))].sort().join("|") : v);
    const seen = new Map<string, string>();
    for (const r of rows) {
      const v = cell(r, id);
      if (v && !seen.has(key(v))) seen.set(key(v), v);
    }
    const values = [...seen.values()];
    return values.length <= 1 ? values[0] ?? "" : values.map((v) => (kind === "number" ? v.replace(".", ",") : v)).join("; ");
  };
  out["tx.parcel_land_use"] = common(parcels, "obj.land_use", "text");
  out["tx.parcel_mpzp"] = common(parcels, "obj.mpzp", "set");
  out["tx.building_id"] = buildings.map((r) => cell(r, "obj.id")).join("; ");
  out["tx.building_type"] = common(buildings, "obj.building_type", "text");
  out["tx.unit_function"] = common(units, "obj.unit_function", "text");
  out["tx.unit_ancillary_area"] = common(units, "obj.ancillary_area", "number");
  out["tx.unit_rooms"] = common(units, "obj.rooms", "number");
  out["tx.unit_floor"] = common(units, "obj.floor", "number");
  return out;
}

// Where following the map gives another cell than the recorded sheet. Each entry must still differ, or the test fails.
const HIDDEN_ID = "the identifier is hidden on the plan, so the answer cannot give what the recorded sheet derives from it";
const MAP_DIFFERENCES: Difference[] = [
  { case: "synthetic_not_loaded", tx: "SYN-N-1", column: "tx.city", sheet: "Kraków", answer: "", reason: "the sheet fills a locality the objects lack from the search row of the transaction, which the answer does not carry" },
  { case: "synthetic_dangling", tx: "SYN-D-1", column: "tx.parcel_area_full", sheet: "", answer: "1000", reason: NO_DANGLING_MARKER },
  { case: "synthetic_dangling", tx: "SYN-D-1", column: "tx.parcel_area_partial", sheet: "", answer: "0", reason: NO_DANGLING_MARKER },
  { case: "synthetic_dangling", tx: "SYN-D-1", column: "tx.parcel_area_sum", sheet: "", answer: "1000", reason: NO_DANGLING_MARKER },
  { case: "synthetic_gated", tx: "SYN-G-1", column: "tx.parcel_ids", sheet: "126104_9.0053.100", answer: DEED_GATED_TEXT, reason: HIDDEN_ID },
  { case: "synthetic_gated", tx: "SYN-G-1", column: "tx.precinct", sheet: "0053", answer: "", reason: HIDDEN_ID },
  { case: "synthetic_gated", tx: "SYN-G-1", column: "tx.voivodeship", sheet: "małopolskie", answer: "", reason: HIDDEN_ID },
  { case: "synthetic_gated", tx: "SYN-G-1", column: "tx.unit_ids", sheet: "126104_9.0053.100_BUD.U01_LOK", answer: DEED_GATED_TEXT, reason: HIDDEN_ID },
  { case: "synthetic_gated", tx: "SYN-G-2", column: "tx.parcel_ids", sheet: "126104_9.0053.101", answer: DEED_GATED_TEXT, reason: HIDDEN_ID },
  { case: "synthetic_gated", tx: "SYN-G-2", column: "tx.precinct", sheet: "0053", answer: "", reason: HIDDEN_ID },
  { case: "synthetic_gated", tx: "SYN-G-2", column: "tx.voivodeship", sheet: "małopolskie", answer: "", reason: HIDDEN_ID },
];

function mapDifferences(id: string): string[] {
  const f = readJson<SheetFixture>(`${id}.json`);
  const api = readJson<ApiFixture>(`${id}.api.json`);
  const sheet = SHEETS.find((s) => s.key === "tx")!;
  const found: string[] = [];
  api.responses.forEach((res, i) => {
    if (res.data?.state !== "loaded") return;
    const tx = f.input[i]!.id;
    const parsed = parseAnswer(formatTransactionProperties(res));
    const derived = followColumnMap(parsed["Obiekty"]!.rows, parsed["Nieruchomości"]!.rows);
    const row = f.expected[sheet.name]!.rows.find((r) => (r[txIdAt(sheet)] as { v: string }).v === tx)!;
    for (const [colId, value] of Object.entries(derived)) {
      const col = sheet.columns.find((c) => c.id === colId)!;
      const want = row[sheet.columns.indexOf(col)]!;
      const wanted = want === "GATED" ? DEED_GATED_TEXT : cellText(want);
      const same = wanted === value || sameNumber(wanted, value)
        || (wanted.split("; ").length === value.split("; ").length && wanted.split("; ").every((slot, n) => slot === value.split("; ")[n] || sameNumber(slot, value.split("; ")[n]!)));
      if (!same) found.push(key({ case: id, tx, column: colId, sheet: wanted, answer: value }));
    }
  });
  return found;
}

describe("the column map against the shared sheet fixtures", () => {
  it.each(CASES)("%s: a reader following the map gets the recorded Transakcje cells, apart from the named differences", (id) => {
    expect(mapDifferences(id).sort()).toEqual(MAP_DIFFERENCES.filter((d) => d.case === id).map(key).sort());
  });

  it("every named difference of the map has a reason", () => {
    for (const d of MAP_DIFFERENCES) expect(d.reason.length).toBeGreaterThan(20);
  });

  it("covers every column the map gives a rule for", () => {
    const ruled = DEED_COLUMN_MAP.tx.flatMap(([ids]) => ids).filter((c) => !["tx.lp", "tx.deed_signature", "tx.same_signature_count", "tx.county", "tx.municipality"].includes(c));
    const empty = Object.keys(followColumnMap([], []));
    expect(empty.sort()).toEqual([...ruled].sort());
  });
});

// ── synthetic records ────────────────────────────────────────────────────

function object(over: Partial<DeedRecordObject> = {}): DeedRecordObject {
  return {
    object_key: "parcel:140101_1.0001.1", kind: "parcel", registry_id: "140101_1.0001.1", parcel_number: "1", area: 500, area_unit: "m2", area_m2: 500,
    land_use: null, mpzp: [], building_type: null, unit_function: null, rooms: null, floor: null, ancillary_area: null,
    building_usable_area: null, price: null, vat: null, address: null, ...over,
  };
}

const parcel = (n: number): DeedRecordObject =>
  object({ object_key: `parcel:140101_1.0001.${n}`, registry_id: `140101_1.0001.${n}`, parcel_number: String(n), land_use: "gruntyRolne", mpzp: ["R"] });

function property(lp: number, objects: DeedRecordObject[], over: Partial<DeedRecordProperty> = {}): DeedRecordProperty {
  return {
    lp, property_type: 1, ownership_type: 1, ownership_share: "1/1", land_area: null,
    land_area_unit: null, land_area_unit_basis: "file", land_area_m2: null, property_price: 100000,
    property_vat: null, objects, ...over,
  };
}

function record(properties: DeedRecordProperty[], over: Partial<DeedRecord> = {}): DeedRecord {
  return {
    id: "11111111-2222-4333-8444-555555555555", source_id: "SRC-1", transaction_number: null, state: "loaded", deed: { date: "2025-05-05" },
    header: {
      price_gross: 100000, vat: null, transaction_date: "2025-05-05", transaction_type: 1, market_type: 2,
      seller_type: 3, buyer_type: 3,
    },
    header_mismatch: [],
    source: { version_date: "2026-11-01" },
    property_count: properties.length, property_count_basis: "explicit", objects_skipped_count: 0, properties, representative: null,
    truncated: false, properties_count: properties.length, objects_count: properties.reduce((n, p) => n + p.objects.length, 0), ...over,
  };
}

const answer = (data: DeedRecord | null, gated: string[] = [], maxChars?: number): string =>
  formatTransactionProperties({ data, gated_fields: gated }, { maxChars });

describe("cell escaping", () => {
  it("round-trips pipes, backslashes and line breaks through a table", () => {
    const share = "1/2 | a\\b\nc \\| d\\n\rx";
    const got = parseAnswer(answer(record([property(1, [parcel(1)], { ownership_share: share })])));
    expect(got["Nieruchomości"]!.rows[0]!["Udział"]).toBe(share);
    expect(got["Nieruchomości"]!.rows).toHaveLength(1);
  });

  it.each(["", "plain", "a|b", "a\\|b", "\\", "\\n", "x\ny", "| |", "\\\\|", " padded ", "a\rb", "a\r\nb", "\\r", "\t x"])("escapes %j reversibly, on one line and with no bare pipe", (v) => {
    const escaped = escapeDeedCell(v);
    expect(unescapeCell(escaped)).toBe(v);
    expect(escaped).not.toMatch(/[\n\r]/);
    expect(escaped.replace(/\\./g, "")).not.toContain("|");
  });
});

describe("answer size", () => {
  // Measured without a ceiling: 1 property x 500 parcels = 57 652 chars, 2 000 properties without objects = 350 186; the smallest answer is 4 689.
  // Clients warn from about 10 000 tokens and save to a file from 50 000 characters, so the ceiling is 30 000 characters.
  const big = record([property(1, Array.from({ length: 500 }, (_, i) => parcel(i + 1)))]);
  const wide = record(Array.from({ length: 2000 }, (_, i) => property(i + 1, [])));

  it("has a ceiling under the clients' thresholds", () => {
    expect(DEED_SHEET_MAX_CHARS).toBe(30_000);
    expect(answer(big, [], Infinity).length).toBeGreaterThan(DEED_SHEET_MAX_CHARS);
    expect(answer(wide, [], Infinity).length).toBeGreaterThan(DEED_SHEET_MAX_CHARS);
  });

  it("cuts 500 objects at a row boundary and says how many are shown and where the rest is", () => {
    const text = answer(big);
    expect(text.length).toBeLessThanOrEqual(DEED_SHEET_MAX_CHARS);
    const got = parseAnswer(text);
    const shown = got["Obiekty"]!.rows.length;
    expect(shown).toBeGreaterThan(200);
    expect(shown).toBeLessThan(500);
    expect(got["Nieruchomości"]!.rows).toHaveLength(1);
    expect(text).toContain(`Shown ${shown} of 500 objects (1 of 1 properties). The rest cannot be fetched through this tool`);
    expect(text).toContain("https://cenogram.pl/ceny-transakcyjne?src=mcpstdio");
    // The export has a cap of its own, so the answer does not promise the whole list there.
    expect(text).toContain("export of the search, which may be capped as well");
    expect(text).not.toContain("full list");
    // One more row would not fit.
    expect(text.length + text.split("\n").find((l) => l.startsWith(`| 1 | ${shown} |`))!.length + 1).toBeGreaterThan(DEED_SHEET_MAX_CHARS);
    // The cut is the formatter's: the record is whole, so derived cells stay.
    expect(got["Transakcje"]!.rows[0]!["Liczba działek"]).toBe("500");
    expect(text).not.toContain("left empty");
  });

  it("cuts properties when they alone pass the ceiling", () => {
    const text = answer(wide);
    expect(text.length).toBeLessThanOrEqual(DEED_SHEET_MAX_CHARS);
    const got = parseAnswer(text);
    const shown = got["Nieruchomości"]!.rows.length;
    expect(shown).toBeGreaterThan(200);
    expect(shown).toBeLessThan(2000);
    expect(got["Obiekty"]!.noRows).toBe(true);
    expect(text).toContain(`Shown 0 of 0 objects (${shown} of 2000 properties).`);
    // Two thousand list items do not fit in one row: the list cells go to the column map, the counts stay.
    expect(got["Transakcje"]!.leftOut).toEqual(["Typy nieruchomości", "Rodzaje prawa", "Udziały", "Ceny nieruchomości brutto [zł]", "Pow. gruntu z aktu [m²]"]);
    expect(got["Transakcje"]!.rows[0]!["Liczba nieruchomości"]).toBe("2000");
    // The lists left out can be put together only for the rows that are in the answer.
    expect(text).toContain("joined with \"; \" - only for the properties shown above: the other properties are not in this answer");
    expect(parseAnswer(answer(big))["Transakcje"]!.leftOut).toEqual([]);
  });

  it("keeps the property rows and cuts only objects when both are many", () => {
    const text = answer(record(Array.from({ length: 100 }, (_, i) => property(i + 1, Array.from({ length: 5 }, (_, j) => parcel(i * 5 + j + 1))))));
    expect(text.length).toBeLessThanOrEqual(DEED_SHEET_MAX_CHARS);
    const got = parseAnswer(text);
    expect(got["Nieruchomości"]!.rows).toHaveLength(100);
    expect(text).toContain(`Shown ${got["Obiekty"]!.rows.length} of 500 objects (100 of 100 properties).`);
  });

  it("an answer the API cut says so and leaves the cells that need the whole record empty", () => {
    const text = answer(record([property(1, [parcel(1), parcel(2)])], { truncated: true, objects_count: 800, properties_count: 3, property_count: 3 }));
    expect(text).toContain("Shown 2 of 800 objects (1 of 3 properties).");
    expect(text).toContain("are left empty");
    const got = parseAnswer(text);
    expect(got["Transakcje"]!.empty).toEqual(expect.arrayContaining(["Liczba działek", "Udziały", "Typy nieruchomości"]));
    expect(got["Transakcje"]!.rows[0]!["Liczba nieruchomości"]).toBe("3");
    expect(got["Nieruchomości"]!.empty).toContain("Liczba działek");
  });

  it("list cells left out of a whole answer point at the property rows without a caveat", () => {
    const text = answer(record(Array.from({ length: 150 }, (_, i) => property(i + 1, []))));
    const got = parseAnswer(text);
    expect(got["Nieruchomości"]!.rows).toHaveLength(150);
    expect(got["Transakcje"]!.leftOut).toContain("Udziały");
    expect(text).not.toContain("only for the properties shown");
    expect(text).not.toContain("Shown ");
  });

  // The record's object count is the objects it stores; the skipped objects are counted apart.
  it("a record with skipped objects is whole when every stored object arrived", () => {
    const text = answer(record([property(1, [parcel(1), parcel(2)])], { objects_skipped_count: 4 }));
    expect(text).toContain("Incomplete objects: 4 objects of the source could not be read");
    expect(text).not.toContain("Shown ");
    expect(text).not.toContain("left empty");
    const got = parseAnswer(text);
    expect(got["Transakcje"]!.rows[0]!["Liczba działek"]).toBe("2");
    expect(got["Nieruchomości"]!.rows[0]!["Liczba działek"]).toBe("2");
    expect(got["Transakcje"]!.rows[0]!["Udziały"]).toBe("1/1");
  });

  it("a whole answer has no shown-of line", () => {
    expect(answer(record([property(1, [parcel(1)])]))).not.toContain("Shown ");
  });
});

describe("answer lines and states", () => {
  it("says how the property count is known", () => {
    const two = [property(1, [parcel(1)]), property(2, [parcel(2)])];
    const explicit = answer(record(two));
    expect(explicit).toContain("This transaction has 2 properties; a search_transactions row shows 1 of 2.");
    expect(explicit).not.toMatch(/reconstructed|uncertain/);
    expect(parseAnswer(explicit)["Transakcje"]!.rows[0]!["Uwagi"] ?? "").not.toContain(DEED_SHEET_SPEC.notes.state.uncertain);

    const reconstructed = answer(record(two, { property_count_basis: "reconstructed" }));
    expect(reconstructed).toContain("The property count is reconstructed, not confirmed.");
    expect(parseAnswer(reconstructed)["Transakcje"]!.rows[0]!["Uwagi"] ?? "").not.toContain(DEED_SHEET_SPEC.notes.state.uncertain);

    const uncertain = answer(record(two, { property_count_basis: "uncertain" }));
    expect(uncertain).toContain("The split into properties is uncertain");
    const row = parseAnswer(uncertain)["Transakcje"]!.rows[0]!;
    expect([row["Uwagi"], row["Liczba nieruchomości"], row["Liczba działek"]]).toEqual([DEED_SHEET_SPEC.notes.state.uncertain, "2", "2"]);

    expect(answer(record([property(1, [parcel(1)])]))).toContain("This transaction has 1 property.");
  });

  it("names a header mismatch and skipped objects", () => {
    const text = answer(record([property(1, [parcel(1)])], { header_mismatch: ["price_gross", "transaction_date"], objects_skipped_count: 3 }));
    expect(text).toContain("Header mismatch: the deed data and the search row differ in price_gross, transaction_date.");
    expect(text).toContain("Incomplete objects: 3 objects of the source could not be read and are not in the Obiekty table.");
    expect(answer(record([property(1, [parcel(1)])]))).not.toMatch(/Header mismatch|Incomplete objects/);
  });

  it("names the registry as the one generic source with the version date", () => {
    const line = (v: string): string | undefined => answer(record([property(1, [parcel(1)])], { source: { version_date: v } })).split("\n").find((l) => l.startsWith("Source:"));
    expect(line("2026-11-01")).toBe("Source: Rejestr Cen Nieruchomości (dane urzędowe), stan na 01.11.2026");
    expect(line("2026-09-30T08:15:00.000Z")).toBe("Source: Rejestr Cen Nieruchomości (dane urzędowe), stan na 30.09.2026");
    expect(line("")).toBe("Source: Rejestr Cen Nieruchomości (dane urzędowe)");
    expect(line("autumn")).toBe("Source: Rejestr Cen Nieruchomości (dane urzędowe), stan na autumn");
    expect(answer(record([property(1, [parcel(1)])], { source: null }))).not.toContain("Source:");
  });

  it("keeps a line feed in the version date or the transaction id from forging a table line", () => {
    const hostile = "x\n|---|---|\nINJECTED| a | b |";
    for (const text of [
      answer(record([property(1, [parcel(1)])], { source: { version_date: hostile } })),
      answer(record([property(1, [parcel(1)])], { id: hostile })),
      answer(record([], { id: hostile, state: "not_loaded", header: null, source: null, property_count: null, property_count_basis: null, properties_count: 0, objects_count: 0 })),
    ]) {
      expect(text.split("\n").filter((l) => l.startsWith("INJECTED") || l === "|---|---|")).toEqual([]);
      expect(text).toContain("\\nINJECTED\\|");
    }
  });

  it("numbers objects by identity and never prints the object key", () => {
    const shared = parcel(7);
    const unit = object({ object_key: "unit:secret-key", kind: "unit", registry_id: "U-1", parcel_number: null, area: 50, ancillary_area: 3.5, rooms: 0, floor: 0 });
    const text = answer(record([property(1, [shared, unit]), property(2, [shared])]));
    expect(text).not.toContain("secret-key");
    expect(text).not.toContain("parcel:");
    const rows = parseAnswer(text)["Obiekty"]!.rows;
    expect(rows.map((r) => [r["Lp. nieruchomości"], r.object_no, r["Typ obiektu"], r["ID obiektu"], r.parcel_number])).toEqual([
      ["1", "1", "działka", "140101_1.0001.7", "7"], ["1", "2", "lokal", "U-1", ""], ["2", "1", "działka", "140101_1.0001.7", "7"],
    ]);
    // A stated zero is printed; the ancillary area comes in square metres.
    expect([rows[1]!["Liczba izb"], rows[1]!["Piętro"], rows[1]!["Pow. przynależna"], rows[1]!["Jednostka pow. przynależnej"]]).toEqual(["0", "0", "3.5", "m2"]);
    expect(parseAnswer(text)["Transakcje"]!.rows[0]!["Liczba działek"]).toBe("1");
  });

  it("shows the gate marker for hidden identifiers and parcel numbers", () => {
    const hidden = [
      object({ object_key: "parcel:#1", registry_id: null, parcel_number: null }),
      object({ object_key: "unit:#2", kind: "unit", registry_id: null, parcel_number: null }),
    ];
    const text = answer(record([property(1, hidden)]), ["objects.registry_id", "objects.parcel_number", "objects.object_key"]);
    const rows = parseAnswer(text)["Obiekty"]!.rows;
    expect(rows.map((r) => [r.object_no, r["ID obiektu"], r.parcel_number])).toEqual([["1", DEED_GATED_TEXT, DEED_GATED_TEXT], ["2", DEED_GATED_TEXT, ""]]);
    expect(text).toContain(`Hidden on your plan: cells showing "${DEED_GATED_TEXT}".`);
    expect(text).not.toContain("#1");
  });

  it("says when a hidden field has no marker in its cells", () => {
    const one = [object({ price: null })];
    const two = answer(record([property(1, one)]), ["objects.price", "header.price_gross", "objects.object_key", "objects.some_other_id"]);
    expect(two).toContain("Also hidden on your plan: 2 other fields; their cells are empty here, which says nothing about the source.");
    expect(two).not.toContain("Hidden on your plan: cells showing");
    const single = answer(record([property(1, one)]), ["objects.registry_id", "objects.address.street"]);
    expect(single).toContain(`Hidden on your plan: cells showing "${DEED_GATED_TEXT}".`);
    expect(single).toContain("Also hidden on your plan: 1 other field; its cells are empty here");
    // Fields no cell is built from change nothing.
    expect(answer(record([property(1, one)]), ["objects.object_key", "objects.some_other_id"])).not.toContain("idden on your plan:");
    expect(answer(record([property(1, one)]))).not.toContain("idden on your plan:");
  });

  it("shows the native area without a unit when there are no square metres, and converts nothing", () => {
    const odd = object({ area: 5, area_unit: null, area_m2: null });
    const got = parseAnswer(answer(record([property(1, [odd], { land_area: 0.5, land_area_unit: "ha", land_area_m2: null })])));
    expect(got["Obiekty"]!.rows[0]!["Powierzchnia"]).toBe("5");
    expect(got["Obiekty"]!.empty).toEqual(expect.arrayContaining(["Jednostka wg pliku", "Powierzchnia [m²]"]));
    expect(got["Nieruchomości"]!.rows[0]!["Pow. gruntu z aktu"]).toBe("0.5");
    expect(got["Transakcje"]!.empty).toContain("Pow. gruntu z aktu [m²]");
  });

  it("a not_loaded transaction has one Transakcje row, the search row apart and no property table", () => {
    const text = answer(record([], {
      state: "not_loaded", header: null, source: null, property_count: null, property_count_basis: null,
      representative: {
        price_gross: 0, vat: null, transaction_type: 1, market_type: 2, seller_type: 3, buyer_type: 3,
        property_type: 4, ownership_type: 6, ownership_share: "1/2", property_area: 48.5, property_price: 250000,
      },
    }));
    const got = parseAnswer(text);
    expect(got["Transakcje"]!.rows).toHaveLength(1);
    expect(got["Transakcje"]!.rows[0]).toMatchObject({ Uwagi: `${DEED_SHEET_SPEC.notes.state.notLoaded}; ${DEED_SHEET_SPEC.notes.price.zeroTx}`, "Rodzaj transakcji": "wolny rynek", "Cena transakcji brutto [zł]": "0" });
    expect(got["Nieruchomości"]!.noRows).toBe(true);
    expect(got["Obiekty"]!.noRows).toBe(true);
    expect(text).not.toContain("Nieruchomości:\n|");
    expect(text).toContain("It describes one property and is not the deed's list of properties:");
    expect(text).toContain("| lokalowa | własność lokalu wraz z prawem związanym do nieruchomości wspólnej | 1/2 | 48.5 | 250000 |");
    expect(text).toContain("| property_type | ownership_type | ownership_share | property_area [m2] | property_price [zl] |");
    expect(text).toContain("is not loaded");
    // The state entry names the web search, which an MCP reader never sees: the legend maps it to the search row.
    expect(text).toContain("\"dane z wyszukiwarki\" there means the transaction's search row (as search_transactions returns it)");
  });

  it("an unknown id gets a short message", () => {
    expect(answer(null)).toMatch(/^Transaction id not found: /);
    expect(answer(null)).not.toContain("|");
  });

  it("leaves a missing code empty and keeps a code outside the dictionary as written", () => {
    // A second, labelled property keeps the property-type column from being dropped as empty.
    const text = answer(record([property(1, [parcel(1)], { property_type: null, ownership_type: 99 }), property(2, [parcel(2)])]));
    const row = parseAnswer(text)["Nieruchomości"]!.rows[0]!;
    expect([row["Typ nieruchomości"], row["Rodzaj prawa"]]).toEqual(["", "99"]);
  });

  it("labels MPZP symbols and camelCase names alike, splits one element at ';', and keeps an unknown code as written", () => {
    const parcelWith = (n: number, mpzp: string[]) => ({ ...parcel(n), mpzp });
    const text = answer(record([property(1, [
      parcelWith(1, ["MN"]),
      parcelWith(2, ["budownictwoMieszkanioweJednorodzinne"]),
      parcelWith(3, ["MN;budownictwoMieszkanioweWielorodzinne", "terenRozmieszczeniaDuzychObiektowHandlowych"]),
      parcelWith(4, ["MW; U", "XX", ""]),
      parcelWith(5, []),
    ])]));
    const rows = parseAnswer(text)["Obiekty"]!.rows;
    expect(rows.map((r) => r["Przeznaczenie MPZP"])).toEqual([
      "budownictwo mieszkaniowe jednorodzinne",
      "budownictwo mieszkaniowe jednorodzinne",
      "budownictwo mieszkaniowe jednorodzinne, budownictwo mieszkaniowe wielorodzinne, tereny rozmieszczenia obiektów handlowych o powierzchni sprzedaży powyżej 2000 m²",
      "budownictwo mieszkaniowe wielorodzinne, teren zabudowy usługowej, XX",
      "",
    ]);
  });
});

describe("price per square metre", () => {
  const unitObj = (n: number, area: number | null = 50): DeedRecordObject =>
    object({ object_key: `unit:140101_1.0001.1_BUD.${n}_LOK`, kind: "unit", registry_id: `140101_1.0001.1_BUD.${n}_LOK`, parcel_number: null, area, area_m2: area });
  const priced = (price: number | null, properties: DeedRecordProperty[], over: Partial<DeedRecord> = {}): DeedRecord =>
    record(properties, { header: { ...record([]).header!, price_gross: price }, ...over });
  const perM2 = (d: DeedRecord): string => parseAnswer(answer(d))["Transakcje"]!.rows[0]!["Cena za m² [zł/m²]"] ?? "";
  const flat = (over: Partial<DeedRecordProperty> = {}): DeedRecordProperty => property(1, [parcel(1), unitObj(1)], { property_type: 4, ...over });
  const land = (parcels: DeedRecordObject[], over: Partial<DeedRecordProperty> = {}): DeedRecordProperty => property(1, parcels, { property_type: 1, ...over });
  const parcelOf = (n: number, area: number | null): DeedRecordObject => ({ ...parcel(n), area, area_m2: area });

  it("divides the price by the area of the one flat and rounds half up on the exact value", () => {
    expect(perM2(priced(400000, [flat()]))).toBe("8000.00");
    expect(perM2(priced(300000, [property(1, [unitObj(1, 33)], { property_type: 4 })]))).toBe("9090.91");
    expect(perM2(priced(50000.05, [property(1, [unitObj(1, 10)], { property_type: 4 })]))).toBe("5000.01");
  });

  it("divides unbuilt land by the sum of its parcels, or by the declared area when a parcel has none", () => {
    expect(perM2(priced(240000, [land([parcelOf(1, 500), parcelOf(2, 300)])]))).toBe("300.00");
    expect(perM2(priced(100000, [land([parcelOf(1, null)], { land_area: 0.05, land_area_unit: "ha", land_area_m2: 500 })]))).toBe("200.00");
    expect(perM2(priced(100000, [land([parcelOf(1, null)])]))).toBe("");
  });

  it.each([
    ["built-up land with a building", [land([parcel(1), { ...unitObj(1), kind: "building" }], { property_type: 2 })]],
    ["built-up land without a building object", [land([parcel(1)], { property_type: 2 })]],
    ["land without a type", [land([parcel(1)], { property_type: null })]],
    ["land with a building", [land([parcel(1), { ...unitObj(1), kind: "building" }])]],
    ["a property without objects", [land([])]],
    ["two flats of different areas", [property(1, [unitObj(1, 40), unitObj(2, 60)], { property_type: 4 })]],
    ["two flats of different areas in two properties", [property(1, [{ ...unitObj(1, 50), unit_function: 1 }], { property_type: 4 }), property(2, [{ ...unitObj(2, 70), unit_function: 1 }], { property_type: 4 })]],
    ["a share of 1/2", [flat({ ownership_share: "1/2" })]],
    ["no share", [flat({ ownership_share: null })]],
    ["a share n/0", [flat({ ownership_share: "1/0" })]],
    ["a flat without an area", [property(1, [unitObj(1, null)], { property_type: 4 })]],
  ])("is empty for %s", (_name, properties) => {
    expect(perM2(priced(400000, properties))).toBe("");
  });

  // A caller without object identity: no registry id, the key numbers the objects in document order.
  const hiddenUnit = (n: number, area: number, unit_function: number): DeedRecordObject =>
    ({ ...unitObj(n, area), object_key: `unit:#${n}`, registry_id: null, unit_function });
  const asHidden = (o: DeedRecordObject, n: number): DeedRecordObject => ({ ...o, object_key: `unit:#${n}`, registry_id: null });

  it("gives a flat beside a garage the same price with the identity hidden as with it shown", () => {
    const shown = priced(850000, [
      property(1, [{ ...unitObj(1, 51.7), unit_function: 1 }], { property_type: 4, property_price: 780000 }),
      property(2, [{ ...unitObj(2, 12.5), unit_function: 5 }], { property_type: 4, property_price: 70000 }),
    ]);
    const hidden = priced(850000, [
      property(1, [hiddenUnit(1, 51.7, 1)], { property_type: 4, property_price: 780000 }),
      property(2, [hiddenUnit(2, 12.5, 5)], { property_type: 4, property_price: 70000 }),
    ]);
    expect(perM2(shown)).toBe("15087.04");
    expect(perM2(hidden)).toBe("15087.04");
    expect(deedPricePerM2(hidden)).toMatchObject({ amount: 780000, basis: "property" });
    // The flat's own price, with the garage unpriced, in one property.
    const own = (o: DeedRecordObject[]): DeedRecord => priced(690000, [property(1, o, { property_type: 4, property_price: 690000 })]);
    const flatPriced = { ...unitObj(1, 56.3), unit_function: 1, price: 640000 };
    expect(perM2(own([asHidden(flatPriced, 1), hiddenUnit(2, 1180, 5)]))).toBe(perM2(own([flatPriced, { ...unitObj(2, 1180), unit_function: 5 }])));
    expect(perM2(own([asHidden(flatPriced, 1), hiddenUnit(2, 1180, 5)]))).toBe("11367.67");
  });

  it("gives twin flats no price, with the identity hidden as with it shown", () => {
    const twins = (o: DeedRecordObject[]): DeedRecord => priced(1_000_000, [property(1, o, { property_type: 4 })]);
    const shown = [1, 2].map((n) => ({ ...unitObj(n, 50), unit_function: 1 }));
    for (const d of [twins(shown), twins([hiddenUnit(1, 50, 1), hiddenUnit(2, 50, 1)])]) {
      expect(deedPricePerM2(d)).toMatchObject({ value: "", amount: null, basis: "unsplit" });
    }
  });

  it("gives one unit the deed price over its area with the identity hidden", () => {
    expect(perM2(priced(400000, [property(1, [hiddenUnit(1, 50, 1)], { property_type: 4 })]))).toBe("8000.00");
    // The same unit written again keeps one key: still one unit.
    expect(perM2(priced(400000, [property(1, [hiddenUnit(1, 50, 1)], { property_type: 4 }), property(2, [hiddenUnit(1, 50, 1)], { property_type: 4 })]))).toBe("8000.00");
  });

  it.each(["1/1", "2/2", "1", "1.00"])("counts the whole share %j", (share) => {
    expect(perM2(priced(400000, [flat({ ownership_share: share })]))).toBe("8000.00");
  });

  it.each([0, null])("is empty for the price %j", (price) => {
    expect(perM2(priced(price, [flat()]))).toBe("");
  });

  it("is empty when the split is uncertain and when the API cut the answer", () => {
    expect(perM2(priced(400000, [flat()], { property_count_basis: "uncertain" }))).toBe("");
    expect(perM2(priced(400000, [flat()], { property_count_basis: "reconstructed" }))).toBe("8000.00");
    expect(perM2(priced(400000, [flat()], { truncated: true }))).toBe("");
    expect(perM2(priced(400000, [flat()], { properties_count: 2 }))).toBe("");
  });

  // A flat sold with a share in the land under it: the flat's property and a land-share property.
  const landShare = (over: Partial<DeedRecordProperty> = {}, objects: DeedRecordObject[] = [parcelOf(2, 1200)]): DeedRecordProperty =>
    property(2, objects, { property_type: 1, ownership_share: "1/50", ...over });

  it("divides by the flat's area when a share in the land goes with the flat, also when that share holds the flat's building", () => {
    const flatOnly = property(1, [unitObj(1, 45)], { property_type: 4 });
    const buildingObj: DeedRecordObject = { ...unitObj(9), kind: "building" };
    expect(perM2(priced(450000, [flatOnly, landShare()]))).toBe("10000.00");
    expect(perM2(priced(450000, [flatOnly, landShare({}, [parcelOf(2, 1200), buildingObj])]))).toBe("10000.00");
    expect(perM2(priced(450000, [flatOnly, landShare({}, [parcelOf(2, 1200), buildingObj]), landShare({ ownership_share: "1/20" }, [parcelOf(3, 800), buildingObj])]))).toBe("10000.00");
    // A property that is not a fractional land share (a whole house with its parcel, an unreadable share) would put its price outside the flat's area.
    expect(perM2(priced(450000, [flatOnly, landShare({ ownership_share: null })]))).toBe("");
    expect(perM2(priced(450000, [flatOnly, landShare({ ownership_share: "1/1" })]))).toBe("");
    expect(perM2(priced(450000, [flatOnly, property(3, [parcelOf(3, 600), buildingObj], { property_type: 2, ownership_share: "1/1" })]))).toBe("");
    // A building without land beside the flat and a second flat stay empty (a lone building: the table above).
    expect(perM2(priced(450000, [flatOnly, property(3, [buildingObj], { property_type: 2 })]))).toBe("");
    // A second unit in its own property: the flat's property price (100000) is divided, not the whole deed price.
    expect(perM2(priced(450000, [flatOnly, landShare({}, [parcelOf(2, 1200), buildingObj]), property(3, [unitObj(2, 20)], { property_type: 4 })]))).toBe("2222.22");
    expect(perM2(priced(450000, [property(1, [unitObj(1, 45)], { property_type: 4, ownership_share: "1/2" }), landShare()]))).toBe("");
    expect(perM2(priced(450000, [flatOnly, property(3, [unitObj(2, 20)], { property_type: 4 })]))).toBe("2222.22");
    // A property price equal to the deed price was never split, so the other unit leaves the flat without a price.
    expect(perM2(priced(200000, [{ ...flatOnly, property_price: 200000 }, property(3, [unitObj(2, 20)], { property_type: 4, property_price: 0 })]))).toBe("");
  });

  it("divides unbuilt land at shares by the deed's areas and unbuilt land at 1/1 across properties by the parcels", () => {
    const share = (n: number, area: number | null, over: Partial<DeedRecordProperty> = {}): DeedRecordProperty =>
      property(n, [parcelOf(n, 800)], { property_type: 1, ownership_share: "1/2", land_area: area, land_area_unit: "m2", land_area_m2: area, ...over });
    expect(perM2(priced(180000, [share(1, 400), share(2, 300)]))).toBe("257.14");
    expect(perM2(priced(180000, [share(1, 400), share(2, null)]))).toBe("");
    expect(perM2(priced(180000, [share(1, 400), share(2, 300, { ownership_share: null })]))).toBe("");
    // A whole plot beside a share is priced alone; 2 x 100000 stated against 180000 is no split, so the deed price.
    expect(perM2(priced(180000, [share(1, 400, { ownership_share: "1/1" }), share(2, 300)]))).toBe("450.00");
    expect(perM2(priced(180000, [share(1, 400, { ownership_share: "1/1", property_price: 120000 }), share(2, 300, { property_price: 60000 })]))).toBe("300.00");
    expect(perM2(priced(180000, [share(1, 400, { ownership_share: "1/1" }), share(2, 300, { ownership_share: "1/1" }), share(3, 200)]))).toBe("");
    expect(perM2(priced(100000, [land([parcelOf(1, 200)]), property(2, [parcelOf(2, 300)], { property_type: 1 })]))).toBe("200.00");
    expect(perM2(priced(100000, [land([parcelOf(1, 200)]), property(2, [parcelOf(2, 300)], { property_type: 2 })]))).toBe("");
  });

  it("is empty when the source skipped objects, and divides when it skipped none", () => {
    expect(perM2(priced(400000, [flat()], { objects_skipped_count: 0 }))).toBe("8000.00");
    expect(perM2(priced(400000, [flat()], { objects_skipped_count: 1 }))).toBe("");
    expect(perM2(priced(240000, [land([parcelOf(1, 500), parcelOf(2, 300)])], { objects_skipped_count: 2 }))).toBe("");
  });

  it("joins the price and the area notes in one cell and explains the column in the legend", () => {
    const d = priced(0, [land([parcelOf(1, 500)], { land_area_unit_basis: "county_rule" })]);
    expect(parseAnswer(answer(d))["Transakcje"]!.rows[0]!["Uwagi"]).toBe(`${DEED_SHEET_SPEC.notes.price.zeroTx}; ${DEED_SHEET_SPEC.notes.area.assumedM2}`);
    expect(answer(d)).toContain('- "Cena za m² [zł/m²]": the price of the deed\'s main unit');
  });

  it("names a ha value the API read as m² in both tables, shows the API's m² and no note without the flag", () => {
    const assumed = priced(90000, [land([parcelOf(1, 12513)], { ownership_share: "912/10000", property_price: 90000, land_area: 1141, land_area_unit: "ha", land_area_m2: 1141, land_area_m2_assumed: true })]);
    const got = parseAnswer(answer(assumed));
    expect(got["Transakcje"]!.rows[0]!["Pow. gruntu z aktu [m²]"]).toBe("1141");
    expect(got["Transakcje"]!.rows[0]!["Uwagi"]).toBe(DEED_SHEET_SPEC.notes.area.assumedM2);
    expect(got["Nieruchomości"]!.rows[0]!["Uwaga do powierzchni"]).toBe(DEED_SHEET_SPEC.notes.area.assumedM2);
    expect(got["Nieruchomości"]!.rows[0]!["Jednostka wg pliku"]).toBe("ha");
    // An API that predates the field omits it: nothing is assumed.
    const old = priced(90000, [land([parcelOf(1, 12513)], { property_price: 90000, land_area: 0.1141, land_area_unit: "ha", land_area_m2: 1141 })]);
    expect(parseAnswer(answer(old))["Transakcje"]!.rows[0]!["Uwagi"]).toBeUndefined();
  });

  it.each([
    { name: "a county rule alone", over: { land_area_unit_basis: "county_rule" as const }, noted: true },
    { name: "a county rule with the assumed flag false", over: { land_area_unit_basis: "county_rule" as const, land_area_m2_assumed: false }, noted: true },
    { name: "the assumed flag alone", over: { land_area_m2_assumed: true }, noted: true },
    { name: "a file unit without the flag", over: { land_area_unit_basis: "file" as const, land_area_m2_assumed: false }, noted: false },
  ])("notes the assumed unit in both tables for $name: $noted", ({ over, noted }) => {
    const got = parseAnswer(answer(priced(90000, [land([parcelOf(1, 500)], { property_price: 90000, land_area: 500, land_area_unit: "m2", land_area_m2: 500, ...over })])));
    const note = DEED_SHEET_SPEC.notes.area.assumedM2;
    expect(got["Transakcje"]!.rows[0]!["Uwagi"]).toBe(noted ? note : undefined);
    expect(got["Nieruchomości"]!.rows[0]!["Uwaga do powierzchni"]).toBe(noted ? note : undefined);
  });
});

// ── price checks in Uwagi and object identity ────────────────────────────

describe("price checks in Uwagi", () => {
  const { belowFloor, sumMismatch, vatMissing, zeroProperty } = DEED_SHEET_SPEC.notes.price;
  const unitObj = (): DeedRecordObject =>
    object({ object_key: "unit:140101_1.0001.1_BUD.1_LOK", kind: "unit", registry_id: "140101_1.0001.1_BUD.1_LOK", parcel_number: null, area: 40, area_m2: 40 });
  const withHeader = (over: Partial<NonNullable<DeedRecord["header"]>>, properties: DeedRecordProperty[], extra: Partial<DeedRecord> = {}): DeedRecord =>
    record(properties, { header: { ...record([]).header!, ...over }, ...extra });
  const flatAt = (price: number | null, over: Partial<DeedRecordProperty> = {}): DeedRecordProperty =>
    property(1, [unitObj()], { property_type: 4, property_price: price, ...over });
  const notesOf = (d: DeedRecord): string => parseAnswer(answer(d))["Transakcje"]!.rows[0]!["Uwagi"] ?? "";

  it.each([
    ["a flat at 4 999 zl", withHeader({ price_gross: 4999 }, [flatAt(4999)]), belowFloor],
    ["a flat at exactly 5 000 zl", withHeader({ price_gross: 5000 }, [flatAt(5000)]), ""],
    ["unbuilt land at 4 999 zl", withHeader({ price_gross: 4999 }, [property(1, [parcel(1)], { property_type: 1, property_price: 4999 })]), ""],
    ["a house at 1 000 zl", withHeader({ price_gross: 1000 }, [property(1, [parcel(1)], { property_type: 3, property_price: 1000 })]), belowFloor],
    ["a property of a type the registry does not name at 1 000 zl", withHeader({ price_gross: 1000 }, [property(1, [parcel(1)], { property_type: 9, property_price: 1000 })]), ""],
    ["a property without a type at 1 000 zl", withHeader({ price_gross: 1000 }, [property(1, [parcel(1)], { property_type: null, property_price: 1000 })]), ""],
    ["unbuilt land beside a built-up property at 1 000 zl", withHeader({ price_gross: 1000 }, [
      property(1, [parcel(1)], { property_type: 1, property_price: 500 }), property(2, [parcel(2)], { property_type: 2, property_price: 500 }),
    ]), belowFloor],
    ["a price of 0", withHeader({ price_gross: 0 }, [flatAt(0)]), DEED_SHEET_SPEC.notes.price.zeroTx],
    ["a sum 1.01% above the price", withHeader({ price_gross: 100000 }, [flatAt(101010)]), sumMismatch],
    ["a sum 1.01% below the price", withHeader({ price_gross: 100000 }, [flatAt(98990)]), sumMismatch],
    ["a sum 0.99% off the price", withHeader({ price_gross: 100000 }, [flatAt(100990)]), ""],
    ["a sum exactly 1% off the price", withHeader({ price_gross: 100000 }, [flatAt(101000)]), ""],
    ["two properties adding up", withHeader({ price_gross: 100000 }, [flatAt(40000), property(2, [parcel(2)], { property_price: 60000 })]), ""],
    ["a property without a price", withHeader({ price_gross: 100000 }, [flatAt(40000), property(2, [parcel(2)], { property_price: null })]), ""],
    ["a 0 next to a positive property price", withHeader({ price_gross: 100000 }, [flatAt(0), property(2, [parcel(2)], { property_price: 100000 })]), zeroProperty],
    ["every property price 0", withHeader({ price_gross: 100000 }, [flatAt(0)]), ""],
    ["an uncertain split: the state entry, no sum check", withHeader({ price_gross: 100000 }, [flatAt(50000)], { property_count_basis: "uncertain" }), DEED_SHEET_SPEC.notes.state.uncertain],
    ["the primary market without any VAT", withHeader({ market_type: 1 }, [flatAt(100000)]), vatMissing],
    ["the primary market with a VAT amount", withHeader({ market_type: 1, vat: 18699.19 }, [flatAt(100000)]), ""],
    ["the primary market with a VAT rate", withHeader({ market_type: 1, vat: 23 }, [flatAt(100000)]), "VAT transakcji w pliku: 23 (stawka)"],
    ["the primary market with VAT on a property only", withHeader({ market_type: 1 }, [flatAt(100000, { property_vat: 23 })]), "VAT nieruchomości w pliku: 23 (stawka)"],
    ["the secondary market without VAT", withHeader({ market_type: 2 }, [flatAt(100000)]), ""],
    ["all three in order", withHeader({ market_type: 1, price_gross: 4000 }, [flatAt(4500)]), `${belowFloor}; ${sumMismatch}; ${vatMissing}`],
  ])("%s", (_name, d, want) => {
    expect(notesOf(d)).toBe(want);
  });

  it("leaves Uwagi empty when the API cut the answer", () => {
    expect(notesOf(withHeader({ price_gross: 4999, market_type: 1 }, [flatAt(4999)], { truncated: true }))).toBe("");
  });

  const notLoaded = (over: Partial<NonNullable<DeedRecord["representative"]>>): DeedRecord =>
    record([], {
      state: "not_loaded", header: null, source: null, property_count: null, property_count_basis: null,
      representative: {
        price_gross: 90000, vat: null, transaction_type: 1, market_type: 2, seller_type: 3, buyer_type: 3,
        property_type: 4, ownership_type: 3, ownership_share: "1/1", property_area: 48, property_price: 90000, ...over,
      },
    });

  it("keeps the state entry and only the price and VAT checks its search row can answer when the deed data is not loaded", () => {
    const N = DEED_SHEET_SPEC.notes.state.notLoaded;
    expect(notesOf(notLoaded({ market_type: 1 }))).toBe(`${N}; ${vatMissing}`);
    expect(notesOf(notLoaded({ market_type: 1, vat: 18000 }))).toBe(N);
    expect(notesOf(notLoaded({ price_gross: 4000, property_type: 4 }))).toBe(`${N}; ${belowFloor}`);
    expect(notesOf(notLoaded({ price_gross: 4000, property_type: 1 }))).toBe(N);
    expect(notesOf(notLoaded({ price_gross: 4000, property_type: 9 }))).toBe(N);
    expect(notesOf(notLoaded({ price_gross: 4000, property_type: null }))).toBe(N);
    expect(notesOf(notLoaded({ price_gross: 100000, property_price: 50000 }))).toBe(N);
  });

  // Expected entries are written out as the spreadsheet export words them, so the two stay comparable.
  const SHEET_ZERO_TX = "cena transakcji 0 w RCN";
  const SHEET_VAT_RATE_23 = "VAT transakcji w pliku: 23 (stawka)";

  it("matches the spreadsheet export for a not loaded row with price 0 and a VAT rate or amount", () => {
    const N = DEED_SHEET_SPEC.notes.state.notLoaded;
    expect(notesOf(notLoaded({ price_gross: 0 }))).toBe(`${N}; ${SHEET_ZERO_TX}`);
    expect(notesOf(notLoaded({ vat: 23 }))).toBe(`${N}; ${SHEET_VAT_RATE_23}`);
    // An amount below the gross price is a plain number and gets no entry.
    expect(notesOf(notLoaded({ vat: 18000 }))).toBe(N);
    expect(notesOf(notLoaded({ price_gross: 0, vat: 23, market_type: 1 }))).toBe(`${N}; ${SHEET_ZERO_TX}; ${SHEET_VAT_RATE_23}`);
  });

  it("keeps the Transakcje table and drops only the search row when maxChars is 200", () => {
    const text = answer(notLoaded({ price_gross: 0, vat: 23 }), [], 200);
    const got = parseAnswer(text);
    expect(got["Transakcje"]!.rows).toHaveLength(1);
    expect(got["Transakcje"]!.rows[0]!["Uwagi"]).toBe(`${DEED_SHEET_SPEC.notes.state.notLoaded}; ${SHEET_ZERO_TX}; ${SHEET_VAT_RATE_23}`);
    expect(text).not.toContain("| property_type | ownership_type |");
    expect(text).toContain("is left out: the answer would pass the ceiling of 200 characters.");
    expect(answer(notLoaded({}), [], Infinity)).toContain("| property_type | ownership_type |");
  });
});

describe("one object across properties and repeats", () => {
  // The registry id is the identity; a repeated source object carries `#2` in its key but is the same parcel.
  const visible = (key: string): DeedRecordObject => object({ object_key: key, registry_id: "140101_1.0001.1" });
  const hidden = (key: string): DeedRecordObject => object({ object_key: key, registry_id: null, parcel_number: null });
  const parcelCount = (d: DeedRecord): string => parseAnswer(answer(d))["Transakcje"]!.rows[0]!["Liczba działek"] ?? "";
  const objectNos = (d: DeedRecord): string[] => parseAnswer(answer(d))["Obiekty"]!.rows.map((r) => r.object_no!);

  it("counts a repeated parcel once when the identity is visible", () => {
    const d = record([property(1, [visible("parcel:140101_1.0001.1"), visible("parcel:140101_1.0001.1#2")])]);
    expect(parcelCount(d)).toBe("1");
    expect(objectNos(d)).toEqual(["1", "1"]);
  });

  it("counts a repeated parcel once when the identity is hidden (one opaque key)", () => {
    const d = record([property(1, [hidden("parcel:#1"), hidden("parcel:#1")])]);
    expect(parcelCount(d)).toBe("1");
    expect(objectNos(d)).toEqual(["1", "1"]);
  });

  it("keeps objects without a registry id apart by their key, and different ids apart", () => {
    expect(parcelCount(record([property(1, [hidden("parcel:#1"), hidden("parcel:#2")])]))).toBe("2");
    expect(parcelCount(record([property(1, [parcel(1), parcel(2)])]))).toBe("2");
  });

  it("counts an object shared by two properties once", () => {
    expect(parcelCount(record([property(1, [visible("parcel:140101_1.0001.1")]), property(2, [visible("parcel:140101_1.0001.1#2")])]))).toBe("1");
  });
});

describe("the column map's distinct-values rule on synthetic records", () => {
  const unitObj = (n: number, over: Partial<DeedRecordObject> = {}): DeedRecordObject =>
    object({ object_key: `unit:140101_1.0001.1_BUD.${n}_LOK`, kind: "unit", registry_id: `140101_1.0001.1_BUD.${n}_LOK`, parcel_number: null, area: 50, area_m2: 50, ...over });
  const withUse = (n: number, land_use: string | null, mpzp: string[] = []): DeedRecordObject => ({ ...parcel(n), land_use, mpzp });
  const derived = (objects: DeedRecordObject[]): Record<string, string> => {
    const parsed = parseAnswer(answer(record([property(1, objects)])));
    return followColumnMap(parsed["Obiekty"]!.rows, parsed["Nieruchomości"]!.rows);
  };
  const LAND_USE = "tx.parcel_land_use";

  it("gives one parcel's land use as it is and the common one of two parcels", () => {
    expect(derived([parcel(1)])[LAND_USE]).toBe("grunty rolne");
    expect(derived([parcel(1), parcel(2)])[LAND_USE]).toBe("grunty rolne");
  });

  it("lists the distinct land uses of parcels that differ, in row order", () => {
    expect(derived([withUse(1, "gruntyRolne"), withUse(2, "gruntyLesne")])[LAND_USE]).toBe("grunty rolne; grunty leśne");
    expect(derived([withUse(1, "gruntyRolne"), withUse(2, "gruntyLesne"), withUse(3, "gruntyRolne")])[LAND_USE]).toBe("grunty rolne; grunty leśne");
  });

  it("skips a parcel without a land use, so one value stays, and leaves it empty when none has", () => {
    expect(derived([withUse(1, "gruntyRolne"), withUse(2, null)])[LAND_USE]).toBe("grunty rolne");
    expect(derived([withUse(1, null), withUse(2, null)])[LAND_USE]).toBe("");
  });

  it("compares MPZP as a set of designations", () => {
    expect(derived([withUse(1, null, ["MN", "U"]), withUse(2, null, ["U", "MN"])])["tx.parcel_mpzp"]).toBe("budownictwo mieszkaniowe jednorodzinne, teren zabudowy usługowej");
    expect(derived([withUse(1, null, ["MN", "U"]), withUse(2, null, ["MN"])])["tx.parcel_mpzp"])
      .toBe("budownictwo mieszkaniowe jednorodzinne, teren zabudowy usługowej; budownictwo mieszkaniowe jednorodzinne");
    expect(derived([withUse(1, null, ["MN"]), withUse(2, null, [])])["tx.parcel_mpzp"]).toBe("budownictwo mieszkaniowe jednorodzinne");
  });

  it("gives the floor and rooms of two units that agree, a list for units that differ, and skips a unit without a value", () => {
    const same = derived([unitObj(1, { floor: 2, rooms: 3, unit_function: 1 }), unitObj(2, { floor: 2, rooms: 3, unit_function: 1 })]);
    expect([same["tx.unit_floor"], same["tx.unit_rooms"], same["tx.unit_function"]]).toEqual(["2", "3", "mieszkalna"]);
    const other = derived([unitObj(1, { floor: 1, rooms: 3, unit_function: 1, ancillary_area: 4.5 }), unitObj(2, { floor: -1, unit_function: 5, ancillary_area: 2 })]);
    expect([other["tx.unit_floor"], other["tx.unit_rooms"], other["tx.unit_function"], other["tx.unit_ancillary_area"]]).toEqual(["1; -1", "3", "mieszkalna; garaż", "4,5; 2"]);
  });

  it("lists the ids of several buildings", () => {
    const b = (n: number): DeedRecordObject => object({ object_key: `building:140101_1.0001.1_BUD${n}`, kind: "building", registry_id: `140101_1.0001.1_BUD${n}`, parcel_number: null, area: null, area_m2: null, building_type: 110 });
    expect(derived([b(1), b(2)])["tx.building_id"]).toBe("140101_1.0001.1_BUD1; 140101_1.0001.1_BUD2");
    expect(derived([b(1), b(2)])["tx.building_type"]).toBe("mieszkalny");
  });
});

describe("voivodeship", () => {
  it("names the voivodeship by the first two digits of a county code and keeps an unknown code as written", () => {
    expect(voivodeshipName("1465")).toBe("mazowieckie");
    expect(voivodeshipName("126101")).toBe("małopolskie");
    expect(voivodeshipName("0201")).toBe("dolnośląskie");
    expect(voivodeshipName("9901")).toBe("99");
    expect(voivodeshipName("")).toBe("");
    expect(Object.keys(DEED_SHEET_SPEC.labels.voivodeship!)).toHaveLength(16);
  });
});
