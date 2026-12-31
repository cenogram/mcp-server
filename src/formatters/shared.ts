import {
  PROPERTY_TYPES, MARKET_TYPES, TRANSACTION_TYPES, OWNERSHIP_TYPES, PARTY_TYPES, LAND_USES, UNIT_FUNCTIONS,
  PLAN_DESIGNATION_SOURCE_NOTE, MPZP_DESIGNATION_LABELS, MPZP_DESIGNATION_SENTINELS,
  PARCEL_INFERRED_NOTE, PARCEL_OTHER_DEED_NOTE, POINT_ADDRESS_NOTE,
} from "../mappings.js";
import { oneLine as collapseToOneLine } from "../sanitize-input.js";

// Render null or undefined as unclassified so missing values are not mistaken for a market type.
export function marketLabel(marketType: number | null | undefined): string {
  if (marketType == null) return "Market: not classified in the deed";
  return MARKET_TYPES[marketType] || `Market ${marketType}`;
}

// One plan-designation code, with the sentinel codes (recorded absence / "other") disambiguated so
// they are not read as a real zoning symbol. Non-sentinel codes render raw (they are filter values).
function planDesignationCode(code: string): string {
  if (!MPZP_DESIGNATION_SENTINELS.has(code)) return code;
  const label = MPZP_DESIGNATION_LABELS[code];
  return label ? `${code} (${label})` : code;
}

// Cross-link shown once on a transaction list when ≥1 row carries building data — tells the LLM the
// transaction id can be expanded into a per-building split via the layer tool.
export const BUILDING_BREAKDOWN_TIP =
  'Tip: call get_transaction_layer(transaction_id, layer="buildings") for per-building detail (footprint, storeys, est. area).';

// Flood-hazard category → return-period note. high = most frequent flood, low = rarest.
// Used both inline (search list) and in the per-parcel breakdown. Neutral wording — never asserts safety.
export const FLOOD_RISK_NOTE: Record<string, string> = {
  high: "~1-in-10-year",
  medium: "~1-in-100-year",
  low: "~1-in-500-year",
};

// Heritage status → short meaning note. listed = a protected monument on/at the parcel itself;
// zone = the parcel lies within a protected urban layout or the designated surroundings of a monument.
// Used both inline (search list) and in the per-parcel breakdown. Neutral wording — never asserts
// that a property without a detected listing is free of heritage protection.
export const HERITAGE_STATUS_NOTE: Record<string, string> = {
  listed: "protected monument on/at the parcel",
  zone: "within a protected urban layout or monument surroundings",
};

// Indicative-data disclaimer rendered with heritage output.
export const HERITAGE_DISCLAIMER =
  "Indicative data — the regional heritage conservator makes the final, binding determination.";

// Landslide-hazard category → readable meaning, from official landslide-hazard maps (1:10,000 scale).
// Used both inline (search list) and in the per-parcel breakdown. Neutral wording — never asserts
// safety; an intersection means the parcel overlaps a mapped hazard area, not that the parcel itself
// is a landslide.
export const LANDSLIDE_RISK_NOTE: Record<string, string> = {
  landslide: "a mapped landslide area",
  threatened: "an area threatened by mass movements",
};

// Market-price methodology caveat. Median/avg price aggregates exclude
// fractional ownership shares and non-market deeds; transaction counts/coverage stay full.
// Reused in tool descriptions (tools/) and rendered into price-tool output.
export const MARKET_CAVEAT =
  "Median/average prices exclude fractional shares and non-market deeds; counts and coverage include all.";
// Price per m² medians also leave out a deed whose price covers other property and cannot be split off.
export const MARKET_CAVEAT_PER_M2 =
  "Median/average prices exclude fractional shares, non-market deeds and deeds whose price also covers other property and cannot be split off; counts and coverage include all.";

// ── Primitives ──────────────────────────────────────────────────────

