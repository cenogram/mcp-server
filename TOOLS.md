# Cenogram MCP Server — Tool Reference

> Auto-generated from the server's tool definitions by `npm run docs:generate`. Do not edit by hand.

9M+ verified real estate transactions from Poland's official RCN registry (Rejestr Cen
Nieruchomości) — transaction prices from notarial deeds, not asking prices. Data from 2003,
380 counties, sources checked for updates daily.

This reference lists the **15** tools available by default. Additional
experimental tools may be enabled server-side and are intentionally not documented here.

---
### 1. `search_transactions`
**Search Real Estate Transactions**

Use for what flats, houses, plots, offices and halls sold for in Poland (po ile mieszkania, domy, działki; ceny transakcyjne, transakcje porównawcze). Sold by a developer: marketType="primary".
Find individual Polish real-estate transactions from the national RCN registry (9M+ notarial deeds, not asking prices) by place, property type, price, area, date or street. Returns address, date, price, area, price/m² and property type.
Resolve the place first: list_locations(search=...), then pass its TERYT code as teryt= (exact match). location= takes a city name or a name list_locations flags rcn_district; a guessed name returns no rows.
Neighborhoods (osiedla) are not TERYT districts: pass latitude + longitude (+ radiusKm, default 2) instead of a place. Radius 0.3-0.5 km for a street, 0.5-1 km for a neighborhood, 2-5 km for a city area; the area is a bounding box, so corners extend beyond radiusKm. Take coordinates from the user, never invent them. A point excludes location, teryt, street, buildingNumber and parcelId, and is sorted by date only (pages 1-10).
For an exact boundary pass polygon instead of a place or a point: rows only (no summary), newest first, pages 1-20, costs 5 API tokens. location (as district) and street narrow it; teryt, parcelId, buildingNumber, summaryOnly, groupBy, flood/heritage/landslide filters, sort and order are refused. For the land plots inside a shape (not deeds) pass the same polygon to list_parcels_in_area.
Data note: transaction_date is not recorded for every record.
Permalink: https://cenogram.pl/ceny-transakcyjne?src=mcpstdio#v=1&lat=<A>&lng=<B>&z=16&tx=<id> (use row id and coordinates A,B = lat,lng; omit &tx=<id> for area only).
Inline [...] notes flag computed values (summed or converted parcel area, inferred property type, the part of the deed price a price/m² divides), approximated streets and an inferred parcel_id (not from the deed); all else is as recorded in the deed, but building numbers omit any flat part.
Price is always the whole deed's. When it covers another unit and is not split, price/m² is absent: do not divide it.
Only on spreadsheet/file request (after summaries too; user's columns win): fetch deeds, not medians; sheet "Transakcje", headers (header=field) in order. One row/result; never merge/sum. Missing/unrecorded/unclassified: blank; never invent. Keep empty cells/separators; quote cells with separators. "All displayed rows:" covers all. Polish values, tags and notes. (full)=format="full". Bold frozen header, filter, typed dates/numbers, clickable links.
Lp.=row number; Data aktu notarialnego=date as YYYY-MM-DD; Rodzaj transakcji=Transaction; Rynek=market; Cena transakcji brutto [zł]=Price; Cena za m² [zł/m²]=Price/m² only Unit/Apartment or Land (ignore type tags); blank if not computed/not comparable; never divide or use zł/ha; Suma pow. lokali [m²]=Area only Unit/Apartment; blank if [...]; Suma pow. działek [m²]=Parcel; Województwo=voivodeship (full); Powiat=county (full); Gmina=gmina; Adres=joined address street/number/district/city; omit (gmina/county/voivodeship); keep street approx. tag; Sprzedający=Seller (full); Kupujący=Buyer (full); Typy nieruchomości=property type blank if [...]; Rodzaje prawa=Ownership (full); Udziały=share; ID działek=parcel_id blank if [...]; Działka: użytek=Land use (full) blank if parcel_id [...]; Lokal: funkcja=Function; Lokal: izby=Rooms (full); Lokal: piętro=Floor (full); Cenogram=Permalink; Geoportal=https://mapy.geoportal.gov.pl/imap/Imgp_2.html?identifyParcel=<parcel_id> / → %2F; blank if [...] except main parcel/main of; Uwagi=Price, VAT, Price/m² "cena poniżej 5 000 zł, do sprawdzenia w akcie" if 0<Price<5000 for Unit/Apartment, Building, Developed land (ignore type tags); "brak danych o VAT (rynek pierwotny)" if Primary without VAT (full); translate [from … price …] tags; "cena aktu obejmuje też inny lokal" if "deed price also covers another unit"; "prawdopodobnie wspólna cena kilku pozycji aktu, cena za m² nieporównywalna" if price/m² not comparable; ≈ before price/m² (not zł/ha): numeric cell, note "wartość przybliżona"; join "; ".
Sheet "O pliku": source "Rejestr Cen Nieruchomości (RCN), Cenogram", criteria, latest deed date; Cenogram computes price/m². Disclose narrowing/truncation/omissions to user and "O pliku". Sygnatura aktu: omit (absent here); paid cenogram.pl export.

**Parameters:**

- `location` (string, optional) — City (e.g. 'Warszawa') or RCN district (e.g. 'Mokotów', 'Kraków-Podgórze'); 'Warszawa', 'Kraków', 'Łódź' expand to all sub-districts.
- `teryt` (string, optional) — TERYT code(s), comma-separated, max 10: 2-digit (voivodeship), 4 (county), 6 (municipality) or a precinct code (e.g. '321705_2.0054').
- `propertyType` (enum: land | building | developed_land | unit, optional) — Property type: building = no land; house with plot = developed_land
- `marketType` (enum: primary | secondary | unknown, optional) — primary (developer) or secondary (resale); 'unknown' = only deeds with no market type recorded. Setting primary or secondary drops records with no market type: most land, some older apartments, and nearly all apartments in a few counties. Set it only when the user asks for one market; if results look low, repeat without it and report how many have no market type. Never present an unclassified record as primary or secondary.
- `unitFunction` (enum: residential | commercial | office | production | garage | other | unknown, optional) — Unit function; 'unknown' = none recorded (NULL), any other value excludes such rows. Garages only via 'garage'.
- `buildingType` (enum: residential | commercial | industrial | transport | office | warehouse | education_sports | farm_utility | hospital | other_nonresidential | unknown, optional) — Building type (KŚT); 'unknown' = none recorded (NULL), any other value excludes such rows.
- `ownershipType` (array of enum: land_ownership | perpetual_usufruct | cooperative_ownership | unit_sale | ownership | unit_ownership_with_appurtenant_right | building_ownership_with_appurtenant_right | unknown, optional) — Legal-right type (rodzaj prawa), multi-select; perpetual_usufruct = użytkowanie wieczyste; 'unknown' = none recorded.
- `mpzpDesignation` (string, optional) — MPZP designation, exact token; comma = OR ('MN,MW'). 'unknown' = none recorded, unlike the code 'brakMPZPLubWZ' (no plan/WZ). Common: budownictwoMieszkanioweJednorodzinne, brakMPZPLubWZ, terenRolniczy, innyNiewymieniony, terenZabudowyUslugowej, terenDrogPublicznych, budownictwoMieszkanioweWielorodzinne, las, plus plan symbols (MN, MW, U, KD). Unknown codes are still sent, with a warning listing all codes.
- `transactionType` (array of enum: free_market | auction | non_auction | subsidized | public_purpose | foreclosure | unknown, optional) — Multi-select. For market analysis ALWAYS set it to exclude non-market deeds (subsidized, foreclosure, public_purpose); rows with no type drop out unless 'unknown' is listed.
- `rooms` (array of enum: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8plus | unknown, optional) — Rooms (izby), residential units only; multi-select ('8plus' = 8 or more). 'unknown' = no count or 0; rows with no count drop out unless 'unknown' is listed.
- `floor` (array of string, optional) — Unit floor as recorded in RCN, multi-select: integers (counties number floors differently: ground floor is 1 in most, 0 in some; negatives = basement), 'Nplus' ('0plus' = ground and above), 'unknown' (none recorded). Not building storeys; rows with no floor drop out unless 'unknown' is listed.
- `floodRisk` (array of enum: low | medium | high, optional) — Flood-hazard zone, multi-select: high ~1-in-10-year, medium ~1-in-100, low ~1-in-500. Mapped zones only; absence of a zone is never 'safe'.
- `heritageStatus` (array of enum: listed | zone, optional) — Heritage listing, multi-select: listed = protected monument on the land; zone = protected urban layout or monument surroundings. Detected listings only; absence of a detection is never 'not listed'.
- `landslideRisk` (array of enum: landslide | threatened, optional) — Landslide hazard, multi-select: landslide = mapped landslide area; threatened = area threatened by mass movements. Mapped areas only; absence of a zone is never 'safe'.
- `minPrice` (number, optional) — Minimum price in PLN
- `maxPrice` (number, optional) — Maximum price in PLN
- `dateFrom` (string, optional) — Start date (YYYY-MM-DD)
- `dateTo` (string, optional) — End date (YYYY-MM-DD)
- `street` (string, optional) — Street name (partial match). Give the NOMINATIVE ('Karmelickiej' misses 'Karmelicka'); with buildingNumber, case and diacritics are ignored.
- `buildingNumber` (string, optional) — Building number (e.g. '12A'). Needs location or street; with street, both on one address. An empty page may list nearby numbers.
- `parcelId` (string, optional) — Exact parcel ID, copied from a search result's parcel_id field (e.g. '146518_8.0108.27'); '-' may replace '/'.
- `latitude` (number, optional) — Latitude of the search point; pair with longitude. Replaces the place filters.
- `longitude` (number, optional) — Longitude of the search point; pair with latitude.
- `radiusKm` (number, optional) — Search radius in km around the point (default 2).
- `polygon` (effects, optional) — GeoJSON Polygon: [longitude, latitude] pairs, first and last point identical, max 500 vertices total. Replaces the point; of the place filters only location and street apply.
- `minArea` (number, optional) — Minimum area in m²
- `maxArea` (number, optional) — Maximum area in m²
- `landUse` (array of enum: gruntyZabudowaneIZurbanizowane | gruntyRolne | gruntyLesne | terenyKomunikacyjne | inne | unknown, optional) — Land-use category, multi-select, case-sensitive (gruntyZabudowaneIZurbanizowane = built-up, gruntyRolne = agricultural, gruntyLesne = forest, terenyKomunikacyjne = transport); 'unknown' = none recorded (NULL), not 'no use'.
- `buildingStoreys` (array of string, optional) — Above-ground storeys, multi-select: integers, 'Nplus' ('3plus' = 3+), 'unknown' (no count). Single-building deeds only, so 'unknown' also covers multi-building deeds. Not the unit floor; rows with no count drop out unless 'unknown' is listed.
- `minFootprintArea` (number, optional) — Minimum building footprint in m², summed over the transaction's buildings; measured rows only (absence = 'not measured', not 'no building'). Not usable area.
- `maxFootprintArea` (number, optional) — Maximum building footprint in m²; same rules as minFootprintArea.
- `excludeFractionalShares` (boolean, optional, default: false) — true = clean land prices: drops fractional ownership shares, whose price reflects the whole deed.
- `limit` (number, optional, default: 10) — Number of results.
- `sort` (enum: price | date | area | pricePerM2 | district | rooms | floor, optional) — Sort by field, default date; a point is sorted by date only, a polygon takes no sort.
- `order` (enum: asc | desc, optional) — Sort order, default desc; a polygon takes no order.
- `page` (number, optional, default: 1) — Page number; a point serves pages 1-10, a polygon 1-20.
- `format` (enum: compact | full, optional) — Row detail; compact by default, full = every recorded field.
- `summaryOnly` (boolean, optional) — Aggregates only (total, median price/m² with sample size, period), no rows; cheapest call. limit/sort/page/format ignored.
- `groupBy` (enum: year, optional) — Per-year series (median price/m², sample size, deed count; up to 20 years, default last 10) instead of rows. Same filters; one summary call.

---

### 2. `get_price_statistics`
**Price per m² Statistics**

Price per m² statistics for residential apartments by location; for other property types use search_transactions.
Default window: last 24 months (same as the search_transactions median); period="all" for full history. The response states the period used. period is fast; own dateFrom/dateTo are computed on request for all of Poland (a few seconds; location/teryt does not shorten it), so use them only for a range the user asks for. Notarial-deed prices, not asking prices; coverage varies by county (some have data gaps of 5+ years).

**Parameters:**

- `location` (string, optional) — Location name; 'Warszawa'/'Kraków'/'Łódź' expand to all sub-districts, other names use case-insensitive partial match (e.g. 'Wrocł' matches 'Wrocław'). Omit for all Poland.
- `period` (enum: 24m | all, optional) — Window: "24m" (default) = last 24 months, "all" = full history. Ignored when dateFrom or dateTo is set.
- `dateFrom` (string, optional) — Custom window start, YYYY-MM-DD; slower than period. Overrides period.
- `dateTo` (string, optional) — Custom window end, YYYY-MM-DD, inclusive (default today); slower than period. Overrides period.
- `teryt` (string, optional) — TERYT: 4 digits = county (1465 = Warszawa), 6 = Warszawa district (146505 = Mokotów). A gmina code is an error, unlike get_price_spread (narrows to county): pass the county. Wins over location.

---

### 3. `get_price_distribution`
**Price Distribution Histogram**

Histogram of transactions per price range, for all of Poland or one area (location or teryt) - use it for the price structure of a market. For apartment price per m² in a place use get_price_statistics.

**Parameters:**

- `bins` (number, optional, default: 20) — Number of price bins (5-50, default 20)
- `maxPrice` (number, optional, default: 3000000) — Maximum price to include (default 3,000,000 PLN)
- `location` (string, optional) — County or city name ('Kraków'), a Warszawa district ('Mokotów') or a gmina name; a delegatura name ('Kraków-Podgórze') resolves to its county; an osiedle 404s - use teryt from list_locations. This OR teryt; teryt wins.
- `teryt` (string, optional) — TERYT code, voivodeship to precinct (14 = Mazowieckie, 1261 = Kraków, 146510 = Śródmieście); up to 10 comma-separated.

---

### 4. `get_market_overview`
**Market Overview**

Start here for the shape of the whole Polish transaction database (not one place; for a place use get_price_statistics or search_transactions): total count, date range, breakdown by property and market type, top locations, price statistics. marketType and transaction_date are not recorded for every record.

_No parameters._

---

### 5. `list_locations`
**List Locations & TERYT Codes**

Resolve a place name to TERYT codes, or browse the TERYT hierarchy - the first step before search_transactions (pass the returned code as teryt=).
- search (a name): looks it up across all levels (voivodeship, county, municipality, precinct); each match carries its TERYT code, parent unit and exact follow-up calls; exact and prefix matches come first under 'Best matches'. Rows flagged rcn_district also accept the name in search_transactions(location=) and compare_locations; RCN district names with no TERYT code are listed separately. RCN district matches show their transaction count and date range, with a warning when the label covers only part of a gmina.
- parent (a code): browse children (none = the 16 voivodeships); parent wins when both are given.
Returns administrative units, never streets: for parcels on a street pass the name to list_parcels_in_area as street=. Prefer teryt where a name is ambiguous ('Wałcz' is both a county and a municipality).

**Parameters:**

- `parent` (string, optional) — TERYT parent code: 2-digit (voivodeship → counties), 4-digit (county → municipalities), 6-digit (municipality → precincts). Omit for all voivodeships.
- `search` (string, optional) — Place name, case- and diacritics-insensitive partial match (e.g. 'wejher' for Wejherowo); returns TERYT codes and any RCN district names. Ignored when parent is set.

---

### 6. `resolve_parcel`
**Resolve Land Parcel**

Resolve a land parcel to its cadastral identity using exactly ONE of:
- parcelId: a full cadastral id ('142907_2.0014.342/5' or the '-' form) or internal UUID.
- q: a full id, a UUID, or 'locality name + parcel number' (e.g. 'Sabnie 342/5'): the name is a gmina or cadastral precinct (obręb), matched exactly, case-insensitively; a gmina name plus a number also works for a gmina made of several precincts (e.g. 'Ełk 461/3'). An ambiguous name returns candidates, not a guess. NOT a street address: for that use list_parcels_in_area(street=, buildingNumber=).
- lat & lng: a WGS84 point inside the parcel (a road parcel is flagged: the point probably fell on the street).
- prefix: a cadastral id PREFIX (min 3 chars, e.g. '146518_8.01'), autocomplete only; limit (1-10, default 10) goes with it. Never by area: for parcels in a place or shape use list_parcels_in_area.
Returns matching parcels with district, area and coordinates; 'truncated' when capped.
not_covered: for a FULL id, we could not confirm the parcel live; in the DISCOVERY modes (name + number, coordinate) only "not among the parcels we hold" (near-complete, not live) - a fresh change or odd spelling is likelier than a missing parcel, so never report "no such parcel". not_computed = lookup did not finish, also not a finding. corpus_coverage says how much of the register was searched.
Then feed the id to search_transactions(parcelId) for its sale history. Free.

**Parameters:**

- `q` (string, optional) — Full cadastral id, UUID, or 'locality name + parcel number' (e.g. 'Sabnie 342/5'); not a street address.
- `parcelId` (string, optional) — Full cadastral id (slash or dash form) or internal UUID.
- `lat` (number, optional) — Latitude WGS84; pair with lng.
- `lng` (number, optional) — Longitude WGS84; pair with lat.
- `prefix` (string, optional) — Cadastral id prefix (min 3 chars), e.g. '146518_8.01'; not combined with the other modes.
- `limit` (number, optional) — Max results (1-10, default 10); only with prefix.

---

### 7. `get_parcel_report`
**Get Parcel Report**

The whole dossier for one land parcel in one call. Contains the parcel core (location, area, land use, designation); fourteen layers (flood, heritage, landslide, subsurface, surroundings, transit, general-plan zoning (POG), local plans (MPZP), buildings, building activity, agricultural eligibility, land/soil class, nature, road access); the parcel's transactions (newest first, up to 20); local price context (county and gmina median zł/m², last 12 months); municipal context (demographics, infrastructure signals); and a parcel-shape section (outline geometry only).
For a coordinate or 'locality + number' use resolve_parcel first; for a street address use list_parcels_in_area. For the plan or designation pass preset="zoning" (core, MPZP, POG, nearby-designation signal only); preset="mpzp" returns the core and the local plans only, preset="land_class" the core and the land-use and soil-quality classification only.
preset="mpzp": per plan its title, resolution, legal status, share of the parcel and check date; designations in the municipality's own wording. MPZP is not the general plan (POG): if the state is unknown, preset="zoning" adds POG and a nearby-deeds signal, not a finding on the designation.
preset="land_class": the land-use categories and soil grades entered for the parcel, whether any grade is in the protected I-III range, whether the parcel is inside a city boundary (changes the re-designation rule), and a re-designation note with the date the legal state was verified. They come back as SETS with no area, so the answer can never say which category prevails. Answered only where the county publishes the classification. Not legal advice.
Section states: covered; covered_no_data (checked, nothing found); not_covered (outside our data); not_computed (timed out - the report can be partial). The local-plan section answers in_plan / no_plan / unknown (unknown is never a claim that no plan exists). Context sections use full / low_sample / suppressed / no_data (shape: full / no_data). Long lists are capped with a count.
Reading it: the nearby designation signal comes from RCN deeds of neighbouring land, not the planning register - it describes the neighbourhood, not this parcel; confirm with the local plan (MPZP) or a zoning decision. Neither it nor the shape section says whether a parcel can be built on or divided. Construction age is an ESTIMATE with an interval (permit records start in 2016), often "not established".
Costs 45 API tokens (preset="zoning": 11), billed by outcome: an unresolvable parcel is refunded; a resolved one with no layer data pays only the 1-token core floor; with a covered layer, in full. preset="mpzp" and preset="land_class" cost 4 each; a checked negative (no_plan, covered_no_data) costs 1, and unknown, not_covered and not_computed are refunded.
Calls are rate-limited per API key (shared by parallel agents); on "Too many requests" wait the given seconds and retry sequentially.

**Parameters:**

- `parcelId` (string, required) — Cadastral id ('142907_2.0014.342/5' or '-' form) or internal UUID.
- `preset` (enum: full | zoning | mpzp | land_class, optional) — "zoning": planning sections only (11 tokens). "mpzp": local plans only. "land_class": land-use and soil classification only. Both single-section presets: 4 tokens, 1 when checked and nothing found.

---

### 8. `list_parcels_in_area`
**List Parcels in an Area**

List cadastral parcels in an area - the land plots themselves, NOT transactions (for deeds and prices use search_transactions with latitude/longitude or polygon). For an id prefix use resolve_parcel(prefix); for a coordinate or 'locality + number' use resolve_parcel (a street address goes here, via street= and buildingNumber=); for everything about one parcel use get_parcel_report.

Name the area (at least one): teryt (codes from list_locations); location (county, city or gmina NAME; a shared name is an error listing the candidates, never a guess); bbox; lat + lng + radiusKm (a circle; not with a bbox); polygon (alone).

Two answer shapes: the default LIGHT list (parcel id, district, centre point, held street address; 2 API tokens; cursor paging) and OUTLINES, with includeGeometry=true (needs a bbox) or a polygon (GeoJSON per parcel; 5 API tokens; no paging). A TRUNCATED outline answer is an arbitrary subset (not the first, nearest or largest): never report it as the area's parcel list, ask for a smaller area.

Light-list filters (not on outline calls) need a narrow scope - a bbox, a circle, a location name, or a teryt of at least 4 digits (county) - and do not name the area. minArea / maxArea (m²) = registered parcel surface.
- street: whole-word, case- and accent-insensitive ('Górna' does not find 'Podgórna'; a fragment finds nothing). Pass the NOMINATIVE ('Karmelickiej' answers empty). An empty page is free and carries close-name suggestions - read them before concluding anything.
- buildingNumber (needs street): exact ('12A' does not find '12a'), a flat part is ignored; RCN often records compound numbers ('84/92'), so '84' will not find '84/92'. If empty, official address points are tried (still exact); if both miss, the page is empty (free) and lists the numbers held on the street.
Most rural parcels have no street: outside towns use resolve_parcel (precinct name + parcel number); an empty street search in the countryside says nothing about the parcel. parcel_id is returned only to API-token / OAuth callers and paid or trial accounts.

Coverage gaps: (1) the cadastral data is near-complete but not live (fresh splits, merges or renumbering may be missing) for EVERY entrance: a short list or no truncation marker never means every parcel; each answer has a corpus_coverage block (null for bbox/circle/polygon). (2) bbox, circle and polygon miss the few parcels whose outline has an unreadable coordinate system; teryt/location list those with no location. A returned parcel is real; never read an empty or short answer as proof the land is not there.
Refused: area over 500 km², radius over 12.6 km, polygon over 500 vertices.

**Parameters:**

- `teryt` (string, optional) — TERYT code prefix (2/4/6 digits or finer), comma-separated for several. Wins over location.
- `location` (string, optional) — County, city, gmina or district name, resolved to its TERYT code ('Mokotów' = that Warszawa district; 'Kraków-Podgórze' = its parent county; a gmina name answers at municipality level).
- `bbox` (string, optional) — Bounding box "minLng,minLat,maxLng,maxLat" (WGS84), at most 500 km². Required for includeGeometry=true.
- `lat` (number, optional) — Circle centre latitude (WGS84). Needs lng and radiusKm.
- `lng` (number, optional) — Circle centre longitude (WGS84). Needs lat and radiusKm.
- `radiusKm` (number, optional) — Circle radius in km (max 12.6, the radius covering 500 km²). Needs lat and lng.
- `polygon` (effects, optional) — GeoJSON Polygon: [longitude, latitude] pairs, first and last point identical, max 500 vertices. Always returns outlines. Pass it instead of the other area parameters.
- `minArea` (number, optional) — Minimum parcel surface in m². Light list, narrow scope.
- `maxArea` (number, optional) — Maximum parcel surface in m². Same rules as minArea.
- `street` (string, optional) — Street name in the NOMINATIVE (min 4 letters or digits). Light list, narrow scope (teryt of at least 4 digits).
- `buildingNumber` (string, optional) — Building number, exact (a flat part is ignored); needs street. If nothing is found, drop the number and read the numbers off the street's rows.
- `includeGeometry` (boolean, optional) — Full outlines instead of the light row (5 tokens, not 2). Requires a bbox; a polygon returns outlines anyway.
- `limit` (number, optional) — Light list: up to 300 per page (more is capped), default 250. Outlines: up to 100, default 50.
- `cursor` (string, optional) — Cursor from the previous light-list answer for the next page; pass it back unchanged. Not for outline calls.

---

### 9. `compare_locations`
**Compare Locations**

Compare 2-5 districts side-by-side: median price/m², average area and transaction counts. Without dateFrom, medians span the full history, not current prices. Filters drop rows lacking the value unless 'unknown' is listed.
Matches names only: call list_locations(search=...) first and use names it flags as RCN districts (rcn_district) - other names (most TERYT unit names) silently return no data. Needs at least one filter besides districts (e.g. propertyType).

**Parameters:**

- `districts` (effects, required) — Comma-separated district names (2-5, unique), e.g. 'Mokotów,Wola,Ursynów'
- `propertyType` (enum: land | building | developed_land | unit, optional) — Property type: building = no land; house with plot = developed_land (recommended - API requires at least one filter)
- `marketType` (enum: primary | secondary | unknown, optional) — primary (developer) or secondary (resale); 'unknown' = only deeds with no market type. Primary or secondary drops records with no market type. Omit unless the user asks for one market.
- `unitFunction` (enum: residential | commercial | office | production | garage | other | unknown, optional) — Unit function; 'unknown' = none recorded. Garages only via 'garage'.
- `buildingType` (enum: residential | commercial | industrial | transport | office | warehouse | education_sports | farm_utility | hospital | other_nonresidential | unknown, optional) — Building type (KŚT); 'unknown' = none recorded.
- `ownershipType` (array of enum: land_ownership | perpetual_usufruct | cooperative_ownership | unit_sale | ownership | unit_ownership_with_appurtenant_right | building_ownership_with_appurtenant_right | unknown, optional) — Legal right (rodzaj prawa), multi-select; 'unknown' = none recorded.
- `mpzpDesignation` (string, optional) — MPZP designation, exact token; comma = OR ('MN,MW'); 'unknown' = none recorded. Unknown codes warn with the code list.
- `transactionType` (array of enum: free_market | auction | non_auction | subsidized | public_purpose | foreclosure | unknown, optional) — Multi-select. For market analysis ALWAYS set it to drop non-market deeds (subsidized, foreclosure, public_purpose); untyped rows drop out unless 'unknown'.
- `minPrice` (number, optional) — Minimum price in PLN
- `maxPrice` (number, optional) — Maximum price in PLN
- `dateFrom` (string, optional) — Start date (YYYY-MM-DD)
- `dateTo` (string, optional) — End date (YYYY-MM-DD)
- `minArea` (number, optional) — Minimum area in m²
- `maxArea` (number, optional) — Maximum area in m²
- `street` (string, optional) — Street name filter
- `rooms` (array of enum: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8plus | unknown, optional) — Rooms (izby), residential units only, multi-select ('8plus' = 8+); 'unknown' = no count or 0.
- `floor` (array of string, optional) — Unit floor as recorded in RCN, multi-select: integers (ground floor is 1 in most counties, 0 in some; negatives = basement), 'Nplus', 'unknown' (no floor). Not building storeys.
- `includeDemographics` (boolean, optional) — Add a GUS BDL block per district (county-level: density, wages, unemployment, median age, price-to-income); districts not resolving to a county are omitted.

---

### 10. `get_demographics`
**Demographics & Local Statistics**

Local statistics for a Polish location from GUS BDL (Poland's Central Statistical Office): ~50 indicators across 11 categories (population, economy, housing, planning, infrastructure, environment, safety, education, prices) plus a few derived metrics.
Address by location or teryt (codes from list_locations); neighborhoods/osiedla are NOT addressable. Returns the requested level PLUS all parent levels. Cost: 1 token.

**Parameters:**

- `location` (string, optional) — City, county, gmina or district name (e.g. 'Warszawa', 'Wieliczka'): city/county → county level, gmina → that gmina, a Warszawa district ('Mokotów') → that district, another city's delegatura ('Kraków-Podgórze') → its parent county. Shared name → candidates; pass one as teryt. Use this OR teryt.
- `teryt` (string, optional) — TERYT: 2-digit voivodeship (14), 4 county (1465), 6 or 7 gmina (1465011). 7th digit: 3 = urban-rural gmina overall, 4/5 = urban/rural part only, 8 = Warszawa district (1465108 = Śródmieście). Wins over location.
- `year` (number, optional) — Single year (2003-present); exclusive with yearFrom/yearTo. Omit for the latest year per indicator.
- `yearFrom` (number, optional) — Start year for a time series (min 2003).
- `yearTo` (number, optional) — End year for a time series (max current year + 1).
- `category` (array of enum: demographics | economy | economy_macro | housing | planning | infrastructure | environment | safety | re_market | education | prices, optional) — Categories to return; omit for all.

---

### 11. `get_infrastructure_signals`
**Infrastructure Signals**

Signals that a Polish municipality is about to build infrastructure, from three public sources: tenders in the national procurement bulletin (rolling 12 months), membership in an agglomeration of the national urban waste-water programme, and the municipality's planned capital expenditure from its multi-year forecast.
State these limits when reporting: the bulletin has only contracts BELOW EU thresholds (from 2021), so the largest investments are invisible; a tender is attributed to the contracting authority's SEAT, not the works location, so the counters include municipal authorities only while the notice list shows every authority with a flag. Absence of tenders is NOT evidence that a municipality is not investing. Cost: 1 token.

**Parameters:**

- `location` (string, optional) — City, county, gmina or district name (e.g. 'Warszawa', 'Krotoszyn'): city/county → every municipality in the county, gmina → that gmina alone, a Warszawa district ('Mokotów') → that gmina, another city's delegatura ('Kraków-Podgórze') → its parent county. Shared name → candidates; pass one as teryt. Use this OR teryt.
- `teryt` (string, optional) — TERYT code (from list_locations): 6 or 7 digits = one municipality (e.g. 146501), 4 digits = a county aggregate (e.g. 1465). Wins over location.

---

### 12. `estimate_value`
**[Beta] Apartment Value Estimate**

[Beta] Estimate an apartment's market value from comparable registered transaction prices near a point. An orientation estimate, NOT a certified appraisal: it ignores condition, finish standard and floor.
Address by lat + lng OR parcelId (the parcel centroid is used) - exactly one. area (usable m², 10–250) is REQUIRED.
Returns the point estimate, a likely and a wide range, a confidence band, the comparable count and an as_of date (lags by county: NOT comparable across cities with different as_of).
Apartments only; for a building plot or farmland use estimate_land_value. Too few comparables → no estimate. Costs 5 API tokens, refunded when none is produced. Price stats exclude fractional-share deeds, non-market deeds and deeds whose price also covers other property and cannot be split off.

**Parameters:**

- `lat` (number, optional) — Apartment latitude (WGS84); pair with lng. This OR parcelId.
- `lng` (number, optional) — Apartment longitude (WGS84); pair with lat. This OR parcelId.
- `parcelId` (string, optional) — Full cadastral id (slash or dash form) or internal UUID; the parcel centroid is used. Instead of lat/lng.
- `area` (number, required) — Apartment usable area in m² (REQUIRED, 10–250).
- `rooms` (number, optional) — Room count (1–10); narrows comparables to ±1 room.
- `market` (enum: primary | secondary, optional) — Restrict comparables to the primary (new-build) or secondary market.
- `includeComps` (boolean, optional) — Echo the comparables weighed (default true); false = estimate only.

---

### 13. `estimate_land_value`
**[Beta] Land Value Estimate**

[Beta] Estimate an undeveloped plot's market value from comparable registered transaction prices near a point. An orientation estimate, NOT a certified appraisal.
Address by lat + lng OR parcelId (the parcel centroid is used) - exactly one. area (m², 100–1000000) is REQUIRED with lat/lng; with parcelId it defaults to the cadastre area. landType (plot or agricultural) is chosen by the caller.
Returns the estimate per m² and per hectare, a likely and a wide range, a confidence band, the comparable count and an as_of date (lags by county: NOT comparable across areas with different as_of).
Comparables are chosen by the designation recorded in the transaction register (not a local zoning plan), so this does not assert the plot is buildable. Undeveloped land only. Too few comparables, or an undeterminable area → no estimate. Costs 5 API tokens, refunded when none is produced. Can be switched off for maintenance ("temporarily unavailable"). Price stats exclude fractional-share deeds, non-market deeds and deeds whose price also covers other property and cannot be split off.

**Parameters:**

- `lat` (number, optional) — Plot latitude (WGS84); pair with lng. This OR parcelId (area then required).
- `lng` (number, optional) — Plot longitude (WGS84); pair with lat. This OR parcelId (area then required).
- `parcelId` (string, optional) — Full cadastral id or internal UUID; the parcel centroid is used. Instead of lat/lng.
- `area` (number, optional) — Plot area in m² (100–1000000). REQUIRED with lat/lng; with parcelId read from the cadastre when omitted.
- `landType` (enum: plot | agricultural, optional) — Comparable segment: plot (building plot, default) or agricultural (farmland); the caller chooses.
- `mpzpDesignation` (string, optional) — Narrow comparables to a recorded land-designation token (e.g. 'budownictwoMieszkanioweJednorodzinne'); 'unknown' = none recorded.
- `includeComps` (boolean, optional) — Echo the comparables weighed (default true); false = estimate only.

---

### 14. `get_transaction_layer`
**Transaction Layer Detail**

Detail of one layer for one transaction taken from a search result (search_transactions): buildings, flood, heritage, landslide, subsurface, roads, surroundings, transit, permits, planning, farmland, nature or properties. One layer per call - call again with another layer for more. For a parcel without a transaction use get_parcel_report.
Cost: 4 tokens per call, refunded when the layer holds nothing (buildings: not refunded; planning: refunded unless covered; properties: refunded when the deed data is not loaded or the id is unknown).

**Parameters:**

- `transaction_id` (string, optional) — Transaction id (UUID) from a search result. Required (or transactionId).
- `transactionId` (string, optional)
- `layer` (enum: buildings | flood | heritage | landslide | subsurface | roads | surroundings | transit | permits | planning | farmland | nature | properties, required) — Layer to read, each with its limit: buildings = footprint, storeys, est. floor area; needs a result with building data; age is a permit-based estimate, not a registry date. flood = worst hazard category, type, plot share, scenarios; none mapped is never 'safe'. heritage = listed monument or protected zone, plot share; indicative, none detected is never 'not listed'. landslide = mapped slide or at-risk zone, plot share; a mapped area, not a slide on the parcel; none is never 'safe'. subsurface = mining terrain and groundwater reservoir overlap; advisory (verify with the mining authority); a reservoir alone restricts nothing. roads = distance to nearest public road, any road, motorway, access indicator; geometry, not legal access or easements. surroundings = distances to cemetery, landfill, sewage plant, industrial area, large plant, livestock farm, high-voltage lines; null = none in range, never a guarantee. transit = nearest stop by mode within 1-3 km from open GTFS data; none is never 'no transit'. permits = permits and works notifications since 2016 per case (no outcome, no pending cases); coverage covered/covered_no_data/not_covered; empty never confirms nothing was planned; around a point: get_permits_in_area. planning = general-plan (POG) zoning, not a local plan (MPZP); not_covered is never proof of no plan. farmland = agricultural eligibility area, not soil class; none is never proof the land is non-agricultural. nature = forest within 2 km and protected areas, building restriction; empty is never permission to build. properties = every property of the transaction with its share, price and objects (parcels, buildings, units), as three tables under the column names of the XLSX deed sheet; no deed signature; at times unavailable, and then the tool says so.

---

### 15. `get_permits_in_area`
**Building Permits Within a Radius**

List the building permits and works notifications registered since 2016 within a radius of a point - issued decisions only, located by parcel (parcel coverage is near-complete, not total) - to see what is being built nearby.
Returns cases newest first, NOT nearest first (a permit and a notification for one investment are two cases), plus an aggregate by year and statutory object category over ALL matched cases (do not add it up across pages) with the permit/notification split and building volume. truncated = more cases than the limit: pass the returned cursor back with the same filters.
Examples: apartment blocks → categories=[XIII]; drop utility-network noise (XXVI can be most of a list) → excludeCategories=[XXVI]; utility works as a sign that land is being serviced for development → categories=[XXVI]. For "how many / how much" pass aggregateOnly=true (same price). The list is by date: for what is closest use a smaller radiusKm (e.g. 0.3) instead of paging; radiusKm is 0.1–2 (default 2), for a wider area make several calls for neighbouring centres.
Reading it: decision outcomes (granted or refused) are not held; notifications only where accepted without objection; pending cases not at all. Cases filed before a split or merge may be missed, a number with a sheet segment may match less exactly; a [...] note on a row qualifies its location: verify it. The answer states how many parcels we hold in the circle (0 with no cases and no category filter = no data for these dates and works type) and the last refresh date (periodic, not live). A volume marked suspect stays in the sums. A short or empty list is never a statement that nothing is being built. A query over the time limit returns an error asking for a smaller radius.
Coordinates: for a parcel use resolve_parcel (or resolve_parcel(prefix)); for a street list_parcels_in_area(location, street) and a returned row's centre point; otherwise from the user - never guess them.
Cost: 5 API tokens per call, also for an empty list; each page is a separate call. Can be switched off for maintenance ("temporarily unavailable").

**Parameters:**

- `lat` (number, required) — Circle centre latitude (WGS84, Poland); never guessed.
- `lng` (number, required) — Circle centre longitude (WGS84, Poland); never guessed.
- `radiusKm` (number, optional) — Radius in km, 0.1–2 (default 2).
- `dateFrom` (string, optional) — Window start, YYYY-MM-DD (decision date; intake date for notifications). Default two years back; earlier than 2016-01-01 counts as 2016-01-01.
- `dateTo` (string, optional) — Window end, YYYY-MM-DD, inclusive, not before dateFrom. When older than two years, pass dateFrom as well.
- `intent` (enum: multi_family | single_family | all, optional) — multi_family = categories [XIII], single_family = [I] (incl. semi-detached and terraced), all = no filter (default). Not with categories.
- `categories` (array of enum: I | II | III | IV | V | VI | VII | VIII | IX | X | XI | XII | XIII | XIV | XV | XVI | XVII | XVIII | XIX | XX | XXI | XXII | XXIII | XXIV | XXV | XXVI | XXVII | XXVIII | XXIX | XXX, optional) — Keep only these object categories (Roman numerals I–XXX). Not with intent other than all; must not overlap excludeCategories.
- `excludeCategories` (array of enum: I | II | III | IV | V | VI | VII | VIII | IX | X | XI | XII | XIII | XIV | XV | XVI | XVII | XVIII | XIX | XX | XXI | XXII | XXIII | XXIV | XXV | XXVI | XXVII | XXVIII | XXIX | XXX, optional) — Drop these object categories (cases without a category stay). Must not overlap categories.
- `worksType` (enum: new_construction | all, optional) — new_construction (default) or all (adds extensions, demolitions and other works).
- `limit` (number, optional) — Cases in the list, 1–200 (default 50).
- `cursor` (string, optional) — Cursor from the previous answer (next page); pass it back unchanged with the same filters. Not with aggregateOnly.
- `aggregateOnly` (boolean, optional) — true = only the aggregate (year × category counts, split, volumes), no case list. Same price; not with cursor.

