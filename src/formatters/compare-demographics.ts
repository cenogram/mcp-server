import type {
  CompareResponse, DemographicsResponse, DemographicsIndicator, InfrastructureSignalsResponse,
} from "../api-client.js";
import { ECHO_MAX_CHARS, sanitizeInput } from "../sanitize-input.js";
import {
  MARKET_CAVEAT_PER_M2, formatPLN, formatArea, formatNumber, dataDateLine, sampleSuffix, NEWEST_DEED_NOTE,
} from "./shared.js";

// ── Compare locations formatting ───────────────────────────────────

// Without dateFrom the median spans every deed on record, so the note keeps it from reading as a current price level.
// "Date Range" is each district's own records, hence the note never implies one shared period.
function compareRangeNote(range: { dateFrom?: string; dateTo?: string }): string | null {
  if (range.dateFrom) return null;
  if (range.dateTo) {
    return `Medians cover all deeds up to ${sanitizeInput(range.dateTo, ECHO_MAX_CHARS)}, not current prices; set dateFrom for a recent window.`;
  }
  return "Medians cover the full recorded history, not current prices; set dateFrom for a recent window.";
}

export function formatCompareResults(res: CompareResponse, range: { dateFrom?: string; dateTo?: string } = {}): string {
  const districts = Object.keys(res);
  if (districts.length === 0) {
    return "No comparison data available.";
  }

  const lines: string[] = [`Location comparison (${districts.length} districts):\n`];

  lines.push("District".padEnd(25) + " | Median PLN/m\u00B2" + " | Avg Area".padEnd(12) + " | Transactions" + " | Date Range");
  lines.push("-".repeat(95));

  // The API keys each entry by the name the caller sent, so a key is a caller value, not registry data.
  const shown = (name: string): string => sanitizeInput(name, ECHO_MAX_CHARS);
  const suggestions: string[] = [];
  const dateLines: string[] = [];
  for (const name of districts) {
    const d = res[name]!;
    if (d.suggestions && d.suggestions.length > 0) {
      suggestions.push(`"${shown(name)}" not found. Did you mean: ${d.suggestions.join(", ")}?`);
    }
    const value = d.median_price_m2 != null ? formatPLN(d.median_price_m2).padStart(14) : "N/A".padStart(14);
    const median = value + sampleSuffix(d.n_market, d.calculation?.low_sample);
    const area = d.avg_area != null ? formatArea(d.avg_area).padEnd(10) : "N/A".padEnd(10);
    const total = formatNumber(d.total).padStart(12);
    const dateRange = d.min_date && d.max_date ? `${d.min_date} \u2013 ${d.max_date}` : "N/A";
    lines.push(`${shown(name).padEnd(25)} | ${median} | ${area} | ${total} | ${dateRange}`);
    const asOf = dataDateLine(d.max_date, { endDateRequested: Boolean(range.dateTo), note: NEWEST_DEED_NOTE });
    if (asOf) dateLines.push(`${shown(name)}: ${asOf}`);
    // Only where the column would mislead: the median skips some deeds that column spans.
    const p = d.median_period;
    if (d.median_price_m2 != null && p?.from && p.to && (p.from !== d.min_date || p.to !== d.max_date)) {
      dateLines.push(`${shown(name)}: median over ${p.from}–${p.to}`);
    }
  }
  if (dateLines.length > 0) lines.push("", ...dateLines);

  const rangeNote = districts.some((name) => res[name]!.total > 0) ? compareRangeNote(range) : null;
  if (rangeNote) lines.push("", `Note: ${rangeNote}`);

  if (suggestions.length > 0) {
    lines.push("");
    for (const s of suggestions) {
      lines.push(`Note: ${s}`);
    }
  }

  // Demographics enrichment (?include=demographics → includeDemographics=true). REST OMITS the
  // whole `demographics` key for any district it couldn't resolve to a county, so tolerate its
  // absence: render only the districts that carry it, then one footnote for the rest.
  const withDemo = districts.filter((name) => {
    const d = res[name]?.demographics;
    return d && Object.keys(d).length > 0;
  });
  if (withDemo.length > 0) {
    lines.push("", "Demographics (GUS BDL, county-level):");
    for (const name of withDemo) {
      lines.push("", `${shown(name)}:`);
      for (const [slug, ind] of Object.entries(res[name]!.demographics!)) {
        const unit = ind.unit ? ` ${ind.unit}` : "";
        const year = ind.year != null ? ` (${ind.year})` : "";
        const flags = [ind.derived ? "derived" : null, ind.cross_source ? "cross-source" : null].filter(Boolean);
        const flagSuffix = flags.length > 0 ? ` [${flags.join(", ")}]` : "";
        const value = ind.value != null ? `${formatNumber(ind.value)}${unit}` : "N/A";
        lines.push(`  - ${slug}: ${value}${year}${flagSuffix}`);
      }
    }
    const missing = districts.filter((name) => !withDemo.includes(name));
    if (missing.length > 0) {
      lines.push("", `Note: no demographic data for ${missing.map(shown).join(", ")} (not resolved to a county).`);
    }
  }

  lines.push(`\n${MARKET_CAVEAT_PER_M2}`);

  return lines.join("\n");
}

