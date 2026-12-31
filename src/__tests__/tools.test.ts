import { describe, it, expect } from "vitest";
import { findGuardToken } from "./guard-tokens.js";
import { registerTools } from "../tools.js";
import {
  mapPropertyType,
  mapMarketType,
  mapUnitFunction,
  mapBuildingType,
  mapOwnershipTypes,
  mapTransactionTypes,
  radiusKmToBbox,
  filterByLocation,
  PROPERTY_TYPES,
  MARKET_TYPES,
  resolveDistrict,
} from "../mappings.js";
import { encodeOAuthCtx, decodeOAuthCtx, OAUTH_CTX_PREFIX } from "../api-client.js";

describe("mapPropertyType", () => {
  it("maps 'unit' to 4", () => {
    expect(mapPropertyType("unit")).toBe(4);
  });

  it("maps 'land' to 1", () => {
    expect(mapPropertyType("land")).toBe(1);
  });

  it("maps 'building' to 2", () => {
    expect(mapPropertyType("building")).toBe(2);
  });

  it("maps 'developed_land' to 3", () => {
    expect(mapPropertyType("developed_land")).toBe(3);
  });

  it("returns undefined for undefined", () => {
    expect(mapPropertyType(undefined)).toBeUndefined();
  });

  it("returns undefined for unknown value", () => {
    expect(mapPropertyType("unknown")).toBeUndefined();
  });
});

describe("mapMarketType", () => {
  it("maps 'primary' to 1", () => {
    expect(mapMarketType("primary")).toBe(1);
  });

  it("maps 'secondary' to 2", () => {
    expect(mapMarketType("secondary")).toBe(2);
  });

  it("returns undefined for undefined", () => {
    expect(mapMarketType(undefined)).toBeUndefined();
  });

  it("passes 'unknown' through as the NULL sentinel", () => {
    expect(mapMarketType("unknown")).toBe("unknown");
  });

  it("throws for a value outside the list instead of dropping the filter", () => {
    expect(() => mapMarketType("other")).toThrow(/marketType must be one of/);
    expect(() => mapMarketType("toString")).toThrow(/marketType must be one of/);
  });
});

describe("radiusKmToBbox", () => {
  it("returns [minLng, minLat, maxLng, maxLat] - lng-first!", () => {
    const [minLng, minLat, maxLng, maxLat] = radiusKmToBbox(52.23, 21.01, 2);

    // Verify order: longitude first, latitude second
    expect(minLng).toBeLessThan(21.01);
    expect(maxLng).toBeGreaterThan(21.01);
    expect(minLat).toBeLessThan(52.23);
    expect(maxLat).toBeGreaterThan(52.23);
  });

  it("produces symmetric bbox around center", () => {
    const [minLng, minLat, maxLng, maxLat] = radiusKmToBbox(52.23, 21.01, 2);

    expect(maxLat - 52.23).toBeCloseTo(52.23 - minLat, 5);
    expect(maxLng - 21.01).toBeCloseTo(21.01 - minLng, 5);
  });

  it("lat delta is ~0.018 per km (1/111)", () => {
    const [, minLat, , maxLat] = radiusKmToBbox(52, 21, 1);
    const latDelta = maxLat - minLat;
    // 2km total span / 111 ≈ 0.018
    expect(latDelta).toBeCloseTo(2 / 111, 3);
  });

  it("lng delta is wider than lat delta at Polish latitudes", () => {
    const [minLng, minLat, maxLng, maxLat] = radiusKmToBbox(52, 21, 5);
    const latSpan = maxLat - minLat;
    const lngSpan = maxLng - minLng;
    // At lat 52°, cos(52°) ≈ 0.616, so lng span should be ~1.62x lat span
    expect(lngSpan).toBeGreaterThan(latSpan);
    expect(lngSpan / latSpan).toBeCloseTo(1 / Math.cos((52 * Math.PI) / 180), 2);
  });

  it("small radius produces small bbox", () => {
    const [minLng, minLat, maxLng, maxLat] = radiusKmToBbox(52, 21, 0.1);
    expect(maxLat - minLat).toBeLessThan(0.01);
    expect(maxLng - minLng).toBeLessThan(0.01);
  });
});

