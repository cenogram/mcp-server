// Text answer of a transaction's deed record: three tables under the deed sheet's headers, the sheet columns the
// tables leave out with where to take them from, and a legend of cell states. Nothing is dropped silently.
import { DEED_OBJECT_ID_FIELD } from "../api-client.js";
import type { DeedRecord, DeedRecordObject, DeedRecordProperty, DeedRecordResponse } from "../api-client.js";
import { channelSrc } from "../transport-mode.js";
import { DEED_SHEET_SPEC, deedSheet, type DeedSheetKey } from "./spec.js";

// About 10k tokens: the size at which a common client starts warning, and well under its save-to-file threshold.
export const DEED_SHEET_MAX_CHARS = 30_000;

const SPEC = DEED_SHEET_SPEC;
const NOTES = SPEC.notes;
export const DEED_GATED_TEXT = SPEC.cellStates.gated.markerText;

/** Helper columns of the Obiekty table that the sheet does not have. */
export const DEED_HELPER_COLUMNS = { objectNo: "object_no", parcelNumber: "parcel_number", precinctName: "precinct_name" } as const;

// ── cells ────────────────────────────────────────────────────────────────

/** Reversible, nothing trimmed: `\` → `\\`, `|` → `\|`, a line feed → `\n`, a carriage return → `\r`. */
export function escapeDeedCell(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\n/g, "\\n").replace(/\r/g, "\\r");
}

type Row = Record<string, string>;

const text = (v: string | null | undefined): string => v?.trim() ?? "";
const num = (n: number | null | undefined): string => (n == null || !Number.isFinite(n) ? "" : String(n));

function column(id: string): { header: string; states?: string[] } {
  for (const s of SPEC.sheets) {
    const c = s.columns.find((x) => x.id === id);
    if (c) return c;
  }
  throw new Error(`deed sheet spec has no column ${id}`);
}

// The spec lists a state column's values in a fixed order; a missing one is a broken copy of the spec.
function stateText(id: string, index: number): string {
  const v = column(id).states?.[index];
  if (v === undefined) throw new Error(`deed sheet spec: column ${id} has no state ${index}`);
  return v;
}

const SUM_ONCE = { first: stateText("obj.sum_once", 0), repeat: stateText("obj.sum_once", 1) };
const KIND_STATE = { parcel: stateText("obj.kind", 0), building: stateText("obj.kind", 1), unit: stateText("obj.kind", 2) };

/** The sheet's wording for a code; a code outside the dictionary stays as written. */
function label(field: string, code: number | string | null | undefined): string {
  if (code == null || code === "") return "";
  const key = String(code);
  return SPEC.labels[field]?.[key] ?? key;
}

// ── price rules of the sheet ─────────────────────────────────────────────

type VatKind = "amount" | "rate" | "unknown";
const VAT_RATES = [5, 7, 8, 22, 23];

// Sources write both amounts and rates in the VAT field; only an amount may stand under a PLN heading.
function vatKind(vat: number | null | undefined, gross: number | null | undefined): VatKind | null {
  if (vat == null) return null;
  if (vat < 0) return "unknown";
  if (vat === 0) return "amount";
  if (vat < 1 || VAT_RATES.includes(vat)) return "rate";
  return gross != null && vat < gross ? "amount" : "unknown";
}

const vatAmount = (vat: number | null | undefined, gross: number | null | undefined): number | null =>
  vatKind(vat, gross) === "amount" ? vat! : null;

// Sums and differences of amounts with at most four decimals, without float noise.
const exact = (n: number): number => Number(n.toFixed(4));

const MAX_VAT_NOTES = 5;

function vatNote(title: string, items: readonly (readonly [number | null | undefined, number | null | undefined])[]): string | null {
  const seen = new Map<string, VatKind>();
  let more = false;
  for (const [vat, gross] of items) {
    const kind = vatKind(vat, gross);
    if (kind === null || kind === "amount") continue;
    const raw = String(vat);
    if (seen.has(raw)) continue;
    if (seen.size >= MAX_VAT_NOTES) more = true;
    else seen.set(raw, kind);
  }
  if (seen.size === 0) return null;
  const parts = [...seen].map(([raw, kind]) => `${raw} (${kind === "rate" ? NOTES.price.rate : NOTES.price.unknown})`);
  if (more) parts.push(NOTES.price.more);
  return `${title}: ${parts.join(", ")}`;
}

/** One slot per property when there are two or more ("-" for a gap); a single property gives its value or nothing. */
function positional(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return parts.map((p) => p || "-").join("; ");
}

/** Number inside a list: decimal comma, amounts with at least two decimals. */
function listNumber(n: number | null | undefined, money = false): string {
  const s = num(n);
  if (!s) return "";
  const [whole, frac = ""] = s.split(".");
  const fixed = money ? frac.padEnd(2, "0") : frac;
  return fixed ? `${whole},${fixed}` : whole!;
}

// ── price per m² ─────────────────────────────────────────────────────────

/** property_type 1: land without buildings. */
const UNBUILT_LAND = 1;
/** property_type 2, 3, 4 (building, developed land, unit): the types the below-5 000 zl entry covers. */
const BUILT_UP = [2, 3, 4];
const isBuiltUp = (type: number | null | undefined): boolean => type != null && BUILT_UP.includes(type);
/** market_type 1: primary market. */
const PRIMARY_MARKET = 1;
const PRICE_FLOOR = 5000n * 10_000n; // zl, in ten-thousandths
const FRACTION = /^(\d+)\s*\/\s*(\d+)$/;
const DECIMAL = /^(\d+)(?:\.(\d+))?$/;

type ShareClass = "full" | "partial" | "unreadable";

/** full = n/n with n above 0 or the number 1; partial = strictly between 0 and 1; the rest is unreadable. */
function shareClass(raw: string | null | undefined): ShareClass {
  const s = raw?.trim();
  if (!s) return "unreadable";
  const f = FRACTION.exec(s);
  if (f) {
    const [num, den] = [BigInt(f[1]!), BigInt(f[2]!)];
    if (den === 0n || num === 0n || num > den) return "unreadable";
    return num === den ? "full" : "partial";
  }
  const d = DECIMAL.exec(s);
  if (!d) return "unreadable";
  const whole = BigInt(d[1]!);
  const frac = d[2] ?? "";
  if (whole > 1n) return "unreadable";
  if (whole === 1n) return /^0*$/.test(frac) ? "full" : "unreadable";
  return /[1-9]/.test(frac) ? "partial" : "unreadable";
}

