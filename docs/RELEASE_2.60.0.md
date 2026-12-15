# Release 2.60.0: rig fit in Trail-first discovery

First release of the 2.60 plan (`docs/PLAN_2.60.0.md`, workstream C). App code only. No listing, id, fee, type or provenance value changes. No data file changes.

## What changed
- `trail-area-camps.js` `nearby` accepts `rigLength`, `rigIncludeUnknown`, `hookups` and `rigSize` and applies them through `DataQuality.applyFilters`, the same predicate the map and list use. With a rig length it returns `fitSites` per listing from `DataQuality.matchingSites` with unknown lengths excluded, and a non-enumerable `undocumented` count of listings left out only because no RV length is documented.
- `trail-areas.js` adds a "Fit my rig ({length} site length)" checkbox (`kt-trail-area-rig`) and an "Include listings with no documented RV length" checkbox under the Radius, Fee and Camping type selectors.
- The length comes from the Filters panel when a rig length is set there. Otherwise it comes from the saved rig profile, linked or not. With no length from either, the controls are hidden and the list is unchanged from 2.59.2.
- Owner decision 5: rig fit is on by default when a length exists. Unchecking it holds until the length, hookups or rig type changes.
- Each row reads "{n} sites list {length} or more" or "RV length not documented". When listings are left out, the panel says how many and offers "Include them, labeled".
- Hookups and rig type from the same source are applied with the length, and the panel names them ("Also required from your rig settings: ..."). Hookups without a rig length do not narrow this list.
- The panel follows `kamptrail:rigprofilechanged` and `kamptrail:filterschanged`, and removes both listeners on close.
- The two checkboxes are local to the panel. They do not write to Filters or to the rig profile.
- Spanish and French strings added. No native review.
- Version stamps 2.59.2 to 2.60.0. Service worker cache `kt-v111` to `kt-v112`. Release note added to `updates.html`.
- `docs/PLAN_2.60.0.md` section 6 now records the owner's decisions of 2026-12-14.

## Rules kept
- An undocumented length is excluded unless included, then labeled. It never counts as a fit.
- Length and every selected hookup must be reported on the same site record.
- A listing is judged only from its own record. Nothing is inferred from nearby listings.

## Limits
- Site lengths exist only for Recreation.gov campgrounds. Most free and dispersed listings have none, so with rig fit on and unknown lengths excluded, a dispersed search usually returns nothing and the count of undocumented listings instead.
- A fit means at least one site record lists the length. It does not check availability, access road or turning room.
- Lengths display in the saved profile's length unit. Meters show to the millimeter.

## Tests
- `tests/trail-area-camps.test.js`: fit, unknown excluded, unknown included and labeled, hookup on the same site, hookups without length, fee and type with rig fit.
- `tests/browser/trail-areas.spec.js`: no rig control without a length. With a saved 30 ft profile: on by default, one campground with "2 sites list 30 ft or more", "2 more here have no documented RV length.", Include them labeled, fee and type still apply, rig fit off, and a 45 ft length set in Filters taking over without reopening the panel.

## Independent review, round 1 (head 94054fe)
Codex found four defects. Each has a test that fails on 94054fe.

1. Saved-profile length precision. A profile stores whole millimetres, so 22 ft is stored as 6,706 mm, which is 22.0013 ft. Compared in feet, it missed a site listed at exactly 22 ft. The same happened at 26, 32 and 36 ft. `DataQuality.matchingSites`, the one place a rig length meets a site length, now compares whole millimetres on both sides. A 10,669 mm rig still fails a 35 ft (10,668 mm) site. This also corrects the main Filters list, the route planner and the map popup, which share that function. `DataQuality.lengthFeetLabel` shows such a length as 22 ft, and keeps a true fraction such as 35.003 ft. The map popup uses it too.
2. Rig type with rig length. Rig types come from OpenStreetMap tags and site lengths from Recreation.gov records. In the catalogue at this commit, 1,228 listings have a site length, 6,320 have a rig type and 0 have both, so the two together cannot match a documented length. The panel now says so, using a count computed from the loaded index and not a fixed claim, and gives the number of listings that match by length alone. An optional "Search by site length only" checkbox, off by default, drops the rig type for that search. Its note states that rig type is not checked and that a listed length does not show the rig type is allowed. Nothing is inferred in either direction.
3. Display units. Changing the profile's length unit redraws the rig label, every row and the notes. The visitor's own choices on the panel stay as set. Metre lengths show to the millimetre (9.144 m).
4. Shorter sites plus unknown lengths. A campground with documented shorter sites and other sites with no length now reads "No site lists {length} or more. Sites listing less: {n}. Sites with no length listed: {n}." It is no longer labeled "RV length not documented". The left-out note counts the two cases separately. `nearby` returns `shorterSites`, `unknownSites`, `undocumentedWithShorter`, `lengthOnly` and `typedWithLength`.

