# Changelog

## Unreleased

## 0.36.0 - 2026-12-30

- Empty parcel searches explain that recorded parcel links may be incomplete: no result does not prove that no sale took place.
- Developer investment and unit replies use the investment's own price-list date when known, and label a fallback date as "last seen". Units are described as "listed"; a listed unit may already be sold or reserved, and an unstated status is shown as "not stated in the price list".
- `list_developer_investments` (beta) includes a cooperative confirmed in the public register among an investment's companies. Earlier stdio package versions leave such entries out.
- Empty flood, heritage, landslide, subsurface, transit and nature results distinguish incomplete checks from missing parcel links or an unknown transaction. Confirmed empty results keep their wording; server guidance explains that an empty answer may mean not checked yet.
- The planning layer reports when some linked parcels have not yet been checked against the general plan.
- Transaction rows include municipality and unit function in compact and full output, including spatial searches. Full rows retain county and voivodeship when the street or building number is missing; shared values appear under "All displayed rows:".
- Spreadsheet guidance runs only when a spreadsheet or file is requested. It includes municipality, unit function, price per m², voivodeship, joined address, public parcel-map links, formatting and source details. It translates values and price-basis notes into Polish, flags prices covering another unit, keeps approximate numeric cells numeric with a note, leaves non-comparable prices per m² empty, and discloses narrowed or incomplete results. Deed signatures remain available through the web export with a paid plan.
- `get_permits_in_area` lists more cases and marks locations taken from an application or inferred. With no parcels in the circle, it says "no data" only when no case matched either and no category filter is set, for the requested dates and works type.
- `search_transactions` opens with guidance for questions about sale prices of flats, houses, plots, offices and halls in Poland.
- The building-type description names the correct classification, KŚT instead of PKOB; accepted values and behaviour are unchanged.
- The properties layer renames the columns "Pow. gruntu z aktu" and "Jednostka wg pliku" to "Pow. gruntu" and "Jednostka".
- Transaction searches mark coordinates placed from the deed address when no parcel outline is available: "point from the deed address". Other point origins carry no tag; earlier stdio versions omit this note.

## 0.35.0 - 2026-12-15

- Land sold whole together with a share in another property (typically an access road): price per m² can now divide the price of the wholly owned property stated in the deed instead of the price of the whole deed. `search_transactions`, `search_by_area` and `search_by_polygon` tag such a row `[from this property's price in the deed: …]`, also on land under 100 zł/m², where the zł/ha figure now divides the same amount as zł/m². The legend under compact rows says that a price/m² with no note naming a part of the price divides the whole deed price; `Price` stays the price of the whole deed. Some rows of such deeds now show no price/m², and land price/m² medians can differ from earlier answers. The values come from the API.
- Layer `properties` of `get_transaction_layer` follows version 2.3 of the deed sheet: on unbuilt land where one property is sold whole beside shares in other land, "Cena za m² [zł/m²]" now prices that property alone over its own area stated in the deed, not the whole deed over the area of all properties; the column legend describes the amount it divides. The cell is empty when two properties are sold whole.
- A parcel the API inferred, not taken from the deed, is marked in `search_transactions`, `search_by_area`, `search_by_polygon` and in the transaction history of `get_parcel_report`. The API reports the origin in `parcel_source`; `parcel_id` then carries `[parcel inferred, not from the deed; verify]`, and in full rows the land use and plan designation of that parcel carry `[from another deed on this parcel; verify]` (they may come from other deeds on the parcel). When such a row has no unit area, its parcel area is tagged as the inferred parcel's. Parcels from the deed or the RCN record (`rcn`, `rcn_note`) are not tagged, and neither is an answer from an API without the field. The legend under compact rows now reads "computed, approximated or inferred value", and the `search_transactions` description names the tag.
- Known limitation: a stdio install of an earlier package version prints `parcel_id` of such a row without the note, until it is updated to the version that carries this change. Check `parcel_source` in the API reply when you need the origin from an older client.
- The server instructions describe the beta tools in three shorter lines instead of four (yield and price spread share one line). Tool names, area limits and the flood caveat are unchanged; the metric details stay in the tool descriptions.
- All-time median price per m² (for example in `compare_locations`) no longer counts deeds without a transaction date or dated in the future, so it can differ from earlier answers; transaction totals still include them. The change comes from the API. The dates printed with that median in `search_transactions` are now those of the first and last deed behind it, and `compare_locations` adds a `median over` line where they differ from the date range column; with an older API the dates of all matching deeds are printed.
- HTTP transport: the body of the 401 for a rejected API key now says what to fix when the mistake is recognizable (a placeholder left in, quotes around the key, `Bearer` written twice, `cngrm_` not in lowercase). The server log notes the kind of mistake and the token length, never the token. Status codes, the `error` field and the `WWW-Authenticate` header are unchanged.
- Building numbers carry no flat or apartment part any more: the API returns and suggests the building number alone, and `buildingNumber` is compared in that form. `search_transactions` and `list_parcels_in_area` print the suggested numbers as the API sends them.
- `list_developer_investments` (beta) now prints, per investment, the change of the median asking price over 30 and 90 days (with the two days it compares, the prices at both ends and a plain reason when a window is not available), the first day the investment appears in a price list in our history (or the day it was registered when there is no history yet), and its unit mix by floor area (units per bucket with the median price per m² and unit price, and how many floor areas are stated, derived or unknown). The area summary adds the median of those changes. One line under the table says the change is the change of the median offer, not a price cut on the same flats. Older API versions that send none of these fields print as before.
- `list_developer_investments` (beta), values: ancillary rooms listed as flats (storage rooms and parking spaces) no longer count as units, and implausible prices (ancillary rooms, typos) no longer distort the ranges and medians. The area summary's unit areas now also include derived floor areas, not only stated ones. `first_seen` is now the first day in a price list in our history, not the day the investment was registered.
- `list_developer_investments` with `units=true`: a unit that left the price list and came back now shows its `unit_id` even when its price never moved, so its history can be read.
- `get_price_spread` (beta) takes `marketType: primary` for a drawn area: asking prices of primary-market listings against registered primary-market deeds of the same window. Secondary stays the default, `all` is still refused for an area and `get_rental_yield` stays secondary only. The answer names the segment it covers.
- `list_developer_investments` (beta) reads the units of ONE investment on demand: `investmentId` + `units=true` returns a page of the units on offer, one line each (number, address, area and where it comes from, rooms, floor, asking price and price per m², change since the first price in our data and the number of changes; units left out of the area medians are marked), paged with the new `page` parameter (`limit` 1-100, default 50; the investment list keeps its limit of 50). `investmentId` + the new `unitId` (from the unit list) returns the full asking-price history of one unit. No area is needed on these paths; an area passed with them is ignored and the answer says so. A page of units costs 10 API tokens, a unit history 2. The answer for an area now ends with a line telling how to reach the units of one investment from its `investment_id`. Asking prices only: a unit is never matched to a registered deed.
- `list_developer_investments`: `limit` accepts up to 100 in the schema, but without `units=true` anything above 50 is refused with a message that names the fix. Combinations that cannot work (`units` or `unitId` without `investmentId`, both together, `cursor` with units, `page` without `units`) are refused before any call, each with an example.
- New beta tool `get_primary_market_in_area` (off unless the optional tools are enabled): registered primary-market sales deeds of residential units within a radius of a point (`lat`, `lng`, `radiusKm` 0.1-3, `months` 3-24), set against the previous window of the same length and grouped by parcel into projects, with a median price per m² when enough deeds carry a price. Counts are deeds, not units sold and not unsold supply; deeds the register left unmarked are counted separately. The answer names the newest deed date per county and says when the area is unavailable for maintenance.
- `list_parcels_in_area`, light list: pagination behaviour changed. A `limit` above 300 now gives 300 parcels per page instead of up to 1000 in one answer; the answer says the limit was capped, and the rest is read page by page with `cursor`. Each page is billed as its own call, so reading 1000 parcels now takes four calls instead of one. The schema still accepts up to 1000, so such calls keep working. Outline calls are unchanged.
- `search_transactions` with `parcelId`: an empty answer (rows, `summaryOnly` or `groupBy`) now says that the filter matches only the deed's main parcel, so it does not show that no sale took place.

## 0.34.0 - 2026-12-06

- Tool descriptions no longer quote percentages of records with missing values (`buildingType`, `transactionType`, `search_transactions`, `get_market_overview`). The guidance on `unknown` filters is unchanged.

## 0.33.0 - 2026-12-06

- `get_area_report` declares `readOnlyHint: false` because a new area starts a report computation in the background; clients may ask for approval before the call, depending on their settings.
- `marketType` of `search_transactions`, `search_by_area`, `search_by_polygon` and `compare_locations` accepts `unknown`: only deeds with no market type recorded (a single value, like `unitFunction`; the parameter is still not a list). Setting `primary` or `secondary` still drops such deeds, and the descriptions now say which kinds of records they are and tell the agent to set the filter only when the user asks for one market, to repeat the search without it when results look low and to report how many records have no market type. The percentage is gone from the descriptions. A `marketType` value outside the list is refused with an input error instead of silently dropping the filter.
- `rooms` description: `'unknown'` stands for deeds with no room count or a count of 0. Numeric `rooms` values are unchanged.

