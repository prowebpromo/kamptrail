# 2.63.0 design: hiking discovery and campground-to-hike comparison

Release C of the approved MVP sequence. Design and research only. No implementation until Codex reviews this note and the owner approves. Written 2026-12-17 on `design/2.63.0` at `f3728a67` (main, 2.61.0 live). It builds on 2.62.0, which is not merged. 2.62.0 code was read on `release/2.62.0` (draft PR #254), last at `ccdaabba`.

MVP step this release serves: a camper with a 35 ft fifth wheel picks a base campground and a backup, then compares five identifiable hikes. Each hike has a name, a trailhead, a length, a climb and a source. The camper sees the driving time from each base to each hike's trailhead. Saving and phone use follow in 2.64.0.

## 1. What exists today

### Verified in code on main
- `trails.js` (`KampTrailTrails`): USGS trail segments within 2 or 5 miles of one selected campground. Lists the first 30 segments. Every popup says "Difficulty: Not rated" and that a line is not a trailhead or a walking route.
- `trails-data.js` (`KampTrailTrailData.query`, `load`, `filter`): queries the USGS Trails layer with `trailtype='Terra Trail' AND hikerpedestrian IN ('Y','Yes')`. It does not request `lengthmiles`, `networklength` or `trailnumber`.
- `trail-areas-data.js` (`loadAreas`, `addFeature`): groups features by lowercased name across all publishers and adds up `cellMiles` per name. This is a same-name sum. The UI labels it "mapped mi inside the searched area". It must never become a hike length.
- `trail-areas.js` (`mount`, `renderTrails`, `estimateClimb`, `loadHeads`, `selectHead`): Trail-first panel with four cells, a named-trail list, a trailhead picker, campgrounds near a trailhead or cell center, and a climb estimate for the 4 longest named trails.
- `trail-area-camps.js`: `trailheads` reads Forest Service `EDW_RecInfraRecreationSites_02` layer 0, `site_type='TRAILHEAD'`, and keys each point by `objectid`. `blmTrailheads` reads BLM `BLM_Natl_Recs_pts` layer 14, `FET_SUBTYPE='Trail Head'`, keyed `blm:` plus `OBJECTID`. Both cap at 50. Neither links a trailhead to a trail.
- `trail-elevation.js` (`samplePaths`, `summarize`, `estimate`): up to 40 USGS 3DEP samples per trail (50 per request), counts steps of 3 m or more, never crosses a gap between parts. No difficulty.
- `tests/browser/trail-areas.spec.js`: 22 test declarations covering Trail-first areas, trailheads, climb and rig fit.

### Verified on `release/2.62.0` (not merged)
- `DataQuality.destination(p, coordinates)` returns `arrival`, `listed_point`, `map_point`, `disputed` or `unchecked`. Only `arrival` and `listed_point` are routable. With no ledger loaded every place is `unchecked`. Ledger entries match the listing id or any legacy id.
- `data/campsites/destinations.json` at `ccdaabba`: 37 entries, 23 `map_point` and 14 `disputed`. At `e165c61` it holds 45 (31 `map_point`, 14 `disputed`). Upper Onion Creek Campground (`ridb:255308`), Upper Onion Creek Group Site (`ridb:251835`) and Lower Onion Creek Group Sites (`ridb:255118`) are `disputed`. The last two share one pin.
- `KampTrailRoutes.driveTimes(origin, destinations, {direction, valid, refresh})` returns one calculation id and a status per destination: `ok`, `withheld`, `withheld_gap`, `withheld_gap_unknown`, `no_route` or `offline`. Settings: gap note at 400 m, withhold above 1,609 m, 25 destinations per table, 5 in the route fallback. Results are cached on the device for 24 hours and returned offline with their date.
- Trail-first builds trailhead features with the ids above, so every trailhead is `listed_point` unless a ledger entry exists.
- Pilot record `docs/acceptance/drive-times-2.62.0-pilot-2026-12-17.json`: Moab listed 9 trailheads. From Ken's Lake (`ridb:10040993`) the timed trailheads were all La Sal Mountains Forest Service points (Tukuhnikivatz Spring, Hazard County, Miners Basin, Moonlight Meadows, Geyser Pass). Gunnison bases were One Mile (`ridb:232156`) and North Bank (`usfs:33434`).

## 2. What the sources hold (queried 2026-12-17)

Pilot boxes: Moab `-109.75,38.45,-109.35,38.80`, Hartman Rocks `-107.05,38.45,-106.90,38.58`, La Sal `-109.35,38.40,-109.15,38.55`, Crested Butte `-107.10,38.80,-106.85,38.98`.

| Source | Unit | Length | Trailhead link | Terms |
|---|---|---|---|---|
| USGS National Digital Trails | Segment | `lengthmiles` per segment. `networklength` is the connected network | None | Public domain |
| Forest Service TrailNFS_Publish | Segment of one system trail (`trail_cn`, `bmp`, `emp`) | `gis_miles` per segment, mileposts per trail | None | No warranty. Use terms beyond that unverified |
| BLM GTLF public display | Segment (`ROUTE_PRMRY_NM`, `ROUTE_PLAN_ID`) | `GIS_MILES`, `BLM_MILES` per segment | None | Public domain label on data.gov |
| NPS Public Trails | Segment (`TRLNAME`, `FEATUREID`) | No miles field | None | Unverified |
| OSM `route=hiking` relation | Named route | `distance` tag when mapped | No trailhead role. `from` tag and `approach` role | ODbL with attribution |
| FS and BLM recreation points | Point | None | None. FS has `site_cn`, BLM has `GlobalID` and `WEB_LINK` | As above |

Measured facts:
- USGS `networklength` is not a hike length. In Hartman Rocks, Tugs Trail, Lower Jacks Trail, Bicycle Jumps Trail and Kill Hill Road all carry 6.56 mi.
- USGS repeats names across publishers. "Moab Canyon Pathway" comes from NPS (33 segments) and Utah AGRC (3). "Slickrock" comes from BLM and AGRC. A name sum would count the same ground twice.
- Delicate Arch Trail has 9 NPS segments in USGS. They add to 1.63 mi. Nothing in the record says that sum is the hike.
- The Moab box holds 347 USGS records under 65 names, with no record named Grandstaff, Corona, Portal, Moab Rim, Hidden Valley, Fisher or Hunter. The BLM hikes near Moab are absent from USGS.
- BLM GTLF layer 7 in the central Moab box returned 19 records: Slickrock Trail and the bike path. Layers 4 to 6 returned none in either pilot box. Hartman Rocks returned 138 layer 7 records, for example The Ridge in 16 segments and Bambi's Trail in 4.
- BLM layer 14 in the Moab box returned no `Trail Head` record. It returned 4 `Access Point` records and 1 `Staging Area`. Corona Arch Trailhead, Grandstaff Canyon Camping Area-Trailhead, Moab Rim Trailhead and Slickrock Bike Trail Trailhead are typed `Access Point`. Today's `blmTrailheads` drops them.
- Forest Service trails: La Sal returned 73 segments on 40 `trail_cn` values with 40 names. Crested Butte returned 68 segments on 55. No name spanned two `trail_cn` values. Segments of one trail carry mileposts (Bachelor Basin: 6 segments). The La Sal rows read had empty hiker fields, so hiking use is not stated there.
- NPS Public Trails: field list read from the service page. A direct query returned HTTP 502, so no data was read.
- OSM: Overpass could not be reached from this workspace. Whether the Moab hikes exist as `route=hiking` relations is unverified.

Counts are segments that intersect each box, not whole trails.

## 3. Proposed: what a hike record is

A hike is a reviewed entry in a new ledger, `data/hikes/hikes.json`, in the style of `destinations.json`: `{version, generation, entries}`. Code never creates a hike from mapped lines.

| Field | Content |
|---|---|
| `id` | `hike:` plus source and source id, for example `hike:usfs:5069.003091` or `hike:osm:relation:123`. Never rewritten. A replaced entry keeps its id as a legacy id |
| `name` | As the source names it |
| `source` | One record: agency, record id, URL, retrieval date |
| `length` | `{mi, kind, basis}`. `kind` is `one_way`, `round_trip`, `loop` or `not_stated`. `basis` is `stated` (quoted sentence and URL) or `record` (the source's own figure for that one identity) |
| `climb` | `{ft, basis}` when a source states it. Otherwise empty, and the app offers an estimate |
| `trailheads` | One or more trailhead ids, each with link evidence |
| `geometry` | Optional reference to one source record's line, loaded on demand |
| `verified_by`, `verified_at` | As in the destinations ledger |

Acceptable length evidence, in order:
1. A sentence from the managing agency's page for that hike, quoted with its URL.
2. The figure the source gives for one identity: Forest Service mileposts for one `trail_cn`, only when the segments cover the full milepost range with no gap, or a reviewed OSM relation's `distance`.
3. Nothing else. No same-name sums, no `networklength`, no cross-publisher merges. With no acceptable length the hike shows "Length not published" and still counts as identifiable only if the owner accepts that (decision 4).

Trailhead link. A trailhead serves a hike only through a reviewed `trailheads` entry with evidence: the agency trailhead record or page names the hike, or a reviewed OSM relation includes the point. A trailhead near a trail end is candidate evidence only, like the 300 m name rule for listings. Trailhead ids become stable source ids: `usfs-rec:` plus `site_cn`, `blm-rec:` plus `GlobalID`, `osm:node:` plus id. Existing Trail-first ids keep working. I found no code that stores a trailhead id. I did not audit saved trips, shares or reports for one.

No verified trailhead. The hike appears in discovery as "No verified trailhead". It gets no drive time, no route and no comparison slot. It keeps a map link to its source record.

## 4. Proposed: reuse of 2.62.0 destination states

Trailheads become destination ledger entries keyed by their stable id. No new state is added.
- `arrival`: a reviewed parking point apart from the trailhead pin. Routed there.
- `listed_point`: the agency pin. Routed and labelled "to the listed trailhead location".
- `map_point`: reached on foot, by boat or by river. No drive time.
- `disputed`: location under review. No drive time.
- `unchecked`: ledger not loaded. Nothing is sent.

Walk-in camping follows the no-route rule. A `map_point` base cannot be an origin. A hike that starts in the campground is shown as "Starts at this campground" with no drive time. The 1,609 m gap rule applies to trailheads exactly as to campgrounds.

## 5. Proposed: discovery

- A campground card gets "Hikes from here". It lists reviewed hikes whose trailhead lies within 25 straight-line miles of the campground, nearest first, straight-line distance shown and labelled.
- Trail-first gets a "Hikes" section above the mapped-trail list. The mapped list is renamed "Mapped trail lines (not hikes)".
- Each row: name, trailhead and its state label, length with its kind, climb or "Estimate climb", and source link.
- The camper ticks up to five hikes. "Compare from base and backup" opens the comparison.
- Outside the pilot areas the section says "No reviewed hikes here yet" and keeps the mapped lines.

## 6. Proposed: base-and-backup comparison

- Base and backup are chosen from campgrounds that fit or fit with a caveat for the active rig, by the 2.61.0 rules. Other-equipment alternatives are excluded, as Codex ruled.
- One `driveTimes` call per base: the base as origin, the five trailheads as destinations. Two table requests in all. With the fallback, at most 10 route requests.
- Table, one row per hike:

| Hike | Trailhead | Length | Climb | From base | From backup | Source |
|---|---|---|---|---|---|---|

- Each drive cell shows minutes and road miles, with straight-line miles beside them. It carries a note when the gap is over 400 m. A withheld status shows its reason, never a number.
- Each column holds the calculation id that made it. Changing the base or backup clears that column at once. A late answer whose id does not match is discarded before display.
- An unverified trailhead location is labelled in its row. A `disputed` or `map_point` trailhead never takes a slot. It is listed under the table with its reason.
- Climb: the agency figure when stated. Otherwise an "Estimate" button runs `trail-elevation.js` on that hike's own geometry. The result reads "about N ft, estimate from N samples N ft apart" and never a difficulty.
- Below 760 px the table becomes one card per hike, with base and backup times on two lines.

## 6a. Parking destinations and the day-trip vehicle (owner and Codex decision 2026-12-17)

A hike's drive destination is its parking area, not the trail start. Parking areas are reviewed ledger records of their own, linked to the hikes that use them.

- Parking record: id, name, operator, point (agency source only, never invented), restrictions with quoted source, and the hikes it serves. A hike with no verified parking point gets no drive time and no comparison slot.
- Shared parking: one route per campground to each parking area. When two hikes share a lot (Cathedral Lake and Mount Tallac at the Mount Tallac trailhead), the drive time is calculated once and shown on both rows, with the same calculation id. The table request carries each parking point once.
- Walking access: when an agency source confirms a hike starts in or is reached on foot from the campground (Moraine Trail from Fallen Leaf, if confirmed), the row reads "Walk from camp" with the stated distance, and no drive time is requested.
- Restrictions are kept in two separate groups. Campground approach: what the full rig must pass to reach the campground. Beyond the campground: what the excursion vehicle meets on the way to and at the parking area. Neither group changes campground suitability.
- No blanket legal limit is coded for a highway (for example CA-89) without an authoritative legal source. Advisories are shown as advisories, with their source.

My rig gains an optional day-trip vehicle: type (tow vehicle, car, pickup, van, other) and length. It describes the unhitched vehicle a fifth-wheel camper drives from camp, apart from the complete fifth-wheel combination used for campground fit.
- Parking compatibility compares the parking restriction with the day-trip vehicle. Vikingsholm's lot (18 ft maximum, no trailers, independently verified by Codex) shows "Fits your day-trip vehicle" only when its stated length is 18 ft or less. Longer reads "Too long for this lot".
- An unknown day-trip vehicle never gets an unconditional fit. The row reads "Parking limit 18 ft, no trailers. Add your day-trip vehicle in My rig to check." The drive time is still shown.
- Trailer prohibitions apply to the day-trip vehicle, which is unhitched by definition. They are shown, never silently satisfied.
- The day-trip vehicle is stored in the rig profile (schema bump with migration, existing profiles unchanged until edited) and never alters the fit engine's criteria.

## 7. Offline and phone

- `hikes.json` is a static file in the service worker cache, versioned by generation. A cached page with an old generation shows hikes as "unavailable" until the new file loads, as the 2.61.0 site evidence does.
- Drive times reuse the 2.62.0 cache and its offline rule. Offline cells show the cached time with its date, or "offline, no saved time".
- Climb estimates are cached on the device by hike id and generation.
- Hike geometry loads only when the camper opens a hike on the map.
- Phone: 390x844, tap targets at least 44 px, no horizontal scroll in the comparison.

## 8. Budgets

- Data: `hikes.json` at most 30 KB gzipped for both pilots. Geometry files at most 100 KB gzipped for both pilots, loaded on demand. `search-index.json` unchanged.
- Requests: two table requests per comparison, or at most 10 spaced route requests. Zero requests to any place that is not routable.
- Time: drive times shown within 3 s of opening the comparison online with the table service. Within 15 s on the fallback. No main-thread task over 50 ms when the hike list renders, on a throttled phone profile.

## 9. Acceptance scenarios (owner decision 2026-12-17, replaces the earlier pilot plan)

Suitability rules do not change to make a pilot pass. Engine results below are from the committed catalogue on `release/2.62.0` (2.61.0 engine), computed 2026-12-17. Each positive scenario's campgrounds are being verified against Recreation.gov campsite pages before they are used (docs/pilots/2.63.0-pilot-candidates.md).

1. Gunnison, 35 ft fifth wheel: honest zero. Within 50 miles of Gunnison no campground documents a 35 ft fifth-wheel site. Elk Creek (`ridb:234053`) lists 35 ft only for other equipment. Lake Fork (`ridb:234054`) has conflicting evidence. The comparison shows zero bases, names the other-equipment and conflicting groups, never counts unknowns, and offers no base it cannot support. Hikes can still be discovered, labelled as having no qualifying base for this rig.
2. Gunnison, 30 ft travel trailer: base-and-backup comparison of five hikes. Engine candidates: Elk Creek (45 qualifying sites, note: some driveways shorter than the listed vehicle length), Lake Fork (68, note: some driveways shorter than the rig), One Mile (18, no notes). Five hikes with reviewed trailheads and agency lengths, drive times from both bases in two table requests.
3. South Lake Tahoe, 35 ft fifth wheel, no required hookups: the primary MVP demonstration (approved 2026-12-17). Fallen Leaf (`ridb:232769`, 51 documented sites) base, Nevada Beach (`ridb:232768`, 6) backup, William Kent (`ridb:232874`, 16) alternative. Counts reproduced independently by Codex. Five hikes, agency distance types kept: Moraine Trail 1.1 mi loop, Cascade Falls 2 mi round trip, Vikingsholm 2 mi round trip, Cathedral Lake 2.5 mi one way, Mount Tallac 5 mi one way. Each needs a verified parking destination before its ledger entry is published. No elevation figure is published without an agency source. Acceptance: Moraine shown as walk from camp where confirmed, Cathedral Lake and Mount Tallac share one route per campground, Vikingsholm checked against the day-trip vehicle (18 ft, no trailers), an unknown day-trip vehicle gets no unconditional parking fit. Eagle Falls and Angora Lakes stay for a later round, pending route identity and distance evidence.
4. Zion supplemental validation: Watchman (`ridb:232445`, 92 candidates) and South (`ridb:272266`, 83). Campground suitability stays independent of highway access and seasonal shuttle rules. Access modes are modelled separately: drive, shuttle only (no drive time during the shuttle period), walking, seasonal vehicle, high clearance, unverified.

Moab stays the trailhead and hiking evidence pilot. No Moab campground, public or private, has published evidence of a 35 ft fifth-wheel fit, so Moab joins scenario 1's honest-zero behavior for that rig. The strict rule stays. PIN-38 Onion Creek stays `disputed`, with zero routing requests to it.

All scenarios, at 1280x900 and 390x844: every hike shows name, trailhead, length with kind, climb or estimate, and source. Two table requests per comparison. Changing the backup discards the old column. Offline replay shows cached times with dates.

## 10. Tests to write first

Each fails on main before any code.
- Ledger: rejects an entry without source, verifier or date, a length without basis, a `stated` basis without a quote and URL, an unknown trailhead id, and a summed length.
- A builder that would sum same-name USGS segments or read `networklength` fails.
- A hike with no verified trailhead gets no drive time, no request and no comparison slot.
- Destination states for trailheads: `listed_point`, `arrival`, `map_point`, `disputed`, `unchecked`. Zero requests intercepted at `api/route.php` and `api/drive-times.php` for the last three.
- Onion Creek ids as base, backup and destination: zero requests.
- One calculation per column: two quick backup changes, one late answer, nothing stale shown.
- Gap note above 400 m only. Withheld above 1,609 m.
- Offline: cached time with date, then "offline, no saved time".
- Climb estimate uses only that hike's geometry and never shows a difficulty.
- Phone layout: cards, no horizontal scroll, 44 px targets.
- Old generation reads "unavailable".

- Parking: a hike without a verified parking point gets no drive time. Two hikes sharing one lot produce one destination in the table request and identical times with one calculation id.
- Walk from camp: Moraine Trail from Fallen Leaf shows the stated walk and sends no request.
- Day-trip vehicle: Vikingsholm (18 ft, no trailers) with no vehicle set, with a 17 ft car, with an 18 ft vehicle and with a 20 ft pickup. Only the 17 and 18 ft cases read as fitting. The unknown case is conditional, never a fit.
- Profile migration: a saved schema 2 rig profile loads unchanged, the day-trip vehicle is optional, and campground fit results are identical with and without it.
- Restriction groups: a beyond-campground restriction never changes campground suitability, and a campground approach restriction is never shown as a parking limit.
- Zion: a shuttle-only trailhead inside the shuttle period sends no request and says so. Outside it, it is a normal destination.

## 11. Decisions requested from the owner

1. Length evidence. Recommended: only an agency sentence or one-identity record as in section 3. Never same-name sums or `networklength`.
2. Who adds hike entries and trailhead links. Recommended: Codex-verified entries only, as for the destinations ledger.
3. Hikes with no verified trailhead. Recommended: listed in discovery with that label, excluded from comparison.
4. Hikes with no acceptable length. Recommended: shown as "Length not published" in discovery, excluded from the five compared, since the MVP asks for a length.
5. Length kind. Recommended: show the kind the source states. Never convert one way to round trip unless the source says so.
6. Climb. Recommended: the agency figure when stated, otherwise an on-request estimate labelled as such. No difficulty rating.
7. OpenStreetMap. ODbL attribution and share-alike may apply to a published hike ledger built from OSM. Recommended: use OSM only as a pointer to agency evidence in 2.63.0. Publish no OSM-derived geometry or length until the owner accepts the ODbL terms.
8. BLM `Access Point` records named as trailheads. Recommended: accept them only through reviewed ledger entries. No name-based code rule.
9. Stable trailhead ids (`site_cn`, `GlobalID`) for hike-linked trailheads. Recommended: yes, with existing ids still resolving.
10. Discovery radius. Recommended: 25 straight-line miles to the trailhead, labelled as straight-line.
11. Pilot scenarios (revised 2026-12-17 at the owner's direction). Three scenarios replace the Moab and Gunnison pilot picks: Gunnison 35 ft fifth wheel (honest zero), Gunnison with a documented qualifying rig, and a verified two-campground market for a 35 ft fifth wheel. Recommended: the owner approves the base, backup and five hikes for each positive scenario from the verified candidate list in docs/pilots/2.63.0-pilot-candidates.md. Decisions 1 to 10 are approved as recommended.

## 12. Not in this release

- Saving the comparison, itineraries and phone handoff (2.64.0).
- Difficulty ratings, trail conditions, closures and permits.
- Hikes outside the two pilots, and any national hike import.
- Building hikes from mapped segments.
- Moving any pin. Wrong pins become `disputed`.
- Changes to the 2.62.0 router, gap rules or cache.

## 13. Risks

- Coverage. The best-known Moab BLM hikes are absent from USGS and GTLF. The pilot depends on manual, reviewed entries.
- Review load. Each hike needs a source, a length, a trailhead link and a verifier.
- Provider. Two table requests per comparison add to the FOSSGIS dependency named in 2.62.0.
- 2.62.0 is unmerged. Any change to `destination` or `driveTimes` there changes this design.

## Sources

- USGS, How to access or view the USGS trails dataset (public domain): https://www.usgs.gov/national-digital-trails/how-access-or-view-usgs-trails-dataset
- USGS Trails layer, queried 2026-12-17: https://partnerships.nationalmap.gov/arcgis/rest/services/USGSTrails/MapServer/0
- Forest Service TrailNFS_Publish layer, queried 2026-12-17: https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_TrailNFSPublish_01/MapServer/0
- Forest Service TrailNFS_Publish metadata (use constraint, no warranty): https://data.fs.usda.gov/geodata/edw/edw_resources/meta/S_USA.TrailNFS_Publish.xml
- Forest Service Recreation Sites layer: https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecInfraRecreationSites_02/MapServer/0
- BLM GTLF public display service, queried 2026-12-17: https://gis.blm.gov/arcgis/rest/services/transportation/BLM_Natl_GTLF_Public_Display/MapServer
- BLM Natl GTLF Public Managed Trails on data.gov (public domain label): https://catalog.data.gov/dataset/blm-natl-gtlf-public-managed-trails
- BLM recreation points layer 14, queried 2026-12-17: https://gis.blm.gov/arcgis/rest/services/recreation/BLM_Natl_Recs_pts/MapServer/14
- NPS Public Trails layer (fields read, data query returned 502): https://mapservices.nps.gov/arcgis/rest/services/NationalDatasets/NPS_Public_Trails/FeatureServer/0
- OpenStreetMap wiki, Tag:route=hiking: https://wiki.openstreetmap.org/Tag:route=hiking
- OpenStreetMap copyright and license (ODbL): https://www.openstreetmap.org/copyright

Unverified: NPS data terms, Forest Service terms beyond the no-warranty text, OSM coverage of Moab and Gunnison hikes, and stated lengths for any pilot hike.
