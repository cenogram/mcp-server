// Price/m² rows over every basis of the divided amount: unit, property, deed, unsplit, no field
// (older API) and an unknown value. Open enum: an unknown basis must never break a row.
import { describe, it, expect } from "vitest";
import { formatPLN, formatSpatialResults, formatTransaction, formatTransactionList } from "../formatters.js";
import { reportTxLine } from "../formatters/parcel-report-sections.js";
import { formatPLNExact } from "../formatters/shared.js";
import type { Transaction, TransactionsResponse } from "../api-client.js";
import { toSpatial } from "./fixtures/compact-fixtures.js";

const UNSPLIT = "Price/m²: not computed, the deed price also covers another unit; do not divide it by the area";

const apartment: Transaction = {
  id: "5c0ffee0-0000-4000-8000-000000000001",
  transaction_date: "2025-03-10",
  property_type: 4,
  market_type: 2,
  price_gross: 650000,
  usable_area_m2: 54,
  price_per_m2: 10000,
  rooms: 3,
  floor: 2,
  district: "Mokotów",
  street: "Puławska",
  building_number: "12",
  city: "Warszawa",
  parcel_area: null,
  unit_function: 1,
  parcel_id: null,
  parcel_number: null,
  county_name: "Warszawa",
  voivodeship_name: "mazowieckie",
  centroid: { type: "Point", coordinates: [21.006, 52.2317] },
};

const withBasis = (basis: string | null, amount: number | string | null, over: Partial<Transaction> = {}): Transaction => ({
  ...apartment, price_m2_amount: amount, price_m2_amount_basis: basis, ...over,
});

const listOf = (data: Transaction[]): TransactionsResponse => ({
  data, pagination: { page: 1, limit: 50, total: data.length, pages: 1 },
});

const renders: Array<[string, (tx: Transaction) => string]> = [
  ["full", (tx) => formatTransaction(tx)],
  ["compact list", (tx) => formatTransactionList(listOf([tx]), null, undefined, undefined, "compact")],
  ["full list", (tx) => formatTransactionList(listOf([tx]), null, undefined, undefined, "full")],
  ["compact spatial", (tx) => formatSpatialResults(toSpatial([tx], 1), undefined, "compact")],
  ["full spatial", (tx) => formatSpatialResults(toSpatial([tx], 1), undefined, "full")],
];

describe.each(renders)("price/m² basis: %s render", (_name, render) => {
  const plain = render(apartment);

  it("tags a unit price with the amount that was divided", () => {
    const text = render(withBasis("unit", "540000.00"));
    expect(text).toContain(`Price/m²: ${formatPLN(10000)} [from this unit's price in the deed: ${formatPLN(540000)}]`);
    expect(text).toContain(formatPLN(650000));
  });

  it("names one unit price per row: a differing unit_price is not printed beside the note", () => {
    expect(render({ ...withBasis("unit", "540000.00"), unit_price: 459087 })).not.toContain("Deed unit price");
    expect(render({ ...withBasis("property", "610000.00"), unit_price: 459087 })).not.toContain("Deed unit price");
  });

  it("tags a property price the same way, with a number amount too", () => {
    const text = render(withBasis("property", 610000));
    expect(text).toContain(`Price/m²: ${formatPLN(10000)} [from this property's price in the deed: ${formatPLN(610000)}]`);
  });

  it("adds nothing for a whole-deed price", () => {
    expect(render(withBasis("deed", "650000.00"))).toBe(plain);
  });

  it("adds nothing when the API sent no basis fields", () => {
    expect(plain).toContain(`Price/m²: ${formatPLN(10000)}`);
    expect(plain).not.toContain("[from");
    expect(render(withBasis(null, null))).toBe(plain);
  });

  it("states that an unsplit deed price has no price/m² and never prints a number for it", () => {
    const text = render(withBasis("unsplit", null, { price_per_m2: null }));
    expect(text).toContain(UNSPLIT);
    // A server that still sent a number beside `unsplit` does not get it printed.
    const stray = render(withBasis("unsplit", "650000.00"));
    expect(stray).toContain(UNSPLIT);
    expect(stray).not.toContain(`Price/m²: ${formatPLN(10000)}`);
  });

  it("tags an unknown basis only when its amount is below the deed price", () => {
    expect(render(withBasis("future_basis", 580000))).toContain(`[from part of the deed price: ${formatPLN(580000)}]`);
    expect(render(withBasis("future_basis", 650000))).toBe(plain);
    expect(render(withBasis("future_basis", null))).toBe(plain);
    expect(render(withBasis("future_basis", "not a number"))).toBe(plain);
  });

  it("keeps the fractional-share explanation instead of the unsplit text", () => {
    const text = render(withBasis("unsplit", null, { price_per_m2: null, share_basis: "fraction", ownership_share: "1/2" }));
    expect(text).not.toContain("Price/m²");
    expect(text).toMatch(/fractional share|Share: 1\/2/);
  });

  // Land under 100 zł/m² takes the 2-decimal branch, which also derives zł/ha.
  const cheapLand = (amount: string | null, basis: string | null): Transaction =>
    withBasis(basis, amount, {
      property_type: 1, usable_area_m2: null, parcel_area: 1800, price_gross: 100000,
      price_per_m2: 40, price_per_m2_exact: "40.00",
    });

  it("tags sub-100 land priced by the property's own price and derives zł/ha from that price", () => {
    const text = render(cheapLand("72000.00", "property"));
    const perHa = formatPLN((72000 / 1800) * 10000);
    expect(text).toContain(`Price/m²: ${formatPLNExact(40)} (≈ ${perHa}/ha) [from this property's price in the deed: ${formatPLN(72000)}]`);
    expect(text).toContain(`Price: ${formatPLN(100000)}`);
  });

  it("derives sub-100 zł/ha from the deed price for a whole-deed basis and for an API without the fields", () => {
    const perHa = formatPLN((100000 / 1800) * 10000);
    for (const tx of [cheapLand("100000.00", "deed"), cheapLand(null, null)]) {
      const text = render(tx);
      expect(text).toContain(`Price/m²: ${formatPLNExact(40)} (≈ ${perHa}/ha)`);
      expect(text).not.toContain("[from this");
    }
  });
});

