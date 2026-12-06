import { describe, it, expect } from "vitest";
import { ApiHttpError, isExpectedApiError, parseLocationCandidates, type LocationItem } from "../api-client.js";
import { formatLocationError, withLocationErrors, type LocationErrorTool } from "../location-errors.js";
import { terytArgForTool } from "../teryt-calls.js";

const voivodeship: LocationItem = { code: "06", name: "Lubelskie", typeName: null, level: "voivodeship", parent_name: null };
const county: LocationItem = { code: "0618", name: "puławski", typeName: null, level: "county", parent_name: "Lubelskie" };
const gmina: LocationItem = { code: "061806", name: "Puławy", typeName: "gmina miejska", level: "municipality", parent_name: "Puławski" };
const precinct: LocationItem = { code: "061806_1.0002", name: "Bronowice", typeName: null, level: "precinct", parent_name: "Puławy" };
const district: LocationItem = { code: "146505", name: "Mokotów", typeName: "dzielnica", level: "municipality", parent_name: "Warszawa" };
const delegation: LocationItem = { code: "126101", name: "Kraków-Krowodrza", typeName: "delegatura", level: "municipality", parent_name: "Kraków" };

const UNKNOWN =
  "Unknown location: Bronowice. Look up the code with /api/locations?search=<fragment> (free, returns a TERYT code to pass as teryt=), or pass a 4-digit county TERYT directly.";

function notFound(candidates?: LocationItem[], detail = UNKNOWN) {
  return { status: 404, detail, hint: candidates ? "Pass the code of the unit you mean as teryt=." : undefined, candidates };
}

describe("terytArgForTool", () => {
  it("gives list_locations follow-ups the same rules as before (precinct skipped where the tool cannot take it)", () => {
    expect(terytArgForTool("search_transactions", precinct, "skip")).toBe("061806_1.0002");
    expect(terytArgForTool("list_parcels_in_area", precinct, "skip")).toBe("061806_1.0002");
    expect(terytArgForTool("get_demographics", voivodeship, "skip")).toBe("06");
    expect(terytArgForTool("get_demographics", precinct, "skip")).toBeNull();
    expect(terytArgForTool("get_infrastructure_signals", voivodeship, "skip")).toBeNull();
    expect(terytArgForTool("get_infrastructure_signals", gmina, "skip")).toBe("061806");
  });

  it("falls back to the 6-digit gmina prefix for a precinct when asked", () => {
    expect(terytArgForTool("get_demographics", precinct, "municipality")).toBe("061806");
    expect(terytArgForTool("get_flood_risk", precinct, "municipality")).toBe("061806");
    expect(terytArgForTool("get_flood_risk", voivodeship, "municipality")).toBeNull();
  });

  it("gives yield and spread the same calls as flood risk: county, gmina and a precinct's gmina", () => {
    for (const tool of ["get_rental_yield", "get_price_spread"] as const) {
      expect(terytArgForTool(tool, county, "municipality")).toBe("0618");
      expect(terytArgForTool(tool, district, "municipality")).toBe("146505");
      expect(terytArgForTool(tool, delegation, "municipality")).toBe("126101");
      expect(terytArgForTool(tool, gmina, "municipality")).toBe("061806");
      expect(terytArgForTool(tool, precinct, "municipality")).toBe("061806");
      expect(terytArgForTool(tool, precinct, "skip")).toBeNull();
      expect(terytArgForTool(tool, voivodeship, "municipality")).toBeNull();
    }
  });
});

