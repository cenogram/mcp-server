// point_source on transaction rows: only a point placed from the deed address is tagged, next to the
// coordinates, in every renderer; any other origin and an older API without the field print no tag.
import { describe, it, expect } from "vitest";
import { formatSpatialResults, formatTransaction, formatTransactionList } from "../formatters.js";
import type { Transaction, TransactionsResponse } from "../api-client.js";
import { toSpatial } from "./fixtures/compact-fixtures.js";

const TAG = "[point from the deed address]";

const flat: Transaction = {
  id: "5c0ffee0-0000-4000-8000-000000000003",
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
  parcel_id: null,
  parcel_number: null,
  county_name: "Testowo",
  voivodeship_name: "testowe",
  centroid: { type: "Point", coordinates: [17.0, 52.0] },
};

const withSource = (source: string | null | undefined): Transaction =>
  ({ ...flat, ...(source === undefined ? {} : { point_source: source }) });

const listOf = (data: Transaction[]): TransactionsResponse => ({
  data, pagination: { page: 1, limit: 50, total: data.length, pages: 1 },
});

const renders: Array<[string, (tx: Transaction) => string]> = [
  ["full single", (tx) => formatTransaction(tx)],
  ["compact list", (tx) => formatTransactionList(listOf([tx]), null, undefined, undefined, "compact")],
  ["full list", (tx) => formatTransactionList(listOf([tx]), null, undefined, undefined, "full")],
  ["compact spatial", (tx) => formatSpatialResults(toSpatial([tx], 1), undefined, "compact")],
  ["full spatial", (tx) => formatSpatialResults(toSpatial([tx], 1), undefined, "full")],
];

describe.each(renders)("point_source: %s render", (_name, render) => {
  it("tags the coordinates of a point taken from the deed address", () => {
    expect(render(withSource("address"))).toContain(`52.0000,17.0000 ${TAG}`);
  });

  it.each(["parcel", "unit", "none", null, undefined, "a_future_value"])("prints no tag for point_source %s", (source) => {
    const text = render(withSource(source));
    expect(text).toContain("52.0000,17.0000");
    expect(text).not.toContain("deed address");
  });

  it("prints no tag when the row has no coordinates", () => {
    expect(render({ ...withSource("address"), centroid: null })).not.toContain("deed address");
  });
});
