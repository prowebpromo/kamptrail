# 2.67.0: beta tester feedback. Same-named campgrounds, saved stops on the map, saved trailheads

Three requests from the beta tester's email of 2026-12-24. Version 2.67.0, service worker cache `kt-v139`.

No listing, fee, access or identity data changes. The search index is not rebuilt. One new published data file is added (`data/campsites/site-states.json`).

## What changes for a camper

### 1. Campgrounds that share a name can be told apart
- Every campsite match in search shows its state and the straight-line miles to the nearest city in the city list (GeoNames cities of 5,000 or more people). Example: `South Fork Campground · Campsite · WY, 36 mi from Sheridan`. This applies to suggestions while typing and to the list after Search.
- A name can be searched with a state: `south fork campground, wy`, `South Fork Campground, Wyoming`, `south fork campground wy`. A comma always marks the state. Without a comma, a full state name at the end counts, and a bare two-letter code counts only after two or more other words, because "or", "in", "me" and "ok" are also words in campground names.
- One listing with the typed name in the typed state opens directly on Search, when the state is verified (see below). After a comma only listings in that state are listed and counted. Without a comma a name that holds the whole text ("Little Texas") is listed too, and is opened directly only when it is in that state. An unverified match is listed with "The state could not be confirmed. Check the result before you open it." and never opened for the visitor.
- A name of one or two letters with a state (`RV, ME`) matches whole words only, lists the matches in that state, asks for more of the name and opens nothing. `rv me` without a comma is a name search, but its last word is also a state code, so a listing elsewhere is not opened for the visitor.
- A city with its state (`Casper, WY`) opens the city whether or not campground states can be verified.
- Typing a name with a state, where no city has that name, loads the national name list without a press. Before, the box said "No city or state matches yet" until Search was pressed. A city with its state (`Albany, NY`) still loads nothing extra.
- A listing named exactly as typed is listed before names that only contain the text.
- When more names match than the list shows, the list says so: "Showing 8 of 17 campsite names." The hint names the fix: add a state.

### 2. Saved stops show on the map
- Each saved stop has a heart on the map. It shows at every zoom, in every region, whatever the filters, and after a reload.
- The heart sits up and to the right of the point. Only the heart shape takes clicks, so the listing's own marker and a trailhead's TH marker stay selectable.
- Selecting the heart (mouse, touch, Enter or Space) opens the stop, the same as "View on map" in Saved stops.
- A listing popup reads "Saved" once its listing is saved, as the listing cards already did. The popup markup is written with that state, an open popup is updated on save and removal, and replaced markup is corrected at once.

### 3. Trailheads can be saved
- The TH marker popup in Trail-first discovery has "Save trailhead" under "Find camps here".
- A saved trailhead is a map point: id `spot:<lat>,<lng>`, type `spot`, name "Trailhead: <agency's name>", with `trailhead`, `trailhead_name` and `trailhead_agency` kept beside it. It uses the existing saved-spot path, so GPX export, the JSON backup, routes and the permission lookup work unchanged.
- Reopened from Saved stops or its heart, it reads "Saved trailhead, listed by <agency>. Confirm parking, access and closures with the land manager." Nothing about parking, access or permission is added.

## How the state is known
A listing's state files are download boxes. A listing near a border sits in two or three of them, and 65 single-file listings sit outside the state whose file holds them (a Recreation.gov record for Lake Alpine, California is filed under Nevada). So the state file is not the state.