export function formatPLN(value: number | null | undefined): string {
  if (value == null) return "N/A";
  return new Intl.NumberFormat("pl-PL", {
    style: "currency",
    currency: "PLN",
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatArea(m2: number | null | undefined): string {
  if (m2 == null) return "N/A";
  if (m2 === 0) return "0 m\u00B2";
  return `${new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 1 }).format(m2)} m\u00B2`;
}

export function formatNumber(value: number | null | undefined): string {
  if (value == null) return "N/A";
  return new Intl.NumberFormat("pl-PL").format(value);
}

// Like formatPLN but keeps up to 2 decimals - for small per-m² values (e.g. monthly rent
// ~60-80 PLN) where rounding to whole złoty would make a displayed "× 12" not add up.
export function formatPLNExact(value: number | null | undefined): string {
  if (value == null) return "N/A";
  return new Intl.NumberFormat("pl-PL", {
    style: "currency",
    currency: "PLN",
    maximumFractionDigits: 2,
  }).format(value);
}

// Sub-100 land: 2 decimals, since formatPLN's whole złoty collapses such prices to one digit.
// zł/ha divides what zł/m² divides (the deed price if the API names no amount); "≈" = not the registry area.
function formatLandPricePerM2Exact(f: FormattableFields, exact: number): string {
  const prefix = f.parcel_area_geom_corrected === true ? "≈ " : "";
  const amount = toNum(f.price_m2_amount) ?? toNum(f.price_gross);
  const area = toNum(f.parcel_area);
  const perHa = amount != null && area != null && area > 0 ? (amount / area) * 10000 : null;
  const haPart = perHa != null ? ` (≈ ${formatPLN(perHa)}/ha)` : "";
  return `Price/m²: ${prefix}${formatPLNExact(exact)}${haPart}${priceM2BasisNote(f)}`;
}

// `unsplit`: another unit shares the deed price and the deed does not split it, so there is no price/m².
export const PRICE_M2_UNSPLIT_NOTE =
  "Price/m\u00B2: not computed, the deed price also covers another unit; do not divide it by the area";

// Tag for a price/m² that divides only a part of the deed price (`Price` is the whole deed). A plain
// `deed` price needs none; an unknown basis is tagged only when its amount is below the deed price.
export function priceM2BasisNote(
  f: { price_gross?: number | string | null; price_m2_amount?: number | string | null; price_m2_amount_basis?: string | null },
): string {
  const basis = f.price_m2_amount_basis;
  const amount = toNum(f.price_m2_amount);
  if (typeof basis !== "string" || amount == null || basis === "deed" || basis === "unsplit") return "";
  if (basis === "unit") return ` [from this unit's price in the deed: ${formatPLN(amount)}]`;
  if (basis === "property") return ` [from this property's price in the deed: ${formatPLN(amount)}]`;
  const gross = toNum(f.price_gross);
  return gross != null && amount < gross ? ` [from part of the deed price: ${formatPLN(amount)}]` : "";
}

// ── Sample size and data date ──────────────────────────────────────

// The YYYY-MM-DD part of a date or ISO timestamp; null when there is none to print.
export function isoDay(value: unknown): string | null {
  return typeof value === "string" ? (/^\d{4}-\d{2}-\d{2}/.exec(value)?.[0] ?? null) : null;
}

// For dates taken over all matching deeds, which is a wider set than the market median beside them.
export const NEWEST_DEED_NOTE = "newest matching deed";

// With a requested end date the newest transaction shows where the filter ends, not how fresh the data is.
export function dataDateLine(date: unknown, opts: { endDateRequested?: boolean; note?: string } = {}): string | null {
  const day = isoDay(date);
  if (!day) return null;
  const label = opts.endDateRequested ? "Newest transaction counted" : "Transaction data as of";
  return `${label}: ${day}${opts.note ? ` (${opts.note})` : ""}`;
}

// The small-sample flag comes only from the API: an absent flag or size prints nothing about it.
export function sampleParts(n: number | null | undefined, lowSample: boolean | undefined): string[] {
  return [n != null ? `n=${formatNumber(n)}` : null, lowSample ? "small sample" : null].filter((p): p is string => p !== null);
}

// " (n=12, small sample)" to append to a figure, or "" when there is nothing to say.
export function sampleSuffix(n: number | null | undefined, lowSample: boolean | undefined): string {
  const parts = sampleParts(n, lowSample);
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}

// ── Shared transaction formatting ──────────────────────────────────

// Address fields can hold line breaks; a stray "\n" splits a row. Collapse whitespace runs to one
// space; null stays null, non-strings pass through untouched so malformed data never throws.
export function oneLine(v: unknown): string | null {
  if (typeof v === "string") return collapseToOneLine(v);
  return v == null ? null : (v as string);
}

export interface FormattableFields {
  // Transaction id (UUID). Surfaced for EVERY transaction: the model uses it both to
  // call get_transaction_layer(id, "buildings") and to build a cenogram.pl deep link (#...&tx=<id>). Kept
  // optional so callers that don't pass it stay unaffected.
  id?: string;
  // Nullable: the registry has deeds without a date; only the compact renderer handles null.
  transaction_date: string | null;
  property_type: number;
  transaction_type?: number | null;
  market_type: number | null;
  // NUMERIC columns arrive as decimal strings; the renderers coerce them with toNum().
  price_gross: number | string | null;
  usable_area_m2: number | string | null;
  price_per_m2: number | string | null;
  // Part of the deed price that price_per_m2 divides, and what that part is. Open enum: absent on an
  // older API; unit / property / deed / unsplit today, any other value is read as "another basis".
  price_m2_amount?: number | string | null;
  price_m2_amount_basis?: string | null;
  // 2-decimal price/m² for sub-100 land + parcel area from the cadastral outline. Optional: list
  // rows carry them, spatial features do not, so the renderer gates on presence. NUMERIC → string.
  price_per_m2_exact?: number | string | null;
  parcel_area_cadastral?: number | string | null;
  rooms: number | null;
  floor: number | null;
  district: string | null;
  street: string | null;
  // Provenance of `street`: 'rcn' = from the notarial deed/registry;
  // 'approx_high'/'approx_low' = approximated by us (not from the deed); 'none' = no street.
  // Surfaced so the model never presents an approximated street as registry-sourced.
  address_source?: "rcn" | "approx_high" | "approx_low" | "none" | null;
  building_number: string | null;
  city: string | null;
  parcel_area: number | string | null;
  parcel_id?: string | null;
  parcel_number?: string | null;
  // Where parcel_id comes from (open enum): 'location' = not in the deed. Only an inferred parcel is
  // annotated; absent on an older API.
  parcel_source?: string | null;
  // mpzp_designation = main parcel; mpzp_designations = union over all parcels (what the filter matches).
  mpzp_designation?: string | null;
  mpzp_designations?: string[] | null;
  county_name?: string | null;
  municipality_name?: string | null;
  unit_function?: number | null;
  voivodeship_name?: string | null;
  share_basis?: "full" | "fraction" | "ambiguous" | null;
  // Provenance signals + raw deed fields. Signals drive computed-markers on
  // parcel_area / property_type; raw fields render in the extra block. See api-client Transaction.
  parcel_count?: number | null;
  area_is_ha_converted?: boolean | null;
  // true = parcel_area is not the registry figure.
  parcel_area_geom_corrected?: boolean | null;
  property_type_inferred?: boolean | null;
  property_type_reclassed?: boolean | null;
  ownership_type?: number | null;
  ownership_share?: string | null;
  seller_type?: number | null;
  buyer_type?: number | null;
  land_use?: string | null;
  unit_price?: number | string | null;
  vat?: number | string | null;
  // Garage provenance. is_garage = the unit is a garage/parking space (opt-in via
  // unitFunction=garage). area_basis describes what usable_area_m2 measures for a garage:
  // 'unit' = a plausible single parking-spot area (price/m² is computed); 'building' = the whole
  // garage-building footprint (the source records the whole building, not the spot) → price/m² is omitted.
  is_garage?: boolean | null;
  area_basis?: "unit" | "building" | "oversized" | null;
  // Building attrs. Gate on building_count first
  // (NULL = no buildings, not 0). Footprint/est are NUMERIC → string over the wire (coerced with toNum()).
  building_count?: number | null;
  footprint_area_m2?: number | string | null;
  est_total_area_m2?: number | string | null;
  building_storeys?: number | null;
  // Flood-hazard. TWO-STATE: a category is set ONLY when a linked parcel sits in a mapped
  // flood-hazard zone; null/absent is never rendered as "safe". flood_assessed is plumbing, not surfaced.
  flood_risk?: "high" | "medium" | "low" | null;
  // Heritage listing. TWO-STATE: a status is set ONLY when a listing was detected on/around a linked
  // parcel; null/absent is never rendered as "not listed". heritage_assessed is plumbing, not surfaced.
  heritage_status?: "listed" | "zone" | null;
  // Landslide-hazard. TWO-STATE: a category is set ONLY when a linked parcel intersects a mapped
  // landslide-hazard zone (official 1:10,000-scale maps); null/absent is never rendered as "safe".
  // landslide_assessed is plumbing, not surfaced.
  landslide_risk?: "landslide" | "threatened" | null;
  coordinates?: [number, number] | null;
  // Where the point comes from (open enum). Only 'address' is annotated; absent on an older API.
  point_source?: string | null;
}

// Values every displayed row shares; printed once in an "All displayed rows:" header and dropped from the rows.
// Markers (inferred/reclassed, street approx.) stay on the row; only plain values are hoisted.
interface CommonRowFields {
  propertyType?: number;
  transactionType?: number;
  market?: { value: number | null };
  district?: string;
  municipality?: string;
  unitFunction?: number;
}

function rowDistrict(f: FormattableFields): string | null {
  return oneLine(f.district) || oneLine(f.city) || null;
}

export function commonRowFields(rows: FormattableFields[]): CommonRowFields {
  if (rows.length < 2) return {};
  const all = <T>(get: (f: FormattableFields) => T): boolean => rows.every((f) => get(f) === get(rows[0]!));
  const first = rows[0]!;
  const common: CommonRowFields = {};
  if (all((f) => f.property_type)) common.propertyType = first.property_type;
  if (first.transaction_type != null && all((f) => f.transaction_type)) common.transactionType = first.transaction_type;
  if (all((f) => f.market_type ?? null)) common.market = { value: first.market_type ?? null };
  const district = rowDistrict(first);
  if (district && all(rowDistrict)) common.district = district;
  const municipality = oneLine(first.municipality_name);
  if (municipality && all((f) => oneLine(f.municipality_name))) common.municipality = municipality;
  if (first.unit_function != null && rows.every((f) => f.property_type === 4) && all((f) => f.unit_function)) common.unitFunction = first.unit_function;
  return common;
}

export function commonRowsHeader(c: CommonRowFields, format: ResultFormat): string | null {
  const label = (l: string) => (format === "compact" ? shortLabel(l) : l);
  const parts: string[] = [];
  if (c.propertyType != null) parts.push(label(PROPERTY_TYPES[c.propertyType] || `Type ${c.propertyType}`));
  if (c.transactionType != null) parts.push(`Transaction: ${label(TRANSACTION_TYPES[c.transactionType] || `Type ${c.transactionType}`)}`);
  if (c.market) parts.push(c.market.value == null && format === "compact" ? "market: not classified" : label(marketLabel(c.market.value)));
  if (c.district) parts.push(`district: ${c.district}`);
  if (c.municipality) parts.push(`gmina: ${c.municipality}`);
  if (c.unitFunction != null) parts.push(`Function: ${label(UNIT_FUNCTIONS[c.unitFunction] || `Function ${c.unitFunction}`)}`);
  return parts.length > 0 ? `All displayed rows: ${parts.join(" | ")}` : null;
}

// Short "lat,lng" (4 decimals), the pair the permalink recipe reads.
function formatLatLng(coordinates: [number, number] | number[]): string {
  const [lng, lat] = coordinates;
  return `${lat?.toFixed(4)},${lng?.toFixed(4)}`;
}

// The point of the row, tagged when it was placed from the deed address; a parcel or unit point carries none.
function formatPoint(coordinates: [number, number], pointSource: unknown): string {
  return `${formatLatLng(coordinates)}${pointSource === "address" ? ` [${POINT_ADDRESS_NOTE}]` : ""}`;
}

// Only a parcel we inferred is tagged: a deed or RCN-note link carries none.
export function isInferredParcel(parcelSource: unknown): boolean {
  return parcelSource === "location";
}

export function formatTransactionCore(f: FormattableFields, common: CommonRowFields = {}): string {
  const parts: string[] = [];
  // Land use and plan designation of an inferred parcel may come from other deeds on it.
  const otherDeedTag = isInferredParcel(f.parcel_source) ? ` [${PARCEL_OTHER_DEED_NOTE}]` : "";

  const street = oneLine(f.street);
  const buildingNumber = oneLine(f.building_number);
  const streetAddr = [street, buildingNumber].filter(Boolean).join(" ");
  const district = common.district ? null : oneLine(f.district) || oneLine(f.city);
  const municipality = common.municipality ? null : oneLine(f.municipality_name);
  const region = [municipality ? `gmina: ${municipality}` : null, f.county_name ? `county: ${f.county_name}` : null, f.voivodeship_name ? `voivodeship: ${f.voivodeship_name}` : null].filter(Boolean).join(", ");
  const loc = street
    ? [streetAddr, district].filter(Boolean).join(", ")
    : [district, buildingNumber].filter(Boolean).join(" ");
  // Street derived by us (not from the deed) → neutral marker so the model doesn't quote it as
  // registry-sourced. Shown only when a street is actually present (street = rcn ?? derived).
  const streetApprox = street != null && (f.address_source === "approx_high" || f.address_source === "approx_low");
  const approxTag = streetApprox ? " [street approximate — derived, not from deed]" : "";
  if (loc && region) parts.push(`${loc} (${region})${approxTag}`);
  else if (loc) parts.push(`${loc}${approxTag}`);
  else if (region) parts.push(`(${region})`);

  // Metadata line
  const meta: string[] = [];
  meta.push(`Date: ${f.transaction_date?.split("T")[0] || "not recorded"}`);
  // Property type is raw (from the registry) unless we derived/corrected it → neutral
  // marker so the model doesn't quote a computed type as the registry's literal classification.
  // 'reclassed' is the more specific case (registry recorded land, the deed is a residential unit).
  let typeLabel = common.propertyType != null ? "" : PROPERTY_TYPES[f.property_type] || `Type ${f.property_type}`;
  if (f.property_type_reclassed) typeLabel += " [shown as a unit — registry recorded land, the deed is a residential unit]";
  else if (f.property_type_inferred) typeLabel += " [type inferred from transaction structure — not stated in the registry]";
  if (typeLabel) meta.push(typeLabel.trim());
  // Transaction procedure (free market, auction, foreclosure, …) only when recorded.
  if (f.transaction_type != null && common.transactionType == null) meta.push(`Transaction: ${TRANSACTION_TYPES[f.transaction_type] || `Type ${f.transaction_type}`}`);
  if (!common.market) meta.push(marketLabel(f.market_type));
  if (f.unit_function != null && common.unitFunction == null) meta.push(`Function: ${UNIT_FUNCTIONS[f.unit_function] || `Function ${f.unit_function}`}`);
  parts.push(meta.join(" | "));

  // Plan designation (MPZP), own line before the hazard blocks. Prefer the union over all parcels
  // (mpzp_designations) — that is what the filter matches; fall back to the main-parcel scalar.
  // Codes are raw filter values; sentinels get a label; absence → no line at all (no "none").
  const designations = (f.mpzp_designations && f.mpzp_designations.length > 0)
    ? f.mpzp_designations
    : (f.mpzp_designation ? f.mpzp_designation.split(";").map((c) => c.trim()).filter(Boolean) : []);
  if (designations.length > 0) {
    // parcel_count >= 2: the union spans several parcels, so it is not tied to the main parcel_id.
    const acrossTag = f.parcel_count != null && f.parcel_count >= 2 ? ` (across all ${f.parcel_count} parcels)` : "";
    parts.push(`Plan designation [${PLAN_DESIGNATION_SOURCE_NOTE}]: ${designations.map(planDesignationCode).join(", ")}${acrossTag}${otherDeedTag}`);
  }

  // Price line
  const price: string[] = [];
  price.push(`Price: ${formatPLN(toNum(f.price_gross))}`);
  if (f.usable_area_m2 != null) {
    // A building-basis garage area is the whole garage building, not the parking spot \u2014
    // flag it so the model never reports it as the unit's area or back-computes a price/m\u00B2.
    const areaNote = f.area_basis === "building" ? " [whole garage building, not the parking space]" : "";
    price.push(`Area: ${formatArea(toNum(f.usable_area_m2))}${areaNote}`);
  }
  // Price/m\u00B2: omit for fractional-share rows (the price is the whole deed, not the share). For
  // sub-100 land show 2 decimals + a rough z\u0142/ha; otherwise the whole-z\u0142oty figure as before.
  if (f.share_basis !== "fraction") {
    const exact = f.price_per_m2_exact != null ? Number(f.price_per_m2_exact) : null;
    if (f.price_m2_amount_basis === "unsplit") {
      price.push(PRICE_M2_UNSPLIT_NOTE);
    } else if (exact != null && Number.isFinite(exact)) {
      price.push(formatLandPricePerM2Exact(f, exact));
    } else if (f.price_per_m2 != null) {
      price.push(`Price/m\u00B2: ${formatPLN(toNum(f.price_per_m2))}${priceM2BasisNote(f)}`);
    }
  }
  if (f.parcel_area != null && f.usable_area_m2 == null) {
    // parcel_area is raw unless we computed it: summed across plots (parcel_count >= 2)
    // and/or converted from hectares the county reports in ha. Neutral marker(s), combined if both.
    const pNotes: string[] = [];
    if (f.parcel_count != null && f.parcel_count >= 2) pNotes.push(`sum of ${f.parcel_count} parcels`);
    if (f.area_is_ha_converted) pNotes.push("converted from hectares — county reports area in ha");
    if (isInferredParcel(f.parcel_source)) pNotes.push("area of the inferred parcel, not from the deed");
    const pTag = pNotes.length > 0 ? ` [${pNotes.join("; ")}]` : "";
    price.push(`Parcel: ${formatArea(toNum(f.parcel_area))}${pTag}`);
    // Cadastral area from the parcel outline, shown next to the registry figure above.
    const cadastral = f.parcel_area_cadastral != null ? Number(f.parcel_area_cadastral) : null;
    if (cadastral != null && Number.isFinite(cadastral)) {
      price.push(`Cadastral area: ${formatArea(cadastral)} [from parcel outline]`);
    }
  }
  // Fractional-share flag: neutral signal that this price reflects a partial
  // ownership share (share \u2260 whole), so it is excluded from the market median. NOT "sale of a
  // share" \u2014 that would be false for some new-build co-ownership (1/10 of common areas).
  if (f.share_basis === "fraction") price.push("fractional share (excluded from market median)");
  parts.push(price.join(" | "));

  // Building attrs. Footprint + storeys + estimated total floor area, when present.
  // Gate on building_count FIRST (NULL = no buildings, not 0). Storeys is given only for
  // single-building transactions.
  if (f.building_count != null) {
    const bld: string[] = [];
    if (f.footprint_area_m2 != null) bld.push(`Building footprint: ${formatArea(toNum(f.footprint_area_m2))}`);
    if (f.building_storeys != null) bld.push(`Storeys: ${f.building_storeys}`);
    if (f.est_total_area_m2 != null) {
      bld.push(`Est. total floor area: ${formatArea(toNum(f.est_total_area_m2))} [estimate: footprint × storeys, not from deed]`);
    }
    if (bld.length > 0) parts.push(bld.join(" | "));
  }

  // Flood-hazard. TWO-STATE: surface a risk line ONLY when flood_risk is set (a linked parcel
  // sits in a mapped hazard zone). Absence → no line at all; we never render an affirmative "no flood
  // risk" (absence of a mapped zone is not evidence of safety). Detail via get_transaction_layer(id, "flood").
  if (f.flood_risk) {
    const note = FLOOD_RISK_NOTE[f.flood_risk];
    parts.push(`Flood risk: ${f.flood_risk}${note ? ` [mapped flood-hazard zone — ${note}]` : ""}`);
  }

  // Heritage listing. TWO-STATE: surface a heritage line ONLY when heritage_status is set (a listing
  // was detected on/around a linked parcel). Absence → no line at all; we never render an affirmative
  // "not listed" (absence of a detection is not evidence there is no listing). The status is a floor —
  // a listed property may also sit inside a protected zone. Detail via get_transaction_layer(id, "heritage").
  if (f.heritage_status) {
    const note = HERITAGE_STATUS_NOTE[f.heritage_status];
    parts.push(`Heritage listing: ${f.heritage_status}${note ? ` [${note}]` : ""}`);
  }
  // Landslide-hazard. TWO-STATE: surface a risk line ONLY when landslide_risk is set (a linked parcel
  // intersects a mapped hazard area on the official 1:10,000-scale maps). Absence → no line at all; we
  // never render an affirmative "no landslide risk" (absence of mapped data is not evidence of safety).
  // Detail via get_transaction_layer(id, "landslide").
  if (f.landslide_risk) {
    const note = LANDSLIDE_RISK_NOTE[f.landslide_risk];
    parts.push(`Landslide risk: ${f.landslide_risk}${note ? ` [${note} — parcel intersects a mapped hazard area, 1:10,000-scale maps]` : ""}`);
  }

  // Extra details
  const extra: string[] = [];
  if (f.parcel_number) extra.push(`Plot no: ${f.parcel_number}`);
  // parcel_id of the main (best) parcel, so the model can jump straight to get_parcel_report. For a
  // multi-parcel transaction it is one of several — flag it, not "largest" (it is not chosen by
  // area; the row does not claim parcel chronology).
  if (f.parcel_id) {
    const mainTag = f.parcel_count != null && f.parcel_count >= 2 ? ` [main parcel of ${f.parcel_count}]` : "";
    const inferredTag = isInferredParcel(f.parcel_source) ? ` [${PARCEL_INFERRED_NOTE}]` : "";
    extra.push(`parcel_id: ${f.parcel_id}${mainTag}${inferredTag}`);
  }
  if (f.rooms != null) extra.push(`Rooms: ${f.rooms}`);
  if (f.floor != null) extra.push(`Floor: ${f.floor}`);
  // ── Raw deed fields — straight from the notarial deed, no provenance marker.
  // Printed only when non-NULL.
  if (f.ownership_type != null) extra.push(`Ownership: ${OWNERSHIP_TYPES[f.ownership_type] || `Type ${f.ownership_type}`}`);
  // ownership_share adds the share magnitude over share_basis — only meaningful for fractional rows
  // (gate on share_basis, NOT on parsing "1/2"; a "1/1" full share would be noise).
  if (f.share_basis === "fraction" && f.ownership_share) extra.push(`Share: ${f.ownership_share} — price covers the whole deed, not this share`);
  if (f.seller_type != null) extra.push(`Seller: ${PARTY_TYPES[f.seller_type] || `Party type ${f.seller_type}`}`);
  if (f.buyer_type != null) extra.push(`Buyer: ${PARTY_TYPES[f.buyer_type] || `Party type ${f.buyer_type}`}`);
  if (f.land_use) extra.push(`Land use: ${LAND_USES[f.land_use] || f.land_use}${otherDeedTag}`);
  // unit_price = deed price of the unit alone (PLN, never per-m²). Show only for units, only when > 0
  // and different from the total price — otherwise it duplicates price_gross or misleads for land/buildings.
  // NUMERIC arrives as string → coerce. Basis "unit" or "property": the price/m² note already
  // names the amount, and this field can hold another object's figure.
  if (f.property_type === 4 && f.price_m2_amount_basis !== "unit" && f.price_m2_amount_basis !== "property" && f.unit_price != null && Number(f.unit_price) > 0 && Number(f.unit_price) !== Number(f.price_gross)) {
    extra.push(`Deed unit price (not per-m²): ${formatPLN(Number(f.unit_price))}`);
  }
  // vat = raw RCN field: may be a rate (%) OR an amount (zł), as recorded — no unit appended (the column
  // mixes both; guessing would mislead). NUMERIC → string. Omit when NULL/empty/non-numeric.
  if (f.vat != null && f.vat !== "") {
    const vatNum = Number(f.vat);
    if (Number.isFinite(vatNum)) extra.push(`VAT (as recorded — rate % or amount): ${formatNumber(vatNum)}`);
  }
  if (f.coordinates) extra.push(`Location: ${formatPoint(f.coordinates, f.point_source)}`);
  // Transaction id, last: unconditional now \u2014 feeds get_transaction_layer(id, "buildings") AND the
  // cenogram.pl deep link (#...&tx=<id>). Compact, after the human-readable fields.
  if (f.id) extra.push(`id: ${f.id}`);
  if (extra.length > 0) parts.push(extra.join(" | "));

  return parts.join("\n   ");
}

// ── Compact row ─────────────────────────────────────────────────────

// Default row of the search tools; format="full" renders every recorded field instead.
export type ResultFormat = "compact" | "full";

export const COMPACT_LEGEND =
  'Compact rows ([…] = computed, approximated or inferred value). format="full" adds plan designation, building, deed and hazard details. A price/m² with no note naming a part of the price divides the whole deed price.';

// Drops the Polish gloss: "Unit/Apartment (Lokal)" -> "Unit/Apartment".
function shortLabel(label: string): string {
  return label.replace(/ \(.*\)$/, "");
}

// Labelled fields, no fixed columns: with optional fields skipped, a position would misread price as area.
export function formatTransactionCompact(f: FormattableFields, common: CommonRowFields = {}): string {
  // List endpoints send an ISO timestamp; cut at "T" (no timezone shift) so all search tools print the same day.
  const fields: string[] = [f.transaction_date?.split("T")[0] || "date: not recorded"];

  let typeLabel = common.propertyType != null ? "" : shortLabel(PROPERTY_TYPES[f.property_type] || `Type ${f.property_type}`);
  if (f.property_type_reclassed) typeLabel += " [reclassed]";
  else if (f.property_type_inferred) typeLabel += " [inferred]";
  if (typeLabel) fields.push(typeLabel.trim());
  if (f.transaction_type != null && common.transactionType == null) fields.push(`Transaction: ${shortLabel(TRANSACTION_TYPES[f.transaction_type] || `Type ${f.transaction_type}`)}`);
  if (!common.market) fields.push(f.market_type == null ? "market: not classified" : shortLabel(marketLabel(f.market_type)));
  if (f.unit_function != null && common.unitFunction == null) fields.push(`Function: ${shortLabel(UNIT_FUNCTIONS[f.unit_function] || `Function ${f.unit_function}`)}`);
  const municipality = common.municipality ? null : oneLine(f.municipality_name);
  if (municipality) fields.push(`gmina: ${municipality}`);

  fields.push(`Price: ${formatPLN(toNum(f.price_gross))}`);
  if (f.usable_area_m2 != null) {
    fields.push(`Area: ${formatArea(toNum(f.usable_area_m2))}${f.area_basis === "building" ? " [whole building]" : ""}`);
  } else if (f.parcel_area != null) {
    const notes: string[] = [];
    if (f.parcel_count != null && f.parcel_count >= 2) notes.push(`sum of ${f.parcel_count} parcels`);
    if (f.area_is_ha_converted) notes.push("ha-converted");
    if (isInferredParcel(f.parcel_source)) notes.push("inferred parcel");
    fields.push(`Parcel: ${formatArea(toNum(f.parcel_area))}${notes.length > 0 ? ` [${notes.join("; ")}]` : ""}`);
    const cadastral = f.parcel_area_cadastral != null ? Number(f.parcel_area_cadastral) : null;
    if (cadastral != null && Number.isFinite(cadastral)) fields.push(`cadastral: ${formatArea(cadastral)}`);
  } else {
    fields.push("area: not recorded");
  }

  if (f.share_basis === "fraction") {
    fields.push(`fractional share${f.ownership_share ? ` ${f.ownership_share}` : ""} - price is the whole deed, excluded from market median`);
  } else {
    const exact = f.price_per_m2_exact != null ? Number(f.price_per_m2_exact) : null;
    if (f.price_m2_amount_basis === "unsplit") {
      fields.push(PRICE_M2_UNSPLIT_NOTE);
    } else if (exact != null && Number.isFinite(exact)) {
      fields.push(formatLandPricePerM2Exact(f, exact));
    } else if (f.price_per_m2 != null) {
      fields.push(`Price/m\u00B2: ${formatPLN(toNum(f.price_per_m2))}${priceM2BasisNote(f)}`);
    }
  }

  const street = oneLine(f.street);
  const buildingNumber = oneLine(f.building_number);
  const district = common.district ? null : oneLine(f.district) || oneLine(f.city);
  const streetAddr = [street, buildingNumber].filter(Boolean).join(" ");
  const bareNumber = !district && buildingNumber ? `no. ${buildingNumber}` : null;
  const loc = street ? [streetAddr, district].filter(Boolean).join(", ") : bareNumber ?? [district, buildingNumber].filter(Boolean).join(" ");
  const streetApprox = street != null && (f.address_source === "approx_high" || f.address_source === "approx_low");
  if (loc) fields.push(`${loc}${streetApprox ? " [street approx.]" : ""}`);

  if (f.coordinates) fields.push(formatPoint(f.coordinates, f.point_source));
  if (f.parcel_id) {
    const mainTag = f.parcel_count != null && f.parcel_count >= 2 ? ` [main of ${f.parcel_count}]` : "";
    fields.push(`parcel_id: ${f.parcel_id}${mainTag}${isInferredParcel(f.parcel_source) ? ` [${PARCEL_INFERRED_NOTE}]` : ""}`);
  }
  if (f.id) fields.push(`id: ${f.id}`);

  // Two-state hazards: a flag only when set, never a "no risk" line.
  const flags: string[] = [];
  if (f.flood_risk) flags.push(`flood ${f.flood_risk}`);
  if (f.heritage_status) flags.push(`heritage ${f.heritage_status}`);
  if (f.landslide_risk) flags.push(f.landslide_risk === "landslide" ? "landslide area" : "landslide threatened");
  return flags.length > 0 ? `${fields.join(" | ")}\n   Flags: ${flags.join(", ")}` : fields.join(" | ");
}

// Registry text must not add lines: control characters (NUL included) become spaces, then oneLine collapses them.
export function suggestionText(v: unknown): string {
  return typeof v === "string" ? (oneLine(v.replace(/\p{Cc}/gu, " ")) ?? "") : "";
}

// Present only when the caller asked for a page. maxPage is the tool's cap; estimated = total is approximate.
export interface PagingInfo {
  page: number;
  pageSize: number;
  total: number;
  estimated?: boolean;
  maxPage: number;
  costNote: string;
}

function lastPageOf(p: PagingInfo): number {
  return Math.min(Math.max(1, Math.ceil(p.total / p.pageSize)), p.maxPage);
}

// An approximate total has no trustworthy last page, so "more" falls back to "this page came back full".
export function formatPagingLines(p: PagingInfo, rowsOnPage: number): string {
  const hasMoreRows = p.estimated ? rowsOnPage === p.pageSize : p.total > p.page * p.pageSize;
  const more = hasMoreRows && p.page < p.maxPage;
  const totalStr = `${p.estimated ? "~" : ""}${formatNumber(p.total)}`;
  const position = p.estimated ? `Page ${p.page}` : `Page ${p.page} of ${lastPageOf(p)}`;
  let line = `${position} (${p.pageSize} per page; total ${totalStr}). More pages: ${more ? `yes - next: page=${p.page + 1}` : "no"}.`;
  if (hasMoreRows && !more) line += ` Page limit reached (max ${p.maxPage}) - narrow the search to see the remaining rows.`;
  return `${line}\n${p.costNote}`;
}

export function formatPastLastPage(p: PagingInfo): string {
  return `Page ${p.page} is past the last page${p.estimated ? "" : ` (${lastPageOf(p)}; total ${formatNumber(p.total)})`}.`;
}

/** A finite number or nothing: a field arriving as a string must not reach `.toFixed` or `.toLocaleString`. */
export function finiteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * The address line of one parcel row, or null when there is nothing to print.
 *
 * A street we worked out ourselves is tagged, in the same words the transaction rows use, so an
 * approximated street is never read back as one on record. A row with no street prints no address
 * line at all rather than "none": a line saying so on every such row would bury the rows that do
 * carry an address.
 * The absence is described once, in the tool description.
 */
export const PLANNING_SOURCES_SHORT =
  "mpzp is binding; the general plan (whole gmina) gives context for building parameters where no MPZP exists and never overrides one. designation_context is only a nearby-deed signal, never a determination of this parcel's designation; unknown mpzp coverage stays unknown. These sources do not determine whether you can build.";

// ── Nature (forest amenity + protected-area restriction) formatting (per-transaction, per-parcel) ───

// Sharpest overlapping protection form → readable label (protection_rank 1 = sharpest … 6 = loosest).
export const PROTECTION_RANK_LABEL: Record<number, string> = {
  1: "national park",
  2: "nature reserve",
  3: "Natura 2000",
  4: "landscape park",
  5: "protected landscape",
  6: "a minor protection form, or a buffer zone",
};

// building_restriction → what the classification means. It names the SOURCE of the restriction, never the
// outcome of a specific case, and never renders as legal advice.
export const BUILDING_RESTRICTION_NOTE: Record<string, string> = {
  statutory_ban: "a build ban that follows directly from the Nature Protection Act (national parks and reserves), with statutory exceptions — not a ruling on any specific project",
  conditional: "no blanket statutory ban; restrictions depend on the act that established the area",
};

// A finite number, or a non-empty numeric string, else null. Unlike Number(), it rejects ""/false/[]
// (which Number() coerces to 0), so a garbage wire value drops its cell instead of rendering as 0.
export function finiteMeasure(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export const ROAD_INDICATOR_GLOSS: Record<string, string> = {
  likely: "access likely",
  uncertain: "access uncertain",
  unlikely: "access unlikely",
};

/** A wire array narrowed to the strings in it — anything else on the wire is dropped, never rendered. */
export function stringList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
}

// A NUMERIC-or-string wire value coerced to a number (the API sends some NUMERIC columns as strings).
export function toNum(v: unknown): number | null {
  if (v == null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}
