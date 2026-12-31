// Units of ONE developer investment (one line each, paged) and the asking-price history of one unit.
// Text from the price lists is third-party: devText strips table, link and emphasis characters.
import type {
  DeveloperUnitDetail, DeveloperUnitPriceSummary, DeveloperUnitResponse, DeveloperUnitRow, DeveloperUnitsInvestment,
  DeveloperUnitsResponse,
} from "../api-client.js";
import { finiteOrNull } from "./shared.js";
import {
  DEVELOPER_INVESTMENTS_LOCKED_MESSAGE, DEVELOPER_INVESTMENTS_MALFORMED_MESSAGE, dayOf, devText, plnWhole, plural,
} from "./permits-investments.js";

const UNITS_DEFAULT_LIMIT = 50;
const HEADER_ADDRESSES_SHOWN = 5;
const SERIES_POINTS_SHOWN = 60;

// The id is echoed into text the model reads and passed back as a path segment, so only the opaque URL-safe alphabet gets through.
const SAFE_UNIT_ID = /^[A-Za-z0-9_-]{4,400}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const UNITS_CLOSING = "Asking prices from the developer's price list, not transaction prices; do not match a unit to a registered deed. Most price lists give no availability, so a listed unit may already be sold or reserved.";
const DERIVED_AREA_NOTE = "Derived m² = worked out by us, not stated by the developer.";
const EXCLUDED_NOTE = "Excluded from medians = listed here but not counted in the area medians and ranges.";

const day = (v: unknown): string | null => {
  const d = dayOf(v);
  return d !== null && DAY_RE.test(d) ? d : null;
};

function investmentIdOf(inv: DeveloperUnitsInvestment | null | undefined): number | null {
  const id = finiteOrNull(inv?.investment_id);
  return id !== null && Number.isInteger(id) && id > 0 ? id : null;
}

function investmentLine(inv: DeveloperUnitsInvestment, id: number, what: string): string {
  const cells = [`${devText(inv.name) ?? "no investment name in the price list"} (investment_id ${id})`];
  const brand = devText(inv.brand?.name, 60);
  if (brand) cells.push(`brand: ${brand}`);
  const locality = devText(inv.locality, 60);
  if (locality) cells.push(locality);
  // The corpus-wide as_of is not this investment's date, so it is never used as a fallback.
  const date = day(inv.price_list_date);
  return `${what} ${cells.join(" | ")}${date ? `; newest price list dated ${date}` : ""}.`;
}

function buildingsLine(inv: DeveloperUnitsInvestment): string | null {
  const shown = (Array.isArray(inv.addresses) ? inv.addresses : [])
    .map((a) => devText(a, 80))
    .filter((a): a is string => a !== null)
    .slice(0, HEADER_ADDRESSES_SHOWN);
  if (shown.length === 0) return null;
  const total = finiteOrNull(inv.addresses_total) ?? shown.length;
  return `Buildings: ${shown.join("; ")}${total > shown.length ? ` (and ${total - shown.length} more)` : ""}.`;
}

function areaCell(u: { area_m2: number | null; area_source: string }): string {
  const area = finiteOrNull(u.area_m2);
  if (area === null) return "area unknown";
  const source = devText(u.area_source, 12);
  return `${Number(area.toFixed(1))} m²${source && source !== "unknown" ? ` (${source})` : ""}`;
}

function priceCells(u: { price_total: number | null; price_pm2: number | null }): string[] {
  const total = finiteOrNull(u.price_total);
  const pm2 = finiteOrNull(u.price_pm2);
  return [total !== null ? `${plnWhole(total)} PLN` : "no total price", ...(pm2 !== null ? [`${plnWhole(pm2)} PLN/m²`] : [])];
}

function exclusionCell(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v === "ancillary") return "excluded from medians (ancillary)";
  if (v === "inconsistent_pm2") return "excluded from medians (implausible price)";
  return "excluded from medians";
}

// What the price did since the first price in our data; null when the response carries no history.
function changeCell(h: DeveloperUnitPriceSummary | null | undefined): string | null {
  if (!h || typeof h !== "object") return null;
  const changes = finiteOrNull(h.changes) ?? 0;
  const first = day(h.first_date);
  if (changes === 0) return first ? `price unchanged since ${first}` : null;
  const pct = finiteOrNull(h.pct_since_first);
  const firstTotal = finiteOrNull(h.first_price_total);
  const lead = pct !== null ? `${pct > 0 ? "+" : ""}${pct.toFixed(1)}% vs first price` : "price changed vs first price";
  return `${lead}${firstTotal !== null ? ` ${plnWhole(firstTotal)} PLN` : ""}${first ? ` (${first})` : ""}, ${plural(changes, "change")}`;
}

