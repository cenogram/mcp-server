/**
 * Terms that must never reach the published artifact: the registers and platforms behind our
 * data, and a few internal field names.
 *
 * They are stored encoded on purpose. This repository is public, and the guards that assert
 * "the output must not contain X" are themselves a place where X is written down — a plaintext
 * list here would hand a reader the very index the guards exist to prevent. Encoding costs one
 * decode per test run and keeps the guards load-bearing.
 *
 * Adding a term: `printf '%s' "<term>" | base64` and append it, lowercase, to the right group.
 */

const decode = (values: readonly string[]): string[] =>
  values.map((v) => Buffer.from(v, "base64").toString("utf8"));

/** Commercial platforms whose data or name must not surface. */
export const PLATFORM_TOKENS = decode([
  "aG9tZXNjYW4=",
  "b3RvZG9t",
]);

/** Public registers and agencies we read from. Describe the result, never the source. */
export const SOURCE_TOKENS = decode([
  "Z3VnaWs=",
  "bmlk",
  "YmRvdA==",
  "ZWdpYg==",
  "YnViZA==",
  "Z3VuYg==",
  "cndkeg==",
  "YXJpbXI=",
  "bHBpcw==",
  "bWtv",
  "anBv",
  "dWxkaw==",
  "ZXppdWRw",
  "aWdlb21hcA==",
  "Z2VvLXN5c3RlbQ==",
  "bmJw",
  "Z2VvcG9ydGFs",
  "dG9wb2dyYWY=",
  "emFieXRlaw==",
  "d3Vveg==",
  "bWt1cmFu",
  "cG9saXNoX3RyYWlucw==",
  "enRt",
  "cGtw",
  "Z3pt",
  // Nature source: stems so inflected forms trip too, in both spellings and in English (a leak most
  // likely arrives translated). No bare three-letter acronym: it collides with an unrelated public term.
  "Z2Rvcw==",
  "Z2RvxZs=",
  "cmRscA==",
  "bmFkbGVzbmljdHc=",
  "bmFkbGXFm25pY3R3",
  "bGFzeSBwYW5zdHdvdw==",
  "bGFzeSBwYcWEc3R3b3c=",
  "bGFzb3cgcGFuc3R3b3c=",
  "bGFzw7N3IHBhxYRzdHdvdw==",
  "bGFzYWNoIHBhbnN0d293",
  "bGFzYWNoIHBhxYRzdHdvdw==",
  "ZGFueWNoIG8gbGFz",
  "emlwb3A=",
  "c3RhdGUgZm9yZXN0cw==",
  "Zm9yZXN0IGRhdGEgYmFuaw==",
  "Z2VuZXJhbCBkaXJlY3RvcmF0ZSBmb3IgZW52aXJvbm1lbnRhbCBwcm90ZWN0aW9u",
  // Nature source authority, as the invariant tail of its name: the leading noun inflects and regional
  // variants share the tail, so one stem covers every form.
  "b2Nocm9ueSBzcm9kb3dpc2th",
  "b2Nocm9ueSDFm3JvZG93aXNrYQ==",
  // Subsurface source: register and publisher acronyms, lowercase (the guard lowercases before matching).
  "bWlkYXM=",
  "Z3p3cA==",
  "Y2JkZw==",
  "cGlnLXBpYg==",
  // Full names of the acronyms above, as stems with English variants: an acronym-only list is bypassed
  // by spelling the source out. Not guarded: phrases that appear in our own tool descriptions or
  // in returned fields, since a guard on them would fire on the product's own output.
  "aW5zdHl0dXQgZ2VvbG9naWN6bg==",
  "Z2VvbG9naWNhbCBpbnN0aXR1dGU=",
  "ZGFueWNoIGdlb2xvZ2ljem4=",
  "Z2VvbG9naWNhbCBkYXRhYmFzZQ==",
  "d29kIHBvZHppZW1u",
  "d8OzZCBwb2R6aWVtbg==",
  "Ym9nYWN0dyBtaW5lcmFsbg==",
  // Roads source authority.
  "Z2Rka2lh",
]);

/**
 * Notation and category labels peculiar to a source dataset. Not names, but a fingerprint: quote
 * them back and a reader knows which dataset we read, which is the thing we do not say.
 */
export const NOTATION_TOKENS = decode([
  "Zmx1dmlhbA==",
  "c2Vhd2F0ZXI=",
  "c2NlbmFyaXVzeg==",
  "cTEw",
  "cTEl",
  "cSAx",
  "cTAuMg==",
  "d3lzenVraXdhcmth",
  "cHJhd28gYnVkb3dsYW5l",
  "aW5zcGlyZQ==",
  "d2Zz",
  // Nature source term for a unit of division (stem: it inflects). Two stems, because the genitive
  // plural swaps the final letter for a diacritic one and the ASCII stem stops matching there.
  "d3lkemllbGVu",
  "d3lkemllbGXFhA==",
  // Roads source layer codes: four letters with no meaning outside that dataset.
  "c2tqeg==",
  "c3Vsbg==",
]);

/** Internal column names and prefixes that would describe our storage layout. */
export const INTERNAL_FIELD_TOKENS = decode([
  "ZmFybWxhbmRfbWtv",
  "cGFyY2VsX3JlZg==",
  "YXJlYV9nZW9tX20y",
  "aHNf",
  // Nature source record key.
  "YWRyX2Zvcg==",
  // Roads source attribute names and record key, plus a derived per-parcel column. The record key is
  // listed here too, so narrowing the source stem in the group above cannot silently uncover it.
  "a2F0X3phcnphZHphbmlh",
  "a2xhc2FfZHJvZ2k=",
  "c3plcl9uYXdpZXJ6Y2huaQ==",
  "bF9wYXNvdw==",
  "YmRvdF9pZA==",
  "cGFyY2VsX3JvYWRfYWNjZXNz",
]);

