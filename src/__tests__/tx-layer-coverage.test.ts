import { describe, expect, it } from "vitest";
import {
  formatFloodBreakdown, formatHeritageBreakdown, formatLandslideBreakdown,
  formatNatureBreakdown, formatSubsurfaceBreakdown,
} from "../formatters/parcel-hazards.js";
import { formatTransitBreakdown } from "../formatters/parcel-surroundings.js";
import { formatPlanningBreakdown } from "../formatters/planning.js";
import type { PlanningResponse, PlanningRow } from "../api-client.js";

const formatters = [
  ["flood", formatFloodBreakdown, "No mapped flood-hazard zone"],
  ["heritage", formatHeritageBreakdown, "No heritage-listing records found"],
  ["landslide", formatLandslideBreakdown, "No mapped landslide-hazard zone"],
  ["subsurface", formatSubsurfaceBreakdown, "No mapped mining terrain"],
  ["transit", formatTransitBreakdown, "No public transport stop is recorded"],
  ["nature", formatNatureBreakdown, "does not distinguish"],
] as const;

describe.each(formatters)("%s empty transaction coverage", (layer, format, legacyText) => {
  const empty = { data: [], truncated: false };

  it("keeps the legacy wording when coverage is absent", () => {
    expect(format(empty)).toContain(legacyText);
  });

  it("keeps the checked empty wording", () => {
    const result = format({ ...empty, coverage: "covered_no_data", parcels_total: 2 });
    if (layer === "nature") {
      expect(result).toBe("No forest within 2 km and no protected natural area overlaps this transaction's parcels (or the id was not found). An empty result is never a statement that building is allowed — this layer does not cover local zoning plans, planning-permission decisions or areas under designation.");
    } else {
      expect(result).toBe(format(empty));
    }
  });

  it.each([undefined, null, 1, 2])("does not claim absence when the check is unconfirmed and total is %s", (parcels_total) => {
    expect(format({ ...empty, coverage: "not_covered", parcels_total })).toBe(
      "We could not confirm that every parcel linked to this transaction was checked for this layer. An empty result is not proof that nothing is there.",
    );
  });

  it("distinguishes no linked parcel or an unknown id", () => {
    expect(format({ ...empty, coverage: "not_covered", parcels_total: 0 })).toBe(
      "This transaction has no linked parcel, or the id was not found. This layer could not be checked.",
    );
  });
});

// Note texts as the API sends them for a deed.
const SHARES = "Percentages are relative to the cadastral parcel geometry; zone and overlay percentages are independent — overlays (infill / downtown) may overlap base zones, so sums can exceed 100%.";
const CHECKED_EMPTY = "The municipality has an adopted general plan, but no planning-zone data covers these parcels in our sources yet.";
const UNCHECKED_EMPTY = "The municipality has an adopted general plan, but not all of these parcels have been checked against it yet — the empty list is NOT a finding that no planning zone covers them.";
const UNCHECKED_ROWS = "Some linked parcels have not been checked against the plan yet, so their zones may be missing here.";
const NOT_PUBLISHED = "No published general plan (plan ogólny) data is available for these parcels' municipality in our sources yet — this is NOT a statement that no plan exists.";

describe("planning note about unchecked parcels", () => {
  const zone: PlanningRow = {
    parcel_ord: 1, kind: "zone", zone_symbol: "SW", zone_name: null, pct_of_parcel: 100,
    max_building_height_m: null, max_development_intensity: null, max_built_up_coverage_pct: null,
    min_bio_active_area_pct: null, params_mixed: false, effective_from: null,
  };
  const res = (data: PlanningRow[], coverage: PlanningResponse["coverage"], note: string | null): PlanningResponse => ({
    data, truncated: false, coverage, parcels_total: 2, parcels_covered: coverage === "not_covered" ? 0 : 2, note,
  });

  it("replaces the empty-list sentence, which would read as a finding", () => {
    expect(formatPlanningBreakdown(res([], "covered_no_data", UNCHECKED_EMPTY))).toBe(UNCHECKED_EMPTY);
  });

  it("follows a non-empty list without repeating the share footnote", () => {
    const text = formatPlanningBreakdown(res([zone], "covered", `${SHARES} ${UNCHECKED_ROWS}`));
    expect(text).toContain(`Note: ${UNCHECKED_ROWS}`);
    expect(text).not.toContain(SHARES);
  });

  it.each([
    ["checked empty list", [], "covered_no_data", CHECKED_EMPTY],
    ["checked rows", [zone], "covered", SHARES],
    ["no published plan", [], "not_covered", NOT_PUBLISHED],
  ] as const)("adds nothing for an ordinary note: %s", (_case, data, coverage, note) => {
    expect(formatPlanningBreakdown(res([...data], coverage, note))).toBe(formatPlanningBreakdown(res([...data], coverage, null)));
  });
});
