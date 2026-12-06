import type {
  ValuationResponse, ValuationComparable, LandValuationResponse, LandValuationComparable,
} from "../api-client.js";
import { ECHO_MAX_CHARS, sanitizeInput } from "../sanitize-input.js";
import { formatPLN, formatArea, formatNumber, stringList, toNum } from "./shared.js";

// ── Valuation formatting (comparable-sales apartment estimate) ──────

// One comparable line. market_type / district appended only when present.
function valuationCompLine(c: ValuationComparable): string {
  const parts = [`${formatNumber(c.distance_m)} m`, c.transaction_date, formatArea(c.area_m2), `${formatPLN(c.price_per_m2)}/m²`];
  if (c.market_type) parts.push(c.market_type);
  if (c.district) parts.push(c.district);
  return `  - ${parts.join(" · ")}`;
}

// Descriptive cut-offs for naming a likely cause of a "low" band from fields already in the reply.
const LOW_CONFIDENCE_FEW_COMPS = 10;
const LOW_CONFIDENCE_FEW_EFFECTIVE_COMPS = 4;
const LOW_CONFIDENCE_WIDE_RADIUS_M = 1000;
const LOW_CONFIDENCE_WIDE_SPREAD = 0.35;

interface LowConfidenceSource {
  result: { estimated_value: number | null; value_range_likely?: { low: number | null; high: number | null } | null };
  inputs: { comps_total: number; radius_m: number | null };
  quality: { ess: number | null };
}

// Shared by the apartment and land valuations; says why the band is low and where it sits on the scale.
// The radius is named as a cause only where the 1000 m cut-off fits the search scale (apartments).
function lowConfidenceLines(r: LowConfidenceSource, opts: { radiusIsCause: boolean }): string[] {
  const { result: res, inputs, quality: q } = r;
  const reasons: string[] = [];
  const comps = toNum(inputs.comps_total);
  const effectiveComps = toNum(q.ess);
  if (comps != null && comps >= 0 && comps < LOW_CONFIDENCE_FEW_COMPS) {
    reasons.push(`only ${formatNumber(comps)} comparable sale${comps === 1 ? "" : "s"}`);
  } else if (effectiveComps != null && effectiveComps < LOW_CONFIDENCE_FEW_EFFECTIVE_COMPS) {
    reasons.push("the estimate rests on a handful of comparable sales");
  }
  if (opts.radiusIsCause && inputs.radius_m != null && inputs.radius_m > LOW_CONFIDENCE_WIDE_RADIUS_M) {
    reasons.push(`wide search radius (${formatNumber(inputs.radius_m)} m)`);
  }
  const value = toNum(res.estimated_value);
  const low = toNum(res.value_range_likely?.low);
  const high = toNum(res.value_range_likely?.high);
  if (value != null && value > 0 && low != null && high != null && (high - low) / value > LOW_CONFIDENCE_WIDE_SPREAD) {
    reasons.push(`comparable prices vary widely (likely range spans ${Math.round(((high - low) / value) * 100)}% of the estimate)`);
  }
  return [
    `Why low: ${reasons.length > 0 ? reasons.join("; ") : "comparables are few or their prices vary widely"}.`,
    "Confidence scale: high / medium / low.",
  ];
}

