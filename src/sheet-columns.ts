// Columns of the Cenogram spreadsheet template (sheet "Transakcje") that a search_transactions row fills, in template
// order; the spreadsheet block of the search_transactions description is built from them.
// A column is listed only when a printed row field has the template cell's meaning and unit; a cell needing a sum,
// split or derivation, or a value the row prints only in part, stays out.
import { DEED_SHEET_SPEC } from "./deed-sheet/spec.js";

export interface SheetColumn {
  /** Header exactly as in the template. */
  header: string;
  /** The row field the cell is read from, named as the row prints it. */
  source: string;
  /** Only where the source alone does not settle the cell. */
  rule?: string;
  /** Printed only with format="full". */
  full?: true;
}

const NOTES = DEED_SHEET_SPEC.notes.price;

export const SHEET_COLUMNS: readonly SheetColumn[] = [
  { header: "Lp.", source: "row number" },
  // A format="full" row can print the date with a time part.
  { header: "Data aktu notarialnego", source: "date", rule: "as YYYY-MM-DD" },
  { header: "Rodzaj transakcji", source: "Transaction" },
  { header: "Rynek", source: "market" },
  { header: "Cena transakcji brutto [zł]", source: "Price" },
  { header: "Suma pow. lokali [m²]", source: "Area", rule: "of a unit row unless it carries a [...] tag" },
  { header: "Suma pow. działek [m²]", source: "Parcel" },
  { header: "Powiat", source: "county", full: true },
  { header: "Sprzedający", source: "Seller", full: true },
  { header: "Kupujący", source: "Buyer", full: true },
  // A [...] tag on these fields marks an inferred type, the main parcel of several or a whole-building area.
  { header: "Typy nieruchomości", source: "property type", rule: "unless it carries a [...] tag" },
  { header: "Rodzaje prawa", source: "Ownership", full: true },
  { header: "Udziały", source: "share" },
  { header: "ID działek", source: "parcel_id", rule: "unless it carries a [...] tag" },
  { header: "Działka: użytek", source: "Land use", full: true, rule: "unless parcel_id carries a [...] tag" },
  { header: "Lokal: izby", source: "Rooms", full: true },
  { header: "Lokal: piętro", source: "Floor", full: true },
  { header: "Cenogram", source: "Permalink", rule: "of the row" },
  // The template's third entry (price against the sum of the parts' prices) needs prices a row does not print, so it is not made.
  {
    header: "Uwagi",
    source: "Price, VAT",
    rule:
      `"${NOTES.belowFloor}" if 0 < Price < 5000 and the type minus a [...] tag is Unit/Apartment, Building or Developed land; ` +
      `"${NOTES.vatMissing}" if Primary market and no VAT is printed (format="full" only); joined with "; "`,
  },
];

/** Template columns the recipe leaves out, in template order, each with its reason; the template's other link columns aside. */
export const SHEET_COLUMNS_LEFT_OUT: readonly string[] = [
  "ID transakcji", // the template holds the registry's own transaction id; the row id is this server's
  "Nr transakcji", // not printed
  "Sygnatura aktu", // not printed
  "Liczba transakcji w tym akcie", // not printed
  "VAT transakcji [zł]", // the row prints VAT as recorded, a rate or an amount; the cell is an amount
  "Cena netto [zł]", // needs that VAT amount
  "Cena za m² [zł/m²]", // the template computes it over the whole deed, which a result row cannot rebuild
  "Pow. podstawy ceny za m² [m²]", // the area of that quotient
  "Pow. lokali z udziałem 1/1 [m²]", // not printed
  "Pow. lokali z udziałem innym niż 1/1 [m²]", // not printed
  "Pow. działek z udziałem 1/1 [m²]", // not printed
  "Pow. działek z udziałem innym niż 1/1 [m²]", // not printed
  "Województwo", // printed inside the row's region note, not as a field of its own
  "Gmina", // not printed
  "Nr obrębu", // only derivable from the parcel id
  "Obręb", // not printed
  "Miejscowość", // the row prints one joined address with a district or city, not separate fields
  "Ulica", // same joined address
  "Nr budynku", // same joined address
  "Liczba nieruchomości", // not printed
  "Ceny nieruchomości brutto [zł]", // not printed
  "VAT w nieruchomościach (suma) [zł]", // not printed
  "Pow. gruntu z aktu [m²]", // the row's land figure is the parcels' area, listed as the parcel sum
  "Liczba działek", // printed only from two parcels up
  "Działka: MPZP", // the row prints codes across all parcels; the template labels a single parcel's
  "Liczba budynków", // not printed
  "Budynek: ID", // not printed
  "Budynek: typ", // not printed
  "Liczba lokali", // not printed
  "ID lokali", // not printed
  "Lokal: funkcja", // not printed
  "Lokal: pow. przynależna [m²]", // not printed
];

// "(full)", not an asterisk: the description is also printed in markdown, where two asterisks turn into italics.
const cell = (c: SheetColumn): string => `${c.header}=${c.source}${c.full ? " (full)" : ""}${c.rule ? ` ${c.rule}` : ""}`;

/** The spreadsheet block of the search_transactions description. */
export function sheetRecipe(): string {
  return (
    "Spreadsheet (unless the user asks for other columns): Cenogram template headers copied exactly, " +
    "in this order, as header=row field; one row per result row, never merge or sum rows; " +
    "every row has exactly one cell per header, an empty cell still keeps its separator (tab, comma, semicolon or |), double-quote a cell containing it; " +
    "a value under \"All displayed rows:\" fills every row; " +
    "empty cell when the field is not in the result or is not recorded/classified, never invent or estimate; " +
    "plain numbers; (full) = format=\"full\" only.\n" +
    `${SHEET_COLUMNS.map(cell).join("; ")}.`
  );
}
