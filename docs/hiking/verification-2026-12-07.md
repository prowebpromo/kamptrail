[Verified] Final live UI acceptance and screenshot verification after the control-containment CSS correction.

[Verified] Completed December 7, 2026, at approximately 9:44 p.m. Eastern. Exact response timestamps, URLs, bytes and SHA-256 values are recorded in evidence/transport-records.json.

[Verified] Screenshots were visually inspected. Desktop before/after are both 1440 x 1000 at scrollY=0. Phone companion pair is 390 x 844 at scrollY=147. All use the same existing USGS Topo basemap and map camera: latitude 37.7357655734214, longitude -119.56300735473634, zoom 14.

[Verified] PR screenshots: screenshots/before-desktop.jpg, after-desktop.jpg, before-phone.jpg and after-phone.jpg. They are native JPEG recaptures for reliable transfer. The phone pair includes the map bottom and legible USGS attribution. Original source acceptance used native PNG review captures; those intermediates are not website assets.

[Verified] The baseline phone view came from the untouched baseline-test worktree at main 9236bffa8902737deff6dc170128be84e998a387.

[Verified] All place records are real records loaded from the current local catalogue. No fabricated campground or trail data was used.

[Verified] Yosemite National Park / Upper Pines Campground, osm:way:227298735: real count response 671, geometry response 671, rendered trail layers 671, five-mile radius. Own-record trail maintainer values: {'NPS': 671}. Nearby records are not all attributed to the campground land manager.

[Verified] White Mountain National Forest / Wildwood Campground, osm:way:360962932: real count response 5, geometry response 5, rendered trail layers 5, five-mile radius. Own-record trail maintainer values: {'FS': 1, 'State': 3, 'missing': 1}. Nearby records are not all attributed to the campground land manager.

[Verified] BLM Sand Flats Recreation Area Group Campsites, ridb:266144: real count response 50, geometry response 50, rendered trail layers 50, five-mile radius. Own-record trail maintainer values: {'BLM': 7, 'NPS': 27, 'missing': 16}. Nearby records are not all attributed to the campground land manager.

[Verified] phone: trails were disabled after selecting Upper Pines, with count 0 and 0 trail requests before the toggle was enabled. Enabled view rendered 671 trail layers. All displayed difficulty labels were 'Not rated'. No JavaScript page errors, relevant failed requests or horizontal overflow were recorded.

[Verified] phone final control bounds: {'left': 120, 'right': 380, 'top': 543, 'bottom': 899.46875, 'detailsHeight': 354.46875}. Offline button bounds with trails on: {'x': 318.859375, 'y': 487, 'width': 59.140625, 'height': 44, 'top': 487, 'right': 378, 'bottom': 531, 'left': 318.859375}. Native Offline click opened the region and changed aria-expanded to true, then the second native click closed it. Both screenshots retain the existing Offline button. The details body fits in the white control.

[Verified] desktop final control bounds: {'left': 961.5, 'right': 1261.5, 'top': 391, 'bottom': 843, 'detailsHeight': 450}. Offline button bounds with trails on: {'x': 1200.359375, 'y': 335, 'width': 59.140625, 'height': 44, 'top': 335, 'right': 1259.5, 'bottom': 379, 'left': 1200.359375}. Native Offline click opened the region and changed aria-expanded to true, then the second native click closed it. Both screenshots retain the existing Offline button. The details body fits in the white control.

[Verified] Required USGS source credit was present in the Leaflet map attribution for all three enabled-area results. The companion phone screenshot shows it at the map bottom.

[Verified] Hiding trails removed all trail layers, the panel and the extra trail-source credit. It caused zero extra trail-data requests.

[Verified] Actual source response totals including the count response: Upper Pines 468,576 bytes; Wildwood 3,889 bytes; Sand Flats 30,180 bytes. Each actual count request completed before its geometry request.

[Verified] Direct Chromium transport could not reach the remote services in this environment. The capture helper intercepted only actual requested USGS URLs and returned identical bytes fetched by Python urllib. Each new area used the actual live count response, not a supplied or invented count. The desktop Upper Pines view reused the same exact live response bytes already fetched for phone in the same capture session. Actual timestamps, hashes and replay flags are retained.

[Verified] The relay also returned exact USGS Topo image bytes for the browser’s current viewport requests. There was no substituted map imagery.

