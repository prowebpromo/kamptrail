KampTrail Tahoe handoff v2 • 10 mandatory gates and 4 Gate 5 routing gaps
Use this revision in place of the 14:50 handoff. The ten-gate table below governs sign-off. The original five checks remain required as supporting tests. Development and authorized preview testing may continue while sign-off is on hold.

December 17, 2026 • PR #256 at 003d54caa1008d75ef0213706bd29a6209825a5a

Decision  Stage both attachments as research. Use the five Tahoe records for a preview. Do not promote whole rows, set verified_by, or deploy from this review.
Claude work order addendum • Mandatory Tahoe pre-MVP sign-off
HOLD • All ten gates must pass on the same candidate. Copy the table into the Tahoe implementation PR. Start each untested item at FAIL (evidence pending). Record PASS only with a linked test or artifact, the full candidate SHA and the reviewer. A missing result, stale artifact, skip or waiver cannot count as a pass. Separate a failing test from missing evidence in the notes. Reopen sign-off on a new head. Use an explicitly authorized isolated preview to collect evidence. No MVP merge or production deployment until Chuck approves the reviewed SHA.
Gate	Current verdict	What Claude must demonstrate
1. Equipment-specific fit	FAIL • pending	For each counted 35 ft fifth-wheel match, provide the agency site ID and explicit Fifth Wheel allowance ≥35 ft on that same eligible site, including any requested hookups. Reconcile counts to unique IDs for each base. Test 34, 35 and 36 ft, generic RV only, driveway only, pad only, conflicting maxima and two sites splitting requirements. Reject unsupported clean fits.
2. Shared decisions	FAIL • pending	Replay the same IDs, vehicles and evidence generation through search, map, detail, comparison, itinerary, directions and routing. Assert identical eligibility, reasons and warnings wherever applicable. Require shared suitability and routing decisions, with tests detecting local overrides.
3. Two vehicle contexts	FAIL • pending	For the same 35 ft fifth wheel, test towing and 17, 18, 20 ft and unknown pickups at Vikingsholm. Enforce the matrix below. Warn about the narrow road to Glen Alpine beyond Fallen Leaf without rejecting the campground approach. Show a road warning separately from site fit.
4. Unknown evidence	FAIL • pending	Test missing length and missing access independently. Show an explicit advisory in every affected view, including restored plans. No green access pass. Test all 43 unknown lot maxima in staging and separate campground, highway and lot scope. Missing length alone may allow an estimate only if otherwise eligible. Unverified arrivals stay blocked.
5. Routing safety	FAIL • baseline gaps	Run the negative suite below. Require zero prohibited destinations in every request payload and zero blocked directions links, including cached, restored and offline paths. Record intercepted calls and decoded coordinates.
6. Five hikes	FAIL • pending	Show the five selected hikes for both bases. Verify ten cells against agency evidence, actual driving times and road distances for eligible pairs, fee, permit and seasonal information or explicit unknowns. Moraine is a walk from Fallen Leaf only. From Nevada Beach withhold driving until arrival verification. An unresolved driving comparison cannot be counted as fully verified. Deduplicate shared lots and record actual batch counts.
7. State preservation	FAIL • pending	Switch base and backup twice. Preserve all five hike IDs and order. Change only pickup length, preserve camping rig and hookup settings, invalidate stale warnings and times, and recompute only affected results.
8. Save and handoff	FAIL • pending	Close browser, reopen saved plan, then open the share link on a clean second device. Compare both bases, both vehicles and five hikes. Revalidate current evidence before routing. No account, paid dependency or unnecessary personal data. Test malformed and stale links.
9. Phone usability and resilience	FAIL • pending	Provide an actual phone recording with taps by step. Verify legibility, controls, no horizontal overflow, no re-entry of unchanged selections and no page errors. Simulate slow or reversed responses, offline reload, interrupted worker upgrade and recovery from kt-v116. Preserve saved rigs, filters and trips. Chuck judges usability from the phone test.
10. Independent review and approval	FAIL • pending	Claude supplies authenticated preview link without credentials, PR, full SHA, deployed release.json, version, ledger generation, CI job links and browser inventory, routing logs and evidence diff. Codex independently verifies the deployed candidate and all results. Record Chuck’s independent phone check and separate explicit owner approval before merge or production deployment.