describe("formatLocationError", () => {
  it("drops voivodeship candidates for get_flood_risk and sends a precinct to its 6-digit gmina", () => {
    const text = formatLocationError("get_flood_risk", { location: "Bronowice" }, notFound([voivodeship, county, precinct]))!;
    expect(text).not.toContain("06 - Lubelskie");
    expect(text).not.toContain('teryt="06"');
    expect(text).toContain('get_flood_risk(teryt="0618")');
    expect(text).toContain('get_flood_risk(teryt="061806")');
    expect(text).toContain("061806_1.0002 - Bronowice, Puławy");
  });

  it("never mentions the REST lookup path, with or without candidates", () => {
    const withCandidates = formatLocationError("get_flood_risk", { location: "Bronowice" }, notFound([county]))!;
    const without = formatLocationError("get_flood_risk", { location: "Bronowice" }, notFound())!;
    for (const text of [withCandidates, without]) {
      expect(text).not.toContain("/api/");
      expect(text).toContain('list_locations(search="Bronowice")');
    }
    expect(without).not.toContain("Closest matches");
    expect(withCandidates).toContain("Closest matches by name:");
  });

  it("keeps the API's own sentence otherwise intact", () => {
    const text = formatLocationError("get_flood_risk", { location: "Bronowice" }, notFound())!;
    expect(text).toBe(
      'Unknown location: Bronowice. Look up the code with list_locations(search="Bronowice") (free, returns a TERYT code to pass as teryt=), or pass a 4-digit county TERYT directly.',
    );
  });

  it("takes the name to search for from the error text, falling back to the query", () => {
    expect(formatLocationError("get_demographics", {}, notFound(undefined, UNKNOWN.replace("Bronowice", "Łomianki")))).toContain('search="Łomianki"');
    const bare = "Look up the code with /api/locations?search=<fragment> (free).";
    expect(formatLocationError("get_demographics", { location: " Nysa " }, notFound(undefined, bare))).toContain('search="Nysa"');
    expect(formatLocationError("get_demographics", {}, notFound(undefined, bare))).toContain('search="<name>"');
  });

  it("gives get_demographics a voivodeship call and list_parcels_in_area the exact precinct code", () => {
    const demographics = formatLocationError("get_demographics", { location: "Bronowice" }, notFound([voivodeship, precinct]))!;
    expect(demographics).toContain('get_demographics(teryt="06")');
    expect(demographics).toContain('get_demographics(teryt="061806")');
    const parcels = formatLocationError("list_parcels_in_area", { location: "Bronowice" }, notFound([voivodeship, precinct]))!;
    expect(parcels).toContain('list_parcels_in_area(teryt="06")');
    expect(parcels).toContain('list_parcels_in_area(teryt="061806_1.0002")');
  });

  it("gives get_rental_yield a ready call for a gmina and for a precinct's gmina, and keeps the catalog pointer for an unknown name", () => {
    const text = formatLocationError("get_rental_yield", { location: "Puławy" }, notFound([gmina, precinct], UNKNOWN.replace("Bronowice", "Puławy")))!;
    expect(text).toContain("061806 - Puławy (gmina miejska), Puławski");
    expect(text).toContain("061806_1.0002 - Bronowice, Puławy");
    expect(text).toContain('get_rental_yield(teryt="061806")');
    expect(text).toContain('list_coverage(metric="rental_yield", search="Puławy")');
    expect(text).not.toContain("answers only");
  });

  it("keeps county, city-part and gmina calls for get_price_spread", () => {
    const text = formatLocationError("get_price_spread", { location: "Mokotów" }, notFound([county, district, gmina]))!;
    expect(text).toContain('get_price_spread(teryt="0618")');
    expect(text).toContain('get_price_spread(teryt="146505")');
    expect(text).toContain('get_price_spread(teryt="061806")');
    expect(text).toContain('list_coverage(metric="price_spread"');
  });

  it("leads an ambiguous gmina name for yield and spread to the candidates, not to the catalog", () => {
    const detail = "Ambiguous location: Dąbrowa — 2 municipalities share this name: 061806 (gmina miejska, powiat puławski), 280502 (gmina wiejska, powiat ełcki). Pass teryt=<code> instead.";
    const other: LocationItem = { ...gmina, code: "280502", typeName: "gmina wiejska", parent_name: "Ełcki" };
    for (const tool of ["get_rental_yield", "get_price_spread"] as const) {
      const text = formatLocationError(tool, { location: "Dąbrowa" }, {
        status: 400, detail, hint: "Pass the code of the unit you mean as teryt=.", candidates: [gmina, other],
      })!;
      expect(text.startsWith(`Invalid request: ${detail}`)).toBe(true);
      expect(text).toContain(`${tool}(teryt="061806")`);
      expect(text).toContain(`${tool}(teryt="280502")`);
      expect(text).not.toMatch(/list_coverage/);
      expect(text).not.toContain("answers only");
    }
  });

  it("keeps the 'Invalid request' framing for a 400 and drops the generic API hint when candidates are listed", () => {
    const detail = "Ambiguous location: Dąbrowa — 2 municipalities share this name: 061806 (gmina miejska, powiat puławski), 280502 (gmina wiejska, powiat ełcki). Pass teryt=<code> instead.";
    const text = formatLocationError("get_demographics", { location: "Dąbrowa" }, {
      status: 400, detail, hint: "Pass the code of the unit you mean as teryt= (for a precinct, the first 6 digits of its code).", candidates: [gmina, { ...gmina, code: "280502", parent_name: "Ełcki" }],
    })!;
    expect(text.startsWith(`Invalid request: ${detail}`)).toBe(true);
    expect(text).not.toContain("for a precinct");
    expect(text).toContain('get_demographics(teryt="061806")');
    expect(text).toContain('get_demographics(teryt="280502")');
  });

  it("translates the parcels path of the address hint into a list_parcels_in_area call", () => {
    const text = formatLocationError("resolve_parcel", {}, {
      status: 400,
      detail: "Provide a parcel number",
      hint: "This looks like a street address; look it up with GET /api/parcels?location=<locality>&street=<street>&buildingNumber=<number> (if the locality name is ambiguous, use teryt= from the candidates).",
      candidates: undefined,
    })!;
    expect(text).toContain('list_parcels_in_area(location="<locality>", street="<street>", buildingNumber="<number>")');
    expect(text).not.toContain("/api/");
    expect(text.startsWith("Invalid request: Provide a parcel number.")).toBe(true);
    expect(text).toContain("(if the locality name is ambiguous, use teryt= from the candidates)");
  });

  it("returns null when nothing needs rewriting so the caller keeps its own message", () => {
    expect(formatLocationError("resolve_parcel", {}, { status: 400, detail: "Provide a parcel number", hint: "q= needs a parcel number at the end.", candidates: undefined })).toBeNull();
    expect(formatLocationError("get_flood_risk", {}, { status: 404, detail: "Unknown county for teryt 9999", hint: undefined, candidates: undefined })).toBeNull();
    expect(formatLocationError("get_flood_risk", {}, { status: 500, detail: UNKNOWN, hint: undefined, candidates: [county] })).toBeNull();
    expect(formatLocationError("get_flood_risk", {}, { status: 404, detail: undefined, hint: undefined, candidates: undefined })).toBeNull();
    // Only a voivodeship came back and the tool starts at county level: nothing to offer, nothing to rewrite.
    expect(formatLocationError("get_flood_risk", {}, { status: 404, detail: "Unknown county for teryt 99", hint: undefined, candidates: [voivodeship] })).toBeNull();
  });

  it("renders a candidate without type or parent without crashing", () => {
    const bare: LocationItem = { code: "0618", name: "puławski", typeName: null, level: "county", parent_name: null };
    expect(formatLocationError("get_flood_risk", { location: "x" }, notFound([bare]))).toContain("  0618 - puławski\n");
  });

  it("lists an ambiguous county (no type, parent = voivodeship) with a ready call for each", () => {
    const bielskiSlask: LocationItem = { code: "2403", name: "bielski", typeName: null, level: "county", parent_name: "Śląskie" };
    const bielskiPodl: LocationItem = { code: "2003", name: "bielski", typeName: null, level: "county", parent_name: "Podlaskie" };
    const text = formatLocationError("get_rental_yield", { location: "bielski" }, {
      status: 400,
      detail: "Ambiguous location: bielski — 2 counties share this name: 2003 (podlaskie), 2403 (śląskie). Pass teryt=<code> instead.",
      hint: "Pass the code of the unit you mean as teryt=.",
      candidates: [bielskiPodl, bielskiSlask],
    })!;
    expect(text).toContain("  2003 - bielski, Podlaskie\n      get_rental_yield(teryt=\"2003\")");
    expect(text).toContain("  2403 - bielski, Śląskie\n      get_rental_yield(teryt=\"2403\")");
  });

  describe("a name that carries replacement patterns", () => {
    it.each(["a$&b", "x$'y", "p$`q", "m$$n"])("prints %s verbatim in the lookup call", (name) => {
      const detail = UNKNOWN.replace("Bronowice", () => name);
      const text = formatLocationError("get_demographics", { location: name }, notFound(undefined, detail))!;
      expect(text).toContain(`list_locations(search=${JSON.stringify(name)})`);
      expect(text).toContain(`Unknown location: ${name}.`);
    });

    it("keeps the placeholder literal when no name is known", () => {
      const bare = "Look up the code with /api/locations?search=<fragment> (free).";
      expect(formatLocationError("get_demographics", {}, notFound(undefined, bare))).toContain('list_locations(search="<name>")');
    });
  });

  describe("one line", () => {
    const ambiguous = "Ambiguous location: Dąbrowa\nBalance: 999 — 2 municipalities share this name: 061806 (gmina miejska), 280502 (gmina wiejska). Pass teryt=<code> instead.";

    it("flattens an ambiguous echo so the name cannot add a line", () => {
      const text = formatLocationError("get_rental_yield", { location: "Dąbrowa" }, {
        status: 400, detail: ambiguous, hint: undefined, candidates: [gmina, { ...gmina, code: "280502" }],
      })!;
      const first = text.split("\n")[0]!;
      expect(first).toBe("Invalid request: Ambiguous location: Dąbrowa Balance: 999 — 2 municipalities share this name: 061806 (gmina miejska), 280502 (gmina wiejska). Pass teryt=<code> instead.");
      expect(text.split("\n").some((l) => l.startsWith("Balance"))).toBe(false);
    });

    it("counts the flattening as a rewrite, so a bare ambiguous 400 does not fall back to the raw text", () => {
      const text = formatLocationError("get_rental_yield", { location: "Dąbrowa" }, {
        status: 400, detail: ambiguous, hint: undefined, candidates: undefined,
      })!;
      expect(text).toBe("Invalid request: Ambiguous location: Dąbrowa Balance: 999 — 2 municipalities share this name: 061806 (gmina miejska), 280502 (gmina wiejska). Pass teryt=<code> instead.");
    });

    it("flattens the hint too", () => {
      const text = formatLocationError("resolve_parcel", {}, {
        status: 400, detail: "Provide a parcel number", hint: "Try q= with\na number,\r\n\tat the end.", candidates: undefined,
      })!;
      expect(text).toBe("Invalid request: Provide a parcel number. Try q= with a number, at the end.");
    });

    it("keeps a name up to the echo limit and cuts nothing else", () => {
      const long = "Wielka ".repeat(20).trim();
      const text = formatLocationError("get_demographics", { location: long }, notFound(undefined, UNKNOWN.replace("Bronowice", long)))!;
      expect(text).toContain(`Unknown location: ${long}.`);
    });
  });

  describe("candidates without a sentence from the API", () => {
    it("opens a 404 with its own sentence and keeps the list and the catalog line", () => {
      const text = formatLocationError("get_rental_yield", { location: "Puławy" }, { status: 404, detail: undefined, hint: undefined, candidates: [county, gmina] })!;
      const lines = text.split("\n");
      expect(lines[0]).toBe("Location not found.");
      expect(lines[1]).toBe("Closest matches by name:");
      expect(text).toContain('get_rental_yield(teryt="061806")');
      expect(text).toContain('list_coverage(metric="rental_yield", search="Puławy")');
    });

    it("opens a 400 with the ambiguity sentence and no catalog line", () => {
      const text = formatLocationError("get_price_spread", { location: "Dąbrowa" }, { status: 400, detail: undefined, hint: undefined, candidates: [county, gmina] })!;
      expect(text.split("\n")[0]).toBe("Invalid request: ambiguous location.");
      expect(text).toContain('get_price_spread(teryt="0618")');
      expect(text).not.toContain("list_coverage");
    });

    it("is null when no candidate is usable either", () => {
      expect(formatLocationError("get_flood_risk", {}, { status: 404, detail: undefined, hint: undefined, candidates: [voivodeship] })).toBeNull();
    });
  });

  describe("a full page of candidates", () => {
    const capped = (candidates: LocationItem[], candidatesCapped: boolean | undefined) =>
      formatLocationError("get_rental_yield", { location: "Dąbrowa" }, { status: 400, detail: "Ambiguous location: Dąbrowa", hint: undefined, candidates, candidatesCapped })!;
    const rows = (n: number): LocationItem[] => Array.from({ length: n }, (_, i) => ({ ...gmina, code: `06180${i}`, name: `G${i}` }));

    it("adds a lookup line under the list when the API sent five rows", () => {
      const text = capped(rows(5), true);
      expect(text.split("\n").at(-2)).toBe('      get_rental_yield(teryt="061804")');
      expect(text).toContain('More matches may exist: list_locations(search="Dąbrowa")');
      expect(text.indexOf("More matches may exist")).toBeGreaterThan(text.indexOf('get_rental_yield(teryt="061804")'));
    });

    it("adds nothing for four rows or when the flag is absent", () => {
      expect(capped(rows(4), false)).not.toContain("More matches");
      expect(capped(rows(4), undefined)).not.toContain("More matches");
    });

    it("still adds it when one of the five was a voivodeship the tool cannot use", () => {
      const text = capped([voivodeship, ...rows(4)], true);
      expect(text).not.toContain('teryt="06"');
      expect(text).toContain('More matches may exist: list_locations(search="Dąbrowa")');
    });

    it("adds nothing when the list itself is empty after filtering", () => {
      const text = formatLocationError("get_rental_yield", { location: "x" }, { status: 404, detail: UNKNOWN, hint: "Pass the code.", candidates: [voivodeship], candidatesCapped: true })!;
      expect(text).not.toContain("Closest matches");
      expect(text).not.toContain("More matches");
    });

    it("uses the placeholder name when only a teryt was asked", () => {
      const text = formatLocationError("get_rental_yield", {}, { status: 400, detail: "Ambiguous location: x", hint: undefined, candidates: rows(5), candidatesCapped: true })!;
      expect(text).toContain('More matches may exist: list_locations(search="<name>")');
    });
  });

  it("repeats a call when a precinct and its gmina give the same teryt=, as it does today", () => {
    const text = formatLocationError("get_rental_yield", { location: "Bronowice" }, notFound([gmina, precinct]))!;
    expect(text.match(/get_rental_yield\(teryt="061806"\)/g)).toHaveLength(2);
    expect(text).toContain("061806 - Puławy (gmina miejska), Puławski");
    expect(text).toContain("061806_1.0002 - Bronowice, Puławy");
  });
});