[Verified] The December 7 count responses are retained in evidence/. The geometry receipts in evidence/transport-records.json preserve the retrieval times, counts and hashes. Raw geometry was discarded. ui-results.json records UI state and network results. transport-records.json records source fetches. Browser fixture tests: ../../tests/browser/trails.spec.js. The temporary capture helper is not a deployed asset.

[Inferred] This confirms integration with real source records through the environment relay. It does not establish direct anonymous browser connectivity from a deployed site, service availability under production traffic, or physical-phone performance.

[Verified] No repository code, campground data, production service or deployment was changed by this screenshot/acceptance task. Only the assigned screenshot PNG files were written in the repository.

[Verified] Final desktop view also recorded disabled trails with zero trail-data requests before enabling. Enabled Yosemite rendered 671 layers. Wildwood rendered 5 and Sand Flats 50. All displayed difficulty labels were Not rated. Final desktop page errors and relevant failed requests were empty.

[Verified] Full Node suite after implementation: 737 total tests, 666 passed, zero failed, 71 skipped. The 17 new trail-data cases all passed with no skips. The 71 PHP-dependent skips are identical to the baseline environment.
[Verified] Seven new browser cases passed on the final UI in 34.3 seconds, including the Offline control regression. Both phone and desktop cover the three source-backed campgrounds, explicit source attribution, all Not rated, 2/5-mile changes, no requests while off, unknown/error/dense states, cancellation, stale responses and panel containment.
[Verified] The Node suite also validates the built release package, bundled runtime declarations, first-party asset dependencies and service-worker shell. No website deployment was invoked.
[Verified] Independent review checked source identities, dates, hiking-use fields, filtering and cancellation. The reported stalled-cancellation and density-message issues were fixed and regression-tested.
[Verified] Full Python suite after implementation: 488 total cases, zero failures, 12 skipped for unavailable optional native dependencies; 476 executed successfully. This matches the baseline results.
[Verified] Read-only production release checks before and after the task both report source_commit 596f674da011baa6e2ed0dd54ac025f3855765ed. The repository main ref remains 9236bffa8902737deff6dc170128be84e998a387. No merge or deployment was invoked.
[Verified] Final PR images are four native JPEG captures from the same viewport/camera, using source responses retrieved at approximately 9:44 p.m. Eastern on December 7. These recaptures replay verified source bytes and are not evidence of a new live data refresh.
[Verified] All 294 unique existing browser cases are covered: 293 passed, one skipped for unavailable PHP/SQLite, zero failed. An interrupted run completed 197 cases; the resumed run passed 98 cases, including one deliberate repeat. Exact inventory reconciliation confirms zero uncovered or unmatched cases. See evidence/browser-coverage.json. Together with seven new browser cases, the prototype has 300 browser passes and one environment skip.

## Recovery and remote CI, December 8, 2026

[Verified] Recovery found the completed prototype, reports and four screenshots in draft PR #210 at head 00f2eaf299f357d0dc511e66ae8a6800df90c292. The preceding test totals describe the original local runs, not a passing GitHub regression run.

[Verified] The initial GitHub Test KampTrail run 47978640142 passed Node, MySQL API/backup checks and Python. Its browser step passed 300 cases, including all seven trail cases, but failed the existing overnight-parking popup test while waiting for Hale County Northbound. Lighthouse run 47978640113 passed. The failure trace retained Texas overview tiles at zoom 8 after the test requested the Hale location at zoom 12.

[Verified] The overnight test waited for visible controls, which appear before the entry's Leaflet state zoom finishes. Leaflet can ignore a new setView while that zoom is active, including animate:false. The test now waits for the Texas entry view to finish, then verifies the intended zoom, center and target bounds before checking pins. All existing disclaimer, guide-link and filtering assertions remain. No application runtime or listing data changed in this correction. Independent source/diff review agreed with the diagnosis and fix.

[Verified] JavaScript syntax and git diff whitespace checks passed. Browser execution in the recovery workspace was unavailable because the installed browser launcher lacked its binary, and the separately retrieved official browser could not create its required socket. These launch failures are environment limitations, not completed test runs. The current-head GitHub checks on PR #210 provide the remote rerun result.

[Verified] Read-only recovery checks still found main at 9236bffa8902737deff6dc170128be84e998a387 and the live release source_commit at 596f674da011baa6e2ed0dd54ac025f3855765ed. PR #210 remains a prototype to leave unmerged and undeployed.
