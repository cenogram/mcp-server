import type { LocationItem, LocationSearchItem, DistrictCoverageItem } from "../api-client.js";
import { terytArgForTool, type TerytTool } from "../teryt-calls.js";
import { ECHO_MAX_CHARS, sanitizeInput } from "../sanitize-input.js";
import { stripDiacritics } from "../mappings.js";
import { formatNumber } from "./shared.js";

// ── Location hierarchy formatting ─────────────────────────────────

const LEVEL_TIPS: Record<string, string> = {
  voivodeship: "Use a 2-digit code as 'parent' to browse counties.",
  county: "Use a 4-digit code as 'parent' to browse municipalities.",
  municipality: "Use a 6-digit code as 'parent' to browse precincts, or use any code with 'teryt' in search_transactions.",
  precinct: "Use these precinct codes with 'teryt' in search_transactions for precise area filtering.",
};

export function formatLocationHierarchy(items: LocationItem[], parent?: string): string {
  if (items.length === 0) {
    if (parent) {
      if (parent.length >= 6) {
        return `No sub-locations found for TERYT code '${parent}'. This may be a leaf code - use it directly with search_transactions(teryt='${parent}').`;
      }
      return `No sub-locations found for TERYT code '${parent}'. Verify the code is correct using list_locations.`;
    }
    return "No locations available.";
  }

  const level = items[0]!.level;
  const header = parent
    ? `TERYT location hierarchy (parent: ${parent}, level: ${level}):`
    : `TERYT location hierarchy (Poland, level: ${level}):`;

  const plural: Record<string, string> = { voivodeship: "voivodeships", county: "counties", municipality: "municipalities", precinct: "precincts" };
  const lines: string[] = [header, "", `Found ${items.length} ${plural[level] ?? `${level}s`}:`, ""];

  for (const item of items) {
    const typeSuffix = item.typeName ? ` (${item.typeName})` : "";
    lines.push(`  ${item.code} - ${item.name}${typeSuffix}`);
  }

  const tip = LEVEL_TIPS[level];
  if (tip) {
    lines.push("", `Tip: ${tip}`);
  }

  return lines.join("\n");
}

// ── Location name-search formatting ───────────────────────────────

const SEARCH_LEVEL_ORDER: Record<string, number> = {
  voivodeship: 0,
  county: 1,
  municipality: 2,
  precinct: 3,
};

const SEARCH_LEVEL_LABEL: Record<string, string> = {
  voivodeship: "Voivodeships",
  county: "Counties",
  municipality: "Municipalities",
  precinct: "Precincts",
};

// Coverage of RCN labels keyed by coverageKey(name); absent for a name = nothing known, print as before.
export type LocationCoverage = Map<string, DistrictCoverageItem>;

export function coverageKey(name: string): string {
  return stripDiacritics(name.trim().toLowerCase());
}

export function buildCoverageMap(items: DistrictCoverageItem[] | undefined): LocationCoverage {
  const map: LocationCoverage = new Map();
  for (const c of Array.isArray(items) ? items : []) {
    if (c && typeof c.name === "string") map.set(coverageKey(c.name), c);
  }
  return map;
}

// Only a row the server recognised as an RCN district with a numeric count counts as knowledge: an
// unknown name (rcn_district:false, zeros) must not suppress follow-up calls.
function knownCoverage(coverage: LocationCoverage | undefined, name: string): DistrictCoverageItem | undefined {
  const c = coverage?.get(coverageKey(name));
  return c && c.rcn_district !== false && typeof c.transactions === "number" ? c : undefined;
}

function coverageLines(name: string, cov: DistrictCoverageItem | undefined): string[] {
  if (!cov || typeof cov.transactions !== "number") return [];
  if (cov.transactions === 0) return [`RCN label "${name}": no transactions`];
  const range = typeof cov.date_from === "string" && typeof cov.date_to === "string"
    ? `, ${cov.date_from.slice(0, 7)}..${cov.date_to.slice(0, 7)}`
    : "";
  const lines = [`RCN label "${name}": ${formatNumber(cov.transactions)} transaction${cov.transactions === 1 ? "" : "s"}${range}`];
  const g = cov.gmina;
  if (g && typeof g.transactions === "number" && cov.transactions < g.transactions) {
    lines.push(`Only part of gmina ${g.name} (${formatNumber(g.transactions)} transactions); full data: teryt=${g.teryt}`);
  }
  return lines;
}