/** The unit rule's answer: where the amount to divide comes from. `unsplit`: the price also covers another unit and the deed does not split it. */
export type PriceBasis = "unit" | "property" | "deed" | "unsplit";

/** The quotient and the area it was divided by ("Pow. podstawy ceny za m²"); both empty unless the quotient exists. `amount` and `basis` are the rule's, also when a guard of the sheet empties the quotient. */
export interface PerM2 { value: string; area: string; amount: number | null; basis: PriceBasis | null }
const NO_PER_M2: PerM2 = { value: "", area: "", amount: null, basis: null };

/** Price / area rounded half up to 2 decimals on integers (a float would misround a tie); empty unless both are above 0. */
function pricePerArea(price: number | null | undefined, areaM2: number | null | undefined): PerM2 {
  if (price == null || areaM2 == null || !Number.isFinite(price) || !Number.isFinite(areaM2)) return NO_PER_M2;
  const p = BigInt(Math.round(price * 1e4));
  const a = BigInt(Math.round(areaM2 * 1e6));
  if (p <= 0n || a <= 0n) return NO_PER_M2;
  const cents = (p * 20000n + a) / (2n * a);
  return { value: `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`, area: num(areaM2), amount: price, basis: "deed" };
}

/** Voivodeship name from the first two digits of a county code; a code outside the table stays as written. */
export const voivodeshipName = (countyCode: string): string => label("voivodeship", countyCode.trim().slice(0, 2));

/** Sum of the parcels' m²; null when there is none or one has no m² value. */
function parcelsArea(distinct: readonly DeedRecordObject[]): number | null {
  const areas = distinct.filter((o) => o.kind === "parcel").map((o) => o.area_m2);
  return areas.length > 0 && areas.every((a) => a != null) ? exact(areas.reduce<number>((a, b) => a + b!, 0)) : null;
}

/** Sum of the properties' land areas in m²; null unless every property has one. */
function landAreaSum(props: readonly DeedRecordProperty[]): number | null {
  const areas = props.map((p) => p.land_area_m2);
  return areas.every((a) => a != null) ? exact(areas.reduce<number>((a, b) => a + b!, 0)) : null;
}

// ── the unit rule: which part of the deed price belongs to a unit ───────

const UNIT_RANK: Readonly<Record<number, number>> = { 1: 0, 2: 1, 3: 2, 4: 3, 6: 4, 5: 6 }; // a flat first, a garage last; no function ranks 5
const UNIT_FLAT = 1;
const UNIT_GARAGE = 5;

interface UnitHolder { share: string | null; price: number | null; unitCount: number }
/** A distinct unit of the deed: a copy written again (a key ending in "#<n>") is the same unit; `hasId`: it carries a registry id, shown or hidden. */
interface UnitFact { key: string; hasId: boolean; fn: number | null; area: number | null; price: number | null; holders: UnitHolder[] }
interface UnitPrice { unit: UnitFact | null; amount: number | null; basis: PriceBasis | null }