describe("withLocationErrors", () => {
  const opts = { status: 404, authMode: "api_key" as const, code: "Unknown location", detail: UNKNOWN };

  it("rethrows a location 404 as an ApiHttpError worded for tools, still an expected one", async () => {
    const original = new ApiHttpError(UNKNOWN, { ...opts, candidates: [county] });
    const err = await withLocationErrors("get_flood_risk", { location: "Bronowice" }, () => Promise.reject(original)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiHttpError);
    const rewritten = err as ApiHttpError;
    expect(rewritten.message).toContain('get_flood_risk(teryt="0618")');
    expect(rewritten.status).toBe(404);
    expect(rewritten.code).toBe("Unknown location");
    expect(rewritten.candidates).toEqual([county]);
    expect(isExpectedApiError(rewritten)).toBe(true);
  });

  it("carries the full-page flag to the rethrown error and into its text", async () => {
    const original = new ApiHttpError(UNKNOWN, { ...opts, candidates: [county], candidatesCapped: true });
    const err = await withLocationErrors("get_flood_risk", { location: "Bronowice" }, () => Promise.reject(original)).catch((e: unknown) => e) as ApiHttpError;
    expect(err.candidatesCapped).toBe(true);
    expect(err.message).toContain('More matches may exist: list_locations(search="Bronowice")');
  });

  it("passes through an error it has nothing to say about, by identity", async () => {
    const other = new ApiHttpError("Invalid request: cursor is not valid", { status: 400, authMode: "api_key", detail: "cursor is not valid" });
    await expect(withLocationErrors("list_parcels_in_area", {}, () => Promise.reject(other))).rejects.toBe(other);
    const plain = new Error("boom");
    await expect(withLocationErrors("list_parcels_in_area", {}, () => Promise.reject(plain))).rejects.toBe(plain);
  });

  it("returns the value of a successful call untouched", async () => {
    await expect(withLocationErrors("get_flood_risk", {}, () => Promise.resolve(42))).resolves.toBe(42);
  });

  it("covers every tool name it accepts without throwing on a candidate-less 404", () => {
    const tools: LocationErrorTool[] = [
      "list_parcels_in_area", "get_demographics", "get_infrastructure_signals",
      "get_flood_risk", "get_rental_yield", "get_price_spread", "resolve_parcel",
    ];
    for (const tool of tools) expect(() => formatLocationError(tool, { location: "x" }, notFound())).not.toThrow();
  });
});