describe("filterByLocation", () => {
  const districts = [
    "Mokotów",
    "Śródmieście",
    "Wola",
    "Kraków-Podgórze",
    "Kraków-Śródmieście",
    "Gdańsk",
    "Lublin",
  ];

  it("matches exact city name", () => {
    expect(filterByLocation("Gdańsk", districts)).toEqual(["Gdańsk"]);
  });

  it("matches partial name (Kraków)", () => {
    const result = filterByLocation("Kraków", districts);
    expect(result).toEqual(["Kraków-Podgórze", "Kraków-Śródmieście"]);
  });

  it("is case-insensitive", () => {
    expect(filterByLocation("mokotów", districts)).toEqual(["Mokotów"]);
    expect(filterByLocation("GDAŃSK", districts)).toEqual(["Gdańsk"]);
  });

  it("'Warszawa' does not match Warsaw districts (filterByLocation is substring only)", () => {
    const result = filterByLocation("Warszawa", districts);
    expect(result).toEqual([]);
  });

  it("returns empty array for no match", () => {
    expect(filterByLocation("Poznań", districts)).toEqual([]);
  });

  it("matches district name directly", () => {
    expect(filterByLocation("Mokotów", districts)).toEqual(["Mokotów"]);
  });
});

describe("resolveDistrict", () => {
  const allDistricts = [
    "Warszawa", "Bemowo", "Białołęka", "Bielany", "Mokotów", "Ochota",
    "Praga-Południe", "Praga-Północ", "Rembertów", "Śródmieście", "Targówek",
    "Ursus", "Ursynów", "Wawer", "Wesoła", "Wilanów", "Włochy", "Wola", "Żoliborz",
    "Kraków", "Kraków-Krowodrza", "Kraków-Nowa Huta", "Kraków-Podgórze", "Kraków-Śródmieście",
    "Łódź", "Łódź-Bałuty", "Łódź-Górna", "Łódź-Polesie", "Łódź-Śródmieście", "Łódź-Widzew",
    "Gdańsk", "Wrocław",
  ];

  it("resolves 'Krakow' (no diacritics) to 5 sub-districts", () => {
    expect(resolveDistrict("Krakow", allDistricts)).toHaveLength(5);
  });

  it("resolves 'warszawa' (lowercase) to 19 sub-districts", () => {
    expect(resolveDistrict("warszawa", allDistricts)).toHaveLength(19);
  });

  it("resolves 'Lodz' to 6 sub-districts", () => {
    expect(resolveDistrict("Lodz", allDistricts)).toHaveLength(6);
  });

  it("resolves 'mokotow' to ['Mokotów']", () => {
    expect(resolveDistrict("mokotow", allDistricts)).toEqual(["Mokotów"]);
  });

  it("resolves 'gdansk' to ['Gdańsk']", () => {
    expect(resolveDistrict("gdansk", allDistricts)).toEqual(["Gdańsk"]);
  });

  it("passes through unknown district", () => {
    expect(resolveDistrict("xyz", allDistricts)).toEqual(["xyz"]);
  });
});

describe("enum constants", () => {
  it("PROPERTY_TYPES has all 4 types", () => {
    expect(PROPERTY_TYPES[1]).toContain("Land");
    expect(PROPERTY_TYPES[2]).toContain("Building");
    expect(PROPERTY_TYPES[3]).toContain("Developed");
    expect(PROPERTY_TYPES[4]).toContain("Unit");
  });

  it("MARKET_TYPES has 2 types", () => {
    expect(MARKET_TYPES[1]).toContain("Primary");
    expect(MARKET_TYPES[2]).toContain("Secondary");
  });
});

describe("mapUnitFunction", () => {
  it("maps named functions to codes", () => {
    expect(mapUnitFunction("residential")).toBe(1);
    expect(mapUnitFunction("garage")).toBe(5);
  });

  it("maps 'unknown' to the 'unknown' sentinel string (resolved to IS NULL by the API)", () => {
    expect(mapUnitFunction("unknown")).toBe("unknown");
  });

  it("returns undefined for undefined / unmapped value", () => {
    expect(mapUnitFunction(undefined)).toBeUndefined();
    expect(mapUnitFunction("bogus")).toBeUndefined();
  });
});

