import type {
  SurroundingsResponse, SurroundingsRow, RoadsBreakdownResponse, RoadsBreakdownRow, TransitBreakdownResponse,
  PermitsResponse,
} from "../api-client.js";
import { oneLine, finiteMeasure, ROAD_INDICATOR_GLOSS, toNum } from "./shared.js";

// ── Surroundings formatting (per-transaction, per-parcel) ──────────

// Nuisance categories with the fixed per-category search radius (meters) used by the assessment.
// A null distance means nothing of that category was found within this radius — it is NOT a claim
// that none exists farther away (two-state semantics, like flood).
const SURROUNDINGS_CATEGORIES: { key: keyof SurroundingsRow; label: string; radiusLabel: string }[] = [
  { key: "cemetery_distance_m", label: "cemetery", radiusLabel: "1 km" },
  { key: "landfill_distance_m", label: "landfill (waste disposal)", radiusLabel: "3 km" },
  { key: "sewage_treatment_distance_m", label: "sewage treatment plant", radiusLabel: "2 km" },
  { key: "industrial_area_distance_m", label: "industrial/storage area", radiusLabel: "1 km" },
  { key: "industrial_plant_distance_m", label: "large industrial plant", radiusLabel: "3 km" },
  { key: "livestock_farm_distance_m", label: "intensive livestock farm", radiusLabel: "3 km" },
  // Overhead power lines, OPTIONAL on the row: the service may omit these two keys entirely instead of
  // sending nulls, so they are rendered ONLY when the key is present — see the `in` check in the
  // renderer. An absent key is no claim; rendering "none within 1 km" for it would manufacture the
  // claim "nothing within the radius", which only a null carries.
  { key: "power_line_hv_distance_m", label: "high-voltage overhead power line", radiusLabel: "1 km" },
  { key: "power_line_ehv_distance_m", label: "extra-high-voltage overhead power line", radiusLabel: "1 km" },
];

// Narrows fields itself so any record (tx breakdown or parcel report) passes without a cast. An ABSENT
// key is dropped; only a null carries "none within …" (absence is no claim); garbage drops the cell.
export function surroundingsCells(r: Record<string, unknown>): string[] {
  const cells: string[] = [];
  for (const { key, label, radiusLabel } of SURROUNDINGS_CATEGORIES) {
    if (!(key in r)) continue;
    const raw = r[key];
    if (raw == null) {
      cells.push(`${label}: none within ${radiusLabel}`);
      continue;
    }
    const dist = finiteMeasure(raw);
    if (dist == null) continue; // garbage value under a present key — no cell, never "0 m"
    cells.push(dist === 0 ? `${label}: on or adjoining the plot` : `${label}: ~${Math.round(dist)} m`);
  }
  return cells;
}

export function formatSurroundings(res: SurroundingsResponse): string {
  const { data, truncated } = res;
  // TWO-STATE: empty covers both "the transaction has no linked plots" and "unknown/garbage id"
  // (REST returns 200 + [] for both). One neutral message fits both without leaking which case it was.
  if (data.length === 0) {
    return "No surroundings data is available for this transaction (no linked plots, or the id was not found).";
  }

  const lines: string[] = [
    `Per-parcel surroundings (${data.length} plot${data.length === 1 ? "" : "s"}; distance from the plot boundary to the nearest mapped object, "~" = approximate):`,
    "",
  ];

  data.forEach((r, i) => {
    if (!r.assessed) {
      lines.push(`${i + 1}. not assessed yet — this plot has not been evaluated (no statement either way)`);
      return;
    }

    lines.push(`${i + 1}. ${surroundingsCells(r as unknown as Record<string, unknown>).join(" | ")}`);
  });

  if (truncated) {
    lines.push("", "Showing the first 500 plots (the transaction is linked to more).");
  }

  return lines.join("\n");
}

// ── Road access formatting (per-transaction, per-parcel) ───────────

// Carried once per breakdown. It is the whole framing of the layer and must not be trimmed to save
// lines: the indicator is evidence, not a determination, and a reader who acts on it as if it settled
// legal access is the failure mode this layer has to design against.
const ROADS_NOTE =
  "Note: access_indicator is geometric evidence measured from carriageway centrelines in reference road-network data. It does NOT determine legal access and says nothing about easements or rights of way, which are recorded in the land register and are not published here. Distances are approximate and measured from the plot boundary; a public road and a road of any kind are searched within 500 m, a motorway/expressway/dual-carriageway (a traffic-nuisance proxy, not access) within 3 km. A null distance means nothing of that kind within that radius — never a guarantee of absence.";

