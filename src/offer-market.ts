// get_offer_market: API calls, input pre-flight and formatter for asking prices of active listings.
// Kept apart from api-client.ts/formatters.ts so the tool stays self-contained.
import { fetchApi, fetchApiPost, type ApiResponse, type LocationRef, type Percentiles, type SpatialAreaLocation } from "./api-client.js";
import { formatNumber, formatPLN } from "./formatters.js";
import { circleTooLargeError } from "./area-limits.js";
import { requireShape } from "./response-shape.js";

// By code and by area the API takes different, non-overlapping band sets.
export const OFFER_CODE_BUCKETS = ["all", "0-30", "30-40", "40-50", "50-60", "60-80", "80+"] as const;
export const OFFER_AREA_BUCKETS = ["all", "0-35", "35-45", "45-55", "55-65", "65-85", "85+"] as const;
export const OFFER_BUCKETS = [...new Set([...OFFER_CODE_BUCKETS, ...OFFER_AREA_BUCKETS])] as [string, ...string[]];
export const OFFER_MARKET_TYPES = ["all", "primary", "secondary"] as const;

// Area lookups do more work than a by-code lookup, so they get more than the default POST timeout.
export const OFFER_AREA_TIMEOUT_MS = 45_000;

export interface OfferMarketParams {
  location?: string;
  teryt?: string;
  areaBucket?: string;
  marketType?: string;
  polygon?: { type: "Polygon"; coordinates: number[][][] };
  latitude?: number;
  longitude?: number;
  radiusKm?: number;
}

export interface OfferBlock {
  basis: string;
  as_of: string | null;
  sample_n: number | null;
  coverage: string;
  reason: string | null;
}

export interface OfferMarketResponse {
  location: LocationRef | SpatialAreaLocation;
  metric: string;
  currency: string;
  segment: { market_type: string; property_type: string; area_bucket: string };
  sale: OfferBlock & { asking_sale_per_m2: Percentiles | null; asking_sale_total: Percentiles | null };
  rent: OfferBlock & { asking_rent_monthly_per_m2: Percentiles | null; asking_rent_monthly_total: Percentiles | null };
  trend: null;
  quality: { coverage: string; confidence: string; notes: string[] };
}

const given = (v: unknown) => v !== undefined && v !== null && !(typeof v === "string" && v.trim() === "");

export function isAreaMode(p: OfferMarketParams): boolean {
  return p.polygon !== undefined || p.latitude !== undefined || p.longitude !== undefined || p.radiusKm !== undefined;
}

/** Mirrors the API's 400s so a bad call costs nothing; null = send it. */
export function offerMarketInputError(p: OfferMarketParams): string | null {
  const area = isAreaMode(p);
  if (area) {
    const circle = [p.latitude, p.longitude, p.radiusKm].filter((v) => v !== undefined).length;
    if (p.polygon !== undefined && circle > 0) return "Send either polygon or latitude+longitude+radiusKm, not both.";
    if (p.polygon === undefined && circle < 3) return "A circle needs latitude, longitude and radiusKm together.";
    if (given(p.location) || given(p.teryt)) return "An area (polygon or circle) cannot be combined with location or teryt; send one form.";
    const tooLarge = p.polygon === undefined ? circleTooLargeError(p.radiusKm) : null;
    if (tooLarge) return tooLarge;
  } else if (!given(p.location) && !given(p.teryt)) {
    return 'Provide location or teryt, or an area (polygon or circle). Example: get_offer_market(location="Warszawa").';
  }
  const bands: readonly string[] = area ? OFFER_AREA_BUCKETS : OFFER_CODE_BUCKETS;
  if (p.areaBucket && !bands.includes(p.areaBucket)) {
    return `areaBucket ${p.areaBucket} does not apply ${area ? "to an area" : "by location/teryt"}; use one of: ${bands.join(", ")}.`;
  }
  if (p.marketType && !(OFFER_MARKET_TYPES as readonly string[]).includes(p.marketType)) {
    return `marketType must be one of: ${OFFER_MARKET_TYPES.join(", ")}.`;
  }
  return null;
}

