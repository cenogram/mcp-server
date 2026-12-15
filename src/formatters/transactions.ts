import type {
  Transaction, TransactionsResponse, TransactionsSummary, YearSeriesRow, YearSeriesSummary,
} from "../api-client.js";
import { ECHO_MAX_CHARS, sanitizeInput } from "../sanitize-input.js";
import { stripDiacritics } from "../mappings.js";
import {
  BUILDING_BREAKDOWN_TIP, formatPLN, formatArea, formatNumber, commonRowFields, commonRowsHeader,
  formatTransactionCore, type ResultFormat, COMPACT_LEGEND, formatTransactionCompact,
  suggestionText, type PagingInfo, formatPagingLines, formatPastLastPage,
  dataDateLine, sampleParts, sampleSuffix, NEWEST_DEED_NOTE,
} from "./shared.js";

// Cross-link shown once on a transaction list when ≥1 row has a mapped flood risk.
const FLOOD_BREAKDOWN_TIP =
  'Tip: call get_transaction_layer(transaction_id, layer="flood") for the per-parcel flood-zone breakdown (scenario, hazard source, share in zone).';

// Cross-link shown once on a transaction list when ≥1 row has a detected heritage listing.
const HERITAGE_BREAKDOWN_TIP =
  'Tip: call get_transaction_layer(transaction_id, layer="heritage") for the per-parcel heritage-listing breakdown (entries, category, share in protected area).';

// Cross-link shown once on a transaction list when ≥1 row has a mapped landslide risk.
const LANDSLIDE_BREAKDOWN_TIP =
  'Tip: call get_transaction_layer(transaction_id, layer="landslide") for the per-parcel landslide-zone breakdown (category, share in zone, source-record version date).';

// One applicable tip prints as before; two or more merge into one line listing only those layers.
function detailToolsTip(has: { building: boolean; flood?: boolean; heritage?: boolean; landslide?: boolean }): string | null {
  const parcelTips = [
    has.flood ? ["flood", FLOOD_BREAKDOWN_TIP] : null,
    has.heritage ? ["heritage", HERITAGE_BREAKDOWN_TIP] : null,
    has.landslide ? ["landslide", LANDSLIDE_BREAKDOWN_TIP] : null,
  ].filter((t): t is string[] => t != null);
  const count = parcelTips.length + (has.building ? 1 : 0);
  if (count === 0) return null;
  if (count === 1) return has.building ? BUILDING_BREAKDOWN_TIP : parcelTips[0]![1]!;
  const layers = [has.building ? "buildings" : null, ...parcelTips.map((t) => t[0])].filter(Boolean);
  return `Tip: pass the row id as transaction_id to get_transaction_layer, one call per layer: ${layers.join(", ")}.`;
}

// ── Transaction formatting ──────────────────────────────────────────

export function formatTransaction(tx: Transaction): string {
  return formatTransactionCore({
    ...tx,
    coordinates: tx.centroid?.coordinates ?? null,
  });
}

// One deed often lands in the registry as several rows carrying the SAME total price. A number
// groups them when present; otherwise county|district|date|price does, with district in the key to
// avoid merging different same-day deeds in a county. Null = a row that can never be grouped (units,
// or no price). Formatter-only heuristic over the current page.
function deedGroupKey(tx: Transaction): string | null {
  if (tx.property_type === 4) return null;
  if (tx.price_gross == null) return null;
  // Deed numbers are per-office/year, NOT globally unique \u2014 scope by county so identical numbers
  // from different counties are not merged into one deed.
  if (tx.transaction_number != null && tx.transaction_number !== "") return `tn:${tx.county_name ?? ""}|${tx.transaction_number}`;
  return `fb:${tx.county_name ?? ""}|${tx.district ?? ""}|${tx.transaction_date}|${tx.price_gross}`;
}

// Footer nudge appended by the land-search tools: a land query with no land-use filter mixes
// farmland, roads and building plots into one median. Empty for anything but land-without-landUse.
export function landUseHint(propertyType: string | undefined, landUse: string | undefined): string {
  if (propertyType !== "land" || (landUse != null && landUse !== "")) return "";
  return "\n\nTip: these land results mix different land-use categories (e.g. farmland, roads, building plots), so a single median blends them. Add a landUse filter to compare like with like.";
}

// Sorted by price, a fractional share can top the list as the "cheapest sale"; only the price sorts
// surface it that way, so other orders stay silent.
export function fractionalShareNote(rows: ReadonlyArray<{ share_basis?: string | null }>, sort: string | undefined): string {
  if (sort !== "price" && sort !== "pricePerM2") return "";
  const shares = rows.filter((r) => r.share_basis === "fraction").length;
  if (shares === 0) return "";
  return `\n\n${shares} of the rows shown are fractional ownership shares (price = whole deed or share price, not comparable); excludeFractionalShares=true drops them.`;
}

