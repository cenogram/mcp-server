// get_area_report: API call, input pre-flight, error wording and text formatter for the deed-based area report.
// The report computes in the background: a cold area answers "pending" first and is fetched again by reportId.
// Kept apart from api-client.ts/formatters.ts so the tool stays self-contained.
import { ApiHttpError, ApiTimeoutError, fetchApiPost, type ApiResponse } from "./api-client.js";
import { formatNumber, formatPLN } from "./formatters.js";

// Longer than the default POST timeout: the first call for a new area can take longer.
export const AREA_REPORT_TIMEOUT_MS = 40_000;

// Mirror of the server's area cap; the circle form is checked here, a polygon is measured server-side.
export const AREA_REPORT_MAX_AREA_KM2 = 50;

// Figures under this many deeds or pairs are not published by the server; shown so the reader knows why a figure is missing.
const MIN_N = 10;

const REPORT_ID_RE = /^[0-9a-f]{32}$/;

export const AREA_REPORT_DISABLED_MESSAGE = "Area reports are not available right now. No tokens were charged; retry later.";

export interface AreaReportParams {
  polygon?: { type: "Polygon"; coordinates: number[][][] };
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
  reportId?: string;
}

export interface AreaReportPending {
  report_id: string;
  status: "pending";
  retry_after_seconds: number;
}

interface PriceStats {
  market: string;
  n: number;
  n_priced: number;
  median_price_per_m2: number | null;
  p25_price_per_m2: number | null;
  p75_price_per_m2: number | null;
}

interface PairStats {
  n: number;
  median_return_pct: number | null;
  median_real_return_pct: number | null;
  median_hold_days: number | null;
  share_below_purchase_pct: number | null;
  median_buy_price: number | null;
  median_sell_price: number | null;
  median_gain: number | null;
}

interface Colour {
  metric: string;
  state: string;
  direction: string;
  value_unit: string;
  area_value: number | null;
  reference_value: number | null;
  n_area: number | null;
  n_reference: number | null;
  delta: number | null;
  delta_unit: string;
  reason: string | null;
}

export interface AreaReportResponse {
  location: {
    area_km2: number | null;
    centroid: { latitude: number; longitude: number } | null;
    reference: { label: string; scope_code: string | null } | null;
  };
  headline: {
    median_return_pct: number | null;
    n: number | null;
    min_hold_days: number;
    mix_warning: string | null;
    unresolved_reason: string | null;
  } | null;
  // null when quality.coverage is insufficient_data
  blocks: {
    prices: {
      window: { from: string; to: string } | null;
      overall: (PriceStats & { median_price: number | null; median_area_m2: number | null })[];
      by_rooms: (PriceStats & { bucket: string })[];
      by_area_band: (PriceStats & { bucket: string })[];
    };
    resale: {
      min_hold_days: number;
      summary: PairStats;
      funnel: { acts_in_area: number | null; acts_on_repeat_units: number | null; acts_used: number | null } | null;
      by_hold_period: (PairStats & { band: string })[];
      by_area_band: (PairStats & { band: string })[];
    };
    fast_resale: {
      min_hold_days: number;
      max_hold_days: number;
      summary: PairStats;
      by_hold_period: (PairStats & { band: string })[];
      by_area_band: (PairStats & { band: string })[];
    };
  } | null;
  colours: Colour[];
  quality: { coverage: string; confidence: string; as_of: string | null; notes: string[] };
  report_id: string;
}

const given = (v: unknown) => v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");

/** Mirrors the API's 400s so a bad call costs nothing; null = send it. */
export function areaReportInputError(p: AreaReportParams): string | null {
  const circle = [p.latitude, p.longitude, p.radiusKm].filter((v) => v !== undefined).length;
  const hasArea = p.polygon !== undefined || circle > 0;
  if (given(p.reportId)) {
    if (hasArea) return "Send either reportId or an area (polygon or latitude+longitude+radiusKm), not both.";
    if (!REPORT_ID_RE.test(p.reportId as string)) {
      return "reportId must be the reportId from an earlier get_area_report answer (32 lowercase hex characters), unchanged.";
    }
    return null;
  }
  if (!hasArea) {
    return "Name the area: polygon (GeoJSON), or latitude+longitude+radiusKm, or the reportId of an earlier answer.";
  }
  if (p.polygon !== undefined && circle > 0) return "Send either polygon or latitude+longitude+radiusKm, not both.";
  if (p.polygon !== undefined) {
    const ring = p.polygon.coordinates[0] ?? [];
    if (p.polygon.coordinates.length > 1) return "A polygon with holes is not supported: send the outer ring only.";
    if (ring.length < 4) return "The polygon ring needs at least 4 coordinates (3 vertices and the closing point).";
    const [first, last] = [ring[0], ring[ring.length - 1]];
    if (first?.[0] !== last?.[0] || first?.[1] !== last?.[1]) return "The polygon ring must be closed: the first coordinate must equal the last.";
    return null;
  }
  if (circle < 3) return "A circle needs latitude, longitude and radiusKm together.";
  const r = p.radiusKm as number;
  if (Math.PI * r * r > AREA_REPORT_MAX_AREA_KM2) {
    return `The circle covers more than ${AREA_REPORT_MAX_AREA_KM2} km² (radiusKm up to about 3.9). Use a smaller radius.`;
  }
  return null;
}

