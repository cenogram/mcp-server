import type {
  ParcelSearchResponse, ParcelResolveResponse, ParcelListRow, ParcelListResponse, StreetListResponse,
  ParcelFeature, ParcelFeatureCollection, CorpusCoverage,
} from "../api-client.js";
import { ECHO_MAX_CHARS, sanitizeInput } from "../sanitize-input.js";
import { formatArea, oneLine, suggestionText, finiteOrNull } from "./shared.js";

// ── Parcel search formatting ───────────────────────────────────────

export function formatParcelResults(res: ParcelSearchResponse, query: string): string {
  const shown = sanitizeInput(query, ECHO_MAX_CHARS);
  if (res.results.length === 0) {
    // A miss is not proof the parcel does not exist: say so, or a model reports that the land is missing.
    return `No parcels found matching "${shown}". This searches the parcels we hold, which are near-complete coverage of the cadastral register rather than the whole of it, so a miss is more likely a recent change or a mistyped prefix than evidence that no such parcel exists — ${CORPUS_COVERAGE_HINT}${formatCorpusCoverage(res.corpus_coverage)}`;
  }

  const lines: string[] = [`Found ${res.results.length} parcels matching "${shown}":\n`];
  for (const [i, p] of res.results.entries()) {
    const district = p.district ?? "Unknown";
    const area = p.area_m2 != null ? formatArea(p.area_m2) : "N/A";
    const location = `${p.lat.toFixed(4)}\u00B0N, ${p.lng.toFixed(4)}\u00B0E`;
    // parcel_id is nullable; render a sentence so a response without it never shows "undefined".
    lines.push(`${i + 1}. ${p.parcel_id ?? "(parcel number requires a paid plan)"}`);
    lines.push(`   District: ${district} | Area: ${area} | Location: ${location}`);
  }
  return lines.join("\n") + formatCorpusCoverage(res.corpus_coverage);
}

// ── Parcel collection formatting ───────────────────────────────────

// A null identity renders as a sentence, never as "null" or "undefined": a reader who meets an empty
// slot concludes the parcel has no number, which is a different (and false) statement.
const PARCEL_IDENTITY_WITHHELD = "(parcel number requires a paid plan)";

// ── Corpus coverage: printed with every parcel collection ──────────────────────────────────────
//
// Every empty or short list has two possible readings, "the land is not there" and "the parcel is
// not in our data (yet)"; the second is the safer default. These renderers keep a model from picking on its own.
const CORPUS_COVERAGE_HINT =
  "looking the parcel up by its FULL cadastral id (resolve_parcel) goes down a different path that can confirm and add a parcel we do not yet hold.";

// Said only when there is a measurement to report; without one the server's own note is passed
// through instead of a guess. The two unmeasured states are NOT the same statement — an area query
// cannot be sized at all, while a named scope may simply never have been measured — and the note is
// what tells them apart, so inventing one sentence for both is how a caller who asked by scope ends
// up being told to ask by scope.
const COVERAGE_UNMEASURED_FALLBACK =
  "we hold near-complete coverage of the cadastral register, though not the whole of it and not live, " +
  "and how much of it this query covers is not measured. Read the answer above as what we hold, not " +
  "as what is there.";

// The scope in words. A count we do not have is described, never printed — "these null counties" is
// worse than saying nothing about how many.
function coverageScopeLabel(counties: number | null): string {
  if (counties === 1) return "this county";
  if (counties != null && counties > 1) return `these ${counties.toLocaleString("en-US")} counties`;
  return "the counties this query addresses";
}

// Rounding must not turn a real gap into "we have everything", nor a real holding into "we have
// nothing": both ends get a bounded form instead of a misleading 100.0% / 0.0%.
// The two counts we are about to print decide the boundary, not the rounded share the server sent —
// the server's own value is already rounded and reads "0" for a real, tiny holding.
function coveragePctLabel(held: number, source: number, reported: number | null): string {
  const exact = (held / source) * 100;
  if (held > 0 && exact < 0.05) return "<0.1%";
  if (held < source && exact >= 99.95) return ">99.9%";
  return `${(reported ?? exact).toFixed(1)}%`;
}

