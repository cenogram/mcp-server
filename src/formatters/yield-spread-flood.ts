import type {
  RentalYieldResponse, RentalYieldLocationsResponse, PriceSpreadResponse, PriceSpreadLocationsResponse,
  PriceSpreadSpatialResponse, RentalYieldSpatialResponse, SpatialAreaLocation, SpatialTxInput,
  SpatialQuality, FloodRiskResponse, FloodRiskLocationsResponse, Percentiles, TxWindow, LocationRef,
} from "../api-client.js";
import { formatPLN, formatNumber, formatPLNExact } from "./shared.js";
import { requireShape } from "../response-shape.js";

// Area-bucket suffix for headers ("(40-50 m2)"); empty for 'all'/missing.
function areaBucketSuffix(bucket: string | null | undefined): string {
  return bucket && bucket !== "all" ? ` (${bucket} m2)` : "";
}

// Trailing transaction window as a readable suffix, or "" when either bound is missing.
function windowSuffix(w: TxWindow): string {
  return w.from && w.to ? ` (${w.from} to ${w.to})` : "";
}

// Active-offer snapshot as a readable suffix (a point in time, not a window), or "" when missing.
function offerDateSuffix(date: string | null): string {
  return date ? ` (as of ${date})` : "";
}

// One-line percentile ladder, or null when the side has no data (suppressed/missing).
function formatPercentileLadder(p: Percentiles): string | null {
  if ([p.p10, p.p25, p.p50, p.p75, p.p90].every((v) => v == null)) return null;
  const f = (v: number | null) => (v == null ? "—" : formatPLN(v));
  return `p10 ${f(p.p10)} · p25 ${f(p.p25)} · p50 ${f(p.p50)} · p75 ${f(p.p75)} · p90 ${f(p.p90)} /m2`;
}

// Distribution block lines (empty array when neither side has data). Each endpoint passes its own
// asking-side ladder (rent-monthly for yield, sale for spread) + the shared transaction ladder.
function distributionLines(asking: Percentiles, tx: Percentiles): string[] {
  const ask = formatPercentileLadder(asking);
  const txLadder = formatPercentileLadder(tx);
  if (!ask && !txLadder) return [];
  const out = ["", "Distribution (price per m2):"];
  if (ask) out.push(`  Asking: ${ask}`);
  if (txLadder) out.push(`  Transaction: ${txLadder}`);
  return out;
}

// ── Rental yield formatting ────────────────────────────────────────

// Version-agnostic substring (no /api prefix) so the backend discovery note is stripped whether it
// arrives as /api/... (legacy) or /api/v1/... (post-migration) — the formatter re-renders it itself.
const RENTAL_YIELD_LOCATIONS_PATH = "rental-yield/locations";

// A county-level answer for a gmina carries the API's note naming it; matched on its two fixed phrases.
const GMINA_ANSWER_NOTE_RE = /^(.+?) is a gmina \([\d, ]+\);.* answered for county (\d{4}) \(.+\)$/;

// The shape check only proves `notes` is an array; a non-string element must not crash string matching.
function stringNotes(q: { notes: unknown[] }): string[] {
  return q.notes.filter((n): n is string => typeof n === "string");
}

// Heading of a yield/spread answer; a gmina request shows which gmina it was and the county that answered.
function yieldSpreadHeading(title: string, r: { location: LocationRef; segment: { area_bucket: string | null }; quality: { notes: string[] } }): string {
  let where = r.location.name;
  for (const note of stringNotes(r.quality)) {
    const m = GMINA_ANSWER_NOTE_RE.exec(note);
    if (m) {
      where += ` (county ${m[2]}; ${m[1]} is a gmina, answered at county level)`;
      break;
    }
  }
  return `${title} — ${where}${areaBucketSuffix(r.segment.area_bucket)}`;
}

// "No ... data for county sandomierski (2609)": level and code, so a county figure is not read as a gmina's.
function noDataLine(text: string, loc: LocationRef): string {
  const kind = ["county", "city", "district"].includes(loc.location_type) ? `${loc.location_type} ` : "";
  return `${text} for ${kind}${loc.name}${loc.teryt ? ` (${loc.teryt})` : ""}`;
}

