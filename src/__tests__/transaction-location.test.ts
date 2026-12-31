import { describe, expect, it } from "vitest";
import type { SpatialFeature, SpatialSearchResponse, Transaction, TransactionsResponse } from "../api-client.js";
import { formatSpatialResults, formatTransactionList, spatialFeatureToTransaction } from "../formatters.js";
import type { ResultFormat } from "../formatters/shared.js";

const row: Transaction = {
  id: "00000000-0000-4000-8000-000000000001", transaction_date: "2025-01-02", property_type: 4,
  market_type: 2, price_gross: 200000, price_per_m2: 10000, usable_area_m2: 20,
  parcel_area: null, parcel_id: null, parcel_number: null, unit_function: 1,
  rooms: null, floor: null, street: null, building_number: null, city: null, district: null,
  municipality_name: "Warszawa", county_name: null, voivodeship_name: null, centroid: null,
};
const feature = (tx: Transaction): SpatialFeature => ({ type: "Feature", geometry: null, properties: tx });
const list = (rows: Transaction[]): TransactionsResponse => ({
  data: rows, pagination: { page: 1, limit: rows.length, total: rows.length, pages: 1 },
});
const spatial = (rows: Transaction[]): SpatialSearchResponse => ({
  type: "FeatureCollection", features: rows.map(feature), total: rows.length, truncated: false,
});

describe.each<ResultFormat>(["compact", "full"])("transaction municipality and function in %s", (format) => {
  const outputs = (rows: Transaction[]): string[] => [
    formatTransactionList(list(rows), null, undefined, undefined, format),
    formatSpatialResults(spatial(rows), undefined, format),
    formatTransactionList(list(rows.map((tx) => spatialFeatureToTransaction(feature(tx)))), null, undefined, undefined, format),
  ];

  it("prints municipality without any address and the mapped function on both paths", () => {
    for (const text of outputs([row])) {
      expect(text).toContain(format === "full" ? "1. (gmina: Warszawa)" : "gmina: Warszawa");
      expect(text).toContain("Function: Residential");
      expect(text).not.toContain("146501");
    }
  });

  it("hoists only nonempty values shared by every displayed row", () => {
    for (const text of outputs([row, { ...row, id: "other" }])) {
      const header = text.match(/^All displayed rows: (.*)$/m)![1]!;
      expect(header).toContain("gmina: Warszawa");
      expect(header).toContain("Function: Residential");
      expect(text.match(/gmina:/g)).toHaveLength(1);
      expect(text.match(/Function:/g)).toHaveLength(1);
    }
  });

  it("keeps mixed municipalities, nulls and functions on their own rows", () => {
    const mixed = [row, { ...row, municipality_name: "Piaseczno", unit_function: 3 },
      { ...row, municipality_name: null, unit_function: null }];
    for (const text of outputs(mixed)) {
      const header = text.match(/^All displayed rows: (.*)$/m)![1]!;
      expect(header).not.toMatch(/gmina:|Function:/);
      expect(text).toContain("gmina: Warszawa");
      expect(text).toContain("gmina: Piaseczno");
      expect(text).toContain("Function: Office");
      expect(text).not.toMatch(/gmina: null|Function: null|undefined/);
    }
  });

  it("does not hoist the function for a mixed property list", () => {
    for (const text of outputs([row, { ...row, property_type: 1 }])) {
      expect(text.match(/^All displayed rows: (.*)$/m)![1]).not.toContain("Function:");
      expect(text.match(/Function: Residential/g)).toHaveLength(2);
    }
  });

  it("accepts an older response without a municipality or function", () => {
    const { municipality_name: _municipality, ...older } = row;
    for (const text of outputs([{ ...older, unit_function: null }])) expect(text).not.toMatch(/gmina:|Function:/);
  });
});

it("keeps the municipality before the county in full rows", () => {
  const text = formatTransactionList(list([{ ...row, county_name: "Warszawa", voivodeship_name: "mazowieckie" }]), null, undefined, undefined, "full");
  expect(text).toContain("(gmina: Warszawa, county: Warszawa, voivodeship: mazowieckie)");
});

it("preserves both spatial fields and normalizes absent values", () => {
  expect(spatialFeatureToTransaction(feature(row))).toMatchObject({ municipality_name: "Warszawa", unit_function: 1 });
  const { municipality_name: _municipality, unit_function: _function, ...older } = row;
  expect(spatialFeatureToTransaction({ type: "Feature", geometry: null, properties: older })).toMatchObject({ municipality_name: null, unit_function: null });
});