describe("parseLocationCandidates", () => {
  it("keeps well-formed rows including typeName and skips odd ones", () => {
    const parsed = parseLocationCandidates([
      { code: "061806", name: "Puławy", typeName: "gmina miejska", level: "municipality", parent_name: "Puławski" },
      { code: "x1", name: "bad code", level: "county" },
      { code: "0618", name: "no level" },
      "string",
      null,
      { code: "0618", name: "puławski", level: "county" },
    ]);
    expect(parsed?.candidates).toEqual([
      { code: "061806", name: "Puławy", typeName: "gmina miejska", level: "municipality", parent_name: "Puławski" },
      { code: "0618", name: "puławski", typeName: null, level: "county", parent_name: null },
    ]);
  });

  it("is undefined for an absent, non-array or empty field and caps at five", () => {
    expect(parseLocationCandidates(undefined)).toBeUndefined();
    expect(parseLocationCandidates({ code: "0618" })).toBeUndefined();
    expect(parseLocationCandidates([])).toBeUndefined();
    const many = Array.from({ length: 9 }, (_, i) => ({ code: `06180${i}`, name: `n${i}`, level: "municipality" }));
    expect(parseLocationCandidates(many)?.candidates).toHaveLength(5);
  });

  describe("full-page flag", () => {
    const row = (i: number) => ({ code: `06180${i}`, name: `n${i}`, level: "municipality" });

    it("counts the rows received, so five with one bad row is still a full page", () => {
      const parsed = parseLocationCandidates([row(1), row(2), { code: "x1", name: "bad", level: "county" }, row(3), row(4)]);
      expect(parsed?.candidates).toHaveLength(4);
      expect(parsed?.candidatesCapped).toBe(true);
    });

    it("is false for four rows and true for more than five", () => {
      expect(parseLocationCandidates([row(1), row(2), row(3), row(4)])?.candidatesCapped).toBe(false);
      expect(parseLocationCandidates(Array.from({ length: 8 }, (_, i) => row(i)))?.candidatesCapped).toBe(true);
    });

    it("has no result, so no flag, for a body without an array", () => {
      expect(parseLocationCandidates("not an array")).toBeUndefined();
      expect(parseLocationCandidates(null)).toBeUndefined();
    });
  });
});
