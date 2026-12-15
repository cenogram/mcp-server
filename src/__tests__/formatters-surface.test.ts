// Pins the public export surface of ../formatters.js so splitting it into modules
// cannot silently drop or add an export. Types are pinned at compile time (npm run check).
import { describe, it, expect } from "vitest";
import * as f from "../formatters.js";
import type { ResultFormat, PagingInfo, PriceStatsPeriod, LocationCoverage, CoverageMetric } from "../formatters.js";

type Kind = "function" | "string" | "number" | "object";

const EXPECTED: Record<string, Kind> = {
  MARKET_CAVEAT: "string",
  formatPLN: "function",
  formatArea: "function",
  formatNumber: "function",
  formatTransaction: "function",
  landUseHint: "function",
  fractionalShareNote: "function",
  transactionTypeNote: "function",
  formatTransactionSummaryOnly: "function",
  formatYearSeries: "function",
  formatTransactionList: "function",
  PARCEL_ID_EMPTY_NOTE: "string",
  formatMarketOverview: "function",
  formatPriceStats: "function",
  histogramScopeNote: "function",
  formatHistogram: "function",
  formatParcelResults: "function",
  formatCorpusCoverage: "function",
  formatParcelList: "function",
  formatStreetList: "function",
  formatParcelFeatures: "function",
  parcelSearchToResolve: "function",
  formatParcelResolve: "function",
  SPATIAL_DISPLAY_CAP: "number",
  formatSpatialResults: "function",
  spatialFeatureToTransaction: "function",
  spatialToTransactionsResponse: "function",
  formatBuildingAge: "function",
  formatBuildingBreakdown: "function",
  formatFloodBreakdown: "function",
  formatHeritageBreakdown: "function",
  LANDSLIDE_OVERLAP_NOTE: "string",
  formatLandslideBreakdown: "function",
  formatNatureBreakdown: "function",
  formatSubsurfaceBreakdown: "function",
  surroundingsCells: "function",
  formatSurroundings: "function",
  formatRoads: "function",
  formatTransitBreakdown: "function",
  permitCells: "function",
  formatPermitsBreakdown: "function",
  formatPermitsInArea: "function",
  formatDeveloperInvestments: "function",
  formatDeveloperInvestmentUnits: "function",
  formatDeveloperInvestmentUnit: "function",
  formatPrimaryMarketInArea: "function",
  formatPlanningBreakdown: "function",
  formatFarmland: "function",
  formatLocationHierarchy: "function",
  coverageKey: "function",
  buildCoverageMap: "function",
  formatNeighbourhoodNote: "function",
  formatLocationSearch: "function",
  formatCompareResults: "function",
  formatDemographics: "function",
  formatInfrastructureSignals: "function",
  formatRentalYield: "function",
  formatRentalYieldLocations: "function",
  formatPriceSpread: "function",
  formatPriceSpreadArea: "function",
  formatRentalYieldArea: "function",
  formatPriceSpreadLocations: "function",
  formatFloodRisk: "function",
  formatFloodRiskLocations: "function",
  COVERAGE_SAMPLE_NOTES: "object",
  formatValuation: "function",
  formatLandValuation: "function",
  valuationAssumptionsNote: "function",
  landValuationAssumptionsNote: "function",
  REPORT_LAYER_ORDER: "object",
  ORIENTATION_MIN_ELONGATION: "number",
  orientationLabel: "function",
  formatParcelReport: "function",
  formatParcelLandClass: "function",
  formatParcelMpzp: "function",
};

describe("formatters export surface", () => {
  it("exports exactly the expected runtime names", () => {
    expect(Object.keys(EXPECTED)).toHaveLength(75);
    expect(Object.keys(f).sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it("keeps the runtime kind of every export", () => {
    const actual = Object.fromEntries(Object.entries(f).map(([name, value]) => [name, typeof value]));
    expect(actual).toEqual(EXPECTED);
  });

  // Compile-time pin: a type missing from the barrel fails tsc, not this runtime check.
  it("still exports the public types", () => {
    const _format: ResultFormat = "compact";
    const _paging: PagingInfo = { page: 1, pageSize: 10, total: 0, maxPage: 1, costNote: "" };
    const _period: PriceStatsPeriod = { kind: "full_history" };
    const _coverage: LocationCoverage = new Map();
    const _metric: CoverageMetric = "price_spread";
    expect([_format, _paging.page, _period.kind, _coverage.size, _metric]).toEqual(["compact", 1, "full_history", 0, "price_spread"]);
  });
});