/** One "label: value" cell list for a plot's road evidence. Absent measurements are stated as absent. */
function roadCells(r: RoadsBreakdownRow): string[] {
  const cells: string[] = [];
  const indicator = typeof r.access_indicator === "string" ? r.access_indicator : null;
  // An unknown indicator from a newer service keeps the "access" prefix, so slot 1 always reads as an
  // indicator rather than a bare token.
  cells.push(indicator ? ROAD_INDICATOR_GLOSS[indicator] ?? `access ${indicator}` : "access not classified");
  // The rule version travels WITH the indicator, not in a footnote: a later recalibration must be visible
  // to the client instead of silently changing what "access likely" means.
  if (typeof r.access_rule_version === "number") cells.push(`rule v${r.access_rule_version}`);

  const pub = toNum(r.public_road_distance_m);
  const edge = toNum(r.public_road_edge_distance_m);
  if (pub == null) {
    cells.push("public road: none within 500 m");
  } else {
    const kind = [r.public_road_category, r.public_road_class].filter((x): x is string => typeof x === "string");
    const edgePart = edge != null ? `, ~${Math.round(edge)} m to the carriageway edge` : "";
    cells.push(`public road: ~${Math.round(pub)} m${kind.length > 0 ? ` (${kind.join(", ")})` : ""}${edgePart}`);
    if (r.public_road_at_grade === false) cells.push("that road crosses on a viaduct or in a tunnel");
  }

  const any = toNum(r.any_road_distance_m);
  cells.push(any == null ? "any road: none within 500 m" : `any road: ~${Math.round(any)} m`);
  const major = toNum(r.major_road_distance_m);
  cells.push(major == null ? "major road: none within 3 km" : `major road: ~${Math.round(major)} m`);
  return cells;
}

export function formatRoads(res: RoadsBreakdownResponse): string {
  const { data, truncated } = res;
  // TWO-STATE: empty covers both "the transaction has no linked plots" and "unknown/garbage id" (the
  // service answers 200 + [] for both). One neutral message fits both without leaking which case it was.
  if (data.length === 0) {
    return "No road-access data is available for this transaction (no linked plots, or the id was not found).";
  }

  const lines: string[] = [
    `Per-parcel road access (${data.length} plot${data.length === 1 ? "" : "s"}; distances from the plot boundary, "~" = approximate):`,
    "",
  ];

  data.forEach((r, i) => {
    if (!r.assessed) {
      lines.push(`${i + 1}. not assessed yet — this plot has not been evaluated (no statement either way)`);
      return;
    }
    lines.push(`${i + 1}. ${roadCells(r).join(" | ")}`);
  });

  if (truncated) {
    lines.push("", "Showing the first 500 plots (the transaction is linked to more).");
  }

  // Freshness signal, same shape as farmland; the snapshot date is load-bearing for this layer.
  // The OLDEST date across the plots, not the first one found: a transaction can span counties loaded on
  // different dates, and the freshest of them would overstate how current the whole answer is.
  const dates = data
    .map((r) => r.source_as_of)
    .filter((d): d is string => typeof d === "string" && d.length > 0)
    .sort();
  if (dates.length > 0) lines.push("", `Reference road-network snapshot as of ${dates[0]} (oldest of the plots shown).`);

  lines.push("", ROADS_NOTE);
  return lines.join("\n");
}

// ── Public transport access breakdown formatting (per-transaction, per-parcel) ──

// Reminder that a missing mode in the breakdown below is a coverage gap, not a fact about the world — open
// GTFS feeds cover cities and national rail, not every rural area or bus-only route. Shown once per
// response so it isn't lost among the per-parcel lines.
const TRANSIT_COVERAGE_NOTE =
  "Note: distances are from open public-transport schedules (GTFS format); coverage is cities and national rail, not every rural area. A mode missing above means no stop of that mode was found within its distance cap — never read as 'no public transport access'.";

export function formatTransitBreakdown(res: TransitBreakdownResponse): string {
  const { data, truncated } = res;
  // TWO-STATE: empty covers both "no linked parcel has a stop within cap in any mode" and "unknown/garbage
  // id" (REST returns 200 + [] for both). We NEVER assert "no transit access" — open GTFS feeds don't
  // cover every rural area or bus-only route. One neutral message fits both without leaking which case it was.
  if (data.length === 0) {
    return `No public transport stop is recorded near this transaction's land in any mode (or the id was not found). ${TRANSIT_COVERAGE_NOTE}`;
  }

  const lines: string[] = [
    `Per-parcel public transport access (${data.length} parcel${data.length === 1 ? "" : "s"} with a stop nearby, from open GTFS data):`,
    "",
  ];

  // Invariant: every row has ≥1 non-null mode (enforced upstream), so
  // `cells` is never empty here — no bare "N. " line can be emitted.
  data.forEach((r, i) => {
    const cells: string[] = [];
    if (r.rail_distance_m != null) cells.push(`Rail: ${r.rail_distance_m} m${r.rail_stop_name ? ` (${r.rail_stop_name})` : ""}`);
    if (r.metro_distance_m != null) cells.push(`Metro: ${r.metro_distance_m} m${r.metro_stop_name ? ` (${r.metro_stop_name})` : ""}`);
    if (r.tram_distance_m != null) cells.push(`Tram: ${r.tram_distance_m} m${r.tram_stop_name ? ` (${r.tram_stop_name})` : ""}`);
    if (r.bus_distance_m != null) cells.push(`Bus: ${r.bus_distance_m} m${r.bus_stop_name ? ` (${r.bus_stop_name})` : ""}`);
    lines.push(`${i + 1}. ${cells.join(" | ")}`);
  });

  if (truncated) {
    lines.push("", "Showing the first 500 parcels (the transaction is linked to more).");
  }

  lines.push("", TRANSIT_COVERAGE_NOTE);

  return lines.join("\n");
}