// ── Demographics formatting (GUS BDL) ──────────────────────────────

// category key → readable section header. Order also sets the section order in the output.
const DEMOGRAPHICS_CATEGORY_LABELS: Record<string, string> = {
  demographics: "Demographics",
  economy: "Economy",
  economy_macro: "Macro-economy (GDP, NUTS3/region)",
  housing: "Housing",
  planning: "Spatial planning (MPZP zoning)",
  infrastructure: "Infrastructure",
  environment: "Environment",
  safety: "Safety",
  re_market: "Real estate market (historical)",
  education: "Education",
  prices: "Prices (CPI)",
};
const DEMOGRAPHICS_CATEGORY_ORDER = Object.keys(DEMOGRAPHICS_CATEGORY_LABELS);

// One indicator → "  - Name: value unit (year) [flags]". Compacts a long time series so ~50
// indicators stay scannable: single year → value+year; ≤5 years → inline series; >5 → latest +
// span summary. Surfaces derived/snapshot flags and any data-quality note.
function formatDemographicsIndicator(ind: DemographicsIndicator): string {
  const years = Object.keys(ind.values).map(Number).filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  const unit = ind.unit ? ` ${ind.unit}` : "";
  const flags = [ind.derived ? "derived" : null, ind.snapshot ? "snapshot" : null].filter(Boolean);
  const flagSuffix = flags.length > 0 ? ` [${flags.join(", ")}]` : "";
  const noteSuffix = ind.note ? ` — ${ind.note}` : "";

  let valueStr: string;
  if (years.length === 0) {
    valueStr = "N/A";
  } else if (years.length === 1) {
    const y = years[0]!;
    valueStr = `${formatNumber(ind.values[String(y)]!)}${unit} (${y})`;
  } else if (years.length <= 5) {
    valueStr = years.map((y) => `${y}: ${formatNumber(ind.values[String(y)]!)}`).join(", ") + unit;
  } else {
    const first = years[0]!;
    const last = years[years.length - 1]!;
    valueStr = `${formatNumber(ind.values[String(last)]!)}${unit} (${last}); ${years.length} yrs ${first}→${last}, from ${formatNumber(ind.values[String(first)]!)}`;
  }
  return `  - ${ind.name}: ${valueStr}${flagSuffix}${noteSuffix}`;
}

export function formatDemographics(r: DemographicsResponse): string {
  const loc = r.location;
  const title = loc.name ?? `TERYT ${loc.teryt}`;
  const lines: string[] = [`Demographics & local statistics — ${title} (${loc.level}, teryt ${loc.teryt})`];
  const asOf = r.meta.as_of ? ` · as of ${r.meta.as_of}` : "";
  lines.push(`Source: ${r.meta.data_source}${asOf}`);

  if (r.coverage === "no_data" || Object.keys(r.indicators).length === 0) {
    lines.push(
      "",
      `No GUS BDL indicators are available for this location (teryt ${loc.teryt}).`,
      "Tip: a city/county name resolves to powiat (county) level — pass a 6/7-digit teryt for gmina-level data, or use list_locations to find a valid code.",
    );
    return lines.join("\n");
  }

  // Group indicators by category, then emit in canonical order (unknown categories last).
  const byCategory = new Map<string, DemographicsIndicator[]>();
  for (const ind of Object.values(r.indicators)) {
    const arr = byCategory.get(ind.category) ?? [];
    arr.push(ind);
    byCategory.set(ind.category, arr);
  }
  const orderedCats = [
    ...DEMOGRAPHICS_CATEGORY_ORDER.filter((c) => byCategory.has(c)),
    ...[...byCategory.keys()].filter((c) => !DEMOGRAPHICS_CATEGORY_ORDER.includes(c)),
  ];
  for (const cat of orderedCats) {
    lines.push("", DEMOGRAPHICS_CATEGORY_LABELS[cat] ?? cat);
    for (const ind of byCategory.get(cat)!) lines.push(formatDemographicsIndicator(ind));
  }

  // A gmina/powiat query returns parent-level rows too — flag when indicators span multiple levels
  // so the model reads each line's level rather than assuming all are the requested level.
  const levels = [...new Set(Object.values(r.indicators).map((i) => i.level))];
  if (levels.length > 1) {
    lines.push("", `Note: indicators draw from multiple administrative levels (${levels.join(", ")}); each line's level is where GUS publishes that metric.`);
  }
  return lines.join("\n");
}

// ── Infrastructure signals formatting ──────────────────────────────