Not changed, and outside this PR: the main Filters list gives no explanation when a rig type and a rig length are both set. It has the same zero overlap. That list is pre-existing behavior and belongs in its own change.

Tests added: `tests/rig-profile.test.js` (22, 26, 30, 32, 36 and 40 ft against exact, shorter and longer sites, strict 10,669 mm, labels), `tests/trail-area-camps.test.js` (gaps, counts, no inference between rig type and length), `tests/browser/trail-areas.spec.js` (exact 22 ft, rig type note and length-only search, unit change redraw, mixed wording).

## Independent review, round 2 (head 4bf6ffb)
Codex found four more defects. Each has a test that fails on 4bf6ffb.

1. Length-only preview. The count of listings that match by site length alone was computed with the unknown-length toggle applied, so it grew when unknown lengths were included. It now always uses `rigIncludeUnknown:false` and counts documented matches only. Test: two Yosemite campgrounds (Lower Pines, Bridalveil Creek) report 2 with the toggle off and on.
2. Length gaps and hookups. `DataQuality.siteLengthGaps` now takes the required hookups and counts only sites that report all of them. Hellgate Campground (`ridb:249999`) has two electric sites, both with no length, and its 20, 25 and 28 ft sites have no hookups. With electric required it used to read "Sites listing less: 7". It now reads "No site with Electric lists a length. Sites with Electric and no length listed: 2." Fit rows name the hookup too: "4 sites with Electric list 30 ft or more".
3. Wrapping. `.kt-trail-area-camps li .kt-trail-area-fit` is `flex:1 1 100%`, `min-width:0`, `overflow-wrap:anywhere`, so the longer sentences wrap inside the row.
4. Smallest length. Filters accepts 0.001 ft, which is 0.3 mm and rounded to 0 mm, the value that means no length was asked. Every site then counted as a fit, including undocumented ones. Any positive length is now at least 1 mm.

The main Filters list explanation for rig type with rig length stays out of this PR, as a separate follow-up.

## Independent review, round 3
Codex approved head 22bea1c. The owner authorized the merge at that exact head on 2026-12-15.

## Live acceptance (2026-12-15)
- PR #239 was squash-merged at 22bea1c as 5ff6603bb0896d8f073b8279dbb811759ba1744d, after confirming the head was unchanged and all five checks were green.
- Publish run 49611404942, attempt 1, failed and deployed nothing. One browser case failed by one pixel: "after the visitor moves the map, a late lookup does not reposition the open popup" in `tests/browser/map-usability.spec.js`. It read the map position while drag inertia was still settling. 404 other cases passed. Production stayed on 2.59.2.
- Attempt 2 of the same run passed and deployed. `https://kamptrail.com/release.json` shows `source_commit` 5ff6603. The live page reports 2.60.0 and service worker cache `kt-v112`.
- The test now records the position only after it has held for 30 drawn frames. It passed 12 of 12 local runs. The assertion itself is unchanged.
- New runner: `scripts/acceptance/rig-fit-live.cjs`, against https://kamptrail.com with the deployed catalogue and the real USGS service, in Yosemite Valley with a 25 mile radius. Output: `docs/acceptance/rig-fit-2.60.0-live-2026-12-15.json`. Headless Chromium, service workers blocked. Point-in-time check.
- Passed at desktop 1728x1000 and phone 390x844 with touch:
  - No rig length: no rig control, 87 campgrounds.
  - Saved 30 ft rig: on by default, 8 campgrounds including Lower Pines ("28 sites list 30 ft or more"), "78 more here have no documented RV length." Including them gives 86 rows with the same 8 fits, the rest labeled, no sideways overflow.
  - Saved 22 ft rig (stored as 6,706 mm): label reads 22 ft, every row is a documented fit.
  - Trailer rig type with 30 ft: no rows, the explanation, and "8 listings here match by site length alone." The length-only search returns the same 8 campgrounds with its note.
  - Same length in metres: label and rows read 9.144 m.
  - No page errors.
- `scripts/acceptance/map-usability-live.cjs` also passed on both sizes against 5ff6603. Output: `docs/acceptance/map-usability-2.60.0-live-2026-12-15.json`.
- Not tested: Firefox, Safari, Vivaldi, a physical phone.
