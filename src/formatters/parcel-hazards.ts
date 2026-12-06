import type {
  BuildingBreakdownResponse, BuildingAgeEstimate, FloodBreakdownResponse, HeritageBreakdownResponse,
  LandslideBreakdownResponse, NatureBreakdownResponse, SubsurfaceBreakdownResponse,
} from "../api-client.js";
import { BUILDING_TYPES } from "../mappings.js";
import {
  FLOOD_RISK_NOTE, HERITAGE_STATUS_NOTE, HERITAGE_DISCLAIMER, LANDSLIDE_RISK_NOTE, formatArea,
  PROTECTION_RANK_LABEL, BUILDING_RESTRICTION_NOTE,
} from "./shared.js";

// ── Building age ────────────────────────────────────────────────────

// One clause describing a building's construction age, or "" when there is nothing to say at all.
//
// Two things this deliberately does NOT do. It does not drop a refusal: every status other than an
// absent field produces a sentence, because a reader who sees no age line concludes the age was never
// discussed rather than that it could not be established. And it does not print a bare year: the value
// is an interval derived from permit records, and collapsing it to one number would present an
// estimate as a registry fact — which is exactly what a valuer must not paste into an appraisal.
export function formatBuildingAge(age: BuildingAgeEstimate | undefined): string {
  // Field absent = the API on the other side does not send it yet (or was rolled back). Say nothing.
  if (age == null) return "";
  // Appended to EVERY branch, not just to the dated one: a rebuild or an extension is the most
  // decision-relevant thing we know about a building we could not date, and dropping it on the
  // ambiguous branches would hide it exactly where the reader has least else to go on.
  const works = age.last_works_year != null ? `; later works ${age.last_works_year}` : "";
  const clause = (body: string): string => `construction year not established: ${body}${works}`;
  switch (age.status) {
    case "estimated": {
      // "estimated" without both edges of the interval is a contradiction, not a silent case: say so
      // rather than dropping the line, because a dropped line reads as "nobody looked at the age".
      if (age.year_from == null || age.year_to == null) {
        return clause("an estimate came back without the interval it has to carry, so there is no honest year to state");
      }
      const range = age.year_from === age.year_to ? `${age.year_from}` : `${age.year_from}-${age.year_to}`;
      // Range first, single year after it: a reader who sees a year first will quote the year.
      const point = age.year_point != null ? `, point estimate ~${age.year_point} (least certain)` : "";
      // Names what the grade measures (the permit match, not the year) so a grade next to a year range
      // is not read as certainty about the year.
      const conf = age.confidence ? `, ${age.confidence} confidence in the permit match (not in the year)` : "";
      return `built range ${range}${point} [estimate from permit records, not a registry date${conf}]${works}`;
    }
    case "older_than_register":
      // Says what could not be established, not that the building is old.
      return clause("no construction record for this land falls inside our coverage, which starts in 2016 — the works may predate it, or the land may have been renumbered since");
    case "ambiguous_permits":
    case "ambiguous_buildings":
    case "ambiguous_both":
      return clause("construction records for this land could not be tied to this specific building");
    case "no_parcel_key":
      return clause("this land has no cadastral identifier to match records against");
    case "not_applicable":
      return clause("this building has no outline we can place on the land");
    case "not_computed":
      return clause("the lookup could not be completed for this request — retrying later may return one");
    default:
      // Reachable in production despite the union: the status set is closed in the types, not at
      // runtime, and this package ships separately from the service it reads. A status added on the
      // other side would otherwise render as no line at all — "the age was never discussed" instead of
      // "we cannot state it", which is the one misreading this whole function exists to prevent.
      return clause("the answer came back in a form this client version does not recognise — a newer client may be able to state it");
  }
}

// ── Building breakdown formatting (per-transaction, per-building) ───

