# Release 2.60.2: BLM primitive campsites published

Third release of the 2.60 plan (`docs/PLAN_2.60.0.md`, workstream A, source 1). It publishes the points captured in 2.60.1.

## Result
- 1,386 captured points. 10 are held for a coordinate conflict. 1,376 are published, one listing each.
- Catalogue: 33,515 listings before, 34,891 after. Every one of the 33,515 earlier rows is byte-identical. 0 ids lost, 0 moved, 0 claimed twice (`scripts/check-id-continuity.js`).
- Fee class of the 1,376: 1,277 free, 99 paid. All typed dispersed.
- States, assigned by Census polygon: OR 743, CO 276, UT 102, ID 81, WY 56, CA 27, AK 26, MT 22, NV 18, WA 11, NM 8, AZ 6.
- Gunnison acceptance (plan section 2): within 25 mi of 38.465, -106.943 the index holds 63 BLM points, all free and dispersed, 41 named "Hartman Dispersed Campsite". Targets were 60 and 35.

## Review instructions and how each was met
1. Hold the ten coordinate conflicts. `scripts/build_agency_states.py` quarantines a record carrying `coordinate_conflict` with reason `coordinate_conflict`. The ten are in `data/sources/agency-quarantine.json` and in no published file.
2. Assign states geographically. The capture leaves `state` empty and the builder places each point with the same Census polygon containment used for other agency records. `blm_admin_state` keeps the managing office. 11 points managed by the Oregon office publish in Washington.
3. GlobalID validation. A GUID is accepted with both braces or with neither. One brace, surrounding characters, a trailing newline, non-text values and the all-zero GUID are rejected, and the row is quarantined. A damaged `Original_GlobalID` is dropped and the row kept. Braces and letter case do not make a different record: a repeat raises.
4. One listing per BLM point, deterministic in both directions. See below.

## Unintended consolidation
Independent review found that the index builder turned 1,376 eligible points into 1,342 listings in one order and 1,341 in the other, with 55 ids changing hosts.

Cause: `cleanAndDedupeGeoJSON` joins records with the same normalized name within 300 m. BLM publishes each primitive campsite as its own point and many share a name, such as "River Camp" or "Shoreline Camping (Dispersed)". The join is not transitive, so the surviving host depended on read order. In my reproduction 69 points became aliases, 39 of them of listings from other sources.

Fix: a record whose id starts with `blm-site:` has its own point identity. It never joins another record by name and distance, and no record joins it. The same record read from two files is still one listing. The rule is in the shared function, so the index build and the browser follow it alike. A verified duplicate between a BLM point and another listing is left for the identity ledger in 2.60.3 to 2.60.5. It is not inferred here.

The normalizer also binds the type: a `blm-site:` record is dispersed only when its own `FET_SUBTYPE` evidence is one of the four complete primitive campsite texts and matches its fee wording. Otherwise it is typed other.

Evidence
- Index build: 1,376 `blm-site:` rows, each with empty `legacy_ids`. No other row lists a `blm-site:` alias. No redirect names one.
- `scripts/check-browser-identity.js`, default and reversed load orders: 34,891 listings in each, 0 canonical, source id, claim, missing or extra differences.
- Reversed state files through the index builder: the same listing ids, and every BLM row byte-identical.
- Reversed state files and reversed records within each file: every BLM row byte-identical, and no BLM alias.
- Without the BLM points, every other row is byte-identical to the build with them.

## An order dependence that predates this release
With state files read in reverse, 6 non-BLM rows differ in coordinate precision or elevation. With records also reversed, 161 differ and 5 more listings appear. The same counts occur with every BLM point removed, so they come from the existing name and distance join, not from this release. They are not changed here. They belong to workstream B.

## Other changes
- `scripts/build-listing-history.js`: `blm-site:` ids have their own health scope, `blm_sites:US`.
- `scripts/record_health.js` and `data/health.json`: new source "BLM primitive campsites", seeded from the capture date. The file's `generated` time is unchanged, because no source was refreshed by this edit.
- `.github/workflows/fetch-campsite-data.yml`: the weekly and the reviewed agency refresh run the new fetcher, record its health and commit its file. `check-catalogue-identity.yml` also runs when the capture or the agency builder changes.
- `scripts/build-search-index.js`: `buildFromDirectory` takes optional `order` and `features` functions so tests can prove the rows do not depend on read order. Builds pass neither.
- Every `data/campsites/agency/*.geojson` file changes by its `sources` header, which now names the new capture.
- Version 2.60.0 to 2.60.2. 2.60.1 changed no app file and carried no version stamp. Service worker cache `kt-v112` to `kt-v113`. Release note in `updates.html`, with Spanish and French, no native review.