- Price/m² in `search_transactions`, `search_by_area`, `search_by_polygon` and the transaction history of `get_parcel_report` says which part of the deed price it divides. `Price` stays the price of the whole deed; when the figure divides the price of the unit or of its property alone, the row says so (`[from this unit's price in the deed: …]`, `[from this property's price in the deed: …]`). A deed whose price also covers another unit and does not split it shows "Price/m²: not computed, the deed price also covers another unit; do not divide it by the area" instead of a figure. A price/m² of the whole deed price carries no tag, and an answer from an API that sends no basis reads as before. The "likely one deed" warning no longer calls price/m² not comparable on a row that divides its own part of the price. The `search_transactions` description says the same.
- `get_price_statistics`, `get_market_overview`, `get_price_distribution`, `compare_locations` and `search_transactions` (with `search_by_area`: the `summaryOnly` reply and the summary under a row list) say how many transactions a figure stands on. Medians carry their sample size (`n=…`, or the Transactions column) and `small sample` when the API flags it; the histogram gets a `Sample: n=…` line and one flag for the whole sample; the market overview prints `n` next to its price figures, without a flag. A missing median keeps its `n`.
- The same replies print the newest transaction date behind the figures as `Transaction data as of: YYYY-MM-DD`, or `Newest transaction counted: …` when you set `dateTo`. In `compare_locations` and `search_transactions` the date covers every matching deed, not only those in the median, and says `(newest matching deed)`. With an older API, a note whose field is not sent is left out.
- The server instructions now list the deed types left out of market price aggregates correctly (`non_auction`, `subsidized`, `public_purpose`, `foreclosure`); `auction` sales are counted.
- `search_transactions` (polygon mode) and `search_by_polygon` ask the API for the requested `page` instead of requesting rows 1..page×size and slicing them, and never send a `limit` above 100 (a larger `limit` of `search_by_polygon` is sent as 100; the tool schema is unchanged). Row numbers stay absolute across pages. Page 2 or later against an API that does not confirm the page answers "Paging temporarily unavailable" instead of printing page 1 rows as that page.
- A page past the last one names the exact total next to the last page number (`Page 4 is past the last page (3; total 130).`), in every paged search tool; an estimated total is still not printed there.
- `list_developer_investments`: when entries on a page print no name, brand or company, the answer adds a line after the list: "Developer not identified in N of M entries on this page (X of Y units)", with the instruction to count them and not to infer the developer from the street. An entry that prints a name, a brand or a company is not counted; a page without such entries gets no line. The tool description carries the same instruction. The `investmentId` sentence is dropped from the tool description (the parameter description keeps it).
- `list_developer_investments`: an entry whose investment has a page on cenogram.pl carries a `page: <address>` cell after the address (`https://cenogram.pl/deweloperzy/<place>/<investment>`). An answer from an older API version, an entry without a page and any address of another shape print no such cell. The tool description lists the page link among the fields.
- `get_parcel_report`: the section state texts and the tool description no longer say "billed" or "refunded" per state (`covered_no_data`, `no_plan`, `not_covered`, `not_computed`). What is charged or refunded depends on the whole report, so the billing line at the end of the report is the one place that states it.
- A non-empty permit list (the `permits` layer of `get_transaction_layer` and the permits section of `get_parcel_report`) now ends with a scope note: permits are held once a decision has been issued, notifications only where accepted without objection, and pending cases and decision outcomes are not part of the data, so the list does not show that nothing more was planned. Empty-result texts are unchanged.
- `compare_locations` prints a note under the table when at least one district has deeds: without `dateFrom` the medians cover the full recorded history, not current prices (with only `dateTo`, all deeds up to that day); with `dateFrom` there is no note. The tool description says the same. The default window is unchanged.
- `get_price_statistics` and `get_offer_market` descriptions say which lookups are fast and which are computed on request: `period` is fast, own `dateFrom`/`dateTo` take a few seconds for all of Poland whatever `location` or `teryt` is given; `get_offer_market` by code is fast, a specific `areaBucket` or an area takes a few seconds.
- A `location` or `district` with leading or trailing spaces is trimmed before the request, so " Mokotów " reads as "Mokotów"; a whitespace-only one beside another locator is no longer sent to the API. Other parameters are sent as given.
- `get_transaction_layer` accepts `layer="building"` as an alias of the `buildings` layer; the listed enum is unchanged.
- `transactionType` accepts a single string (for example `"free_market"`) and reads it as a one-item list; the listed schema stays an array.
- `get_price_spread`, `get_rental_yield` and `get_offer_market` refuse a circle (`latitude` + `longitude` + `radiusKm`) over 10 km² before any request is made, with an input error that names the limit: "The circle covers more than 10 km² (radiusKm up to 1.784). Use a smaller radius." Nothing is charged for a refused call.
- An explicitly blank `location` (empty or whitespace only) is now an input error ("location is blank. Pass a place name … or a TERYT code in teryt, or leave location out.") instead of a call that runs unscoped. It applies when nothing else in the call narrows the area: `teryt`, a point, `polygon`, `bbox`, a circle, `parcelId` or `street`, where the tool has them. `teryt` wins over a blank `location`; an omitted `location` works as before. Covers `search_transactions`, `get_price_statistics`, `get_price_distribution`, `get_demographics`, `get_infrastructure_signals`, `get_flood_risk`, `get_rental_yield`, `get_price_spread`, `get_offer_market`, `list_developer_investments` and `list_parcels_in_area`.
- `search_transactions`: the `location` description is shorter and now matches the server instructions (a city name or a name `list_locations` flags `rcn_district`; a guessed name returns no rows). The `parcelId` description says that `-` may replace `/` in the id.
- `format="full"` prints the transaction date as YYYY-MM-DD, as `format="compact"` does; a missing date reads "not recorded".
- `search_transactions` no longer appends the API's localized "Server note" under the address suggestions of an empty page; it repeated the English sentence above it.
- An empty `buildings` layer answer now ends with a short follow-up note.
- A plan designation that has a description but no label is printed as "no designation: <description>" in the zoning lines of `get_parcel_report`, instead of the bare description.
- The reply to an unmatched `resolve_parcel` name lists the two causes without ranking them by likelihood; the coverage statement that follows is unchanged.
- A body that is empty, HTML or not JSON behind a 200 from the API now produces one readable error, "Unexpected response from the Cenogram API (…). Try again shortly.", instead of a raw parser exception. The fault is still reported to the operator. Covers `get_flood_risk`, `get_offer_market`, `search_transactions`, `search_by_polygon`, `get_price_statistics`, `list_locations` and the other calls that read a JSON body.
- A `location` that is no RCN district name now gets the closest TERYT matches in `get_price_statistics` and in an empty `search_transactions` answer (rows, `summaryOnly` and `groupBy="year"`): a short "is not an RCN district name" line, up to five candidates with their codes to pass as `teryt`, and a `list_locations(search=...)` pointer when more exist. A known district with no samples gets no list, and nothing is re-run with a guessed place.
- Invisible format and control characters (zero-width characters, bidi overrides, line breaks) are removed from echoed input and from fields the tools return, so a name cannot hide text or add lines to an answer. A multi-line error message from the API is folded into one line.
- Layer `properties` of `get_transaction_layer`, a record whose deed data is not loaded: "Uwagi" now carries the price and VAT entries the spreadsheet export gives such a row ("cena transakcji 0 w RCN" for a price of 0, "VAT transakcji w pliku: …" with the rate or amount). The `maxChars` ceiling also covers this branch: when the answer would pass it, the one-line search-row table is left out with a note and the Transakcje row stays whole.

