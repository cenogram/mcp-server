import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DeedRecordResponse } from "../api-client.js";
import { deedPricePerM2, formatTransactionProperties } from "../deed-sheet/format.js";

// The price-per-m² vectors (fixtures/price-m2-vectors.json) through the deed sheet: the amount and its basis come from
// the rule, the cells from that amount over the main unit's area. Where `expected` differs from the vector's own
// quotient, one guard of the sheet empties or replaces it (the sheet has no search row; a flat share other than 1/1 stays empty).
interface Vector {
  key: string;
  answer: DeedRecordResponse;
  expected: { amount: number | null; basis: string | null; value: string | null; area?: number };
}

const FILE = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "price-m2-vectors.json");
const VECTORS = (JSON.parse(readFileSync(FILE, "utf-8")) as { vectors: Vector[] }).vectors;

const PER_M2 = "Cena za m² [zł/m²]";
const AREA = "Pow. podstawy ceny za m² [m²]";

/** The first "Transakcje" table's only row by header; a column empty in the row is not in the table. */
function txRow(answer: string): Record<string, string> {
  const lines = answer.split("\n");
  const at = lines.indexOf("Transakcje:");
  expect(at).toBeGreaterThanOrEqual(0);
  const cells = (l: string): string[] => l.slice(2, -2).split(" | ");
  const headers = cells(lines[at + 1]!);
  const row = cells(lines[at + 3]!);
  expect(row).toHaveLength(headers.length);
  return Object.fromEntries(headers.map((h, i) => [h, row[i]!]));
}

describe("the deed sheet on the price vectors", () => {
  it("reads the vector file, not nothing", () => {
    expect(VECTORS.length).toBeGreaterThanOrEqual(30);
    expect(new Set(VECTORS.map((v) => v.key)).size).toBe(VECTORS.length);
  });

  it.each(VECTORS.map((v) => [v.key, v] as const))("%s: amount, basis and cells", (_key, v) => {
    const got = deedPricePerM2(v.answer.data!);
    expect(got.amount).toBe(v.expected.amount);
    expect(got.basis).toBe(v.expected.basis);

    const row = txRow(formatTransactionProperties(v.answer));
    const cell = row[PER_M2] ?? "";
    if (v.expected.value === null) {
      expect(cell).toBe("");
      expect(row[AREA] ?? "").toBe("");
      return;
    }
    expect(got.value).toBe(cell);
    if (v.expected.area === undefined) {
      expect(cell).toBe(v.expected.value);
      return;
    }
    expect(Math.abs(Number(cell) - Number(v.expected.value))).toBeLessThan(0.011);
    expect(Number(row[AREA])).toBe(v.expected.area);
  });
});