describe("price/m² basis: list reply", () => {
  it("does not start a reply of unsplit rows with \"No \" (a client may read that as an empty result)", () => {
    const text = formatTransactionList(listOf([withBasis("unsplit", null, { price_per_m2: null })]), null, undefined, undefined, "compact");
    expect(text).toMatch(/^Found 1 transactions/);
    expect(text).toContain(UNSPLIT);
  });

  const land = (id: string, over: Partial<Transaction> = {}): Transaction => ({
    ...apartment, id, property_type: 1, usable_area_m2: null, parcel_area: 1800, price_per_m2: 361,
    price_gross: 650000, transaction_number: "AKT/7", ...over,
  });

  it("keeps the shared-deed warning for rows divided by the whole deed price", () => {
    const text = formatTransactionList(listOf([land("a"), land("b", { price_m2_amount: "650000.00", price_m2_amount_basis: "deed" })]), null, undefined, undefined, "full");
    expect(text).toContain("total price shared, price/m² not comparable");
  });

  it("drops \"price/m² not comparable\" for a row that divides its own part of the price", () => {
    const own = { price_m2_amount: "300000.00", price_m2_amount_basis: "property" };
    const text = formatTransactionList(listOf([land("a", own), land("b", own)]), null, undefined, undefined, "full");
    expect(text).toContain("likely one deed with 1 other record(s) on this page — total price shared]");
    expect(text).not.toContain("not comparable");
  });
});

describe("price/m² basis: parcel report history line", () => {
  const row = (basis: string | null, amount: string | null, ppm2: number | null): Record<string, unknown> => ({
    transaction_date: "2025-03-10", property_type: 4, market_type: 2, price_gross: "650000.00",
    usable_area_m2: "54.00", price_per_m2: ppm2, price_m2_amount: amount, price_m2_amount_basis: basis,
  });
  const plain = reportTxLine(row(null, null, 12037));

  it("tags a unit and a property price", () => {
    expect(reportTxLine(row("unit", "540000.00", 10000))).toContain(`${formatPLN(10000)}/m2 [from this unit's price in the deed: ${formatPLN(540000)}]`);
    expect(reportTxLine(row("property", "610000.00", 11296))).toContain(`[from this property's price in the deed: ${formatPLN(610000)}]`);
  });

  it("leaves a whole-deed price and a row without basis fields as they were", () => {
    expect(reportTxLine(row("deed", "650000.00", 12037))).toBe(plain);
    expect(plain).toContain(`${formatPLN(12037)}/m2)`);
    expect(plain).not.toContain("[from");
  });

  it("says an unsplit price has no price/m²", () => {
    const line = reportTxLine(row("unsplit", null, null));
    expect(line).toContain(UNSPLIT);
    expect(line).toContain(formatPLN(650000));
  });
});
