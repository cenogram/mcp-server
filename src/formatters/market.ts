import type { StatsResponse, PricePerM2Row, HistogramBin } from "../api-client.js";
import { ECHO_MAX_CHARS, sanitizeInput } from "../sanitize-input.js";
import { PROPERTY_TYPES, MARKET_TYPES } from "../mappings.js";
import { MARKET_CAVEAT, MARKET_CAVEAT_PER_M2, formatPLN, formatNumber, isoDay, dataDateLine, sampleSuffix } from "./shared.js";

// ── Stats formatting ────────────────────────────────────────────────

export function formatMarketOverview(stats: StatsResponse): string {
  const lines: string[] = [];
  lines.push("Polish Real Estate Transaction Database \u2014 Cenogram.pl\n");
  lines.push(`Total transactions: ${formatNumber(stats.counts.transactions)}`);
  lines.push(`Data range: ${stats.dateRange.min_date} \u2013 ${stats.dateRange.max_date}`);
  const asOf = dataDateLine(stats.dateRange.max_date);
  if (asOf) lines.push(asOf);
  lines.push("");

  lines.push("By property type:");
  for (const item of stats.byPropertyType) {
    const pct = stats.counts.transactions > 0
      ? ((item.total / stats.counts.transactions) * 100).toFixed(1)
      : "0";
    lines.push(`  - ${PROPERTY_TYPES[item.type] || item.label}: ${formatNumber(item.total)} (${pct}%)`);
  }

  lines.push("\nBy market type:");
  for (const item of stats.byMarketType) {
    const pct = stats.counts.transactions > 0
      ? ((item.total / stats.counts.transactions) * 100).toFixed(1)
      : "0";
    lines.push(`  - ${MARKET_TYPES[item.type] || item.label}: ${formatNumber(item.total)} (${pct}%)`);
  }

  lines.push(`\nPrice statistics:`);
  const priceN = sampleSuffix(stats.prices.total, undefined);
  lines.push(`  Average: ${formatPLN(stats.prices.avg_price)} | Median: ${formatPLN(stats.prices.median_price)}${priceN}`);

  if (stats.byDistrict.length > 0) {
    lines.push(`\nTop 10 locations by transaction count:`);
    const top = stats.byDistrict.slice(0, 10);
    top.forEach((d, i) => {
      lines.push(`  ${i + 1}. ${d.district} \u2014 ${formatNumber(d.transaction_count)} transactions`);
    });
  }

  lines.push(`\n${MARKET_CAVEAT}`);

  return lines.join("\n");
}

// Window the medians were computed over; bounds are the REQUESTED ones (YYYY-MM-DD).
export interface PriceStatsPeriod {
  kind: "last_24_months" | "full_history" | "custom";
  dateFrom?: string;
  dateTo?: string;
  // dateTo also defaults to today, so this says whether the caller asked for an end date.
  callerDateTo?: boolean;
}

const PERIOD_LABELS: Record<PriceStatsPeriod["kind"], string> = {
  last_24_months: "last 24 months",
  full_history: "full history",
  custom: "custom range",
};

function describePeriod(rows: PricePerM2Row[], period: PriceStatsPeriod): string {
  // Unbounded side: fall back to the actual span the API reports (absent on an older API).
  const mins = rows.map((r) => r.min_date).filter((d): d is string => !!d).sort();
  const maxs = rows.map((r) => r.max_date).filter((d): d is string => !!d).sort();
  const from = period.dateFrom ?? mins[0];
  const to = period.dateTo ?? maxs[maxs.length - 1];
  const range = from && to ? `${from} to ${to}` : to ? `up to ${to}` : from ? `from ${from}` : "all available dates";
  return `${range} (${PERIOD_LABELS[period.kind]})`;
}

// Days of the dated entries, oldest first.
function sortedDays(values: unknown[]): string[] {
  return values.map(isoDay).filter((d): d is string => d !== null).sort();
}

// Newest transaction behind the shown rows; a spread is named so a lagging location is not hidden by a fresh one.
function rowsDateLine(rows: PricePerM2Row[], endDateRequested: boolean): string | null {
  const days = sortedDays(rows.map((r) => r.max_date));
  const oldest = days[0];
  const newest = days[days.length - 1];
  const note = oldest !== newest ? `varies by location; oldest: ${oldest}` : undefined;
  return dataDateLine(newest, { endDateRequested, note });
}