// Ready-to-use follow-up calls for one TERYT unit. What is valid depends on the level (the target
// tools reject codes they cannot resolve; rules shared with the location-error candidates) and on
// rcn_district (name-based calls only work when the name is a valid location= value). Experimental
// catalogues (yield/spread/flood) are never printed — they have their own coverage catalogues.
// Known coverage trims the name-based calls: no deeds → none, no price sample → no price statistics.
function searchCallsForItem(it: LocationSearchItem, cov?: DistrictCoverageItem): string[] {
  const code = it.code;
  const calls: string[] = [];
  const addTerytCall = (tool: TerytTool) => {
    const arg = terytArgForTool(tool, it, "skip");
    if (arg) calls.push(`${tool}(teryt="${arg}")`);
  };
  addTerytCall("search_transactions");
  addTerytCall("list_parcels_in_area");
  // Drill down into children — replaces the withdrawn auto-expansion.
  if (it.level === "county" || it.level === "municipality") {
    calls.push(`list_locations(parent="${code}")`);
  }
  addTerytCall("get_demographics");
  addTerytCall("get_infrastructure_signals");
  // Name-based calls: valid only when this name is an RCN district label.
  if (it.rcn_district && cov?.transactions !== 0) {
    calls.push(`search_transactions(location="${it.name}")`);
    calls.push(`compare_locations(districts="${it.name},…")`);
    if (cov?.price_samples !== 0) calls.push(`get_price_statistics(location="${it.name}")`);
  }
  return calls;
}

const LOCATION_SHARED_CALLS_HEADING = "For units above without their own calls, substitute the unit's code/name for <code>/<name>:";

// Names a place that is not an administrative unit: no code exists for it, so the caller needs a point.
export function formatNeighbourhoodNote(query: string): string {
  const name = sanitizeInput(query, ECHO_MAX_CHARS);
  return `No administrative unit is named ${name}. If ${name} is a neighbourhood (osiedle) of a city, it is not addressable by name — ask the user for a point (address or coordinates) and use search_transactions (latitude, longitude, radiusKm), or resolve_parcel with a precinct name plus parcel number.`;
}