describe("mapBuildingType", () => {
  it("maps named building types to codes", () => {
    expect(mapBuildingType("residential")).toBe(110);
    expect(mapBuildingType("office")).toBe(124);
  });

  it("maps 'unknown' to the 'unknown' sentinel string", () => {
    expect(mapBuildingType("unknown")).toBe("unknown");
  });

  it("returns undefined for undefined / unmapped value", () => {
    expect(mapBuildingType(undefined)).toBeUndefined();
    expect(mapBuildingType("bogus")).toBeUndefined();
  });
});

describe("mapTransactionTypes", () => {
  it("joins mapped codes into a CSV string", () => {
    expect(mapTransactionTypes(["free_market", "auction"])).toBe("1,3");
  });

  it("passes the 'unknown' sentinel through alongside codes", () => {
    expect(mapTransactionTypes(["free_market", "unknown"])).toBe("1,unknown");
    expect(mapTransactionTypes(["unknown"])).toBe("unknown");
  });

  it("returns undefined for empty / undefined", () => {
    expect(mapTransactionTypes(undefined)).toBeUndefined();
    expect(mapTransactionTypes([])).toBeUndefined();
  });
});

describe("decodeOAuthCtx (identity decode for tool.call logging)", () => {
  const UUID = "3f9a1c22-1b7e-4d0a-9c11-2b3c4d5e6f70";

  it("round-trips a well-formed OAuth context key", () => {
    const key = encodeOAuthCtx(UUID, "grant-abc");
    expect(decodeOAuthCtx(key)).toEqual({ userId: UUID, grantId: "grant-abc" });
  });

  it("returns null for a plain api-key (no \\x01 prefix)", () => {
    expect(decodeOAuthCtx("cngrm_live_abcd1234")).toBeNull();
  });

  it("returns null when the separator is missing (only userId, no grantId sep)", () => {
    expect(decodeOAuthCtx(`${OAUTH_CTX_PREFIX}${UUID}`)).toBeNull();
  });

  it("returns null for an empty userId (\\x01\\x01grant)", () => {
    expect(decodeOAuthCtx(`${OAUTH_CTX_PREFIX}${OAUTH_CTX_PREFIX}grant`)).toBeNull();
  });

  it("returns null for an empty grantId (\\x01user\\x01)", () => {
    expect(decodeOAuthCtx(`${OAUTH_CTX_PREFIX}${UUID}${OAUTH_CTX_PREFIX}`)).toBeNull();
  });
});

describe("mapOwnershipTypes", () => {
  it("maps named legal-right types to registry codes", () => {
    expect(mapOwnershipTypes(["land_ownership"])).toBe("1");
    expect(mapOwnershipTypes(["ownership"])).toBe("5");
  });

  it("expands perpetual_usufruct to both registry codes 2 and 8", () => {
    // the registry records użytkowanie wieczyste under code 2 or 8 depending on the record — cover both.
    expect(mapOwnershipTypes(["perpetual_usufruct"])).toBe("2,8");
  });

  it("joins multi-select into one CSV (land + usufruct)", () => {
    expect(mapOwnershipTypes(["land_ownership", "perpetual_usufruct"])).toBe("1,2,8");
  });

  it("passes the 'unknown' sentinel through alongside codes", () => {
    expect(mapOwnershipTypes(["ownership", "unknown"])).toBe("5,unknown");
    expect(mapOwnershipTypes(["unknown"])).toBe("unknown");
  });

  it("returns undefined for empty / undefined", () => {
    expect(mapOwnershipTypes(undefined)).toBeUndefined();
    expect(mapOwnershipTypes([])).toBeUndefined();
  });
});

// ── Registration and argument schema: get_parcel_land_class ─────────
//
// This is the one per-layer tool of the parcel family; every other layer is reachable only through the
// composite report. That makes its DESCRIPTION load-bearing in a way a schema test cannot cover: an
// assistant picks between two similar names by reading it, and a caller sizes the cost from it. The
// assertions below pin what the description has to keep saying, not how it says it.

interface RecordedTool {
  name: string;
  description: string;
  schema: Record<string, unknown> | undefined;
}

