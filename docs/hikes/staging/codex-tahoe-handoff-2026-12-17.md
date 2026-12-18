# KampTrail • Tahoe phone test and four-region import review

December 17, 2026 • [PR #256](https://github.com/prowebpromo/kamptrail/pull/256) at `003d54caa1008d75ef0213706bd29a6209825a5a`

**Decision**  Stage both attachments as research. Use the five Tahoe records for a preview. Do not promote whole rows, set verified_by, or deploy from this review.

## Inputs and checks

- kamptrail_4region_trailhead_access_audit_2026-12-17.csv
- kamptrail_4region_exceptions_report_2026_12_17.md

44 rows, 20 fields each. All dates read 2026-12-17. Source labels total 24 PARTIAL, 16 CONFLICT and 4 VERIFIED. The report’s 16 issues are not a one-to-one mapping to 16 rows. Keep issue links separate. All source labels remain original researcher assessments.

37 max-length strings contain UNKNOWN, including seven with other text. Of the other seven, two report parking guidance, two report campground restrictions, two report a highway limit and one reports a lot limit. Only Vikingsholm supplies a supported numeric lot maximum in that field. Default 43 rows to unknown lot maximum, including all four marked VERIFIED. Preserve separate advisories, bans and route restrictions. A missing limit is neither a confirmed fit nor a universal reason to suppress a driving estimate.

39 rows supply 32 distinct coordinate pairs. Five lack points. The CSV has no polygon geometry. A node, lot centroid or agency facility point does not establish a verified vehicle entrance.

## Tahoe implementation order

Use the shared engine with a 35 ft fifth wheel, no hookup requirement. Recompute Fallen Leaf 232769 and Nevada Beach 232768 counts against the release data. 51 and 6 are prior baselines, not live availability or hardcoded values. Use a documented open-season fixture and test closed conditions separately.

| CSV record | Hike and ledger key | Treatment |
|---|---|---|
| 23 | Moraine • ltbmu-moraine-trail | 1.1 mi loop. Walk from Fallen Leaf when accessible. No routing call. From Nevada Beach, show parking unverified until way 126325798 is tied to the overflow lot before site 75. Winter uses a different location. [Campground](https://www.fs.usda.gov/r05/laketahoebasin/recreation/fallen-leaf-campground) lists a parking fee even though trail day use is free. Do not promise free visitor parking. |
| 24 | Lake of the Sky • ltbmu-lake-of-the-sky-trail | Show “⅜ mi to the lake”. Preserve source wording and keep distance type unstated. [Taylor Creek Visitor Center](https://www.fs.usda.gov/r05/laketahoebasin/recreation/taylor-creek-visitor-center) has seasonal parking. Create a parking link and verify arrival before routing. No proposed fee as current. |
| 25 | Cascade Falls • ltbmu-cascade-falls-trail | 2 mi round trip. Use parking:bayview_trailhead, USFS site 5070918 at 38.94387276, -120.0999657 over the older inline point. Retain previously reviewed $10/day. No wilderness permit for this route. |
| 26 | Vikingsholm • emerald-bay-vikingsholm-trail | 2 mi out and back. Use State Parks lot 60507 at 38.95423694, -120.11054819. $10/day or $3 for one hour. No trailers, 18 ft maximum. Compare actual day vehicle. Do not infer pickup size from body style. |
| 31 | Grass Lake • ltbmu-glen-alpine-to-grass-lake | Show “3 mi to Grass Lake”. Keep distance type unstated. Link Glen Alpine parking separately. The USFS point is within 3 m of the CSV location. Narrow road with pedestrians and bikes. No site fee. Show wilderness permit requirement for entry and keep winter exception under review. |

## Minimum acceptance

1. Show five hikes for each base. Each of ten cells needs a truthful mode, current estimate or explicit reason for withholding. Never fabricate a time. An unresolved parking cell is an incomplete driving comparison.
2. Exercise 17, 18, 20 ft and missing pickup length, plus towing. At Vikingsholm block towing and 20 ft before sending requests. 17 and 18 satisfy length alone. Missing length gets an advisory. Suppress cached results when now ineligible.
3. For an open-season 17 ft pickup with all other arrivals validated, expect eight eligible driving pairs, one walk and one pending parking check. Batch by base. A change to 20 ft should remove both Vikingsholm drive estimates. Test delayed responses and reload.
4. Save, open on a second device, restore both vehicles, bases and five hikes, then recheck restrictions. Do not expose personal data or rely on same-browser storage. Record screenshots, network counts, version and SHA.
5. Recheck #256 parking links against the actual implementation. No code, production counts, routing calls or devices were tested by this document review.

## Source checks for all 44 records

Record numbers are one-based excluding the header. The check compared supporting_quotation with the retrieved text of each primary URL after ignoring case, punctuation, whitespace and page line markers. 28 matched and 16 need manual alignment. A match verifies text presence only. A recheck may reflect formatting, a different source or incomplete extraction. These are independent of the source status labels. Outside Tahoe, queue these notes without expanding the MVP.

| Record | Source | Gemini | Quote | Review action |
|---|---|---|---|---|
| 1 | [Delicate Arch](https://www.nps.gov/arch/planyourvisit/parking.htm) | PARTIAL | Matched | Use NPS lot point 38.735084, -109.520484 for review. Oversize parking is across the street. No polygon supplied. |
| 2 | [Devils Garden / Landscape Arch](https://www.nps.gov/arch/planyourvisit/parking.htm) | CONFLICT | Matched | Separate Landscape Arch from the longer Devils Garden routes. Keep 1.9 miles round trip for Landscape Arch. |
| 3 | [Windows Section (North/South Window, Turret Arch, Double Arch)](https://www.nps.gov/arch/planyourvisit/parking.htm) | PARTIAL | Recheck | Split Windows and Double Arch. Confirm which lot has oversize stalls. |
| 4 | [Park Avenue Trail](https://www.nps.gov/arch/planyourvisit/parking.htm) | PARTIAL | Matched | Hold hike length. Verify start, finish and return transport separately. |
| 5 | [Mesa Arch Trail](https://www.nps.gov/cany/planyourvisit/directions.htm) | PARTIAL | Matched | Remove 25 ft hard cap. Parking difficulty advisory only. Lot point missing. |
| 6 | [Grand View Point Trail](https://www.nps.gov/cany/planyourvisit/directions.htm) | PARTIAL | Matched | Keep over-25 ft parking guidance. Upper limit unknown. Point missing. |
| 7 | [Upheaval Dome Trail (First & Second Overlook)](https://www.nps.gov/cany/planyourvisit/hiking.htm) | PARTIAL | Recheck | Remove 25 ft hard cap. Verify both overlooks and parking separately. Point missing. |
| 8 | [Grandstaff Canyon Trail](https://www.blm.gov/sites/default/files/docs/2025-12/BLM%20Moab%20Visitor%20Guide%207.16.24%20PFD_0.pdf) | PARTIAL | Matched | 24 ft and trailer ban belong to campground only. |
| 9 | [Corona Arch & Bowtie Arch Trail](https://www.blm.gov/sites/default/files/docs/2025-12/BLM%20Moab%20Visitor%20Guide%207.16.24%20PFD_0.pdf) | PARTIAL | Recheck | Check day lot identity separately from mileages. |
| 10 | [Fisher Towers National Recreation Trail](https://www.blm.gov/visit/fisher-towers-national-recreation-trail) | CONFLICT | Recheck | Tent-only campground and turnaround warning do not establish trailhead limit. |
| 11 | [Neversink Trail](https://www.nps.gov/cure/planyourvisit/hiking.htm) | PARTIAL | Recheck | Retain agency distance type. Confirm lot identity. |
| 12 | [Dillon Pinnacles Trail](https://www.nps.gov/cure/planyourvisit/horsebackriding.htm) | PARTIAL | Matched | Check hiking measurements against trail page, not just horse access. |
| 13 | [Pine Creek Trail](https://www.nps.gov/thingstodo/pine-creek-trail.htm) | PARTIAL | Matched | Upper trailer parking available. Do not label mandatory without an explicit rule. |
| 14 | [Mesa Creek Trail](https://www.nps.gov/thingstodo/boat-crystal.htm) | CONFLICT | Matched | Keep approach mileage separate from trail distance. |
| 15 | [Curecanti Creek Trail](https://www.nps.gov/thingstodo/hiking-curecanti-creek-trail.htm) | PARTIAL | Matched | Keep dated conditions separate from normal season. |
| 16 | [Hermits Rest Trail](https://www.nps.gov/cure/planyourvisit/hiking.htm) | PARTIAL | Recheck | Recheck Hermits Rest quote and distance type against the hiking table. |
| 17 | [Crystal Creek Trail](https://www.nps.gov/thingstodo/crystal-creek-trail.htm) | PARTIAL | Matched | Keep seasonal guidance separate from current status. |
| 18 | [Evans Loop Trail (Hartman Rocks Recreation Area)](https://www.blm.gov/visit/hartman-rocks-recreation-area) | PARTIAL | Matched | Verify loop identity and parking independently. |
| 19 | [Oh-Be-Joyful Trail #836 (Raggeds Wilderness)](https://www.blm.gov/visit/oh-be-joyful-campground) | CONFLICT | Matched | Keep runoff warning. Verify footbridge alignment before claiming a safe crossing. |
| 20 | [Copper Creek Trail #983 (to Judd Falls)](https://www.fs.usda.gov/r02/gmug/recreation/copper-creek-trail-983) | PARTIAL | Matched | Separate Judd Falls hike length from distance to Conundrum. Distinguish lower and upper lots. |
| 21 | [Snodgrass Trail #590](https://www.fs.usda.gov/r02/gmug/recreation/snodgrass-590) | CONFLICT | Matched | USFS confirms 2.6 mi for #590. Keep endpoint-specific alternate distances separate. |
| 22 | [Mill Castle Trail #450](https://www.fs.usda.gov/r02/gmug/recreation/mill-castle-450) | PARTIAL | Matched | Hold point and length. Road endpoint description alone cannot verify parking. |
| 23 | [Moraine Trail](https://www.fs.usda.gov/r05/laketahoebasin/recreation/trails/moraine-trail) | PARTIAL | Matched | Walk from Fallen Leaf when accessible. No drive estimate from Nevada Beach pending parking check. |
| 24 | [Lake of the Sky Trail](https://www.fs.usda.gov/r05/laketahoebasin/recreation/trails/lake-sky-trail) | CONFLICT | Matched | Use 3/8 mile to shore. Visitor center parking is seasonal. |
| 25 | [Cascade Falls](https://www.fs.usda.gov/r05/laketahoebasin/recreation/trails/cascade-falls) | PARTIAL | Matched | Use Bayview 5070918. Two miles round trip. No wilderness permit for this hike. |
| 26 | [Vikingsholm Trail](https://www.parks.ca.gov/EmeraldBay) | CONFLICT | Matched | Apply no trailers and 18 ft maximum to the lot. Omit disputed elevation. |
| 27 | [Eagle Falls Trail / Eagle Lake](https://www.fs.usda.gov/r05/laketahoebasin/recreation/eagle-falls-picnic-area-and-trailhead) | CONFLICT | Recheck | Hold winter permit exception and incomplete hike length. Split Eagle Falls and Eagle Lake. |
| 28 | [Floating Island Lake](https://www.fs.usda.gov/r05/laketahoebasin/recreation/mt-tallac-trailhead) | CONFLICT | Matched | Hold shared Tallac vehicle arrival. Do not duplicate routing. |
| 29 | [Cathedral Lake](https://www.fs.usda.gov/r05/laketahoebasin/recreation/mt-tallac-trailhead) | CONFLICT | Matched | Hold shared Tallac vehicle arrival. Do not duplicate routing. |
| 30 | [Mount Tallac](https://www.fs.usda.gov/r05/laketahoebasin/recreation/mt-tallac-trailhead) | CONFLICT | Matched | Hold shared Tallac vehicle arrival. Do not duplicate routing. |
| 31 | [Glen Alpine Trail (Grass Lake / Lake Aloha)](https://www.fs.usda.gov/r05/laketahoebasin/recreation/glen-alpine-trailhead) | PARTIAL | Matched | Select Grass Lake only. Do not assign Lake Aloha mileage. Narrow-road warning applies to excursion. |
| 32 | [Angora Lakes Trail / Angora Lakes Resort](https://www.fs.usda.gov/r05/laketahoebasin/recreation/angora-lakes-resort) | PARTIAL | Recheck | Keep length unresolved. Recheck road citation. |
| 33 | [Van Sickle Rim Trail / TRT Connector](https://parks.nv.gov/parks/lake-tahoe-nevada-state-park-3) | PARTIAL | Matched | Separate vehicle gate dates from pedestrian hours. |
| 34 | [Spooner Lake Loop (and Marlette Lake)](https://parks.nv.gov/parks/spooner-lake) | VERIFIED | Matched | Split Spooner Loop and Marlette Lake. Fee quote alone does not verify routing. |
| 35 | [Angels Landing](https://www.nps.gov/zion/planyourvisit/angels-landing-hiking-permits.htm) | CONFLICT | Recheck | Separate permit from shuttle and east approach. No highway limit on visitor lot. |
| 36 | [West Rim Trail to Scout Lookout](https://www.nps.gov/zion/planyourvisit/trail-access-information.htm) | VERIFIED | Recheck | Re-source Scout Lookout permit claim. East highway limit is not a parking limit. |
| 37 | [Riverside Walk / The Narrows (Bottom-Up)](https://www.nps.gov/zion/planyourvisit/narrowspermits.htm) | VERIFIED | Recheck | Split Riverside Walk and Narrows. Verify current access and hazard conditions. |
| 38 | [Emerald Pools Trails (Lower / Middle / Upper)](https://www.nps.gov/zion/planyourvisit/zion-canyon-shuttle-system.htm) | CONFLICT | Recheck | Separate each pool route. Verify starting stop and mileage. |
| 39 | [Watchman Trail](https://www.nps.gov/zion/planyourvisit/zion-canyon-trail-descriptions.htm) | CONFLICT | Recheck | Distinguish full Watchman route from overlook. Check walk from actual base. |
| 40 | [Pa'rus Trail](https://www.nps.gov/zion/planyourvisit/sunrise-and-sunset.htm) | VERIFIED | Matched | Use verified walking connections where applicable. Do not assume visitor center driving. |
| 41 | [Canyon Overlook Trail](https://www.nps.gov/zion/planyourvisit/east-rim-wilderness-trail-descriptions.htm) | CONFLICT | Recheck | Apply highway restrictions only on traversed approach. Verify actual lot restrictions separately. |
| 42 | [Timber Creek Overlook Trail](https://www.nps.gov/thingstodo/timber-creek-overlook.htm) | PARTIAL | Matched | Verify overlook lot and dates independently. |
| 43 | [Taylor Creek Trail (Middle Fork)](https://www.nps.gov/zion/planyourvisit/kolob-canyons-wilderness-hiking-trails.htm) | CONFLICT | Recheck | Apply oversize parking provision only to vehicles within its scope. Verify winter conditions. |
| 44 | [Northgate Peaks Trail](https://www.nps.gov/zion/planyourvisit/traildescriptions.htm) | PARTIAL | Recheck | Keep Lava Point and Kolob Terrace evidence separate. No inferred numeric trailhead limit. |
