// Public formatter surface: the code lives in ./formatters/*; this file only re-exports it.
// Explicit lists (no `export *`) keep the internal helpers of shared.ts off the public API.

export { MARKET_CAVEAT, formatPLN, formatArea, formatNumber } from "./formatters/shared.js";
export type { ResultFormat, PagingInfo } from "./formatters/shared.js";
export {
  formatTransaction, landUseHint, fractionalShareNote, transactionTypeNote, formatTransactionSummaryOnly,
  formatYearSeries, formatTransactionList, PARCEL_ID_EMPTY_NOTE,
} from "./formatters/transactions.js";
export {
  formatMarketOverview, formatPriceStats, histogramScopeNote, formatHistogram,
} from "./formatters/market.js";
export type { PriceStatsPeriod } from "./formatters/market.js";
export {
  formatParcelResults, formatCorpusCoverage, formatParcelList, formatStreetList, formatParcelFeatures,
  parcelSearchToResolve, formatParcelResolve,
} from "./formatters/parcels.js";
export {
  SPATIAL_DISPLAY_CAP, formatSpatialResults, spatialFeatureToTransaction, spatialToTransactionsResponse,
} from "./formatters/spatial.js";
export {
  formatBuildingAge, formatBuildingBreakdown, formatFloodBreakdown, formatHeritageBreakdown,
  LANDSLIDE_OVERLAP_NOTE, formatLandslideBreakdown, formatNatureBreakdown, formatSubsurfaceBreakdown,
} from "./formatters/parcel-hazards.js";
export {
  surroundingsCells, formatSurroundings, formatRoads, formatTransitBreakdown, permitCells,
  formatPermitsBreakdown,
} from "./formatters/parcel-surroundings.js";
export { formatPermitsInArea, formatDeveloperInvestments, formatPrimaryMarketInArea } from "./formatters/permits-investments.js";
export { formatDeveloperInvestmentUnit, formatDeveloperInvestmentUnits } from "./formatters/developer-units.js";
export { formatPlanningBreakdown, formatFarmland } from "./formatters/planning.js";
export {
  formatLocationHierarchy, coverageKey, buildCoverageMap, formatNeighbourhoodNote, formatLocationSearch,
} from "./formatters/locations.js";
export type { LocationCoverage } from "./formatters/locations.js";
export {
  formatCompareResults, formatDemographics, formatInfrastructureSignals,
} from "./formatters/compare-demographics.js";
export {
  formatRentalYield, formatRentalYieldLocations, formatPriceSpread, formatPriceSpreadArea,
  formatRentalYieldArea, formatPriceSpreadLocations, formatFloodRisk, formatFloodRiskLocations,
  COVERAGE_SAMPLE_NOTES,
} from "./formatters/yield-spread-flood.js";
export type { CoverageMetric } from "./formatters/yield-spread-flood.js";
export {
  formatValuation, formatLandValuation, valuationAssumptionsNote, landValuationAssumptionsNote,
} from "./formatters/valuation.js";
export {
  REPORT_LAYER_ORDER, ORIENTATION_MIN_ELONGATION, orientationLabel,
} from "./formatters/parcel-report-sections.js";
export { formatParcelReport, formatParcelLandClass, formatParcelMpzp } from "./formatters/parcel-report.js";