export function getAreaReport(
  p: AreaReportParams,
  apiKey?: string,
): Promise<ApiResponse<AreaReportResponse | AreaReportPending>> {
  const body: Record<string, unknown> = {};
  if (given(p.reportId)) body.reportId = p.reportId;
  else if (p.polygon) body.polygon = p.polygon;
  else {
    body.latitude = p.latitude;
    body.longitude = p.longitude;
    body.radiusKm = p.radiusKm;
  }
  return fetchApiPost("/api/v1/area-reports", body, apiKey, AREA_REPORT_TIMEOUT_MS);
}

export function isAreaReportPending(data: AreaReportResponse | AreaReportPending): data is AreaReportPending {
  return (data as AreaReportPending).status === "pending" && typeof (data as AreaReportPending).report_id === "string";
}

export function isInsufficientData(r: AreaReportResponse): boolean {
  return r.quality?.coverage === "insufficient_data" || r.blocks == null;
}

// ── Answers that are not a report ────────────────────────────────────

export function formatAreaReportPending(p: AreaReportPending): string {
  const wait = Number.isFinite(p.retry_after_seconds) && p.retry_after_seconds > 0 ? ` in about ${Math.round(p.retry_after_seconds)} s` : " shortly";
  return [
    `The area report is still computing (reportId: ${p.report_id}).`,
    `Call get_area_report(reportId="${p.report_id}") again${wait}. Nothing is charged until the report is delivered.`,
  ].join("\n");
}

/** Wording for the API answers this tool recognises; null = not ours, the caller rethrows. */
export function areaReportErrorText(error: unknown): string | null {
  if (error instanceof ApiTimeoutError) {
    return "The request did not finish in time. The report may still be computing: call get_area_report again with the same area or its reportId in about 20 s. Nothing was charged.";
  }
  if (!(error instanceof ApiHttpError)) return null;
  const wait = error.retryAfterSeconds !== undefined ? ` in about ${error.retryAfterSeconds} s` : " shortly";
  if (error.status === 503 && error.mode === "area-report-api-disabled") return AREA_REPORT_DISABLED_MESSAGE;
  if (error.status === 429 && error.bodyCode === "area_report_in_progress") {
    const next = error.reportId
      ? `Fetch that one first: get_area_report(reportId="${error.reportId}")${wait}, then ask for this area.`
      : `Wait${wait}, then repeat the call.`;
    return `Another area report for this account is still computing, and only one can run at a time. ${next} Nothing was charged.`;
  }
  if ((error.status === 502 || error.status === 504) && error.bodyCode === "area_report_failed") {
    const again = error.reportId ? ` (reportId: ${error.reportId})` : "";
    return error.reason === "timeout"
      ? `The report for this area did not fit its time budget${again}. Try a smaller area. The same area can be retried${wait}. Nothing was charged.`
      : `The report for this area could not be computed${again}. Retry${wait}, or try a different area. Nothing was charged.`;
  }
  if (error.status === 504) {
    return `The report did not fit its time budget. Try a smaller area; the same area can be retried${wait}. Nothing was charged.`;
  }
  if (error.status === 402 && error.code !== "trial_expired") {
    return `${error.message}\nNothing was charged and no report was delivered. After topping up, repeat the same call.`;
  }
  return null;
}

/** A failed compute or a client timeout: logged as a failed call, unlike 402/429/503 (those are answers). */
export function isAreaReportFailure(error: unknown): boolean {
  return error instanceof ApiTimeoutError || (error instanceof ApiHttpError && (error.status === 502 || error.status === 504));
}

// ── Report text ──────────────────────────────────────────────────────

const round = (v: number): number => Math.round(v);
const signed = (v: number, unit: string, digits = 1): string => `${v > 0 ? "+" : ""}${v.toFixed(digits)}${unit}`;
const rooms = (bucket: string): string => (bucket === "unknown" ? "rooms unknown" : bucket === "1" ? "1 room" : `${bucket} rooms`);
const sizeLabel = (bucket: string): string => (bucket === "unknown" ? "size unknown" : `${bucket} m²`);