export function formatBuildingBreakdown(res: BuildingBreakdownResponse): string {
  const { data, truncated } = res;
  // Empty data covers both "transaction has no buildings" and "unknown/garbage id" (REST returns
  // 200 + [] for both) — a single neutral message fits both without leaking which case it was.
  if (data.length === 0) {
    return "No per-building data available for this transaction. Further queries of this layer in the same area will likely be empty too.";
  }

  const lines: string[] = [`Per-building breakdown (${data.length} building${data.length === 1 ? "" : "s"}):`, ""];

  data.forEach((b, i) => {
    const cells: string[] = [];

    const typeLabel = b.building_type != null
      ? (BUILDING_TYPES[b.building_type] ?? `Type ${b.building_type}`)
      : "Building";
    cells.push(typeLabel);

    if (b.footprint_area_m2 != null) {
      // Show the alternative footprint only when the two measurements diverge noticeably; when they
      // agree, the canonical footprint already represents both.
      const alt = b.footprint_divergent === true && b.footprint_area_alt_m2 != null
        ? ` (alt. measurement ${formatArea(b.footprint_area_alt_m2)} — diverge)`
        : "";
      cells.push(`footprint ${formatArea(b.footprint_area_m2)}${alt}`);
    }

    if (b.storeys != null) cells.push(`storeys ${b.storeys}`);

    if (b.est_total_area_m2 != null) {
      cells.push(`est. total floor area ${formatArea(b.est_total_area_m2)} [estimate: footprint × storeys, not from deed]`);
    }

    // match_confidence is a readable enum (high/low) or null — render verbatim when present.
    if (b.match_confidence) cells.push(`match confidence: ${b.match_confidence}`);

    // Age: a REFUSAL renders as a sentence, never as a missing line. A model reading this has to be
    // able to tell "we cannot date this building" from "nobody mentioned the age", and an omitted line
    // reads as the second. Absent field = an older API on the other side; then we say nothing at all.
    const age = formatBuildingAge(b.age_estimate);
    if (age) cells.push(age);

    lines.push(`${i + 1}. ${cells.join(" | ")}`);
  });

  if (truncated) {
    lines.push("", "Showing the first 500 buildings (the transaction has more).");
  }

  return lines.join("\n");
}

// ── Flood-zone breakdown formatting (per-transaction, per-parcel) ───

export function formatFloodBreakdown(res: FloodBreakdownResponse): string {
  const { data, truncated } = res;
  // TWO-STATE: empty covers both "no linked parcel sits in a mapped zone" and "unknown/garbage id" (REST
  // returns 200 + [] for both). We NEVER assert "no flood risk" — absence of a mapped zone is not evidence
  // of safety. One neutral message fits both without leaking which case it was.
  if (data.length === 0) {
    return "No mapped flood-hazard zone is recorded for this transaction's land (or the id was not found). Absence of a mapped zone is not a guarantee of safety — it is never asserted as 'no risk'.";
  }

  const lines: string[] = [
    `Per-parcel flood-zone breakdown (${data.length} parcel${data.length === 1 ? "" : "s"} in a mapped flood-hazard zone):`,
    "",
  ];

  data.forEach((r, i) => {
    const cells: string[] = [];

    const note = r.flood_risk ? FLOOD_RISK_NOTE[r.flood_risk] : undefined;
    cells.push(`risk: ${r.flood_risk ?? "—"}${note ? ` (${note})` : ""}`);

    if (r.source) cells.push(`source: ${r.source}`);

    // pct_in_zone = share of the parcel inside the worst-scenario zone (NUMERIC → string over the wire).
    if (r.pct_in_zone != null) {
      const pct = Number(r.pct_in_zone);
      if (Number.isFinite(pct)) cells.push(`${Math.round(pct)}% of the parcel in the worst-scenario zone`);
    }

    // scenarios = bounded list (≤7) of distinct hazard scenarios for this parcel. Only the readable
    // labels are rendered; the numeric fields alongside them carry no meaningful value.
    if (Array.isArray(r.scenarios) && r.scenarios.length > 0) {
      const labels = r.scenarios.map((s) => s.scenario).filter((s): s is string => !!s);
      if (labels.length > 0) cells.push(`scenarios: ${labels.join("; ")}`);
    }

    lines.push(`${i + 1}. ${cells.join(" | ")}`);
  });

  if (truncated) {
    lines.push("", "Showing the first 500 parcels (the transaction is linked to more).");
  }

  return lines.join("\n");
}