// Printed only when it says something: a fully covered scope needs no caveat. Nulls are NOT rendered
// as zeroes — "we did not size this" and "there is nothing here" must never look alike.
export function formatCorpusCoverage(cov: CorpusCoverage | null | undefined): string {
  if (!cov) return "";
  // The date of the measurement travels with it. A share of the register without one cannot be told
  // apart from a share measured half a year ago, and the two lead to different decisions.
  const asOf = typeof cov.as_of === "string" ? cov.as_of.split("T")[0] : null;
  const held = finiteOrNull(cov.held_parcels);
  const source = finiteOrNull(cov.source_parcels);

  if (held != null && source != null && source > 0) {
    if (held >= source) return "";
    const scope = coverageScopeLabel(finiteOrNull(cov.counties));
    const pct = coveragePctLabel(held, source, finiteOrNull(cov.held_pct));
    const stamp = asOf ? `, measured ${asOf}` : "";
    return `\n\nCOVERAGE: we hold ${held.toLocaleString("en-US")} of the ${source.toLocaleString("en-US")} parcels the cadastral register lists for ${scope} (${pct}${stamp}). A short or empty list above reflects that, not the land.`;
  }

  const note = typeof cov.note === "string" && cov.note.trim().length > 0
    ? cov.note.trim()
    : COVERAGE_UNMEASURED_FALLBACK;
  const stamp = asOf ? ` Our latest coverage measurement is dated ${asOf}.` : "";
  return `\n\nCOVERAGE: ${note}${stamp}`;
}

// Collect every [lng, lat] pair out of a GeoJSON coordinates tree. The same route answers with a
// Polygon or a MultiPolygon depending on the parcel, so walking the nesting is what keeps one
// renderer correct for both; an unexpected shape yields no pairs instead of throwing.
function collectPositions(node: unknown, out: Array<[number, number]>): void {
  if (!Array.isArray(node)) return;
  if (node.length >= 2 && typeof node[0] === "number" && typeof node[1] === "number") {
    out.push([node[0], node[1]]);
    return;
  }
  for (const child of node) collectPositions(child, out);
}

// Mid-point of the outline's bounding box, deliberately NOT called a centroid — it is here so a
// reader can tell where a parcel is without parsing the ring, and a true centroid would be more
// arithmetic for a number nobody asked for. Labelled "outline centre" wherever it is rendered.
function outlineCentre(geometry: ParcelFeature["geometry"]): { lat: number; lng: number } | null {
  if (!geometry) return null;
  const positions: Array<[number, number]> = [];
  collectPositions(geometry.coordinates, positions);
  if (positions.length === 0) return null;
  let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
  for (const [lng, lat] of positions) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return { lat: (minLat + maxLat) / 2, lng: (minLng + maxLng) / 2 };
}

// Short address-provenance tags on parcel rows; the legend prints once, only for tags present.
const PARCEL_ADDRESS_TAGS = {
  s: "[s] Street approximate: derived, not from the record.",
  ap: "[ap] Number from an official address point on this parcel, not a deed.",
  d: "[d] Number from a recorded sale deed.",
} as const;
type ParcelAddressTag = keyof typeof PARCEL_ADDRESS_TAGS;

function formatParcelAddress(p: ParcelListRow): { text: string; tag: ParcelAddressTag | null } | null {
  const street = oneLine(p.street);
  const buildingNumber = oneLine(p.building_number);
  if (street == null || street === "") return null;
  const approx = p.address_source === "approx_high" || p.address_source === "approx_low";
  const tag: ParcelAddressTag | null = approx
    ? "s"
    : p.address_source === "address_point"
    ? "ap"
    : p.address_source === "rcn" && buildingNumber != null && buildingNumber !== ""
    ? "d"
    : null;
  const text = [street, buildingNumber].filter(Boolean).join(" ");
  return { text: tag ? `${text} [${tag}]` : text, tag };
}

