# 2.61.0 design note: shared RV suitability engine

Written 2026-12-16. Release A of the four-release MVP sequence the owner approved. Codex reviewed the note at 85751a0 the same day and approved implementation with the corrections recorded in "Codex review" below. Those corrections supersede the sections above where they differ. Merge and deploy need the owner's approval at an exact head.

## Goal
A camper saves "fifth wheel, 35 ft" once. Every place the app shows a campground gives the same answer for that rig, from the same evidence, with the same words.

## Baseline, measured on main (2.60.4) and the Recreation.gov export of 2026-12-16
- 61,742 overnight campsites in 1,631 catalogue campgrounds. 49,435 permit some RV-type equipment, in 1,369 campgrounds.
- FIFTH WHEEL is named on 8,060 sites and has a positive length on 3,723, in 267 campgrounds.
- At 35 ft: 996 campgrounds have a site by today's rule (largest length across all RV equipment). 105 have a site with a 35 ft fifth-wheel entry.
- On 1,289 sites the fifth-wheel maximum is below the figure the app uses today.
- 278 electric sites in 54 campgrounds read as no electric.
- One decision function, `matchingSites` in `data-quality.js`, over a signature `[length_ft, hookup_bits, count]`. Callers: `app.js` (Filters), `data-loader.js` (popup), `routes.js` (route discovery), `trail-area-camps.js` (Trail-first).
- Sizes: `search-index.json` 9,017,451 bytes, 2,006,438 gzipped. `ridb-sites.json` 220,794 bytes, 46,611 gzipped.
- The rig profile already stores campsite fit length and travel combination length separately. Its category offers Any, Tents and Trailers only.

## Decisions

### 1. Evidence per campsite
`scripts/build_ridb_sites.py` writes one record per site class (identical sites grouped, with a count):
- role: visitor, nonvisitor or unknown
- access: drive-in, walk-in, boat-in, hike-in, tent-only, group
- a maximum per equipment type the source names: rv, trailer, fifth_wheel, pickup_camper, pop_up, camper_van. Absent is not zero. Zero is missing.
- vehicle length (Max Vehicle Length) and driveway length, each on its own
- electric: no, yes with amperage, or yes with amperage unknown. Water. Sewer.
- up to five campsite ids per class as evidence, and the full list in a build report outside the published files