## What a visitor sees
A BLM point reads "Cost: Free (source reported)" with BLM's own subtype wording quoted, "Type: dispersed" and its coordinates. The layer has no field for site length, amenities, season or stay limit, so none of those fields is set. Fit my rig never calls a point a fit. It counts them, and labels them when included.

444 of the 1,386 captured points carry a BLM description. The listing quotes it as written and attributed. Some descriptions mention access limits, amenities, prices or seasons. That text is not parsed into amenity, fee or season fields, and the popup says so. An earlier draft of this note and of the release note said BLM supplies no amenity or seasonal information. That was wrong and is corrected in both.

## Limits
- GlobalID stability is still unverified. Two captures on 2026-12-15 returned the same 1,386 ids and identical bytes. That shows nothing about change over weeks. A changed GlobalID now stops the fetch and keeps the saved capture until an owner review. See round 1, item 2.
- "No Fee" is BLM's class for the point. It was not checked against field office pages.
- Points that duplicate an existing OpenStreetMap or Recreation.gov listing show as two listings until the identity ledger links them.
- 673 points carry a BLM page link. The rest link to the general BLM camping page.

## Tests
- `scripts/tests/test_blm_sites.py`: GUID edge cases and repeats.
- `scripts/tests/test_agency_states.py`: a conflict is held, the managing office is not the state, and the committed agency files hold every eligible point in its geographic state.
- `tests/deterministic-identity.test.js`: chained same-name points in three input orders, the browser path, and the real catalogue rebuilt forward, with reversed states, with reversed records and without the BLM points.
- `tests/data-quality.test.js`: type and fee only from the complete subtype text.
- `tests/trail-area-camps.test.js`: the Gunnison acceptance against the published index, and rig fit never calling a BLM point a fit.
- `tests/listing-history.test.js`, `tests/health.test.js`: the new scope and source.

## Independent review, round 1 (head 52ae8b6)
Codex found four defects and two corrections. Each defect has a test.

1. Access restrictions hidden. 108 published points carry access wording in their own BLM description: 43 river access only, 20 walk-in, 14 boating visitors only, 11 hiking visitors only, 3 hiking or boating visitors, 17 naming four-wheel drive (15 "accessible only by 4WD High Clearance Vehicle", 2 "4X4 is highly recommended"). The popup showed "Access not verified" and a Directions link.
   - The normalizer now records `access_restriction` for a `blm-site:` record from its own `DESCRIPTION`: the kinds, the text as written, the source, field, record id and import date. It is never set for another source.
   - The popup shows "Access, in BLM's words:" with the quoted text and attribution directly under the name, above every action. The "Access not verified" line is not shown for these.
   - Where BLM describes arrival by river or on foot, no driving route is offered. The link reads "Map point (no driving route)" and opens the point, not directions. Where BLM names four-wheel drive, the link reads "Directions (BLM names 4WD)" with a note that directions do not check the road or the vehicle.
   - The same rule applies to saved stops: the per-stop link and the saved-stop popup. Round 2 found the whole-trip route still built a driving link. See round 2.
   - Trail-first discovery offers no "Check drive time" for those sites. The index row carries the kinds as `m.x` for this.
   - Every other BLM description is quoted too, attributed, with a line that KampTrail does not use it in filters.
2. A changed GlobalID could retire a listing for good. An archived id is never reactivated, so a changed GlobalID, a deleted row or a temporary quarantine each retired a live listing while continuity passed.
   - The fetcher now refuses to replace the saved capture when any captured id is no longer a valid record, and keeps the saved data. This covers a deleted row, a changed GlobalID and a row that is newly quarantined for subtype, name or coordinates.
   - The history builder refuses to archive a `blm-site:` id that left the catalogue. This is the backstop for a point that is newly held by the agency builder.
   - Both accept an id only when `data/sources/blm-sites-reviewed-removals.json` lists it with a reason, a reviewer and a date. The file does not exist today, so nothing can be retired without an owner review.
   - In the weekly job a stopped fetch is recorded as failed and the saved points stay published. In the reviewed agency refresh it stops the run before any commit.
3. Unsupported booking claim. The 11 reservable points said "Reservable on Recreation.gov". BLM's record names no provider. They now read "BLM lists this site as reservable. Its record does not name where to book. Ask the BLM field office." Other sources keep their wording.
4. Duplicate GlobalID. A valid row and a row that would be quarantined could share a GlobalID. Uniqueness is now checked across every row with a readable id before any row is set aside, in either input order.

