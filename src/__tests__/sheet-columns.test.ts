// The spreadsheet recipe of search_transactions against the template spec and the formatter's real output: each
// column's source is read off formatted fixture rows the way the recipe tells the model to, cell by cell.
import { describe, it, expect, beforeAll } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { Transaction, TransactionsResponse } from "../api-client.js";
import { formatTransactionList } from "../formatters.js";
import type { ResultFormat } from "../formatters/shared.js";
import { PROPERTY_TYPES } from "../mappings.js";
import { registerTools } from "../tools.js";
import { SHEET_COLUMNS, SHEET_COLUMNS_LEFT_OUT, SHEET_NOTES, sheetRecipe } from "../sheet-columns.js";

const id = (n: number): string => `5c0ffee0-0000-4000-8000-00000000000${n}`;

const unitRow: Transaction = {
  id: id(1), transaction_date: "2024-11-15", property_type: 4, transaction_type: 1, market_type: 2,
  price_gross: 890000, usable_area_m2: 62.5, price_per_m2: 14240, rooms: 3, floor: 4,
  district: "Mokotów", street: "ul. Puławska", building_number: "15", city: "Warszawa",
  parcel_area: null, unit_function: 1, parcel_id: "146510_8.0501.12", parcel_number: "12",
  county_name: "Warszawa", voivodeship_name: "mazowieckie", share_basis: "full",
  municipality_name: "Warszawa",
  ownership_type: 6, seller_type: 4, buyer_type: 3, vat: 23,
  centroid: { type: "Point", coordinates: [21.006, 52.2317] },
};

const landRow: Transaction = {
  id: id(2), transaction_date: "2024-10-03", property_type: 1, transaction_type: 1, market_type: null,
  price_gross: 450000, usable_area_m2: null, price_per_m2: 375, rooms: null, floor: null,
  district: "Wawer", street: null, building_number: null, city: "Warszawa",
  parcel_area: 1200, parcel_count: 1, unit_function: null, parcel_id: "146518_8.0108.27", parcel_number: "27",
  land_use: "gruntyRolne", county_name: "Warszawa", voivodeship_name: "mazowieckie",
  share_basis: "fraction", ownership_share: "1/2", ownership_type: 1, seller_type: 3, buyer_type: 3,
  centroid: { type: "Point", coordinates: [21.0567, 52.1234] },
};

// Two records of one deed (same deed number): the formatter flags both as likely one deed.
const deedPart = (n: number, extra: Partial<Transaction>): Transaction => ({
  id: id(n), transaction_date: "2024-09-20", property_type: 1, transaction_type: 1, market_type: null,
  price_gross: 3_400_000, usable_area_m2: null, price_per_m2: 1700, rooms: null, floor: null,
  district: "Wawer", street: null, building_number: null, city: "Warszawa",
  parcel_area: null, unit_function: null, parcel_id: null, parcel_number: null,
  county_name: "Warszawa", voivodeship_name: "mazowieckie", share_basis: "full", transaction_number: "A-17/2024",
  ownership_type: 1, seller_type: 2, buyer_type: 4, centroid: null,
  ...extra,
});
const deedMainRow = deedPart(3, {
  parcel_area: 1800, parcel_count: 2, parcel_id: "146518_8.0108.30", land_use: "gruntyRolne",
  centroid: { type: "Point", coordinates: [21.06, 52.12] },
});
const deedSecondRow = deedPart(4, {
  parcel_area: 2220, parcel_count: 1, parcel_id: "146518_8.0108.31", land_use: "inne", property_type_inferred: true,
});

// Under 5000 and priced as a whole: a unit on the primary market with no VAT, and land with a VAT figure.
const cheapUnit: Transaction = { ...unitRow, id: id(5), market_type: 1, price_gross: 4500, vat: null };
const cheapLand: Transaction = { ...landRow, id: id(6), market_type: 1, price_gross: 4500, vat: 8 };

const RESPONSE: TransactionsResponse = {
  data: [unitRow, landRow, deedMainRow, deedSecondRow, cheapUnit, cheapLand],
  pagination: { page: 1, limit: 10, total: 6, pages: 1 },
};

