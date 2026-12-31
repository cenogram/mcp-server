import type { PlanningResponse, PlanningRow, FarmlandResponse } from "../api-client.js";
import { formatArea } from "./shared.js";

// ── General-plan (POG) planning-zone breakdown formatting ──────────

// Overlay kinds → readable label. Overlays sit on top of base zones (their coverage is independent of
// the base-zone shares), so they are rendered as their own lines. Only the two lawful overlay kinds
// exist; an unknown kind falls back to a neutral label.
const PLANNING_OVERLAY_LABEL: Record<string, string> = {
  infill_area: "Infill development area (obszar uzupełnienia zabudowy)",
  downtown_area: "Central development area (obszar zabudowy śródmiejskiej)",
};

// Coerce a wire value (number or NUMERIC-as-string) to a finite number, or null. Mirrors the flood /
// heritage row contract where NUMERIC columns can arrive as strings.
function planningNum(raw: number | string | null | undefined): number | null {
  if (raw == null) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

// Render a numeric building parameter at its source precision. Never round: an intensity of 1.25 is a
// binding limit, and 1.3 would be a different one. String(n) already drops a trailing ".0".
function planningParam(raw: number | string | null | undefined, unit: string): string | null {
  const n = planningNum(raw);
  if (n == null) return null;
  return `${String(n)}${unit}`;
}

// API notes that only restate what this formatter prints; anything left over must reach the reader.
const PLANNING_NOTES_ALREADY_SAID = [
  "The municipality has an adopted general plan, but no planning-zone data covers these parcels in our sources yet.",
  "Percentages are relative to the cadastral parcel geometry; zone and overlay percentages are independent — overlays (infill / downtown) may overlap base zones, so sums can exceed 100%.",
];

function planningExtraNote(note: string | null): string | undefined {
  return PLANNING_NOTES_ALREADY_SAID.reduce((rest, said) => rest.replace(said, ""), note ?? "").trim() || undefined;
}

export function formatPlanningBreakdown(res: PlanningResponse): string {
  const { data, coverage, truncated } = res;
  // The not_covered sentence below already says everything that note does.
  const extraNote = coverage === "not_covered" ? undefined : planningExtraNote(res.note);

  // THREE-STATE (not the two-state hazard pattern). Empty data splits into two honest cases by
  // `coverage`, and NEITHER ever asserts the municipality has no general plan.
  if (data.length === 0) {
    if (coverage === "covered_no_data") {
      // A leftover note (unchecked parcels) replaces this sentence, which would read as a finding.
      return extraNote ?? "This transaction's municipality has an adopted general plan (plan ogólny), but no planning-zone data covers these parcels in our sources yet.";
    }
    // 'not_covered' (also the fallback for an unknown/garbage id, which returns 200 + empty).
    return "No published general plan (plan ogólny) data is available for this transaction's municipality yet — this is NOT a statement that no plan exists. General plans are still being adopted across Poland, so coverage grows over time.";
  }

  const zones = data.filter((r) => r.kind === "zone");
  const overlays = data.filter((r) => r.kind !== "zone");

  // Build the count phrase from whatever is actually present, so an overlay-only transaction (rare, but
  // structurally possible at the parcel×kind grain) never reads "0 planning zones".
  const counts: string[] = [];
  if (zones.length > 0) counts.push(`${zones.length} planning zone${zones.length === 1 ? "" : "s"}`);
  if (overlays.length > 0) counts.push(`${overlays.length} overlay area${overlays.length === 1 ? "" : "s"}`);

  const lines: string[] = [
    `General plan (plan ogólny) zoning for this transaction's land (${counts.join(", ")}):`,
    "",
  ];

  // Group by parcel. A transaction spanning several parcels repeats a zone symbol once per parcel, and a
  // flat list makes that look like a duplicate row — the model would then double-count the zone.
  const byParcel = new Map<number, PlanningRow[]>();
  for (const r of data) {
    const list = byParcel.get(r.parcel_ord);
    if (list) list.push(r);
    else byParcel.set(r.parcel_ord, [r]);
  }
  const multiParcel = byParcel.size > 1;

  let n = 0;
  for (const [ord, prows] of byParcel) {
    if (multiParcel) {
      if (n > 0) lines.push("");
      lines.push(`Parcel ${ord} of ${byParcel.size}:`);
    }

    // Base planning zones first: symbol + name + share + building parameters (each nullable).
    for (const r of prows.filter((x) => x.kind === "zone")) {
      n += 1;
      const cells: string[] = [];

      const label = r.zone_symbol
        ? `${r.zone_symbol}${r.zone_name ? ` — ${r.zone_name}` : ""}`
        : r.zone_name ?? "planning zone";
      cells.push(label);

      const pct = planningNum(r.pct_of_parcel);
      if (pct != null) cells.push(`${Math.round(pct)}% of the parcel`);

      const params: string[] = [];
      const height = planningParam(r.max_building_height_m, " m");
      if (height) params.push(`max building height: ${height}`);
      const intensity = planningParam(r.max_development_intensity, "");
      if (intensity) params.push(`max development intensity: ${intensity}`);
      const coveragePct = planningParam(r.max_built_up_coverage_pct, "%");
      if (coveragePct) params.push(`max built-up coverage: ${coveragePct}`);
      const bioPct = planningParam(r.min_bio_active_area_pct, "%");
      if (bioPct) params.push(`min biologically active area: ${bioPct}`);
      if (params.length > 0) cells.push(params.join(", "));

      lines.push(`${n}. ${cells.join(" | ")}`);

      // params_mixed: this symbol merges sub-zones whose parameters disagreed — the ambiguous ones are
      // reported as null above (never guessed). Flag it so the model does not read a missing parameter
      // as "no limit".
      if (r.params_mixed) {
        lines.push("   - note: this symbol merges sub-zones with differing building parameters; only values that agreed across them are shown, the rest are omitted as ambiguous (not 'no limit').");
      }
    }

    // Overlay areas as their own lines — their coverage is independent of (and may overlap) base zones.
    for (const r of prows.filter((x) => x.kind !== "zone")) {
      n += 1;
      const label = PLANNING_OVERLAY_LABEL[r.kind] ?? "development overlay area";
      const pct = planningNum(r.pct_of_parcel);
      lines.push(`${n}. ${label} — overlay${pct != null ? `, ${Math.round(pct)}% of the parcel` : ""}`);
    }
  }

  if (multiParcel) {
    lines.push("", "Note: this transaction covers several land parcels. Zones are listed per parcel, so the same symbol may appear under more than one parcel — that is not a duplicate.");
  }

  if (truncated) {
    lines.push("", "Showing the first 500 rows (this transaction's land carries more zones/overlays).");
  }

  if (extraNote) lines.push("", `Note: ${extraNote}`);

  // Interpretation guard: shares are measured against the cadastral parcel geometry, and overlay shares
  // are independent of base-zone shares (overlays may overlap zones), so the percentages need not sum to
  // 100. Authored here (not echoed from the response) so the wording is deterministic and testable.
  lines.push("", "Note: shares are relative to the cadastral parcel geometry; base-zone and overlay shares are independent (overlays may sit on top of zones), so they need not add up to 100%.");

  return lines.join("\n");
}

// ── Farmland (agricultural land-eligibility) formatting (per-transaction, per-parcel) ──

export function formatFarmland(res: FarmlandResponse): string {
  const { data, truncated, parcels_total, parcels_with_data, as_of } = res;
  // TWO-STATE: empty covers both "no linked parcel has a matched eligible area" and "unknown/garbage id"
  // (REST returns 200 + [] for both). We NEVER assert "not agricultural"; one neutral message fits both.
  if (data.length === 0) {
    const asOfNote = as_of ? ` (reference data as of ${as_of})` : "";
    return `No eligible agricultural area found for the linked parcels (or the id was not found)${asOfNote}. This is not a statement that the property is non-agricultural — absence of a match is never asserted as "not agricultural".`;
  }

  const lines: string[] = [
    // Header carries the coverage counters: how many of the transaction's linked parcels carry a match.
    `Per-parcel agricultural land-eligibility (${parcels_with_data} of ${parcels_total} linked parcel${parcels_total === 1 ? "" : "s"} with a matched eligible area):`,
    "",
  ];

  data.forEach((r, i) => {
    const cells: string[] = [];

    // eligible_area_m2 = the eligible agricultural area matched onto this parcel.
    cells.push(`eligible agricultural area: ${formatArea(r.eligible_area_m2)}`);

    // pct_of_parcel = that area as a share of the parcel's measured area. Null when the parcel's measured
    // area is unavailable — omit the cell rather than render a misleading value.
    if (r.pct_of_parcel != null) {
      const pct = Number(r.pct_of_parcel);
      if (Number.isFinite(pct)) cells.push(`${Math.round(pct)}% of the parcel`);
    }

    // feature_count = number of source features composing the matched area (surface only when >1 adds info).
    if (r.feature_count != null && Number(r.feature_count) > 1) {
      cells.push(`${Number(r.feature_count)} features`);
    }

    lines.push(`${i + 1}. ${cells.join(" | ")}`);
  });

  if (truncated) {
    lines.push("", "Showing the first 500 parcels (the transaction is linked to more).");
  }

  // Freshness signal — the reference layer is refreshed on its own cadence; expose the snapshot date so
  // the model can frame the answer against it rather than treating it as current-day ground truth.
  if (as_of) {
    lines.push("", `Official nationwide agricultural land-eligibility data (updated weekly); this snapshot as of ${as_of}.`);
  }

  return lines.join("\n");
}
