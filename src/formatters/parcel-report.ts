import type {
  ParcelReportResponse, ParcelLandClassResponse, ParcelMpzpResponse, ReportSection, ReportMarketContext,
  ReportMarketTypeLevel, ReportLocationContext,
} from "../api-client.js";
import { PLAN_DESIGNATION_SOURCE_NOTE, formatDesignationTokens } from "../mappings.js";
import { formatArea, formatNumber, PLANNING_SOURCES_SHORT, stringList, toNum } from "./shared.js";
import {
  poolNoteLine, fourStateGloss, landClassHeadline, MPZP_BOUNDARY_FALLBACK, mpzpText, mpzpDay, mpzpObjects,
  mpzpDesignationLines, mpzpPlansBlock, mpzpPartialClause, reportSectionDetail, reportSectionDetailLines,
  reportTxLine, reportMarketValue, reportMarketLine, REPORT_MARKET_TYPES, reportKind, reportBillingFooter,
  REPORT_LAYER_ORDER, landUseLabel, reportDesignationLines, reportShapeLines, LAND_CLASS_SETS_NOTE,
  landClassPresetLines,
} from "./parcel-report-sections.js";

export function formatParcelReport(res: ParcelReportResponse): string {
  const p = res.parcel;
  const id = p.parcel_id ?? p.parcel_key ?? "(parcel id requires a paid plan)";
  const kind = reportKind(res.preset);
  const zoning = kind === "zoning";

  // A total miss, or the layer is unavailable: the core never resolved. Say so plainly (the billing
  // footer explains the refund). An unavailable layer also surfaces as a top-level not_computed, but it
  // is NOT transient — so it gets its own header (no misleading "retry").
  if (res.coverage !== "covered") {
    const head = res.coverage === "not_covered"
      // Honest about the cause: "not ours" is a much weaker statement than "does not exist", and a
      // report is exactly where that gets read as the strong one.
      ? `Parcel ${id} could not be resolved — we do not hold it. Coverage is near-complete but not the whole cadastral register and not live, so this is not a finding that the parcel does not exist.`
      : res.billing.rule === "disabled"
        ? `The composite report is temporarily unavailable for parcel ${id}.`
        : `Parcel ${id} could not be resolved right now (a live lookup did not finish — retry).`;
    return `${head}\n\n---\n${reportBillingFooter(res.billing, kind)}`;
  }

  const title = zoning ? `Planning report (zoning preset): ${id}`
    : res.preset === "mpzp" ? `Local plan report (mpzp preset): ${id}`
    : res.preset === "land_class" ? `Land use & soil class report (land_class preset): ${id}`
    : `Parcel report: ${id}`;
  const lines: string[] = [title];

  // Core identity + facts.
  const place = [p.district, p.county_name, p.voivodeship_name].filter(Boolean).join(", ");
  if (place) lines.push(place);
  const planDesignation = p.mpzp_designation ? formatDesignationTokens(p.mpzp_designation) : "";
  const facts = [
    p.area_m2 != null ? `Area: ${formatArea(p.area_m2)}` : null,
    p.land_use ? `Land use: ${landUseLabel(p.land_use)} (RCN land-use group, not a planning designation)` : null,
    planDesignation ? `Plan designation [${PLAN_DESIGNATION_SOURCE_NOTE}; source deed and date not tracked]: ${planDesignation}` : null,
  ].filter(Boolean);
  if (facts.length > 0) lines.push(facts.join(" | "));
  const asOf = res.as_of ? ` (cadastral copy as of ${res.as_of.split("T")[0]})` : "";
  lines.push(`Core: covered${asOf}`);
  // Which planning source is binding, read before the sections it speaks about.
  // The API note (~600 chars) is condensed here; its presence still decides whether the line is printed.
  if (zoning && typeof res.planning_sources_note === "string" && res.planning_sources_note !== "") lines.push("", PLANNING_SOURCES_SHORT);

  // Enrichment layers (each four-state explicit).
  lines.push("", zoning ? "Planning sections:" : kind === "section" ? "Section:" : "Enrichment layers:");
  const sections = res.sections;
  for (const [key, label] of REPORT_LAYER_ORDER) {
    const s = sections[key as keyof typeof sections] as ReportSection | undefined;
    // A section this client knows about but the server did not send: SKIP the line, never throw. The
    // cast above is a promise the compiler cannot keep — a newer client always can, and eventually will,
    // talk to an older service, which need not send every section this client knows about. Reading
    // `s.coverage` blind would take down the formatting of the ENTIRE report over one absent key,
    // turning a missing line into a total failure.
    if (s == null) continue;
    const detail = reportSectionDetail(key, s);
    lines.push(`- ${label}: ${fourStateGloss(s.coverage)}${detail ? ` — ${detail}` : ""}`);
    for (const dl of reportSectionDetailLines(key, s)) lines.push(dl);
    if (key === "land_class" && res.preset === "land_class") lines.push(...landClassPresetLines(s));
  }

  // Transaction history. Absent from preset=zoning and from an older server: no block rather than a throw.
  const tx = sections.transactions;
  if (tx != null) {
    const total = toNum(tx.total) ?? 0;
    const rows = Array.isArray(tx.data) ? (tx.data as Array<Record<string, unknown>>) : [];
    const poolNote = tx.coverage === "not_computed" ? poolNoteLine(tx.note) : null;
    lines.push("", poolNote ? "Transaction history: not returned" : `Transaction history: ${fourStateGloss(tx.coverage)}`);
    if (poolNote) lines.push(`  ${poolNote}`);
    if (tx.coverage === "covered") {
      lines.push(`  ${total} recorded${rows.length < total ? ` (showing newest ${rows.length})` : ""}:`);
      for (const r of rows) lines.push(reportTxLine(r));
      if (rows.length < total) lines.push(`  … call search_transactions(parcelId="${p.parcel_id ?? id}") for the full history.`);
    }
  }

  // Local price context (market_context — statistical canon). Same rule: no section, no block.
  const m: ReportMarketContext | undefined = sections.market_context;
  if (m != null) {
    const perType = m.county.by_property_type != null || m.locality.by_property_type != null;
    if (!perType) {
      // Older service without the per-type split: the level medians mix every property type.
      lines.push("", "Local price context (median zł/m², last 12 months, all property types mixed):");
    } else {
      const range = m.period ? `, ${m.period.from} – ${m.period.to}` : "";
      lines.push("", `Local price context (median zł/m² per property type, last 12 months${range}):`);
      lines.push("  market basis: shares, non-market deeds and deeds whose price also covers other property and cannot be split off excluded");
    }
    if (m.coverage === "no_data") {
      lines.push("  - no data for this location");
    } else if (!perType) {
      lines.push(reportMarketLine("County", m.county));
      lines.push(reportMarketLine(m.locality.district ? `Locality (${m.locality.district})` : "Locality", m.locality));
    } else {
      const noData: ReportMarketTypeLevel = { coverage: "no_data", median_price_per_m2: null, n: 0 };
      const gmina = m.locality.district ? `gmina ${m.locality.district}` : "gmina";
      let printed = 0;
      for (const [key, label] of REPORT_MARKET_TYPES) {
        const c = m.county.by_property_type?.[key] ?? noData;
        const g = m.locality.by_property_type?.[key] ?? noData;
        if (c.coverage === "no_data" && g.coverage === "no_data") continue;
        lines.push(`  - ${label}: county ${reportMarketValue(c)} · ${gmina} ${reportMarketValue(g)}`);
        printed++;
      }
      if (printed === 0) lines.push("  - no per-type data");
    }
  }

  // Nearby designation signal. Optional on the wire: an older server omits the key, and the block is skipped.
  const dc = sections.designation_context;
  if (dc != null) lines.push("", ...reportDesignationLines(dc));

  // Parcel shape. Optional on the wire: an older server omits the key, and the block is skipped.
  const shape = sections.shape;
  if (shape != null) lines.push("", ...reportShapeLines(shape));

  // Municipal context (location_context — demographics + infrastructure signals). Optional like the rest.
  const loc: ReportLocationContext | undefined = sections.location_context;
  if (loc != null) {
    lines.push("", `Municipal context${loc.gmina_teryt ? ` (gmina ${loc.gmina_teryt})` : ""}:`);
    const demo = loc.demographics;
    if (demo.coverage === "no_data") {
      lines.push("  - Demographics: no data");
    } else {
      const inds = Object.values(demo.indicators).slice(0, 4);
      const indText = inds.map((i) => {
        const years = Object.keys(i.values);
        const latest = years.length > 0 ? i.values[years[years.length - 1]!] : null;
        return latest != null ? `${i.name} ${formatNumber(latest)} ${i.unit}`.trim() : i.name;
      });
      lines.push(`  - Demographics${demo.name ? ` (${demo.name})` : ""}: ${indText.length > 0 ? indText.join("; ") : "—"}`);
    }
    const infra = loc.infra_signals;
    if (infra.coverage === "no_data") {
      lines.push("  - Infrastructure signals: no data");
    } else {
      const tenderTotal = Object.values(infra.tenders.by_category).reduce((a, b) => a + b, 0);
      const kposk = infra.kposk.in_agglomeration ? "in a collective-sewerage agglomeration" : "not in a collective-sewerage agglomeration";
      lines.push(`  - Infrastructure signals: ${tenderTotal} municipal tender(s) in the last ${infra.tenders.window_months} months; ${kposk}`);
    }
  }

  // res.note (a self-description of the REST payload) is not printed: sections and footer say the same.
  lines.push("", ...reportNextStepLines(p, tx != null));
  lines.push("", "---", reportBillingFooter(res.billing, kind));
  return lines.join("\n");
}