const GEO_URL = "https://mapy.geoportal.gov.pl/imap/Imgp_2.html?identifyParcel=";

type Cell = string | number;
const link = (n: number, lat: string, lng: string): string =>
  `https://cenogram.pl/ceny-transakcyjne?src=mcpstdio#v=1&lat=${lat}&lng=${lng}&z=16&tx=${id(n)}`;
const NOTES = SHEET_NOTES;
const POLISH: Record<string, string> = {
  "Free market": "Wolny rynek", "Secondary market": "Rynek wtórny", "Primary market": "Rynek pierwotny",
  "Local-government unit": "Jednostka samorządu terytorialnego", "Legal person": "Osoba prawna", "Natural person": "Osoba fizyczna",
  "Unit/Apartment": "Lokal", Land: "Grunt", "Unit ownership with appurtenant right": "Własność lokalu wraz z prawem związanym",
  "Land ownership": "Własność gruntu", "Agricultural land": "Grunty rolne", Other: "Inne",
  Residential: "Mieszkalna",
};
const polish = (value: Cell): Cell => typeof value === "string" ? POLISH[value] ?? value
  .replace("street approximate — derived, not from deed", "ulica przybliżona, spoza aktu")
  .replace("street approx.", "ulica przybliżona") : value;
const deedCells = { "Data aktu notarialnego": "2024-09-20", Sprzedający: "Local-government unit", Kupujący: "Legal person", "Cena transakcji brutto [zł]": 3_400_000, Uwagi: NOTES.notComparable };

// The cells a sheet built from the format="full" rows holds, row by row.
const EXPECTED: Record<string, Cell>[] = [
  {
    "Lp.": 1, "Data aktu notarialnego": "2024-11-15", "Rodzaj transakcji": "Free market", Rynek: "Secondary market",
    Sprzedający: "Legal person", Kupujący: "Natural person", "Cena transakcji brutto [zł]": 890000, Uwagi: "",
    "Typy nieruchomości": "Unit/Apartment", "Rodzaje prawa": "Unit ownership with appurtenant right", Udziały: "", Powiat: "Warszawa",
    "ID działek": "146510_8.0501.12", "Suma pow. działek [m²]": "", "Działka: użytek": "", "Suma pow. lokali [m²]": 62.5,
    "Lokal: izby": 3, "Lokal: piętro": 4, Cenogram: link(1, "52.2317", "21.0060"),
  },
  {
    "Lp.": 2, "Data aktu notarialnego": "2024-10-03", "Rodzaj transakcji": "Free market", Rynek: "",
    Sprzedający: "Natural person", Kupujący: "Natural person", "Cena transakcji brutto [zł]": 450000, Uwagi: "",
    "Typy nieruchomości": "Land", "Rodzaje prawa": "Land ownership", Udziały: "1/2", Powiat: "Warszawa",
    "ID działek": "146518_8.0108.27", "Suma pow. działek [m²]": 1200, "Działka: użytek": "Agricultural land", "Suma pow. lokali [m²]": "",
    "Lokal: izby": "", "Lokal: piętro": "", Cenogram: link(2, "52.1234", "21.0567"),
  },
  {
    ...deedCells, "Lp.": 3, "Rodzaj transakcji": "Free market", Rynek: "",
    "Typy nieruchomości": "Land", "Rodzaje prawa": "Land ownership", Udziały: "", Powiat: "Warszawa",
    "ID działek": "", "Suma pow. działek [m²]": 1800, "Działka: użytek": "", "Suma pow. lokali [m²]": "",
    "Lokal: izby": "", "Lokal: piętro": "", Cenogram: link(3, "52.1200", "21.0600"),
  },
  {
    ...deedCells, "Lp.": 4, "Rodzaj transakcji": "Free market", Rynek: "",
    "Typy nieruchomości": "", "Rodzaje prawa": "Land ownership", Udziały: "", Powiat: "Warszawa",
    "ID działek": "146518_8.0108.31", "Suma pow. działek [m²]": 2220, "Działka: użytek": "Other", "Suma pow. lokali [m²]": "",
    "Lokal: izby": "", "Lokal: piętro": "", Cenogram: "",
  },
  {
    "Lp.": 5, "Data aktu notarialnego": "2024-11-15", "Rodzaj transakcji": "Free market", Rynek: "Primary market",
    Sprzedający: "Legal person", Kupujący: "Natural person", "Cena transakcji brutto [zł]": 4500, Uwagi: `${NOTES.belowFloor}; ${NOTES.vatMissing}`,
    "Typy nieruchomości": "Unit/Apartment", "Rodzaje prawa": "Unit ownership with appurtenant right", Udziały: "", Powiat: "Warszawa",
    "ID działek": "146510_8.0501.12", "Suma pow. działek [m²]": "", "Działka: użytek": "", "Suma pow. lokali [m²]": 62.5,
    "Lokal: izby": 3, "Lokal: piętro": 4, Cenogram: link(5, "52.2317", "21.0060"),
  },
  {
    "Lp.": 6, "Data aktu notarialnego": "2024-10-03", "Rodzaj transakcji": "Free market", Rynek: "Primary market",
    Sprzedający: "Natural person", Kupujący: "Natural person", "Cena transakcji brutto [zł]": 4500, Uwagi: "",
    "Typy nieruchomości": "Land", "Rodzaje prawa": "Land ownership", Udziały: "1/2", Powiat: "Warszawa",
    "ID działek": "146518_8.0108.27", "Suma pow. działek [m²]": 1200, "Działka: użytek": "Agricultural land", "Suma pow. lokali [m²]": "",
    "Lokal: izby": "", "Lokal: piętro": "", Cenogram: link(6, "52.1234", "21.0567"),
  },
];

