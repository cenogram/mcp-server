import type { LocationItem } from "./api-client.js";

// One rule set for "which TERYT code does this tool accept for this unit", shared by the
// list_locations follow-up calls and by the candidates of a failed location=.
export type TerytTool =
  | "search_transactions"
  | "list_parcels_in_area"
  | "get_demographics"
  | "get_infrastructure_signals"
  | "get_flood_risk"
  | "get_rental_yield"
  | "get_price_spread"
  | "get_offer_market"
  | "list_developer_investments"
  | "get_price_distribution"
  | "get_price_statistics";

type Unit = Pick<LocationItem, "code" | "level" | "typeName">;

// "skip": a tool that cannot take a precinct code gets no call. "municipality": it gets the first
// 6 digits of the code, i.e. the precinct's own gmina.
export type PrecinctFallback = "skip" | "municipality";

// Tools whose resolver rejects anything shorter than a county code.
const COUNTY_OR_FINER: ReadonlySet<TerytTool> = new Set([
  "get_infrastructure_signals",
  "get_flood_risk",
  "get_rental_yield",
  "get_price_spread",
  "get_offer_market",
  "list_developer_investments",
]);

/** Whether a tool rejects a 2-digit voivodeship code. */
export function requiresCountyCode(tool: TerytTool): boolean {
  return COUNTY_OR_FINER.has(tool);
}

function municipalityPrefix(code: string): string | null {
  const m = /^(\d{6})_/.exec(code);
  return m ? m[1]! : null;
}

/** The value for `teryt=` of `tool` that addresses `unit`, or null when the tool has no such call. */
export function terytArgForTool(tool: TerytTool, unit: Unit, precinct: PrecinctFallback): string | null {
  const { code, level } = unit;
  switch (tool) {
    case "search_transactions":
    case "list_parcels_in_area":
    case "get_price_distribution":
      return code;
    case "get_price_statistics":
      // A county or a Warszawa district only; a gmina code is an error there.
      return /^(?:\d{4}|1465\d{2})$/.test(code) ? code : null;
    case "get_demographics":
      if (level === "precinct") return precinct === "municipality" ? municipalityPrefix(code) : null;
      return code;
    case "get_infrastructure_signals":
    case "get_flood_risk":
    case "get_rental_yield":
    case "get_price_spread":
    case "get_offer_market":
    case "list_developer_investments":
      // Yield and spread narrow a gmina code to its county (with a note), as flood risk does; investments keep it.
      if (level === "voivodeship") return null;
      if (level === "precinct") return precinct === "municipality" ? municipalityPrefix(code) : null;
      return code;
  }
}