// Information only: the default filter is unchanged, the line just tells a caller who left the type out what the rows can contain.
export function transactionTypeNote(transactionType: readonly string[] | undefined): string {
  if (transactionType != null && transactionType.length > 0) return "";
  return "\n\ntransactionType not set: results may include non-market deeds (subsidized, foreclosure, public_purpose); set it for market analysis.";
}

const ADDRESS_POINT_ROW_NOTE =
  "[matched through an address point on the parcel; the requested address is not on the deed record]";

// Shared by the row list and the summary-only reply, so both word an empty result identically.
function formatEmptyTransactions(
  rawSuggestions: string[] | undefined,
  location?: string,
  undated?: TransactionsResponse["undated_excluded"],
): string {
  const base = emptyTransactionsMessage(rawSuggestions, location);
  const note = undatedNote(undated);
  return note ? `${base}\n\n${note}` : base;
}

// An empty or short date-filtered page must not read as "no history": undated rows are dropped by the filter.
function undatedNote(undated: TransactionsResponse["undated_excluded"]): string {
  const count = undated && Number.isFinite(undated.count) ? Math.floor(undated.count) : 0;
  if (!undated || count < 1) return "";
  const capped = undated.capped === true;
  const n = `${capped ? "\u2265" : ""}${formatNumber(count)}`;
  const one = count === 1 && !capped;
  const subject = one ? "transaction matches the other filters but has" : "transactions match the other filters but have";
  return `Note: ${n} more ${subject} no recorded date, so the date filter excludes ${one ? "it" : "them"}.`;
}

// Empty street+buildingNumber page: numbers on the street that do have transactions, as ready next calls
// (copied verbatim, the API matches what it suggests). Empty string for an older API or no suggestions.
function formatAddressSuggestions(res: TransactionsResponse): string {
  const raw: unknown = res.address_suggestions?.building_numbers;
  const numbers = (Array.isArray(raw) ? raw : []).map(suggestionText).filter((n) => n.trim() !== "");
  if (numbers.length === 0) return "";
  const lines = [
    "That building number matches no transaction on this street in this scope. These numbers on the street do have transactions here - retry with one of them, each a ready next call:",
    // JSON.stringify keeps `"10"` for plain numbers and escapes a stray quote instead of breaking out of it.
    ...numbers.map((n) => `  - buildingNumber=${JSON.stringify(n)}`),
  ];
  // res.hint is not appended: it is localized API copy and repeats the sentence above.
  return lines.join("\n");
}

// The parcelId filter sees one parcel per deed, so an empty answer must not read as "never sold".
export const PARCEL_ID_EMPTY_NOTE =
  "\n\nparcelId matches only the deed's main parcel; a sale recorded under another parcel of the same deed is not found this way. An empty answer does not show that no sale took place.";

function emptyTransactionsMessage(rawSuggestions: string[] | undefined, location?: string): string {
  const asked = typeof location === "string" ? sanitizeInput(location, ECHO_MAX_CHARS) : "";
  const suggestions = (rawSuggestions ?? []).map(suggestionText).filter((s) => s !== "");
  // A suggestion equal to the name asked for means the district exists and other filters emptied the page.
  if (asked && suggestions.length > 0 && !suggestions.some((s) => stripDiacritics(s.toLowerCase()) === stripDiacritics(asked.toLowerCase()))) {
    return `No location named ${JSON.stringify(asked)}. Did you mean: ${suggestions.join(", ")}? Or call list_locations(search=${JSON.stringify(asked)}) for TERYT codes.`;
  }
  return "No transactions found matching the criteria.";
}

// The median skips some deeds, so min/max_date stand in only for an older API without median_period.
function medianRange(summary: TransactionsSummary): string | null {
  const p = summary.median_period;
  if (p) return p.from && p.to ? `${p.from}–${p.to}` : null;
  return summary.min_date && summary.max_date ? `${summary.min_date}–${summary.max_date}` : null;
}

