// Sample bodies of the unit list and the unit price history of one developer investment: invented values.
// Shared by the formatter and tool tests and by the reply stub.
import type { DeveloperUnitDetail, DeveloperUnitResponse, DeveloperUnitRow, DeveloperUnitsInvestment, DeveloperUnitsResponse } from "../../api-client.js";

// Service note verbatim: the guard test scans what the tool prints.
const NOTE =
  "Asking prices from the developer's price list, not transaction prices. A unit is listed on its own: never match it to a registered deed. Units sold or reserved are not listed; a unit that left the list can still be read by its unit_id.";

export const UNIT_ID_MOVED = "ov0YAEtxeFw_KhYCC7ftjQ";
export const UNIT_ID_STEADY = "iUbZBFqtrD0bE4-sQRPqaQ";
export const UNIT_ID_PROFILE = "Hw4sycb-9g0u3P4ryFwIZg";

export const INVESTMENT: DeveloperUnitsInvestment = {
  investment_id: 41, name: "Osiedle Zielone", brand: { id: "zielone", name: "Zielone Domy" }, locality: "Kraków",
  addresses: ["Złota 5, Kraków", "Złota 7, Kraków"], addresses_total: 2,
  price_list_date: "2026-12-01",
};

const history = (over: Partial<DeveloperUnitRow["price_history"]> = {}): DeveloperUnitRow["price_history"] => ({
  first_price_total: 672_000, first_price_pm2: 12_400, first_date: "2026-05-01", changes: 0, last_change_date: null, pct_since_first: 0, ...over,
});

export const UNIT_MOVED: DeveloperUnitRow = {
  unit_id: UNIT_ID_MOVED, label: "12", address: "Złota 5, Kraków", area_m2: 54.2, area_source: "declared", rooms: "3", floor: "2",
  price_total: 689_000, price_pm2: 12_712, status: null, excluded_from_stats: null, first_listed: "2026-05-01",
  price_history: history({ changes: 2, last_change_date: "2026-09-12", pct_since_first: 2.5 }),
};

export const UNIT_STEADY: DeveloperUnitRow = {
  unit_id: UNIT_ID_STEADY, label: "12B", address: "Złota 5, Kraków", area_m2: 38, area_source: "derived", rooms: "2", floor: "0",
  price_total: 456_000, price_pm2: 12_000, status: null, excluded_from_stats: null, first_listed: "2026-06-03",
  price_history: history({ first_price_total: 456_000, first_price_pm2: 12_000, first_date: "2026-06-03" }),
};

export const UNIT_PROFILE: DeveloperUnitRow = {
  unit_id: UNIT_ID_PROFILE, label: null, address: "Złota 7, Kraków", area_m2: null, area_source: "unknown", rooms: null, floor: null,
  price_total: 9_800, price_pm2: null, status: null, excluded_from_stats: "ancillary", first_listed: "2026-05-01",
  price_history: history({ first_price_total: 9_800, first_price_pm2: null }),
};

export function unitsPage(over: Partial<DeveloperUnitsResponse> = {}): DeveloperUnitsResponse {
  return {
    locked: false, investment: INVESTMENT, as_of: "2026-12-01", units_total: 3,
    data: [UNIT_MOVED, UNIT_STEADY, UNIT_PROFILE],
    pagination: { page: 1, limit: 50, total: 3, pages: 1 },
    note: NOTE, ...over,
  };
}

export const UNIT_DETAIL: DeveloperUnitDetail = {
  ...UNIT_MOVED,
  withdrawn_since: null,
  price_history: {
    ...UNIT_MOVED.price_history,
    points: [
      { from: "2026-05-01", to: "2026-07-10", price_total: 672_000, price_pm2: 12_400 },
      { from: "2026-07-10", to: "2026-09-12", price_total: 679_000, price_pm2: 12_528 },
      { from: "2026-09-12", to: null, price_total: 689_000, price_pm2: 12_712 },
    ],
    withdrawn_periods: [],
  },
};

export function unitDetail(over: Partial<DeveloperUnitResponse> = {}): DeveloperUnitResponse {
  return { locked: false, investment: INVESTMENT, as_of: "2026-12-01", unit: UNIT_DETAIL, note: NOTE, ...over };
}