// Next step after a report: transactions around the parcel (its own sales are in the history section above,
// when the report carries one).
function reportNextStepLines(p: ParcelReportResponse["parcel"], hasHistory: boolean): string[] {
  const own = hasHistory ? " Sales of this parcel itself are in the transaction history above." : "";
  if (p.centroid) {
    const { lat, lng } = p.centroid;
    return [
      "Next step:",
      `  Parcel centre: ${lat.toFixed(5)}°N, ${lng.toFixed(5)}°E`,
      `  Transactions nearby: search_transactions(latitude=${lat.toFixed(5)}, longitude=${lng.toFixed(5)}, radiusKm=0.5) — add propertyType to match the parcel type.${own}`,
    ];
  }
  return [
    "Next step:",
    `  No parcel centre on record. For transactions nearby use search_transactions for the gmina or county named in this report.${own}`,
  ];
}

// ── Land-use / soil-quality classification (standalone layer) ──────

/**
 * Render the standalone land-class layer. The four states are told apart in words, because the difference
 * between "this county publishes no classification" and "the county publishes one and this parcel has no
 * entry" is the whole answer for a caller deciding whether to look elsewhere.
 */
export function formatParcelLandClass(res: ParcelLandClassResponse): string {
  // Prefer a visible id; fall back to the internal one.
  const id = res.parcel.parcel_id ?? res.parcel.parcel_key ?? res.parcel.id ?? "(identifier withheld)";
  const asOfDay = typeof res.as_of === "string" ? res.as_of.split("T")[0] : null;

  if (res.coverage === "not_computed") {
    return `The classification lookup for parcel ${id} could not be completed, so this says nothing about what is recorded for it (the tokens are refunded). Retry shortly.`;
  }
  if (res.coverage === "not_covered") {
    // Several causes share this state (no data for the county, parcel not found, no cadastral id at all),
    // so the lead must not name one of them; pass through the server's note when it says which applies.
    const why = res.note ? ` ${res.note}` : "";
    return `No land-use or soil-quality classification is available for parcel ${id} (the tokens are refunded). Either the county does not publish one, or we hold no classification for this parcel.${why}`;
  }
  if (res.coverage === "covered_no_data") {
    const asOf = asOfDay ? ` (county data as of ${asOfDay})` : "";
    return `The county publishes the classification, but parcel ${id} has no entry in it${asOf}. That is a checked negative, not a gap in coverage: it says nothing about what the land is, only that the county's dataset holds no entry for this parcel — and it is billed as an answer.`;
  }
  if (res.coverage !== "covered") {
    // Anything else on the wire is a state this build does not know. Degrading to the full rendering
    // would state "Protected soil grade (I-III) present: no" out of an empty body — a categorical legal
    // claim from no data. A published npm build is pinned and immutable, so a future fifth state would
    // meet THIS code on an installed client; say plainly that we cannot read it. Same discipline as
    // fourStateGloss, which renders an unexpected token verbatim instead of guessing.
    return `The classification for parcel ${id} came back in a state this client does not recognise (${String(res.coverage)}); it says nothing about what is recorded for the parcel.`;
  }

  // Wire arrays are narrowed here for the same reason: a missing or dirty array must not throw AFTER the
  // call was billed, and a non-string member must never reach the caller as "[object Object]".
  const useNames = stringList(res.use_names);
  const soilClasses = stringList(res.soil_classes);
  const useCodes = stringList(res.use_codes);
  const lines: string[] = [`Land-use and soil-quality classification: ${id}`];
  const headline = landClassHeadline(useNames, soilClasses);
  if (headline) lines.push(headline);
  if (useCodes.length > 0) lines.push(`Use codes: ${useCodes.join(", ")}`);
  lines.push(
    `Protected soil grade (I-III) present: ${res.protected_class_present ? "yes" : "no"}`,
  );
  // in_city drives which re-designation rule applies, and it is read from the cadastral id, so an
  // undetermined value is a real third answer rather than a missing field.
  lines.push(
    `Inside a city's administrative boundary: ${res.in_city == null ? "could not be determined from the parcel id" : res.in_city ? "yes" : "no"}`,
  );
  // The sets are exhaustive for the parcel and carry no area, so state that instead of letting a reader
  // infer an order from the listing.
  lines.push("", LAND_CLASS_SETS_NOTE);
  if (res.legal_note) {
    lines.push("", `Re-designation: ${res.legal_note}`);
  }
  if (res.legal_state_as_of) {
    lines.push(`Legal state verified as of ${res.legal_state_as_of}.`);
  }
  if (asOfDay) lines.push(`Classification data as of ${asOfDay}.`);
  if (res.note) lines.push("", res.note);
  return lines.join("\n");
}