const prices: Cell[] = [14240, "", "", "", 14240, ""];
EXPECTED.forEach((row, i) => {
  row["Cena za m² [zł/m²]"] = prices[i]!;
  row["Województwo"] = "mazowieckie";
  row.Gmina = RESPONSE.data[i]!.municipality_name ?? "";
  row["Lokal: funkcja"] = RESPONSE.data[i]!.unit_function === 1 ? "Mieszkalna" : "";
  row.Adres = [0, 4].includes(i) ? "ul. Puławska 15, Mokotów" : "Wawer";
  row["Geoportal"] = GEO_URL + RESPONSE.data[i]!.parcel_id;
  for (const header of Object.keys(row)) row[header] = polish(row[header]!);
});

// ── A reader of the formatted rows, one per column source ──────────────

interface PrintedRow { text: string; common: string }

function printedRows(out: string): PrintedRow[] {
  const common = out.match(/^All displayed rows: (.*)$/m)?.[1] ?? "";
  return out.split(/\n(?=\d+\. )/).slice(1).map((chunk) => ({ text: chunk.split("\n\n")[0]!, common }));
}

const fields = (s: string): string[] => s.split(/ \| |\n\s*/);
// Drops the Polish gloss of a label: "Unit/Apartment (Lokal)" -> "Unit/Apartment".
const label = (s: string): string => s.replace(/ \([^)]*\)$/, "").trim();
const num = (s: string): number => Number(s.replace(/\[[^\]]*\]|≈|zł|m²|\s/g, "").replace(",", "."));
const labelled = (s: string, name: string): string | null =>
  s.match(new RegExp(`(?:^|\\| |\\n\\s*)${name}: ([^|\\n]+)`))?.[1]?.trim() ?? null;
const ownOrCommon = (r: PrintedRow, pick: (s: string) => string | null): string | null => pick(r.text) ?? pick(r.common);

