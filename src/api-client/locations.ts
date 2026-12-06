// Location catalogue endpoints: children by parent, name search and district coverage.
import { fetchApi, type ApiResponse, type LocationItem } from "./http.js";
import { requireList } from "../response-shape.js";

// Name-search mode of GET /api/locations. rcn_district is true iff the name is a valid value for
// search_transactions(location=) — the tool layer uses it to decide which follow-up calls to print.
// match is how the query sits in the name; absent on an API that predates it.
export interface LocationSearchItem extends LocationItem {
  rcn_district?: boolean;
  match?: "exact" | "prefix" | "infix";
}

function checkedList<T>(res: ApiResponse<T[]>): ApiResponse<T[]> {
  requireList(res.data, "locations");
  return res;
}

export function getLocations(parent?: string, apiKey?: string): Promise<ApiResponse<LocationItem[]>> {
  return fetchApi<LocationItem[]>("/api/v1/locations", parent ? { parent } : undefined, apiKey).then(checkedList);
}

// Name-search variant. Kept as a separate export from getLocations so the browse signature stays
// unchanged for existing callers; this one carries rcn_district in its result rows.
export function searchLocations(q: string, apiKey?: string): Promise<ApiResponse<LocationSearchItem[]>> {
  return fetchApi<LocationSearchItem[]>("/api/v1/locations", { search: q }, apiKey).then(checkedList);
}

// GET /api/districts/coverage — how much data sits behind each RCN district label. Every field is
// optional so a response from an older or partial API still type-checks; gmina is set only when the
// label maps to exactly one gmina (then transactions is the whole gmina's count).
export interface DistrictCoverageGmina {
  teryt: string;
  name: string;
  transactions: number;
}

export interface DistrictCoverageItem {
  name: string;
  rcn_district?: boolean;
  transactions?: number;
  price_samples?: number;
  date_from?: string | null;
  date_to?: string | null;
  gmina?: DistrictCoverageGmina | null;
}

export interface DistrictCoverageResponse {
  data: DistrictCoverageItem[];
  meta: { total: number };
}

export function getDistrictCoverage(names: string[], apiKey?: string): Promise<ApiResponse<DistrictCoverageResponse>> {
  return fetchApi("/api/v1/districts/coverage", { names: names.join(",") }, apiKey);
}