// The light collection: identifiers, district, centroid, and the street address where we hold one.
// No outline and no surface — see the tool description for why, and for which call returns each.
export function formatParcelList(res: ParcelListResponse, scope: string, creditsRefunded = false): string {
  if (res.data.length === 0) {
    const lines = [
      `No parcels found for ${scope}. The filter is valid; nothing matched it AMONG THE PARCELS WE HOLD, which are near-complete coverage of the cadastral register rather than the whole of it. So this is not evidence that the area has no parcels.`,
    ];
    // Say the tokens came back only when the header confirmed it — never infer a refund from the shape.
    if (creditsRefunded) lines.push("The tokens for this call were refunded — an unmatched street page costs nothing.");
    const rawStreets: unknown = res.suggestions?.streets;
    const streets = (Array.isArray(rawStreets) ? rawStreets : []).map(suggestionText).filter((s) => s.trim() !== "");
    const rawNumbers: unknown = res.suggestions?.building_numbers;
    const numbers = (Array.isArray(rawNumbers) ? rawNumbers : []).map(suggestionText).filter((n) => n.trim() !== "");
    if (streets.length > 0) {
      lines.push("Close street names on record here — matching is case- and accent-insensitive but does not inflect, so retry with one of these, each a ready next call:");
      for (const s of streets) lines.push(`  - street=${JSON.stringify(s)}`);
    }
    if (numbers.length > 0) {
      lines.push("The street is on record but that number is not; these are the numbers held on it, in the compound form the register uses — retry with one of them:");
      for (const n of numbers) lines.push(`  - buildingNumber=${JSON.stringify(n)}`);
    }
    // A server hint (e.g. the street is on record but that number is not) is specific guidance; when we
    // have it, skip the generic "widen the area" advice, which would point the caller away from the number.
    const hint = suggestionText(res.hint);
    if (streets.length === 0 && numbers.length === 0 && hint === "") {
      lines.push("Widening the area or dropping a surface filter is the next step.");
    }
    // Server's human-facing sentence (e.g. street on record, number not) — else it never reaches the client.
    if (hint !== "") lines.push(`Server note: ${hint}`);
    lines.push(CORPUS_COVERAGE_HINT);
    return lines.join("\n") + formatCorpusCoverage(res.corpus_coverage);
  }

  const lines: string[] = [`Found ${res.data.length} parcel${res.data.length === 1 ? "" : "s"} for ${scope}:\n`];
  const tagsSeen = new Set<ParcelAddressTag>();
  for (const [i, p] of res.data.entries()) {
    const location = p.lat != null && p.lng != null ? `${p.lat.toFixed(4)},${p.lng.toFixed(4)}` : "Outline unavailable";
    const address = formatParcelAddress(p);
    if (address?.tag) tagsSeen.add(address.tag);
    const cells = [p.parcel_id ?? PARCEL_IDENTITY_WITHHELD, location, address?.text, p.district ?? "district unknown"].filter(Boolean);
    lines.push(`${i + 1}. ${cells.join(" | ")}`);
  }
  if (tagsSeen.size > 0) {
    lines.push("", ...(Object.keys(PARCEL_ADDRESS_TAGS) as ParcelAddressTag[]).filter((t) => tagsSeen.has(t)).map((t) => PARCEL_ADDRESS_TAGS[t]));
  }

  // has_more is a fact about paging, not about coverage — and it is the difference between "these
  // are the parcels here" and "these are the first ones". Saying so is the whole point of printing it.
  if (res.pagination.has_more && res.pagination.next_cursor) {
    lines.push(`\nMore parcels match than are shown. Pass cursor="${res.pagination.next_cursor}" to get the next page (the value is opaque — pass it back unchanged).`);
  } else if (res.pagination.has_more) {
    lines.push(`\nMore parcels match than are shown, but no cursor came back — narrow the filter instead of paging.`);
  }
  lines.push(`\nNo outline and no surface on these rows: call list_parcels_in_area with includeGeometry=true (or a polygon) for outlines.`);
  // Null ids cannot be fed back, so the free-lookup hint is only printed when some row has one.
  if (res.data.some((p) => p.parcel_id != null)) {
    lines.push(`For the area and centre of one parcel use resolve_parcel(parcelId="<parcel_id>") — free; get_parcel_report is the full (paid) report for one parcel.`);
  } else {
    lines.push(`get_parcel_report gives the full report for one parcel; parcel ids are withheld on this plan.`);
  }
  return lines.join("\n") + formatCorpusCoverage(res.corpus_coverage);
}