Corrections: the blanket statement about amenities and seasons, above. The reviewed agency refresh recorded BLM point freshness twice. It now records it once, after the fetch, where the history builder needs it.

Not changed: the non-BLM ordering differences, left for the duplicate-resolution workstream.

Tests added: `tests/data-loader.test.js` renders the popup for every published BLM point and checks wording, attribution, position above the actions, the link kind and the reservable text, with the counts 43, 20, 14 and 11. `tests/data-quality.test.js` covers the wording patterns and the link choice. `tests/trail-area-camps.test.js` and `tests/browser/trail-areas.spec.js` cover the Trail-first list. `scripts/tests/test_blm_sites.py` covers a deleted row, a changed GlobalID, three kinds of new quarantine, the review file and GlobalID repeats across quarantined rows. `tests/listing-history.test.js` covers the archive stop.

## Independent review, round 2 (head 076b6df)
Codex found four more defects and one count to correct. Each defect has a test.

1. Whole-trip directions bypassed the restriction. With Dolores River Camp 6 saved, the whole-trip panel warned and then built a Google Maps driving link, and "Calculate road route" sent the campsite's coordinates to the router.
   - When any saved stop is reached by river or on foot, no whole-trip link is built and nothing is sent to the road router, fresh or from the saved cache.
   - The trip panel says why before anything is pressed: it names the stop, says the saved stops are unchanged, and suggests using a road-access point the visitor has verified, such as a boat launch or trailhead, in place of that stop. The campsite stays saved. Nothing is removed for the visitor.
   - A road route worked out before the stop's access wording was known is not shown or reused, so "View road route", "Find campsites along route", terrain and clearance stay off.
2. Route discovery bypassed it. "Estimate driving detour" sent a river-only campsite's coordinates, because the compact index record carries only the kinds and `routingAction` read only the full record.
   - One check now serves every routing action: `DataQuality.accessRestriction` and `DataQuality.drivable` read the full record's `access_restriction` and the compact record's `access_kinds` alike. An unrecognized kind is treated as not reached by vehicle.
   - It is used by the popup link, saved-stop links, the whole-trip link, the road route, the detour and the Trail-first drive time.
   - Route discovery shows BLM's access note on the card and offers no detour for a site reached by river or on foot. "Add after stop" still works. The route is then refused as in item 1.
3. Tests fixed to today's catalogue. A valid twelfth reservable point failed the popup test, which required exactly 11.
   - Tests that read the live catalogue now check each record on its own terms and fix no totals: the popup test, the Trail-first test (expected rows come from the capture itself), the identity test and the agency state test.
   - The counts moved to fixtures with their own records: one case per access wording, two reservable points.
4. Approved removals could not pass verification. Both test suites required the real removals file to stay empty, and both parsers accepted "pending" as a review date.
   - The tests now use temporary fixtures, empty and populated. The repository's own file only has to parse, and no id it clears may still be captured or published. I ran both suites with a populated real file and they passed.
   - `reviewed_at` must be a real calendar date written YYYY-MM-DD in both parsers. "pending", "TBD", 2026-02-30 and other forms are rejected.

Count corrected: the 17 four-wheel-drive descriptions are 15 that require it and 2 that recommend it.

Tests added: `tests/browser/access-routing.spec.js` at 1280x937 and 390x844 for a full record and a compact record, plus ordinary and four-wheel-drive stops, offline restoration and route discovery. `tests/data-loader.test.js` fixture cases. `tests/listing-history.test.js` and `scripts/tests/test_blm_sites.py` removal fixtures and date checks.

## Independent review, round 3 (head ec99ff1)
Codex confirmed the four round 2 fixes and found one more routing defect, plus two smaller corrections.

Blocking: a restriction that arrives later. A stop saved from an older copy has no access wording. The visitor calculates a road route and opens route discovery. The current record then loads, with BLM's wording, at the same id and the same coordinates. The warning appeared, but the old route line stayed on the map and a detour still sent the restricted coordinates, because route validity was keyed on ids and coordinates only.

- Driving eligibility is now part of route validity in both places.
  - `trip-planner.js`: the trip revision key carries each stop's eligibility, so a change raises the revision and fires `kamptrail:tripchanged`. The saved road route is keyed on points and eligibility, so it stops being current. The route line is removed, and View road route, Find campsites along route, terrain and clearance turn off. A request already in flight is discarded when its eligibility no longer matches.
  - `routes.js`: the trip key carries eligibility, so open campsite and service discovery see the trip as changed. When a stop is no longer one a car can reach, the open campsite results are withdrawn with "Your stops changed. Calculate the new route before using these results." Every current endpoint is rechecked before a detour request is made.
