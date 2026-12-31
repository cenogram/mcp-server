// Result sets for the response-size guard (50 rows) and the "full" format baseline (~12 rows).
// Pure data builders: no vitest imports, so a one-off script can drive the same cases.
import type {
  Transaction,
  TransactionsSummary,
  SpatialSearchResponse,
  SpatialFeatureProperties,
  CreditInfo,
} from "../../api-client.js";

export type RowKind = "provenance" | "fractional" | "sharedDeeds" | "priceBasis";
export type HandlerTool = "search_transactions" | "search_by_area" | "search_by_polygon";

const LONG_STREET = "ul. Generała Władysława Sikorskiego";

function txId(n: number): string {
  return `5c0ffee0-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function dateOf(n: number): string {
  const month = String((n % 12) + 1).padStart(2, "0");
  const day = String((n % 27) + 1).padStart(2, "0");
  return `${2020 + (n % 5)}-${month}-${day}`;
}

// Every optional signal a row can carry: hazards, building attrs, deed fields, parcel provenance.
function maximalRow(n: number): Transaction {
  const lat = 50.05 + (n % 40) * 0.0011;
  const lng = 19.9 + (n % 37) * 0.0013;
  return {
    id: txId(n),
    transaction_date: dateOf(n),
    property_type: 4,
    transaction_type: 1,
    market_type: 2,
    price_gross: 650000 + n * 7311,
    usable_area_m2: 61.25 + (n % 9),
    price_per_m2: 11000 + n * 13,
    rooms: 3,
    floor: 4,
    district: "Kraków-Podgórze",
    street: LONG_STREET,
    address_source: "approx_low",
    building_number: "128/130A",
    city: "Kraków",
    parcel_area: null,
    unit_function: 1,
    parcel_id: `126101_9.0012.${1200 + n}/5`,
    parcel_number: `${1200 + n}/5`,
    mpzp_designation: "MN",
    mpzp_designations: ["MN", "MW", "U"],
    county_name: "Kraków",
    municipality_name: "Kraków",
    voivodeship_name: "małopolskie",
    share_basis: "full",
    parcel_count: 3,
    ownership_type: 1,
    seller_type: 4,
    buyer_type: 3,
    land_use: "gruntyZabudowaneIZurbanizowane",
    unit_price: 640000 + n * 7311,
    vat: 8,
    building_count: 1,
    footprint_area_m2: 410,
    est_total_area_m2: 1640,
    building_storeys: 4,
    flood_risk: "high",
    heritage_status: "listed",
    landslide_risk: "threatened",
    centroid: { type: "Point", coordinates: [lng, lat] },
  };
}

// (a) Full shares, every provenance marker and every flag on, long address. Three shapes so each
// marker appears: reclassed unit, inferred land summed from parcels and converted from hectares,
// and a garage recorded as the whole building.
function provenanceRow(n: number): Transaction {
  const base = maximalRow(n);
  switch (n % 3) {
    case 0:
      return { ...base, property_type_reclassed: true };
    case 1:
      return {
        ...base,
        property_type: 1,
        property_type_inferred: true,
        market_type: null,
        usable_area_m2: null,
        price_per_m2: 14,
        price_per_m2_exact: "13.57",
        parcel_area: 48120,
        parcel_area_cadastral: "48112.5",
        area_is_ha_converted: true,
        rooms: null,
        floor: null,
        unit_price: null,
      };
    default:
      return {
        ...base,
        is_garage: true,
        area_basis: "building",
        usable_area_m2: 480,
        price_per_m2: null,
        rooms: null,
        floor: null,
        market_type: 1,
      };
  }
}

// (b) Fractional shares: the price is the whole deed, price/m² is dropped.
function fractionalRow(n: number): Transaction {
  const unit = n % 2 === 0;
  return {
    ...maximalRow(n),
    property_type: unit ? 4 : 1,
    usable_area_m2: unit ? 58.4 : null,
    parcel_area: unit ? null : 2310,
    price_per_m2: unit ? 12000 : null,
    share_basis: "fraction",
    ownership_share: `${1 + (n % 5)}/${6 + (n % 7)}`,
    rooms: unit ? 2 : null,
    floor: unit ? 2 : null,
  };
}

// (c) Land sold in groups of three rows sharing one deed number: a warning line on every row.
function sharedDeedRow(n: number): Transaction {
  const group = Math.floor(n / 3);
  return {
    ...maximalRow(n),
    property_type: 1,
    usable_area_m2: null,
    parcel_area: 1800 + (n % 3) * 420,
    price_per_m2: 340,
    price_per_m2_exact: "338.62",
    rooms: null,
    floor: null,
    unit_price: null,
    price_gross: 3_400_000 + group * 10_000,
    transaction_number: `A-${4200 + group}/2024`,
  };
}

// (d) Apartments over every price/m² basis in turn: unit, property, deed, unsplit, a row of an older
// API (no basis fields) and a basis value this client does not know.
function priceBasisRow(n: number): Transaction {
  const base = maximalRow(n);
  const area = Number(base.usable_area_m2);
  const withAmount = (amount: number, basis: string): Transaction =>
    ({ ...base, price_m2_amount: amount.toFixed(2), price_m2_amount_basis: basis, price_per_m2: Math.round(amount / area) });
  switch (n % 6) {
    case 0:
      return withAmount(540000 + n * 100, "unit");
    case 1:
      return withAmount(610000 + n * 100, "property");
    case 2:
      return withAmount(Number(base.price_gross), "deed");
    case 3:
      return { ...base, price_per_m2: null, price_m2_amount: null, price_m2_amount_basis: "unsplit" };
    case 4:
      return base;
    default:
      return withAmount(580000 + n * 100, "other_basis");
  }
}

const BUILDERS: Record<RowKind, (n: number) => Transaction> = {
  provenance: provenanceRow,
  fractional: fractionalRow,
  sharedDeeds: sharedDeedRow,
  priceBasis: priceBasisRow,
};

export const KIND_LABELS: Record<RowKind, string> = {
  provenance: "provenance",
  fractional: "fractional",
  sharedDeeds: "shared-deeds",
  priceBasis: "price-basis",
};

export function buildRows(kind: RowKind, count: number, start = 0): Transaction[] {
  return Array.from({ length: count }, (_, i) => BUILDERS[kind](start + i));
}

export function toSpatial(rows: Transaction[], total: number, truncated = false, pagination?: SpatialSearchResponse["pagination"]): SpatialSearchResponse {
  return {
    type: "FeatureCollection",
    features: rows.map((row) => {
      const { centroid, ...props } = row;
      return {
        type: "Feature" as const,
        geometry: centroid ? { type: centroid.type, coordinates: centroid.coordinates } : null,
        // The wire format carries hazards and county fields too; the typed subset omits them.
        properties: props as unknown as SpatialFeatureProperties,
      };
    }),
    truncated,
    total,
    ...(pagination ? { pagination } : {}),
  };
}

const MARKET_BASIS: NonNullable<TransactionsSummary["calculation"]> = {
  price_basis: "market",
  excluded: ["fractional_share", "non_market_deeds"],
};

export const WINDOW_SUMMARY: TransactionsSummary = {
  median_price_m2: 14850,
  avg_area: 61.4,
  min_date: "2003-01-02",
  max_date: "2024-12-31",
  total: 4821,
  n_market: 4100,
  calculation: MARKET_BASIS,
  median_price_m2_window: "16240.5",
  median_window: { from: "2022-11-01", to: "2024-10-31", n: 912, months: 24, low_sample: false },
};

export const ALL_TIME_SUMMARY: TransactionsSummary = {
  median_price_m2: 9120,
  avg_area: 72.8,
  min_date: "2003-01-02",
  max_date: "2024-12-31",
  total: 4821,
  n_market: 4100,
  calculation: MARKET_BASIS,
};

// Below the parcel-report price, so the footer carries its low-balance line (the longest variant).
export const LOW_BALANCE_CREDIT: CreditInfo = { balance: 30, cost: 3 };

export const SQUARE_POLYGON = {
  type: "Polygon",
  coordinates: [[[19.9, 50.0], [20.0, 50.0], [20.0, 50.1], [19.9, 50.1], [19.9, 50.0]]],
};

export interface HandlerCase {
  name: string;
  tool: HandlerTool;
  args: Record<string, unknown>;
  kind: RowKind;
  // Rows the mocked API hands back: the requested page alone, starting at row `rowStart`.
  rowCount: number;
  rowStart?: number;
  total: number;
  summary: TransactionsSummary | "fail" | null;
  credit: CreditInfo;
  // Undated rows a date filter dropped; only the search_transactions reply carries it.
  undatedExcluded?: { count: number; capped: boolean };
}

// The 11 cases whose "full" output is frozen in full-format-baseline.json; ~12 rows keep it small.
export const BASELINE_CASES: HandlerCase[] = [
  {
    name: "search_transactions provenance limit=12",
    tool: "search_transactions",
    args: { location: "Kraków", propertyType: "land", mpzpDesignation: "ZZ9", limit: 12 },
    kind: "provenance",
    rowCount: 12,
    total: 4821,
    summary: WINDOW_SUMMARY,
    credit: LOW_BALANCE_CREDIT,
  },
  {
    name: "search_transactions fractional limit=12",
    tool: "search_transactions",
    args: { teryt: "1261", limit: 12 },
    kind: "fractional",
    rowCount: 12,
    total: 4821,
    summary: ALL_TIME_SUMMARY,
    credit: LOW_BALANCE_CREDIT,
  },
  {
    name: "search_transactions shared deeds limit=12",
    tool: "search_transactions",
    args: { teryt: "1261", propertyType: "land", landUse: ["gruntyZabudowaneIZurbanizowane"], limit: 12 },
    kind: "sharedDeeds",
    rowCount: 12,
    total: 4821,
    summary: WINDOW_SUMMARY,
    credit: LOW_BALANCE_CREDIT,
  },
  {
    name: "search_transactions summary failed",
    tool: "search_transactions",
    args: { location: "Kraków", limit: 6 },
    kind: "provenance",
    rowCount: 6,
    total: 4821,
    summary: "fail",
    credit: LOW_BALANCE_CREDIT,
  },
  {
    name: "search_by_area provenance limit=12",
    tool: "search_by_area",
    args: { latitude: 50.06, longitude: 19.94, radiusKm: 2, limit: 12 },
    kind: "provenance",
    rowCount: 12,
    total: 4821,
    summary: WINDOW_SUMMARY,
    credit: LOW_BALANCE_CREDIT,
  },
  {
    name: "search_by_area shared deeds page=2",
    tool: "search_by_area",
    args: { latitude: 50.06, longitude: 19.94, radiusKm: 2, page: 2 },
    kind: "sharedDeeds",
    rowCount: 12,
    rowStart: 50,
    total: 4821,
    summary: ALL_TIME_SUMMARY,
    credit: LOW_BALANCE_CREDIT,
  },
  {
    name: "search_by_polygon provenance limit=12",
    tool: "search_by_polygon",
    args: { polygon: SQUARE_POLYGON, limit: 12 },
    kind: "provenance",
    rowCount: 12,
    total: 4821,
    summary: null,
    credit: LOW_BALANCE_CREDIT,
  },
  {
    name: "search_by_polygon fractional page=2",
    tool: "search_by_polygon",
    args: { polygon: SQUARE_POLYGON, page: 2 },
    kind: "fractional",
    // Page 2 of the polygon route holds rows 51-62.
    rowCount: 12,
    rowStart: 50,
    total: 4821,
    summary: null,
    credit: LOW_BALANCE_CREDIT,
  },
  {
    name: "search_transactions price basis limit=12",
    tool: "search_transactions",
    args: { location: "Kraków", propertyType: "unit", limit: 12 },
    kind: "priceBasis",
    rowCount: 12,
    total: 4821,
    summary: ALL_TIME_SUMMARY,
    credit: LOW_BALANCE_CREDIT,
  },
  {
    name: "search_by_polygon price basis limit=12",
    tool: "search_by_polygon",
    args: { polygon: SQUARE_POLYGON, limit: 12 },
    kind: "priceBasis",
    rowCount: 12,
    total: 4821,
    summary: null,
    credit: LOW_BALANCE_CREDIT,
  },
  {
    name: "search_transactions undated rows excluded by dateFrom",
    tool: "search_transactions",
    args: { location: "Kraków", dateFrom: "2020-01-01", limit: 6 },
    kind: "provenance",
    rowCount: 6,
    total: 4821,
    summary: WINDOW_SUMMARY,
    credit: LOW_BALANCE_CREDIT,
    undatedExcluded: { count: 4027, capped: false },
  },
];

// Every handler variant that can produce the longest compact reply, once per row kind: the first
// page by limit, a later page, and a polygon holding more rows than the 50 it displays.
// The land filter adds the longest tip the handlers append.
export function sizeGuardCases(): HandlerCase[] {
  const cases: HandlerCase[] = [];
  for (const kind of Object.keys(BUILDERS) as RowKind[]) {
    // Price-basis rows are no size-guard shape: the frozen pre-diet lengths predate them.
    if (kind === "priceBasis") continue;
    const common = { kind, total: 4821, summary: WINDOW_SUMMARY, credit: LOW_BALANCE_CREDIT };
    const filters = { propertyType: "land" };
    const area = { latitude: 50.06, longitude: 19.94, radiusKm: 2 };
    const label = KIND_LABELS[kind];
    cases.push(
      { ...common, name: `search_transactions limit=50 ${label}`, tool: "search_transactions", args: { ...filters, location: "Kraków", limit: 50 }, rowCount: 50 },
      { ...common, name: `search_by_area limit=50 ${label}`, tool: "search_by_area", args: { ...filters, ...area, limit: 50 }, rowCount: 50 },
      { ...common, name: `search_by_area page=2 ${label}`, tool: "search_by_area", args: { ...filters, ...area, page: 2 }, rowCount: 50, rowStart: 50 },
      { ...common, name: `search_by_polygon limit=100 ${label}`, tool: "search_by_polygon", args: { ...filters, polygon: SQUARE_POLYGON, limit: 100 }, rowCount: 100 },
      { ...common, name: `search_by_polygon page=2 ${label}`, tool: "search_by_polygon", args: { ...filters, polygon: SQUARE_POLYGON, page: 2 }, rowCount: 50, rowStart: 50 },
    );
  }
  return cases;
}

interface MockFn {
  mockResolvedValueOnce(value: unknown): unknown;
  mockRejectedValueOnce(error: unknown): unknown;
}

export interface HandlerMocks {
  getTransactions: MockFn;
  getTransactionsSummary: MockFn;
  searchByPolygon: MockFn;
}

// Queues the API replies one handler call consumes.
export function queueCase(c: HandlerCase, mocks: HandlerMocks): void {
  const rows = buildRows(c.kind, c.rowCount, c.rowStart ?? 0);
  if (c.tool === "search_by_polygon") {
    // The route confirms a requested page in `pagination`; the polygon tool's page size is fixed at 50.
    const page = typeof c.args.page === "number" ? c.args.page : undefined;
    const pagination = page === undefined ? undefined : { page, limit: 50, total: c.total, pages: Math.ceil(c.total / 50) };
    mocks.searchByPolygon.mockResolvedValueOnce({ data: toSpatial(rows, c.total, false, pagination), creditInfo: c.credit });
    return;
  }
  mocks.getTransactions.mockResolvedValueOnce({
    data: {
      data: rows,
      pagination: { page: 1, limit: rows.length, total: c.total, pages: Math.ceil(c.total / 50) },
      ...(c.undatedExcluded ? { undated_excluded: c.undatedExcluded } : {}),
    },
    creditInfo: c.credit,
  });
  if (c.summary === "fail") mocks.getTransactionsSummary.mockRejectedValueOnce(new Error("timeout"));
  else mocks.getTransactionsSummary.mockResolvedValueOnce({ data: c.summary, creditInfo: c.credit });
}