// summaryOnly reply: aggregates from /summary, no rows. The median is the window one (always requested
// in this mode) with its own n; valid dateFrom/dateTo narrow the printed window bounds to the filtered range.
export function formatTransactionSummaryOnly(
  summary: TransactionsSummary,
  location?: string,
  dateFrom?: string,
  dateTo?: string,
): string {
  if (summary.total === 0) return formatEmptyTransactions(summary.suggestions, location);

  const lines: string[] = [`Total transactions: ${formatNumber(summary.total)}`];
  const w = summary.median_window;
  if (w) {
    const windowVal = summary.median_price_m2_window != null ? Number(summary.median_price_m2_window) : null;
    const from = dateFrom && w.from && dateFrom > w.from ? dateFrom : w.from;
    const to = dateTo && w.to && dateTo < w.to ? dateTo : w.to;
    const sample = [...sampleParts(w.n, w.low_sample), `${from}\u2013${to}`].join(", ");
    lines.push(windowVal != null && Number.isFinite(windowVal)
      ? `Median price/m\u00B2: ${formatPLN(windowVal)} (${sample})`
      : `Median price/m\u00B2: no median - fewer than 5 sales (${sample})`);
  } else if (summary.median_price_m2 != null) {
    // No window came back: dateFrom more than 10 years before the window anchor, or an older API.
    const missingN = dateFrom ? "n not reported for ranges over 10 years" : dateTo ? "n not reported for this date range" : "n not reported";
    const parts = sampleParts(summary.n_market, summary.calculation?.low_sample);
    if (summary.n_market == null) parts.unshift(missingN);
    const range = medianRange(summary);
    if (range) parts.push(range);
    lines.push(`Median price/m\u00B2: ${formatPLN(summary.median_price_m2)} (${parts.join(", ")})`);
  } else {
    lines.push(`Median price/m\u00B2: no median - fewer than 5 sales${sampleSuffix(summary.n_market, summary.calculation?.low_sample)}`);
  }
  if (summary.min_date && summary.max_date) lines.push(`Period: ${summary.min_date} \u2013 ${summary.max_date}`);
  if (summary.avg_area != null) lines.push(`Avg area: ${formatArea(summary.avg_area)}`);
  const asOf = summaryDateLine(summary, dateTo);
  if (asOf) lines.push(asOf);
  return lines.join("\n");
}

// max_date spans every matching deed, the median only the market ones, so the line says which.
function summaryDateLine(summary: TransactionsSummary, dateTo: string | undefined): string | null {
  return dataDateLine(summary.max_date, { endDateRequested: Boolean(dateTo), note: NEWEST_DEED_NOTE });
}

// A zero year reads "no registered deeds", never "no sales": the registry has gaps.
function formatYearSeriesRow(r: YearSeriesRow): string {
  const label = r.partial_year ? `${r.year} (partial: ${r.from} – ${r.to})` : String(r.year);
  if (r.total === 0) return `${label} | 0 | no registered deeds`;
  const n = `n=${r.n_market}`;
  const median = r.median_price_m2 == null
    ? `no median - fewer than 5 market sales (${n})`
    : `${formatPLN(r.median_price_m2)} (${n}${r.low_sample ? ", small sample" : ""})`;
  return `${label} | ${formatNumber(r.total)} | ${median}`;
}

// groupBy=year reply: one table row per calendar year from /summary's by_year. An empty set still
// renders the table, so a typo'd location shows its suggestions above rows of zeros.
export function formatYearSeries(summary: YearSeriesSummary, location?: string): string {
  const lines: string[] = [];
  if (summary.total === 0) lines.push(formatEmptyTransactions(summary.suggestions, location), "");
  lines.push(
    `Transactions per calendar year: ${summary.by_year_period.from} – ${summary.by_year_period.to}`,
    "Year | Transactions | Median price/m² (n)",
    ...summary.by_year.map(formatYearSeriesRow),
    "",
    "Transactions count every registered deed; the median is market-based (n = market sales). A year that looks complete can still have registry gaps, and \"no registered deeds\" does not mean nothing was sold.",
  );
  return lines.join("\n");
}