// Render a comparable-sales apartment valuation. The disclaimer text (q.note) is authored server-side
// and carried verbatim.
export function formatValuation(r: ValuationResponse): string {
  const { result: res, inputs, quality: q, segment } = r ?? ({} as ValuationResponse);
  const loc = r?.location;
  // Shape guard (defensive): a truncated or proxied response used to blow up here with a raw TypeError.
  // The server never emits such a body; this only makes the failure mode boring.
  if (!res || !inputs || !q || !segment || !loc) {
    return "Unexpected response from the Cenogram API — the valuation could not be rendered. Try again shortly.";
  }
  const where =
    loc.lat != null && loc.lng != null
      ? `near ${loc.lat}, ${loc.lng}`
      : loc.county_code
        ? `county ${loc.county_code}`
        : "the requested point";
  const lines: string[] = [`Apartment value estimate — ${formatArea(segment.area_m2)} ${where}`, ""];

  // no_data / not_covered → no estimate.
  if (res.estimated_value == null) {
    // lat/lng are always echoed for a point query, so a no_data with BOTH null means the parcelId itself
    // never resolved — say so instead of blaming the neighbourhood for having too few sales.
    const parcelUnresolved = q.coverage !== "not_covered" && loc.lat == null && loc.lng == null;
    lines.push(
      q.coverage === "not_covered"
        ? "No estimate: outside the covered property type (v1 covers apartments only)."
        : parcelUnresolved
          ? "No estimate: that parcel could not be resolved (unknown id, or no geometry on record). The credit is refunded — check the id, or address the apartment by lat/lng."
          : "No estimate: too few comparable transactions near this point (credit refunded). Try a point in a denser urban area.",
    );
    if (q.note) lines.push("", q.note);
    return lines.join("\n");
  }

  lines.push(`Estimated value: ${formatPLN(res.estimated_value)}${res.price_per_m2 != null ? ` (${formatPLN(res.price_per_m2)}/m²)` : ""}`);
  const likely = res.value_range_likely;
  const wide = res.value_range_wide;
  if (likely?.low != null && likely.high != null) lines.push(`Likely range: ${formatPLN(likely.low)} – ${formatPLN(likely.high)}`);
  if (wide?.low != null && wide.high != null) lines.push(`Wide range: ${formatPLN(wide.low)} – ${formatPLN(wide.high)}`);
  if (res.confidence_band) lines.push(`Confidence: ${res.confidence_band}${res.confidence != null ? ` (${res.confidence})` : ""}`);
  if (res.confidence_band === "low") lines.push(...lowConfidenceLines({ result: res, inputs, quality: q }, { radiusIsCause: true }));

  lines.push("");
  const radius = inputs.radius_m != null ? ` within ${formatNumber(inputs.radius_m)} m` : "";
  lines.push(`Based on ${formatNumber(inputs.comps_total)} comparable transaction${inputs.comps_total === 1 ? "" : "s"}${radius}, last ${inputs.window_months} months.`);
  if (q.as_of) lines.push(`Transaction data as of: ${q.as_of} (varies by county — publication lag)`);

  if (Array.isArray(inputs.comparables) && inputs.comparables.length > 0) {
    const shown = inputs.comparables.slice(0, 5);
    lines.push("", `Comparables (nearest ${shown.length}):`);
    for (const c of shown) lines.push(valuationCompLine(c));
  }

  if (q.note) lines.push("", q.note);
  return lines.join("\n");
}

// ── Land valuation formatting (comparable-sales undeveloped-land estimate) ──

// One land comparable line. Raw mpzp_designations tokens are shown verbatim (the label dictionary
// lives elsewhere); district appended only when present.
function landCompLine(c: LandValuationComparable): string {
  const parts = [`${formatNumber(c.distance_m)} m`, c.transaction_date, formatArea(c.area_m2), `${formatPLN(c.price_per_m2)}/m²`];
  if (Array.isArray(c.mpzp_designations) && c.mpzp_designations.length > 0) parts.push(c.mpzp_designations.join(", "));
  if (c.district) parts.push(c.district);
  return `  - ${parts.join(" · ")}`;
}