- `scripts/build-site-states.js` reads each listing's state from the Census state boundaries in `data/reference/us-state-boundaries`, the same boundaries the state pages use.
- It writes only the exceptions: listings whose state differs from the state of their nearest city, under every id the listing was published under. The browser repeats the nearest-city step and applies the exceptions. The file is 90 KB (25 KB compressed) in place of a state for all 34,668 listings. It also carries one bounding box per state.
- Nearest city means least great-circle distance. Points are compared as unit vectors on the sphere, and the sines and cosines come from a fixed series that uses only `+ - * /`, which every engine computes identically. `Math.sin` and `Math.cos` are not required to. Build and browser therefore choose the same city. An exact tie keeps the first city in the list. For all 34,668 listings the chosen city equals a plain haversine search over the 7,557 cities.
- Measured on the 2.66.8 catalogue: 34,668 listings. 1,052 lie outside every state boundary (mostly Canadian listings inside a border state's download box) and show no state, only the nearest city with that city's state. 4,006 ids are listed as exceptions. The independent review of c727c07 rebuilt both files byte for byte and confirmed these figures. The final head still needs its own review.
- Verification. A state is shown only when the file's `catalogue` hash equals the hash of the source file hashes in the catalogue's own metadata (`data/campsites/index.json`, which the map loads first) and, once the national name list has loaded, that list's hash too. A missing file, a file for another catalogue, a hash that cannot be computed, and metadata not yet loaded all give the same result: no state is shown for a listing, only its nearest city with that city's state.
- One check for the whole app, in the data loader (`catalogueVerified`). Every path that loads the name list goes through it: search, shared links, saved stops, routes and planners. The list is hashed before any caller receives it. A catalogue reset clears the check at once, and an answer from before a reset or from a replaced request is dropped. When the answer changes, the matches on screen are corrected in place, so a focused match keeps focus and loses its state. The state is checked again right before a match opens by itself.
- The file itself is refused whole unless no id is assigned twice, every id is a non-blank trimmed string, and there is exactly one box for each of the 50 states: four finite numbers, longitude within 180 degrees, latitude within 90, west below east and south below north. Test fixtures with fewer states must ask for it (`{partial: true}`). The app and the build never do.
- Without a verified file, a name searched with a state falls back to the listing's state files, says "State not confirmed for these results", and opens nothing by itself.
- `npm run build` and `npm run build:search` rebuild the file right after the index, so every release ships a file built from the index it ships. The data-refresh workflows call `build-search-index.js` directly and do not rebuild it. Until the next release build the committed copy can describe an older catalogue, which the verification above handles.

## Search cost
- A name in one state rules listings out by their exception entry or the state's bounding box before any city search. Each listing's nearest city is found once and kept. Normalized names are kept too.
- Real index, Chromium with Pixel 7 emulation, on a 2-core sandbox, time from Search to the listed results. "campground, ca": 12,500 listings contain "campground", 1,801 city searches on the first run and 0 on a repeat. 83 ms unthrottled, 360 ms at 4x CPU throttle, 529 ms at 6x. Repeat: 53, 203 and 334 ms. "campground, tx": 343 city searches, 50, 211 and 733 ms. Timings at 6x varied by a few hundred milliseconds between runs. No physical phone was used.

## Independent review (Codex, head 903fdfb, verdict HOLD) and what changed
1. Nearest city: the flat comparison chose Palmer over Badger for three Alaska-file listings. Replaced with the great-circle comparison above. Regression test with the three listings.
3. State file validation accepted an unknown state (`ZZ`) and an id in two states. Both are refused now, with blank ids and bad boxes.
5. A name in one state searched the city list for every name match. Now bounded as described under Search cost, with a test that counts the city searches.
7. A state file was trusted before the name list loaded and when the hash could not be computed. It is now trusted only after verification against the catalogue metadata. Four browser tests.
8. A lone match could open on the strength of a state file alone (Blowout Campground, ridb:238999: in Wyoming's file, in Idaho). An unverified match is never opened for the visitor. Two browser tests on that record.
10. Popup markup replaced while open could read "Save stop" for a saved listing. The markup is now written with its state and replaced markup is corrected at once.
The first attempt at finding 10 (head c727c07) was slow. See the second review below.

## Second review (Codex, head c727c07, verdict HOLD) and what changed
Findings 1 and 5 were closed. The data was rebuilt independently and matched.
3. Boxes that were missing, flat or off the globe were accepted. The rules above refuse the whole file for each. Every state is tested without its box and with an impossible one.
7. The search box tracked the name list only when it loaded the list itself, and a focused match kept its state after verification failed. Both are covered by the one check described above. Loader tests cover other paths, resets, late answers, replaced requests and failed hashes. Browser tests cover a shared link, a saved stop, a delayed list with a focused match, and a reset.
8. `RV, ME` opened a campground in Kentucky, because a name of two letters skipped the state rule and the whole text matched inside "RV Memorial". The state after a comma now applies to every match and to names of any length. `Casper, WY` opens the city again without a state file.
Counts. "campground, ca" said 1,743 and now says 1,725, the number of such listings in California.

The three browser failures on c727c07 (run 51603794207):
- `features.spec.js:49` and `identity.spec.js:63` were an application regression. The first attempt at finding 10 searched the catalogue for every marker's popup. With the 7,712 listings of TN, NC, NV and CA loaded, writing every popup took about 3.4 s with no saved stop and 10 s with one, against 0.3 to 0.4 s on 903fdfb. Both tests failed 3 of 3 local runs on c727c07. In the local trace of the forecast test both mocked weather requests were answered with 200 while the page was held. f58941b removed the search. Its cost is back to 0.3 s.
- `map-usability.spec.js:309` was held long enough by the same slowdown to expose a fault in the test. It timed the two pointerdowns, but the guard starts at the selecting click and again when the page scrolls. In CI the pointerdowns were over 700 ms apart, the test expected the second tap to reach the map, and the guard rightly held it. The test now reads the guard's real start for the click it judges. The no-zoom, no-movement and later-click assertions are unchanged.

Findings 2, 4, 6, 9 and 11 passed and their code is unchanged, apart from the bounding boxes added to the builder's output.
The reference-only trailhead option stays out of this release.

## Third review (Codex, head 1e8ea3f, verdict HOLD) and what changed
Findings 1, 3, 5 and 10 were closed. Two rules now each live in one place.

Which response is current (`startLoad` in `data-loader.js`). A catalogue request is current until the catalogue is reset or another request replaces it. This is checked before the saved copy, the listing history and the caller. A replaced request is stopped, and its caller gets the list that replaced it. A request from before a reset still fails. Saved copies are written one at a time per file, never an older answer over a newer one, here and in `service-worker.js`.

What may open by itself (`mayOpen` in `app.js`). Cities, campsites and states all pass through it. The fourth review below made this rule stricter.

- P2-1. A search with a state could keep listings from other states, and their count, when the catalogue check finished after it. The search now waits for the check when a campsite needs it, and the matches, count and warning on screen are found again when the check changes. A match that still qualifies keeps its button and keyboard focus. When the focused match drops out, focus returns to the search box.
- P2-2. A replaced name-list request could reach the search box, the listing history and the saved copy. See the first rule.
- P2-3. `Morgantown, Virginia` opened West Virginia's Morgantown. City matches are now limited to the typed state, and "Virginia" is not read as part of "West Virginia".
- P2-4. `Hi, TX`, `E, AK` and `Mt, SC` opened cities. See the second rule. The request for more letters also shows when no campsite matches.
- P3-5. A reset left the map areas of the old name list in place. They are cleared, and filled again by any later load of the list. Suggestions while typing still start from the listings already on the map.

Without a state, one or two letters no longer open a city either.

## Fourth review (Codex, head f2f035b, verdict HOLD) and what changed
P3-5 was closed, and findings 1, 3, 5 and 10 stayed closed.

Opening by itself. With a state in the text, a city or campsite opens only when its whole name (or a city's whole other name) is the name before the state, in that state, and a campsite's state is verified. Any other match is listed. One or two letters never open a place unless the whole text is its whole name.

- `R.V., LA` opened Water View Premium Campsites. Dots and spaces no longer count as letters, so "R.V.", "R V" and "RV" give the same matches and open nothing.
- A focused suggestion kept the count of nearby listings (11 for "campground, ut") after the national list arrived. The list is now applied with or without focus. A search that failed to load the list is answered when another part of the app loads it.
- State names were worked out again for every city. That step is gone. A test counts the work per search.
- A request from before a reset could receive the list of the next request. It now always fails.
- The service worker could save a replaced answer, which then stood in for a failed replacement. This is also in 2.66.8. The loader now owns the saved name list, as it does for the listing history, and refuses a list for another history before saving it. The last good copy stays.
- `Houston HI` suggested Houston, TX. This is also in 2.66.8. A state code without a comma now limits cities too. A city whose own name holds the whole text ("Port Washington", "Fort Collins" for "fort co") is still listed.
- Two tests changed the wrong history field. They now change `history_sha256`, and a control shows that the same answer is refused when it is current.

## Limits
- Miles are straight-line to the nearest city of 5,000 or more people. In remote country that city can be far away (median 18 miles, 1 in 10 over 52 miles). In eastern Alaska it can be over 180 miles.
- A saved trailhead is a stop, so the road route includes it. Moving it in the list does not take it out. Removing it does.
- Two listings can still share a name, a state and a nearest city. On this catalogue South Fork Campground in Utah has an OpenStreetMap listing and a Forest Service listing about 250 m apart, and Idaho has a similar pair. Those are identity-ledger candidates. This release merges nothing.
- A saved trailhead keeps the point and name the agency published on the day it was saved. It is not refreshed.
- Spanish and French strings for this release have no native review.

## Files
- `data-quality.js`: `fixedTrig`, `nearestPlace`, `validSiteStates`, `siteStateResolver` (with `possible`), `stateQualifier`.
- `scripts/build-site-states.js` (new), `data/campsites/site-states.json` (new), `scripts/build-release.js`, `package.json`, `service-worker.js` (validated visited-data rule).
- `app.js`: labels, state-qualified search, ordering, the count line, background load of the name list.
- `trip-planner.js`: saved-stop hearts, `hasStop`, popup "Saved" state, saved-trailhead wording.
- `data-loader.js`: popup markup written with its saved state, the catalogue check (`loadSiteStates`, `catalogueVerified`, `getVerifiedSiteStates`).
- `trail-areas.js`, `trail-areas.css`: "Save trailhead".
- `locale-es.js`, `locale-fr.js`, `updates.html`.

## Tests
- `tests/site-states.test.js` (new, 8 tests): state parsing, the fixed sine and cosine series against the library functions, the tie rule, the three Alaska listings from the review plus 407 points checked against a plain great-circle search, the exception build on fixtures (wrong state file, border listing, member id, outside every boundary, boxes, the cheap rule-out), refusal of malformed files, box rules for every state, the committed file equal to a fresh build with no id assigned twice and no true state ruled out, and the release wiring.
- `tests/data-loader.test.js`, five tests of the catalogue check.
- Fourth review, 14 tests, of which 13 fail on f2f035b: two in `tests/data-loader.test.js` and twelve in `tests/browser/map-usability.spec.js`, two of them with the real service worker behind a controlled server. The count without a focused match passed before.
- Third review, 16 tests, of which 15 fail on 1e8ea3f. Five in `tests/data-loader.test.js` (replaced answers in both orders with and without another history, a chain of requests with a failed replacement, a slow cache write, an answer from before a reset, waiting for metadata), one in `tests/service-worker.test.js`, one in `tests/site-states.test.js` and nine in `tests/browser/map-usability.spec.js`. The test of an answer from before a reset passed before and guards that rule.
- `tests/browser/map-usability.spec.js`, 12 tests from the second review: 11 fail on f58941b, and the twelfth guards `Casper, WY`, `Cody, WY` and `Albany, NY` with a verified file.
- `tests/browser/map-usability.spec.js`, ten tests titled "2.67.0": labels with state and city; a name with a state while typing and on Search in three spellings; no state file; a state file for another catalogue before and after the name list loads; a hash that cannot be computed; catalogue metadata that does not match; Blowout Campground verified (absent under Wyoming, listed under Idaho) and unverified (listed, never opened); the count of city searches for "campground, ca"; and the heart (appears on save, popup reads Saved, fresh and replaced popup markup reads Saved, listing marker not covered, present zoomed out and after reload, opens by click and by Enter, gone after removal).
- `tests/browser/trail-areas.spec.js`: "2.67.0: a listed trailhead can be saved as a stop, shows a heart, and reopens with its agency and no campsite wording".
- `tests/browser/tahoe-rendered.spec.js`: the campsite choice is matched by name and the "· Campsite" marker, since the label now continues with the place.