Gate 5 • four routing gaps
All four returned listed_point in the baseline test. For each candidate fixture, require zero requests containing the unresolved pin and zero outbound directions links to it.
Fixture	Exact ID	Required behavior
Preston Valley	ridb:247316	Block the unresolved shared pin even when accessed through Preston Valley instead of Wood Camp.
Chula Vista Walk-in	usfs:10982	Withhold direct driving directions pending vehicle arrival review. Do not infer a parking location from the name.
Sawmill Walk-in	usfs:20610	Block the campsite pin. Only a separately verified entrance parking point may support driving directions.
Long Point Group, OpenStreetMap	osm:node:2330847223	Block the unresolved OSM listing independently of the Forest Service listing.


Gate 5 • required negative suite
- At production baseline b828b33, I exercised the released destination function with the published ledger, IDs and valid coordinates, without extra access metadata. All 54 ledger IDs were non-routable. Four related IDs returned routable listed points. This isolated test does not measure browser network traffic.
- Test these four IDs independently and retain the original agency and map identities.
- Retain boat-only, hike-only and walk-in fixtures, Onion Creek ridb:255308, ridb:251835, ridb:255118 and osm:way:778020775, Wood Camp ridb:247012 and osm:way:1073135441, Stevens Creek ridb:234055 and osm:way:369742932, Cabin Flat usfs:41728 and osm:node:4225912097, Long Point usfs:11236 and related unresolved aliases. Include Red Bridge and Brady’s Camp. Exercise canonical IDs, aliases and saved coordinates.
- Check origin, intermediate stop and destination across Trail-first, comparison, trip planner, route discovery and outbound directions. Intercept route.php and drive-times.php including fallback. For mixed batches inspect each coordinate, even when the overall request succeeds. For all-blocked input expect zero calls. Include a positive control proving interception works.
- Test cold start, missing ledger, delayed ledger, new restrictions after cache fill, late replies and restore. Include sanitized traces. Do not send deliberately prohibited test points to the live provider.
Sign-off record
In the PR record the candidate identity once, then attach evidence and named reviewers per gate. Track the independent phone review and production approval separately. Treat preview infrastructure PR #257 and any preview package build as prerequisites only. This checklist does not change CI or authorize a deployment.
Inputs and checks
- kamptrail_4region_trailhead_access_audit_2026-12-17.csv
- kamptrail_4region_exceptions_report_2026_12_17.md
44 rows, 20 fields each. All dates read 2026-12-17. Source labels total 24 PARTIAL, 16 CONFLICT and 4 VERIFIED. The report’s 16 issues are not a one-to-one mapping to 16 rows. Keep issue links separate. All source labels remain original researcher assessments.

37 max-length strings contain UNKNOWN, including seven with other text. Of the other seven, two report parking guidance, two report campground restrictions, two report a highway limit and one reports a lot limit. Only Vikingsholm supplies a supported numeric lot maximum in that field. Default 43 rows to unknown lot maximum, including all four marked VERIFIED. Preserve separate advisories, bans and route restrictions. A missing limit is neither a confirmed fit nor a universal reason to suppress a driving estimate.

39 rows supply 32 distinct coordinate pairs. Five lack points. The CSV has no polygon geometry. A node, lot centroid or agency facility point does not establish a verified vehicle entrance.
Tahoe implementation order
Use the shared engine with a 35 ft fifth wheel, no hookup requirement. Recompute Fallen Leaf 232769 and Nevada Beach 232768 counts against the release data. 51 and 6 are prior baselines, not live availability or hardcoded values. Use a documented open-season fixture and test closed conditions separately.
CSV record	Hike and ledger key	Treatment
23	Moraine • ltbmu-moraine-trail	1.1 mi loop. Walk from Fallen Leaf when accessible. No routing call. From Nevada Beach, show parking unverified until way 126325798 is tied to the overflow lot before site 75. Winter uses a different location. Campground lists a parking fee even though trail day use is free. Do not promise free visitor parking.
24	Lake of the Sky • ltbmu-lake-of-the-sky-trail	Show “⅜ mi to the lake”. Preserve source wording and keep distance type unstated. Taylor Creek Visitor Center has seasonal parking. Create a parking link and verify arrival before routing. No proposed fee as current.
25	Cascade Falls • ltbmu-cascade-falls-trail	2 mi round trip. Use parking:bayview_trailhead, USFS site 5070918 at 38.94387276, -120.0999657 over the older inline point. Retain previously reviewed $10/day. No wilderness permit for this route.
26	Vikingsholm • emerald-bay-vikingsholm-trail	2 mi out and back. Use State Parks lot 60507 at 38.95423694, -120.11054819. $10/day or $3 for one hour. No trailers, 18 ft maximum. Compare actual day vehicle. Do not infer pickup size from body style.
31	Grass Lake • ltbmu-glen-alpine-to-grass-lake	Show “3 mi to Grass Lake”. Keep distance type unstated. Link Glen Alpine parking separately. The USFS point is within 3 m of the CSV location. Narrow road with pedestrians and bikes. No site fee. Show wilderness permit requirement for entry and keep winter exception under review.