/**
 * The street catalogue for one scope.
 *
 * An empty list is said in words, because an empty list and an unavailable catalogue are different
 * answers and the caller cannot tell them apart from the shape alone. The unavailable case never
 * reaches this function — it is answered as an error, on purpose.
 *
 * No tool calls this; it stays typed and tested.
 */
export function formatStreetList(res: StreetListResponse, q: string, scope: string): string {
  if (res.data.length === 0) {
    // Two different causes produce an empty list and the answer cannot tell which happened, so it
    // names both rather than asserting something about a set it has not checked.
    return `No street name in ${scope} matches "${q}". The scope is valid and nothing we hold there contains that fragment — two different things can put you here, and this answer cannot tell them apart:\n`
      + `  1. We hold no street addresses in this area at all. Coverage follows the addresses themselves and is thin outside towns, so rural parcels are often there while their streets are not — for one of those, resolve_parcel with the precinct name and the parcel number is the way in, not a street.\n`
      + `  2. There is genuinely no such street here.\n`
      + `Matching is case- and accent-insensitive but does not inflect, so pass the name in the nominative ('karmelicka' or 'Karmelicką' both find 'Karmelicka', but 'Karmelickiej' does not).`;
  }

  const lines: string[] = [
    `${res.data.length} street name${res.data.length === 1 ? "" : "s"} in ${scope} matching "${q}":\n`,
  ];
  for (const row of res.data) {
    // Only the derived names are tagged. Marking both would double the length of every line to say
    // "ordinary" on most of them; the untagged case is explained once, below the list.
    const tag = row.address_source === "approx" ? " [approximate — derived, not from the record]" : "";
    lines.push(`  - ${row.street}${tag}`);
  }
  lines.push(
    "\nUntagged names are on record; tagged ones we worked out for parcels the record left without a street. " +
    "Any of these can be passed to list_parcels_in_area as street= inside the same scope.",
  );
  if (res.pagination.has_more) {
    // No cursor by design, so the honest next step is a longer fragment, not a second page. Saying
    // so stops the caller looking for a paging parameter that does not exist.
    lines.push(`More names match than are shown (the answer is capped at ${res.pagination.limit}). Type more of the name — there is no second page.`);
  }
  return lines.join("\n");
}

// A geometric collection: each feature carries the full outline. The GeoJSON goes out verbatim —
// it is what the caller asked for — with the outline centre alongside it so the answer is readable
// without parsing every ring.
export function formatParcelFeatures(res: ParcelFeatureCollection, scope: string): string {
  if (res.features.length === 0) {
    return `No parcels found in ${scope}. The area is valid and holds no parcel WE CAN PLACE THERE — coverage is near-complete but not the whole cadastral register and not live, so read this as "we have nothing mapped here", not as "there is nothing here". ${CORPUS_COVERAGE_HINT}${formatCorpusCoverage(res.corpus_coverage)}`;
  }

  const lines: string[] = [`Found ${res.features.length} parcel${res.features.length === 1 ? "" : "s"} in ${scope}:`];
  if (res.truncated) {
    // Stated before the data, not after it: a reader who meets the list first reads it as complete.
    lines.push(`TRUNCATED — more of the parcels we hold match than the limit returns, and the ones below are an arbitrary subset, not the first, nearest or largest. Read this as a sample of the area, never as its parcel list. A smaller area returns everything WE HOLD there, which is not the same as every parcel there: coverage is near-complete but not the whole cadastral register and not live.`);
  }
  lines.push("");

  for (const [i, f] of res.features.entries()) {
    const district = f.properties.district ?? "Unknown";
    const centre = outlineCentre(f.geometry);
    const where = centre ? `${centre.lat.toFixed(4)}°N, ${centre.lng.toFixed(4)}°E` : "unknown";
    lines.push(`${i + 1}. ${f.properties.parcel_id ?? PARCEL_IDENTITY_WITHHELD}`);
    lines.push(`   District: ${district} | Outline centre: ${where}`);
    lines.push(`   Outline (GeoJSON, WGS84): ${f.geometry ? JSON.stringify(f.geometry) : "not returned"}`);
  }
  return lines.join("\n") + formatCorpusCoverage(res.corpus_coverage);
}