// ── Heritage-listing breakdown formatting (per-transaction, per-parcel) ──

export function formatHeritageBreakdown(res: HeritageBreakdownResponse): string {
  const { data, truncated } = res;
  // TWO-STATE: empty covers both "no listing detected for any linked parcel" and "unknown/garbage id"
  // (REST returns 200 + [] for both). We NEVER assert "not a listed monument" — absence of a detection
  // is not evidence there is no listing. One neutral message fits both without leaking which case it was.
  if (data.length === 0) {
    return "No heritage-listing records found for this transaction's parcels (or the id was not found). This is not a statement that the property is free of heritage protection — absence of a detection is never asserted as 'not listed'.";
  }

  const lines: string[] = [
    `Per-parcel heritage-listing breakdown (${data.length} parcel${data.length === 1 ? "" : "s"} with a detected listing):`,
    "",
  ];

  data.forEach((r, i) => {
    const cells: string[] = [];

    const note = r.heritage_status ? HERITAGE_STATUS_NOTE[r.heritage_status] : undefined;
    cells.push(`status: ${r.heritage_status ?? "—"}${note ? ` (${note})` : ""}`);

    if (r.site_count != null) cells.push(`entries: ${r.site_count}`);

    // pct_in_zone = share of the parcel inside the protected area (NUMERIC → string over the wire).
    // Null when only point/line-located entries matched — nothing areal to measure coverage against.
    if (r.pct_in_zone != null) {
      const pct = Number(r.pct_in_zone);
      if (Number.isFinite(pct)) cells.push(`${Math.round(pct)}% of the parcel in the protected area`);
    }

    lines.push(`${i + 1}. ${cells.join(" | ")}`);

    // Individual entries, one indented line each. Entries carry more fields than fit a single cell
    // (category, name, function, period, entry date) — sub-lines keep a multi-entry parcel readable.
    // entry_date may arrive as a full ISO timestamp — keep the date part only.
    if (Array.isArray(r.sites)) {
      for (const s of r.sites) {
        const detail: string[] = [s.category];
        if (s.name) detail.push(s.name);
        if (s.function) detail.push(`function: ${s.function}`);
        if (s.period) detail.push(`period: ${s.period}`);
        if (s.entry_date) detail.push(`entered: ${s.entry_date.split("T")[0]}`);
        lines.push(`   - ${detail.join(" | ")}`);
      }
    }
  });

  if (truncated) {
    lines.push("", "Showing the first 500 parcels (the transaction is linked to more).");
  }

  lines.push("", HERITAGE_DISCLAIMER);

  return lines.join("\n");
}

// ── Landslide-zone breakdown formatting (per-transaction, per-parcel) ───

// Interpretation guard shared by the breakdown and the parcel report: an intersection at map scale
// 1:10,000 means the parcel overlaps a mapped hazard area, NOT that the parcel itself is a landslide.
export const LANDSLIDE_OVERLAP_NOTE =
  "Note: based on official landslide-hazard maps (1:10,000 scale). An intersection means the parcel overlaps a mapped hazard area, not that the parcel itself is a landslide.";

