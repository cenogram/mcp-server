// Place-name search that returns TERYT codes.
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { getDistricts, getDistrictCoverage, getLocations, searchLocations } from "../api-client.js";
import type { CreditInfo, LocationSearchItem } from "../api-client.js";
import { formatCreditFooter } from "../credit-footer.js";
import { ECHO_MAX_CHARS, sanitizeInput } from "../sanitize-input.js";
import {
  formatLocationHierarchy,
  formatLocationSearch,
  buildCoverageMap,
  type LocationCoverage,
  formatNeighbourhoodNote,
} from "../formatters.js";
import { rankByLocation, capRcnSection, tryResolveCityKey, stripDiacritics } from "../mappings.js";
import { textResponse, requireApiKey, withErrorHandling, wordCharCount } from "./shared.js";

export function registerLocationTools(server: McpServer, apiKey?: string): void {
// ── Tool 6: list_locations ──────────────────────────────────────────

server.tool(
  "list_locations",
  `Resolve a place name to TERYT codes, or browse the TERYT hierarchy - the first step before search_transactions (pass the returned code as teryt=).
- search (a name): looks it up across all levels (voivodeship, county, municipality, precinct); each match carries its TERYT code, parent unit and exact follow-up calls; exact and prefix matches come first under 'Best matches'. Rows flagged rcn_district also accept the name in search_transactions(location=) and compare_locations; RCN district names with no TERYT code are listed separately. RCN district matches show their transaction count and date range, with a warning when the label covers only part of a gmina.
- parent (a code): browse children (none = the 16 voivodeships); parent wins when both are given.
Returns administrative units, never streets: for parcels on a street pass the name to list_parcels_in_area as street=. Prefer teryt where a name is ambiguous ('Wałcz' is both a county and a municipality).`,
  {
    parent: z.string().min(1).optional().describe(
      "TERYT parent code: 2-digit (voivodeship → counties), 4-digit (county → municipalities), 6-digit (municipality → precincts). Omit for all voivodeships.",
    ),
    search: z.string().min(1).optional().describe(
      "Place name, case- and diacritics-insensitive partial match (e.g. 'wejher' for Wejherowo); returns TERYT codes and any RCN district names. Ignored when parent is set.",
    ),
  },
  { readOnlyHint: true, destructiveHint: false, openWorldHint: false, title: "List Locations & TERYT Codes" },
  async (params) =>
    withErrorHandling("list_locations", apiKey, async () => {
      requireApiKey(apiKey);

      if (params.parent !== undefined) {
        const parent = params.parent.trim();
        if (!/^(\d{2}|\d{4}|\d{6})$/.test(parent)) {
          return textResponse(
            `Invalid parent code '${sanitizeInput(parent)}'. Parent must be 2, 4, or 6 digits (e.g. '14' for Mazowieckie voivodeship). ` +
            "For precinct-level codes (e.g. '321705_2.0054'), use search_transactions(teryt=...) directly.",
          );
        }
        const { data: locations, creditInfo } = await getLocations(parent, apiKey);
        return textResponse(formatLocationHierarchy(locations, parent) + formatCreditFooter(creditInfo));
      }

      if (params.search === undefined) {
        const { data: locations, creditInfo } = await getLocations(undefined, apiKey);
        return textResponse(formatLocationHierarchy(locations) + formatCreditFooter(creditInfo));
      }

      // Two sources are merged on every search — nothing is dropped.
      //
      // 1. RCN districts (unchanged): for known city keys (Warszawa/Kraków/Łódź) the sub-districts
      //    come from the static map with zero API call; otherwise /api/districts is filtered. This
      //    is the only source that returns Warsaw's 18 districts in one call (their names do not
      //    contain "Warszawa", so a TERYT infix search never finds them).
      // 2. TERYT units (new): searchLocations returns administrative units with codes and, per row,
      //    rcn_district — whether the name is a valid search_transactions(location=) value.
      //
      // params.search is a defined non-empty string here (undefined handled by the early return
      // above; zod enforces .min(1)).
      const query = params.search;

      let rcnDistricts: string[];
      let rcnCreditInfo: CreditInfo | null;
      let rcnHasExact = false;
      const city = tryResolveCityKey(query);
      if (city) {
        rcnDistricts = city;
        rcnCreditInfo = null;
      } else {
        const res = await getDistricts(apiKey);
        rcnCreditInfo = res.creditInfo;
        const ranked = rankByLocation(query, res.data);
        rcnDistricts = ranked.names;
        rcnHasExact = ranked.hasExact;
      }

      // The API requires >=2 letters/digits (punctuation yields none, mirroring the server's own
      // reading); for a shorter query skip the TERYT branch entirely and behave exactly as before
      // (RCN only), so no new 400 surfaces on this published tool. Counting raw characters would let
      // e.g. "!a" through the guard and turn the server's 400 into a lost result.
      let terytItems: LocationSearchItem[] = [];
      let terytCreditInfo: CreditInfo | null = null;
      if (wordCharCount(query) >= TERYT_SEARCH_MIN_WORD_CHARS) {
        try {
          const res = await searchLocations(query, apiKey);
          terytItems = res.data;
          terytCreditInfo = res.creditInfo;
        } catch {
          // A future tightening of the server's validation must not sink the whole result: fall
          // through to the RCN-only section rather than propagate the TERYT-branch failure.
          terytItems = [];
          terytCreditInfo = null;
        }
      }

      // A city key matches only its parent county by TERYT infix — the districts' names carry no
      // city prefix, so they would fall to the "no code" section. For city keys only, pull the
      // county's children once (free route) and lift the matching districts into the coded section.
      if (city && terytItems.length > 0) {
        const cityNorm = stripDiacritics(query.trim().toLowerCase());
        const countyRow = terytItems.find(
          (it) => it.level === "county" && stripDiacritics(it.name.toLowerCase()) === cityNorm,
        );
        if (countyRow) {
          try {
            const { data: children } = await getLocations(countyRow.code, apiKey);
            const rcnNorms = new Set(rcnDistricts.map((d) => stripDiacritics(d.toLowerCase())));
            const present = new Set(terytItems.map((it) => stripDiacritics(it.name.toLowerCase())));
            for (const child of children) {
              const childNorm = stripDiacritics(child.name.toLowerCase());
              // Join by normalized name: a district known to the RCN dictionary is a valid location=
              // value, so flag it and print it with its code. A name that does not join stays below.
              if (rcnNorms.has(childNorm) && !present.has(childNorm)) {
                terytItems.push({ ...child, rcn_district: true });
                present.add(childNorm);
              }
            }
          } catch {
            // Degrade to today's shape: unmatched districts stay in the "no code" section.
          }
        }
      }

      // A name present on the TERYT side is printed there (with rcn_district); drop it from the
      // RCN-only section so it is shown once.
      const terytNames = new Set(terytItems.map((it) => stripDiacritics(it.name.toLowerCase())));
      const rcnUnique = rcnDistricts.filter(
        (d) => !terytNames.has(stripDiacritics(d.toLowerCase())),
      );
      // A city key lists its sub-districts in full; only the fragment-matched names get capped.
      const exactPresent = rcnHasExact || terytItems.some((it) => it.match === "exact");
      const { shown: rcnOnly, hidden: rcnHidden } = city
        ? { shown: rcnUnique, hidden: 0 }
        : capRcnSection(rcnUnique, exactPresent);

      const creditInfo = terytCreditInfo ?? rcnCreditInfo;
      if (terytItems.length === 0 && rcnOnly.length === 0) {
        return textResponse(
          `No locations found matching "${sanitizeInput(query, ECHO_MAX_CHARS)}".\n\n${formatNeighbourhoodNote(query)}` + formatCreditFooter(creditInfo),
        );
      }
      // One batched lookup for every RCN label printed; any failure (older API: 404) prints the plain list.
      const labelNames = [...new Set([
        ...terytItems.filter((it) => it.rcn_district).map((it) => it.name),
        ...rcnOnly,
      ])].filter((n) => n.length <= COVERAGE_NAME_MAX_CHARS && !n.includes(",")).slice(0, COVERAGE_MAX_NAMES);
      let coverage: LocationCoverage | undefined;
      if (labelNames.length > 0) {
        try {
          coverage = buildCoverageMap((await getDistrictCoverage(labelNames, apiKey)).data.data);
        } catch {
          coverage = undefined;
        }
      }
      return textResponse(formatLocationSearch(terytItems, rcnOnly, query, rcnHidden, coverage) + formatCreditFooter(creditInfo));
    }),
);

// The TERYT name index answers only queries of at least this many letters/digits; a shorter one is
// served from RCN alone rather than provoking the server's 400.
const TERYT_SEARCH_MIN_WORD_CHARS = 2;
// The coverage route refuses more names, or a longer one, with a 400 for the WHOLE request; trim here instead.
const COVERAGE_MAX_NAMES = 200;
const COVERAGE_NAME_MAX_CHARS = 100;
}