Hookups count only on explicit positives. Electric by type comes from an exact list of site types (STANDARD ELECTRIC, RV ELECTRIC, TENT ONLY ELECTRIC, GROUP STANDARD ELECTRIC, EQUESTRIAN ELECTRIC and the rest of the export's ELECTRIC types). No substring test. A type that says electric with no amperage is electric, amperage unknown. A type and an attribute that disagree make the site's electric status conflicting.

### 2. Role, and the campsite API
The export is the primary source. It has no status column, so it cannot tell a host or payment row from a visitor site.
- New `scripts/fetch_ridb_site_status.py` reads the campsite API for catalogue campgrounds that have at least one MANAGEMENT row (667 today). Build time only.
- Cache: `data/sources/ridb-site-status.json`, per campground, with retrieval time, URL and the fields read (type, status, reserve type, name). One request at a time, a pause between requests, back off on 429, stop on 403. A failed or empty read keeps the last validated entry. The file is replaced atomically. The app never calls the API.
- Rule: nonvisitor when the type is MANAGEMENT and the cached status is "Not Reservable Management", or the name is a host, payment or placeholder name (HOST, S&P, ScanPay, Scan and Pay, XXX). A MANAGEMENT row with neither is role unknown. A visitor first-come site (status "Not Reservable", normal type) is a visitor site.
- Nonvisitor rows are not sites. Unknown-role rows are never a fit and are counted as unknown.

### 3. Facility restrictions
- `data/campsites/facility-restrictions.json`, reviewed entries in the style of the review holds: campground id, kind (length cap in feet, combined length applies, turnaround or access wording), the quoted sentence, source URL, date, reviewer.
- A number enters only through a reviewed entry. Nothing is extracted from prose by code.
- First entries are the fixtures (Riverside, Soldier Creek, Granite Flat, Bogan Flats, Quaking Aspen, Mammoth Pool) and the Gunnison pilot campgrounds.
- For every other campground the builder sets one flag when the facility text mentions a vehicle length or turnaround limit. The flag shows "this campground publishes a vehicle restriction" with a link. It changes no verdict.

### 4. The decision
`DataQuality.suitability(listing, rig)` in `data-quality.js`. `rig` is the saved profile: type, campsite fit length, travel combination length, hookups. It returns two separate answers.

Campsite suitability, per site class, first match wins:
1. Nonvisitor: not counted.
2. Role unknown: unknown.
3. Walk-in, boat-in, hike-in or tent-only: does not fit.
4. The rig's own equipment type has a positive maximum: fits when the length is within it, otherwise does not fit.
5. The rig's type is absent or zero and another RV type has a positive maximum that covers the length: "length fits, fifth wheel not documented". This is unknown, shown as its own class.
6. No RV equipment evidence: unknown.
Then, for a site that fits by rule 4:
- vehicle length is positive and shorter than the rig: conflicting evidence
- a reviewed facility cap is shorter than the rig: conflicting evidence
- driveway is shorter than the rig: fits with a caveat
- selected hookups are not all explicit positives: does not fit for hookups. Conflicting electric evidence: conflicting.
A campground's answer is its best class in this order: fits, fits with a caveat, length fits and type not documented, conflicting evidence, unknown, does not fit. Counts for every class are kept.

Approach suitability, per campground, separate from the site answer: "restriction published" when a reviewed entry or the flag exists, otherwise "not documented". Travel combination length is compared only where a reviewed entry says the limit includes the tow vehicle. If the profile has no combination length, that is a caveat. Road access is not assessed in this release. It belongs to 2.62.0.

Missing or contradictory evidence never yields "fits".

### 5. One engine, every surface
- `matchingSites`, `sitesFitting` and `siteLengthGaps` are removed. Filters, the popup, Trail-first, route discovery and offline results call `suitability` and one shared label function. A test fails if any other file computes a fit.
- Filters with a saved rig list: fits, fits with a caveat, and length fits with type not documented, each labelled, in that order. "Include listings with no documented RV length" keeps its meaning for unknown. Conflicting evidence is listed only with that box ticked, and is labelled.
- The index keeps the old `g` signature for one release beside the new field, so a cached 2.60 page reading a fresh index still works. `g` is removed in 2.62.0.

### 6. My Rig and Filters
- Rig type becomes: Any, Tent, Travel trailer, Fifth wheel, Motorhome, Truck camper, Pop-up, Camper van. Each maps to one export equipment name.
- Profile schema version 2. A version 1 profile and a version 1 import are read and upgraded: "trailer" becomes Travel trailer.
- Filters gets the same rig type control. The OpenStreetMap tent and caravan tags stay as a separate, labelled line of evidence on the card. They no longer decide a length fit.

## Acceptance
Fixtures first, failing on main, before the engine is written.
- Fifth wheel: a site with trailer 40 and fifth wheel 30 does not fit a 35 ft fifth wheel. A site with trailer 40 and no fifth-wheel entry is "length fits, fifth wheel not documented".
- Elk Creek, Clearwater NF (`ridb:234505`, Idaho; not the Gunnison pilot's Elk Creek, `ridb:234053`, Colorado): 13 sites for 35 ft with electric, amperage unknown, as a length and electric test with rig type Any. For a fifth wheel the answer is whatever its fifth-wheel entries say. Sites 005 and 011 carry the 35 ft driveway caveat.
- Positive: One Mile 26642 at 15 amp. Matterhorn 9166 at 30 amp with water and sewer. A visitor first-come site counts.
- Negative: Electricity Hookup 0. Full Hookup False, 0, None. STANDARD NONELECTRIC. A management, host, ScanPay or XXX row with RV equipment. A tent-only row with RV equipment. A zero maximum.
- Conflict, never "fits": Riverside's 30 ft cap. Soldier Creek vehicle against equipment lengths, both directions. Quaking Aspen. Wolf Creek's 99 ft group sites stay group scope.
- Counts: Rattin 3 at 20 ft and 0 at 30 ft. Stevens Creek's payment row is not a site.
- Same verdict and wording for each fixture in Filters, the popup, Trail-first, route discovery and offline, at desktop and phone sizes.
- API cache: a failed refresh leaves the cache byte-identical. A build with no cache entry for a campground marks its MANAGEMENT rows unknown. The app makes no request to recreation.gov.
- Every published id resolves. A listing with no site data is byte-identical apart from nothing: it gains no field.
- Both input orders of the catalogue give the same index.

## Measured and reported with the PR
- Coverage before and after, for a 35 ft fifth wheel and for a 35 ft rig of any type: campgrounds and sites in each class, nationally and within the Gunnison pilot area.
- The list of campgrounds whose answer changes, with the reason.
- Performance: time for one filter pass over the full catalogue, before and after, on desktop and a throttled phone profile. Budget: no more than 20 percent slower.
- Offline data size: raw and gzipped index and site file, before and after. Budget: no more than 150 KB gzipped added. If the per-type evidence exceeds it, the index carries the verdict inputs for the six equipment types only and the card loads the rest on demand.

## Not in this release
Road and approach evidence, destinations, drive times (2.62.0). Hikes (2.63.0). Itinerary and phone handoff (2.64.0). Site data for campgrounds that have none. Corrections to individual campground records beyond the fixtures.

## Risks
- Fifth-wheel coverage is thin: 267 of 1,369 campgrounds name it. Most answers for a fifth wheel will be "length fits, fifth wheel not documented". That is honest and must read clearly, or the feature looks empty.
- The campsite API is unofficial. If it becomes unavailable the cache ages. The build reports the age of each entry and marks rows unknown past a stated age.
- Index size and filter time. Measured before the PR opens, with the fallback above.

## Open points for Codex
1. Whether a Full Hookup value of 30 or 50 proves water and sewer, or electric only. 1,219 sites.
2. Whether "length fits, fifth wheel not documented" should be listed by default or only with the unknown box ticked. This note lists it by default, labelled.
3. Whether status "Not Available" on a MANAGEMENT row (Mammoth Pool's numbered sites) is nonvisitor or unknown. This note says unknown.

## Codex review (2026-12-16, at 85751a0)
Implementation approved on this PR. These decisions supersede the text above where they differ. The failing fixtures are in `tests/suitability.test.js`, `tests/rig-profile-v2.test.js` and `scripts/tests/test_ridb_suitability.py`.

Answers to the open points
1. Full Hookup with a recognized positive amperage (15, 20, 30, 50, 100) or the text "Full Hookup" is electric, water and sewer, with only the stated amperage recorded. Electricity Hookup alone is electric only. Zero, false, none, blanks and unfamiliar values prove nothing. An explicit contradiction is a conflict for that utility. Unknown amperage never satisfies a specific amperage.
2. Other-equipment matches are a separate, collapsed group by default, worded "N other campgrounds list 35 ft for other equipment. Fifth-wheel limits unknown." They are excluded from match totals and from base or backup selection, reachable with one tap, and never called "length fits".
3. MANAGEMENT with status "Not Available" is role unknown. Unknown roles never count as visitor inventory, qualifying sites or alternatives. Status is matched on facility id and campsite id together, and on the type. A missing or expired status never upgrades an ambiguous row.

Corrections
1. All constraints are evaluated on the same visitor site. An explicit no beats an unknown. A different clean site can still qualify the campground. Counts per class are kept and qualifying site counts are shown.
2. Limits resolve before a clean answer. A reviewed cap excludes a longer rig even when a site lists more, and the discrepancy is named. With a combined-length rule the travel combination is compared with the vehicle limit and the trailer with its equipment limit. A missing combination length needs verification. Unreviewed restriction text warns only.
3. Any type plus a length is a documented-length search with no equipment approval. Tent searches keep their meaning. Group sites stay out of individual results. Elk Creek, Clearwater NF (`ridb:234505`, Idaho), at 35 ft with electric shows 13 candidates with unknown amperage and a driveway note on 005 and 011, and never 13 fifth-wheel fits. A saved generic trailer stays generic.
4. One criteria object from the active filters feeds every surface. `toFilters` carries the travel length. Trail-first reads the active filters, not the saved profile directly.
5. Decision evidence is offline and bound to one generation. `ridb-sites.json` keeps `version: 2` with its old fields for one release and adds `v`, `lim` and a top-level `generation`. The index carries the same classes and the same generation. A listing whose generation differs from the loaded file is "unavailable", not a fit. Opening a card never changes a verdict.

Final encoding
- Site class: `[count, [rv, trailer, fifth_wheel, motorhome, truck_camper, pop_up, camper_van], vehicle_ft, driveway_ft, electric, water, sewer, flags]`.
- Equipment: -1 not named, 0 named with no length, above 0 feet. Motorhome reads its own entry and then generic RV. Every other type reads only its own entry.
- Electric: -2 conflict, -1 explicit no, 0 not stated, 1 yes with unknown amperage, above 1 the amperage. Water and sewer: -2, -1, 0, 1.
- Flags: 1 walk-in, 2 boat-in, 4 hike-in, 8 tent-only, 16 group, 32 role unknown. Nonvisitor rows are left out of `v` and listed in the build audit report.
- `lim`: `cap` (reviewed feet), `combined` (1 when the reviewed limit includes the tow vehicle), `warn` (1 when facility text mentions a length or turnaround limit and no reviewed entry exists).
- Verdict order for a class: no, conflict, unknown or alternative, caveat, fits. A campground takes its best class: fits, caveat, alternative, conflict, unknown, no. With no RV class the state is "no_data". Old data with only `g` is "unavailable".