export function formatTransactionList(
  res: TransactionsResponse,
  summary?: TransactionsSummary | null,
  location?: string,
  paging?: PagingInfo,
  format: ResultFormat = "compact",
  dateTo?: string,
): string {
  const { data, pagination } = res;
  if (data.length === 0) {
    if (paging && paging.total > 0) return formatPastLastPage(paging);
    const empty = formatEmptyTransactions(res.suggestions, location, res.undated_excluded);
    const addressSuggestions = formatAddressSuggestions(res);
    return addressSuggestions ? `${empty}\n\n${addressSuggestions}` : empty;
  }

  const lines: string[] = [];
  const totalStr = summary ? formatNumber(summary.total) : formatNumber(pagination.total);
  lines.push(`Found ${totalStr} transactions (showing ${data.length}):${paging ? `\n${formatPagingLines(paging, data.length)}` : ""}\n`);
  // Numbering continues across pages (page 2 starts at 51).
  const offset = paging ? (paging.page - 1) * paging.pageSize : 0;

  // Count rows per deed group on this page, then flag every row of a group of 2+ so the model does
  // not read N rows of one shared total as N comparable sales.
  const groupCounts = new Map<string, number>();
  for (const tx of data) {
    const k = deedGroupKey(tx);
    if (k) groupCounts.set(k, (groupCounts.get(k) ?? 0) + 1);
  }
  const common = commonRowFields(data);
  const header = commonRowsHeader(common, format);
  if (header) lines.push(header);
  data.forEach((tx, i) => {
    const fields = { ...tx, coordinates: tx.centroid?.coordinates ?? null };
    const body = format === "compact" ? formatTransactionCompact(fields, common) : formatTransactionCore(fields, common);
    let row = `${offset + i + 1}. ${body}`;
    const k = deedGroupKey(tx);
    const n = k ? (groupCounts.get(k) ?? 0) : 0;
    // A row whose price/m² already divides its own part of the price is comparable.
    const ownShare = tx.price_m2_amount_basis === "unit" || tx.price_m2_amount_basis === "property";
    if (n >= 2) row += `\n   [likely one deed with ${n - 1} other record(s) on this page \u2014 total price shared${ownShare ? "" : ", price/m\u00B2 not comparable"}]`;
    if (tx.address_match === "address_point") row += `\n   ${ADDRESS_POINT_ROW_NOTE}`;
    lines.push(row);
  });

  if (summary) {
    const parts: string[] = [];
    // Each median carries its own sample size and flag.
    const allTimeSample = sampleSuffix(summary.n_market, summary.calculation?.low_sample);
    // Trailing-window median (when requested) leads with the window + all-time side by side; when the
    // window has too few rows (median_price_m2_window null) only the all-time figure.
    if (summary.median_window) {
      const allTime = (summary.median_price_m2 != null ? formatPLN(summary.median_price_m2) : "N/A") + allTimeSample;
      const range = medianRange(summary);
      const allLabel = range ? `all-time (${range})` : "all-time";
      const w = summary.median_window;
      // months echoes the requested window length (fallback 24 for an older API that omits it).
      const months = w.months ?? 24;
      const windowVal = summary.median_price_m2_window != null ? Number(summary.median_price_m2_window) : null;
      if (windowVal != null && Number.isFinite(windowVal)) {
        const scope = [`last ${months} months`, `${w.from}\u2013${w.to}`, ...sampleParts(w.n, w.low_sample)].join(", ");
        parts.push(`Median price/m\u00B2 (${scope}): ${formatPLN(windowVal)} | ${allLabel}: ${allTime}`);
      } else {
        parts.push(`Median price/m\u00B2 ${allLabel}: ${allTime} [no window median \u2014 fewer than 5 sales in the last ${months} months${sampleSuffix(w.n, w.low_sample)}]`);
      }
    } else if (summary.median_price_m2 != null) {
      const range = medianRange(summary);
      const sample = [...sampleParts(summary.n_market, summary.calculation?.low_sample), ...(range ? [range] : [])];
      parts.push(`Median price/m\u00B2: ${formatPLN(summary.median_price_m2)}${sample.length > 0 ? ` (${sample.join(", ")})` : ""}`);
    } else if (summary.n_market != null || summary.calculation?.low_sample) {
      parts.push(`Median price/m\u00B2: no median - fewer than 5 sales${allTimeSample}`);
    }
    if (summary.avg_area != null) parts.push(`Avg area: ${formatArea(summary.avg_area)}`);
    if (!summary.median_window && summary.min_date && summary.max_date) parts.push(`Date range: ${summary.min_date} \u2013 ${summary.max_date}`);
    if (parts.length > 0) lines.push(`\nSummary: ${parts.join(" | ")}`);
    const asOf = summaryDateLine(summary, dateTo);
    if (asOf) lines.push(asOf);
  }

  // Cross-links to the per-transaction detail tools whose data some row carries (id is inline).
  const tip = detailToolsTip({
    building: data.some((tx) => tx.building_count != null),
    flood: data.some((tx) => tx.flood_risk != null),
    heritage: data.some((tx) => tx.heritage_status != null),
    landslide: data.some((tx) => tx.landslide_risk != null),
  });
  if (tip) lines.push(`\n${tip}`);
  if (format === "compact") lines.push(`\n${COMPACT_LEGEND}`);
  // After the legend: reply-level notes follow the rows block in both formats.
  const undatedLine = undatedNote(res.undated_excluded);
  if (undatedLine) lines.push(`\n${undatedLine}`);

  return lines.join("\n");
}