export function formatRentalYield(r: RentalYieldResponse): string {
  requireShape(r, [
    ["location", "object"], ["location.name", "string"], ["segment", "object"], ["segment.market_type", "string"],
    ["result", "object"], ["inputs", "object"], ["inputs.rent", "object"], ["inputs.transaction", "object"],
    ["inputs.transaction.window", "object"], ["distribution", "object"],
    ["distribution.asking_rent_monthly_per_m2", "object"], ["distribution.transaction_price_per_m2", "object"],
    ["quality", "object"], ["quality.coverage", "string"], ["quality.notes", "array"],
  ]);
  const { rent, transaction: tx } = r.inputs;
  const q = r.quality;
  const lines: string[] = [yieldSpreadHeading("Gross rental yield", r), ""];

  // The API note naming the area carries a REST path and is dropped below, so state the area here.
  if (q.coverage === "no_rental_data") lines.push(noDataLine("No asking-rent data", r.location));
  lines.push(
    r.result.gross_yield_pct != null
      ? `Gross yield: ${r.result.gross_yield_pct}% per year`
      : `Gross yield: N/A (coverage: ${q.coverage})`,
  );

  lines.push("");
  lines.push("Calculation (gross, top-line — no vacancy/management/tax/maintenance):");
  lines.push(
    rent.median_monthly_asking_per_m2 != null && rent.annualized_per_m2 != null
      ? `  Annualized rent: ${formatPLNExact(rent.median_monthly_asking_per_m2)}/m²/mo × 12 = ${formatPLN(rent.annualized_per_m2)}/m²/yr`
      : "  Annualized rent: N/A",
  );
  lines.push(
    tx.median_price_per_m2 != null
      ? `  Median transaction price: ${formatPLN(tx.median_price_per_m2)}/m² (${r.segment.market_type} market)`
      : `  Median transaction price: N/A (${r.segment.market_type} market)`,
  );
  lines.push("  (market median — fractional shares, non-market deeds and deeds whose price also covers other property and cannot be split off excluded)");

  lines.push("");
  const rentN = rent.sample_n != null
    ? `${formatNumber(rent.sample_n)} rent offer${rent.sample_n === 1 ? "" : "s"}${offerDateSuffix(rent.snapshot_date)}`
    : "no rent data";
  const txN = tx.sample_n != null
    ? `${formatNumber(tx.sample_n)} transaction${tx.sample_n === 1 ? "" : "s"}${windowSuffix(tx.window)}`
    : "no transaction data";
  lines.push(`Samples: ${rentN}, ${txN}`);
  lines.push(`Coverage: ${q.coverage} | Confidence: ${q.confidence}${q.stale ? " | transaction data lags publication" : ""}`);
  if (q.as_of) lines.push(`Transaction data as of: ${q.as_of}`);

  lines.push(...distributionLines(r.distribution.asking_rent_monthly_per_m2, r.distribution.transaction_price_per_m2));

  // Skip the REST-flavored discovery note (it names the HTTP path) — MCP surfaces the same
  // cross-link as a tool tip below, so an LLM gets the tool name, not a URL it can't call.
  const visibleNotes = stringNotes(q).filter((n) => !n.includes(RENTAL_YIELD_LOCATIONS_PATH));
  if (visibleNotes.length > 0) {
    lines.push("", "Notes:");
    for (const n of visibleNotes) lines.push(`  - ${n}`);
  }

  // Discovery cross-link: county resolved but there is no rent coverage → point the LLM
  // at the catalog TOOL so it stops guessing which cities are covered. Reacts to coverage, not to
  // the REST note string (decoupled).
  if (q.coverage === "no_rental_data") {
    lines.push("", "Tip: call list_coverage(metric=\"rental_yield\") to see which cities have rental-yield coverage.");
  }

  return lines.join("\n");
}

// Discovery catalog formatter. Entries arrive pre-sorted (rent_sample_n desc) from the API.
export function formatRentalYieldLocations(r: RentalYieldLocationsResponse, sampleNote?: string): string {
  const { data, meta } = r;
  if (data.length === 0) {
    return "No rental-yield-covered locations match.";
  }
  const dateSuffix = meta.snapshot_date ? `, data from ${meta.snapshot_date}` : "";
  const lines: string[] = [
    `Rental-yield coverage — ${meta.total} location${meta.total === 1 ? "" : "s"}${dateSuffix}`,
    ...(sampleNote ? [sampleNote] : []),
    "",
  ];
  for (const loc of data) {
    lines.push(
      `- ${loc.location} (teryt ${loc.county_code}, ${loc.voivodeship}, ${loc.type}) — n=${formatNumber(loc.rent_sample_n)}, ${loc.confidence} confidence`,
    );
  }
  return lines.join("\n");
}

