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