// ── Parcel resolve formatting ──────────────────────────────────────

const ROAD_PARCEL_NOTE =
  "This is a road parcel (cadastral use: roads) — the point probably fell on the street. The plot you want is likely adjacent: nudge the point or call list_parcels_in_area(lat, lng, radiusKm=0.05).";

// Several parcels carrying one number after a "name + number" lookup: say how to tell them apart, without
// promising a precinct name the caller was not given.
function sameNumberNote(res: ParcelResolveResponse): string | null {
  const ms = res.matches;
  if (res.query.mode !== "q" || ms.length < 2) return null;
  const numbers = new Set(ms.map((m) => m.parcel_number));
  const number = ms[0]!.parcel_number;
  if (numbers.size !== 1 || number == null) return null;
  const codes = ms.map((m) => m.precinct_code);
  const visible = codes.every((c) => typeof c === "string" && c !== "") && new Set(codes).size === ms.length;
  if (!visible) return `${ms.length} parcels carry number ${number} in this locality — tell them apart by area and location below.`;
  const names = ms.map((m) => m.precinct_name);
  if (names.every((n) => typeof n === "string" && n !== "") && new Set(names).size === ms.length) {
    return `${ms.length} parcels carry number ${number} in different precincts — ask the user which one, or retry with resolve_parcel(q="<precinct name> <number>").`;
  }
  return `${ms.length} parcels carry number ${number} in different precincts that share a name or have none on record — tell them apart by the precinct codes, districts and locations below, and ask the user which one.`;
}

// Cadastral id as queried; a UUID or a "name + number" never matches, so those keep the generic text.
const CADASTRAL_ID_RE = /^\d{6}_\d\.\d{4}\./;
function queriedCadastralId(query: ParcelResolveResponse["query"]): boolean {
  return CADASTRAL_ID_RE.test((query.parcelId ?? query.q ?? "").trim());
}

// The prefix route answers a plain list: no coverage verdict or freshness date, so the adapter claims
// none (coverage "covered" only selects the row layout; an empty list is handled apart). It also sends no
// has_more and caps at 10, so a full page (rows == limit) is the only truncation signal there is.
export function parcelSearchToResolve(res: ParcelSearchResponse, prefix: string, limit = 10): ParcelResolveResponse {
  return {
    query: { mode: "prefix", q: prefix },
    coverage: "covered",
    as_of: null,
    truncated: res.results.length >= limit,
    matches: res.results.map((p) => ({
      id: p.parcel_id ?? "",
      parcel_id: p.parcel_id ?? null,
      parcel_key: null,
      district: p.district,
      county_code: null,
      parcel_number: null,
      area_m2: p.area_m2,
      has_geometry: true,
      centroid: { lat: p.lat, lng: p.lng },
    })),
  };
}