export function formatPriceStats(
  rows: PricePerM2Row[],
  location?: string,
  period?: PriceStatsPeriod,
  teryt?: string,
): string {
  const shownLocation = sanitizeInput(location ?? "", ECHO_MAX_CHARS);
  const shownTeryt = sanitizeInput(teryt ?? "", ECHO_MAX_CHARS);
  if (rows.length === 0) {
    // A teryt is validated by the API (unknown → error), so an empty answer means no samples, not a bad name.
    const notFound = teryt
      ? `No price statistics found for TERYT ${shownTeryt}: the code is valid, but it has no apartment price samples in this period. Note: this endpoint only covers residential units (apartments).`
      : location
        ? `No price statistics found for "${shownLocation}". Note: this endpoint only covers residential units (apartments), and matches on name only.`
        : "No price statistics available.";
    const verify = !teryt && location
      ? " Call list_locations(search=...) to confirm the name is a valid RCN district (rcn_district)."
      : "";
    if (!period) return notFound + verify;
    const hint = period.kind === "full_history"
      ? ""
      : period.kind === "custom"
        ? " A narrower range can leave a small place empty - widen or drop dateFrom/dateTo."
        : ' A shorter period can leave a small place empty - try period="all" for full history.';
    // Period line first: the period is the likelier cause of an empty result than the name.
    return `${notFound}\nRequested period: ${describePeriod(rows, period)}.${hint}${verify ? `\n${verify.trim()}` : ""}`;
  }

  const header = teryt
    ? `Price statistics for TERYT ${shownTeryt} (residential units only):\n`
    : location
      ? `Price statistics for "${shownLocation}" (residential units only):\n`
      : "Price statistics by location (residential units only):\n";
  const periodLine = period ? `Period: ${describePeriod(rows, period)}\n` : "";

  const lines: string[] = [header + periodLine];

  // Sort by median descending
  const sorted = [...rows].sort((a, b) => b.median_price_m2 - a.median_price_m2);
  const shown = sorted.slice(0, 30);

  lines.push("Location | Median PLN/m\u00B2 | Avg PLN/m\u00B2 | Transactions");
  lines.push("-".repeat(65));

  for (const r of shown) {
    lines.push(
      `${r.district} | ${formatPLN(r.median_price_m2)} | ${formatPLN(r.avg_price_m2)} | ${formatNumber(r.count)}${sampleSuffix(undefined, r.low_sample)}`,
    );
  }

  if (sorted.length > 30) {
    lines.push(`\n...and ${sorted.length - 30} more locations.`);
  }

  const asOf = rowsDateLine(shown, period?.callerDateTo === true);
  if (asOf) lines.push(`\n${asOf}`);

  lines.push(`\n${MARKET_CAVEAT_PER_M2}`);

  return lines.join("\n");
}

// The endpoint answers a missing or non-positive max with this ceiling, so the scope line shows the value used.
const HISTOGRAM_FALLBACK_MAX_PRICE = 3_000_000;

// The histogram endpoint takes no date filter, so the reply names its population instead of a window.
export function histogramScopeNote(
  bins: number,
  maxPrice: number,
  area: { location?: string; teryt?: string } = {},
): string {
  const max = Number.isFinite(maxPrice) && maxPrice > 0 ? maxPrice : HISTOGRAM_FALLBACK_MAX_PRICE;
  const location = area.location?.trim();
  const teryt = area.teryt?.trim();
  // Values arrive sanitized. The API never reads location when teryt is set, so the line names what applied.
  const where = teryt ? `teryt ${teryt}, ` : location ? `location '${location}', ` : "";
  const overridden = teryt && location ? `\nlocation '${location}' not applied: teryt wins.` : "";
  return `\n\nScope: ${where}all dates (no date filter), market deeds only, price \u2264 ${formatNumber(max)} PLN, ${bins} bins${overridden}`;
}

export function formatHistogram(bins: HistogramBin[]): string {
  if (bins.length === 0) return "No histogram data available.";

  const maxCount = Math.max(...bins.map((b) => b.count));
  const barWidth = 30;

  const lines: string[] = ["Price distribution (transaction count per price range):\n"];

  for (const bin of bins) {
    const bar = maxCount > 0
      ? "\u2588".repeat(Math.round((bin.count / maxCount) * barWidth))
      : "";
    lines.push(
      `${formatPLN(Number(bin.range_min)).padStart(15)} - ${formatPLN(Number(bin.range_max)).padEnd(15)} | ${bar} ${formatNumber(bin.count)}`,
    );
  }

  // Every bin carries the flag of the whole sample, not of itself.
  const sampleN = bins.reduce((sum, b) => sum + Number(b.count), 0);
  const flag = sampleSuffix(undefined, bins.some((b) => b.low_sample));
  lines.push(`\nSample: n=${formatNumber(sampleN)} transactions${flag}`);
  const asOf = dataDateLine(sortedDays(bins.map((b) => b.max_date)).pop());
  if (asOf) lines.push(asOf);

  lines.push(`\n${MARKET_CAVEAT}`);

  return lines.join("\n");
}
