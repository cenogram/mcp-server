// Captured parcel answers (fixtures/parcel-contract) through the real client and the parcel tools, and
// checked against specs pinned to the api-client types. Red = a type, a spec or a fixture is out of date.
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type {
  CorpusCoverage, ParcelFeature, ParcelFeatureCollection, ParcelListResponse, ParcelResolveResponse, ParcelSearchResponse,
} from "../api-client.js";
import { formatArea, formatCorpusCoverage } from "../formatters.js";
import { checkSpec } from "./contract/shapeSpec.js";
import {
  PARCEL_FEATURE_COLLECTION_SPEC,
  PARCEL_LIST_RESPONSE_SPEC,
  PARCEL_RESOLVE_RESPONSE_SPEC,
  PARCEL_SEARCH_RESPONSE_SPEC,
} from "./contract/parcelsSpec.js";

const { mockFetch } = vi.hoisted(() => ({ mockFetch: vi.fn() }));
vi.mock("undici", async (importOriginal) => ({ ...(await importOriginal<typeof import("undici")>()), fetch: mockFetch }));

const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "fixtures", "parcel-contract");
const FIXTURE_FILES = [
  "parcels-list-key-address.json",
  "parcels-list-key-page.json",
  "parcels-list-key-suggestions.json",
  "parcels-list-key.json",
  "parcels-map-key.json",
  "parcels-resolve-key-latlng-empty.json",
  "parcels-resolve-key-latlng.json",
  "parcels-resolve-key-not-covered.json",
  "parcels-resolve-key-parcelid.json",
  "parcels-resolve-key-q.json",
  "parcels-search-key-empty.json",
  "parcels-search-key.json",
  "parcels-spatial-key.json",
];
const SEARCH = "/api/v1/parcels/search";
const RESOLVE = "/api/v1/parcels/resolve";
const LIST = "/api/v1/parcels";
const MAP = "/api/v1/parcels/map";
const SPATIAL = "/api/v1/parcels/spatial";
const BBOX = "19.39,51.74,19.44,51.77";
const POLYGON = { type: "Polygon", coordinates: [[[19.39, 51.74], [19.44, 51.74], [19.44, 51.77], [19.39, 51.77], [19.39, 51.74]]] };

const load = <T>(name: string): T => JSON.parse(readFileSync(join(FIXTURE_DIR, `parcels-${name}.json`), "utf-8")) as T;

function serve(path: string, name: string): void {
  mockFetch.mockImplementation((url: string) => {
    const got = new URL(url).pathname;
    if (got !== path) return Promise.reject(new Error(`unexpected request to ${got}`));
    return Promise.resolve({ ok: true, status: 200, headers: new Headers(), json: () => Promise.resolve(load(name)) });
  });
}

let client: Client;

beforeAll(async () => {
  const { createMcpServer } = await import("../index.js");
  const server = createMcpServer("test-api-key");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  client = new Client({ name: "parcel-contract-client", version: "1.0.0" });
  await client.connect(clientTransport);
});

beforeEach(() => {
  mockFetch.mockReset();
});