export function getOfferMarket(p: OfferMarketParams, apiKey?: string): Promise<ApiResponse<OfferMarketResponse>> {
  const params: Record<string, string> = {};
  if (given(p.location)) params.location = (p.location as string).trim();
  if (given(p.teryt)) params.teryt = p.teryt as string;
  if (p.areaBucket) params.areaBucket = p.areaBucket;
  if (p.marketType) params.marketType = p.marketType;
  return fetchApi("/api/v1/offer-market", params, apiKey);
}

export function getOfferMarketSpatial(p: OfferMarketParams, apiKey?: string): Promise<ApiResponse<OfferMarketResponse>> {
  const body: Record<string, unknown> = {};
  if (p.polygon) body.polygon = p.polygon;
  if (p.latitude != null) body.latitude = p.latitude;
  if (p.longitude != null) body.longitude = p.longitude;
  if (p.radiusKm != null) body.radiusKm = p.radiusKm;
  if (p.areaBucket) body.areaBucket = p.areaBucket;
  if (p.marketType) body.marketType = p.marketType;
  return fetchApiPost("/api/v1/offer-market/spatial", body, apiKey, OFFER_AREA_TIMEOUT_MS);
}

function ladder(p: Percentiles | null, unit: string, exact = false): string | null {
  if (!p || [p.p10, p.p25, p.p50, p.p75, p.p90].every((v) => v == null)) return null;
  const f = (v: number | null) => (v == null ? "—" : exact ? `${v.toFixed(2)} zł` : formatPLN(v));
  return `p10 ${f(p.p10)} · p25 ${f(p.p25)} · p50 ${f(p.p50)} · p75 ${f(p.p75)} · p90 ${f(p.p90)}${unit}`;
}

function blockLines(title: string, b: OfferBlock, perM2: string | null, total: string | null): string[] {
  const n = b.sample_n != null ? `${formatNumber(b.sample_n)} offers` : "no sample";
  const head = `${title} (active on ${b.as_of ?? "n/a"}, ${n}, coverage ${b.coverage}):`;
  if (!perM2 && !total) return [head, `  Not published${b.reason ? `: ${b.reason}` : ""}.`];
  const out = [head];
  if (perM2) out.push(`  Per m²: ${perM2}`);
  if (total) out.push(`  Total: ${total}`);
  return out;
}

export function formatOfferMarket(r: OfferMarketResponse): string {
  requireShape(r, [
    ["location", "object"], ["segment", "object"], ["segment.market_type", "string"], ["segment.area_bucket", "string"],
    ["sale", "object"], ["rent", "object"], ["quality", "object"], ["quality.coverage", "string"], ["quality.notes", "array"],
  ]);
  // A circle or polygon answer names no place; it carries the area's centroid instead.
  requireShape(r, "name" in r.location ? [["location.name", "string"]] : [["location.centroid", "object"]]);
  const loc = r.location;
  const where = "name" in loc ? loc.name : `${loc.area_km2} km² around ${loc.centroid.latitude}, ${loc.centroid.longitude}`;
  const band = r.segment.area_bucket !== "all" ? `${r.segment.area_bucket} m²` : "all sizes";
  const sale = blockLines("Sale offers", r.sale, ladder(r.sale.asking_sale_per_m2, "/m²"), ladder(r.sale.asking_sale_total, ""));
  const rent = blockLines(
    "Rent offers, monthly",
    r.rent,
    ladder(r.rent.asking_rent_monthly_per_m2, "/m²", true),
    ladder(r.rent.asking_rent_monthly_total, ""),
  );
  const lines = [
    `Asking prices of active listings — ${where}`,
    `Segment: apartments, ${band}; sale market ${r.segment.market_type} (rent is not split by market)`,
    "Asking prices, not transaction prices. sample_n = offers in the sample, not market supply; a block under 10 offers is not published.",
    "",
    ...sale,
    "",
    ...rent,
    "",
    `Coverage: ${r.quality.coverage} | Confidence: ${r.quality.confidence}`,
  ];
  if (!r.sale.asking_sale_per_m2 && !r.rent.asking_rent_monthly_per_m2) lines.push("No published figure = credits refunded.");
  if (r.quality.notes.length > 0) {
    lines.push("", "Notes:");
    for (const n of r.quality.notes) lines.push(`  - ${n}`);
  }
  return lines.join("\n");
}
