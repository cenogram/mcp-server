import type {
  PermitsAreaResponse, DeveloperInvestmentsResponse, DeveloperInvestmentRow, DeveloperKindCounts,
  DeveloperPriceChange, DeveloperPriceChangeWindow, DeveloperUnitMix,
  PrimaryMarketAreaResponse, PrimaryMarketProject,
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

export function plural(n: number, word: string): string {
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

// A location that is not a direct cadastre match is said on its row; other or missing values carry no tag.
const PERMIT_LOCATION_TAGS = new Map([
  ["permit_register", "[located by the parcel number in the application; the number may be out of date]"],
  ["sheet_inferred", "[location inferred: number filed without its sheet; verify]"],
]);

// Defensive branch for a locked-response shape we do not expect.
const PERMITS_AREA_LOCKED_MESSAGE =
  "Area permit data was not returned: this caller is not entitled to it (it is available to API-key and OAuth callers and to accounts on a paid plan or an active trial). Nothing was charged.";

// Used only if the service omits its own note, so a result is never printed without a disclaimer.
const PERMITS_AREA_FALLBACK_NOTE =
  "Cases are building permits with an issued decision and notifications accepted without objection, registered since 2016 and located by parcel; pending cases and the outcome of a decision are not part of the data, so a short or empty list is never a statement that nothing is being built.";

export function dayOf(v: unknown): string | null {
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

  // Under a category filter an empty answer is only "no match": the circle may hold other categories.
  const categoryFiltered = kept !== null || removed !== null;
  if (parcels === 0 && total > 0) {
    lines.push("Parcels we hold in this circle: 0. The matched cases were located by the parcel number in their application.");
  } else if (parcels === 0) {
    lines.push(categoryFiltered
      ? "Parcels we hold in this circle: 0. No case matched these filters; without the category filter there may be cases here."
      : "Parcels we hold in this circle: 0. For these dates and works type that is no data for this area, not an absence of permits; try a nearby centre point.");
  } else if (parcels != null) {
    lines.push(`Parcels we hold in this circle: ${parcels.toLocaleString("en-US")}.`);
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
      const noParcelsLine = categoryFiltered
        ? "No cases listed: nothing matched these filters."
        : "No cases listed: for these dates and works type we hold no parcel data for this circle.";
      lines.push("", parcels === 0
        ? noParcelsLine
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
      const tag = PERMIT_LOCATION_TAGS.get(r.parcel_location_source ?? "");
      const cells = [permitDistanceCell(r.distance_m), ...permitCells(r as unknown as Record<string, unknown>), tag];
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
export const DEVELOPER_INVESTMENTS_LOCKED_MESSAGE =
  "Developer-investment data was not returned: this caller is not entitled to it (it is available to API-key and OAuth callers and to accounts on a paid plan or an active trial). Nothing was charged.";

export const DEVELOPER_INVESTMENTS_MALFORMED_MESSAGE =
  "The developer-investments service returned a response this tool could not read, so nothing can be said about the area. Try again later.";

// A result is never printed without it, and the order is no ranking.
const DEVELOPER_INVESTMENTS_CLOSING =
  "Prices are asking prices from developers' price lists, not transaction prices; the order of the list is not a ranking or an assessment of developers. Most price lists give no availability, so a listed unit may already be sold or reserved.";

// Printed once under the table, only when a row shows the thing it explains.
const DEVELOPER_CHANGE_NOTE =
  "Change of the median = the investment's median asking PLN/m² on the two days shown. It is the change of the median offer, not a price cut on the same flats (units sell, appear and are reclassified in between), and is computed from our history of price lists.";
const DEVELOPER_FIRST_PRICE_LIST_NOTE =
  "First price list = the earliest day in our history of price lists (it starts on 2026-04-01), not the day sales started.";
const DEVELOPER_MIX_NOTE =
  "Unit mix = units per floor-area bucket (a median is shown only when enough units are priced); a derived area is worked out by us, and units with an unknown area are in no bucket.";

// The last line of a non-empty list: how to reach the units of one investment.
const DEVELOPER_UNITS_HINT =
  "Units of one investment from this list: list_developer_investments(investmentId=N, units=true), N = its investment_id.";

// Names come from third-party price lists: one line, no table, link or emphasis characters, bounded length.
// keepParens is for our own prose (area note): without [ ] a "(...)" cannot form a link.
export function devText(v: unknown, max = 80, keepParens = false): string | null {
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

export function plnWhole(n: number): string {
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

// Only a verified company or cooperative is shown (natural persons never reach this list); NIP and KRS are digits only, else dropped.
const DEVELOPER_COMPANY_FORMS = new Set(["spzoo", "sa", "psa", "spoldzielnia"]);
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

const PRICE_CHANGE_REASON_TEXT: Record<string, string> = {
  no_history: "no history stored yet",
  stale_history: "stored history too old",
  younger_than_window: "listed for less than the window",
  no_comparable_address: "nothing comparable across the window",
};

const signedPct = (n: number): string => `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;

function devChangeWindow(days: number, w: DeveloperPriceChangeWindow | null | undefined, reason: unknown): string {
  const pct = finiteOrNull(w?.pct);
  const from = finiteOrNull(w?.from_pm2);
  const to = finiteOrNull(w?.to_pm2);
  const fromDate = dayOf(w?.from_date);
  const toDate = dayOf(w?.to_date);
  if (pct !== null && from !== null && to !== null && fromDate && toDate) {
    const addresses = finiteOrNull(w?.n_addresses) ?? 0;
    return `${days} days ${signedPct(pct)} (${plnWhole(from)} to ${plnWhole(to)} PLN/m², ${fromDate} to ${toDate}${addresses > 1 ? `, ${addresses} addresses` : ""})`;
  }
  const why = typeof reason === "string" ? PRICE_CHANGE_REASON_TEXT[reason] : undefined;
  return `${days} days n/a${why ? ` (${why})` : ""}`;
}

// null when the row carries no price_change at all (an older service); a window with no value says why.
function devChangeCell(c: DeveloperPriceChange | null | undefined): { text: string; hasValue: boolean } | null {
  if (!c || typeof c !== "object") return null;
  const d30 = devChangeWindow(30, c.d30, c.unavailable_reason?.d30);
  const d90 = devChangeWindow(90, c.d90, c.unavailable_reason?.d90);
  return { text: `change of the median: ${d30}; ${d90}`, hasValue: Boolean(c.d30 || c.d90) };
}

const DEVELOPER_MIX_LABELS: Record<string, string> = { "<40": "under 40 m²", "40-60": "40-60 m²", "60-80": "60-80 m²", ">=80": "80 m² and over" };

function devMixCell(m: DeveloperUnitMix | null | undefined): { text: string; hasBuckets: boolean } | null {
  if (!m || typeof m !== "object") return null;
  const buckets = (Array.isArray(m.buckets) ? m.buckets : []).flatMap((b) => {
    const label = DEVELOPER_MIX_LABELS[String(b?.range)];
    const units = finiteOrNull(b?.units) ?? 0;
    if (!label || units <= 0) return [];
    const median = finiteOrNull(b.median_pm2);
    const total = finiteOrNull(b.median_price_total);
    const stats = [median !== null ? `median ${plnWhole(median)} PLN/m²` : null, total !== null ? `unit price ${plnWhole(total)} PLN` : null].filter(Boolean);
    return [`${label}: ${units.toLocaleString("en-US")}${stats.length > 0 ? ` (${stats.join(", ")})` : ""}`];
  });
  const declared = finiteOrNull(m.area_source?.declared) ?? 0;
  const derived = finiteOrNull(m.area_source?.derived) ?? 0;
  const unknown = finiteOrNull(m.area_source?.unknown) ?? 0;
  const sources = [declared > 0 ? `${declared.toLocaleString("en-US")} stated` : null, derived > 0 ? `${derived.toLocaleString("en-US")} derived` : null, unknown > 0 ? `${unknown.toLocaleString("en-US")} unknown` : null].filter(Boolean);
  if (buckets.length === 0) return sources.length > 0 ? { text: "unit mix: no unit has a known area", hasBuckets: false } : null;
  return { text: `unit mix: ${buckets.join("; ")}${sources.length > 0 ? `; areas ${sources.join(", ")}` : ""}`, hasBuckets: true };
}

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
  cells.push(`${plural(finiteOrNull(r.n_units) ?? 0, "unit")} listed${kinds ? ` (${kinds})` : ""}`);
  const median = finiteOrNull(r.pm2_median);
  const range = devRange(r.pm2_min, r.pm2_max);
  if (median != null) cells.push(`median ${plnWhole(median)} PLN/m²${range ? ` (range ${range})` : ""}`);
  else if (range) cells.push(`${range} PLN/m² (no median: too few priced units)`);
  else cells.push("no price per m² stated");

  const change = devChangeCell(r.price_change);
  if (change) cells.push(change.text);
  const mix = devMixCell(r.unit_mix);
  if (mix) cells.push(mix.text);

  const first = dayOf(r.first_seen);
  const last = dayOf(r.price_list_date);
  if (first && last) {
    cells.push(r.first_seen_source === "price_list" ? `first price list ${first}, latest ${last}`
      : r.first_seen_source === "registry" ? `registered ${first} (not a price-list day), latest price list ${last}`
        : `in price lists ${first} to ${last}`);
  } else if (last) cells.push(`price list dated ${last}`);
  else if (dayOf(r.last_seen)) cells.push(`last seen ${dayOf(r.last_seen)}`);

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
      `Area summary over all ${plural(finiteOrNull(s.n_investments) ?? 0, "investment")} in the area (not only this page): ${plural(finiteOrNull(s.n_units) ?? 0, "unit")} listed${kinds ? ` (${kinds})` : ""}` +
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
    const trend = (["d30", "d90"] as const).flatMap((k) => {
      const w = s.price_change?.[k];
      const pct = finiteOrNull(w?.median_pct);
      return pct === null ? [] : [`${k === "d30" ? 30 : 90} days ${signedPct(pct)} (${plural(finiteOrNull(w?.n_investments) ?? 0, "investment")} with a history)`];
    });
    if (trend.length > 0) lines.push(`Change of the median asking PLN/m² per investment, median across the area: ${trend.join("; ")}.`);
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
    const notes = [
      data.some((r) => devChangeCell(r.price_change)?.hasValue) ? DEVELOPER_CHANGE_NOTE : null,
      data.some((r) => r.first_seen_source === "price_list" && dayOf(r.first_seen) && dayOf(r.price_list_date)) ? DEVELOPER_FIRST_PRICE_LIST_NOTE : null,
      data.some((r) => devMixCell(r.unit_mix)?.hasBuckets) ? DEVELOPER_MIX_NOTE : null,
    ].filter((n): n is string => n !== null);
    if (notes.length > 0) lines.push("", ...notes);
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
  if (data.length > 0) lines.push(DEVELOPER_UNITS_HINT);
  return lines.join("\n");
}

// ── Primary-market sales deeds within a radius (grouped by parcel) ──

// Defensive branch for a locked-response shape we do not expect.
const PRIMARY_MARKET_LOCKED_MESSAGE =
  "Primary-market data for an area was not returned: this caller is not entitled to it (it is available to API-key and OAuth callers and to accounts on a paid plan or an active trial). Nothing was charged.";

const PRIMARY_MARKET_MALFORMED_MESSAGE =
  "The primary-market service returned a response this tool could not read, so nothing can be said about the area. Try again later.";

// Used only if the service omits its own note, so a result is never printed without a disclaimer.
const PRIMARY_MARKET_FALLBACK_NOTE =
  "Figures are registered sales deeds of residential units, not units and not unsold supply. Only deeds the register marked as primary market count as such, so a low count can mean missing marks, and the latest months are under-counted because the register lags.";

// Cadastral codes only: the code alphabet, so free text cannot ride along (devText would strip the underscore).
function parcelIdText(v: unknown): string | null {
  return typeof v === "string" && /^[0-9A-Za-z_./-]{1,40}$/.test(v) ? v : null;
}

function countyCodeText(v: unknown): string | null {
  return typeof v === "string" && /^[0-9A-Za-z_]{1,10}$/.test(v) ? v : null;
}

// A median is shown only for the full and low_sample bands; anything else says why it is missing.
function primaryMedianText(median: unknown, nPriced: number, band: unknown): string {
  const m = finiteOrNull(median);
  if (m != null && (band === "full" || band === "low_sample")) {
    return `median ${plnWhole(m)} PLN/m² (${plural(nPriced, "priced deed")}${band === "low_sample" ? ", low sample" : ""})`;
  }
  return nPriced > 0
    ? `no median: only ${plural(nPriced, "priced deed")}, too few for a median`
    : "no median: no deed with a usable price";
}

function cleanTexts(values: unknown, max: number, each: number): string[] {
  if (!Array.isArray(values)) return [];
  return values.map((v) => devText(v, each)).filter((v): v is string => v !== null).slice(0, max);
}

function primaryProjectRow(p: PrimaryMarketProject): string {
  const cells: string[] = [];
  const id = parcelIdText(p.parcel_id);
  const number = devText(p.parcel_number, 20);
  cells.push(`parcel ${id ?? "(id not readable)"}${number ? ` (parcel no. ${number})` : ""}`);
  const streets = cleanTexts(p.streets, 10, 60);
  if (streets.length > 0) cells.push(`streets: ${streets.join(", ")}`);
  const buildings = cleanTexts(p.building_numbers, 10, 20);
  if (buildings.length > 0) cells.push(`building numbers: ${buildings.join(", ")}`);
  const first = dayOf(p.first_date);
  const last = dayOf(p.last_date);
  const span = first && last ? (first === last ? ` on ${first}` : `, ${first} to ${last}`) : "";
  cells.push(`${plural(finiteOrNull(p.deed_count) ?? 0, "primary deed")}${span}`);
  const area = finiteOrNull(p.median_usable_area_m2);
  const median = primaryMedianText(p.median_price_per_m2, finiteOrNull(p.n_priced) ?? 0, p.band);
  cells.push(area != null && finiteOrNull(p.median_price_per_m2) != null ? `${median}, median area ${area.toLocaleString("en-US")} m²` : median);
  const dist = permitDistanceCell(p.distance_m);
  if (dist) cells.push(`${dist} to the nearest deed`);
  return cells.join(" | ");
}

function primaryFreshnessLine(res: PrimaryMarketAreaResponse): string {
  const rows = Array.isArray(res.freshness) ? res.freshness : [];
  const known = res.freshness_state === "known" || (res.freshness_state == null && rows.length > 0);
  const parts = known
    ? rows.map((f) => {
        const code = countyCodeText(f?.county_code);
        const day = dayOf(f?.as_of);
        return code && day ? `${code}: ${day}${f.stale === true ? " (stale: recent months are probably missing)" : ""}` : null;
      }).filter((v): v is string => v !== null)
    : [];
  if (parts.length === 0) {
    return "Freshness: unknown. No county could be determined for this circle, or we hold no deed date for it, so a short or empty result is not evidence of a quiet market.";
  }
  return `Freshness, newest unit deed on file per county (any unit kind): ${parts.join("; ")}.`;
}

export function formatPrimaryMarketInArea(res: PrimaryMarketAreaResponse): string {
  if (res?.locked === true) return PRIMARY_MARKET_LOCKED_MESSAGE;
  // A malformed body must not read as "no sales": say that the answer is unreadable instead.
  if (!res?.window || !res.previous_window || !res.query || !Array.isArray(res.projects)) return PRIMARY_MARKET_MALFORMED_MESSAGE;

  const { query: q, window: w, previous_window: prev } = res;
  const denominator = finiteOrNull(res.unit_deeds_in_radius);
  const lines: string[] = [
    `Primary-market sales deeds of residential units within ${q.radius_km} km of ${q.lat}, ${q.lng}: current window ${w.from} to ${w.to} (${q.months} months), previous window ${prev.from} to ${prev.to}. Counts are registered deeds, not units sold and not unsold supply.`,
  ];

  if (denominator === 0) {
    lines.push(
      "",
      "Residential-unit deeds we hold in this circle across both windows, whatever their market mark: 0. We hold no residential-unit deed in this circle in either window; that does not prove nothing was sold. Try a longer `months`, a different centre point or a larger radiusKm (max 3).",
    );
  } else {
    const current = finiteOrNull(w.deed_count) ?? 0;
    const unknown = finiteOrNull(res.unknown_market_deed_count);
    lines.push(
      "",
      `Primary market, current window: ${plural(current, "deed")}; previous window: ${plural(finiteOrNull(prev.deed_count) ?? 0, "deed")}. The register lags by months, so the current window is under-counted next to the previous one: do not read the difference as a trend without the freshness below.`,
    );
    if (unknown != null) {
      lines.push(`Deeds with no market mark in the current window (neither primary nor secondary in the register): ${unknown.toLocaleString("en-US")}. Read them next to the primary count: a low primary count can mean missing marks, not missing sales.`);
    }
    if (denominator != null) {
      lines.push(`Residential-unit deeds we hold in this circle across both windows, whatever their market mark: ${denominator.toLocaleString("en-US")}.`);
    }
    lines.push(`Price, primary deeds in the current window (market-priced deeds only): ${primaryMedianText(w.median_price_per_m2, finiteOrNull(w.n_priced) ?? 0, w.band)}.`);

    const projects = res.projects;
    if (current === 0) {
      lines.push("", "No primary-market deed in the current window. That is not a statement that nothing was sold: see the unmarked count above and the freshness below.");
    } else if (projects.length === 0) {
      lines.push("", "No project is listed for the current window; its primary-market deeds are counted below as other.");
    } else {
      lines.push(
        "",
        `Projects, one per parcel, most deeds first${res.truncated === true ? ` (${projects.length} listed, more parcels qualified: use a smaller radiusKm or move the centre point to see the rest)` : ""}. A development on several parcels appears as several projects; ~N m is the distance from the centre to the parcel's nearest primary deed in the current window, not to the whole development.`,
      );
      projects.forEach((p, i) => lines.push(`${i + 1}. ${primaryProjectRow(p)}`));
    }
    const other = finiteOrNull(res.other_deed_count);
    if (other != null && current > 0) {
      lines.push("", `Primary-market deeds not in a listed project: ${other.toLocaleString("en-US")} (deeds on parcels not listed as a project, deeds without a parcel${res.truncated === true ? ", parcels beyond those listed" : ""}).`);
    }
  }

  lines.push("", primaryFreshnessLine(res));
  const asOf = dayOf(res.data_as_of);
  if (asOf) lines.push(`Data current as of ${asOf}.`);
  const note = typeof res.note === "string" && res.note.trim() ? res.note.trim() : PRIMARY_MARKET_FALLBACK_NOTE;
  lines.push("", `Note: ${note}`);
  return lines.join("\n");
}