async function call(tool: string, args: Record<string, unknown>): Promise<string> {
  const result = await client.callTool({ name: tool, arguments: args });
  const text = (result.content as { type: string; text?: string }[]).find((c) => c.type === "text")?.text ?? "";
  expect(result.isError, text).toBeFalsy();
  expect(text).not.toMatch(/NaN|undefined|\[object/);
  return text;
}

interface Candidate { id: string | undefined; district: string | null; area: number | null; centre: { lat: number; lng: number } | null }

// Search and resolve render a candidate the same way: id, then district, area and centre on one line.
function expectCandidatesShown(candidates: Candidate[], text: string): void {
  expect(candidates.length).toBeGreaterThan(0);
  for (const [i, c] of candidates.entries()) {
    expect(c.id, `candidate ${i + 1} carries a parcel id`).toBeTypeOf("string");
    const where = c.centre ? `${c.centre.lat.toFixed(4)}°N, ${c.centre.lng.toFixed(4)}°E` : "no geometry";
    expect(text).toContain(`${i + 1}. ${c.id}\n   District: ${c.district ?? "Unknown"} | Area: ${formatArea(c.area)} | Location: ${where}`);
  }
}

const searchCandidates = (body: ParcelSearchResponse): Candidate[] =>
  body.results.map((r) => ({ id: r.parcel_id, district: r.district, area: r.area_m2, centre: { lat: r.lat, lng: r.lng } }));
const resolveCandidates = (body: ParcelResolveResponse): Candidate[] =>
  body.matches.map((m) => ({ id: m.parcel_id ?? undefined, district: m.district, area: m.area_m2, centre: m.centroid }));

function expectCoverageShown(cov: CorpusCoverage | null | undefined, text: string): void {
  const block = formatCorpusCoverage(cov);
  expect(block, "the captured answer carries a coverage block worth printing").not.toBe("");
  expect(text).toContain(block);
  if (cov?.held_parcels != null && cov.source_parcels != null) expect(text).toContain(`we hold ${cov.held_parcels} of the ${cov.source_parcels} parcels`);
}

function lookupArgs(query: ParcelResolveResponse["query"]): Record<string, unknown> {
  if (query.mode === "parcelId") return { parcelId: query.parcelId };
  if (query.mode === "q") return { q: query.q };
  return { lat: query.lat, lng: query.lng };
}

// GeoJSON nesting by geometry type; `coordinates` is typed unknown, so no spec can pin it.
const isPosition = (p: unknown): boolean => Array.isArray(p) && p.length >= 2 && p.every((n) => typeof n === "number" && Number.isFinite(n));
const isRing = (r: unknown): boolean => Array.isArray(r) && r.length >= 4 && r.every(isPosition);
const isPolygon = (c: unknown): boolean => Array.isArray(c) && c.length > 0 && c.every(isRing);
const isMultiPolygon = (c: unknown): boolean => Array.isArray(c) && c.length > 0 && c.every(isPolygon);

function coordinateProblem(geometry: ParcelFeature["geometry"]): string | null {
  if (geometry === null) return "no geometry";
  if (geometry.type === "Polygon") return isPolygon(geometry.coordinates) ? null : "Polygon coordinates are not number[][][]";
  if (geometry.type === "MultiPolygon") return isMultiPolygon(geometry.coordinates) ? null : "MultiPolygon coordinates are not number[][][][]";
  return `unexpected geometry type ${geometry.type}`;
}

describe("captured answers", () => {
  it("the fixture directory holds exactly the captured files", () => {
    expect(readdirSync(FIXTURE_DIR).sort()).toEqual(FIXTURE_FILES);
  });

  it.each(["search-key", "search-key-empty"])("%s: matches the search spec", (name) => {
    expect(checkSpec(PARCEL_SEARCH_RESPONSE_SPEC, load(name))).toEqual([]);
  });

  it.each(["resolve-key-parcelid", "resolve-key-q", "resolve-key-latlng", "resolve-key-latlng-empty", "resolve-key-not-covered"])(
    "%s: matches the resolve spec",
    (name) => {
      expect(checkSpec(PARCEL_RESOLVE_RESPONSE_SPEC, load(name))).toEqual([]);
    },
  );

  it.each(["list-key", "list-key-page", "list-key-address", "list-key-suggestions"])("%s: matches the list spec", (name) => {
    expect(checkSpec(PARCEL_LIST_RESPONSE_SPEC, load(name))).toEqual([]);
  });

  it.each(["map-key", "spatial-key"])("%s: matches the feature collection spec", (name) => {
    const body = load<ParcelFeatureCollection>(name);
    expect(body.features.length).toBeGreaterThan(0);
    expect(checkSpec(PARCEL_FEATURE_COLLECTION_SPEC, body)).toEqual([]);
  });

  it.each(["map-key", "spatial-key"])("%s: every outline nests its coordinates as its geometry type says", (name) => {
    const features = load<ParcelFeatureCollection>(name).features;
    for (const f of features) expect(coordinateProblem(f.geometry), f.properties.id).toBeNull();
    // Both shapes must stay in the capture, or one branch of the check above goes untested.
    expect(new Set(features.map((f) => f.geometry?.type))).toEqual(new Set(["Polygon", "MultiPolygon"]));
  });

  it("the coordinate check flags an outline whose nesting does not match its type", () => {
    const multi = load<ParcelFeatureCollection>("map-key").features.find((f) => f.geometry?.type === "MultiPolygon")!;
    const poly = load<ParcelFeatureCollection>("map-key").features.find((f) => f.geometry?.type === "Polygon")!;
    expect(coordinateProblem({ type: "Polygon", coordinates: multi.geometry!.coordinates })).toBe("Polygon coordinates are not number[][][]");
    expect(coordinateProblem({ type: "MultiPolygon", coordinates: poly.geometry!.coordinates })).toBe("MultiPolygon coordinates are not number[][][][]");
  });
});

describe("resolve_parcel", () => {
  it.each(["resolve-key-parcelid", "resolve-key-q", "resolve-key-latlng"])(
    "%s: every candidate's id, district, area and centre reach the output",
    async (name) => {
      const body = load<ParcelResolveResponse>(name);
      serve(RESOLVE, name);
      const text = await call("resolve_parcel", lookupArgs(body.query));
      expect(text).toContain(`Found ${body.matches.length} parcel`);
      expectCandidatesShown(resolveCandidates(body), text);
      expect(text).toContain(`Cadastral copy as of ${body.as_of!.slice(0, 10)}.`);
      expectCoverageShown(body.corpus_coverage, text);
    },
  );

  it("two captured candidates in one answer: each one's precinct reaches the output", async () => {
    const q = load<ParcelResolveResponse>("resolve-key-q");
    const latlng = load<ParcelResolveResponse>("resolve-key-latlng");
    const body = { ...q, matches: [...q.matches, ...latlng.matches] };
    mockFetch.mockResolvedValueOnce({ ok: true, status: 200, headers: new Headers(), json: () => Promise.resolve(body) });
    const text = await call("resolve_parcel", lookupArgs(q.query));
    expectCandidatesShown(resolveCandidates(body), text);
    for (const m of body.matches) {
      expect(m.precinct_code, m.id).toBeTypeOf("string");
      expect(text).toContain(`   Precinct: ${m.precinct_name ?? "name not on record"} (${m.precinct_code})`);
    }
  });

  it.each(["resolve-key-not-covered", "resolve-key-latlng-empty"])("%s: a miss repeats the lookup and the coverage", async (name) => {
    const body = load<ParcelResolveResponse>(name);
    expect(body.matches).toEqual([]);
    serve(RESOLVE, name);
    const text = await call("resolve_parcel", lookupArgs(body.query));
    expect(text).toMatch(/^No parcel matched/);
    const { parcelId, lat, lng } = body.query;
    expect(text).toContain(parcelId != null ? `Looked up: parcelId="${parcelId}"` : `Looked up: lat=${lat}, lng=${lng}`);
    expectCoverageShown(body.corpus_coverage, text);
  });
});

describe("parcel search", () => {
  it("resolve_parcel prefix search-key: every result reaches the output", async () => {
    const body = load<ParcelSearchResponse>("search-key");
    serve(SEARCH, "search-key");
    const text = await call("resolve_parcel", { prefix: "996701" });
    expect(text).toContain(`Id prefix matches for "996701" (${body.results.length}):`);
    expectCandidatesShown(searchCandidates(body), text);
  });

  it("search_parcels search-key: every result and the coverage reach the output", async () => {
    const body = load<ParcelSearchResponse>("search-key");
    serve(SEARCH, "search-key");
    const text = await call("search_parcels", { q: "996701" });
    expect(text).toContain(`Found ${body.results.length} parcels matching "996701":`);
    expectCandidatesShown(searchCandidates(body), text);
    expectCoverageShown(body.corpus_coverage, text);
  });

  it("search-key-empty: both tools say nothing matched, and search_parcels passes the coverage note on", async () => {
    const body = load<ParcelSearchResponse>("search-key-empty");
    expect(body.results).toEqual([]);
    serve(SEARCH, "search-key-empty");
    expect(await call("resolve_parcel", { prefix: "996999" })).toContain('No parcels found for the id prefix "996999"');
    const text = await call("search_parcels", { q: "996999" });
    expect(text).toContain('No parcels found matching "996999"');
    expectCoverageShown(body.corpus_coverage, text);
  });
});

describe("list_parcels_in_area", () => {
  function expectRowsShown(body: ParcelListResponse, text: string): void {
    expect(body.data.length).toBeGreaterThan(0);
    expect(text).toContain(`Found ${body.data.length} parcel`);
    const lines = text.split("\n");
    for (const [i, row] of body.data.entries()) {
      const line = lines.find((l) => l.startsWith(`${i + 1}. `));
      expect(line, `row ${i + 1}`).toBeDefined();
      expect(row.parcel_id, `row ${i + 1} carries a parcel id`).toBeTypeOf("string");
      expect(line).toContain(`${i + 1}. ${row.parcel_id} | `);
      expect(line).toContain(row.lat != null && row.lng != null ? `${row.lat.toFixed(4)},${row.lng.toFixed(4)}` : "Outline unavailable");
      expect(line).toMatch(new RegExp(`\\| ${(row.district ?? "district unknown").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
      if (row.street) expect(line).toContain([row.street, row.building_number].filter(Boolean).join(" "));
    }
  }

  it("list-key: every row's id, centre, address and district reach the output", async () => {
    const body = load<ParcelListResponse>("list-key");
    serve(LIST, "list-key");
    const text = await call("list_parcels_in_area", { teryt: "9967" });
    expectRowsShown(body, text);
    expectCoverageShown(body.corpus_coverage, text);
  });

  it("list-key-page: the rows and the cursor for the next page reach the output", async () => {
    const body = load<ParcelListResponse>("list-key-page");
    expect(body.pagination.has_more).toBe(true);
    serve(LIST, "list-key-page");
    const text = await call("list_parcels_in_area", { teryt: "9967", limit: body.pagination.limit });
    expectRowsShown(body, text);
    expect(text).toContain(`cursor="${body.pagination.next_cursor}"`);
  });

  it("list-key-address: the matched row carries its street and number", async () => {
    const body = load<ParcelListResponse>("list-key-address");
    const [row] = body.data;
    serve(LIST, "list-key-address");
    const text = await call("list_parcels_in_area", { teryt: "9967", street: "Twórcza", buildingNumber: row!.building_number });
    expectRowsShown(body, text);
    expect(text).toContain(`street "Twórcza" no. ${row!.building_number}`);
    expectCoverageShown(body.corpus_coverage, text);
  });

  it("list-key-suggestions: an empty page passes the numbers held on the street and the server note on", async () => {
    const body = load<ParcelListResponse>("list-key-suggestions");
    expect(body.data).toEqual([]);
    serve(LIST, "list-key-suggestions");
    const text = await call("list_parcels_in_area", { teryt: "9967", street: "Twórcza", buildingNumber: "999" });
    expect(text).toContain("No parcels found for teryt 9967");
    const numbers = body.suggestions?.building_numbers ?? [];
    expect(numbers.length).toBeGreaterThan(0);
    for (const n of numbers) expect(text).toContain(`buildingNumber=${JSON.stringify(n)}`);
    expect(text).toContain(`Server note: ${body.hint}`);
    expectCoverageShown(body.corpus_coverage, text);
  });

  it.each([
    ["map-key", MAP, { bbox: BBOX, includeGeometry: true }],
    ["spatial-key", SPATIAL, { polygon: POLYGON }],
  ])("%s: every outline goes out verbatim with its id and district", async (name, path, args) => {
    const body = load<ParcelFeatureCollection>(name);
    serve(path, name);
    const text = await call("list_parcels_in_area", args);
    expect(text).toContain(`Found ${body.features.length} parcel`);
    for (const [i, f] of body.features.entries()) {
      expect(f.properties.parcel_id, f.properties.id).toBeTypeOf("string");
      expect(text).toContain(`${i + 1}. ${f.properties.parcel_id}\n   District: ${f.properties.district ?? "Unknown"} | Outline centre: `);
      expect(text).toContain(`   Outline (GeoJSON, WGS84): ${JSON.stringify(f.geometry)}`);
    }
    expect(text).not.toContain("Outline centre: unknown");
    expectCoverageShown(body.corpus_coverage, text);
  });
});