const TYPE_LABELS = Object.values(PROPERTY_TYPES).map(label);
function typeField(s: string): string | null {
  return fields(s).find((f) => TYPE_LABELS.some((l) => f === l || (f.startsWith(l) && /^ [([]/.test(f.slice(l.length))))) ?? null;
}

const READERS: Record<string, (r: PrintedRow, permalink: string, format: ResultFormat) => Cell> = {
  "row number": (r) => Number(r.text.match(/^(\d+)\. /)![1]),
  date: (r) => r.text.match(/(?:^\d+\. |Date: )(\d{4}-\d{2}-\d{2})/)?.[1] ?? "",
  Transaction: (r) => label(ownOrCommon(r, (s) => labelled(s, "Transaction")) ?? ""),
  market: (r) => label(ownOrCommon(r, (s) => fields(s).find((f) => /^(Primary|Secondary) market/.test(f)) ?? null) ?? ""),
  Seller: (r) => label(labelled(r.text, "Seller") ?? ""),
  Buyer: (r) => label(labelled(r.text, "Buyer") ?? ""),
  Price: (r) => num(labelled(r.text, "Price")!),
  "Price/m²": (r) => {
    const type = label((ownOrCommon(r, typeField) ?? "").replace(/ \[.*$/, ""));
    const value = labelled(r.text, "Price/m²");
    if (!["Unit/Apartment", "Land"].includes(type) || !value || value.startsWith("not computed") || r.text.includes("price/m² not comparable")) return "";
    return num(value.match(/^[~≈]?\s*([\d\s,.]+)/)?.[1] ?? "");
  },
  voivodeship: (r) => r.text.match(/voivodeship: ([^)]+)/)?.[1] ?? "",
  gmina: (r) => r.text.match(/(?:\(|\| )gmina: ([^,)|\n]+)/)?.[1]?.trim() ?? labelled(r.common, "gmina") ?? "",
  Function: (r) => label(ownOrCommon(r, (s) => labelled(s, "Function")) ?? ""),
  "joined address": (r, _permalink, format) => {
    if (format === "full") {
      const address = r.text.split("\n")[0]!.replace(/^\d+\. /, "").replace(/\s*\((?:gmina|county|voivodeship): [^)]*\)/, "");
      return [(/^Date:/.test(address) ? "" : address), labelled(r.common, "district")].filter(Boolean).join(", ");
    }
    const address = fields(r.text).slice(1).find((f) => !f.includes(": ") && !typeField(f) &&
      !/^(Primary|Secondary) market|^fractional share|^\d+\.\d+,\d+\.\d+/.test(f));
    return [address, labelled(r.common, "district")].filter(Boolean).join(", ");
  },
  [GEO_URL + "<parcel_id>"]: (r) => {
    const value = labelled(r.text, "parcel_id") ?? "";
    if (!value || /\[(?!main (?:parcel of|of) \d+\])/.test(value)) return "";
    return GEO_URL + encodeURIComponent(value.split(" ")[0]!);
  },
  "property type": (r) => {
    const f = ownOrCommon(r, typeField) ?? "";
    return f.includes("[") ? "" : label(f);
  },
  Ownership: (r) => labelled(r.text, "Ownership") ?? "",
  share: (r) => r.text.match(/(?:fractional share |Share: )(\d+\/\d+)/)?.[1] ?? "",
  county: (r) => r.text.match(/(?:\(|, )county: ([^,)]+)/)?.[1] ?? "",
  parcel_id: (r) => {
    const v = labelled(r.text, "parcel_id") ?? "";
    return v.includes("[") ? "" : v;
  },
  Parcel: (r) => {
    const v = labelled(r.text, "Parcel");
    return v == null ? "" : num(v);
  },
  "Land use": (r) => ((labelled(r.text, "parcel_id") ?? "").includes("[") ? "" : labelled(r.text, "Land use") ?? ""),
  Area: (r) => {
    const v = labelled(r.text, "Area");
    const unit = label((ownOrCommon(r, typeField) ?? "").replace(/ \[.*$/, "")) === "Unit/Apartment";
    return v == null || !unit || v.includes("[") ? "" : num(v);
  },
  Rooms: (r) => {
    const v = labelled(r.text, "Rooms");
    return v == null ? "" : num(v);
  },
  Floor: (r) => {
    const v = labelled(r.text, "Floor");
    return v == null ? "" : num(v);
  },
  "Price, VAT, Price/m²": (r, _permalink, format) => {
    const notes: string[] = [];
    const type = label((ownOrCommon(r, typeField) ?? "").replace(/ \[.*$/, ""));
    const price = num(labelled(r.text, "Price")!);
    if (price > 0 && price < 5000 && ["Unit/Apartment", "Building", "Developed land"].includes(type)) notes.push(NOTES.belowFloor);
    const market = label(ownOrCommon(r, (s) => fields(s).find((f) => /^(Primary|Secondary) market/.test(f)) ?? null) ?? "");
    if (format === "full" && market === "Primary market" && !r.text.includes("VAT (as recorded")) notes.push(NOTES.vatMissing);
    for (const [basis] of r.text.matchAll(/\[from [^\]]*price[^\]]*\]/g)) {
      notes.push(basis.replace("from this unit's price in the deed", "z ceny tego lokalu w akcie")
        .replace("from this property's price in the deed", "z ceny tej nieruchomości w akcie")
        .replace("from part of the deed price", "z części ceny aktu"));
    }
    if (r.text.includes("price/m² not comparable")) notes.push(NOTES.notComparable);
    if (r.text.includes("deed price also covers another unit")) notes.push(NOTES.multiUnit);
    if (labelled(r.text, "Price/m²")?.startsWith("≈ ") && READERS["Price/m²"]!(r, "", format) !== "") notes.push(NOTES.approximate);
    return notes.join("; ");
  },
  Permalink: (r, permalink) => {
    const at = r.text.match(/(?:^|\| |Location: )(\d+\.\d+),(\d+\.\d+)(?= \||\n|$)/m);
    const txId = labelled(r.text, "id");
    return at && txId ? permalink.replace("<A>", at[1]!).replace("<B>", at[2]!).replace("<id>", txId) : "";
  },
};

for (const source of ["Transaction", "market", "Seller", "Buyer", "property type", "Ownership", "Land use", "Function", "joined address"]) {
  const read = READERS[source]!;
  READERS[source] = (...args) => polish(read(...args));
}

async function searchDescription(): Promise<string> {
  const server = new McpServer({ name: "sheet-columns", version: "1.0.0" });
  registerTools(server, "test-api-key");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "sheet-columns-client", version: "1.0.0" });
  await client.connect(clientTransport);
  const { tools } = await client.listTools();
  return tools.find((t) => t.name === "search_transactions")?.description ?? "";
}