export function formatParcelResolve(res: ParcelResolveResponse): string {
  const prefix = sanitizeInput(res.query.q ?? "", ECHO_MAX_CHARS);
  if (res.query.mode === "prefix" && res.matches.length === 0) {
    // Same reading as a miss in the other discovery modes.
    return `No parcels found for the id prefix "${prefix}". The register we hold is near-complete but not live, so an empty result more likely means a recent change or a mistyped prefix than a missing parcel - never report "this parcel does not exist" (resolve_parcel with the FULL id can still confirm it).\n\nQuery cost: 0 API tokens - resolving a parcel is free.`;
  }
  // not_computed FIRST: it is not a miss. The lookup did not finish (a live confirmation failed, or the
  // name sits on more precincts than one search covers), so telling the caller to check the spelling would
  // be advice about a question we never answered.
  if (res.coverage === "not_computed") {
    if (queriedCadastralId(res.query)) {
      return "The live confirmation of this id did not finish, so this says nothing about whether the parcel exists (the credit is refunded). Retry in a moment.";
    }
    return "The lookup could not be completed, so this says nothing about whether the parcel exists (the credit is refunded). Best next step: pass the full cadastral id in parcelId — that path does not go through the name at all. A retry helps only if a live confirmation timed out; it will not change the answer for a name carried by very many precincts.";
  }
  if (res.coverage === "not_covered" || res.matches.length === 0) {
    // A full id was already the "different path"; repeating that advice sends the caller in a circle.
    if (queriedCadastralId(res.query)) {
      return "No parcel matched (the credit is refunded). This id could not be confirmed in the live cadastral register. Check its spelling; the parcel may also have a new number after a division or merger (try resolve_parcel(prefix=\"<precinct id prefix>\"), or resolve_parcel(q=\"<precinct name> <number>\")). This is not evidence that the parcel does not exist." + formatCorpusCoverage(res.corpus_coverage);
    }
    return "No parcel matched (the credit is refunded). Two different causes: the name may be spelled differently than the register spells it (for 'name + number' it is matched against the gmina name and the cadastral precinct (obręb) name, exactly), OR we do not hold the parcel — coverage is near-complete but not the whole cadastral register and not live, so a discovery lookup can still miss a parcel that exists. This is not a confirmation that the parcel does not exist. Passing the FULL cadastral id in parcelId goes down a different path that can confirm and add a parcel we do not yet hold." + formatCorpusCoverage(res.corpus_coverage);
  }

  const lines: string[] = [
    res.query.mode === "prefix"
      ? `Id prefix matches for "${prefix}" (${res.matches.length}):\n`
      : `Found ${res.matches.length} parcel${res.matches.length === 1 ? "" : "s"}:\n`,
  ];
  const sameNumber = sameNumberNote(res);
  if (sameNumber) lines.push(`${sameNumber}\n`);
  for (const [i, m] of res.matches.entries()) {
    // parcel_id may be null per the server contract; guard so a null identity never renders literally.
    const id = m.parcel_id ?? "(parcel id requires a paid plan)";
    const district = m.district ?? "Unknown";
    const area = m.area_m2 != null ? formatArea(m.area_m2) : "N/A";
    const location = m.centroid ? `${m.centroid.lat.toFixed(4)}°N, ${m.centroid.lng.toFixed(4)}°E` : "no geometry";
    lines.push(`${i + 1}. ${id}`);
    lines.push(`   District: ${district} | Area: ${area} | Location: ${location}`);
    if (res.matches.length >= 2 && m.precinct_code) {
      lines.push(`   Precinct: ${m.precinct_name ?? "name not on record"} (${m.precinct_code})`);
    }
    if (res.query.mode === "latlng" && m.road_parcel === true) lines.push(`   ${ROAD_PARCEL_NOTE}`);
  }
  if (res.truncated) {
    lines.push(
      res.query.mode === "prefix"
        ? `\nThe list is full, so more matches may exist - lengthen the id prefix to narrow it.`
        : `\nMore matches exist than shown — narrow the locality name or provide the full parcel id.`,
    );
  }
  if (res.as_of) {
    lines.push(`\nCadastral copy as of ${res.as_of.split("T")[0]}.`);
  }
  // State the cost on the success path too, not only via the "refunded" wording on a miss — so a
  // caller sees the price whatever the outcome. Resolving is free, and the server sends no credit
  // header on a free call (the footer helper stays empty), so the line is stated here explicitly.
  lines.push(`\nQuery cost: 0 API tokens — resolving a parcel is free.`);
  return lines.join("\n") + formatCorpusCoverage(res.corpus_coverage);
}