// An opaque key (`unit:#2`, identity hidden) numbers one object, so only a key with text before "#" loses its copy marker.
const OPAQUE_KEY = /^unit:#\d+$/;
const unitKey = (o: DeedRecordObject): string => o[DEED_OBJECT_ID_FIELD] ?? (OPAQUE_KEY.test(o.object_key) ? o.object_key : o.object_key.replace(/#\d+$/, ""));

const greater = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : Math.max(a, b));

/** Distinct units with the properties that hold them; copies of one key merge to their greatest function, area and price (a NULL loses). */
function unitFacts(props: readonly DeedRecordProperty[]): UnitFact[] {
  const merged = new Map<string, UnitFact>();
  for (const p of props) {
    const own = new Set<string>();
    for (const o of p.objects) {
      if (o.kind !== "unit") continue;
      const key = unitKey(o);
      own.add(key);
      const known = merged.get(key);
      if (!known) merged.set(key, { key, hasId: o[DEED_OBJECT_ID_FIELD] != null || OPAQUE_KEY.test(o.object_key), fn: o.unit_function ?? null, area: o.area_m2 ?? null, price: o.price ?? null, holders: [] });
      else {
        known.fn = greater(known.fn, o.unit_function ?? null);
        known.area = greater(known.area, o.area_m2 ?? null);
        known.price = greater(known.price, o.price ?? null);
      }
    }
    for (const key of own) merged.get(key)!.holders.push({ share: p.ownership_share, price: p.property_price, unitCount: own.size });
  }
  return [...merged.values()];
}

const unitRank = (fn: number | null): number => (fn === null ? 5 : UNIT_RANK[fn] ?? 5);

/** The unit that stands for the deed: by function, then the larger area (a missing one last), then key. */
function representativeUnit(units: readonly UnitFact[]): UnitFact | null {
  const before = (a: UnitFact, b: UnitFact): boolean => {
    if (unitRank(a.fn) !== unitRank(b.fn)) return unitRank(a.fn) < unitRank(b.fn);
    if (a.area !== b.area) return a.area !== null && (b.area === null || a.area > b.area);
    return a.key < b.key;
  };
  return units.reduce<UnitFact | null>((best, u) => (best === null || before(u, best) ? u : best), null);
}

/** Another unit = another (function, area) or a second registry id; copies without an id are not. */
const hasOtherUnit = (units: readonly UnitFact[]): boolean =>
  new Set(units.map((u) => `${u.fn ?? 0}|${u.area ?? 0}`)).size > 1 || units.filter((u) => u.hasId).length >= 2;

/** A split amount counts only as a plausible part of the deed price; equal to it beside another unit means nobody split it. */
function usable(amount: number | null, price: bigint, other: boolean): bigint | null {
  const a = amount === null ? null : tenThousandths(amount);
  return a !== null && a * 5n >= price && a <= price && (!other || a * 1000n < price * 999n) ? a : null;
}

/** An amount with more than two decimals goes to whole grosze, half up. */
const money = (n: number): number => {
  const t = tenThousandths(n);
  return t % 100n === 0n ? n : Number((t + 50n) / 100n) / 100;
};

interface RuleFacts { price: number | null; propertyCount: number; unsplittable: boolean; units: readonly UnitFact[] }

function unitPriceOf(f: RuleFacts, unit: UnitFact | null): UnitPrice {
  const gross = f.price === null ? null : tenThousandths(f.price);
  if (f.price === null || gross === null || gross <= 0n || f.units.length === 0) return { unit: null, amount: null, basis: null };
  const other = hasOtherUnit(f.units);
  const deed: UnitPrice = { unit, amount: f.price, basis: "deed" };
  if (f.units.length === 1 && f.propertyCount > 1) return deed;
  if (unit && !f.unsplittable && unit.holders.length === 1) {
    const holder = unit.holders[0]!;
    // Whole ownership: n/n or 1, or no share on a single-property deed.
    const whole = holder.share?.trim() ? shareClass(holder.share) === "full" : f.propertyCount === 1;
    if (whole) {
      if (usable(unit.price, gross, other) !== null) return { unit, amount: money(unit.price!), basis: "unit" };
      if (holder.unitCount === 1 && (other || f.propertyCount > 1) && usable(holder.price, gross, other) !== null) return { unit, amount: money(holder.price!), basis: "property" };
    }
  }
  return other ? { unit, amount: null, basis: "unsplit" } : deed;
}

/** The amount of the deed price that belongs to the deed's main unit, and where it comes from. */
function deedUnitPrice(f: RuleFacts): UnitPrice {
  const rep = representativeUnit(f.units);
  const r = unitPriceOf(f, rep);
  // Flats of different areas in one deed: no flat gets a price, whatever each one's own price says.
  const flats = f.units.filter((u) => u.fn === UNIT_FLAT);
  if (r.basis !== null && rep?.fn !== UNIT_GARAGE && flats.length >= 2 && new Set(flats.map((u) => u.area).filter((a) => a !== null)).size >= 2) {
    return { unit: rep, amount: null, basis: "unsplit" };
  }
  return r;
}

/** A transaction's price per m² as its "Transakcje" row takes it, from a deed record; empty for a cut answer. */
export function deedPricePerM2(d: DeedRecord): PerM2 {
  return pricePerM2(d, d.state === "loaded" ? d.properties : [], d.header?.price_gross ?? null, isComplete(d));
}

// A bare "1" does not mark a whole property in this rule, only n/n does.
const ONE_TO_ONE = /^\s*([1-9]\d*)\s*\/\s*\1\s*$/;
const WHOLE_MIN_PRICE = 1000n * 10_000n;

const isProperFraction = (share: string | null | undefined): boolean => {
  const f = FRACTION.exec(share?.trim() ?? "");
  return f !== null && BigInt(f[1]!) < BigInt(f[2]!);
};

/** The n/n properties of a deed that also sells a share of another one (an access road); empty = not such a deed. */
function wholeBesideShares(props: readonly DeedRecordProperty[]): DeedRecordProperty[] {
  if (!props.some((p) => isProperFraction(p.ownership_share))) return [];
  return props.filter((p) => ONE_TO_ONE.test(p.ownership_share ?? ""));
}

/** The whole property's own price when the deed splits it credibly (all stated prices add up); null = divide the deed price. */
function wholeAmount(price: number | null, own: number | null, props: readonly DeedRecordProperty[]): number | null {
  if (price == null || own == null || !Number.isFinite(price) || !Number.isFinite(own)) return null;
  const p = tenThousandths(price);
  const a = tenThousandths(own);
  if (a < WHOLE_MIN_PRICE || a * 5n < p || a * 1000n > p * 999n) return null;
  const diff = props.reduce((sum, x) => sum + (x.property_price != null && Number.isFinite(x.property_price) ? tenThousandths(x.property_price) : 0n), 0n) - p;
  return (diff < 0n ? -diff : diff) * 200n <= p ? money(own) : null;
}

/** One main unit's amount by its area (land shares may go with it), unbuilt land by its parcels or the deed's areas, a whole property sold with shares alone; every doubtful case is empty. */
function pricePerM2(d: DeedRecord, props: readonly DeedRecordProperty[], price: number | null, complete: boolean): PerM2 {
  // A skipped object (a second flat, a building) would change the quotient, so a record that lost objects gets none.
  if (!complete || props.length === 0) return NO_PER_M2;
  const uncertain = d.property_count_basis === "uncertain";
  const distinct = distinctObjects(props.flatMap((p) => p.objects));
  const counts = countKinds(distinct);
  const skipped = d.objects_skipped_count > 0;
  const units = unitFacts(props);
  if (units.length > 0) {
    // The rule runs first: its amount and basis stay known when a guard of the sheet empties the quotient.
    const r = deedUnitPrice({ price, propertyCount: props.length, unsplittable: uncertain || skipped, units });
    const known = { amount: r.amount, basis: r.basis };
    if (uncertain || skipped || r.amount === null || !r.unit) return { ...NO_PER_M2, ...known };
    // The unit's property is whole; every other one must be a fractional land share (it may carry the unit's building), never a whole house or a building without land.
    const fits = props.every((p) => {
      const c = countKinds(p.objects);
      const share = shareClass(p.ownership_share);
      return c.unit > 0 ? share === "full" : share === "partial" && (c.building === 0 || c.parcel > 0);
    });
    return fits ? { ...pricePerArea(r.amount, r.unit.area), ...known } : { ...NO_PER_M2, ...known };
  }
  if (uncertain || skipped) return NO_PER_M2;
  if (counts.building >= 1 || counts.parcel < 1 || props.some((p) => p.property_type !== UNBUILT_LAND)) return NO_PER_M2;
  const shares = props.map((p) => shareClass(p.ownership_share));
  if (shares.includes("unreadable")) return NO_PER_M2;
  const whole = wholeBesideShares(props);
  if (whole.length > 1) return NO_PER_M2; // two whole properties: no single area to divide by
  if (whole.length === 1) {
    const own = wholeAmount(price, whole[0]!.property_price, props);
    const q = pricePerArea(own ?? price, whole[0]!.land_area_m2);
    return own !== null && q.value ? { ...q, basis: "property" } : q;
  }
  // A share is priced by the area the deed states, since the parcels' sum is the whole.
  const declared = landAreaSum(props);
  return pricePerArea(price, shares.every((s) => s === "full") ? parcelsArea(distinct) ?? declared : declared);
}

interface PriceCheckFacts {
  propertiesKnown: boolean; // false: not loaded or an uncertain split, so the listed properties may not be all
  price: number | null;
  vat: number | null;
  primaryMarket: boolean;
  properties: readonly { price: number | null; vat: number | null; builtUp: boolean }[];
}

const tenThousandths = (n: number): bigint => BigInt(Math.round(n * 1e4));

/** Entries for "Uwagi", in order: price under 5 000 zl, price differing from the properties' sum, no VAT on the primary market. */
function priceCheckNotes(f: PriceCheckFacts): string[] {
  const out: string[] = [];
  const price = f.price != null && Number.isFinite(f.price) ? tenThousandths(f.price) : null;
  // Only flats, buildings and built-up land: cheap farmland, small shares and a type the registry does not name would make the entry noise.
  if (price !== null && price > 0n && price < PRICE_FLOOR && f.properties.some((p) => p.builtUp)) out.push(NOTES.price.belowFloor);
  if (price !== null && price > 0n && f.propertiesKnown && f.properties.length > 0) {
    const prices = f.properties.map((p) => (p.price != null && Number.isFinite(p.price) ? tenThousandths(p.price) : null));
    // A 0 next to a positive price is the "part of the price" entry already, so the sum check needs every price above 0.
    if (prices.every((p): p is bigint => p !== null && p > 0n)) {
      const diff = prices.reduce((a, b) => a + b, 0n) - price;
      if ((diff < 0n ? -diff : diff) * 100n > price) out.push(NOTES.price.sumMismatch);
    }
  }
  if (f.primaryMarket && f.vat == null && f.properties.every((p) => p.vat == null)) out.push(NOTES.price.vatMissing);
  return out;
}

// ── rows ─────────────────────────────────────────────────────────────────

interface Counts { parcel: number; building: number; unit: number }

// The registry id, else the key (as the sheet's other channels): a repeated source object (`#2`) is one object, id-less ones stay apart.
const objectIdentity = (o: DeedRecordObject): string => `${o.kind}|${o[DEED_OBJECT_ID_FIELD] ?? o.object_key}`;

const distinctObjects = (objects: readonly DeedRecordObject[]): DeedRecordObject[] => [...new Map(objects.map((o) => [objectIdentity(o), o])).values()];

/** The answer holds every property and object the record counts. */
function isComplete(d: DeedRecord): boolean {
  const received = d.properties.reduce((n, p) => n + p.objects.length, 0);
  return !d.truncated && d.properties.length >= d.properties_count && received >= d.objects_count;
}

function countKinds(objects: readonly DeedRecordObject[]): Counts {
  const keys = { parcel: new Set<string>(), building: new Set<string>(), unit: new Set<string>() };
  for (const o of objects) keys[o.kind]?.add(objectIdentity(o));
  return { parcel: keys.parcel.size, building: keys.building.size, unit: keys.unit.size };
}

/** The unit comes from a county rule, or the API read a ha value as m²; both get the sheet's assumed-m² note. */
const areaAssumed = (p: DeedRecordProperty): boolean => p.land_area_unit_basis === "county_rule" || p.land_area_m2_assumed === true;

interface TxValues {
  price: number | null;
  vat: number | null;
  transactionType: string;
  market: string;
  marketType: number | null;
  /** Type of the search row of a not loaded transaction; null when there is none or it has no type. */
  representativeType?: number | null;
  seller: string;
  buyer: string;
}

function txRow(d: DeedRecord, v: TxValues, complete: boolean): Row {
  const loaded = d.state === "loaded";
  const props = loaded ? d.properties : [];
  const objects = props.flatMap((p) => p.objects);
  const distinct = distinctObjects(objects);
  const checks = priceCheckNotes({
    propertiesKnown: loaded && complete && d.property_count_basis !== "uncertain", price: v.price, vat: v.vat, primaryMarket: v.marketType === PRIMARY_MARKET,
    properties: loaded
      ? props.map((p) => ({ price: p.property_price, vat: p.property_vat, builtUp: isBuiltUp(p.property_type) }))
      : v.representativeType == null ? [] : [{ price: null, vat: null, builtUp: isBuiltUp(v.representativeType) }],
  });
  // A 0 beside a positive property price is a part of the price kept in the total; all zeros is the source's way of writing "no split".
  const partZero = props.some((p) => p.property_price === 0) && props.some((p) => (p.property_price ?? 0) > 0);
  const notes = [
    v.price === 0 ? NOTES.price.zeroTx : null,
    partZero ? NOTES.price.zeroProperty : null,
    vatNote(NOTES.price.vatTx, [[v.vat, v.price]]),
    vatNote(NOTES.price.vatProperties, props.map((p) => [p.property_vat, p.property_price] as const)),
    vatNote(NOTES.price.vatObjects, distinct.map((o) => [o.vat, o.price] as const)),
    ...checks,
    props.some(areaAssumed) ? NOTES.area.assumedM2 : null,
  ].filter((n): n is string => !!n);
  // The deed states that change what the row holds lead the notes, as in the sheet.
  const stateNote = !loaded ? NOTES.state.notLoaded : d.property_count_basis === "uncertain" ? NOTES.state.uncertain : "";
  const vat = vatAmount(v.vat, v.price);
  const propertyVats = props.map((p) => vatAmount(p.property_vat, p.property_price));
  const vatSum = props.length > 0 && propertyVats.every((x) => x !== null) ? exact(propertyVats.reduce<number>((a, b) => a + b!, 0)) : null;
  const counts = countKinds(objects);
  const perM2 = pricePerM2(d, props, v.price, complete);
  // A list, sum or count over a cut answer would pass for the whole.
  const whole = (value: string): string => (loaded && complete ? value : "");
  // One property: a plain number; several: the list of its positions.
  const listOrNumber = (one: (p: DeedRecordProperty) => string, many: (p: DeedRecordProperty) => string): string =>
    props.length === 1 ? whole(one(props[0]!)) : whole(positional(props.map(many)));
  return {
    "tx.id": text(d.source_id) || d.id,
    "tx.number": d.transaction_number === d.source_id ? "" : text(d.transaction_number),
    "tx.deed_date": text(d.deed.date),
    "tx.transaction_type": v.transactionType,
    "tx.market": v.market,
    "tx.seller": v.seller,
    "tx.buyer": v.buyer,
    "tx.price_gross": num(v.price),
    "tx.vat": num(vat),
    "tx.price_net": vat !== null && v.price != null ? num(exact(v.price - vat)) : "",
    "tx.price_per_m2": perM2.value,
    "tx.price_per_m2_area": perM2.area,
    // A row without deed data has no properties, so `notes` holds only what its search row answers (price 0, VAT, checks); the state entry stays on a cut answer.
    "tx.notes": [stateNote, loaded ? whole(notes.join("; ")) : notes.join("; ")].filter(Boolean).join("; "),
    "tx.property_count": loaded ? num(d.property_count) : "",
    "tx.property_types": whole(positional(props.map((p) => label("propertyType", p.property_type)))),
    "tx.ownership_types": whole(positional(props.map((p) => label("ownershipType", p.ownership_type)))),
    "tx.shares": whole(positional(props.map((p) => text(p.ownership_share)))),
    "tx.property_prices": listOrNumber((p) => num(p.property_price), (p) => listNumber(p.property_price, true)),
    "tx.vat_properties_sum": whole(num(vatSum)),
    "tx.property_areas": listOrNumber((p) => num(p.land_area_m2), (p) => listNumber(p.land_area_m2)),
    "tx.parcel_count": whole(num(counts.parcel)),
    "tx.building_count": whole(num(counts.building)),
    "tx.unit_count": whole(num(counts.unit)),
  };
}

function propertyRow(p: DeedRecordProperty, complete: boolean): Row {
  const counts = countKinds(p.objects);
  const count = (n: number): string => (complete ? num(n) : "");
  return {
    "prop.lp": num(p.lp),
    "prop.property_type": label("propertyType", p.property_type),
    "prop.ownership_type": label("ownershipType", p.ownership_type),
    "prop.share": text(p.ownership_share),
    "prop.price_gross": num(p.property_price),
    "prop.vat": num(vatAmount(p.property_vat, p.property_price)),
    // Native value and unit as answered; the m² reading is in the Transakcje list, never converted here.
    "prop.area": num(p.land_area),
    "prop.area_unit": text(p.land_area_unit),
    "prop.area_note": areaAssumed(p) ? NOTES.area.assumedM2 : "",
    "prop.parcel_count": count(counts.parcel),
    "prop.building_count": count(counts.building),
    "prop.unit_count": count(counts.unit),
  };
}

const ID_GATE = `objects.${DEED_OBJECT_ID_FIELD}`;
const PARCEL_NUMBER_GATE = "objects.parcel_number";
const PRECINCT_NAME_GATE = "objects.precinct_name";
const MARKED_GATES: ReadonlySet<string> = new Set([ID_GATE, PARCEL_NUMBER_GATE, PRECINCT_NAME_GATE]);
// Object fields a cell is built from; a hidden field outside this list changes no cell.
const OBJECT_FIELDS_READ: ReadonlySet<string> = new Set([
  "kind", "area", "area_unit", "area_m2", "price", "vat", "address", "land_use", "mpzp", "building_type", "building_usable_area",
  "unit_function", "ancillary_area", "rooms", "floor",
]);

/** Hidden fields whose cells carry no marker: they would pass for "no value in the source". */
function unmarkedGates(gated: ReadonlySet<string>): number {
  let n = 0;
  for (const path of gated) {
    if (MARKED_GATES.has(path)) continue;
    const [scope, field] = path.split(".");
    if (scope !== "objects" || OBJECT_FIELDS_READ.has(field ?? "")) n++;
  }
  return n;
}

/** `first`: the first row of this object in the answer, the one to sum. */
function objectRow(p: DeedRecordProperty, o: DeedRecordObject, no: number, first: boolean, gated: ReadonlySet<string>): Row {
  const a = o.address;
  return {
    "obj.property_lp": num(p.lp),
    [DEED_HELPER_COLUMNS.objectNo]: String(no),
    "obj.kind": KIND_STATE[o.kind] ?? text(o.kind),
    "obj.id": gated.has(ID_GATE) ? DEED_GATED_TEXT : text(o[DEED_OBJECT_ID_FIELD]),
    "obj.sum_once": first ? SUM_ONCE.first : SUM_ONCE.repeat,
    [DEED_HELPER_COLUMNS.parcelNumber]: o.kind !== "parcel" ? "" : gated.has(PARCEL_NUMBER_GATE) ? DEED_GATED_TEXT : text(o.parcel_number),
    [DEED_HELPER_COLUMNS.precinctName]: o.kind !== "parcel" ? "" : gated.has(PRECINCT_NAME_GATE) ? DEED_GATED_TEXT : text(o.precinct_name),
    "obj.area": num(o.area),
    "obj.area_unit": text(o.area_unit),
    "obj.area_m2": num(o.area_m2),
    "obj.price": num(o.price),
    "obj.vat": num(vatAmount(o.vat, o.price)),
    "obj.city": text(a?.city),
    "obj.street": text(a?.street),
    "obj.building_number": text(a?.building_number),
    "obj.land_use": label("landUse", o.land_use),
    // One element may hold several designations separated by ";".
    "obj.mpzp": (o.mpzp ?? []).flatMap((m) => m.split(";")).map((m) => label("mpzp", m.trim())).filter(Boolean).join(", "),
    "obj.building_type": label("buildingType", o.building_type),
    "obj.usable_area": num(o.building_usable_area),
    "obj.usable_unit": o.building_usable_area == null ? "" : "m2",
    "obj.unit_function": label("unitFunction", o.unit_function),
    "obj.ancillary_area": num(o.ancillary_area),
    "obj.ancillary_unit": o.ancillary_area == null ? "" : "m2",
    "obj.rooms": num(o.rooms),
    "obj.floor": num(o.floor),
  };
}

// ── tables ───────────────────────────────────────────────────────────────

/** Columns each table can carry, in sheet order (ids of the spec, plus the helper columns of Obiekty). */
export const DEED_TABLE_COLUMNS: Record<DeedSheetKey, readonly string[]> = {
  tx: [
    "tx.deed_date", "tx.id", "tx.number", "tx.transaction_type", "tx.market", "tx.price_gross", "tx.vat", "tx.price_net", "tx.price_per_m2", "tx.price_per_m2_area",
    "tx.seller", "tx.buyer", "tx.property_count", "tx.property_types", "tx.ownership_types", "tx.shares", "tx.property_prices", "tx.vat_properties_sum",
    "tx.property_areas", "tx.parcel_count", "tx.building_count", "tx.unit_count", "tx.notes",
  ],
  prop: [
    "prop.lp", "prop.property_type", "prop.ownership_type", "prop.share", "prop.price_gross", "prop.vat", "prop.area", "prop.area_unit",
    "prop.area_note", "prop.parcel_count", "prop.building_count", "prop.unit_count",
  ],
  obj: [
    "obj.property_lp", DEED_HELPER_COLUMNS.objectNo, "obj.kind", "obj.id", "obj.sum_once", DEED_HELPER_COLUMNS.parcelNumber, DEED_HELPER_COLUMNS.precinctName,
    "obj.area", "obj.area_unit", "obj.area_m2", "obj.price", "obj.vat", "obj.city", "obj.street", "obj.building_number", "obj.land_use", "obj.mpzp",
    "obj.building_type", "obj.usable_area", "obj.usable_unit", "obj.unit_function", "obj.ancillary_area", "obj.ancillary_unit", "obj.rooms", "obj.floor",
  ],
};

const HELPERS: ReadonlySet<string> = new Set(Object.values(DEED_HELPER_COLUMNS));
const headerOf = (key: string): string => (HELPERS.has(key) ? key : column(key).header);
const quoted = (ids: readonly string[]): string => ids.map((id) => `"${headerOf(id)}"`).join(", ");

const SAME_LP = "the row number you give this transaction when you put several into one sheet (the same in all three tables)";
const SAME_ID = "\"ID transakcji\" of the Transakcje row";

// "02 <name>, 04 <name>, ...": the codes in front of a county code, so the reader names the voivodeship without guessing.
const VOIVODESHIP_CODES = Object.entries(SPEC.labels.voivodeship ?? {}).sort(([a], [b]) => (a < b ? -1 : 1)).map(([code, name]) => `${code} ${name}`).join(", ");

/** Sheet columns the tables never carry, with where to take them from. */
export const DEED_COLUMN_MAP: Record<DeedSheetKey, readonly (readonly [ids: readonly string[], source: string])[]> = {
  tx: [
    [["tx.lp"], SAME_LP],
    [["tx.deed_signature", "tx.same_signature_count"], "not available through this tool"],
    [["tx.county", "tx.municipality"], "the location of this transaction's search_transactions row"],
    [["tx.voivodeship"], `the voivodeship named by the first two digits of each działka "ID obiektu" (${VOIVODESHIP_CODES}), distinct values in row order joined with "; "`],
    [["tx.precinct"], "the four digits after the first dot of each działka \"ID obiektu\", distinct values joined with \"; \""],
    [["tx.precinct_name"], `the "${DEED_HELPER_COLUMNS.precinctName}" cells of the działka rows of Obiekty (the column is shown only when a row has a name), distinct values in row order joined with "; "`],
    [["tx.city", "tx.street", "tx.building_number"], "the address cells of the first Obiekty row that has an address: lokal rows first (in row order), then budynek, then działka"],
    [["tx.parcel_ids", "tx.building_id", "tx.unit_ids"], "\"ID obiektu\" of the distinct działka / budynek / lokal rows of Obiekty in row order, joined with \"; \""],
    [["tx.parcel_area_sum", "tx.unit_area_sum"], "the sum of \"Powierzchnia [m²]\" over the distinct działka / lokal rows; empty when one of them has no value"],
    [
      ["tx.parcel_area_full", "tx.parcel_area_partial", "tx.unit_area_full", "tx.unit_area_partial"],
      "that sum split by \"Udział\" of the object's property: a whole share (1/1) against a smaller one, 0 for a side with no object; both empty when the sum is empty, a share cannot be read, or one object sits under properties with shares on both sides",
    ],
    [
      ["tx.parcel_land_use", "tx.parcel_mpzp", "tx.building_type", "tx.unit_function"],
      "the distinct values of the distinct objects of that kind (Obiekty rows) in row order, joined with \"; \" (one value when they share it, MPZP compared as a set of designations); rows without a value are skipped; empty when none has one",
    ],
    [
      ["tx.unit_ancillary_area", "tx.unit_rooms", "tx.unit_floor"],
      "the distinct values of the distinct lokal rows in row order: one value as a plain number, two or more joined with \"; \" with a decimal comma; rows without a value are skipped; empty when none has one",
    ],
  ],
  prop: [[["prop.tx_lp"], SAME_LP], [["prop.tx_id"], SAME_ID]],
  obj: [[["obj.tx_lp"], SAME_LP], [["obj.tx_id"], SAME_ID]],
};

const LEFT_OUT_PARTIAL = " - only for the properties shown above: the other properties are not in this answer, so these lists cannot be completed from it";

interface Table { lines: string[]; empty: string[]; leftOut: readonly string[] }

/** One item per property: with very many properties these cells alone would pass the ceiling. */
const LIST_COLUMNS: readonly string[] = ["tx.property_types", "tx.ownership_types", "tx.shares", "tx.property_prices", "tx.property_areas"];

// A sheet column empty in every row is left out of the table and named below it, so wide tables stay small;
// of the helper columns only the precinct name is left out when empty.
function table(sheet: DeedSheetKey, rows: readonly Row[], leftOut: readonly string[] = []): Table {
  const keys = DEED_TABLE_COLUMNS[sheet].filter((k) => !leftOut.includes(k));
  const kept = keys.filter((k) => (HELPERS.has(k) && k !== DEED_HELPER_COLUMNS.precinctName) || rows.some((r) => r[k]));
  const line = (cells: readonly string[]): string => `| ${cells.join(" | ")} |`;
  return {
    lines: [
      line(kept.map((k) => escapeDeedCell(headerOf(k)))),
      `|${kept.map(() => "---").join("|")}|`,
      ...rows.map((r) => line(kept.map((k) => escapeDeedCell(r[k] ?? "")))),
    ],
    empty: keys.filter((k) => !kept.includes(k) && !HELPERS.has(k)),
    leftOut,
  };
}

// The Transakcje row may take at most this share of the ceiling before its list cells are left out.
const TX_ROW_SHARE = 0.2;

function txTable(row: Row, max: number): Table {
  const whole = table("tx", [row]);
  return whole.lines.join("\n").length <= max * TX_ROW_SHARE ? whole : table("tx", [row], LIST_COLUMNS);
}

// `partial`: fewer Nieruchomości rows are shown than the transaction has.
function columnMap(shown: Record<DeedSheetKey, Table | null>, partial = false): string[] {
  const lines = [`Columns of the deed sheet (template v${SPEC.templateVersion}) that are not in the tables above:`];
  for (const key of ["tx", "prop", "obj"] as const) {
    const name = deedSheet(key).name;
    const t = shown[key];
    if (!t) {
      lines.push(`${name}: no rows for this transaction.`);
      continue;
    }
    lines.push(`${name}:`);
    if (t.empty.length > 0) lines.push(`- ${quoted(t.empty)}: empty in every row shown`);
    if (t.leftOut.length > 0) lines.push(`- ${quoted(t.leftOut)}: left out for size; the matching Nieruchomości cells in "Lp. nieruchomości" order, joined with "; "${partial ? LEFT_OUT_PARTIAL : ""}`);
    for (const [ids, source] of DEED_COLUMN_MAP[key]) lines.push(`- ${quoted(ids)}: ${source}`);
  }
  return lines;
}

const LEGEND = [
  "Legend:",
  "- an empty cell: no value in the source; 0 is a zero stated by the source",
  `- "${DEED_GATED_TEXT}": hidden on your plan; a sheet column derived from a hidden cell cannot be filled`,
  `- "${column("tx.notes").header}" starting with "${NOTES.state.notLoaded}": the deed data of the whole row is not loaded, which says nothing about the source; "dane z wyszukiwarki" there means the transaction's search row (as search_transactions returns it), the source of the row's transaction type, market, party and price cells`,
  "- list cells (\"; \" between items) hold one item per property in \"Lp. nieruchomości\" order, \"-\" for a gap, and use a decimal comma; with one property the price and land area cells are a plain number with a dot, like other numbers",
  `- "${column("tx.price_per_m2").header}": the price of the deed's main unit (a flat first, then the larger area) over its area: the unit's own price, else its property's price, else the gross price of the transaction when no other unit is in the deed (shares in land may go with it); or the gross price over the plots' area of land without buildings (the area stated in the deed for a share other than 1/1); exception: one property sold whole beside shares in other land (e.g. an access road) is priced alone, that property's price when the stated prices make a credible split of the gross price, else the gross price, over its own area stated in the deed (empty when two or more properties are sold whole beside the shares; search results may show no price per m2 for it); that area is in "${column("tx.price_per_m2_area").header}"; both empty when the price also covers another unit and the deed does not split it, for a unit share other than 1/1, built-up land, a price of 0, a missing area, a cut answer or skipped objects`,
  `- ${DEED_HELPER_COLUMNS.objectNo}, ${DEED_HELPER_COLUMNS.parcelNumber} and ${DEED_HELPER_COLUMNS.precinctName} are not sheet columns; the same ${DEED_HELPER_COLUMNS.objectNo} under two properties is one object, and only its first row has "${column("obj.sum_once").header}" = "${SUM_ONCE.first}"`,
  "- in a cell, \\| is a pipe, \\\\ a backslash, \\n a line feed and \\r a carriage return; one space pads each side of a cell",
].join("\n");

// ── the answer ───────────────────────────────────────────────────────────

// Same wording as the web page: one generic source line.
const SOURCE_NAME = "Rejestr Cen Nieruchomości (dane urzędowe)";

function sourceLine(d: DeedRecord): string | null {
  const s = d.source;
  if (!s) return null;
  const raw = text(s.version_date);
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  const date = iso ? `${iso[3]}.${iso[2]}.${iso[1]}` : escapeDeedCell(raw);
  return date ? `Source: ${SOURCE_NAME}, stan na ${date}` : `Source: ${SOURCE_NAME}`;
}

function countLines(d: DeedRecord): string[] {
  const lines: string[] = [];
  const n = d.property_count;
  if (n != null) {
    lines.push(n > 1
      ? `This transaction has ${n} properties; a search_transactions row shows 1 of ${n}.`
      : `This transaction has ${n} ${n === 1 ? "property" : "properties"}.`);
  }
  if (d.property_count_basis === "reconstructed") lines.push("The property count is reconstructed, not confirmed.");
  if (d.property_count_basis === "uncertain") lines.push("The split into properties is uncertain: read the Nieruchomości rows as one possible reading.");
  if (d.header_mismatch.length > 0) {
    lines.push(`Header mismatch: the deed data and the search row differ in ${d.header_mismatch.map((f) => escapeDeedCell(String(f))).join(", ")}.`);
  }
  if (d.objects_skipped_count > 0) {
    lines.push(`Incomplete objects: ${d.objects_skipped_count} object${d.objects_skipped_count === 1 ? "" : "s"} of the source could not be read and ${d.objects_skipped_count === 1 ? "is" : "are"} not in the Obiekty table.`);
  }
  return lines;
}

function notLoaded(d: DeedRecord, max: number): string {
  const r = d.representative;
  const row = txRow(d, {
    price: r?.price_gross ?? null,
    vat: r?.vat ?? null,
    transactionType: label("transactionType", r?.transaction_type),
    market: label("marketType", r?.market_type),
    marketType: r?.market_type ?? null,
    representativeType: r?.property_type ?? null,
    seller: label("party", r?.seller_type),
    buyer: label("party", r?.buyer_type),
  }, false);
  const tx = table("tx", [row]);
  const render = (withSearchRow: boolean): string => {
    const lines = [
      `Deed record of transaction ${escapeDeedCell(d.id)}: not loaded.`,
      "The deed data of this transaction (its properties, shares, prices and objects) is not loaded, so there are no Nieruchomości or Obiekty rows. Empty cells below say nothing about the source.",
      "",
      `${deedSheet("tx").name}:`,
      ...tx.lines,
    ];
    if (r && withSearchRow) {
      const cells = [
        label("propertyType", r.property_type), label("ownershipType", r.ownership_type), text(r.ownership_share), num(r.property_area), num(r.property_price),
      ];
      lines.push(
        "",
        "Search row of this transaction (the type, party and price cells above come from it too). It describes one property and is not the deed's list of properties:",
        "| property_type | ownership_type | ownership_share | property_area [m2] | property_price [zl] |",
        "|---|---|---|---|---|",
        `| ${cells.map(escapeDeedCell).join(" | ")} |`,
      );
    } else if (r) {
      lines.push("", `The search row of this transaction (property type, ownership, share, area, price) is left out: the answer would pass the ceiling of ${max} characters.`);
    }
    lines.push("", ...columnMap({ tx, prop: null, obj: null }), "", LEGEND);
    return lines.join("\n");
  };
  // The search row is the only row that can be cut; the Transakcje row stays whole.
  const full = render(true);
  return full.length <= max ? full : render(false);
}

export interface DeedFormatOptions {
  /** Ceiling of the whole answer in characters. */
  maxChars?: number;
}

/** The deed record as text; an answer over the ceiling is cut at a row boundary (objects first, then properties) and says so. */
export function formatTransactionProperties(res: DeedRecordResponse, opts: DeedFormatOptions = {}): string {
  const d = res.data;
  if (!d) {
    return "Transaction id not found: no transaction with this id is held, so there is no deed record to show. Copy the id from a search_transactions result.";
  }
  const max = opts.maxChars ?? DEED_SHEET_MAX_CHARS;
  if (d.state !== "loaded") return notLoaded(d, max);

  const gated = new Set(res.gated_fields ?? []);
  const unmarked = unmarkedGates(gated);
  const complete = isComplete(d);
  const h = d.header;
  const tx = txTable(txRow(d, {
    price: h?.price_gross ?? null,
    vat: h?.vat ?? null,
    transactionType: label("transactionType", h?.transaction_type),
    market: label("marketType", h?.market_type),
    marketType: h?.market_type ?? null,
    seller: label("party", h?.seller_type),
    buyer: label("party", h?.buyer_type),
  }, complete), max);

  const propertyRows = d.properties.map((p) => propertyRow(p, complete));
  // One number per distinct object, in first-seen order: the key itself may hold an identifier and is never printed.
  const numbers = new Map<string, number>();
  const objectRows: { row: Row; property: number }[] = [];
  d.properties.forEach((p, i) => {
    for (const o of p.objects) {
      const id = objectIdentity(o);
      const first = !numbers.has(id);
      if (first) numbers.set(id, numbers.size + 1);
      objectRows.push({ row: objectRow(p, o, numbers.get(id)!, first, gated), property: i });
    }
  });
  const totalProperties = Math.max(d.properties_count, propertyRows.length);
  const totalObjects = Math.max(d.objects_count, objectRows.length);

  const head = [
    `Deed record of transaction ${escapeDeedCell(d.id)} (deed sheet template v${SPEC.templateVersion}).`,
    ...[sourceLine(d)].filter((l): l is string => l !== null),
    ...countLines(d),
    ...([...gated].some((g) => MARKED_GATES.has(g)) ? [`Hidden on your plan: cells showing "${DEED_GATED_TEXT}".`] : []),
    ...(unmarked > 0 ? [`Also hidden on your plan: ${unmarked} other field${unmarked === 1 ? "" : "s"}; ${unmarked === 1 ? "its" : "their"} cells are empty here, which says nothing about the source.`] : []),
    "",
    `${deedSheet("tx").name}:`,
    ...tx.lines,
  ];

  const render = (nProps: number, nObjs: number): string => {
    const props = propertyRows.slice(0, nProps);
    const objs = objectRows.filter((o) => o.property < nProps).slice(0, nObjs).map((o) => o.row);
    const propTable = props.length > 0 ? table("prop", props) : null;
    const objTable = objs.length > 0 ? table("obj", objs) : null;
    const lines = [...head, ""];
    lines.push(...(propTable ? [`${deedSheet("prop").name}:`, ...propTable.lines] : [`${deedSheet("prop").name}: no rows.`]), "");
    lines.push(...(objTable ? [`${deedSheet("obj").name}:`, ...objTable.lines] : [`${deedSheet("obj").name}: no rows.`]));
    if (!complete || props.length < totalProperties || objs.length < totalObjects) {
      lines.push(
        "",
        `Shown ${objs.length} of ${totalObjects} objects (${props.length} of ${totalProperties} properties). The rest cannot be fetched through this tool; the list is in the "XLSX do analizy" export of the search, which may be capped as well: https://cenogram.pl/ceny-transakcyjne?src=${channelSrc()}`
        + (complete ? "" : " Cells that need the complete lists (lists, sums and counts of Transakcje, counts of Nieruchomości) are left empty."),
      );
    }
    lines.push("", ...columnMap({ tx, prop: propTable, obj: objTable }, props.length < totalProperties), "", LEGEND);
    return lines.join("\n");
  };

  // Largest count in [0, limit] whose answer fits; the length grows with every row added.
  const fit = (limit: number, build: (n: number) => string): number => {
    let lo = 0;
    let hi = limit;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (build(mid).length <= max) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };

  const all = render(propertyRows.length, objectRows.length);
  if (all.length <= max) return all;
  if (render(propertyRows.length, 0).length <= max) {
    return render(propertyRows.length, fit(objectRows.length, (n) => render(propertyRows.length, n)));
  }
  return render(fit(propertyRows.length, (n) => render(n, 0)), 0);
}
