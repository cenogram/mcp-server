// Column spec of the deed sheet: the three tables (transactions, properties, objects), their headers and cell states.
// spec.json is data: the spreadsheet export's spec without its link columns, plus its wording; the build copies it next to this module.
import { createRequire } from "node:module";

export type DeedSheetKey = "tx" | "prop" | "obj";

export interface DeedSheetColumn {
  id: string;
  header: string;
  group: string;
  type: "s" | "n" | "d" | "link";
  unit?: string;
  list?: boolean;
  states?: string[];
}

export interface DeedSheet {
  key: DeedSheetKey;
  name: string;
  columns: DeedSheetColumn[];
}

export interface DeedSheetSpec {
  templateVersion: string;
  sheets: DeedSheet[];
  cellStates: { empty: null; gated: { cell: string; markerText: string } };
  crossSheet: Record<string, unknown>;
  // Output wording by field, keyed by the code the API answers with.
  labels: Record<string, Record<string, string>>;
  notes: {
    price: Record<
      "zeroTx" | "zeroProperty" | "belowFloor" | "sumMismatch" | "vatMissing" | "vatTx" | "vatProperties" | "vatObjects" | "rate" | "unknown" | "more", string
    >;
    area: { assumedM2: string };
    state: { uncertain: string; notLoaded: string };
  };
}

// require, not a JSON import: import attributes are a syntax error on the oldest Node this package supports.
export const DEED_SHEET_SPEC = createRequire(import.meta.url)("./spec.json") as DeedSheetSpec;

export function deedSheet(key: DeedSheetKey): DeedSheet {
  const sheet = DEED_SHEET_SPEC.sheets.find((s) => s.key === key);
  if (!sheet) throw new Error(`deed sheet spec has no sheet ${key}`);
  return sheet;
}