- An ordinary edit to the trip behaves as before: results stay and each action is refused.
- Saved stops are untouched. After the visitor removes the restricted stop, routing works again.

Smaller corrections
- The Remove step in `access-routing.spec.js` called a method that does not exist. It now clicks the stop's own Remove button and asserts that routing recovers.
- The two review-date parsers disagreed on year 0000. Both now accept a real calendar date written YYYY-MM-DD in the years 2000 to 2999, and both test suites read one shared list, `scripts/tests/fixtures/review-dates.json`, so they cannot drift apart.

Tests: `tests/browser/access-routing.spec.js` adds the delayed restriction at 1280x937 and 390x844, through the real data loader with the state file held back. It asserts the same ids and coordinates before and after, a higher trip revision, the route line removed, discovery withdrawn, zero further routing requests, the stop still saved, and a successful route after the visitor removes it. Both cases fail on ec99ff1.

The catalogue is unchanged in this round.

## Independent review, round 4 (head bcf3eed)
Codex confirmed the round 3 fix and found a remaining timing path, two display defects and a portability fault. Codex tested the safeguards in an isolated copy before handing them over. Each item has a test.

1. Blocking: eligibility was not rechecked after the saved-route lookup. `calculate` awaits the cache after its callers have checked the trip. On a cache miss it resumed and posted the original points even when the trip had become restricted in the meantime. The later result check stopped the display, but the request had already left the browser.
   - `KampTrailRoutes.calculate` takes an optional `valid` callback. It is read right after the saved-route lookup: before a saved route is returned and before anything is sent. It is read again when the router answers, so a late answer is not saved, and in the error path, so a stale request neither falls back to a saved route nor reports the router's error. A stale request rejects with a `RouteInvalidated` error.
   - The trip planner passes `() => requestedKey === routeKey()`. The detour passes `() => stillCurrent() && !withdrawn && unchanged() && endpointsDrivable()` and keeps the candidate's own access check. The checks after the await are kept.
2. A late routing error replaced the access warning. The trip planner's error handler now returns without a message when the request no longer matches the trip, and redraws the panel, so the named warning stays.
3. Withdrawn discovery results came back. Changing the corridor from 5 to 10 miles, or a forecast update, restored results and detour buttons after a restriction. Withdrawal is now a flag on the open discovery view. It is set only when a stop stops being drivable, clears the stored rows and raises the search counter. Searches, "show more", catalogue retries and late completions all stop at it. Calculating again opens a new view, which works normally. An ordinary edit still keeps results visible and refuses each action.
4. Windows. The shared date list holds non-ASCII digits and was read with the platform default encoding. It is now read as UTF-8.

Tests, in `tests/browser/access-routing.spec.js`, each at 1280x937 and at 390x844 with touch, through the real data loader with the state file held back:
- The round 3 case, extended: after withdrawal a corridor change, a sort change, a name filter and forecast, community and trip events restore nothing, and discovery opens normally after the visitor removes the stop and recalculates.
- Calculate road route with the saved-route lookup held, as in Codex's recipe: 0 router requests before the release and 0 after.
- Estimate driving detour with the lookup held: 1 request before, the original route, and 1 after.
- A request sent before the restriction and answered after it, once with a valid route and once with HTTP 503: the named warning stays, no line is drawn, nothing is saved to the route cache, and the 503 text does not appear.
- An ordinary edit: results stay through a corridor change and a forecast update, and the detour is refused with no request.
- Every case ends by clicking the stop's Remove button and checking that routing succeeds.
All of these except the ordinary-edit case fail on bcf3eed.

`scripts/tests/test_blm_sites.py` runs the BLM suite again in a child process with an ASCII locale and UTF-8 mode off. Without the named encoding that run fails with UnicodeDecodeError, as it did on Windows.

The catalogue is unchanged in this round.

## Independent review, round 5 (head f8eaf89)
Codex approved PR #242 at f8eaf8940a4731cf87e8acf9db8590b685c7aeed with no blocking finding.

One follow-up, logged and not fixed in this release: a route that was valid when requested can finish saving to the local route cache if a restriction arrives during the final cache write. Codex verified that the app still prevents display and offline reuse of that route. The cleanup is to recheck validity after the write and delete the saved entry when the trip has changed. It has no visitor-facing effect today.