export function formatLandslideBreakdown(res: LandslideBreakdownResponse): string {
  const { data, truncated } = res;
  // TWO-STATE: empty covers both "no linked parcel intersects a mapped zone" and "unknown/garbage id"
  // (REST returns 200 + [] for both). We NEVER assert "no landslide risk" — absence of mapped data is
  // not evidence of safety. One neutral message fits both without leaking which case it was.
  if (data.length === 0) {
    return "No mapped landslide-hazard zone intersects this transaction's parcels (or the id was not found). Absence of mapped data is not a guarantee of safety — it is never asserted as 'no risk'.";
  }

  const lines: string[] = [
    `Per-parcel landslide-zone breakdown (${data.length} parcel${data.length === 1 ? "" : "s"} intersecting a mapped landslide-hazard zone):`,
    "",
  ];

  data.forEach((r, i) => {
    const cells: string[] = [];

    const note = r.landslide_risk ? LANDSLIDE_RISK_NOTE[r.landslide_risk] : undefined;
    cells.push(`risk: ${r.landslide_risk ?? "—"}${note ? ` (${note})` : ""}`);

    // pct_in_zone = share of the parcel inside the mapped zones (NUMERIC → string over the wire).
    if (r.pct_in_zone != null) {
      const pct = Number(r.pct_in_zone);
      if (Number.isFinite(pct)) cells.push(`${Math.round(pct)}% of the parcel in mapped zones`);
    }

    // zones = bounded list of distinct mapped-hazard records for this parcel (two kinds exist, deduped
    // per kind + version date). source_version_date = the source-record version date, NOT a
    // survey/observation date — label it as such so the model never quotes it as "surveyed on".
    if (Array.isArray(r.zones) && r.zones.length > 0) {
      const labels = r.zones
        .map((z) => {
          if (!z.kind) return null;
          return z.source_version_date ? `${z.kind} (record version date: ${z.source_version_date})` : z.kind;
        })
        .filter((s): s is string => !!s);
      if (labels.length > 0) cells.push(`zones: ${labels.join("; ")}`);
    }

    lines.push(`${i + 1}. ${cells.join(" | ")}`);
  });

  if (truncated) {
    lines.push("", "Showing the first 500 parcels (the transaction is linked to more).");
  }

  lines.push("", LANDSLIDE_OVERLAP_NOTE);

  return lines.join("\n");
}

// What an EMPTY breakdown is allowed to say, by `coverage`. The distinction is the whole point: a settled
// negative ("there is no forest and no protected area here") is a claim about the world, and we may only
// make it when the plots were really checked. Before the reference data lands, an empty response means
// nothing at all — rendering it as a negative would put a fact we never established into a model's mouth.
const NATURE_EMPTY_MESSAGE: Record<"covered_no_data" | "not_covered" | "unknown", string> = {
  // Earned: the plots were evaluated and neither signal is present. Still hedged on the id, because an
  // unknown transaction id also yields an empty result and we cannot tell the two apart here.
  covered_no_data:
    "No forest within 2 km and no protected natural area overlaps this transaction's parcels (or the id was not found). An empty result is never a statement that building is allowed — this layer does not cover local zoning plans, planning-permission decisions or areas under designation.",
  // Not earned: nothing was checked. Say that, and say plainly what it does NOT mean.
  not_covered:
    "This layer holds no nature reference data for these parcels yet, so nothing was checked. That is NOT a finding that there is no forest nearby and no protected natural area here — it means the check could not be made. The credit for this call is refunded; try again later.",
  // A server that predates the coverage field: we cannot tell the two cases apart, so we assert neither.
  unknown:
    "No forest or protected-area signal was returned for this transaction's parcels. This response does not distinguish 'checked, nothing found' from 'not checked' (the id may also be unknown), so do not read it as a finding that there is no forest or protected area — and never as a statement that building is allowed.",
};