const INFRA_CATEGORY_LABELS: Record<string, string> = {
  sewerage: "Sewerage",
  water_supply: "Water supply",
  roads: "Roads",
  lighting: "Street lighting",
  gas: "Gas network",
  cycling: "Cycling infrastructure",
};

// An estimate published before bidding is a very different number from a signed contract — never
// let the model read them as the same thing.
const INFRA_VALUE_KIND_LABELS: Record<string, string> = {
  estimated: "estimated value",
  winning_bid: "winning bid",
  contract: "contract value",
};

export function formatInfrastructureSignals(r: InfrastructureSignalsResponse): string {
  const loc = r.location;
  const title = loc.name ?? `TERYT ${loc.teryt}`;
  const scope = loc.level === "powiat" ? "aggregated over every municipality in this county" : "this municipality";
  const lines: string[] = [
    `Infrastructure signals — ${title} (${loc.level}, teryt ${loc.teryt})`,
    `Scope: ${scope}. Coverage: ${r.coverage}.`,
  ];

  // Dual-state: nothing found is NOT evidence that nothing is planned. Say so before any data.
  if (r.coverage === "no_data") {
    lines.push(
      "",
      "No infrastructure signals are recorded for this location.",
      "This does NOT mean the municipality is not investing — the tender feed carries below-EU-threshold contracts only (from 2021), and the other two sources may simply not list it.",
      r.meta.coverage_note,
    );
    return lines.join("\n");
  }

  const cats = Object.entries(r.tenders.by_category).sort((a, b) => b[1] - a[1]);
  lines.push("", `Public tenders, last ${r.tenders.window_months} months (municipal contracting authorities only)`);
  if (cats.length === 0) lines.push("  None recorded in this window.");
  else for (const [cat, n] of cats) lines.push(`  - ${INFRA_CATEGORY_LABELS[cat] ?? cat}: ${n}`);

  const MAX_RECENT_NOTICES = 5;
  const clipTitle = (t: string) => (t.length > 90 ? `${t.slice(0, 89)}\u2026` : t);
  const MORE_NOTICES = (n: number, apiTruncated: boolean) =>
    `  \u2026 +${n} more notices not shown.${apiTruncated ? " The API list was truncated too." : ""}`;
  if (r.tenders.recent.length > 0) {
    lines.push("", "Recent notices (all contracting authorities)");
    for (const t of r.tenders.recent.slice(0, MAX_RECENT_NOTICES)) {
      const value = t.value_pln == null
        ? ""
        : ` · ${formatNumber(t.value_pln)} PLN (${INFRA_VALUE_KIND_LABELS[t.value_kind ?? ""] ?? t.value_kind ?? "value"})`;
      // Flag anything the municipality did not tender itself — those works may sit elsewhere.
      const attribution = t.attribution_confidence === "high" ? "" : " · authority based here, works may be elsewhere";
      lines.push(`  - [${t.published_at}] ${INFRA_CATEGORY_LABELS[t.category] ?? t.category}: ${clipTitle(t.title)}${value}${attribution}`);
    }
    const hidden = r.tenders.recent.length - MAX_RECENT_NOTICES;
    if (hidden > 0) lines.push(MORE_NOTICES(hidden, r.tenders.truncated === true));
    else if (r.tenders.truncated) lines.push(`  … list truncated at ${r.tenders.recent.length} notices.`);
  }

  lines.push("", "National urban waste-water treatment programme");
  if (r.kposk.in_agglomeration) {
    lines.push("  In a designated agglomeration — collective sewerage exists or is planned here.");
    for (const a of r.kposk.agglomerations) {
      const rlm = a.rlm == null ? "" : ` (${formatNumber(a.rlm)} population equivalent)`;
      lines.push(`  - ${a.name}${rlm}`);
    }
    if (r.kposk.truncated) lines.push(`  … list truncated at ${r.kposk.agglomerations.length} agglomerations.`);
  } else {
    lines.push("  Not listed in a designated agglomeration.");
  }

  // Rendered even when empty, like the other two overlays — an omitted section reads as "not
  // checked" rather than "checked, nothing there".
  const years = Object.entries(r.capex.by_year).sort(([a], [b]) => a.localeCompare(b));
  lines.push("", "Planned capital expenditure (municipal multi-year financial forecast)");
  if (years.length === 0) lines.push("  No forecast rows recorded for this location.");
  for (const [year, c] of years) {
    const across = c.gmina_count > 1 ? ` · summed across ${c.gmina_count} municipalities` : "";
    const adopted = c.resolution_date ? ` · adopted ${c.resolution_date}` : "";
    lines.push(`  - ${year}: ${formatNumber(c.value_pln)} PLN${across}${adopted}`);
  }

  lines.push("", r.meta.coverage_note);
  if (r.meta.as_of) lines.push(`Most recent tender notice: ${r.meta.as_of}.`);
  return lines.join("\n");
}
