// Sample bodies of the area-report endpoint: a fully populated report (largest output) and the
// insufficient-data answer. Shared by the tool tests and the leak guard.
import type { AreaReportResponse } from "../../area-report.js";

const NOTES = [
  "prices come from notarial deeds, not asking prices; medians cover market-price apartment transactions with a known price per m2 (fractional shares, non-market deeds and deeds whose price also covers other property that the deed does not split off are excluded)",
  "a price figure needs at least 10 priced deeds; below that the medians are null and only the counts are shown",
  "a resale figure needs at least 10 pairs; below that the return and price fields are null and only the pair count is shown",
  "quality.coverage and quality.confidence rest on n_priced of blocks.prices.overall (market all): below 10 suppressed, a small sample (low_sample) is indicative only, a large sample gives high confidence",
  "by_rooms counts RCN rooms (a kitchen counts as one), so it runs higher than the room counts in listings",
  "colours compare the area with location.reference: comparable means a difference within a small tolerance (in % for prices, in percentage points for resale and fast_resale); a side with fewer than 10 observations is not coloured",
  "colours[].market names the market a card is computed on: the prices colour rests on secondary-market medians, while blocks.prices.overall lists every market and its all row pools them, so the two medians can differ",
  "quality.as_of is the date of the newest transaction in the registry data, not necessarily in the drawn area",
  "sections based on asking prices (price spread, months of supply, rental yield) are not part of this response",
  "the drawn area is most of the reference unit, so the comparison adds little",
];

const REPORT_ID = "0123456789abcdef0123456789abcdef";

const price = (market: string, n: number, median: number | null) => ({
  market,
  n,
  n_priced: median === null ? 6 : n - 3,
  median_price_per_m2: median,
  p25_price_per_m2: median === null ? null : median - 1800,
  p75_price_per_m2: median === null ? null : median + 2100,
});

const pair = (n: number, ret: number | null) => ({
  n,
  median_return_pct: ret,
  median_real_return_pct: ret === null ? null : ret - 6.4,
  median_hold_days: ret === null ? null : 412,
  share_below_purchase_pct: ret === null ? null : 17.3,
  median_buy_price: ret === null ? null : 428000,
  median_sell_price: ret === null ? null : 497000,
  median_gain: ret === null ? null : 69000,
});

const ROOMS = ["1", "2", "3", "4", "5", "6+", "unknown"];
const SIZES = ["0-35", "35-45", "45-55", "55-65", "65-85", "85+", "unknown"];

export function fullAreaReport(): AreaReportResponse {
  return {
    location: {
      area_km2: 3.214,
      centroid: { latitude: 50.06, longitude: 19.94 },
      reference: { label: "Kraków (county)", scope_code: "1261" },
    },
    headline: { median_return_pct: 12.34, n: 187, min_hold_days: 180, mix_warning: "the median return differs noticeably depending on whether the purchase was on the primary or the secondary market; the headline uses secondary-market purchases only", unresolved_reason: null },
    blocks: {
      prices: {
        window: { from: "2024-11-14", to: "2026-11-13" },
        overall: [
          { ...price("all", 640, 16250), median_price: 712000, median_area_m2: 44.5 },
          { ...price("primary", 210, 17100), median_price: 760000, median_area_m2: 45 },
          { ...price("secondary", 430, 15800), median_price: 690000, median_area_m2: 44 },
        ],
        by_rooms: ROOMS.flatMap((b, i) => [
          { bucket: b, ...price("all", 120 - i * 9, 16000 + i * 90) },
          { bucket: b, ...price("secondary", 80 - i * 6, i === 6 ? null : 15600 + i * 80) },
        ]),
        by_area_band: SIZES.flatMap((b, i) => [
          { bucket: b, ...price("all", 130 - i * 10, 16000 - i * 40) },
          { bucket: b, ...price("secondary", 90 - i * 7, i === 6 ? null : 15500 - i * 30) },
        ]),
      },
      resale: {
        min_hold_days: 180,
        summary: pair(187, 12.34),
        funnel: { acts_in_area: 2410, acts_on_repeat_units: 640, acts_used: 187 },
        by_hold_period: ["hold_180_365d", "hold_1_2y", "hold_2_5y", "hold_gt_5y"].map((band, i) => ({ band, ...pair(60 - i * 11, i === 3 ? null : 9.5 + i)})),
        by_area_band: SIZES.map((band, i) => ({ band, ...pair(40 - i * 5, i === 6 ? null : 10.2 + i) })),
      },
      fast_resale: {
        min_hold_days: 30,
        max_hold_days: 180,
        summary: pair(42, 7.9),
        by_hold_period: [{ band: "flip_30_180d", ...pair(42, 7.9) }],
        by_area_band: SIZES.map((band, i) => ({ band, ...pair(14 - i, i > 4 ? null : 6.1 + i) })),
      },
    },
    colours: [
      { metric: "prices", state: "worse", direction: "lower_better", value_unit: "pln_per_m2", area_value: 15800, reference_value: 14100, n_area: 430, n_reference: 8210, delta: 12.06, delta_unit: "pct", reason: null },
      { metric: "resale", state: "better", direction: "higher_better", value_unit: "pct", area_value: 12.34, reference_value: 7.1, n_area: 187, n_reference: 4090, delta: 5.24, delta_unit: "points", reason: null },
      { metric: "fast_resale", state: "no_data", direction: "higher_better", value_unit: "pct", area_value: null, reference_value: 5.2, n_area: 7, n_reference: 900, delta: null, delta_unit: "points", reason: "area_below_min_n" },
    ],
    quality: { coverage: "full", confidence: "high", as_of: "2026-11-10", notes: NOTES },
    report_id: REPORT_ID,
  };
}

export function insufficientAreaReport(): AreaReportResponse {
  return {
    location: { area_km2: 0.412, centroid: null, reference: { label: "Kraków (county)", scope_code: "1261" } },
    headline: null,
    blocks: null,
    colours: [],
    quality: {
      coverage: "insufficient_data",
      confidence: "low",
      as_of: null,
      notes: ["the area holds too few market-price apartment transactions for any section of the report, so nothing was computed"],
    },
    report_id: REPORT_ID,
  };
}

export const SAMPLE_REPORT_ID = REPORT_ID;