const HOLD_BANDS: Record<string, string> = {
  hold_180_365d: "180-365 days",
  hold_1_2y: "1-2 years",
  hold_2_5y: "2-5 years",
  hold_gt_5y: "over 5 years",
};

function holdLabel(band: string): string {
  const fast = /^flip_(\d+)_(\d+)d$/.exec(band);
  return HOLD_BANDS[band] ?? (fast ? `${fast[1]}-${fast[2]} days` : band);
}

const REASONS: Record<string, string> = {
  no_area_value: "no value for the area",
  area_below_min_n: "too few deeds in the area",
  no_reference: "no reference value",
  reference_below_min_n: "too few deeds in the reference",
  zero_reference: "the reference value is zero",
  reference_not_computed: "the reference values are still being prepared",
  not_computed: "not computed",
  unavailable: "unavailable",
};

function priceMedian(s: PriceStats): string {
  const n = s.n_priced !== s.n ? `n=${formatNumber(s.n_priced)} of ${formatNumber(s.n)}` : `n=${formatNumber(s.n_priced)}`;
  if (s.median_price_per_m2 == null) return `not published (${n}, under ${MIN_N} priced)`;
  return `${formatPLN(s.median_price_per_m2)}/m² (${n})`;
}

function overallLine(s: PriceStats & { median_price: number | null; median_area_m2: number | null }): string {
  const spread = s.p25_price_per_m2 != null && s.p75_price_per_m2 != null
    ? `, p25-p75 ${formatNumber(round(s.p25_price_per_m2))}-${formatNumber(round(s.p75_price_per_m2))}`
    : "";
  const typical = s.median_price != null && s.median_area_m2 != null
    ? `; typical deed ${formatPLN(s.median_price)} for ${formatNumber(round(s.median_area_m2))} m²`
    : "";
  return `  ${s.market}: ${priceMedian(s)}${spread}${typical}`;
}

function bucketLines(rows: (PriceStats & { bucket: string })[], label: (b: string) => string): string[] {
  const order: string[] = [];
  const byBucket = new Map<string, string[]>();
  for (const r of rows) {
    if (!byBucket.has(r.bucket)) {
      byBucket.set(r.bucket, []);
      order.push(r.bucket);
    }
    byBucket.get(r.bucket)?.push(`${r.market} ${priceMedian(r)}`);
  }
  return order.map((b) => `  ${label(b)}: ${(byBucket.get(b) ?? []).join("; ")}`);
}

function pairsText(p: PairStats, brief: boolean): string {
  if (p.median_return_pct == null) return `not published (n=${formatNumber(p.n)}, under ${MIN_N} pairs)`;
  const parts = [`n=${formatNumber(p.n)}`, `median return ${signed(p.median_return_pct, "%")}`];
  if (p.median_hold_days != null) parts.push(`median hold ${formatNumber(round(p.median_hold_days))} days`);
  if (brief) return parts.join(", ");
  if (p.median_real_return_pct != null) parts.splice(2, 0, `real (after inflation) ${signed(p.median_real_return_pct, "%")}`);
  if (p.share_below_purchase_pct != null) parts.push(`${round(p.share_below_purchase_pct)}% sold below the purchase price`);
  if (p.median_buy_price != null && p.median_sell_price != null) {
    const gain = p.median_gain != null ? `, gain ${formatPLN(p.median_gain)}` : "";
    parts.push(`median buy ${formatPLN(p.median_buy_price)} → sell ${formatPLN(p.median_sell_price)}${gain}`);
  }
  return parts.join(", ");
}

function bandLines(rows: (PairStats & { band: string })[], label: (b: string) => string): string[] {
  return rows.map((r) => `  ${label(r.band)}: ${pairsText(r, true)}`);
}

function colourValue(v: number | null, unit: string): string {
  if (v == null) return "n/a";
  return unit === "pln_per_m2" ? `${formatPLN(v)}/m²` : signed(v, "%");
}

const COLOUR_TITLES: Record<string, string> = {
  prices: "Prices (secondary market, median per m²)",
  resale: "Resale return",
  fast_resale: "Fast resale return",
};

function colourLine(c: Colour): string {
  const title = COLOUR_TITLES[c.metric] ?? c.metric;
  const rule = c.direction === "lower_better" ? "lower is better" : "higher is better";
  if (c.state === "no_data" || c.delta == null) {
    const why = c.reason ? (REASONS[c.reason] ?? c.reason) : "no data";
    return `  ${title}: not compared (${why}); area ${colourValue(c.area_value, c.value_unit)}, reference ${colourValue(c.reference_value, c.value_unit)}`;
  }
  const delta = c.delta_unit === "points" ? signed(c.delta, " points") : signed(c.delta, "%");
  const n = c.n_area != null && c.n_reference != null ? `; n ${formatNumber(c.n_area)} vs ${formatNumber(c.n_reference)}` : "";
  return `  ${title}: area ${colourValue(c.area_value, c.value_unit)} vs reference ${colourValue(c.reference_value, c.value_unit)} (${delta}) - ${c.state} (${rule})${n}`;
}

