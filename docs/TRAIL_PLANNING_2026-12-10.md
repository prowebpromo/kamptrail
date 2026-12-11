# Trail planning additions, 2026-12-10

Source: one beta user's answers to the trail-first discovery questions.

## Released: PR #218, merge e498694

- Hiking days wanted (2 to 7) against distinct named USGS trails per cell and across the four cells. Names come from the USGS `name` field. Unnamed segments are not counted, so the count can run low. It is not a hike list.
- Camp search radii 15 and 25 miles added.
- Check drive time per campground. Car route from the cell center through `api/route.php`. Bands: 30 minutes or less, within 45, over 45. It is not a trailhead time. A camp exactly at the cell center skips the router.
- The difficulty note says USGS has no easy, moderate or strenuous rating and no elevation gain. A Show Topo map button calls `KampTrailLayers.setBase('Topo')`.

Live acceptance (kamptrail.com, phone 390x844 and desktop 1280x900, real USGS and routing): `docs/acceptance/trail-planning-pr218-live-2026-12-10.json`. Script: `scripts/acceptance/trail-planning-live.cjs`. Release.json showed e498694 before the run. The check is a point-in-time check.

## Candidate: climbing estimate and OHV staging

- `trail-elevation.js`: up to 40 USGS 3DEP samples per named trail (50 for trails with many mapped parts, keeping the longest 25 parts) through the existing `api/route-elevation.php` (50-location cap, rate limits unchanged). One click estimates the 4 longest named trails in the cell, because the shared upstream budget is 24 requests a minute site-wide. A throttled answer reads as "try again in a minute", never as missing terrain. Gain and loss count steps of 3 m or more and never cross the gap between mapped parts. Sample spacing is always shown because sparse samples understate climbing. No difficulty rating is assigned.
- OHV staging yes/no: Forest Service Recreation Site layer, `site_type = 'OHV STAGING AREA'` (EDW_RecInfraRecreationSites_02, layer 0). Checked 2026-12-10: the East Fork OHV Staging record at 37.6999, -112.2023 returns from a 2 mile point query, and the layer holds 31,421 records. Wording is "yes" or "none listed by the Forest Service". It never says "no staging", because absence from one agency layer is not proof. BLM "Staging Area" records are generic and not OHV-specific, so they are excluded. BLM OHV designated areas still appear as area points.
- Not verified: browser CORS for the staging layer on the live site (checked with curl only), license text for the Forest Service layer.

## Released: PR #219 (merge e464b9a) and PR #220 (merge 6d0cb9b, version 2.54.0)

Live acceptance after the PR #220 deploy (release.json showed 6d0cb9b): `docs/acceptance/trail-climb-ohv-2.54.0-live-2026-12-10.json`. Phone and desktop, real USGS terrain and trail data, real Forest Service staging layer queried from the browser (East Fork OHV Staging returns 1 record within 2 miles, so CORS works from a real browser).

Results, stated as partial where partial:
- Climbing estimates returned for 4 of 4 trails on desktop. On the phone run 3 of 4 returned and Valley Loop Trail showed "did not answer, try again in a minute". The same trail returned about 284 ft of climb in the desktop run that followed. Cause not isolated. The terrain endpoint has a shared upstream budget of 24 requests a minute and the message is the designed response to throttling, so throttling is the likely cause, not a verified one.
- Estimates on long trails are coarse: Valley Loop uses 50 points over many miles. The panel prints the spacing and says sparse samples understate climbing.
- Two defects found in the PR #219 live check and fixed in PR #220: more than 50 samples for a trail with 120 mapped parts, and a 7 day JavaScript cache on unversioned lazy assets. Version 2.54.0 and service worker cache kt-v103 now ship.
- Not verified: first-load behavior for a visitor who already holds the 2.53.0 service worker cache. The existing upgrade browser spec passed in CI.

## Trailhead drive times, version 2.55.0 (PR #223, merged as 7687f13)

- Each campground drive time now routes to the nearest Forest Service trailhead (EDW Recreation Sites, site_type TRAILHEAD) inside the selected cell, nearest by straight line to that campground. With none listed, or when the layer fails, it routes to the cell center and the panel says so.
- Not covered: BLM and other agencies. The BLM trailhead layer returned nothing in my one test area, so it was not verified and not used.
- Names come from the agency as entered, so some read as abbreviations (for example "370/4601 Junction Th").
- Live check on kamptrail.com after the deploy, desktop 1280x900 and phone 390x844, no page errors: Tumalo Falls area, cell 1 lists 1 trailhead, first campground (Three Creek Lake Campground) shows "To 370/4601 Junction Th trailhead: 165 min drive. Over 45 min." Output: `docs/acceptance/trailhead-drive-2.55.0-live-2026-12-10.json`, checker `scripts/acceptance/trailhead-drive-live.cjs`.
- That 165 minute figure is the router's answer, not a defect. The same campground is 2.8 straight-line miles from the cell center and routes in about 151 minutes from the center. A second route call for the trailhead returned a busy error in my side check, so only the page result above is recorded for the trailhead.
- Cache: version 2.55.0, service worker `kt-v104`.