// ── Price spread formatting ─────────────────────────────

// Version-agnostic substring (no /api prefix) — strips the backend note for both /api/ and /api/v1/.
const PRICE_SPREAD_LOCATIONS_PATH = "price-spread/locations";

export function formatPriceSpread(r: PriceSpreadResponse): string {
  requireShape(r, [
    ["location", "object"], ["location.name", "string"], ["segment", "object"], ["segment.market_type", "string"],
    ["result", "object"], ["inputs", "object"], ["inputs.asking", "object"], ["inputs.transaction", "object"],
    ["inputs.transaction.window", "object"], ["distribution", "object"],
    ["distribution.asking_sale_per_m2", "object"], ["distribution.transaction_price_per_m2", "object"],
    ["quality", "object"], ["quality.coverage", "string"], ["quality.notes", "array"],
  ]);
  const { asking, transaction: tx } = r.inputs;
  const q = r.quality;
  const spread = r.result.spread_pct;
  const lines: string[] = [yieldSpreadHeading("Asking-vs-transaction price spread", r), ""];

  // The API note naming the area carries a REST path and is dropped below, so state the area here.
  if (q.coverage === "no_asking_data") lines.push(noDataLine("No asking-offer data", r.location));
  lines.push(
    spread != null
      ? `Spread: ${spread > 0 ? "+" : ""}${spread}% (asking ${spread >= 0 ? "above" : "below"} transaction)`
      : `Spread: N/A (coverage: ${q.coverage})`,
  );

  lines.push("");
  lines.push("Calculation ((asking − transaction) / transaction × 100):");
  lines.push(
    asking.median_price_per_m2 != null
      ? `  Median asking price: ${formatPLN(asking.median_price_per_m2)}/m² (apartments for sale)`
      : "  Median asking price: N/A",
  );
  lines.push(
    tx.median_price_per_m2 != null
      ? `  Median transaction price: ${formatPLN(tx.median_price_per_m2)}/m² (${r.segment.market_type} market)`
      : `  Median transaction price: N/A (${r.segment.market_type} market)`,
  );
  lines.push("  (market median — fractional shares, non-market deeds and deeds whose price also covers other property and cannot be split off excluded)");

  lines.push("");
  const askN = asking.sample_n != null
    ? `${formatNumber(asking.sample_n)} sale offer${asking.sample_n === 1 ? "" : "s"}${offerDateSuffix(asking.snapshot_date)}`
    : "no asking data";
  const txN = tx.sample_n != null
    ? `${formatNumber(tx.sample_n)} transaction${tx.sample_n === 1 ? "" : "s"}${windowSuffix(tx.window)}`
    : "no transaction data";
  lines.push(`Samples: ${askN}, ${txN}`);
  lines.push(`Coverage: ${q.coverage} | Confidence: ${q.confidence}${q.stale ? " | transaction data lags publication" : ""}`);
  if (q.as_of) lines.push(`Transaction data as of: ${q.as_of}`);

  lines.push(...distributionLines(r.distribution.asking_sale_per_m2, r.distribution.transaction_price_per_m2));

  // Drop the REST-flavored discovery note (names the HTTP path) — the tool tip below gives the LLM
  // the tool name instead of a URL it can't call.
  const visibleNotes = stringNotes(q).filter((n) => !n.includes(PRICE_SPREAD_LOCATIONS_PATH));
  if (visibleNotes.length > 0) {
    lines.push("", "Notes:");
    for (const n of visibleNotes) lines.push(`  - ${n}`);
  }

  // Discovery cross-link: county resolved but there is no sale coverage → point at the catalog TOOL.
  if (q.coverage === "no_asking_data") {
    lines.push("", "Tip: call list_coverage(metric=\"price_spread\") to see which cities have asking-price coverage.");
  }

  return lines.join("\n");
}

// ── Spread / yield for a drawn area ───────────────────────────────