export function formatNatureBreakdown(res: NatureBreakdownResponse): string {
  const { data, truncated } = res;
  // A row exists ONLY on a signal (forest within 2 km OR an overlapping protected area). Empty is not one
  // situation but three, and `coverage` is what tells them apart (see the table above).
  if (data.length === 0) {
    const key = res.coverage === "covered_no_data" || res.coverage === "not_covered" ? res.coverage : "unknown";
    return NATURE_EMPTY_MESSAGE[key];
  }

  const lines: string[] = [
    `Per-parcel nature breakdown (${data.length} parcel${data.length === 1 ? "" : "s"} with a forest or protected-area signal):`,
    "",
  ];

  data.forEach((r, i) => {
    const cells: string[] = [];

    // Forest: distance in metres; 0 = the parcel overlaps forest (with an optional overlap share).
    const dist = r.forest_distance_m != null ? Number(r.forest_distance_m) : null;
    if (dist != null && Number.isFinite(dist)) {
      if (dist === 0) {
        const ov = r.forest_overlap_pct != null ? Number(r.forest_overlap_pct) : null;
        cells.push(`forest: overlaps the parcel${ov != null && Number.isFinite(ov) ? ` (${Math.round(ov)}% of area)` : ""}`);
      } else {
        cells.push(`forest: ${dist} m away`);
      }
    }

    // Protection: sharpest form, the build-restriction class + its meaning, overlap share, named areas.
    if (r.protection_rank != null) {
      const label = PROTECTION_RANK_LABEL[r.protection_rank] ?? `protection rank ${r.protection_rank}`;
      cells.push(`protection: ${label}`);
      if (r.building_restriction) {
        const note = BUILDING_RESTRICTION_NOTE[r.building_restriction];
        cells.push(`build restriction: ${r.building_restriction}${note ? ` (${note})` : ""}`);
      }
      if (r.protected_overlap_pct != null) {
        const p = Number(r.protected_overlap_pct);
        if (Number.isFinite(p)) cells.push(`${Math.round(p)}% of the parcel under protection`);
      }
      if (Array.isArray(r.protected_areas) && r.protected_areas.length > 0) {
        const labels = r.protected_areas.map((a) => a.name ?? a.form).filter((x): x is string => !!x);
        if (labels.length > 0) cells.push(`areas: ${labels.join("; ")}`);
      }
    }

    lines.push(`${i + 1}. ${cells.join(" | ")}`);
  });

  if (truncated) {
    lines.push("", "Showing the first 500 parcels (the transaction is linked to more).");
  }

  // Two legal guards: an empty result is not permission to build, and the restriction class
  // names the source of the limit (statute vs the establishing act), not the outcome of any specific case.
  lines.push(
    "",
    "Note: forest_distance_m is the nearest forest within 2 km (0 = the parcel overlaps forest). building_restriction names the SOURCE of the restriction (statute vs the act that established the area), not the outcome of any permitting case; an empty result is never a statement that building is allowed — this layer does not cover local zoning plans, planning-permission decisions or areas under designation. A buffer zone around a park or reserve IS reported, as form 'buffer_zone' at rank 6, and never as a statutory ban. Forest coverage is mainly publicly-managed land, so private forests may be incomplete.",
  );

  return lines.join("\n");
}

// ── Subsurface breakdown formatting (per-transaction, per-parcel) ───

// Mineral class → what it means for the parcel (distinction 1, the one that makes a "mining terrain" line
// meaningful: a gravel pit is not a coal mine). Neutral wording.
const MINERAL_CLASS_NOTE: Record<string, string> = {
  subsidence: "extraction with surface deformation — the actual mining-damage risk",
  surface: "open-pit working — mostly local impact (neighbourhood, noise)",
  fluid: "borehole extraction — usually no surface deformation, but a concession and zones still apply",
  other: "mineral not classified",
};

// Carries all three load-bearing distinctions in one closing note: (1) mining terrain = advisory signal,
// approximate location, verify with the mining-supervision authority; (2) a reservoir's extent alone is
// not a restriction; (3) absence is never 'safe'.
const SUBSURFACE_NOTE =
  "Note: a mining terrain is a legally defined zone of anticipated mining influence; its mapped location is approximate — an intersection is an advisory signal to verify with the competent mining-supervision authority (named per terrain as the oversight authority), not a legal determination. Some terrains with status 'active' carry a valid_until already in the past, because the register entry can lag behind the expiry of a concession. A groundwater reservoir's extent alone imposes NO restriction; a restriction would come only from an established protection zone, which is not published here. Absence of a match is never asserted as 'safe': the mining register covers concession areas, so historic or shallow workings may not appear, and an absent reservoir does not mean there is no groundwater beneath the parcel.";

// pct fields arrive as NUMERIC → string over the wire; round for display.
function subsurfacePct(v: number | string | null): number | null {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : null;
}