// ── Tests ─────────────────────────────────────────────────────────────

const listed = SHEET_COLUMNS.map((c) => c.header);

describe("spreadsheet columns", () => {
  it("places both links before the notes and the joined address after the municipality", () => {
    expect(listed.slice(-3)).toEqual(["Cenogram", "Geoportal", "Uwagi"]);
    expect(listed.slice(listed.indexOf("Województwo"), listed.indexOf("Adres") + 1)).toEqual(["Województwo", "Powiat", "Gmina", "Adres"]);
  });

  it("copies price per m² but leaves VAT amounts out of the recipe", () => {
    for (const h of ["VAT transakcji [zł]"]) {
      expect(SHEET_COLUMNS_LEFT_OUT).toContain(h);
      expect(sheetRecipe()).not.toContain(h);
    }
    expect(SHEET_COLUMNS.find((c) => c.header === "Cena za m² [zł/m²]")?.rule).toContain("never divide or use zł/ha");
    expect(SHEET_COLUMNS_LEFT_OUT).not.toContain("Cena za m² [zł/m²]");
    expect(SHEET_COLUMNS_LEFT_OUT).not.toContain("Województwo");
  });

  it("has a reader for every column source", () => {
    for (const c of SHEET_COLUMNS) expect(READERS[c.source], c.source).toBeDefined();
  });

  it.each<ResultFormat>(["full", "compact"])("keeps price and parcel provenance in %s cells", (format) => {
    const read = (tx: Transaction, source: string): Cell => {
      const row = printedRows(formatTransactionList({ ...RESPONSE, data: [tx] }, null, undefined, undefined, format))[0]!;
      return READERS[source]!(row, "", format);
    };
    for (const property_type of [2, 3]) {
      expect(read({ ...unitRow, property_type }, "Price/m²")).toBe("");
    }
    expect(read({ ...unitRow, price_per_m2: null }, "Price/m²")).toBe("");
    expect(read({ ...unitRow, price_m2_amount_basis: "unsplit" }, "Price/m²")).toBe("");
    expect(read({ ...unitRow, price_m2_amount_basis: "unsplit" }, "Price, VAT, Price/m²")).toBe(NOTES.multiUnit);
    const part = { ...landRow, share_basis: "full", price_per_m2: 75, price_per_m2_exact: 75, price_m2_amount_basis: "property", price_m2_amount: 90000 } as Transaction;
    expect(read(part, "Price/m²")).toBe(75);
    expect(read(part, "Price, VAT, Price/m²")).toBe("[z ceny tej nieruchomości w akcie: 90\u00a0000\u00a0zł]");
    expect(read({ ...part, property_type: 4, price_m2_amount_basis: "unit" }, "Price, VAT, Price/m²")).toBe("[z ceny tego lokalu w akcie: 90\u00a0000\u00a0zł]");
    expect(read({ ...part, price_m2_amount_basis: "future_basis" }, "Price, VAT, Price/m²")).toBe("[z części ceny aktu: 90\u00a0000\u00a0zł]");
    const approximate = { ...part, price_m2_amount_basis: "deed", parcel_area_geom_corrected: true };
    expect(read(approximate, "Price/m²")).toBe(75);
    expect(read(approximate, "Price, VAT, Price/m²")).toBe(NOTES.approximate);
    expect(read({ ...part, property_type_inferred: true }, "Price/m²")).toBe(75);
    expect(read({ ...part, property_type: 4, property_type_reclassed: true }, "Price/m²")).toBe(75);
    expect(read({ ...landRow, parcel_id: "146518_8.0108.27/2", parcel_count: 2 }, GEO_URL + "<parcel_id>")).toBe(GEO_URL + "146518_8.0108.27%2F2");
    expect(read({ ...landRow, parcel_source: "location", parcel_count: 2 }, GEO_URL + "<parcel_id>")).toBe("");
    expect(read({ ...landRow, parcel_id: null }, GEO_URL + "<parcel_id>")).toBe("");
    const address = read({ ...unitRow, address_source: "approx_high" }, "joined address");
    expect(address).toBe(format === "full" ? "ul. Puławska 15, Mokotów [ulica przybliżona, spoza aktu]" : "ul. Puławska 15, Mokotów [ulica przybliżona]");
  });

  it.each<ResultFormat>(["full", "compact"])("does not annotate an exact land price for its approximate per-ha conversion in %s", (format) => {
    const tx = { ...landRow, share_basis: "full", price_per_m2: 75, price_per_m2_exact: 75, parcel_area_geom_corrected: false } as Transaction;
    const row = printedRows(formatTransactionList({ ...RESPONSE, data: [tx] }, null, undefined, undefined, format))[0]!;
    expect(labelled(row.text, "Price/m²")).toMatch(/^75.*\(≈ .*\/ha\)/);
    expect(READERS["Price/m²"]!(row, "", format)).toBe(75);
    expect(READERS["Price, VAT, Price/m²"]!(row, "", format)).toBe("");
  });

  it("retains the region alone and reads the common district instead of the date as the address", () => {
    const text = formatTransactionList({ ...RESPONSE, data: [landRow, cheapLand] }, null, undefined, undefined, "full");
    expect(text).toContain("All displayed rows:");
    expect(text).toContain("district: Wawer");
    expect(text).toContain("1. (county: Warszawa, voivodeship: mazowieckie)\n   Date: 2024-10-03");
    const row = printedRows(text)[0]!;
    expect(READERS["joined address"]!(row, "", "full")).toBe("Wawer");
    expect(READERS.county!(row, "", "full")).toBe("Warszawa");
    expect(READERS.voivodeship!(row, "", "full")).toBe("mazowieckie");
  });

  it("joins the common district to the street and leaves a missing address empty", () => {
    const text = formatTransactionList({ ...RESPONSE, data: [unitRow, cheapUnit] }, null, undefined, undefined, "full");
    expect(READERS["joined address"]!(printedRows(text)[0]!, "", "full")).toBe("ul. Puławska 15, Mokotów");
    const missing = { ...landRow, district: null, city: null, county_name: null, voivodeship_name: null };
    const row = printedRows(formatTransactionList({ ...RESPONSE, data: [missing] }, null, undefined, undefined, "full"))[0]!;
    expect(row.text).toMatch(/^1\. Date:/);
    expect(READERS["joined address"]!(row, "", "full")).toBe("");
  });

  it.each<ResultFormat>(["full", "compact"])("reads common municipality and function in %s without adding either to the address", (format) => {
    const text = formatTransactionList({ ...RESPONSE, data: [unitRow, cheapUnit] }, null, undefined, undefined, format);
    for (const row of printedRows(text)) {
      expect(READERS.gmina!(row, "", format)).toBe("Warszawa");
      expect(READERS.Function!(row, "", format)).toBe("Mieszkalna");
      expect(READERS["joined address"]!(row, "", format)).toBe("ul. Puławska 15, Mokotów");
    }
    const missing = { ...unitRow, street: null, city: null, district: null, building_number: null };
    const row = printedRows(formatTransactionList({ ...RESPONSE, data: [missing] }, null, undefined, undefined, format))[0]!;
    expect(READERS.gmina!(row, "", format)).toBe("Warszawa");
    expect(READERS["joined address"]!(row, "", format)).toBe("");
  });
});

