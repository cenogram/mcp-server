// Public surface of the API client. The HTTP core and each endpoint family live in ./api-client/;
// re-exports are explicit (no `export *`) so internal helpers stay out of the package API.

export {
  ApiHttpError, ApiTimeoutError, GET_TIMEOUT_MS, OAUTH_CTX_PREFIX, decodeOAuthCtx, encodeOAuthCtx, fetchApi,
  fetchApiPost, formatRetryAfter, isExpectedApiError, parseLocationCandidates, parseRetryAfterSeconds,
} from "./api-client/http.js";
export type { ApiResponse, CreditInfo, LocationItem, ParsedLocationCandidates } from "./api-client/http.js";
export {
  getDistricts, getPriceHistogram, getPricePerM2, getStats, getTransactions, getTransactionsSummary,
} from "./api-client/transactions.js";
export type {
  HistogramBin, LocationRef, Percentiles, PricePerM2Row, StatsResponse, Transaction, TransactionParams,
  TransactionsResponse, TransactionsSummary, TxWindow, YearSeriesRow, YearSeriesSummary,
} from "./api-client/transactions.js";
export {
  getDemographics, getFloodRisk, getFloodRiskLocations, getInfrastructureSignals, getPriceSpread,
  getPriceSpreadLocations, getPriceSpreadSpatial, getRentalYield, getRentalYieldLocations, getRentalYieldSpatial,
} from "./api-client/metrics.js";
export type {
  DemographicsIndicator, DemographicsResponse, FloodRiskLocation, FloodRiskLocationsResponse, FloodRiskResponse,
  InfraTender, InfrastructureSignalsResponse, PriceSpreadLocation, PriceSpreadLocationsResponse, PriceSpreadResponse,
  PriceSpreadSpatialResponse, RentalYieldLocation, RentalYieldLocationsResponse, RentalYieldResponse,
  RentalYieldSpatialResponse, SpatialAreaLocation, SpatialAreaParams, SpatialQuality, SpatialTxInput,
} from "./api-client/metrics.js";
export { getLandValuation, getValuation } from "./api-client/valuation.js";
export type {
  LandValuationComparable, LandValuationResponse, ValuationComparable, ValuationResponse,
} from "./api-client/valuation.js";
export { getDistrictCoverage, getLocations, searchLocations } from "./api-client/locations.js";
export type {
  DistrictCoverageGmina, DistrictCoverageItem, DistrictCoverageResponse, LocationSearchItem,
} from "./api-client/locations.js";
export {
  getParcelsMap, getStreets, listParcels, resolveParcel, searchParcels, searchParcelsByPolygon,
} from "./api-client/parcels.js";
export type {
  CorpusCoverage, ParcelFeature, ParcelFeatureCollection, ParcelListParams, ParcelListResponse, ParcelListRow,
  ParcelResolveMatch, ParcelResolveResponse, ParcelSearchResponse, ParcelSearchResult, ResolveParcelParams,
  StreetListResponse, StreetListRow,
} from "./api-client/parcels.js";
export { getParcelLandClass, getParcelMpzp, getParcelReport } from "./api-client/parcel-report.js";
export type {
  ParcelLandClassResponse, ParcelMpzpDesignation, ParcelMpzpPlan, ParcelMpzpResponse, ParcelMpzpSeeAlso,
  ParcelReportResponse, ReportDemographicsSection, ReportDesignationContext, ReportInfraSection,
  ReportLocationContext, ReportMarketByType, ReportMarketContext, ReportMarketLevel, ReportMarketTypeLevel,
  ReportPreset, ReportSection, ReportShape, ReportShapeInset,
} from "./api-client/parcel-report.js";
export { compareLocations, getBuildingBreakdown, searchByPolygon } from "./api-client/spatial-compare.js";
export type {
  BuildingAgeEstimate, BuildingBreakdownResponse, BuildingBreakdownRow, CompareDemographicsIndicator, CompareEntry,
  CompareParams, CompareResponse, SpatialFeature, SpatialFeatureProperties, SpatialSearchParams,
  SpatialSearchResponse,
} from "./api-client/spatial-compare.js";
export {
  DEED_OBJECT_ID_FIELD, getTransactionFarmland, getTransactionFlood, getTransactionHeritage, getTransactionLandslide,
  getTransactionNature, getTransactionPermits, getTransactionPlanning, getTransactionProperties, getTransactionRoads,
  getTransactionSubsurface, getTransactionSurroundings, getTransactionTransit,
} from "./api-client/tx-layers.js";
export type {
  DeedRecord, DeedRecordAddress, DeedRecordHeader, DeedRecordObject, DeedRecordProperty, DeedRecordRepresentative,
  DeedRecordResponse, DeedRecordSource, FarmlandResponse, FarmlandRow, FloodBreakdownResponse, FloodBreakdownRow,
  FloodScenario, HeritageBreakdownResponse, HeritageBreakdownRow, HeritageSite, LandslideBreakdownResponse,
  LandslideBreakdownRow, LandslideZone, NatureArea, NatureBreakdownResponse, NatureBreakdownRow, PermitRecord,
  PermitsResponse, PlanningResponse, PlanningRow, RoadsBreakdownResponse, RoadsBreakdownRow,
  SubsurfaceBreakdownResponse, SubsurfaceBreakdownRow, SubsurfaceGroundwaterBody, SubsurfaceMiningTerrain,
  SurroundingsResponse, SurroundingsRow, TransitBreakdownResponse, TransitBreakdownRow,
} from "./api-client/tx-layers.js";
export {
  getDeveloperInvestments, getDeveloperInvestmentUnit, getDeveloperInvestmentUnits, getPermitsInArea, getPrimaryMarketInArea,
} from "./api-client/permits-investments.js";
export type {
  DeveloperInvestmentRow, DeveloperInvestmentsResponse, DeveloperInvestmentsSummary, DeveloperKindCounts,
  DeveloperPriceChange, DeveloperPriceChangeReason, DeveloperPriceChangeWindow, DeveloperUnitMix,
  DeveloperUnitAreaSource, DeveloperUnitDetail, DeveloperUnitExclusion, DeveloperUnitPricePoint, DeveloperUnitPriceSummary,
  DeveloperUnitResponse, DeveloperUnitRow, DeveloperUnitsInvestment, DeveloperUnitsResponse,
  PermitsAreaCategoryCount, PermitsAreaRecord, PermitsAreaResponse, PrimaryMarketAreaResponse, PrimaryMarketBand,
  PrimaryMarketProject,
} from "./api-client/permits-investments.js";
