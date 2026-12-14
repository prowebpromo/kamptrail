# Release 2.59.0: bigger map, search suggestions and pin, trail-first discovery rework

Source: two rounds of written feedback from one beta tester (received by the owner, December 2026), with screenshots from a 16 inch MacBook Pro and a larger monitor, Vivaldi and Firefox. Owner direction, December 14, 2026: fix it.

## Feedback and what changed

| Feedback | Change |
| --- | --- |
| The search box gives no hint until Search is pressed | Matches appear while typing (states, cities, and campsite names already on the device). Arrow keys move between the box and the matches. Nothing typed is sent anywhere. Pressing Search still loads the full campsite name index. |
| The map is too small and the page wastes space on wide screens | The page uses up to 1600 px (was 1120) and the map up to 920 px or 80 percent of the window height (was 680 px or 68 percent). A new Expand map button, in the tool row and on the map, fills the window with the search bar, campsite list and map. Escape or the same button leaves it. |
| The page scrolls left and right | One cause found and fixed: a page opened in a window narrower than 761 px and then widened left the map container unpositioned, so map tiles spilled past the map and widened the page. The container is now positioned at every width. Whether this was the tester's case is not confirmed. A page opened at desktop width did not scroll sideways at 900 to 1728 px in Chromium. The page also clips horizontal overflow now, and tests assert no sideways scroll. |
| After closing a campsite popup the map is somewhere else | When a popup slides the map to fit, closing it slides the map back. If the visitor moved or zoomed while it was open, the map stays put. |
| The legends cover the map | The fee key and the public land key each have a Hide button. A small button brings each one back. The choice is remembered on the device. |
| No way to tell where the searched place is | A labeled red pin marks the searched city or coordinates until it is removed or replaced. A city search now opens at zoom 10 (was 8). |
| Trail panel shows two scroll bars and cuts off its lower controls | The panel is the only scroll area. |
| "Search this map area" does nothing after a town search (seen in Firefox) | Cause: a town search landed at zoom 8 and the trail search refused to run below zoom 9. It was not browser-specific. From zoom 7 the search now moves in to zoom 11 and runs. Below zoom 7 it still asks for a closer view. |
| The trail search only looks right around the searched town | The search block now fits the map view: four cells of 0.05, 0.1 or 0.2 degrees (about 5 by 7, 11 by 14 or 22 by 28 miles in total), centered on the map. A dense area falls back to the next smaller block. The status line states the size searched. |
| Trails are hidden by the green tint, cannot be selected, and have no names | Cells are outlines only. Named trails are drawn as purple lines with a name on hover and a popup on select (name, mapped miles in the searched area, publisher, "Not rated"). Unnamed segments are thin dashed lines. A list of named trails shows miles and zooms to a trail when its name is selected. |
| Where are the trailheads, and is a trail's trailhead in the cell | Trailheads listed by the Forest Service (EDW Recreation Sites, site_type TRAILHEAD) and now the BLM (BLM_Natl_Recs_pts layer 14, FET_SUBTYPE 'Trail Head') are TH markers on the map with a popup. A trail still counts in every cell it crosses, and the summary now says so. USGS trail data does not link a trail to a trailhead, so no trail is assigned one. |
| "Named trails across these cells: 11" does not match the cell counts | Reworded: "Different named trails in this search: N" plus a sentence that a trail crossing cells is counted in each cell. |
| A bar stays on the map after closing the panel | A Close button turns the layer off and clears its lines and markers. It comes back from the map layers button. |

## Sources added
- BLM recreation points, Trail Head layer: `https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recs_pts/MapServer/14`. Checked 2026-12-14: a query around Gunnison, Colorado returned 6 points, including "Hartman Rocks Base Area" (Trail Head) and "Top of Kill Hill" (Access Point). Only the Trail Head subtype is shown. The layer description calls it an interim public subset. Browser cross-origin access worked from headless Chromium against a local build on 2026-12-14.

## Limits
- Trailheads come from two agency layers. Other agencies' trailheads, and any the two layers omit, are not shown. The panel says so.
- Forest Service results are capped at 50 per search and BLM results at 50. When a source hits its cap the panel says the list is incomplete.
- USGS trail names are source text. Miles are the mapped part inside the searched area, not hike length. No difficulty is assigned.
- Suggestions while typing cover cities, states and listings already loaded. The 8.8 MB national campsite name index still loads only when Search is pressed.
- Spanish and French strings for this release were written without native review.
- `scripts/acceptance/trail-planning-live.cjs` and `trailhead-drive-live.cjs` match the earlier panel wording and cell size. They are records of earlier releases and were not rerun.

## Tests
- tests/trail-areas-data.test.js: wider blocks, block bounds, named and unnamed paths.
- tests/trail-area-camps.test.js: BLM trailhead filter, trimming, dedupe and bad responses.
- tests/browser/trail-areas.spec.js: drawn trails, trail list, trailhead markers, outline-only cells, single scroll area, Close, and a search from a zoomed-out town view.
- tests/browser/map-usability.spec.js (new): suggestions and pin, wide and expanded map with no sideways scroll, legends, popup position restore.

Version 2.59.0, service worker cache `kt-v109`.

## Independent review
A reviewer that did not write the change read the diff. Fixed from its findings before merge: the taller map rule lost to an older, more specific rule, Escape did not leave the expanded map from the search box, content behind the expanded map stayed in the tab order, capped trailhead lists were not flagged on screen, a trailhead marker error could leave the panel stuck on "Checking", the popup restore could cancel a move already in progress, and focus was lost when the trail panel closed. No injection path was found.

## Live acceptance (2026-12-14)
- Merge SHA 6a164732c3a7ee2bbbe176f496e20861c57fb3f7 (PR #234, squash of head d92ac58, owner approved the merge). https://kamptrail.com/release.json showed it after the Publish Hostinger run (49351886068) succeeded.
- CI on the PR head d92ac58: regression, both catalogue jobs, lhci and live-guides passed.
- Runner: `scripts/acceptance/map-usability-live.cjs` against https://kamptrail.com with the real USGS, Forest Service and BLM services. Output: `docs/acceptance/map-usability-2.59.0-live-2026-12-14.json`. Headless Chromium, service workers blocked. The check is a point-in-time check.
- Desktop 1728x1000 and phone 390x844, both with no page errors:
  - Page reports version 2.59.0. No sideways scroll.
  - Typing "gunni" listed "Gunnison, CO · City" before Search was pressed. Choosing it set the pin at 38.5458, -106.9253 with the label "Gunnison, CO" at zoom 10.
  - Map box 1288x800 on desktop (was 808x680 at the same window in 2.58.0) and 1418x848 expanded. Phone 390x574, expanded 390x576.
  - The fee key hid. A popup at the top edge moved the map 0.26 degrees and closing it restored the position.
  - Trail-first discovery from the town view: 43 named trails, 7 trailhead markers, block about 22 by 28 miles. Selecting "South Rim" opened its popup. The Southeast cell listed 30 named trails, 5 trailheads and 2 campgrounds within 5 miles. Close removed the panel and markers.
- Not tested: a real phone, Firefox, Vivaldi, and a visitor who already holds the 2.58.0 service worker cache.