function areaHeading(r: AreaReportResponse): string {
  const loc = r.location;
  const size = loc.area_km2 != null ? `${loc.area_km2} km²` : "area";
  const where = loc.centroid ? ` around ${loc.centroid.latitude}, ${loc.centroid.longitude}` : "";
  return `${size}${where}`;
}

export function formatInsufficientAreaReport(r: AreaReportResponse): string {
  const ref = r.location.reference ? ` (it would be compared with ${r.location.reference.label})` : "";
  return [
    `Area report - ${areaHeading(r)}${ref}`,
    "Too few market-price apartment deeds in this area for any section of the report, so nothing was computed. No tokens were charged.",
    `Try a larger area (up to ${AREA_REPORT_MAX_AREA_KM2} km²) or another place; for individual deeds use search_transactions with the same area.`,
  ].join("\n");
}

export function formatAreaReport(r: AreaReportResponse): string {
  if (isInsufficientData(r) || !r.blocks) return formatInsufficientAreaReport(r);
  const { prices, resale, fast_resale: fast } = r.blocks;
  const ref = r.location.reference;
  const window = prices.window ? `last 24 months (${prices.window.from} to ${prices.window.to})` : "last 24 months";
  const h = r.headline;
  const headline = h && h.median_return_pct != null && h.n != null
    ? `Headline: apartments bought on the secondary market and resold after at least ${h.min_hold_days} days: median return ${signed(h.median_return_pct, "%")} on ${formatNumber(h.n)} pairs.`
    : `Headline: not published (${h?.unresolved_reason === "no_data" ? "no resale pairs" : `under ${MIN_N} resale pairs`}).`;

  const lines = [
    `Area report from notarial-deed prices - ${areaHeading(r)}`,
    `Assumptions: ${ref ? `compared with ${ref.label}${ref.scope_code ? ` (TERYT ${ref.scope_code})` : ""}; ` : ""}prices of the ${window}; resale pairs bought on the secondary market and held at least ${resale.min_hold_days} days (fast resale ${fast.min_hold_days}-${fast.max_hold_days} days); a figure under ${MIN_N} deeds or pairs is not published.`,
    `Coverage: ${r.quality.coverage} | Confidence: ${r.quality.confidence}${r.quality.as_of ? ` | Data up to ${r.quality.as_of}` : ""} | reportId: ${r.report_id}`,
    "",
    headline,
  ];
  if (h?.mix_warning) lines.push(`Note: ${h.mix_warning}.`);

  lines.push("", `Prices per m² (market-price apartment deeds; n = deeds with a price per m², "of N" = all deeds):`, ...prices.overall.map(overallLine));
  if (prices.by_rooms.length > 0) lines.push("By rooms:", ...bucketLines(prices.by_rooms, rooms));
  if (prices.by_area_band.length > 0) lines.push("By size:", ...bucketLines(prices.by_area_band, sizeLabel));

  lines.push("", `Resale pairs (same apartment, bought on the secondary market, resold after ${resale.min_hold_days}+ days): ${pairsText(resale.summary, false)}`);
  const f = resale.funnel;
  if (f && f.acts_in_area != null) {
    lines.push(`  Deeds in the area: ${formatNumber(f.acts_in_area)} → on repeated apartments: ${formatNumber(f.acts_on_repeat_units)} → deeds used in the result: ${formatNumber(f.acts_used)}`);
  }
  if (resale.by_hold_period.length > 0) lines.push("By hold period:", ...bandLines(resale.by_hold_period, holdLabel));
  if (resale.by_area_band.length > 0) lines.push("By size:", ...bandLines(resale.by_area_band, sizeLabel));

  lines.push("", `Fast resale (held ${fast.min_hold_days}-${fast.max_hold_days} days): ${pairsText(fast.summary, false)}`);
  if (fast.by_area_band.length > 0) lines.push("By size:", ...bandLines(fast.by_area_band, sizeLabel));

  if (r.colours.length > 0) {
    lines.push("", `Area vs ${ref ? ref.label : "the reference"}:`, ...r.colours.map(colourLine));
  }
  if (r.quality.notes.length > 0) lines.push("", "Notes:", ...r.quality.notes.map((n) => `  - ${n}`));
  return lines.join("\n");
}