// Multi-level result: TERYT units followed by RCN district names that carry no TERYT code (the caller
// passes such names in rcnOnly already deduped). Rows arrive ranked exact → prefix → infix: exact and
// prefix hits lead as "Best matches"; with an exact hit the infix tail collapses to one line so it
// cannot bury it. Rows without `match` (older API) keep the plain grouping by level.
export function formatLocationSearch(
  items: LocationSearchItem[],
  rcnOnly: string[],
  query: string,
  rcnHidden = 0,
  coverage?: LocationCoverage,
): string {
  const lines: string[] = [`Location search for "${sanitizeInput(query, ECHO_MAX_CHARS)}":`, ""];

  const hasExact = items.some((it) => it.match === "exact");
  const best: LocationSearchItem[] = [
    ...items.filter((it) => it.match === "exact"),
    ...items.filter((it) => it.match === "prefix"),
  ];
  const collapsed = hasExact ? items.filter((it) => it.match === "infix") : [];
  const grouped = items.filter((it) => !best.includes(it) && !collapsed.includes(it));

  // Follow-up calls with this unit's code/name as placeholders. The most common pattern (2+ units)
  // prints once at the end; units with any other pattern keep their own lines.
  const templateOf = (it: LocationSearchItem): string[] => {
    const cov = it.rcn_district ? knownCoverage(coverage, it.name) : undefined;
    return searchCallsForItem(it, cov).map((c) =>
      c.split(`="${it.code}"`).join('="<code>"').split(`="${it.name}`).join('="<name>'));
  };
  const listed = [...best, ...grouped];
  const counts = new Map<string, number>();
  for (const it of listed) {
    const key = templateOf(it).join("\n");
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const [sharedKey, sharedCount] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["", 0];
  const shared = sharedCount >= 2 ? sharedKey : null;

  const pushItem = (it: LocationSearchItem, withLevel: boolean) => {
    const typeSuffix = it.typeName ? ` (${it.typeName})` : "";
    const parentSuffix = it.parent_name ? `, ${it.parent_name}` : "";
    lines.push(`  ${it.code} - ${it.name}${typeSuffix}${parentSuffix}${withLevel ? ` [${it.level}]` : ""}`);
    const cov = it.rcn_district ? knownCoverage(coverage, it.name) : undefined;
    for (const line of coverageLines(it.name, cov)) {
      lines.push(`      ${line}`);
    }
    if (shared != null && templateOf(it).join("\n") === shared) return;
    for (const call of searchCallsForItem(it, cov)) {
      lines.push(`      ${call}`);
    }
  };

  if (best.length > 0) {
    lines.push("Best matches:");
    for (const it of best) pushItem(it, true);
    lines.push("");
  }

  if (collapsed.length > 0) {
    const names = [...new Set(collapsed.map((it) => it.name))].slice(0, 3);
    lines.push(
      `${collapsed.length} more partial match${collapsed.length === 1 ? "" : "es"} (e.g. ${names.join(", ")}) — type more letters to narrow`,
      "",
    );
  }

  const byLevel = new Map<string, LocationSearchItem[]>();
  for (const it of grouped) {
    const bucket = byLevel.get(it.level) ?? [];
    bucket.push(it);
    byLevel.set(it.level, bucket);
  }
  const levels = [...byLevel.keys()].sort(
    (a, b) => (SEARCH_LEVEL_ORDER[a] ?? 99) - (SEARCH_LEVEL_ORDER[b] ?? 99),
  );

  for (const level of levels) {
    lines.push(`${SEARCH_LEVEL_LABEL[level] ?? level}:`);
    for (const it of byLevel.get(level)!) pushItem(it, false);
    lines.push("");
  }

  if (rcnOnly.length > 0) {
    lines.push("RCN district names without a TERYT code:");
    for (const name of rcnOnly) {
      lines.push(`  - ${name}`);
      const cov = knownCoverage(coverage, name);
      for (const line of coverageLines(name, cov)) {
        lines.push(`      ${line}`);
      }
      if (cov?.transactions !== 0) lines.push(`      search_transactions(location="${name}")`);
    }
    if (rcnHidden > 0) {
      lines.push(`  ${rcnHidden} more RCN district name${rcnHidden === 1 ? "" : "s"} not shown — type more letters to narrow`);
    }
    lines.push("");
  }

  if (shared != null) {
    lines.push(LOCATION_SHARED_CALLS_HEADING);
    for (const call of shared.split("\n")) lines.push(`  ${call}`);
    lines.push("");
  }

  // Bare array response, no pagination envelope — signal the cap in prose.
  if (items.length === 50) {
    lines.push("Showing the first 50 matches — type more letters to narrow the search.");
  }

  // Only precincts (cadastral units) came back and no RCN district bears the exact name: the query
  // was likely an osiedle, which no unit here carries.
  const queryNorm = stripDiacritics(query.trim().toLowerCase());
  const onlyPrecincts =
    items.length > 0 &&
    items.every((it) => it.level === "precinct") &&
    !rcnOnly.some((name) => stripDiacritics(name.toLowerCase()) === queryNorm) &&
    !items.some((it) => it.rcn_district && stripDiacritics(it.name.toLowerCase()) === queryNorm);
  if (onlyPrecincts) {
    if (lines[lines.length - 1] !== "") lines.push("");
    lines.push(formatNeighbourhoodNote(query));
  }

  return lines.join("\n").trimEnd();
}
