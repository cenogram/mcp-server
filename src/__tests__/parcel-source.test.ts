// parcel_source on transaction rows: only an inferred parcel is tagged, in every
// renderer; a deed link, an RCN-note link, no parcel and an older API without the field print no tag.
import { describe, it, expect } from "vitest";
import { formatSpatialResults, formatTransaction, formatTransactionList } from "../formatters.js";
import { COMPACT_LEGEND } from "../formatters/shared.js";
import { reportTxLine } from "../formatters/parcel-report-sections.js";
import type { Transaction, TransactionsResponse } from "../api-client.js";
import { toSpatial } from "./fixtures/compact-fixtures.js";

// Wire value of an inferred parcel (open enum on the API side).
const INFERRED_SOURCE = "location";
const INFERRED = "[parcel inferred, not from the deed; verify]";
const OTHER_DEED = "[from another deed on this parcel; verify]";

const flat: Transaction = {
  id: "5c0ffee0-0000-4000-8000-000000000002",
  transaction_date: "2025-03-10",
  property_type: 4,
  market_type: 2,
  price_gross: 650000,
  usable_area_m2: 54,
  price_per_m2: 12037,
  rooms: 3,
  floor: 2,
  district: "Centrum",
  street: "Testowa",
  building_number: "7",
  city: "Testowo",
  parcel_area: null,
  unit_function: 1,
  parcel_id: "999901_1.0001.7",
  parcel_number: "7",
  land_use: "B",
  mpzp_designation: "MW",
  mpzp_designations: ["MW"],
  county_name: "Testowo",
  voivodeship_name: "testowe",
  centroid: { type: "Point", coordinates: [17.0, 52.0] },
};

const withSource = (source: string | null | undefined, over: Partial<Transaction> = {}): Transaction =>
  ({ ...flat, ...(source === undefined ? {} : { parcel_source: source }), ...over });

const listOf = (data: Transaction[]): TransactionsResponse => ({
  data, pagination: { page: 1, limit: 50, total: data.length, pages: 1 },
});

const renders: Array<[string, (tx: Transaction) => string, boolean]> = [
  ["full single", (tx) => formatTransaction(tx), true],
  ["compact list", (tx) => formatTransactionList(listOf([tx]), null, undefined, undefined, "compact"), false],
  ["full list", (tx) => formatTransactionList(listOf([tx]), null, undefined, undefined, "full"), true],
  ["compact spatial", (tx) => formatSpatialResults(toSpatial([tx], 1), undefined, "compact"), false],
  ["full spatial", (tx) => formatSpatialResults(toSpatial([tx], 1), undefined, "full"), true],
];

describe.each(renders)("parcel_source: %s render", (_name, render, printsLandUse) => {
  it("tags parcel_id of an inferred row", () => {
    expect(render(withSource(INFERRED_SOURCE))).toContain(`parcel_id: 999901_1.0001.7 ${INFERRED}`);
  });

  it("keeps the main-of-N tag before the inferred tag", () => {
    expect(render(withSource(INFERRED_SOURCE, { parcel_count: 2 }))).toMatch(/parcel_id: 999901_1\.0001\.7 \[main (parcel )?of 2\] \[parcel inferred/);
  });

  it.each(["rcn", "rcn_note", "none", null, undefined, "a_future_value"])("prints no tag for parcel_source %s", (source) => {
    const text = render(withSource(source));
    expect(text).toContain("parcel_id: 999901_1.0001.7");
    expect(text).not.toContain("parcel inferred");
    expect(text).not.toContain("from another deed");
  });

  it("marks land use and plan designation of an inferred row as from another deed (full rows only)", () => {
    const text = render(withSource(INFERRED_SOURCE));
    if (printsLandUse) {
      expect(text).toMatch(new RegExp(`Land use: [^|\\n]*? ${OTHER_DEED.replace(/[[\]]/g, "\\$&")}`));
      expect(text).toMatch(new RegExp(`Plan designation \\[[^\\]]+\\]: MW ${OTHER_DEED.replace(/[[\]]/g, "\\$&")}`));
    } else {
      expect(text).not.toContain("Land use");
      expect(text).not.toContain("from another deed");
    }
  });

  it("leaves land use and plan designation of a deed or RCN-note row untagged", () => {
    for (const source of ["rcn", "rcn_note"]) {
      const text = render(withSource(source));
      if (printsLandUse) expect(text).toContain("Land use:");
      expect(text).not.toContain("from another deed");
    }
  });
});

describe("parcel_source: land row area", () => {
  const land: Partial<Transaction> = { property_type: 1, usable_area_m2: null, price_per_m2: null, rooms: null, floor: null, parcel_area: 1200 };

  it("says in both formats that the area is the inferred parcel's", () => {
    const row = withSource(INFERRED_SOURCE, land);
    expect(formatTransaction(row)).toContain("[area of the inferred parcel, not from the deed]");
    expect(formatTransactionList(listOf([row]), null, undefined, undefined, "compact")).toContain("[inferred parcel]");
  });

  it("adds nothing for a deed row", () => {
    const row = withSource("rcn", land);
    expect(formatTransaction(row)).not.toContain("inferred parcel");
    expect(formatTransactionList(listOf([row]), null, undefined, undefined, "compact")).not.toContain("inferred parcel");
  });
});

describe("parcel_source: parcel report history line", () => {
  const row = (source: string | null | undefined): Record<string, unknown> => ({
    transaction_date: "2025-03-10", property_type: 4, market_type: 2, price_gross: "650000.00",
    usable_area_m2: "54.00", price_per_m2: 12037, ...(source === undefined ? {} : { parcel_source: source }),
  });

  it("tags an inferred row only", () => {
    expect(reportTxLine(row(INFERRED_SOURCE))).toMatch(new RegExp(`\\)? ${INFERRED.replace(/[[\]]/g, "\\$&")}$`));
    for (const source of ["rcn", "rcn_note", "none", null, undefined]) {
      expect(reportTxLine(row(source))).toBe(reportTxLine(row(undefined)));
    }
  });
});

describe("parcel_source: compact legend", () => {
  it("reads an inferred value as a bracketed one", () => {
    expect(COMPACT_LEGEND).toContain("[…] = computed, approximated or inferred value");
    expect(formatTransactionList(listOf([withSource(INFERRED_SOURCE)]), null, undefined, undefined, "compact")).toContain(COMPACT_LEGEND);
  });
});