Supporting phone tests • original five minimum acceptance items
1. Show five hikes for each base. Each of ten cells needs a truthful mode, current estimate or explicit reason for withholding. Never fabricate a time. An unresolved parking cell is an incomplete driving comparison.
2. Exercise 17, 18, 20 ft and missing pickup length, plus towing. At Vikingsholm block towing and 20 ft before sending requests. 17 and 18 satisfy length alone. Missing length gets an advisory. Suppress cached results when now ineligible.
3. For an open-season 17 ft pickup with all other arrivals validated, expect eight eligible driving pairs, one walk and one pending parking check. Batch by base. A change to 20 ft should remove both Vikingsholm drive estimates. Test delayed responses and reload.
4. Save, open on a second device, restore both vehicles, bases and five hikes, then recheck restrictions. Do not expose personal data or rely on same-browser storage. Record screenshots, network counts, version and SHA.
5. Recheck #256 parking links against the actual implementation. No code, production counts, routing calls or devices were tested by this document review.
Source checks for all 44 records
Record numbers are one-based excluding the header. The check compared supporting_quotation with the retrieved text of each primary URL after ignoring case, punctuation, whitespace and page line markers. 28 matched and 16 need manual alignment. A match verifies text presence only. A recheck may reflect formatting, a different source or incomplete extraction. These are independent of the source status labels. Outside Tahoe, queue these notes without expanding the MVP.
Record	Source	Gemini	Quote	Review action
1	Delicate Arch	PARTIAL	Matched	Use NPS lot point 38.735084, -109.520484 for review. Oversize parking is across the street. No polygon supplied.
2	Devils Garden / Landscape Arch	CONFLICT	Matched	Separate Landscape Arch from the longer Devils Garden routes. Keep 1.9 miles round trip for Landscape Arch.
3	Windows Section (North/South Window, Turret Arch, Double Arch)	PARTIAL	Recheck	Split Windows and Double Arch. Confirm which lot has oversize stalls.
4	Park Avenue Trail	PARTIAL	Matched	Hold hike length. Verify start, finish and return transport separately.
5	Mesa Arch Trail	PARTIAL	Matched	Remove 25 ft hard cap. Parking difficulty advisory only. Lot point missing.
6	Grand View Point Trail	PARTIAL	Matched	Keep over-25 ft parking guidance. Upper limit unknown. Point missing.
7	Upheaval Dome Trail (First & Second Overlook)	PARTIAL	Recheck	Remove 25 ft hard cap. Verify both overlooks and parking separately. Point missing.
8	Grandstaff Canyon Trail	PARTIAL	Matched	24 ft and trailer ban belong to campground only.
9	Corona Arch & Bowtie Arch Trail	PARTIAL	Recheck	Check day lot identity separately from mileages.
10	Fisher Towers National Recreation Trail	CONFLICT	Recheck	Tent-only campground and turnaround warning do not establish trailhead limit.
11	Neversink Trail	PARTIAL	Recheck	Retain agency distance type. Confirm lot identity.
12	Dillon Pinnacles Trail	PARTIAL	Matched	Check hiking measurements against trail page, not just horse access.
13	Pine Creek Trail	PARTIAL	Matched	Upper trailer parking available. Do not label mandatory without an explicit rule.
14	Mesa Creek Trail	CONFLICT	Matched	Keep approach mileage separate from trail distance.
15	Curecanti Creek Trail	PARTIAL	Matched	Keep dated conditions separate from normal season.
16	Hermits Rest Trail	PARTIAL	Recheck	Recheck Hermits Rest quote and distance type against the hiking table.
17	Crystal Creek Trail	PARTIAL	Matched	Keep seasonal guidance separate from current status.
18	Evans Loop Trail (Hartman Rocks Recreation Area)	PARTIAL	Matched	Verify loop identity and parking independently.
19	Oh-Be-Joyful Trail #836 (Raggeds Wilderness)	CONFLICT	Matched	Keep runoff warning. Verify footbridge alignment before claiming a safe crossing.
20	Copper Creek Trail #983 (to Judd Falls)	PARTIAL	Matched	Separate Judd Falls hike length from distance to Conundrum. Distinguish lower and upper lots.
21	Snodgrass Trail #590	CONFLICT	Matched	USFS confirms 2.6 mi for #590. Keep endpoint-specific alternate distances separate.
22	Mill Castle Trail #450	PARTIAL	Matched	Hold point and length. Road endpoint description alone cannot verify parking.
23	Moraine Trail	PARTIAL	Matched	Walk from Fallen Leaf when accessible. No drive estimate from Nevada Beach pending parking check.
24	Lake of the Sky Trail	CONFLICT	Matched	Use 3/8 mile to shore. Visitor center parking is seasonal.
25	Cascade Falls	PARTIAL	Matched	Use Bayview 5070918. Two miles round trip. No wilderness permit for this hike.
26	Vikingsholm Trail	CONFLICT	Matched	Apply no trailers and 18 ft maximum to the lot. Omit disputed elevation.
27	Eagle Falls Trail / Eagle Lake	CONFLICT	Recheck	Hold winter permit exception and incomplete hike length. Split Eagle Falls and Eagle Lake.
28	Floating Island Lake	CONFLICT	Matched	Hold shared Tallac vehicle arrival. Do not duplicate routing.
29	Cathedral Lake	CONFLICT	Matched	Hold shared Tallac vehicle arrival. Do not duplicate routing.
30	Mount Tallac	CONFLICT	Matched	Hold shared Tallac vehicle arrival. Do not duplicate routing.
31	Glen Alpine Trail (Grass Lake / Lake Aloha)	PARTIAL	Matched	Select Grass Lake only. Do not assign Lake Aloha mileage. Narrow-road warning applies to excursion.
32	Angora Lakes Trail / Angora Lakes Resort	PARTIAL	Recheck	Keep length unresolved. Recheck road citation.
33	Van Sickle Rim Trail / TRT Connector	PARTIAL	Matched	Separate vehicle gate dates from pedestrian hours.
34	Spooner Lake Loop (and Marlette Lake)	VERIFIED	Matched	Split Spooner Loop and Marlette Lake. Fee quote alone does not verify routing.
35	Angels Landing	CONFLICT	Recheck	Separate permit from shuttle and east approach. No highway limit on visitor lot.
36	West Rim Trail to Scout Lookout	VERIFIED	Recheck	Re-source Scout Lookout permit claim. East highway limit is not a parking limit.
37	Riverside Walk / The Narrows (Bottom-Up)	VERIFIED	Recheck	Split Riverside Walk and Narrows. Verify current access and hazard conditions.
38	Emerald Pools Trails (Lower / Middle / Upper)	CONFLICT	Recheck	Separate each pool route. Verify starting stop and mileage.
39	Watchman Trail	CONFLICT	Recheck	Distinguish full Watchman route from overlook. Check walk from actual base.
40	Pa'rus Trail	VERIFIED	Matched	Use verified walking connections where applicable. Do not assume visitor center driving.
41	Canyon Overlook Trail	CONFLICT	Recheck	Apply highway restrictions only on traversed approach. Verify actual lot restrictions separately.
42	Timber Creek Overlook Trail	PARTIAL	Matched	Verify overlook lot and dates independently.
43	Taylor Creek Trail (Middle Fork)	CONFLICT	Recheck	Apply oversize parking provision only to vehicles within its scope. Verify winter conditions.
44	Northgate Peaks Trail	PARTIAL	Recheck	Keep Lava Point and Kolob Terrace evidence separate. No inferred numeric trailhead limit.