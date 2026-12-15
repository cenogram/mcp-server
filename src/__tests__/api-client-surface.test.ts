// Pins the public export surface of ../api-client.js so splitting it into modules
// cannot silently drop or add an export. Types are pinned at compile time (npm run check).
import { describe, it, expect } from "vitest";
import * as c from "../api-client.js";
import type {
  ApiResponse, BuildingAgeEstimate, BuildingBreakdownResponse, BuildingBreakdownRow, CompareDemographicsIndicator,
  CompareEntry, CompareParams, CompareResponse, CorpusCoverage, CreditInfo, DeedRecord, DeedRecordAddress,
  DeedRecordHeader, DeedRecordObject, DeedRecordProperty, DeedRecordRepresentative, DeedRecordResponse,
  DeedRecordSource, DemographicsIndicator, DemographicsResponse, DeveloperInvestmentRow, DeveloperInvestmentsResponse,
  DeveloperInvestmentsSummary, DeveloperKindCounts, DeveloperUnitDetail, DeveloperUnitPricePoint,
  DeveloperUnitPriceSummary, DeveloperUnitResponse, DeveloperUnitRow, DeveloperUnitsInvestment, DeveloperUnitsResponse,
  DistrictCoverageGmina, DistrictCoverageItem,
  DistrictCoverageResponse, FarmlandResponse, FarmlandRow, FloodBreakdownResponse, FloodBreakdownRow,
  FloodRiskLocation, FloodRiskLocationsResponse, FloodRiskResponse, FloodScenario, HeritageBreakdownResponse,
  HeritageBreakdownRow, HeritageSite, HistogramBin, InfraTender, InfrastructureSignalsResponse,
  LandValuationComparable, LandValuationResponse, LandslideBreakdownResponse, LandslideBreakdownRow, LandslideZone,
  LocationItem, LocationRef, LocationSearchItem, NatureArea, NatureBreakdownResponse, NatureBreakdownRow,
  ParcelFeature, ParcelFeatureCollection, ParcelLandClassResponse, ParcelListParams, ParcelListResponse,
  ParcelListRow, ParcelMpzpDesignation, ParcelMpzpPlan, ParcelMpzpResponse, ParcelMpzpSeeAlso, ParcelReportResponse,
  ParcelResolveMatch, ParcelResolveResponse, ParcelSearchResponse, ParcelSearchResult, ParsedLocationCandidates,
  Percentiles, PermitRecord, PermitsAreaCategoryCount, PermitsAreaRecord, PermitsAreaResponse, PermitsResponse,
  PlanningResponse, PlanningRow, PricePerM2Row, PriceSpreadLocation, PriceSpreadLocationsResponse,
  PrimaryMarketAreaResponse, PrimaryMarketBand, PrimaryMarketProject,
  PriceSpreadResponse, PriceSpreadSpatialResponse, RentalYieldLocation, RentalYieldLocationsResponse,
  RentalYieldResponse, RentalYieldSpatialResponse, ReportDemographicsSection, ReportDesignationContext,
  ReportInfraSection, ReportLocationContext, ReportMarketByType, ReportMarketContext, ReportMarketLevel,
  ReportMarketTypeLevel, ReportPreset, ReportSection, ReportShape, ReportShapeInset, ResolveParcelParams,
  RoadsBreakdownResponse, RoadsBreakdownRow, SpatialAreaLocation, SpatialAreaParams, SpatialFeature,
  SpatialFeatureProperties, SpatialQuality, SpatialSearchParams, SpatialSearchResponse, SpatialTxInput,
  StatsResponse, StreetListResponse, StreetListRow, SubsurfaceBreakdownResponse, SubsurfaceBreakdownRow,
  SubsurfaceGroundwaterBody, SubsurfaceMiningTerrain, SurroundingsResponse, SurroundingsRow, Transaction,
  TransactionParams, TransactionsResponse, TransactionsSummary, TransitBreakdownResponse, TransitBreakdownRow,
  TxWindow, ValuationComparable, ValuationResponse, YearSeriesRow, YearSeriesSummary,
} from "../api-client.js";

type Kind = "function" | "string" | "number" | "object";

// Classes report typeof "function".
const EXPECTED: Record<string, Kind> = {
  getDemographics: "function",
  getInfrastructureSignals: "function",
  OAUTH_CTX_PREFIX: "string",
  encodeOAuthCtx: "function",
  decodeOAuthCtx: "function",
  parseRetryAfterSeconds: "function",
  formatRetryAfter: "function",
  ApiHttpError: "function",
  parseLocationCandidates: "function",
  isExpectedApiError: "function",
  GET_TIMEOUT_MS: "number",
  fetchApi: "function",
  fetchApiPost: "function",
  ApiTimeoutError: "function",
  getStats: "function",
  getTransactions: "function",
  getTransactionsSummary: "function",
  getPricePerM2: "function",
  getDistricts: "function",
  getRentalYield: "function",
  getRentalYieldLocations: "function",
  getPriceSpread: "function",
  getPriceSpreadSpatial: "function",
  getRentalYieldSpatial: "function",
  getPriceSpreadLocations: "function",
  getFloodRisk: "function",
  getFloodRiskLocations: "function",
  getValuation: "function",
  getLandValuation: "function",
  getLocations: "function",
  searchLocations: "function",
  getDistrictCoverage: "function",
  getPriceHistogram: "function",
  searchParcels: "function",
  listParcels: "function",
  getStreets: "function",
  getParcelsMap: "function",
  searchParcelsByPolygon: "function",
  resolveParcel: "function",
  getParcelReport: "function",
  getParcelLandClass: "function",
  getParcelMpzp: "function",
  searchByPolygon: "function",
  compareLocations: "function",
  getBuildingBreakdown: "function",
  DEED_OBJECT_ID_FIELD: "string",
  getTransactionProperties: "function",
  getTransactionFlood: "function",
  getTransactionHeritage: "function",
  getTransactionLandslide: "function",
  getTransactionNature: "function",
  getTransactionSubsurface: "function",
  getTransactionSurroundings: "function",
  getTransactionRoads: "function",
  getTransactionTransit: "function",
  getTransactionPermits: "function",
  getPermitsInArea: "function",
  getDeveloperInvestments: "function",
  getDeveloperInvestmentUnits: "function",
  getDeveloperInvestmentUnit: "function",
  getPrimaryMarketInArea: "function",
  getTransactionPlanning: "function",
  getTransactionFarmland: "function",
};