/** Record field names that stay ours; scanned across the whole package. */
export const DEED_FIELD_TOKENS = decode([
  "dmVyc2lvbl9iYXNpcw==",
  "dHJhY2tfY2hvaWNl",
  "c2NoZW1hX3ZlcnNpb24=",
  "bGFuZF9hcmVhX2tpbmQ=",
]);

/** Too short or too common to scan text for, so the deed fixture guard matches them in keys and descriptions only. */
export const DEED_FIXTURE_TOKENS = decode([
  "dHJhY2s=",
  "X3Jhdw==",
  "Y291bnR5IGZpbGU=",
  "Y2l0eSBmaWxl",
]);

export const ALL_GUARD_TOKENS = [
  ...PLATFORM_TOKENS,
  ...SOURCE_TOKENS,
  ...NOTATION_TOKENS,
  ...INTERNAL_FIELD_TOKENS,
  ...DEED_FIELD_TOKENS,
];

/**
 * Markers of the private repository this package is developed in: internal document sections,
 * the monorepo directory, plan paths, deployment host names. Encoded for the same reason as the
 * rest — spelled out here, the list would name our hosts and internal layout in a public file.
 */
export const INTERNAL_MARKERS = decode([
  "Y29udmVudGlvbnMgwqc=",
  "bmllcnVjaG9tb3NjaV9jbGF1ZGU=",
  "cGxhbnMvYWN0aXZl",
  "cGxhbnMvYXJjaGl2ZQ==",
  "Y3g0Mw==",
  "Y2F4MTE=",
]);

const escape = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Most tokens are matched as substrings, so inflected and suffixed forms still trip the guard.
// Short all-letter tokens need a boundary — matched loosely, a three-letter acronym fires on
// ordinary identifiers (one of them is a substring of "transactionId"), and a guard that cries
// wolf is a guard someone eventually deletes.
//
// A leading boundary is enough, and only a leading one is safe. \b will not do: it counts "_" as a
// word character, so \b...\b lets the acronym through as the head of a snake_case field name —
// exactly a thing we guard against. A trailing (?![a-z]) is worse than useless here: under the /i
// flag [a-z] matches uppercase too, so the "C" of a camelCase suffix suppresses the match, and
// camelCase is the dominant identifier shape in this package. So: a preceding letter or digit means
// the hit is incidental and we ignore it; anything that follows is fair game.
//
// If this ever fires on an innocent word — a place name sharing a token's first three letters is
// the likely one — narrow that token or add the specific word as an exception. Do NOT restore a
// trailing (?![a-z]): it looks like the fix and silently reopens every camelCase form.
const asPattern = (t: string): string =>
  t.length <= 3 && /^[a-z]+$/.test(t) ? `(?<![a-z0-9])${escape(t)}` : escape(t);

export const GUARD_PATTERN = new RegExp(
  `(${[...ALL_GUARD_TOKENS, ...INTERNAL_MARKERS].map(asPattern).join("|")})`,
  "i",
);

const [PUBLIC_MAP_HEADER, PUBLIC_MAP_URL] = decode([
  "R2VvcG9ydGFs",
  "aHR0cHM6Ly9tYXB5Lmdlb3BvcnRhbC5nb3YucGwvaW1hcC9JbWdwXzIuaHRtbD9pZGVudGlmeVBhcmNlbD0=",
]) as [string, string];
// The workbook's public map link and literal column header disclose no data provider.
const PUBLIC_MAP_LITERALS = new RegExp(
  `(?<=header:\\s*|\\brow\\[|["']Cenogram["'],\\s*)(["'])${escape(PUBLIC_MAP_HEADER)}\\1(?=\\s*[,\\]])|${escape(PUBLIC_MAP_HEADER)}(?==${escape(PUBLIC_MAP_URL)}<parcel_id>(?:[\\s;"']|$))|${escape(PUBLIC_MAP_URL)}(?=<parcel_id>(?:[\\s;"']|$)|["']\\s*;)`,
  "gi",
);

/** Use the same narrow public-link exception for files and runtime descriptions. */
export const findGuardToken = (text: string): string | null =>
  text.replace(PUBLIC_MAP_LITERALS, "").match(GUARD_PATTERN)?.[0] ?? null;

/**
 * Wire-level switch codes that must not reach a user's text. Not part of the scanned groups: the sources
 * that read them name them by necessity.
 */
const [DEED_SWITCH_MODE, AREA_REPORT_SWITCH_MODE, SWITCH_DELIVERY_TERM, SWITCH_SUFFIX, DEED_SWITCH_ENV] = decode([
  "ZGVlZC1yZWNvcmQtZGlzYWJsZWQ=",
  "YXJlYS1yZXBvcnQtYXBpLWRpc2FibGVk",
  "ZGVsaXZlcnktY29kZQ==",
  "LWRpc2FibGVk",
  "REVFRF9SRUNPUkQ=",
]) as [string, string, string, string, string];
export { DEED_SWITCH_MODE, AREA_REPORT_SWITCH_MODE, SWITCH_DELIVERY_TERM };
/** A user's text for a switched-off layer: none of the switch codes, and not the credit footer either. */
export const SWITCH_LEAK_PATTERN = new RegExp(`${escape(SWITCH_SUFFIX)}|${escape(DEED_SWITCH_ENV)}|API tokens`);
