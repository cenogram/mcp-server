// Only printed fields can fill cells; the joined address is the sole extra template column.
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

// Polish notes the recipe quotes; the first two match the template, the third marks a grouping we inferred.
export const SHEET_NOTES = {
  belowFloor: "cena poniżej 5 000 zł, do sprawdzenia w akcie",
  vatMissing: "brak danych o VAT (rynek pierwotny)",
  notComparable: "prawdopodobnie wspólna cena kilku pozycji aktu, cena za m² nieporównywalna",
  multiUnit: "cena aktu obejmuje też inny lokal",
  approximate: "wartość przybliżona",
} as const;
const NOTES = SHEET_NOTES;

export const SHEET_COLUMNS: readonly SheetColumn[] = [
  { header: "Lp.", source: "row number" },
  // A format="full" row can print the date with a time part.
  { header: "Data aktu notarialnego", source: "date", rule: "as YYYY-MM-DD" },
  { header: "Rodzaj transakcji", source: "Transaction" },
  { header: "Rynek", source: "market" },
  { header: "Cena transakcji brutto [zł]", source: "Price" },
  { header: "Cena za m² [zł/m²]", source: "Price/m²", rule: "only Unit/Apartment or Land (ignore type tags); blank if not computed/not comparable; never divide or use zł/ha" },
  { header: "Suma pow. lokali [m²]", source: "Area", rule: "only Unit/Apartment; blank if [...]" },
  { header: "Suma pow. działek [m²]", source: "Parcel" },
  { header: "Województwo", source: "voivodeship", full: true },
  { header: "Powiat", source: "county", full: true },
  { header: "Gmina", source: "gmina" },
  { header: "Adres", source: "joined address", rule: "street/number/district/city; omit (gmina/county/voivodeship); keep street approx. tag" },
  { header: "Sprzedający", source: "Seller", full: true },
  { header: "Kupujący", source: "Buyer", full: true },
  // A [...] tag on these fields marks an inferred type, the main parcel of several or a whole-building area.
  { header: "Typy nieruchomości", source: "property type", rule: "blank if [...]" },
  { header: "Rodzaje prawa", source: "Ownership", full: true },
  { header: "Udziały", source: "share" },
  { header: "ID działek", source: "parcel_id", rule: "blank if [...]" },
  { header: "Działka: użytek", source: "Land use", full: true, rule: "blank if parcel_id [...]" },
  { header: "Lokal: funkcja", source: "Function" },
  { header: "Lokal: izby", source: "Rooms", full: true },
  { header: "Lokal: piętro", source: "Floor", full: true },
  { header: "Cenogram", source: "Permalink" },
  { header: "Geoportal", source: "https://mapy.geoportal.gov.pl/imap/Imgp_2.html?identifyParcel=<parcel_id>", rule: "/ → %2F; blank if [...] except main parcel/main of" },
  // The template's third entry (price against the sum of the parts' prices) needs prices a row does not print, so it is not made.
  {
    header: "Uwagi",
    source: "Price, VAT, Price/m²",
    rule:
      `"${NOTES.belowFloor}" if 0<Price<5000 for Unit/Apartment, Building, Developed land (ignore type tags); ` +
      `"${NOTES.vatMissing}" if Primary without VAT (full); translate [from … price …] tags; "${NOTES.multiUnit}" if "deed price also covers another unit"; "${NOTES.notComparable}" if price/m² not comparable; ≈ before price/m² (not zł/ha): numeric cell, note "${NOTES.approximate}"; join "; "`,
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
  "Pow. podstawy ceny za m² [m²]", // the printed price basis does not always identify its area
  "Pow. lokali z udziałem 1/1 [m²]", // not printed
  "Pow. lokali z udziałem innym niż 1/1 [m²]", // not printed
  "Pow. działek z udziałem 1/1 [m²]", // not printed
  "Pow. działek z udziałem innym niż 1/1 [m²]", // not printed
  "Nr obrębu", // only derivable from the parcel id
  "Obręb", // not printed
  "Miejscowość", // the row prints one joined address with a district or city, not separate fields
  "Ulica", // same joined address
  "Nr budynku", // same joined address
  "Liczba nieruchomości", // not printed
  "Ceny nieruchomości brutto [zł]", // not printed
  "VAT w nieruchomościach (suma) [zł]", // not printed
  "Pow. gruntu [m²]", // the row's land figure is the parcels' area, listed as the parcel sum
  "Liczba działek", // printed only from two parcels up
  "Działka: MPZP", // the row prints codes across all parcels; the template labels a single parcel's
  "Liczba budynków", // not printed
  "Budynek: ID", // not printed
  "Budynek: typ", // not printed
  "Liczba lokali", // not printed
  "ID lokali", // not printed
  "Lokal: pow. przynależna [m²]", // not printed
];

// "(full)", not an asterisk: the description is also printed in markdown, where two asterisks turn into italics.
const cell = (c: SheetColumn): string => `${c.header}=${c.source}${c.full ? " (full)" : ""}${c.rule ? ` ${c.rule}` : ""}`;

/** The spreadsheet block of the search_transactions description. */
export function sheetRecipe(): string {
  return (
    "Only on spreadsheet/file request (after summaries too; user's columns win): fetch deeds, not medians; sheet \"Transakcje\", headers (header=field) in order. " +
    "One row/result; never merge/sum. Missing/unrecorded/unclassified: blank; never invent. " +
    "Keep empty cells/separators; quote cells with separators. \"All displayed rows:\" covers all. " +
    "Polish values, tags and notes. " +
    "(full)=format=\"full\". Bold frozen header, filter, typed dates/numbers, clickable links.\n" +
    `${SHEET_COLUMNS.map(cell).join("; ")}.\n` +
    "Sheet \"O pliku\": source \"Rejestr Cen Nieruchomości (RCN), Cenogram\", criteria, latest deed date; Cenogram computes price/m². " +
    "Disclose narrowing/truncation/omissions to user and \"O pliku\". " +
    "Sygnatura aktu: omit (absent here); paid cenogram.pl export."
  );
}