// Render a comparable-sales land valuation. Agricultural land leads with zł/ha (how farmland is
// priced), a building plot with zł/m². The disclaimer (q.note) is authored server-side, carried verbatim.
export function formatLandValuation(r: LandValuationResponse): string {
  const { result: res, inputs, quality: q, segment } = r ?? ({} as LandValuationResponse);
  const loc = r?.location;
  // Shape guard (defensive): a truncated or proxied body would otherwise throw a raw TypeError.
  if (!res || !inputs || !q || !segment || !loc) {
    return "Unexpected response from the Cenogram API — the land valuation could not be rendered. Try again shortly.";
  }
  const agricultural = segment.land_type === "agricultural";
  const where =
    loc.lat != null && loc.lng != null
      ? `near ${loc.lat}, ${loc.lng}`
      : loc.county_code
        ? `county ${loc.county_code}`
        : "the requested point";
  const kind = agricultural ? "Agricultural land" : "Building plot";
  const areaLabel = segment.area_m2 != null ? `${formatArea(segment.area_m2)} ` : "";
  const lines: string[] = [`${kind} value estimate — ${areaLabel}${where}`, ""];

  // locked → no estimate.
  if (r.locked) {
    lines.push("No estimate: this valuation needs a signed-in account or an API key. You were not charged.");
    if (q.note) lines.push("", q.note);
    return lines.join("\n");
  }

  // no_data → no estimate.
  if (res.estimated_value == null) {
    // lat/lng are echoed for a point query, so a no_data with BOTH null means the parcelId itself
    // never resolved — say so instead of blaming the neighbourhood for having too few sales.
    const parcelUnresolved = loc.lat == null && loc.lng == null;
    lines.push(
      parcelUnresolved
        ? "No estimate: that parcel could not be resolved (unknown id, or no geometry on record). The credit is refunded — check the id, or address the land by lat/lng with an area."
        : "No estimate: too few comparable transactions near this point, or the area could not be determined (credit refunded).",
    );
    if (q.note) lines.push("", q.note);
    return lines.join("\n");
  }

  // Lead with the unit that fits the segment; show the other in parentheses.
  const perHa = res.price_per_ha != null ? `${formatPLN(res.price_per_ha)}/ha` : null;
  const perM2 = res.price_per_m2 != null ? `${formatPLN(res.price_per_m2)}/m²` : null;
  const headlineUnit = agricultural ? perHa : perM2;
  const secondUnit = agricultural ? perM2 : perHa;
  const unitSuffix = headlineUnit ? ` (${headlineUnit}${secondUnit ? `, ${secondUnit}` : ""})` : "";
  lines.push(`Estimated value: ${formatPLN(res.estimated_value)}${unitSuffix}`);
  const likely = res.value_range_likely;
  const wide = res.value_range_wide;
  if (likely?.low != null && likely.high != null) lines.push(`Likely range: ${formatPLN(likely.low)} – ${formatPLN(likely.high)}`);
  if (wide?.low != null && wide.high != null) lines.push(`Wide range: ${formatPLN(wide.low)} – ${formatPLN(wide.high)}`);
  if (res.confidence_band) lines.push(`Confidence: ${res.confidence_band}${res.confidence != null ? ` (${res.confidence})` : ""}`);
  if (res.confidence_band === "low") lines.push(...lowConfidenceLines({ result: res, inputs, quality: q }, { radiusIsCause: false }));

  lines.push("");
  const radius = inputs.radius_m != null ? ` within ${formatNumber(inputs.radius_m)} m` : "";
  lines.push(`Based on ${formatNumber(inputs.comps_total)} comparable transaction${inputs.comps_total === 1 ? "" : "s"}${radius}, last ${inputs.window_months} months.`);
  if (q.as_of) lines.push(`Transaction data as of: ${q.as_of} (varies by county — publication lag)`);

  if (Array.isArray(inputs.comparables) && inputs.comparables.length > 0) {
    const shown = inputs.comparables.slice(0, 5);
    lines.push("", `Comparables (nearest ${shown.length}):`);
    for (const c of shown) lines.push(landCompLine(c));
  }

  if (q.note) lines.push("", q.note);
  return lines.join("\n");
}

// The inputs the API priced on, taken from the response: an unset rooms or market reads "any"/"all", not silence.
export function valuationAssumptionsNote(r: ValuationResponse): string {
  if (!r?.result || !r.inputs || !r.quality || !r.segment || !r.location) return "";
  const parts = [`area ${formatArea(r.segment.area_m2)}`, `rooms ${r.segment.rooms ?? "any"}`, `market ${r.segment.market_type ?? "all"}`];
  if (r.inputs.window_months != null) parts.push(`comparables window ${r.inputs.window_months} months`);
  return `\n\nAssumptions: ${parts.join(", ")}`;
}

// Same for land; a locked reply is a missing account, not missing data, so it gets no line.
export function landValuationAssumptionsNote(r: LandValuationResponse): string {
  if (!r?.result || !r.inputs || !r.quality || !r.segment || !r.location || r.locked) return "";
  const { land_type, area_m2, area_source } = r.segment;
  // The API echoes the caller's designation filter: sanitize so it cannot add lines or markup to the reply.
  const designation = stringList(r.segment.mpzp_designation).map((d) => sanitizeInput(d, ECHO_MAX_CHARS)).filter(Boolean);
  const area = area_m2 != null ? `${formatArea(area_m2)}${area_source ? ` (${area_source})` : ""}` : "n/a";
  const parts = [`land type ${land_type}`, `designation ${designation.length > 0 ? designation.join(",") : "any"}`, `area ${area}`];
  if (r.inputs.window_months != null) parts.push(`comparables window ${r.inputs.window_months} months`);
  return `\n\nAssumptions: ${parts.join(", ")}`;
}