export function formatSubsurfaceBreakdown(res: SubsurfaceBreakdownResponse): string {
  const { data, truncated } = res;
  // TWO-STATE (distinction 3): empty covers both "no linked parcel overlaps either layer" and
  // "unknown/garbage id" (REST returns 200 + [] for both). One neutral message fits both, and it NEVER
  // asserts safety — the mining register covers concession areas, so historic workings may be absent.
  if (data.length === 0) {
    return "No mapped mining terrain or major groundwater reservoir overlaps this transaction's parcels (or the id was not found). Absence of mapped data is never asserted as 'safe' — the mining register covers concession areas, so historic or shallow workings may not appear.";
  }

  const lines: string[] = [
    `Per-parcel subsurface breakdown (${data.length} parcel${data.length === 1 ? "" : "s"} overlapping a mining terrain or a major groundwater reservoir):`,
    "",
  ];

  let n = 0;
  for (const r of data) {
    const cells: string[] = [];

    // Mining dimension. mineral_class (distinction 1) is spelled out — a "terrain" line without it is an
    // alarm with no content.
    if (r.mining_status) {
      const cls = r.mineral_class ?? null;
      const clsNote = cls ? MINERAL_CLASS_NOTE[cls] : undefined;
      const pct = subsurfacePct(r.mining_overlap_pct);
      cells.push(
        `mining terrain: ${r.mining_status}${cls ? `, ${cls}${clsNote ? ` (${clsNote})` : ""}` : ""}${pct != null ? `, ${pct}% of the parcel in the terrain` : ""}`,
      );
      if (Array.isArray(r.mining_terrains) && r.mining_terrains.length > 0) {
        const labels = r.mining_terrains
          .map((t) => {
            const parts: string[] = [];
            if (t.name) parts.push(t.name);
            if (t.oversight_authority) parts.push(`oversight: ${t.oversight_authority}`);
            if (t.valid_until) parts.push(`valid until ${t.valid_until}`);
            if (t.revoked_on) parts.push(`revoked ${t.revoked_on}`);
            return parts.length > 0 ? parts.join(", ") : null;
          })
          .filter((s): s is string => !!s);
        // Say only what the payload supports: the list reached its cap. Never "there are more" —
        // neither derivation keeps the pre-cap total, so that claim would be invented here.
        if (labels.length > 0) cells.push(`terrains: ${labels.join("; ")}${r.mining_terrains_capped ? " (list reached the 5-entry cap)" : ""}`);
      }
    }

    // Groundwater dimension. The extent-only caveat (distinction 2) rides on the line itself so it can
    // never be quoted as a restriction.
    if (r.groundwater_status) {
      const pct = subsurfacePct(r.groundwater_overlap_pct);
      cells.push(
        `groundwater reservoir: ${r.groundwater_status} (reservoir extent only — not a restriction)${pct != null ? `, ${pct}% of the parcel in the reservoir` : ""}`,
      );
      if (Array.isArray(r.groundwater_bodies) && r.groundwater_bodies.length > 0) {
        const labels = r.groundwater_bodies
          .map((b) => {
            const parts: string[] = [];
            if (b.number != null) parts.push(`no. ${b.number}`);
            if (b.name) parts.push(b.name);
            if (b.documented_year != null) parts.push(`documented ${b.documented_year}`);
            if (b.depth_from_m != null) parts.push(`from ${b.depth_from_m} m`);
            if (b.medium_type) parts.push(b.medium_type);
            return parts.length > 0 ? parts.join(", ") : null;
          })
          .filter((s): s is string => !!s);
        if (labels.length > 0) cells.push(`reservoirs: ${labels.join("; ")}${r.groundwater_bodies_capped ? " (list reached the 5-entry cap)" : ""}`);
      }
    }

    // Defense-in-depth: the API guarantees each row carries ≥1 dimension, but never emit a bare
    // "N." row if a future shape change ever produced a both-null row — skip it and keep numbering contiguous.
    if (cells.length === 0) continue;
    n += 1;
    lines.push(`${n}. ${cells.join(" | ")}`);
  }

  if (truncated) {
    lines.push("", "Showing the first 500 parcels (the transaction is linked to more).");
  }

  lines.push("", SUBSURFACE_NOTE);

  return lines.join("\n");
}
