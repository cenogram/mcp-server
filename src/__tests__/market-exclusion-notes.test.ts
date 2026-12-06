// What a median leaves out: price/m² medians name three classes, aggregates of the total price name two.
import { describe, it, expect } from "vitest";
import { MARKET_CAVEAT, formatMarketOverview, formatPriceStats } from "../formatters.js";
import { MARKET_CAVEAT_PER_M2 } from "../formatters/shared.js";
import { MARKET_NOTE } from "../tools/shared.js";
import { serverInstructions } from "../index.js";
import type { PricePerM2Row, StatsResponse } from "../api-client.js";

const THIRD_CLASS = "deeds whose price also covers other property and cannot be split off";

describe("exclusion classes in texts", () => {
  it("the per-m² caveat names fractional shares, non-market deeds and unsplit multi-property deeds", () => {
    expect(MARKET_CAVEAT_PER_M2).toContain("fractional shares");
    expect(MARKET_CAVEAT_PER_M2).toContain("non-market deeds");
    expect(MARKET_CAVEAT_PER_M2).toContain(THIRD_CLASS);
  });

  it("the caveat of total-price aggregates stays at two classes", () => {
    expect(MARKET_CAVEAT).not.toContain("other property");
  });

  it("price statistics carry the per-m² caveat, the market overview the plain one", () => {
    const rows: PricePerM2Row[] = [{ district: "Mokotów", avg_price_m2: 16000, median_price_m2: 15200, count: 5000 }];
    expect(formatPriceStats(rows)).toContain(MARKET_CAVEAT_PER_M2);
    const stats = {
      counts: { transactions: 1, parcels: 1, buildings: 1, units: 1, addresses: 1 },
      prices: { total: 1, avg_price: 1, median_price: 1, min_price: 1, max_price: 1 },
      dateRange: { min_date: "2020-01-01", max_date: "2024-12-31" },
      byDistrict: [],
      byPropertyType: [],
      byMarketType: [],
    } as unknown as StatsResponse;
    const overview = formatMarketOverview(stats);
    expect(overview).toContain(MARKET_CAVEAT);
    expect(overview).not.toContain("other property");
  });

  it("the valuation note and the server instructions name the third class", () => {
    expect(MARKET_NOTE).toContain(THIRD_CLASS);
    const text = serverInstructions();
    expect(text).toContain("for price/m², deeds priced with other property and not split");
    expect(text).toContain("counts stay full");
  });
});