// The unit_id is printed only where the history is worth a call: a price moved or the unit left the list and came back.
function unitLine(u: DeveloperUnitRow): { text: string; withId: boolean } {
  const cells: string[] = [];
  const label = devText(u.label, 40);
  cells.push(label ? `unit ${label}` : "unit without a number");
  const address = devText(u.address, 80);
  if (address) cells.push(address);
  cells.push(areaCell(u));
  const rooms = devText(u.rooms, 12);
  if (rooms) cells.push(`rooms ${rooms}`);
  const floor = devText(u.floor, 12);
  if (floor) cells.push(`floor ${floor}`);
  cells.push(...priceCells(u));
  const change = changeCell(u.price_history);
  if (change) cells.push(change);
  const excluded = exclusionCell(u.excluded_from_stats);
  if (excluded) cells.push(excluded);
  const moved = (finiteOrNull(u.price_history?.changes) ?? 0) > 0;
  const returned = Array.isArray(u.price_history?.withdrawn_periods) && u.price_history.withdrawn_periods.length > 0;
  const withId = (moved || returned) && typeof u.unit_id === "string" && SAFE_UNIT_ID.test(u.unit_id);
  if (withId) cells.push(`unit_id ${u.unit_id}`);
  return { text: cells.join(" | "), withId };
}

function pagingLine(res: DeveloperUnitsResponse, id: number): string {
  const { page, limit, total, pages } = res.pagination;
  if (total === 0) return "No units listed in the latest price lists of this investment.";
  if (res.data.length === 0) {
    return `Page ${page} is beyond the last page: ${plural(total, "unit")} listed in ${plural(pages, "page")}. Read ${pages === 1 ? "page=1" : `page=1 to page=${pages}`}.`;
  }
  const from = (page - 1) * limit + 1;
  const to = from + res.data.length - 1;
  const range = `Page ${page} of ${pages} (${from === to ? `unit ${from}` : `units ${from}-${to}`} of ${total}).`;
  if (page >= pages) return `${range} This is the last page.`;
  const call = `list_developer_investments(investmentId=${id}, units=true, page=${page + 1}${limit !== UNITS_DEFAULT_LIMIT ? `, limit=${limit}` : ""})`;
  return `${range} Next page: ${call}; read pages up to ${pages} to get every unit.`;
}

function validPagination(p: unknown): p is DeveloperUnitsResponse["pagination"] {
  if (!p || typeof p !== "object") return false;
  const { page, limit, total, pages } = p as Record<string, unknown>;
  return [page, limit, total, pages].every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0) && (limit as number) >= 1 && (page as number) >= 1;
}

// One line per unit, then paging and notes once. The numbering continues across pages.
export function formatDeveloperInvestmentUnits(res: DeveloperUnitsResponse): string {
  if (res?.locked === true) return DEVELOPER_INVESTMENTS_LOCKED_MESSAGE;
  const id = investmentIdOf(res?.investment);
  if (!res || id === null || !Array.isArray(res.data) || res.data.some((r) => r == null || typeof r !== "object") || !validPagination(res.pagination)) {
    return DEVELOPER_INVESTMENTS_MALFORMED_MESSAGE;
  }
  const lines: string[] = [investmentLine(res.investment!, id, "Listed units in")];
  const buildings = buildingsLine(res.investment!);
  if (buildings) lines.push(buildings);
  lines.push("", pagingLine(res, id));

  const start = (res.pagination.page - 1) * res.pagination.limit;
  const rendered = res.data.map(unitLine);
  if (rendered.length > 0) lines.push("", ...rendered.map((r, i) => `${start + i + 1}. ${r.text}`));

  const notes: string[] = [];
  if (rendered.some((r) => r.withId)) notes.push("For a unit's full price history pass its unit_id unchanged with investmentId as unitId; unit_id is shown for units whose price changed or that left the price list and came back.");
  if (res.data.some((u) => u.area_source === "derived")) notes.push(DERIVED_AREA_NOTE);
  if (res.data.some((u) => u.excluded_from_stats != null)) notes.push(EXCLUDED_NOTE);
  if (notes.length > 0) lines.push("", ...notes);
  lines.push("", UNITS_CLOSING);
  return lines.join("\n");
}