describe("search_transactions description", () => {
  let description: string;
  beforeAll(async () => {
    description = await searchDescription();
  });

  it("carries the spreadsheet recipe with every header in template order", () => {
    expect(description).toContain(sheetRecipe());
    const at = listed.map((h) => description.indexOf(`${h}=`));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it("states the row, cell-count, quoting, date, header, link and no-invention rules", () => {
    for (const rule of [
      'sheet "Transakcje", headers (header=field) in order',
      "One row/result; never merge/sum",
      "Keep empty cells/separators; quote cells with separators",
      "Data aktu notarialnego=date as YYYY-MM-DD;",
      "Cenogram=Permalink",
      "Missing/unrecorded/unclassified: blank; never invent",
      "Bold frozen header, filter, typed dates/numbers, clickable links",
      'Sheet "O pliku": source "Rejestr Cen Nieruchomości (RCN), Cenogram", criteria, latest deed date',
      "Cenogram computes price/m²",
      "Sygnatura aktu: omit (absent here); paid cenogram.pl export",
      "only Unit/Apartment or Land (ignore type tags)",
      "blank if not computed/not comparable",
      "/ → %2F; blank if [...] except main parcel/main of",
      "translate [from … price …] tags",
      NOTES.multiUnit,
      NOTES.approximate,
      '≈ before price/m² (not zł/ha): numeric cell, note',
      NOTES.notComparable,
      'if price/m² not comparable',
      'street/number/district/city; omit (gmina/county/voivodeship); keep street approx. tag',
      "Polish values, tags and notes",
      'Disclose narrowing/truncation/omissions to user and "O pliku"',
      "Use for what flats, houses, plots, offices and halls sold for in Poland",
      "Only on spreadsheet/file request (after summaries too; user's columns win): fetch deeds, not medians",
    ]) expect(description).toContain(rule);
  });

  it("keeps the workbook recipe within 2252 chars", () => {
    expect(sheetRecipe().length).toBeLessThanOrEqual(2252);
  });

  // Compact cells are the full ones minus the format="full" columns, so a non-full column is filled in both.
  it("fills every column on some fixture row", () => {
    for (const c of SHEET_COLUMNS) expect(EXPECTED.some((row) => row[c.header] !== ""), c.header).toBe(true);
  });

  it.each<ResultFormat>(["full", "compact"])("reads the expected cells off %s rows", (format) => {
    const permalink = description.match(/Permalink: (\S+)/)![1]!;
    const rows = printedRows(formatTransactionList(RESPONSE, null, undefined, undefined, format));
    expect(rows).toHaveLength(EXPECTED.length);
    rows.forEach((row, i) => {
      const cells = Object.fromEntries(SHEET_COLUMNS.map((c) => [c.header, READERS[c.source]!(row, permalink, format)]));
      // Compact rows leave the format="full" columns empty and print no VAT, so the VAT note cannot be made.
      const cellOf = (c: (typeof SHEET_COLUMNS)[number]): Cell => {
        const v = EXPECTED[i]![c.header]!;
        if (format !== "compact") return v;
        return c.full ? "" : c.header === "Uwagi" ? String(v).split("; ").filter((n) => n !== NOTES.vatMissing).join("; ") : v;
      };
      const want = Object.fromEntries(SHEET_COLUMNS.map((c) => [c.header, cellOf(c)]));
      expect(cells, `row ${i + 1}`).toEqual(want);
    });
  });
});