- Layer `properties` of `get_transaction_layer` follows version 2.2 of the deed sheet ("Szablon 2.2"). Transakcje: "ID transakcji" and "Nr transakcji" come right after the deed date and "Uwagi" is the last column; "Typ główny" and "Szczegóły aktu" are gone. The deed states that change what a row holds are the first entries of "Uwagi": "podział na nieruchomości niepewny" (kept also when the answer is cut) and "szczegóły aktu nie zostały wczytane, dane z wyszukiwarki"; a not loaded record starts with "Deed record of transaction …: not loaded.". The area entry reads "pow. gruntu podana w ha, przyjęta jako m²".
- Layer `properties`, column map: the one-object columns ("Działka: użytek", "Działka: MPZP", "Budynek: typ", "Lokal: funkcja", ancillary area, rooms, floor) are described as the distinct values of the distinct objects in row order, joined with "; ", objects without a value skipped, instead of "zmienne (N)".
- The spreadsheet recipe of `search_transactions` follows version 2.2 of the template: "Typy nieruchomości" (the row's type, empty when it carries a `[...]` tag) stands after "Kupujący" in place of "Typ główny"; the below-5000 rule reads "if 0 < Price < 5000".

- Layer `properties` of `get_transaction_layer` follows version 2.1 of the deed sheet. Transakcje: new "Typ główny", "Pow. podstawy ceny za m² [m²]", "Województwo" and "Obręb"; "Stan danych" and "Podział na nieruchomości" are one column "Szczegóły aktu" ("wczytane", "wczytane, podział niepewny", "niewczytane"); "Transakcje z tą samą datą i sygnaturą" is now "Liczba transakcji w tym akcie"; with one property, "Ceny nieruchomości brutto [zł]" and "Pow. gruntu z aktu [m²]" are a number with a dot. For a transaction with several objects, the object columns give the value common to all of them, or "zmienne (N)" when they differ. Obiekty: new "Do sumowania" ("tak" at the first row of an object, "nie" at a repeat under another property) and a `precinct_name` helper column on parcel rows, shown only when a row has a name. A parcel repeated under one registry id is counted as one object. A land area stated in hectares that the data show to be in m² is read as m², with a note in "Uwagi".
- Layer `properties`, "Cena za m² [zł/m²]": now also filled for an apartment sold together with shares in land (also when the share holds the apartment's building) and for undeveloped land sold as shares (divided by the land area stated in the deed). Still empty for several apartments, an apartment share other than 1/1, developed land, a price of 0 and a missing area.
- Layer `properties`, "Uwagi": new entries for a price below 5 000 zł ("cena poniżej 5 000 zł, do sprawdzenia w akcie", only for an apartment, a building or developed land), a transaction price that differs from the sum of the property prices, and missing VAT data on the primary market. A property price of 0 is noted only beside a positive property price; the price-0 entries now read "cena transakcji 0 w RCN" and "cena części nieruchomości 0 w RCN, kwota w cenie transakcji".
- The spreadsheet recipe of `search_transactions` follows version 2.1 of the template: the columns come in the new order, "Typ główny" replaces "Typy nieruchomości" (same reading, empty when the row type carries a `[...]` tag), and "Uwagi" is the last column. It fills the entries a result row allows: "cena poniżej 5 000 zł, do sprawdzenia w akcie" (apartment, building or developed land priced above 0 and below 5000, the type read without its `[...]` tag) and, with `format="full"`, "brak danych o VAT (rynek pierwotny)". The check of the price against the sum of the property prices needs data a result row does not print, so it is not made. The note about two records of one deed is no longer a cell of the sheet. The new columns of the template (voivodeship, precinct name, price-per-m² area, deed details) are left out of the recipe.
- The `floor` filter description now says that RCN floor numbering differs by county: the ground floor is 1 in most counties and 0 in some, negative values are basements.

## 0.32.0

- The `search_transactions` description now carries a spreadsheet recipe, applied unless the user asks for other columns: the columns of the Cenogram spreadsheet template (version 2.0, Transakcje sheet) that a search row can fill, with their headers copied exactly and in the template's order, each named with the row field it is read from. One spreadsheet row per result row: rows are never merged or summed, also when a note says they are likely one deed, so "Typy nieruchomości", "Suma pow. działek [m²]" and "Suma pow. lokali [m²]" describe that record, not the whole deed. The "Cenogram" column holds the row's permalink. A field that is missing from the result or not recorded leaves an empty cell instead of a guessed value.
- Template columns that a search row cannot fill with the template's meaning are left out of the recipe, for example the price per m², VAT and net price, the template's transaction id (the row id is a different identifier) and the separate town, street and building number columns (the row prints one joined address), as well as columns a row does not print at all. Seller, buyer, ownership right, county, land use, rooms and floor are filled only with `format="full"`.
- The server instructions are shorter and point to the recipe in one line, so the whole text stays within the 4096 characters that some clients read.
- Layer `properties` of `get_transaction_layer`: the deed tables now follow version 2.0 of the XLSX deed sheet. The Transakcje table gains "Cena za m² [zł/m²]" (the gross price divided by the area of the one apartment, or by the plots of a land-only deal; empty for several properties or apartments, a share other than 1/1, developed land, a price of 0 and a missing area) and one "Uwagi" column that replaces the two separate price and area notes. The two area columns "Działka: powierzchnia [m²]" and "Lokal: powierzchnia [m²]" are gone; the sums of areas remain. The "Działka: MPZP" and "Przeznaczenie MPZP" cells show readable zoning labels instead of camelCase codes or bare symbols. The link columns are still left out; the per-deed link comes from the permalink recipe in the search tool descriptions.
- The layer stays unavailable while `DEED_RECORD_MCP` is `off`.

## 0.31.0

- Descriptions and server instructions now say 9M+ transactions.
- `dateFrom` and `dateTo` of `search_transactions`, `search_by_area`, `search_by_polygon` and `compare_locations` are now checked as input: a value that is not in the YYYY-MM-DD shape (for example `2025-2-3`, `20250101` or an empty string) is rejected with "dateFrom must be YYYY-MM-DD" instead of getting the warning added in 0.30.1. A value in the right shape that is not a real date, such as month 13, comes back as the API's own message about the date.
- `get_rental_yield` and `get_price_spread` asked for a gmina answer for its county and now say so in the heading, for example "Gross rental yield — ełcki (county 2805; Ełk is a gmina, answered at county level)". The line for a place with no offers gives the level and the code, for example "No asking-offer data for county ełcki (2805)".
- An incomplete answer from the API to those two tools now reads "Unexpected response from the Cenogram API (missing quality). Try again shortly." instead of an internal error text, and no longer prints "undefined" in the heading.
- A failed `location` is reported on one line, so a name with line breaks cannot add lines to the message. A name containing `$&`, `$'` or `$$` is shown as typed in the `list_locations(search=...)` suggestion.
- When the API lists candidates for a place but its sentence is missing or too long to relay, the answer now opens with "Location not found." (or "Invalid request: ambiguous location.") and keeps the list. A list of five candidates ends with "More matches may exist: list_locations(search=...)".

## 0.30.1

- `dateFrom` or `dateTo` in a shape other than YYYY-MM-DD (for example `2025-2-3` or `20250101`) now gets a warning in the answer of `search_transactions`, `search_by_area`, `search_by_polygon` and `compare_locations`, saying the value was not applied as a filter. The input and the schema are unchanged.
- Input values quoted in any message, warning or echo of a tool (invalid codes, unrecognised designations, location and district names, search texts) are reduced to a single line without angle brackets, so a value with line breaks cannot add lines to an answer.
- Error responses whose body is JSON `null` now produce the normal error instead of a client crash.

## 0.30.0

- New layer `properties` of `get_transaction_layer`: every property of one transaction with its share and price, and the objects of each property (parcels, buildings, units), as three text tables under the column names of the XLSX deed sheet (Transakcje, Nieruchomości, Obiekty). The answer also names the sheet columns the tables do not carry and where to take them from, says how the property count is known, and marks hidden cells and missing data apart from empty ones. It carries no deed signature.
- The layer costs 4 tokens like the other layers; the call is refunded when the transaction's deed data is not loaded or the id is unknown. A long answer is cut at a row boundary and says how many rows are shown.
- The layer can be unavailable for a time or for an account: the tool then answers with a plain message and an error flag, and nothing is charged. Setting `DEED_RECORD_MCP=off` in the server's environment removes the layer from the tool's schema and description.
- A polygon search that hits the API time limit now returns the API's explanation and suggested next step instead of a generic "unavailable" text, when the API marks the response as a timeout. The API reports this as HTTP 503 with `reason: "timeout"`; a 504 with the same marker (older API versions) is handled the same way. A 503 or 504 without that marker keeps its previous text. Other errors are unchanged.
- Polygon search for developed land (propertyType 3) on large areas now answers faster; for such areas the area membership is approximate, so a few sales near the edge can be left out.

## 0.29.0

- New beta tool `get_offer_market` (off unless the optional tools are enabled): asking prices of apartments from listings active today, sale and monthly rent, as p10-p90 ladders per m² and in total, by location/teryt or by area (polygon or circle). Input errors (band from the other set, area with location/teryt) are refused before any paid call.

## 0.28.4

- Empty-result hints of `search_transactions` and `list_parcels_in_area` list plain building numbers only: an entry with an apartment part (` lok. 5`, ` m. 12`) is left out of the hint. Compound building numbers such as `38/40A` are unchanged, and every listed number is a ready next call.
- Entries with an apartment part in any common written form (e.g. `10 lok. A1`, `6 lokal 7`, a lone `m`) are left out too; street words such as `12 Mazowiecka` stay. `list_parcels_in_area` hints also skip blank or non-text entries.
- `unit_number` in comparables is deprecated and always null; `has_unit_number` now means the unit has a unit identifier on record. `list_parcels_in_area` hints quote each street and number safely.

## 0.28.3

### Changed: longer wait for read requests

- Read requests now wait 15 s instead of 10 s before giving up. A query the server cuts off as too long now returns the server's message with a hint to narrow the scope, instead of "operation was aborted".

## 0.28.2

- The note about transactions without a recorded date reads correctly for a single one ("1 more transaction matches ... but has no recorded date") and ignores a malformed count instead of printing it.
- The "No location named ..." sentence prints the asked name and the suggested names on one line, with quotes escaped, so a pasted name cannot add lines to the answer.
- A request that outlives the client's time limit returns "The Cenogram API did not answer within N s. Narrow the query (add a location, teryt or date range) and retry." instead of a bare abort error.
- A date filter with a day that does not exist in the calendar (for example `2025-02-30`, or `2025-02-29` in a non-leap year) is answered with an `Invalid request:` message instead of a server error.

## 0.28.1

- No change to the default tool set: this release only touches beta tools that are off unless enabled.

## 0.28.0

### Changed: `get_price_distribution` takes an area

- `location` and `teryt` now filter the histogram instead of being ignored. `location` takes a county or city name, a Warszawa district or a gmina name (a delegatura name resolves to its county); `teryt` takes up to 10 comma-separated codes, voivodeship to precinct. When both are given, `teryt` wins and the reply says so.
- The `Scope:` line names the area. A call without `location` and `teryt` returns the same text as before.
- An unknown or shared name returns the usual hint with `list_locations(search=...)` and ready `get_price_distribution(teryt=...)` calls.

## 0.27.0

### Answers state their assumptions and period

Additive: lines are appended after the existing text, before the cost footer. The `Found ` / `No ` openings, default date windows, prices and the tool list are unchanged.

- Empty `search_transactions` answers add `Defaults applied: transactionType=all, dates=all` when no transaction type or dates were given, next to the existing `Filters used:` line.
- Polygon mode of `search_transactions` prints a `Period:` line; `get_price_distribution` prints `Scope:` with the filters and the period.
- `get_transaction_layer` prints `Layer: <layer>, transaction_id: <id>` on every answer, including layers that report "covered, no data".
- Empty `list_coverage`, `resolve_parcel` and `list_parcels_in_area` answers print `Search:` or `Looked up:` with what was asked.
- `compare_locations` echoes its filters when every district has zero deeds; the echo is the last line before the cost footer, after any mpzpDesignation warning.
- `estimate_value` and `estimate_land_value` print `Assumptions:` with the segment and inputs actually used.
- Test coverage: every tool must declare a non-empty `title` besides the three hints.

## 0.26.0

### Fewer tools: two single-layer parcel tools folded into report presets

- `get_parcel_report(parcelId, preset)` accepts two new values: `mpzp` (the local plans that cover the parcel) and `land_class` (land-use categories and soil grades). Each costs 4 API tokens, or 1 when the section was checked and nothing was found; `full` and `zoning` are unchanged.
- `get_parcel_mpzp` and `get_parcel_land_class` are no longer in `tools/list`. They are still callable by name and return the same result at the same price, so existing scripts and agents keep working. The new presets cost the same 4 tokens on a positive answer but only 1 on a checked negative (`no_plan`, or no land-class data); the two standalone tools still charge 4 for a negative.
- Tool count in `tools/list` by default: 17 to 15.
- Output of the presets: `preset=mpzp` does not print the "Next step: ... preset=zoning" line when the plan state is `unknown` (the standalone tool took it from the server; the suggestion now lives in the tool description). `preset=land_class` additionally prints whether a protected soil grade (I-III) is present, whether the parcel lies inside a city boundary, the note that categories and grades are listed as sets without areas, and the legal-state date; the full report keeps its compact one-line section.
- Server instructions and tool descriptions point to the presets.

## 0.25.0

### Fewer tools: twin tools folded into modes

- `search_transactions` also searches by radius (`latitude` + `longitude` + `radiusKm`, 0.1-50, default 2) and inside a GeoJSON `polygon`, replacing `search_by_area` and `search_by_polygon`. The modes exclude each other (place, point, polygon); a mix is rejected before any request is made and costs nothing.
- Point mode: no `location`, `teryt`, `street`, `buildingNumber` or `parcelId`; `sort` other than `date` is rejected (a wide radius sorted by another field is too slow); `page` and `limit` must be whole numbers.
- Polygon mode: `location` (district) and `street` are allowed; `teryt`, `parcelId`, `buildingNumber`, `summaryOnly`, `groupBy`, the risk filters and any explicit `sort` or `order` are rejected (rows are always newest first). Rows use the same layout as every other search; the answer has no summary and says so, and it states when more rows exist than shown. Up to 500 vertices, as before.
- Both new modes show 10 rows per page unless `limit` says otherwise (the old tools showed 20 per page for a radius and 100 for a polygon).
- `sort` and `order` of `search_transactions` no longer carry a `default` in the schema listed by `tools/list`; the effective values are unchanged (`date`, `desc`) and the description says so.
- `resolve_parcel(prefix, limit?)` lists parcels by cadastral id prefix (at least 3 characters, `limit` 1-10), replacing `search_parcels`. A full page is flagged as possibly truncated. An empty answer still does not mean the parcel does not exist.
- New beta `list_coverage` replaces the three `list_*_locations` catalogs.
- The six old names stay callable with unchanged answers and prices but are no longer listed in `tools/list` (17 tools by default). Server instructions and follow-up tips use the new names.

## 0.24.0

### New tool: `get_transaction_layer`

- `get_transaction_layer(transactionId, layer)` returns one data layer for one transaction. `layer` is one of `buildings`, `flood`, `heritage`, `landslide`, `subsurface`, `roads`, `surroundings`, `transit`, `permits`, `planning`, `farmland`, `nature`. One layer per call, at the price of that layer.
- The 12 per-layer tools (`get_building_breakdown`, `get_transaction_flood`, `get_transaction_heritage`, `get_transaction_landslide`, `get_transaction_subsurface`, `get_transaction_roads`, `get_transaction_surroundings`, `get_transaction_transit`, `get_transaction_permits`, `get_transaction_planning`, `get_transaction_farmland`, `get_transaction_nature`) are no longer in `tools/list`. They are still callable by name and return the same result at the same price, so existing scripts and agents keep working.
- Only difference: the validation error for a malformed transaction id now names `get_transaction_layer`.
- Follow-up tips in search answers point to `get_transaction_layer`.

### `get_price_statistics`: `teryt`

- New optional `teryt`: a 4-digit county code or a 6-digit Warszawa district code. A municipality (gmina) code is rejected with an error that asks for the county code; an unknown code is reported as not found; a known county with no sales in the period returns an empty result.
- Use `list_locations(search=...)` to find the code.

### Annotations

- `openWorldHint: true` on `resolve_parcel`, `get_parcel_report`, `get_parcel_land_class` and `get_parcel_mpzp`: they can look a parcel up in an external source when it is not yet known.

## 0.23.0

### Token diet: shorter answers, same contract

- Tool descriptions and the server instructions are shorter (instructions now under 4096 characters), so the fixed cost of listing the tools drops. Names, parameters, enums and defaults are unchanged.
- `search_transactions`, `search_by_area` and `search_by_polygon`: values shared by every displayed row (transaction type, property type, `market: not classified`, district) are printed once in an `All displayed rows:` header; exceptions and the inferred / reclassified markers stay on the row. Coordinates in a row are short (`54.5254,18.5425`); the permalink is built from them as before.
- Transaction detail tips are merged: when two or more follow-up tools apply (`get_building_breakdown`, `get_transaction_*`), they come on one line.
- Credit footer is shorter: `API tokens: N left (cost N)`. Refund and low-balance warnings are unchanged.
- `list_locations`: the follow-up calls shared by all matches are printed once; a match that needs a different call (cadastral precinct, RCN name without a code) keeps its own hint.
- `list_parcels_in_area`: one line per parcel (`id | lat,lng | address | district`). Address-origin tags `[s]` (approximate street), `[ap]` (number from an address point) and `[d]` (number from the deed) stay on the record; the legend is printed once at the bottom.
- `get_parcel_report` no longer prints the REST self-description of the endpoint, and the geometry and planning caveats are one sentence each (the planning note still says the plans do not decide what may be built).
- `get_infrastructure_signals`: at most 5 recent notices, titles up to 90 characters, with a `+N more notices not shown` line when there are more.
- Answer text only: no change to tool names, parameters, enums, defaults or response shape.

### `search_transactions`: street + buildingNumber on one address

- With both `street` and `buildingNumber`, the street and the number must sit on the same address of the deed (unit, parcel or building). The street then ignores case and diacritics; a leading `ul.`, `al.`, `pl.`, `os.` is ignored in every search.
- Address-point matching may add a deed on a parcel that contains an address point with that street and number. Its row is marked: matched through an address point on the parcel, the requested address is not on the deed record.
- An empty page may list nearby numbers on that street that do have transactions in the same area, each as a ready next call. Text taken from the API is shown on a single line.
- The `street` and `buildingNumber` descriptions are shorter and promise suggestions only as a best effort.
- No change to tool names or parameters; against an API that does not send the new fields the answers are unchanged.

### New tool: `get_parcel_mpzp`

- `get_parcel_mpzp` returns the local spatial development plans (MPZP) that cover one parcel: title, resolution number and date, legal status, share of the parcel, and links to the resolution and the drawing. Where the municipality publishes designations, they come back in its own wording.
- It answers `in_plan`, `no_plan`, `unknown` or `not_computed`. `no_plan` holds only for the date given and only where the plan set we hold for the municipality is complete; `unknown` is never a claim that no plan exists.
- It is not the general plan (POG): that stays in the `planning` layer of `get_parcel_report` and in `get_transaction_planning`.
- `get_parcel_report` gains a matching local-plan section. Costs 4 API tokens, refunded on `unknown` and `not_computed`; the report price is unchanged.

### Planning report: `preset="zoning"`

- `get_parcel_report` takes an optional `preset`: `full` (the default, unchanged) or `zoning`. `zoning` returns the parcel core plus only the local plan (MPZP), the general plan (POG) and the nearby-designation signal, with a note on which of the three is binding. Costs 11 API tokens instead of 45, billed by outcome like the full report.
- When `get_parcel_mpzp` answers `unknown`, it points to `get_parcel_report(preset="zoning")` for that context. The general plan (POG) and the nearby-deeds signal do not on their own establish what may be built on the parcel; a local plan (MPZP) is binding within its boundaries.
- `get_parcel_mpzp` and the local-plan section of the report say how much of the parcel the in-force plans cover when that is only part of it; such a parcel stays `in_plan`.

## 0.22.2

### Address parts stay on one line

- A line break, carriage return or tab inside an address part (for example a building number list split across two lines in the source data) no longer breaks the row. Any run of whitespace collapses to a single space, so `30, 32,` + line break + `34, 36` reads as `30, 32, 34, 36`.
- Applies to the transaction row in both formats (`compact` and `format="full"`), to the `Address:` line in `list_parcels_in_area` and to the permit address.
- Values you are meant to copy into the next call (suggested `street` / `buildingNumber` filters, the street catalog) are left exactly as stored, because the API matches them verbatim.
- Answer text only: no change to tool names, parameters or response shape.

## 0.22.1

### Compact rows show the date as YYYY-MM-DD

- `search_transactions` and `search_by_area` printed the date of a compact row as a full timestamp (`2026-08-12T00:00:00.000Z`). It is now `2026-08-12`, the same as in `search_by_polygon`.
- `format="full"` is unchanged.

## 0.22.0

### Yearly series: `groupBy: "year"` on `search_transactions` and `search_by_area`

- New optional `groupBy: "year"` parameter returns the yearly series of median price per m² and the number of deeds in one call, with the same filters as the regular search.
- Years without registered deeds are listed explicitly; a year cut by the requested range (including the current year) is marked as partial.
- Without `groupBy` the response is unchanged.

## 0.21.0

### Compact rows by default in the search tools

- **Changed default output:** `search_transactions`, `search_by_area` and `search_by_polygon` now return one compact line per transaction instead of the full multi-field row. A client that expects the full row passes `format="full"`.
- A compact row keeps the date, property type, market, price, area, price per m², address, coordinates, parcel id, transaction id, markers for computed or approximated values, hazard flags, the shared-deed warning and the ownership share.
- A compact row drops the county and voivodeship, plan designation, building details, deed fields, rooms and floor.
- New optional `format` parameter: `compact` (default) or `full`. `format="full"` returns the full row exactly as before.
- A compact answer ends with a one-line legend for the bracketed markers. The header, paging, summary and notes are the same in both formats.
- With `summaryOnly=true` (`search_transactions`, `search_by_area`) there are no rows and `format` has no effect.

## 0.20.0

### `search_transactions` says when a date filter dropped undated rows

- Some transactions have no recorded date, so `dateFrom` / `dateTo` silently exclude them. When that happens,
  the answer now ends with `Note: <N> more transactions match the other filters but have no recorded date, so the date filter excludes them.`
  The count shows as `≥` followed by the number when it hit the counting limit.
- The note also appears when a date-filtered list answer is empty (not on summary-only answers), so an empty list no longer reads as "no history".
- Without a date filter, or with nothing excluded, the response is unchanged.

## 0.19.0

### More explanation in answers

- An empty result now lists the filters that were applied. With `propertyType=building`, it also hints that a house with a plot is classed as `developed_land`.
- Results sorted by price carry a note when they include fractional ownership shares, whose prices are not comparable to whole-property prices.
- A note appears when `transactionType` is not set, since the results then mix transaction types.
- Valuations with `Confidence: low` now state the reason and the scale of confidence.
- Tool descriptions for `propertyType` and `maxFootprintArea` are clearer.
- Answer text only: no changes to parameters or defaults.

## 0.18.1

### Clearer next-step hints along the parcel path

- `list_parcels_in_area` rows without an outline now point to the free `resolve_parcel` lookup for area and centre, and to `get_parcel_report` for the full report.
- A cadastral id that could not be confirmed live now gets its own answer: check the spelling, the parcel may have a new number after a division or merger, and the miss is not evidence that the parcel does not exist.
- `get_parcel_report` ends with a next step: nearby transactions via `search_by_area` around the parcel centre.
- Answer text only: no change to tool names, parameters or response shape.

## 0.18.0

### Paging through results: `page` on `search_by_area` and `search_by_polygon`

- New optional `page` parameter: `search_by_area` accepts pages 1-10, `search_by_polygon` pages 1-20.
  Each page holds 50 rows.
- When `page` is given, the answer states the total number of matches, whether further pages exist,
  and the cost of the page.
- Without `page` the response is unchanged.

## 0.17.1

### `get_rental_yield` and `get_price_spread` answer for a gmina name

- A gmina name now resolves to its county instead of an error. The answer names the county and carries a note that the figure is county-level. A name shared by gminas in several counties returns the candidates, each with a ready `teryt=` call.
- When the county has no offers, the answer opens with "No asking-offer data for <area>" (spread) or "No asking-rent data for <area>" (yield), ahead of the empty figures.
- Shorter descriptions: the "call the catalog first" warning is gone, since a gmina name no longer needs it.

## 0.17.0

### The token footer shows the real cost of the whole call

- `search_transactions` and `search_by_area` make two paid requests (the list and the summary). The
  footer `API tokens: <balance> remaining as of this call (query cost: <n>)` now sums the net cost of
  both, where it used to show only the list.
- The balance is the lowest one seen across those requests, so it does not depend on which request
  finished last. A refund is deducted from the cost and shown as `, <n> refunded`.
- Below 45 tokens (the price of a parcel report) the footer adds a `Low balance` line with the tools
  that still work at an empty balance.

### A readable "out of tokens" error (HTTP 402)

- **Changed text:** the error now starts with `Insufficient API tokens (balance: <n>, this call costs: <n>).`
  It used to start with `Insufficient credits ...`. A client that matches the old text must be updated.
- It also lists the free tools that still work and, on the free tier, the time the balance is restored
  (UTC). An expired trial keeps its own message.
- An unknown balance or cost is printed as `unknown`, not `0`.

### Tool descriptions state the price

- `search_by_area` (3 API tokens, 1 with `summaryOnly`) and `search_by_polygon` (5 API tokens) now say
  what a call costs.

## 0.16.1

### Codex CLI setup and a clearer 401

- README: new Codex CLI section covering API-key and OAuth setup, and a rewritten 401 troubleshooting entry.
- A 401 for a missing token or one in an unrecognised format now points to the page where you get an API key.
- No contract change: tool names, parameters and responses are the same.

## 0.16.0

### Statistics without rows: `summaryOnly` on `search_transactions` and `search_by_area`

- New optional `summaryOnly`: when `true`, the tool returns only the aggregates for the filters (total
  count, median price per m² with its sample size and period) and no transaction rows, at the cost of
  the summary alone.

## 0.15.1

### A smaller tool listing

- Tool and parameter descriptions and the server instructions are shorter, so the tool listing loads
  with far fewer tokens in every conversation. Descriptions keep the parameter-choice rules and
  coverage warnings.
- No contract change: tool names, parameters and responses are the same.

## 0.15.0

### `get_price_statistics` covers the last 24 months by default and states the period

- **Changed default:** `get_price_statistics` now computes the price per m² over the last 24 months,
  the same window as the median in `search_transactions`. Until now it used the full history, which
  made the two medians differ noticeably for the same place. The tool description says so.
- New `period` parameter: `"all"` returns the full history (`"24m"` is the default).
- New `dateFrom` / `dateTo` parameters (`YYYY-MM-DD`, inclusive) for a custom window. They override
  `period`; `dateTo` defaults to today.
- The answer always names the window in a `Period:` line under the header, for example
  `Period: 2024-10-23 to 2026-10-23 (last 24 months)`. An empty answer names the requested period and
  suggests widening it.
- A first request for a new date range can answer "being prepared right now" in plain text; repeat the
  call after the number of seconds it names.

### `list_locations(search=...)` shows how much data stands behind an RCN district name

- Each RCN district name in the result now carries its transaction count and the month range of its
  deeds, for example `RCN label "Testville": 2 transactions, 2024-01..2024-02`. A label can be a small
  fraction of a gmina, and the name alone does not show it.
- When the name maps to exactly one gmina and the label holds fewer transactions than that gmina, the
  result adds `Only part of gmina X (N transactions); full data: teryt=...`, so the full data is one
  call away.
- Follow-up calls by name are printed only for labels that have data: a label with no transactions
  gets none, and `get_price_statistics(location=...)` is left out where the label has no price
  sample.
- Works against an older service: without the coverage data the output is unchanged.

### Failures say what happened instead of passing as results

- `get_demographics` and `get_infrastructure_signals`: a malformed `teryt` ("Invalid teryt ...") is now
  returned as an error (`isError`), not as plain text, and points to `list_locations(search=...)`.
  Likewise, a call with neither `location` nor `teryt` is an error.
- `get_price_distribution` is a national histogram. The description says so, and when `location` or
  `teryt` is passed, the answer opens with a note that it was not applied.
- `search_transactions` and `search_by_area`: when the summary statistics request fails, the answer says
  "Summary statistics unavailable for this query" above the results instead of silently dropping the
  summary.
- `search_by_area` and its description now state that the radius is turned into a bounding box, so
  corners extend beyond `radiusKm`.
- Transaction tools that take `transaction_id` also accept `transactionId` as an alias. One of the two
  is required.
- Optional parameters only; default results are unchanged.

## 0.14.0

### Place names resolve on more tools, and a failed name tells you what to do next

- `list_parcels_in_area`, `get_demographics` and `get_infrastructure_signals` now accept a gmina
  (municipality) name in `location`, for example `Wieliczka` or `Łomianki`, and answer at municipality
  level. `get_flood_risk` accepts it too and answers for the county, with a note naming the gmina.
- A name that is unknown or shared by several units no longer ends in a dead end. The error lists up to
  five candidate units with their TERYT codes and a ready call for each tool, so the next step is one
  call, not a guess. This covers all tools with `location`; `get_rental_yield` and `get_price_spread`
  list candidates in the 404 but still answer only for the units in their catalogs.
- `list_locations(search=...)` shows exact and prefix matches first, under "Best matches", and folds
  weaker partial matches into one line. When the search finds only precincts or nothing, it adds a note
  that a neighbourhood (osiedle) has no code of its own and tells you to get a point from the user.
- `search_transactions` with a location name we do not know suggests close names ("Did you mean").
- `resolve_parcel`: "locality + number" works for a gmina name whichever way the register spells it
  (for example `Ełk 461/3`, `Sandomierz 1093/1`). When several parcels share a number, each row names
  its precinct and the answer says to ask which one is meant. A coordinate that falls on a road
  returns a note when the register marks the parcel as a road, and a street address typed into `q`
  points to `list_parcels_in_area(street=, buildingNumber=)`.
- Works against an older service: the extra fields are optional and the previous output is kept when
  they are missing.

### Cleaner land prices in `search_transactions`, `search_by_area` and `search_by_polygon`

- New optional `excludeFractionalShares` on all three tools: when `true`, transactions priced as a
  fractional share of a property are dropped, because the price covers the whole deed, not that share.
  Without it, a share row is still shown, but without a price per m², and marked
  "Share: x/y - price covers the whole deed, not this share".

- Rows that look like one deed covering several plots stay separate on a page, but each carries a
  note ("likely one deed with N other record(s) on this page - total price shared, price/m² not
  comparable"), because the same total price repeats on every row.

- Cheap land (under 100 zł/m²) is shown to the grosz instead of rounded to a whole złoty, and plots
  whose registry area came in hectares show the cadastral area in m².

- Without `dateFrom`, the summary footer adds the median price per m² over the last 24 months
  (with its period and sample size) next to the all-time median. The window is skipped when a
  `dateFrom` is given. When the 24-month sample is too small, only the all-time median is printed.

- Land searches without a `landUse` filter end with a hint about it.

- Works against an older service that does not send the new fields: the extra output is simply omitted.

### `get_parcel_report` adds parcel shape

- The report gains a "Parcel shape" block built from the cadastral outline alone: shape label with
  length/width and how much of its bounding rectangle the outline fills, outline area, perimeter and
  compactness (1 = circle), the bounding rectangle in metres, the widest circle that fits inside, and
  the long-axis direction (only when the outline is clearly elongated). Simple outlines also list their
  sides.

- The block shows the area that stays at least 4 m and 3 m from every boundary, with its largest part
  and widest circle, or says that no area is that far from the boundary. This is a geometric
  illustration of the general distance rule only: it ignores local-plan building lines, road setbacks
  and neighbouring buildings, so it is not a statement about what may be built or divided.

- The widest-circle figure is an iterative approximation and can come out slightly low; when it is not
  available the rest of the block is still shown.

- Works against an older service that does not send the shape data: the block is simply omitted.

### `get_parcel_report` prints the details behind each covered layer

- Under the summary line of every covered section, the report now lists the details it used to leave out:
  heritage entries (name, category, whether the parcel lies within a protected area or a listed object
  stands on or at it), flood scenarios, building-activity cases, the distance to each nuisance category
  including high- and extra-high-voltage overhead power lines, and the names of protected areas,
  groundwater reservoirs and mining terrains, plus the landslide share and zone kinds.

- Long lists are capped with a "… and N more" line. The summary lines keep their wording, the price and
  billing are unchanged, and a section with an unexpected shape simply prints no details.

- The `get_transaction_*` descriptions for heritage, permits, flood, surroundings, nature, landslide and
  subsurface now point to `get_parcel_report` for a parcel that has no transaction.

### Rate-limit guidance in the server instructions and `get_parcel_report`

- The server instructions and the `get_parcel_report` description now say that requests are limited
  per API key per minute, that parallel agents on one key share that limit, and that after a
  "Too many requests" response the client should wait the given number of seconds and retry
  sequentially. Copy only; no behaviour change.

### New tool `get_permits_in_area`: building permits around a point

- Lists the building permits and works notifications registered since 2016 within a radius of a point
  (0.1 to 2 km, default 2): a deduplicated list, newest first, plus an aggregate by year and object
  category that counts all matched cases, with the building volume where it is recorded. Filters:
  `dateFrom`, `dateTo`, `intent` (multi-family, single-family or all), `categories` and
  `excludeCategories` (statutory object categories I to XXX) and `worksType` (new construction or all).

- Each case shows its distance from the centre of the circle (to the parcel, rounded to 10 m) and a
  short category label. The list stays ordered by date, not by distance, and the description says so:
  to see what is closest, use a smaller radius. The aggregate splits permits from notifications.

- When more cases match than `limit`, the answer ends with a `cursor` to pass back with the same
  filters for the next page; the aggregate covers all pages. `aggregateOnly` returns the aggregate
  without the list, for "how many" questions. Category XXVI (utility networks) can make up most of a
  list: `excludeCategories=["XXVI"]` drops it, `categories=["XXVI"]` shows only it.

- A single-family volume far above one house is marked as suspect (usually several buildings filed as
  one case); it stays in the sums. A volume of 1 m³ or less is treated as not stated. The building
  number is given for every category.

- The description now says where the coordinates come from (`resolve_parcel` for a parcel,
  `list_parcels_in_area` with a location and street for a street, or the user), and a radius above 2 km
  is refused with a hint to make several calls.

- The answer says how many parcels we hold inside the circle, so an area with no parcel data reads as
  missing data rather than as no permits, and it carries the data-refresh date. Only issued decisions are
  held (no cases still pending, no outcome of a decision), and cases filed before a parcel split or
  merge may not be visible, so a short or empty list never means nothing is being built.

- Costs 5 API tokens per call, also when the list is empty. When the feature is switched off for
  maintenance the tool answers with a plain "temporarily unavailable" message and charges nothing.

### `get_transaction_permits` tells a missing transaction from one with no permits

- An empty result now says whether the transaction id was not found or the transaction exists but its
  parcels have no registered case. Against an older service the previous neutral message is kept.

## 0.13.0

### `mpzpDesignation` on `search_by_area`, and a warning for unrecognised codes

- `search_by_area` now takes `mpzpDesignation`, the same filter `search_transactions`,
  `search_by_polygon` and `compare_locations` already had. Several codes separated by commas match
  as OR, each compared as a whole token (not a prefix).

- When a code is not in the list of known designations, the filter is still sent unchanged, but the
  reply (including an empty one) ends with a warning naming the code and listing every known one.
  `unknown` never triggers it. The `compare_locations` description no longer calls the filter a
  prefix filter.

### `get_parcel_report` price context is now per property type

- The local price context gives a median zł/m² for each property type (undeveloped land, developed
  land, building, unit) at the county and at the gmina, with the sample size and the 12-month period.
  The single median over all property types is no longer printed: it mixed land at a few hundred zł/m²
  with units at ten thousand or more, so it described no actual sale. Per-type medians exclude shares
  and non-market deeds.

- The gmina level is now matched by the official gmina code of the parcel instead of by district name.
  The name match could miss rows wherever a district is spelled differently in the register
  (for example `Dzielnica Wawer` versus `Wawer`); the official code does not depend on spelling.

- Against a service that does not yet send the per-type split, the tool prints the earlier two lines
  and says they mix all property types.

### `get_parcel_report` adds a nearby designation signal and clearer labels

- The report gains a "Nearby designation signal" block: the plan designations recorded in sale-deed
  data for land transactions within the radius shown, with their count, the dominant designation, a
  confidence label and the rest of the distribution. It describes the neighbourhood, not the parcel's
  planning status, and always says to confirm with an extract from the local plan (MPZP) or a zoning
  decision. When there is too little to say, the block states "no signal" instead of implying that no
  restrictions apply. A server that does not send the section simply leaves the block out.

- Three existing lines are re-labelled so a registry value is not read as a planning fact. `Plan
  designation` now names its origin and shows a readable label; `Land use` shows the land-use group
  label and notes that it is not a planning designation; the soil-class section heading notes that
  it is cadastral.

These are additive to the report text; no input, tool name or price changed.

### New tool: `estimate_land_value`

- A comparable-sales value estimate for undeveloped land — a building plot or farmland — alongside
  the existing `estimate_value` for apartments. Address it by `lat`+`lng` (with an `area` in m²) or
  by `parcelId` (the plot area is read from the cadastre when you omit it). It returns the estimate
  per m² and per hectare, a likely and a wide value range, a confidence band, the comparable count
  and an `as_of` date, and echoes the comparables it weighed when `includeComps` is on.

- `landType` picks the comparable segment — `plot` (a building plot, default) or `agricultural`
  (farmland); the caller chooses it. Optional `mpzpDesignation` narrows the comparables to a
  recorded land designation. The comparables are chosen by the designation recorded in the
  transaction register for their parcels, which does not assert that the subject plot is buildable.
  Costs 5 tokens, refunded when there are too few comparables or the area cannot be determined.

- An orientation estimate, NOT a certified appraisal. The feature can be switched off for
  maintenance; while it is, the call returns a plain "temporarily unavailable" message instead of an
  estimate. The `estimate_value` description now points to `estimate_land_value` for land. Both
  changes are additive — no existing call shape changes.

## 0.12.0

### `list_parcels_in_area` finds a building number on an official address point

- When a `buildingNumber` search comes back empty against the sale record, the same street and
  number are now tried against official address points that fall inside the parcel. That match
  ignores case on the number (`12a` finds `12A`) but is still exact — no compound splitting — and
  matches the street by the same whole-word rule as `street=`. Only when both the record and the
  address points miss does the page come back empty (with the tokens refunded and the street's
  recorded numbers listed to retry).

- A row whose number came from an address point is tagged
  `[number from an official address point on this parcel, not from a deed]`, and one from the
  register `[number from a recorded sale deed]`, so a number worked out from address points is
  never read as a deed number. `address_source` gains the value `address_point` alongside `rcn`,
  `approx_high`, `approx_low` and `none`.

### `street=` now matches whole words, not any fragment

- `street=` matches whole words of the name instead of any substring: `Górna` finds
  `ulica Górna` and `Górna 15` but no longer `Podgórna`, and a partial fragment like `Marsza`
  now finds nothing. Pass the whole word. Matching stays case- and accent-insensitive and still does
  not inflect (nominative only).

- The minimum `street=` length rises from 3 to 4 letters or digits. A three-letter fragment is too
  broad for a fast lookup; four letters keep it fast. A three-character query is now refused up front
  instead of being sent.

- When the street exists in the area but not with the number you gave, the answer says so and drops
  the generic "widen the area" advice, which would have pointed away from the number.

These refine an existing call shape. `buildingNumber` behaviour is additive; the `street=`
whole-word rule and the 3→4 minimum are stricter than before, so a fragment or three-letter query
that used to match may now return an empty page — retry with the whole word.

## 0.11.0

### Accent- and case-tolerant street filter, with suggestions on a miss

- `list_parcels_in_area(street=)` now matches case- and accent-insensitively: `karmelicka` and
  `Karmelicką` both find `Karmelicka`. Matching still does not inflect, so pass the name in the
  nominative — an inflected form like `Karmelickiej` answers with an empty page.

- An empty `street` page now costs nothing: the tokens are refunded, and the answer carries close
  catalogue names to retry (`street=`), rendered as ready follow-up calls. When the street exists
  but the `buildingNumber` you gave is not recorded on it, the page instead lists the numbers held
  on the street (in the compound form the register uses, e.g. `84/92`) to retry.

These are behaviour refinements to an existing call shape; every existing call keeps working.

## 0.10.1

### Clearer parcel-address guidance

- `resolve_parcel` now says plainly that `q` is **not** a street address: it takes a locality name
  plus a parcel number ('Sabnie 342/5'), never a street name plus a building number. For a city
  address (street + building number) the description points callers at
  `list_parcels_in_area(street=, buildingNumber=)` instead.

- A successful `resolve_parcel` now states its cost too ("Query cost: 0 API tokens — resolving a
  parcel is free"), matching how `list_parcels_in_area` prints its query cost. Until now the price
  was only implied on a miss, through the "refunded" wording.

- `list_parcels_in_area` warns that RCN often records a compound building number ('84/92'), so an
  exact match on '84' will not find '84/92' — drop the number and read the street's rows instead.
  The existing note that `street` needs the nominative and Polish diacritics is unchanged.

These are description and output-text refinements only; every existing call shape works unchanged.

## 0.10.0

### `list_locations` gains name search

- `list_locations(search="name")` looks up a place by name across all administrative levels
  (voivodeship, county, municipality, cadastral precinct), case-insensitive and diacritics-insensitive,
  matching on a partial fragment (e.g. `wejher` finds Wejherowo). Each match returns its TERYT code,
  its parent unit, and the exact follow-up calls to make - so a name becomes a code in a single call.

  Pass the returned TERYT code as `teryt=` for administrative filtering that carries no name ambiguity.
  A match flagged as an RCN district additionally accepts its name directly in
  `search_transactions(location=)` and `compare_locations(districts=)`. RCN district names with no
  TERYT code are listed separately, so a name that only the transaction registry knows stays findable.

  `search` and the existing `parent` argument stay separate: `parent` browses the children of a code,
  `search` resolves a name. The server instructions now lead with resolving a name to a code before
  addressing a place, and describe the name as a parallel path rather than a fallback.

- Every row returned by `list_locations` now carries `parent_name`, so an ambiguous name (several
  places called "Osiek") can be told apart by its parent unit without a second call.

## 0.9.0

### New tools

- `get_parcel_land_class` - the official land-use and soil-quality classification recorded for one
  parcel, and what it implies for taking the land out of agricultural use. Until now the classification
  was reachable only as one section of the parcel dossier.

  It is the first tool in the parcel family that answers with a single layer, and it stays a named
  exception rather than the start of a tool per layer: it answers one question, whether the land can
  be taken out of agricultural use, and needs neither flood risk nor heritage nor transport. Everything
  else about a parcel still belongs to `get_parcel_report` - one call at a flat price, carrying this
  same classification as one of its sections.

  The categories and the grades come back as sets with no area attached to any of them, so the answer
  can never say which category prevails on the parcel and never gives a share. A parcel listing two
  categories has both, in unknown proportion.

  Four states, told apart in words rather than by an empty field: the county publishes the
  classification and the parcel has an entry; it publishes and this parcel has none (a checked
  negative, still billed); it publishes nothing, or we do not hold the parcel (refunded); the lookup
  could not finish in time (refunded, retry). Treat the third state as an ordinary answer rather than
  a failure - the tool description says where the layer answers.

  Costs 4 API tokens, refunded on the last two states. It carries a note on the consequences of
  re-designation with the date the legal state behind it was verified. Not legal advice, and never a
  statement that a parcel can or cannot be built on.

- `list_parcels_in_area` - the cadastral parcels in an area, which until now could only be reached
  one at a time. An area is named in one of five ways (administrative code, county or city name,
  bounding box, circle, drawn polygon) and the answer comes in one of two shapes: a light list of
  identifiers, districts and centre points that pages by cursor, or the full outlines of each parcel.
  `includeGeometry=true` (with a bounding box) or a polygon asks for the outlines; everything else
  gets the light list, which costs less per call.

  It is one tool rather than one per entrance on purpose. The entrances answer the same question and
  differ only in how the area arrives, so splitting them would ask the caller to choose between
  near-identical names - and the choice would go wrong exactly when the area does not fit the tool
  that was picked.

  Two things about the answers are worth reading before acting on them. On the outline calls
  **truncation is the normal case**: an area the size of a city holds far more parcels than one call
  returns, and a truncated answer is an arbitrary subset, not the first, nearest or largest parcels
  in it. And the spatial entrances (box, circle, polygon) answer from the stored outline while the
  code and name entrances do not touch geometry at all - the tool description spells out what that
  means for completeness, and it is worth reading once before you lean on a spatial answer.

  Combinations the service refuses are refused here first, before the call is made - a box together
  with a circle, a polygon alongside another area, a surface filter or a cursor on an outline call.
  The message says what to send instead, and no tokens are spent to read it.

- `search_by_area`, `search_by_polygon` and `search_parcels` now say in their first lines what they
  return and point at the new tool. The first two answer with transactions despite names that read
  like parcels, and that was survivable while nothing else returned parcels in an area.

- `get_transaction_roads` - geometric evidence of road access for every plot behind one transaction:
  the distance to the nearest public road, to a road of any kind and to a motorway or expressway, an
  estimated distance to the carriageway *edge*, the nearest public road's administrative category and
  class, whether it crosses at grade, and a three-state indicator - access likely, uncertain, or
  unlikely - together with the version of the rule that produced it.

  **The indicator is evidence, not a determination, and the distinction matters more here than on any
  other layer.** It is measured from carriageway centrelines in reference road-network data, so it
  says nothing about *legal* access: an easement, a right of way, or a private internal road are
  recorded in the land register, which is not published here. A plot the tool calls "likely" can be
  landlocked in law, and a plot it calls "unlikely" can have a perfectly good servitude. Treat it as a
  reason to check the register, never as an answer that replaces it.

  A null distance means nothing of that kind was found inside the search radius - never a guarantee
  that nothing is there. The radii differ per question and the tool description names each one.

  Costs 4 API tokens. A transaction whose plots carry no assessment answers with an empty result and
  is refunded; an unknown but well-formed id is charged, as everywhere else in this family.

  This tool was already available on the hosted server before it appeared in a released package, so
  it is documented here.

### Pricing

- `get_parcel_report` now costs **45 API tokens, up from 35**. Nothing else about the report changed:
  the same sections, the same shape, the same rules on what a partial answer refunds.

### Tools

- `list_parcels_in_area` now filters by `street` and `buildingNumber`, and every row of the light
  list carries the street address held for that parcel whether or not you asked about one. The
  change is additive: nothing already in the response changed shape or meaning.

  `street` matches the name case-insensitively anywhere inside it and is a NAME, not a pattern - `%`
  and `_` match themselves. It searches both sources at once, and a parcel found in both appears
  once, attributed to the record. `buildingNumber` matches exactly (`12A` does not find `12a`), needs
  `street` alongside it, and because a number is only ever on record, a call carrying one answers
  only with parcels whose street is on record.

  Both need a narrower area alongside them - a bounding box, a circle, a location name, or a code of
  at least four digits - and neither counts as naming the area: a common street name across the
  country is a search of the whole register, not a question. Neither is available on the outline
  calls, and asking for one there is refused rather than dropped silently; a dropped filter would
  answer with every parcel in the shape and read as a street with a great many parcels on it.

  A street we worked out ourselves is marked as such in the rendered row, so an approximated street
  is never quoted back as one on record. A parcel we hold no street for prints no address line
  rather than a line saying "none", which would bury the rows that do carry an address.

  **Treat the address fields as optional permanently.** They are absent from any response an older
  service version produces, so read them defensively rather than assuming they are always present.

- `get_building_breakdown` now carries an optional `age_estimate` for each building, and
  `get_parcel_report` summarises the same dimension for the buildings on a parcel - how many of them
  could be dated at all. The change is additive: nothing that was already in either response changed
  shape or meaning.

  It is an estimate with an interval and a stated basis, never a construction date read off a
  register. The lower edge is the earliest date the works could lawfully have started; the upper edge
  and the single year inside it add a completion offset and are the least certain numbers in the
  object. The interval leads and the point follows it on purpose - a reader who meets the year first
  quotes the year and drops the range. Some building classes have no stable calibration for a point
  at all, and then the interval alone is the answer.

  "Construction year not established" is a first-class answer here, not a gap in the response. Every
  such case is stated as a sentence rather than left out - a reader who sees no age line concludes
  the age was never discussed. A refusal still reports later works on the structure where we know of
  them, because a rebuild or an extension is the most decision-relevant thing we can say about a
  building we could not date.

  The `confidence` grade describes how well the building was tied to a permit record. It grades that
  match, not certainty about the year, and the rendered text now says so in as many words.

  **Treat `age_estimate` as optional permanently.** It is absent from any response an older service
  version produces, so read it defensively rather than assuming it is always present.

## 0.8.0

### New tool

- `get_transaction_subsurface` - what lies under the land behind one transaction, plot by plot, across
  two separate dimensions: mining terrains and major groundwater reservoirs. For each linked plot that
  overlaps either one - the mining-terrain state (active or former) together with the mineral class,
  because a terrain over a gravel pit and a terrain over a coal mine are not the same risk; the
  reservoir state (documented or undocumented); the share of the plot inside each; and the objects by
  name, with the oversight authority and the validity dates.

  A reservoir extent is not a restriction on its own - a restriction comes from an established
  protection zone, which this tool does not carry. The signal is indicative and meant to be checked
  against the competent mining-supervision authority, named per terrain in the result. An empty result
  is never a statement that the ground is clear: the register covers concession areas, and historical
  workings may simply not appear in it.

### Tools

- `get_parcel_report` now carries a twelfth enrichment layer, the same subsurface summary per parcel.

## 0.7.0

### New tool

- `get_transaction_nature` - nature context for the land behind one transaction, plot by plot: the
  nearest forest within 2 km (0 m when the plot overlaps forest, with the overlap share) and any
  overlapping protected natural areas - the sharpest form (national park, nature reserve, Natura 2000,
  landscape park, protected landscape, other), whether the build restriction follows straight from the
  Nature Protection Act or from the act that established the area, the share of the plot under
  protection, and the areas by name.

  It describes the source of a restriction, never the outcome of a permitting case, and an empty result
  is never a statement that building is allowed.

### Tools

- `get_parcel_report` now carries an eleventh enrichment layer, the same nature context for the parcel.
- This is also the first release to include the tenth layer: the official land-use and soil-quality
  classification recorded for the parcel, with what re-designating it would involve, wherever the county
  publishes that record.
- `get_transaction_nature` distinguishes the two kinds of empty answer: plots that were checked and
  carry no forest or protected-area signal, and plots we hold no nature data for yet. The second reads
  as "not checked", never as "there is nothing here". The call is refunded either way.

## 0.6.0

Documentation and protocol-compatibility release - no breaking changes, no new tools.

### OAuth / discovery
- Serve the path-aware `/.well-known/oauth-protected-resource/mcp` document (RFC 9728) in
  addition to the origin-level one, so clients that derive the metadata URL from the endpoint
  they call can complete discovery instead of aborting.
- Add a `/.well-known/glama.json` endpoint for directory ownership verification (served only
  when `GLAMA_MAINTAINER_EMAIL` is set, 404 otherwise).

### Tools
- `search_by_polygon`: maximum `limit` lowered from 5000 to 3000.

### Docs
- README and package description now cover per-parcel context (zoning, flood and landslide
  risk, heritage register, building permits, construction activity, transit access,
  agricultural land and surroundings) alongside transaction prices, and mention more MCP
  clients (ChatGPT, Grok).
- Refreshed the example parcel IDs used in the sample prompts.

## 0.5.0

First release since 0.2.0, so it carries everything published on the hosted server in the
meantime. Versions 0.3.0 and 0.4.0 exist in the source history but were never released to npm.

### New tools (14)

Parcels:
- `resolve_parcel` - resolve a cadastral parcel identifier to its canonical record
- `get_parcel_report` - composite dossier for one parcel: core data, enrichment layers,
  transaction history, local price context and municipal context

Context for a location:
- `get_demographics` - population and demographic context
- `get_infrastructure_signals` - municipal infrastructure signals (tenders, utilities,
  capital spending)
- `estimate_value` - comparable-sales value estimate for a property (Beta)

Context for the property behind a single transaction, each taking a `transaction_id` from a
search result:
- `get_building_breakdown` - per-building footprint, storeys, estimated floor area
- `get_transaction_flood` - flood risk
- `get_transaction_heritage` - heritage-register status
- `get_transaction_landslide` - landslide risk
- `get_transaction_surroundings` - nuisance and land-use context around the property
- `get_transaction_transit` - public transport accessibility
- `get_transaction_permits` - building permits recorded for the property
- `get_transaction_planning` - local zoning and planning status
- `get_transaction_farmland` - agricultural land-use classification

### Changed

- Search filters: floor (for units), ownership type, and an explicit "no data" option where a
  field can be missing.
- Results carry parcel identifiers and coordinates consistently, so a search can be followed by
  a parcel or enrichment lookup without a second search.
- All calls now go to the versioned `/api/v1` endpoints.
- Tool descriptions state how Warsaw and Krakow districts are addressed, and a wrong location
  name now comes back with a usable correction instead of a bare 404.

### Fixed - error messages an AI agent can act on

- `Retry-After` was read as days instead of seconds, so a five-second rate limit was reported as
  "resets in 1 day". It now reports seconds, minutes or hours, and says nothing about time at
  all when the server did not send a usable value.
- Every payment-required response was reported as "insufficient credits (balance: 0)" even when
  the account had a full balance and the real cause was an expired trial. The server's own
  explanation is now relayed.
- Running without an API key was reported as an internal error with an invitation to file a bug,
  and pointed at a page behind a login. It now says a key is missing and where to get one.
- 403, 503 and 410 responses relayed no detail. They now carry the server's explanation, and 410
  states that the endpoint is gone for good rather than suggesting a retry.

## 0.2.0

- Authentication header fix, English error messages.