function seriesRows(u: DeveloperUnitDetail): string[] {
  const points = Array.isArray(u.price_history?.points) ? u.price_history.points : [];
  const shown = points.slice(-SERIES_POINTS_SHOWN);
  const rows = shown.map((p) => {
    const from = day(p?.from) ?? "?";
    const to = p?.to == null ? "now" : day(p.to) ?? "?";
    return `${from} to ${to}: ${priceCells(p ?? { price_total: null, price_pm2: null }).join(", ")}`;
  });
  const lines = ["Asking price over time, oldest first (first day of the price to the first day without it):"];
  if (points.length > shown.length) lines.push(`(${plural(points.length - shown.length, "earlier row")} left out)`);
  lines.push(...rows.map((r, i) => `${points.length - shown.length + i + 1}. ${r}`));
  return lines;
}

function withdrawnLines(u: DeveloperUnitDetail): string[] {
  const periods = Array.isArray(u.price_history?.withdrawn_periods) ? u.price_history.withdrawn_periods : [];
  const text = periods
    .map((p) => (day(p?.from) && day(p?.to) ? `${day(p.from)} to ${day(p.to)}` : null))
    .filter((p): p is string => p !== null);
  return text.length > 0 ? [`Off the price list between two offers: ${text.join("; ")} (it came back).`] : [];
}

function statusLine(u: DeveloperUnitDetail): string {
  const since = day(u.withdrawn_since);
  if (since || u.status === "withdrawn") return `Status: withdrawn${since ? `, left the price list on ${since}` : ""}. The prices below are the last ones it had.`;
  const status = devText(u.status, 40);
  return status ? `Status in the price list: ${status}.` : "Status: not stated in the price list.";
}

function seriesSummary(h: DeveloperUnitPriceSummary): string {
  const changes = finiteOrNull(h.changes) ?? 0;
  const first = day(h.first_date);
  if (changes === 0) return `The asking price has not changed${first ? ` since ${first}` : ""}.`;
  const pct = finiteOrNull(h.pct_since_first);
  const firstTotal = finiteOrNull(h.first_price_total);
  const last = day(h.last_change_date);
  const base = `${firstTotal !== null ? ` ${plnWhole(firstTotal)} PLN` : ""}${first ? ` (${first})` : ""}`;
  return `${plural(changes, "price change")} since the first price${base}${pct !== null ? `: ${pct > 0 ? "+" : ""}${pct.toFixed(1)}%` : ""}${last ? `; the latest took effect on ${last}` : ""}.`;
}

// The full series of one unit: every distinct asking price with its dates, then the summary.
export function formatDeveloperInvestmentUnit(res: DeveloperUnitResponse): string {
  if (res?.locked === true) return DEVELOPER_INVESTMENTS_LOCKED_MESSAGE;
  const id = investmentIdOf(res?.investment);
  const u = res?.unit;
  if (!res || id === null || !u || typeof u !== "object" || !u.price_history || typeof u.price_history !== "object") return DEVELOPER_INVESTMENTS_MALFORMED_MESSAGE;

  const label = devText(u.label, 40);
  const lines: string[] = [investmentLine(res.investment!, id, `Asking-price history of ${label ? `unit ${label}` : "a unit without a number"} in`)];
  const where = [devText(u.address, 80), areaCell(u)];
  const rooms = devText(u.rooms, 12);
  if (rooms) where.push(`rooms ${rooms}`);
  const floor = devText(u.floor, 12);
  if (floor) where.push(`floor ${floor}`);
  const excluded = exclusionCell(u.excluded_from_stats);
  if (excluded) where.push(excluded);
  lines.push(where.filter(Boolean).join(" | "), statusLine(u), "", ...seriesRows(u), ...withdrawnLines(u));

  lines.push("", seriesSummary(u.price_history));
  if (u.area_source === "derived") lines.push(DERIVED_AREA_NOTE);
  if (u.excluded_from_stats != null) lines.push(EXCLUDED_NOTE);
  lines.push("", UNITS_CLOSING);
  return lines.join("\n");
}