// Positional scan of server.tool(name, description?, schema?, …), the same shape the docs generator
// relies on (its contract is pinned separately in tool-reference.test.ts).
function recordTools(): RecordedTool[] {
  const tools: RecordedTool[] = [];
  const recorder = {
    tool(...args: unknown[]) {
      let i = 1;
      let description = "";
      if (typeof args[i] === "string") { description = args[i] as string; i++; }
      const schema = args[i] && typeof args[i] === "object" ? (args[i] as Record<string, unknown>) : undefined;
      tools.push({ name: String(args[0] ?? ""), description, schema });
    },
  };
  delete process.env.CENOGRAM_EXPERIMENTAL_TOOLS;
  registerTools(recorder as unknown as Parameters<typeof registerTools>[0]);
  return tools;
}

describe("get_parcel_report rate limit guidance", () => {
  it("tells agents that a shared key shares the limit and to retry sequentially", () => {
    const report = recordTools().find((t) => t.name === "get_parcel_report");
    expect(report, "get_parcel_report is not registered").toBeDefined();
    expect(report!.description).toContain("rate-limited per API key");
    expect(report!.description).toContain("Too many requests");
    expect(report!.description).toContain("retry sequentially");
  });
});

describe("get_parcel_report preset argument", () => {
  const report = () => recordTools().find((t) => t.name === "get_parcel_report")!;
  const preset = () => report().schema!.preset as { safeParse: (v: unknown) => { success: boolean } };

  it("is optional and closed to the four presets", () => {
    expect(Object.keys(report().schema ?? {})).toEqual(["parcelId", "preset"]);
    expect(preset().safeParse(undefined).success).toBe(true);
    for (const ok of ["full", "zoning", "mpzp", "land_class"]) expect(preset().safeParse(ok).success, ok).toBe(true);
    for (const bad of ["Zoning", "planning", "MPZP", "land-class", "landclass"]) expect(preset().safeParse(bad).success, bad).toBe(false);
  });

  it("tells an assistant to use zoning for a plan or designation question, and what it costs", () => {
    expect(report().description).toContain('preset="zoning"');
    expect(report().description).toMatch(/plan or designation/);
    expect(report().description).toContain('(preset="zoning": 11)');
  });

  it("prices the single-section presets: 4 for an answer, 1 for a checked negative, refund otherwise", () => {
    expect(report().description).toContain('preset="mpzp" and preset="land_class" cost 4 each');
    expect(report().description).toContain("a checked negative (no_plan, covered_no_data) costs 1");
    expect(report().description).toContain("unknown, not_covered and not_computed are refunded");
  });

  it("lists section states without billing words: the charge depends on the whole report, not on one state", () => {
    const states = report().description!.split("\n").find((l) => l.startsWith("Section states:"))!;
    expect(states).toContain("not_covered (outside our data)");
    expect(states).toContain("not_computed (timed out");
    expect(states).not.toMatch(/billed|refunded/i);
  });

  it("keeps the local plan (MPZP) apart from the general plan (POG) in the report and mpzp descriptions", () => {
    const mpzp = recordTools().find((t) => t.name === "get_parcel_mpzp")!;
    expect(report().description).toMatch(/general-plan zoning \(POG\)/);
    expect(mpzp.description).toContain("It is not the general plan (POG");
    expect(mpzp.description).toContain('get_parcel_report(preset="zoning")');
    expect(mpzp.description).not.toMatch(/only source|the only/i);
  });
});

function landClassTool(): RecordedTool {
  const found = recordTools().find((t) => t.name === "get_parcel_land_class");
  expect(found, "get_parcel_land_class is not registered").toBeDefined();
  return found!;
}