// ── Building-permit breakdown formatting (per-transaction, per-parcel) ──

// `res.note` from the API is not rendered for an empty result, so these constants carry the whole
// disclaimer: what is held, never the outcome of a decision (not part of the data).
const PERMITS_SCOPE_TAIL =
  "Permits are held once a decision has been issued, and notifications only where they were accepted without objection; cases registered since 2016 are matched by the parcel's current identifier — an empty list is never a statement that nothing was ever planned.";

// Printed under a non-empty permit list (transaction breakdown and parcel report) so a list is not read as the full picture.
export const PERMITS_LIST_NOTE =
  "Scope: permits are held once a decision has been issued, and notifications only where they were accepted without objection; cases registered since 2016. Pending cases and the outcome of a decision are not part of the data, so this list does not show that nothing more was planned.";

// No `coverage` (older service): the id may or may not exist, so the message covers both.
const PERMITS_EMPTY_NOTE =
  `No building permit or works notification is on record for this transaction's parcels (or the id was not found). ${PERMITS_SCOPE_TAIL}`;

const PERMITS_NO_RECORDS_NOTE =
  `No building permit or works notification is on record for this transaction's parcels. ${PERMITS_SCOPE_TAIL}`;

const PERMITS_NOT_FOUND_NOTE =
  "Transaction id not found: no transaction with this id is held, so there was nothing to check for building permits. Copy the id from a search_transactions result.";

// Fixed field allow-list (never a spread) so an unexpected key — e.g. personal data — cannot leak. Narrows
// fields itself so any record (tx breakdown or parcel report) passes without a cast; garbage drops its cell.
export function permitCells(r: Record<string, unknown>): string[] {
  const cells: string[] = [];
  const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
  const recordKind = str(r.record_kind);
  if (recordKind) cells.push(recordKind);
  const intentType = str(r.intent_type);
  if (intentType) cells.push(`intent: ${intentType}`);
  const worksType = str(r.works_type);
  if (worksType) cells.push(`works: ${worksType}`);
  const objectCategory = str(r.object_category);
  const categoryLabel = str(r.category_label);
  if (objectCategory) cells.push(`category: ${categoryLabel ? `${objectCategory} ${categoryLabel}` : objectCategory}`);
  const status = str(r.status);
  if (status) cells.push(`status: ${status}`);
  // Prefer the decision date (permits); fall back to the intake date (notifications have no
  // decision date). Both are YYYY-MM-DD strings.
  const date = str(r.decision_date) ?? str(r.intake_date);
  if (date) cells.push(`date: ${date}`);
  const authority = str(r.authority);
  if (authority) cells.push(`authority: ${authority}`);
  // Investment address (street / number / city) — administrative fact, no parcel identity.
  const addr = [oneLine(str(r.address_street)), oneLine(str(r.address_number))].filter(Boolean).join(" ");
  const addrFull = [addr, oneLine(str(r.address_city))].filter(Boolean).join(", ");
  if (addrFull) cells.push(`address: ${addrFull}`);
  const volume = finiteMeasure(r.volume_m3);
  if (volume != null) cells.push(`volume: ${Math.round(volume)} m³${r.volume_suspect === true ? " (suspect: likely several buildings filed as one case)" : ""}`);
  return cells;
}

export function formatPermitsBreakdown(res: PermitsResponse): string {
  const { data, truncated } = res;
  if (data.length === 0) {
    if (res.coverage === "not_covered") return PERMITS_NOT_FOUND_NOTE;
    if (res.coverage === "covered_no_data") return PERMITS_NO_RECORDS_NOTE;
    return PERMITS_EMPTY_NOTE;
  }

  const lines: string[] = [
    `Building permits & notifications on record for this transaction's parcels (${data.length} record${data.length === 1 ? "" : "s"}):`,
    "",
  ];

  data.forEach((r, i) => {
    lines.push(`${i + 1}. ${permitCells(r as unknown as Record<string, unknown>).join(" | ")}`);
  });

  if (truncated) {
    lines.push("", "Showing the first 500 records (the transaction's parcels have more).");
  }

  lines.push("", PERMITS_LIST_NOTE);
  return lines.join("\n");
}
