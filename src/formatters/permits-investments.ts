import type {
  PermitsAreaResponse, DeveloperInvestmentsResponse, DeveloperInvestmentRow, DeveloperKindCounts,
} from "../api-client.js";
import { finiteOrNull } from "./shared.js";
import { permitCells } from "./parcel-surroundings.js";

// ── Building permits within a radius (collection) ──────────────────

const PERMITS_AREA_CATEGORY_LABELS: Record<string, string> = {
  XIII: "XIII multi-family",
  I: "I single-family",
};

// The service's own label wins; the static map only serves an older service that sends none.
function permitsAreaCategoryLabel(code: string | null | undefined, label?: string | null): string {
  if (!code) return "uncategorised";
  const text = typeof label === "string" ? label.trim() : "";
  if (text) return `${code} ${text}`;
  return PERMITS_AREA_CATEGORY_LABELS[code] ?? code;
}

function plural(n: number, word: string): string {
  return `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
}

// null when either count is missing (older service), so the caller prints no split rather than a wrong one.
function permitKindSplit(permits: unknown, notifications: unknown): string | null {
  const p = finiteOrNull(permits);
  const n = finiteOrNull(notifications);
  return p == null || n == null ? null : `${plural(p, "permit")}, ${plural(n, "notification")}`;
}

function permitDistanceCell(v: unknown): string | null {
  const d = finiteOrNull(v);
  return d == null || d < 0 ? null : `~${Math.round(d)} m`;
}

// The cursor is echoed into text the model reads, so only the opaque URL-safe alphabet gets through.
function safeCursor(v: unknown): string | null {
  return typeof v === "string" && v.length <= 500 && /^[A-Za-z0-9_-]+$/.test(v) ? v : null;
}

// Defensive branch for a locked-response shape we do not expect.
const PERMITS_AREA_LOCKED_MESSAGE =
  "Area permit data was not returned: this caller is not entitled to it (it is available to API-key and OAuth callers and to accounts on a paid plan or an active trial). Nothing was charged.";

// Used only if the service omits its own note, so a result is never printed without a disclaimer.
const PERMITS_AREA_FALLBACK_NOTE =
  "Cases are building permits with an issued decision and notifications accepted without objection, registered since 2016 and matched through the parcel geometry we hold; pending cases and the outcome of a decision are not part of the data, so a short or empty list is never a statement that nothing is being built.";

function dayOf(v: unknown): string | null {
  return typeof v === "string" && v ? (v.split("T")[0] ?? null) : null;
}

// continued = the caller passed a cursor, so this is not the first page and "N of M shown" would mislead.
export function formatPermitsInArea(res: PermitsAreaResponse, opts: { continued?: boolean } = {}): string {
  if (res.locked === true) return PERMITS_AREA_LOCKED_MESSAGE;

  const { query: q, data } = res;
  const parcels = finiteOrNull(res.parcels_in_radius);
  const total = finiteOrNull(res.aggregate?.case_count) ?? data.length;
  const aggregateOnly = q.aggregate_only === true;
  const window = q.date_to ? `from ${q.date_from} to ${q.date_to}` : `from ${q.date_from}`;
  const lines: string[] = [
    `Building permits and works notifications within ${q.radius_km} km of ${q.lat}, ${q.lng}: cases dated ${window} (decision date, or intake date for notifications). Intent: ${q.intent}; works: ${q.works_type}.`,
  ];
  const kept = Array.isArray(q.categories) && q.categories.length > 0 ? q.categories : null;
  const removed = Array.isArray(q.exclude_categories) && q.exclude_categories.length > 0 ? q.exclude_categories : null;
  if (kept || removed) {
    lines.push([
      kept ? `Categories kept: ${kept.join(", ")}` : null,
      removed ? `categories removed: ${removed.join(", ")} (cases without a category stay)` : null,
    ].filter(Boolean).join("; ") + ".");
  }

  if (parcels === 0) {
    lines.push("Parcels we hold in this circle: 0. That is no data for this area, not an absence of permits; try a nearby centre point.");
  } else if (parcels != null) {
    lines.push(`Parcels we hold in this circle: ${parcels.toLocaleString("en-US")} (the base the cases are matched on).`);
  }
  const corpusAsOf = dayOf(res.corpus_coverage?.as_of);
  if (res.corpus_coverage) {
    lines.push(`Parcel corpus: near-complete but not the whole cadastral register${corpusAsOf ? `, coverage measured ${corpusAsOf}` : ""}.`);
  }
  const refreshed = dayOf(res.freshness?.as_of);
  const newest = dayOf(res.freshness?.latest_decision_date);
  if (refreshed || newest) {
    lines.push([
      refreshed ? `Source data last refreshed ${refreshed}` : null,
      newest ? `newest decision in the circle ${newest}` : null,
    ].filter(Boolean).join("; ") + ".");
  }

  const totalSplit = permitKindSplit(res.aggregate?.permit_count, res.aggregate?.notification_count);
  lines.push("", `Matched cases: ${total.toLocaleString("en-US")}${totalSplit ? ` (${totalSplit})` : ""}`);
  const byYear = res.aggregate?.by_year ?? [];
  if (byYear.length > 0) {
    lines.push("", "By year and category (counts ALL matched cases, not only the list below):", "Year | Category | Cases | Volume m³ (cases with a volume)");
    for (const y of byYear) {
      for (const c of y.by_category) {
        const known = finiteOrNull(c.volume_m3_known) ?? 0;
        const sum = finiteOrNull(c.volume_m3_sum);
        const volume = sum != null && known > 0
          ? `${Math.round(sum).toLocaleString("en-US")} (${known} of ${c.case_count})`
          : `not stated (0 of ${c.case_count})`;
        const split = permitKindSplit(c.permit_count, c.notification_count);
        lines.push(`${y.year} | ${permitsAreaCategoryLabel(c.object_category, c.category_label)} | ${c.case_count}${split ? ` (${split})` : ""} | ${volume}`);
      }
    }
  }
  const suspect = finiteOrNull(res.aggregate?.volume_m3_suspect) ?? 0;
  if (suspect > 0) {
    lines.push("", `Suspect volumes: ${plural(suspect, "single-family case")} with a volume far above one house (usually several buildings filed as one case). The volume is shown as recorded and is included in the sums.`);
  }

  if (data.length === 0) {
    if (total > 0) {
      lines.push("", aggregateOnly
        ? "The case list was not requested (aggregateOnly): the table above counts all matched cases. Call again without aggregateOnly for the list."
        : "No cases are listed here, but the table above counts all matched cases.");
    } else {
      lines.push("", parcels === 0
        ? "No cases listed: we hold no parcel data for this circle."
        : "No cases matched in this window. That is not a statement that nothing is being built; see the note below.");
    }
  } else {
    const scope = opts.continued
      ? ` (next page: ${data.length} listed, ${total.toLocaleString("en-US")} matched in total)`
      : res.truncated ? ` (${data.length} of ${total.toLocaleString("en-US")} shown)` : "";
    lines.push("", `Cases, newest first${scope}:`);
    const hasDistance = data.some((r) => permitDistanceCell(r.distance_m) != null);
    lines.push(hasDistance
      ? "The list is ordered by date, not by distance. ~N m is the distance from the centre of the circle to the parcel covered by the case (not to the building), rounded to 10 m; ~0 m means the point lies in or at the parcel. For what is closest, use a smaller radiusKm."
      : "The list is ordered by date, not by distance; for what is closest, use a smaller radiusKm.");
    data.forEach((r, i) => {
      const cells = [permitDistanceCell(r.distance_m), ...permitCells(r as unknown as Record<string, unknown>)];
      lines.push(`${i + 1}. ${cells.filter(Boolean).join(" | ")}`);
    });
    if (res.truncated || res.pagination?.has_more === true) {
      lines.push("", "More cases matched than are listed; the table above already counts all of them.");
      const cursor = safeCursor(res.pagination?.next_cursor);
      lines.push(cursor
        ? `Next page: pass cursor="${cursor}" with the same lat, lng, radiusKm, dateFrom, dateTo, intent, worksType, categories and excludeCategories (limit may differ). The cursor is opaque - pass it back unchanged - and the counts above cover all pages, so do not add them up.`
        : "Narrow with dateFrom, dateTo, intent or categories, or raise limit (max 200).");
    }
  }

  const note = typeof res.note === "string" && res.note.trim() ? res.note.trim() : PERMITS_AREA_FALLBACK_NOTE;
  lines.push("", `Note: ${note}`);
  return lines.join("\n");
}

// ── Developer investments in an area (collection) ──────────────────

// Defensive branch for a locked-response shape we do not expect.
const DEVELOPER_INVESTMENTS_LOCKED_MESSAGE =
  "Developer-investment data was not returned: this caller is not entitled to it (it is available to API-key and OAuth callers and to accounts on a paid plan or an active trial). Nothing was charged.";

const DEVELOPER_INVESTMENTS_MALFORMED_MESSAGE =
  "The developer-investments service returned a response this tool could not read, so nothing can be said about the area. Try again later.";

// Always the last line: a result is never printed without it, and the order is no ranking.
const DEVELOPER_INVESTMENTS_CLOSING =
  "Prices are asking prices from developers' price lists, not transaction prices; the order of the list is not a ranking or an assessment of developers.";

// Names come from third-party price lists: one line, no table, link or emphasis characters, bounded length.
// keepParens is for our own prose (area note): without [ ] a "(...)" cannot form a link.
function devText(v: unknown, max = 80, keepParens = false): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(keepParens ? /[|<>[\]*_`]/g : /[|<>[\]()*_`]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
  return s === "" ? null : s;
}

// plural() only appends "s", which breaks "address".
function devAddresses(n: number, adjective = ""): string {
  const word = `${adjective}address${n === 1 ? "" : "es"}`;
  return `${n.toLocaleString("en-US")} ${word}`;
}

// Bucket keys carry < and >, which devText strips from free text.
const DEVELOPER_AREA_BUCKET_LABELS: Record<string, string> = { "<40": "under 40", ">80": "over 80" };

function plnWhole(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

function devKinds(k: DeveloperKindCounts | null | undefined): string | null {
  if (!k) return null;
  const parts: string[] = [];
  const flat = finiteOrNull(k.flat) ?? 0;
  const house = finiteOrNull(k.house) ?? 0;
  const unknown = finiteOrNull(k.unknown) ?? 0;
  if (flat > 0) parts.push(`flats ${flat.toLocaleString("en-US")}`);
  if (house > 0) parts.push(`houses ${house.toLocaleString("en-US")}`);
  if (unknown > 0) parts.push(`kind not stated ${unknown.toLocaleString("en-US")}`);
  return parts.length > 0 ? parts.join(", ") : null;
}

function devRange(min: unknown, max: unknown): string | null {
  const lo = finiteOrNull(min);
  const hi = finiteOrNull(max);
  if (lo == null || hi == null) return null;
  return plnWhole(lo) === plnWhole(hi) ? plnWhole(lo) : `${plnWhole(lo)}-${plnWhole(hi)}`;
}

function devAreaLabel(q: DeveloperInvestmentsResponse["query"]): string {
  if (q.radius_km != null && q.lat != null && q.lng != null) return `within ${q.radius_km} km of ${q.lat}, ${q.lng}`;
  const name = devText(q.location, 60);
  const code = devText(q.resolved_teryt ?? q.teryt, 20);
  const base = name ? `${name}${code ? ` (teryt ${code})` : ""}` : code ? `teryt ${code}` : "the requested area";
  const street = devText(q.street, 60);
  return street ? `${base}, street ${street}` : base;
}

// Only a verified company form is shown (natural persons never reach this list); NIP and KRS are digits only, anything else is dropped.
const DEVELOPER_COMPANY_FORMS = new Set(["spzoo", "sa", "psa"]);
function devCompany(c: DeveloperInvestmentRow["companies"][number]): string | null {
  if (!c || typeof c.legal_form !== "string" || !DEVELOPER_COMPANY_FORMS.has(c.legal_form)) return null;
  const name = devText(c.name, 80);
  if (!name) return null;
  const ids = [
    typeof c.nip === "string" && /^\d{10}$/.test(c.nip) ? `NIP ${c.nip}` : null,
    typeof c.krs === "string" && /^\d{10}$/.test(c.krs) ? `KRS ${c.krs}` : null,
  ].filter(Boolean);
  return ids.length > 0 ? `${name} (${ids.join(", ")})` : name;
}

// What a row prints to identify its developer; the unidentified-entries line counts from the same values.
function devIdentity(r: DeveloperInvestmentRow): { name: string | null; brand: string | null; companies: string[] } {
  return {
    name: devText(r.name),
    brand: devText(r.brand?.name, 60),
    companies: (Array.isArray(r.companies) ? r.companies : []).slice(0, 3).map(devCompany).filter((c): c is string => c !== null),
  };
}

// Only an address on our own site with the two-slug path shape is printed; any other value is dropped.
const DEVELOPER_PAGE_URL_RE = /^https:\/\/cenogram\.pl\/deweloperzy\/[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

function devRow(r: DeveloperInvestmentRow): string {
  const cells: string[] = [];
  const { name, brand, companies } = devIdentity(r);
  cells.push(`${name ?? "no investment name in the price list"} (investment_id ${r.investment_id})`);
  if (brand) cells.push(`brand: ${brand}`);
  if (companies.length > 0) cells.push(`company: ${companies.join("; ")}`);
  const address = [devText(r.street, 60), devText(r.locality, 60)].filter(Boolean).join(", ");
  if (address) cells.push(address);
  if (typeof r.card_url === "string" && DEVELOPER_PAGE_URL_RE.test(r.card_url)) cells.push(`page: ${r.card_url}`);

  const kinds = devKinds(r.units_by_kind);
  cells.push(`${plural(finiteOrNull(r.n_units) ?? 0, "unit")} on offer${kinds ? ` (${kinds})` : ""}`);
  const median = finiteOrNull(r.pm2_median);
  const range = devRange(r.pm2_min, r.pm2_max);
  if (median != null) cells.push(`median ${plnWhole(median)} PLN/m²${range ? ` (range ${range})` : ""}`);
  else if (range) cells.push(`${range} PLN/m² (no median: too few priced units)`);
  else cells.push("no price per m² stated");

  const first = dayOf(r.first_seen);
  const last = dayOf(r.last_seen);
  if (first && last) cells.push(`in price lists ${first} to ${last}`);
  else if (last) cells.push(`last seen ${last}`);

  const inArea = finiteOrNull(r.addresses_in_area);
  const total = finiteOrNull(r.addresses_total);
  if (inArea != null && total != null && total > inArea) cells.push(`${inArea} of ${devAddresses(total)} in the area`);
  else if (total != null && total > 1) cells.push(devAddresses(total));

  const dist = permitDistanceCell(r.distance_m);
  if (dist) cells.push(`${dist} from the centre`);
  const [lng, lat] = Array.isArray(r.centroid) ? r.centroid : [];
  if (finiteOrNull(lng) != null && finiteOrNull(lat) != null) cells.push(`centre ${lat!.toFixed(5)}, ${lng!.toFixed(5)}`);
  return cells.join(" | ");
}

// null when every entry prints a name, brand or company, so a clean page carries no extra line.
function devUnidentifiedLine(data: DeveloperInvestmentRow[]): string | null {
  let entries = 0;
  let units = 0;
  let allUnits = 0;
  for (const r of data) {
    const n = finiteOrNull(r.n_units) ?? 0;
    allUnits += n;
    const id = devIdentity(r);
    if (id.name === null && id.brand === null && id.companies.length === 0) {
      entries += 1;
      units += n;
    }
  }
  if (entries === 0) return null;
  const listed = `${entries.toLocaleString("en-US")} of ${data.length.toLocaleString("en-US")} ${data.length === 1 ? "entry" : "entries"}`;
  const unitsOf = `${units.toLocaleString("en-US")} of ${plural(allUnits, "unit")}`;
  return `Developer not identified in ${listed} on this page (${unitsOf}): no name, brand or company in the source. Count them and say how many; do not infer the developer from the street.`;
}

// continued = the caller passed a cursor, so this is not the first page.
export function formatDeveloperInvestments(res: DeveloperInvestmentsResponse, opts: { continued?: boolean } = {}): string {
  if (res?.locked === true) return DEVELOPER_INVESTMENTS_LOCKED_MESSAGE;
  // A malformed body must not read as "no investments": say that the answer is unreadable instead.
  if (!res || !Array.isArray(res.data) || res.data.some((r) => r == null || typeof r !== "object")) return DEVELOPER_INVESTMENTS_MALFORMED_MESSAGE;

  const { data, summary: s } = res;
  const q = res.query ?? ({} as DeveloperInvestmentsResponse["query"]);
  const circle = q.radius_km != null;
  const asOf = dayOf(res.as_of);
  const lines: string[] = [
    `Developer investments with a current price list - ${devAreaLabel(q)}${asOf ? `; newest price list dated ${asOf}` : ""}.`,
  ];
  const areaNote = devText(q.note, 200, true);
  if (areaNote) lines.push(`Area note: ${areaNote}`);

  const unnamed = finiteOrNull(res.unnamed_investments) ?? 0;
  const unnamedInSummary = s ? finiteOrNull(s.n_unnamed_investments) ?? 0 : 0;
  lines.push("");
  if (s) {
    const kinds = devKinds(s.units_by_kind);
    lines.push(
      `Area summary over all ${plural(finiteOrNull(s.n_investments) ?? 0, "investment")} in the area (not only this page): ${plural(finiteOrNull(s.n_units) ?? 0, "unit")} on offer${kinds ? ` (${kinds})` : ""}` +
      (unnamedInSummary === 1
        ? "; 1 of the investments belongs to an unnamed developer (a natural person or a partnership), counted here but never listed."
        : unnamedInSummary > 1
          ? `; ${unnamedInSummary} of the investments belong to unnamed developers (natural persons or partnerships), counted here but never listed.`
          : "."),
    );
    const median = finiteOrNull(s.pm2_median);
    const priced = finiteOrNull(s.pm2_median_n_addresses) ?? 0;
    const parts: string[] = [
      median != null
        ? `median ${plnWhole(median)} PLN/m² across ${devAddresses(priced, "priced ")}`
        : `no median PLN/m² (too few priced addresses, or one address dominates; ${priced} priced)`,
    ];
    const pm2Range = devRange(s.pm2_min, s.pm2_max);
    if (pm2Range) parts.push(`range ${pm2Range} PLN/m²`);
    const priceRange = devRange(s.price_min, s.price_max);
    if (priceRange) parts.push(`unit prices ${priceRange} PLN`);
    lines.push(`Prices: ${parts.join("; ")}.`);
    const withArea = finiteOrNull(s.area_mix?.n_units_with_area) ?? 0;
    const buckets = Object.entries(s.area_mix?.buckets ?? {})
      .filter(([, n]) => (finiteOrNull(n) ?? 0) > 0)
      .map(([b, n]) => `${DEVELOPER_AREA_BUCKET_LABELS[b] ?? devText(b, 10) ?? "?"} m²: ${n}`);
    if (withArea > 0 && buckets.length > 0) lines.push(`Unit areas (${plural(withArea, "unit")} with an area): ${buckets.join(", ")}.`);
  } else {
    lines.push("No area summary: too few investments with a current price list in the area (a summary needs at least three).");
  }
  if (unnamed > 0 && unnamedInSummary === 0) {
    lines.push(unnamed === 1
      ? "Not listed and not in the summary: 1 investment of an unnamed developer (a natural person or a partnership)."
      : `Not listed and not in the summary: ${plural(unnamed, "investment")} of unnamed developers (natural persons or partnerships).`);
  }

  if (data.length === 0) {
    lines.push("", q.investment_id != null
      ? `No listed investment with investment_id ${q.investment_id} in this area (the summary above still covers the whole area).`
      : opts.continued
        ? "No further investments on this page."
        : "No investments listed for this area. That is not a statement that nothing is being built.");
  } else {
    lines.push("", `Investments, ${circle ? "nearest first" : "most units first"}${opts.continued ? " (next page)" : ""}:`);
    data.forEach((r, i) => lines.push(`${i + 1}. ${devRow(r)}`));
    const unidentified = devUnidentifiedLine(data);
    if (unidentified) lines.push("", unidentified);
    if (res.pagination?.has_more === true) {
      const cursor = safeCursor(res.pagination.next_cursor);
      lines.push("", cursor
        ? `More investments exist. Next page: pass cursor="${cursor}" with the same area (teryt or location and street, or lat, lng and radiusKm) and investmentId (limit may differ). The cursor is opaque - pass it back unchanged - and the summary above covers all pages, so do not add pages up.`
        : "More investments exist than are listed: narrow the area or raise limit (max 50).");
    }
  }

  const c = res.corpus_coverage;
  if (c) {
    const gaps: string[] = [];
    const unlocated = finiteOrNull(c.unlocated);
    if (unlocated != null && unlocated > 0) gaps.push(`${devAddresses(unlocated)} with a price list but no location (matched to the area by locality name only, not in the figures)`);
    else if (unlocated == null && circle) gaps.push("addresses without a location cannot be placed in a circle and are not in the figures");
    const unmatched = finiteOrNull(c.unmatched_addresses) ?? 0;
    if (unmatched > 0) gaps.push(`${devAddresses(unmatched)} in the area could not be attached to an investment and are not in the figures`);
    const excluded = finiteOrNull(c.excluded_addresses) ?? 0;
    if (excluded > 0) gaps.push(`${devAddresses(excluded)} left out by quality checks or an outdated price list`);
    if (gaps.length > 0) lines.push("", `Coverage: ${gaps.join("; ")}.`);
  }

  lines.push("", DEVELOPER_INVESTMENTS_CLOSING);
  return lines.join("\n");
}