describe("get_parcel_land_class registration", () => {
  it("is in the default set, not behind the experimental flag", () => {
    // The flag gates beta derivatives whose shape may still move. This layer rides the stable
    // four-state contract, so a caller with no flag set must still see it.
    const names = recordTools().map((t) => t.name);
    expect(names).toContain("get_parcel_land_class");
    expect(names).toContain("get_parcel_report");
  });

  it("takes exactly one argument: the parcel id", () => {
    const schema = landClassTool().schema;
    expect(schema && Object.keys(schema)).toEqual(["parcelId"]);
  });

  it("accepts a raw '/' id, the '-' form and a UUID, and rejects a string too short to be any of them", () => {
    // The slash form is the natural one and URL encoding is the HTTP layer's problem, so the schema
    // must not reject it. The lower bound protects a caller's tokens from a typo becoming a paid call.
    const parcelId = landClassTool().schema!.parcelId as { safeParse: (v: unknown) => { success: boolean } };
    expect(parcelId.safeParse("142907_2.0014.342/5").success).toBe(true);
    expect(parcelId.safeParse("142907_2.0014.342-5").success).toBe(true);
    expect(parcelId.safeParse("11111111-2222-3333-4444-555555555555").success).toBe(true);
    expect(parcelId.safeParse("ab").success).toBe(false);
    expect(parcelId.safeParse(42).success).toBe(false);
  });

  it("sends every other parcel question to the composite tool", () => {
    // An assistant picks wrong exactly when two tool names look alike, so the description has to name
    // the alternative rather than merely describe itself.
    expect(landClassTool().description).toContain("get_parcel_report");
  });

  it("names all four coverage states and the refund rule", () => {
    const description = landClassTool().description;
    for (const state of ["covered_no_data", "not_covered", "not_computed"]) {
      expect(description, `state ${state} is not explained`).toContain(state);
    }
    expect(description).toContain("Costs 4 API tokens");
    expect(description).toMatch(/refunded on not_covered and not_computed/);
  });

  it("promises no prevailing category and no share", () => {
    // The source records no per-category area, so any ranking or percentage a caller inferred from the
    // description would be invented. The description says so instead of leaving room for the inference.
    const description = landClassTool().description;
    expect(description).toContain("can never say which category prevails");
    expect(description).not.toContain("%");
  });

  it("says what the layer does not cover without quoting a coverage figure", () => {
    const description = landClassTool().description;
    expect(description).toContain("many counties");
    expect(description).not.toMatch(/\d+(\.\d+)?\s*(percent|per cent)/i);
  });

  it("carries no guarded term in its description", () => {
    expect(findGuardToken(landClassTool().description)).toBeNull();
  });
});

// ── Registration and argument schema: get_parcel_mpzp ────────────────
//
// The description is what keeps an assistant from answering "the local plan" with the general plan (or the
// reverse), so the test pins that it names both instruments, the alternative tool and the billing rule.

function mpzpTool(): RecordedTool {
  const found = recordTools().find((t) => t.name === "get_parcel_mpzp");
  expect(found, "get_parcel_mpzp is not registered").toBeDefined();
  return found!;
}

describe("get_parcel_mpzp registration", () => {
  it("is in the default set, not behind the experimental flag", () => {
    expect(recordTools().map((t) => t.name)).toContain("get_parcel_mpzp");
  });

  it("takes exactly one argument: the parcel id", () => {
    const schema = mpzpTool().schema;
    expect(schema && Object.keys(schema)).toEqual(["parcelId"]);
    const parcelId = schema!.parcelId as { safeParse: (v: unknown) => { success: boolean } };
    expect(parcelId.safeParse("142907_2.0014.342/5").success).toBe(true);
    expect(parcelId.safeParse("ab").success).toBe(false);
  });

  it("tells the local plan (MPZP) apart from the general plan (POG) and sends other questions to the report", () => {
    const description = mpzpTool().description;
    expect(description).toContain("MPZP");
    expect(description).toContain("general plan (POG");
    expect(description).toContain("get_parcel_report");
    expect(description).toContain('get_transaction_layer(layer="planning")');
  });

  it("names the four states, the refund rule and the limit of what a plan extent says", () => {
    const description = mpzpTool().description;
    for (const state of ["in_plan", "no_plan", "unknown", "not_computed"]) {
      expect(description, `state ${state} is not explained`).toContain(state);
    }
    expect(description).toContain("NEVER a claim that no plan exists");
    expect(description).toContain("Costs 4 API tokens, refunded on unknown and not_computed");
    expect(description).toContain("not a statement about what may be built");
  });

  it("has the report description list the local-plan layer and its own states", () => {
    const report = recordTools().find((t) => t.name === "get_parcel_report")!;
    expect(report.description).toContain("local plans (MPZP)");
    expect(report.description).toContain("in_plan / no_plan / unknown");
  });

  it("carries no guarded term in its description", () => {
    expect(findGuardToken(mpzpTool().description)).toBeNull();
  });
});
