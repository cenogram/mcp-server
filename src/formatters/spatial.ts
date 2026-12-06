import type {
  Transaction, TransactionsResponse, SpatialSearchResponse, SpatialFeature,
} from "../api-client.js";
import {
  BUILDING_BREAKDOWN_TIP, formatNumber, type FormattableFields, commonRowFields, commonRowsHeader,
  formatTransactionCore, type ResultFormat, COMPACT_LEGEND, formatTransactionCompact, type PagingInfo,
  formatPagingLines, formatPastLastPage,
} from "./shared.js";

// ── Spatial search formatting ──────────────────────────────────────

function spatialFields(f: SpatialFeature, format: ResultFormat): FormattableFields {
  const coordinates = f.geometry?.coordinates ?? null;
  if (format === "compact") return { ...f.properties, coordinates };
  // An undated deed (null) must not throw here: it renders as the null date, like on the list path.
  return { ...f.properties, transaction_date: f.properties.transaction_date?.split("T")[0] ?? null, coordinates };
}

// Rows printed from one polygon response; tools/polygon-search.ts reads it to word the period over the rows shown.
export const SPATIAL_DISPLAY_CAP = 50;

export function formatSpatialResults(res: SpatialSearchResponse, paging?: PagingInfo, format: ResultFormat = "compact"): string {
  // The response holds the requested page itself; the offset only keeps the row numbers absolute.
  const offset = paging ? (paging.page - 1) * paging.pageSize : 0;
  const features = res.features;
  if (features.length === 0) {
    return paging && paging.total > 0
      ? formatPastLastPage(paging)
      : `No transactions found in the specified polygon (total: ${res.total}).`;
  }

  const lines: string[] = [];
  const displayCap = SPATIAL_DISPLAY_CAP;
  const showing = Math.min(features.length, displayCap);
  lines.push(`Found ${formatNumber(res.total)} transactions in polygon (showing ${showing}):`);
  if (paging) {
    lines.push(formatPagingLines(paging, features.length));
  } else if (res.truncated) {
    lines.push(`Results truncated by API limit. Narrow your polygon or add filters to see all.`);
  }
  lines.push("");

  const shown = features.slice(0, displayCap).map((f) => spatialFields(f, format));
  const common = commonRowFields(shown);
  const header = commonRowsHeader(common, format);
  if (header) lines.push(header);
  for (const [i, f] of shown.entries()) {
    lines.push(`${offset + i + 1}. ${format === "compact" ? formatTransactionCompact(f, common) : formatTransactionCore(f, common)}`);
  }
  if (features.length > displayCap) {
    lines.push(`\n...and ${features.length - displayCap} more in response (not displayed). Use a smaller limit or narrower polygon.`);
  }

  // Same cross-link as the list formatter, so polygon/area callers also discover get_transaction_layer.
  if (features.some((f) => f.properties.building_count != null)) {
    lines.push(`\n${BUILDING_BREAKDOWN_TIP}`);
  }
  if (format === "compact") lines.push(`\n${COMPACT_LEGEND}`);

  return lines.join("\n");
}

// A polygon-search feature as a list row, so both searches render through one layout. What the polygon
// route does not carry (county and voivodeship names, deed number, cadastral area, hazard layers) stays
// null or absent, never filled in.
export function spatialFeatureToTransaction(f: SpatialFeature): Transaction {
  const p = f.properties;
  return {
    ...p,
    unit_function: p.unit_function ?? null,
    parcel_id: p.parcel_id ?? null,
    parcel_number: p.parcel_number ?? null,
    county_name: null,
    voivodeship_name: null,
    centroid: f.geometry ? { type: f.geometry.type, coordinates: f.geometry.coordinates } : null,
  };
}

// The route serves the requested page itself, so the rows are used as they come.
// `total` is the exact match count, so "more rows than shown" stays readable with and without a page.
export function spatialToTransactionsResponse(
  res: SpatialSearchResponse,
  window?: { page: number; size: number },
): TransactionsResponse {
  const rows = res.features;
  const limit = window?.size ?? rows.length;
  return {
    data: rows.map(spatialFeatureToTransaction),
    pagination: { page: window?.page ?? 1, limit, total: res.total, pages: limit > 0 ? Math.ceil(res.total / limit) : 0 },
  };
}