// Compile-time pin: a type missing from the barrel fails tsc (npm run check), not a runtime check.
export type PinnedTypes = [
  ApiResponse<unknown>, BuildingAgeEstimate, BuildingBreakdownResponse, BuildingBreakdownRow, CompareDemographicsIndicator,
  CompareEntry, CompareParams, CompareResponse, CorpusCoverage, CreditInfo, DeedRecord, DeedRecordAddress,
  DeedRecordHeader, DeedRecordObject, DeedRecordProperty, DeedRecordRepresentative, DeedRecordResponse,
  DeedRecordSource, DemographicsIndicator, DemographicsResponse, DeveloperInvestmentRow, DeveloperInvestmentsResponse,
  DeveloperInvestmentsSummary, DeveloperKindCounts, DeveloperUnitDetail, DeveloperUnitPricePoint,
  DeveloperUnitPriceSummary, DeveloperUnitResponse, DeveloperUnitRow, DeveloperUnitsInvestment, DeveloperUnitsResponse,
  DistrictCoverageGmina, DistrictCoverageItem,
  DistrictCoverageResponse, FarmlandResponse, FarmlandRow, FloodBreakdownResponse, FloodBreakdownRow,
  FloodRiskLocation, FloodRiskLocationsResponse, FloodRiskResponse, FloodScenario, HeritageBreakdownResponse,
  HeritageBreakdownRow, HeritageSite, HistogramBin, InfraTender, InfrastructureSignalsResponse,
  LandValuationComparable, LandValuationResponse, LandslideBreakdownResponse, LandslideBreakdownRow, LandslideZone,
  LocationItem, LocationRef, LocationSearchItem, NatureArea, NatureBreakdownResponse, NatureBreakdownRow,
  ParcelFeature, ParcelFeatureCollection, ParcelLandClassResponse, ParcelListParams, ParcelListResponse,
  ParcelListRow, ParcelMpzpDesignation, ParcelMpzpPlan, ParcelMpzpResponse, ParcelMpzpSeeAlso, ParcelReportResponse,
  ParcelResolveMatch, ParcelResolveResponse, ParcelSearchResponse, ParcelSearchResult, ParsedLocationCandidates,
  Percentiles, PermitRecord, PermitsAreaCategoryCount, PermitsAreaRecord, PermitsAreaResponse, PermitsResponse,
  PlanningResponse, PlanningRow, PricePerM2Row, PriceSpreadLocation, PriceSpreadLocationsResponse,
  PrimaryMarketAreaResponse, PrimaryMarketBand, PrimaryMarketProject,
  PriceSpreadResponse, PriceSpreadSpatialResponse, RentalYieldLocation, RentalYieldLocationsResponse,
  RentalYieldResponse, RentalYieldSpatialResponse, ReportDemographicsSection, ReportDesignationContext,
  ReportInfraSection, ReportLocationContext, ReportMarketByType, ReportMarketContext, ReportMarketLevel,
  ReportMarketTypeLevel, ReportPreset, ReportSection, ReportShape, ReportShapeInset, ResolveParcelParams,
  RoadsBreakdownResponse, RoadsBreakdownRow, SpatialAreaLocation, SpatialAreaParams, SpatialFeature,
  SpatialFeatureProperties, SpatialQuality, SpatialSearchParams, SpatialSearchResponse, SpatialTxInput,
  StatsResponse, StreetListResponse, StreetListRow, SubsurfaceBreakdownResponse, SubsurfaceBreakdownRow,
  SubsurfaceGroundwaterBody, SubsurfaceMiningTerrain, SurroundingsResponse, SurroundingsRow, Transaction,
  TransactionParams, TransactionsResponse, TransactionsSummary, TransitBreakdownResponse, TransitBreakdownRow,
  TxWindow, ValuationComparable, ValuationResponse, YearSeriesRow, YearSeriesSummary,
];

describe("api-client export surface", () => {
  it("exports exactly the expected runtime names", () => {
    expect(Object.keys(EXPECTED)).toHaveLength(63);
    expect(Object.keys(c).sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  it("keeps the runtime kind of every export", () => {
    const actual = Object.fromEntries(Object.entries(c).map(([name, value]) => [name, typeof value]));
    expect(actual).toEqual(EXPECTED);
  });

  it("still exports the public types", () => {
    const _pinned: PinnedTypes | null = null;
    expect(_pinned).toBeNull();
  });
});