// Echoes what an area lookup assumed (area, segment, windows, threshold), so the answer reads on its own.
function areaHeader(loc: SpatialAreaLocation, bucket: string, market = "secondary"): string[] {
  const band = bucket && bucket !== "all" ? `, ${bucket} m²` : "";
  return [
    `Area: ${loc.area_km2} km² around ${loc.centroid.latitude}, ${loc.centroid.longitude}`,
    `Segment: ${market === "primary" ? "primary" : "secondary"}-market apartments${band}`,
  ];
}

function spanText(start: string | null, end: string | null): string {
  return start && end ? `${start} to ${end}` : "no window";
}

function areaTxLine(tx: SpatialTxInput): string {
  const median = tx.median_ppsqm != null ? `${formatPLN(tx.median_ppsqm)}/m²` : "N/A";
  return `  Median transaction price: ${median} (${formatNumber(tx.sample_n)} RCN deeds, ${spanText(tx.window_start, tx.window_end)})`;
}

function areaFooter(q: SpatialQuality): string[] {
  const lines = [
    "Threshold: at least 10 offers and 10 transactions (lookups by location code use 5, so results are not interchangeable).",
    `Coverage: ${q.coverage} | Confidence: ${q.confidence}${q.stale ? " | transaction data lags publication" : ""}`,
  ];
  if (q.suppressed_reason) lines.push(`Not computed: ${q.suppressed_reason}. No result = credits refunded.`);
  const notes = stringNotes(q);
  if (notes.length > 0) {
    lines.push("", "Notes:");
    for (const n of notes) lines.push(`  - ${n}`);
  }
  return lines;
}

export function formatPriceSpreadArea(r: PriceSpreadSpatialResponse): string {
  const { offers, transactions: tx } = r.inputs;
  const spread = r.result.spread_pct;
  const askMedian = offers.median_ppsqm != null ? `${formatPLN(offers.median_ppsqm)}/m²` : "N/A";
  const askN = offers.sample_n != null ? `${formatNumber(offers.sample_n)} sale offers` : "no offer data";
  const lines = [
    "Asking-vs-transaction price spread — drawn area",
    ...areaHeader(r.location, r.segment.area_bucket, r.segment.market_type),
    "",
    spread != null
      ? `Spread: ${spread > 0 ? "+" : ""}${spread}% (asking ${spread >= 0 ? "above" : "below"} transaction)`
      : "Spread: N/A",
    "",
    "Calculation ((asking − transaction) / transaction × 100):",
    `  Median asking price: ${askMedian} (${askN} listed ${spanText(offers.window_start, offers.window_end)})`,
    areaTxLine(tx),
    ...distributionLines(r.distribution.asking_sale_per_m2, r.distribution.transaction_price_per_m2),
    "",
    ...areaFooter(r.quality),
  ];
  return lines.join("\n");
}

export function formatRentalYieldArea(r: RentalYieldSpatialResponse): string {
  const { rent, transactions: tx } = r.inputs;
  const y = r.result.gross_yield_pct;
  const rentMedian = rent.median_ppsqm_monthly != null ? `${formatPLNExact(rent.median_ppsqm_monthly)}/m²/mo` : "N/A";
  const rentN = rent.sample_n != null ? `${formatNumber(rent.sample_n)} rent offers` : "no rent data";
  const lines = [
    "Gross rental yield — drawn area",
    ...areaHeader(r.location, r.segment.area_bucket),
    "",
    y != null ? `Gross yield: ${y}% per year` : "Gross yield: N/A",
    "",
    "Calculation (gross, top-line — no vacancy/management/tax/maintenance):",
    `  Median asking rent: ${rentMedian} (${rentN} active on ${rent.as_of})`,
    areaTxLine(tx),
    ...distributionLines(r.distribution.asking_rent_monthly_per_m2, r.distribution.transaction_price_per_m2),
    "",
    ...areaFooter(r.quality),
  ];
  return lines.join("\n");
}

export function formatPriceSpreadLocations(r: PriceSpreadLocationsResponse, sampleNote?: string): string {
  const { data, meta } = r;
  if (data.length === 0) {
    return "No price-spread-covered locations match.";
  }
  const dateSuffix = meta.snapshot_date ? `, data from ${meta.snapshot_date}` : "";
  const lines: string[] = [
    `Price-spread coverage — ${meta.total} location${meta.total === 1 ? "" : "s"}${dateSuffix}`,
    ...(sampleNote ? [sampleNote] : []),
    "",
  ];
  for (const loc of data) {
    lines.push(
      `- ${loc.location} (teryt ${loc.county_code}, ${loc.voivodeship}, ${loc.type}) — n=${formatNumber(loc.asking_sample_n)}, ${loc.confidence} confidence`,
    );
  }
  return lines.join("\n");
}