## Live acceptance (2026-12-16 UTC)
- The owner authorized the merge. PR #242 was squash-merged at f8eaf89 as 8de169d5cfc14ce9e685048840c06c6ecd4af1b2, after confirming the head was unchanged, the PR was mergeable and all five checks were green.
- Publish run 49698456517 passed on its first attempt and deployed. `https://kamptrail.com/release.json` shows `source_commit` 8de169d. The live page reports 2.60.2 and the service worker cache is `kt-v113`.
- New runner: `scripts/acceptance/blm-sites-live.cjs`. Output: `docs/acceptance/blm-sites-2.60.2-live-2026-12-16.json`. Headless Chromium at desktop 1728x1000 and phone 390x844 with touch, service workers blocked. Read-only. The road router was intercepted in the browser, so no test stop reached the routing service. The trail panel used the real USGS service.
- Catalogue integrity
  - The live `search-index.json` is byte-identical to the repository file (sha256 a27dfda6...a6c8): 34,891 listings.
  - 1,376 `blm-site:` listings, 1,277 free and 99 paid, all dispersed, no duplicate id, none carried as an alias of another listing. The set equals the 1,386 captured points less the 10 held coordinate conflicts.
  - All 33,515 listings in the index at a3b7db9 are present and byte-identical. 33,515 plus 1,376 is 34,891.
  - 108 points carry access wording.
  - `https://kamptrail.com/data/sources/blm-sites.json` returns 404. The source capture is not served.
- Hartman Rocks, both sizes: "Hartman Dispersed Campsite 8" opens from its link with Cost "Free (source reported)", the BLM import line quoting "Campsite - Primitive - Non Reservable - No Fee", Type dispersed, the BLM description "Dispersed camping", and an ordinary Directions link to its own point. No sideways overflow.
- Gunnison coverage, both sizes, through the app's own Trail-first lookup on the live index: 63 BLM points within 25 miles of Gunnison (38.465, -106.943), all free, at 63 separate coordinates. 41 are Hartman listings: 40 numbered "Hartman Dispersed Campsite" listings and one unnumbered. The count equals an independent distance count over the index. The Trail-first panel opened at Hartman Rocks with the dispersed filter lists 48 campgrounds within 5 miles, 40 of them the numbered Hartman sites, each its own row.
- Rig fit
  - With a 25 ft rig length passed straight to the lookup near Gunnison (no saved profile; the Yosemite run below covers saved profiles), none of the 63 BLM points is called a fit, because BLM publishes no site length. All 63 are counted as having no documented length. With unknown lengths included, all 63 appear and none is labeled a fit.
  - `scripts/acceptance/rig-fit-live.cjs` passed at both sizes with the same Yosemite results as 2.60.0: 87 campgrounds with no rig, 8 fits at 30 ft and at 22 ft with "78 more here have no documented RV length.", 86 with unknown lengths included, the trailer explanation with 8 length-only matches, and metres. Output: `docs/acceptance/rig-fit-2.60.2-live-2026-12-16.json`.
- Restricted routing, both sizes
  - "Dolores River Camp 6" shows, above its actions, "Access, in BLM’s words: “Dolores River Campsites River Access Only”" with the source and import date. Its link reads "Map point (no driving route)" and opens a map search at the point. The popup has no directions link.
  - With that stop and two Hartman sites saved, the panel reads "No driving route was made. BLM describes arrival by river or on foot at: Dolores River Camp 6." Calculate road route and Directions for the whole trip made 0 router requests, no whole-trip link and no route line. The three saved stops were unchanged.
  - After the visitor removed the restricted stop, one request was sent with the two Hartman points only, the route line drew and the whole-trip link appeared.
  - "Buckhorn Draw site 20" quotes BLM's "4X4 is highly recommended for this site." and its link reads "Directions (BLM names 4WD)".
- `scripts/acceptance/map-usability-live.cjs` passed at both sizes. Output: `docs/acceptance/map-usability-2.60.2-live-2026-12-16.json`.
- No page errors in any run.
- Not covered: Firefox, Safari, Vivaldi, a physical phone, an installed copy with the service worker active.

## Carried forward
- The late cache write described under round 5.
- The index builder's order dependence for non-BLM rows, for the duplicate-resolution work in 2.60.3 to 2.60.5.
- An explanation in the main Filters list for rig type combined with rig length.
- BLM GlobalID stability across weekly captures. A missing id stops the capture until a reviewed removal is recorded.
- The ten held coordinate-conflict points.
- The Forest Service CAMPING AREA pilot.