// ── Local plans (MPZP), standalone layer ────────────────────────────

// The one next-step line, built ONLY from an entry the server sent (never inferred here). The key comes from
// the entry's own path, so the call names the parcel exactly as the server addressed it.
function mpzpSeeAlsoLine(res: ParcelMpzpResponse, fallbackId: string | null): string | null {
  const entry = (Array.isArray(res.see_also) ? res.see_also : []).find((e) => e != null && typeof e === "object" && e.preset === "zoning");
  if (!entry) return null;
  const fromPath = typeof entry.path === "string" ? /\/parcels\/([^/?#]+)\/report(?:[?#]|$)/.exec(entry.path)?.[1] : undefined;
  let key: string | null = fallbackId;
  if (fromPath) {
    try { key = decodeURIComponent(fromPath); } catch { /* keep the fallback */ }
  }
  if (!key) return null;
  return `Next step: get_parcel_report(parcelId="${key}", preset="zoning") adds the general plan (POG) and a signal from nearby deeds. That signal describes the neighbourhood, not this parcel: it does not establish what may be built here.`;
}

/**
 * Render the standalone local-plan layer. `unknown` is told apart from `no_plan` in words: the first says we
 * cannot tell, the second is a dated negative over a complete plan set. Neither says what may be built.
 */
export function formatParcelMpzp(res: ParcelMpzpResponse): string {
  const id = res.parcel.parcel_id ?? res.parcel.parcel_key ?? res.parcel.id ?? "(identifier withheld)";
  const asOfDay = mpzpDay(res.as_of);
  const plans = mpzpObjects(res.plans);
  const note = mpzpText(res.note, 600) ?? MPZP_BOUNDARY_FALLBACK;
  const capNote = res.truncated === true ? ["", "The lists are capped; more entries exist than are shown."] : [];
  const seeAlso = mpzpSeeAlsoLine(res, res.parcel.parcel_id ?? res.parcel.parcel_key ?? res.parcel.id);
  const tail = seeAlso ? ["", seeAlso] : [];

  if (res.coverage === "not_computed") {
    return `The local-plan lookup for parcel ${id} could not be completed, so this says nothing about whether a plan covers it (the tokens are refunded). Retry shortly.`;
  }
  if (res.coverage === "unknown") {
    const lines = [`We cannot tell whether a local plan (MPZP) covers parcel ${id} (the tokens are refunded). This is not a statement that no plan exists.`];
    if (plans.length > 0) lines.push("", "Plans found touching the parcel:", ...mpzpPlansBlock(plans, 20, "  "));
    lines.push(...capNote, "", note, ...tail);
    return lines.join("\n");
  }
  if (res.coverage === "no_plan") {
    const lines = [
      `No local plan (MPZP) covers parcel ${id} on ${asOfDay ?? "the date of our data"}: the plan set we hold for the municipality is complete. This is a checked negative for that date only, and it is billed as an answer.`,
    ];
    if (plans.length > 0) lines.push("", "Plans touching the parcel that are not in force:", ...mpzpPlansBlock(plans, 20, "  "));
    lines.push(...capNote, "", note, ...tail);
    return lines.join("\n");
  }
  if (res.coverage !== "in_plan") {
    // A state this build does not know: say so rather than render an empty body as a finding.
    return `The local-plan answer for parcel ${id} came back in a state this client does not recognise (${String(res.coverage)}); it says nothing about whether a plan covers the parcel.`;
  }

  const partial = mpzpPartialClause(res.partial_coverage, res.in_force_pct_of_parcel);
  const lines = [`Local plans (MPZP) covering parcel ${id}${partial ? ` — ${partial}` : ""}:`, ...mpzpPlansBlock(plans, 20, "  ")];
  const designations = mpzpDesignationLines(mpzpObjects(res.designations), 20, "");
  if (designations.length > 0) lines.push("", ...designations);
  lines.push(...capNote);
  if (asOfDay) lines.push("", `Plan data as of ${asOfDay}.`);
  lines.push("", note, ...tail);
  return lines.join("\n");
}