// ── Flood-risk formatting ───────────────────────────────

// Version-agnostic substring (no /api prefix) — strips the backend discovery note for /api/ and /api/v1/.
const FLOOD_RISK_LOCATIONS_PATH = "flood-risk/locations";

export function formatFloodRisk(r: FloodRiskResponse): string {
  requireShape(r, [
    ["location", "object"], ["location.name", "string"], ["result", "object"], ["result.by_severity", "object"],
    ["inputs", "object"], ["quality", "object"], ["quality.coverage", "string"], ["quality.notes", "array"],
  ]);
  const q = r.quality;
  const sev = r.result.by_severity;
  const lines: string[] = [`Flood-hazard exposure — ${r.location.name}`, ""];

  lines.push(
    r.result.flood_share_pct != null
      ? `Share in a mapped flood-hazard zone: ${r.result.flood_share_pct}% of assessed transactions`
      : `Share: N/A (coverage: ${q.coverage})`,
  );

  // Severity breakdown only when not suppressed (all null → skip the block).
  if (sev.low != null || sev.medium != null || sev.high != null) {
    lines.push("");
    lines.push("Transactions by severity (return period):");
    lines.push(`  High (~1-in-10-year): ${formatNumber(sev.high ?? 0)}`);
    lines.push(`  Medium (~1-in-100-year): ${formatNumber(sev.medium ?? 0)}`);
    lines.push(`  Low (~1-in-500-year): ${formatNumber(sev.low ?? 0)}`);
  }

  lines.push("");
  lines.push(
    `Assessed transactions: ${r.inputs.assessed_sample_n != null ? formatNumber(r.inputs.assessed_sample_n) : "N/A"} (all-time)`,
  );
  lines.push(`Coverage: ${q.coverage} | Confidence: ${q.confidence}${q.stale ? " | transaction data lags publication" : ""}`);
  if (q.as_of) lines.push(`Transaction data as of: ${q.as_of}`);

  // Drop the REST-flavored discovery note (names the HTTP path); the tool tip below carries the same
  // cross-link as a tool name an LLM can call.
  const visibleNotes = stringNotes(q).filter((n) => !n.includes(FLOOD_RISK_LOCATIONS_PATH));
  if (visibleNotes.length > 0) {
    lines.push("", "Notes:");
    for (const n of visibleNotes) lines.push(`  - ${n}`);
  }

  return lines.join("\n");
}

// Discovery catalog formatter. Entries arrive pre-sorted (assessed_sample_n desc) from the API.
export function formatFloodRiskLocations(r: FloodRiskLocationsResponse, sampleNote?: string): string {
  requireShape(r, [["data", "array"], ["meta", "object"]]);
  const { data, meta } = r;
  if (data.length === 0) {
    return "No flood-risk-covered locations match.";
  }
  const dateSuffix = meta.snapshot_date ? `, data from ${meta.snapshot_date}` : "";
  const lines: string[] = [
    `Flood-risk coverage — ${meta.total} location${meta.total === 1 ? "" : "s"}${dateSuffix}`,
    ...(sampleNote ? [sampleNote] : []),
    "",
  ];
  for (const loc of data) {
    lines.push(
      `- ${loc.location} (teryt ${loc.county_code}, ${loc.voivodeship}, ${loc.type}) — n=${formatNumber(loc.assessed_sample_n)}, ${loc.confidence} confidence`,
    );
  }
  return lines.join("\n");
}

export type CoverageMetric = "rental_yield" | "price_spread" | "flood_risk";

// `n` counts a different sample in each catalog, so the shared tool names it under the title.
export const COVERAGE_SAMPLE_NOTES: Record<CoverageMetric, string> = {
  rental_yield: "n = rent offers in the latest snapshot. Pass a location or teryt to get_rental_yield.",
  price_spread: "n = sale offers in the latest snapshot. Pass a location or teryt to get_price_spread.",
  flood_risk: "n = transactions with a completed flood assessment in the county. Pass a location or teryt to get_flood_risk.",
};
