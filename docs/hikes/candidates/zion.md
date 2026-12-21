# Zion intake review · 2026-12-19

**Hold all promotion.** The companion [input](zion.json) is research only for the [region intake](../region-candidates.md). No published arrival, season, rig suitability or routing authorization follows from this draft. An agency location, parking lot, trail and road segment have different scopes.

Run from the repository root with Node 24.

```sh
node scripts/stage-region-candidates.js < docs/hikes/candidates/zion.json
node --test tests/region-candidates.test.js
```

## Candidate origins

The UT facility export at 933f344 was retrieved 2026-11-29. Coordinates in the intake are latitude first, copied from those facility records only. RIDB site generation 46ac1c9ae8f9d06d has no independent retrieval date in its header. See the [dated inventory snapshot](zion-inventory.json) and the reconciliation below. Do not present overnight export totals as reservable inventory.

| Candidate | Facility | RV | Travel trailer | Fifth wheel | Triage only |
|---|---|---:|---:|---:|---|
| Watchman | [232445](https://www.recreation.gov/camping/campgrounds/232445) | 93 / 76 | 161 / 76 | 93 / 76 | Year-round facility. C/D and F restrictions exclude combinations at or above 19 ft. E group sites are tent-only. |
| South | [272266](https://www.recreation.gov/camping/campgrounds/272266) | 104 / 85 | 104 / 82 | 104 / 83 | No hookups. [NPS winter closure](https://www.nps.gov/zion/planyourvisit/south-campground.htm) varies annually. Recreation.gov and NPS describe different March boundaries. Require explicit operating dates. |

First number counts positive named equipment lengths, weighted by class multiplicity. Second counts the subset with at least 35 ft, flags equal to zero and no shorter positive vehicle or driveway limit. These overlap across equipment. Unknown secondary measurements, loop rules, road eligibility and availability remain unresolved. Do not use as bookable counts. South's OSM way 524270563 is about 246 m from the facility point. Neither establishes a legal driveway. Check both camps independently.

## Inventory reconciliation · checked 2026-12-19

[Builder](../../../scripts/build_ridb_sites.py) counts distinct overnight campsite IDs in Campsites_API_v1.csv before the visitor-role filters. The [role audit](../../../data/sources/ridb-site-audit.json) and site summary share generation 46ac1c9ae8f9d06d. On the operator pages linked above, count distinct site labels under Available Campsites regardless of vacancy. These are not live booking counts.

- [Watchman](https://www.nps.gov/zion/planyourvisit/watchman-campground.htm) has 192 raw records less five non-reservable management rows (A026, E006, C001, B018b, B053b), two payment entries and A001 (ID 478, MANAGEMENT, Not Available, role UNKNOWN). The latter is missing from the public list, not proven an admin site. That leaves 184 public labels including 92 electric, 68 standard nonelectric, 18 walk-to and six group tent sites. [Earlier reconciliation](../../acceptance/watchman-232445-reconciliation-2026-12-17.md) found 16 shorter conflicting limits and no clean 35 ft fifth-wheel matches. The 76 are caveated.
- South has 128 raw records less four non-reservable management entries (1 NEW MASTER, A 54, A 10, B 54). The 124 public labels comprise 106 standard nonelectric and 18 walk-to. Do not add separate group capacity to this list without reconciling the booking records.

All twelve excluded names are absent from the respective operator lists. This reconciles aggregate totals, not a one-to-one audit of every active campsite ID. The snapshot preserves the original UTC source times for both facilities' status, length and restriction notice caches. Never substitute this review date for source retrieval. Site status uses the run start. Refresh the generation, audit and dated snapshot together on inventory changes.

## Vehicle junctions checked 2026-12-20

All GIS links below retrieved 2026-12-20. WGS84 (EPSG:4326), latitude first in the table, longitude first in GIS queries. [Utah roads](https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/UtahRoads/FeatureServer/0/query?geometry=-112.992,37.196,-112.981,37.205&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outSR=4326&outFields=*&f=json) and [Census TIGER local roads](https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/8/query?geometry=-112.992,37.196,-112.981,37.205&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outSR=4326&outFields=*&f=json) compared with [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) and USGS imagery. Residuals measure disagreement between maps in a local plane (88,600 m per degree longitude, 111,200 per degree latitude). These are not survey error bounds. Imagery capture date and field signage remain unconfirmed. PASS applies only to the physical junction, never permission, stall fit or turn-by-turn lane choice.

| Junction | Latitude, longitude | Evidence and uncertainty |
|---|---|---|
| Watchman PASS | 37.1987233, -112.9860116 | [Node 1758008116](https://www.openstreetmap.org/node/1758008116) at the start of [inbound way 1282531218](https://www.openstreetmap.org/way/1282531218), opposite way 1282531217. [USGS registration island](https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=-112.9874,37.1975,-112.9849,37.2000&bboxSR=4326&imageSR=4326&size=530,530&format=jpg&f=image). About 2.6 m to Utah 393573. Do not snap to outbound lane. |
| South PASS | 37.2046815, -112.9833816 | [Node 84267588](https://www.openstreetmap.org/node/84267588) joins 10195936 to the Nature Center approach and divided lanes. [USGS fork](https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=-112.985,37.203,-112.982,37.206&bboxSR=4326&imageSR=4326&size=460,460&format=jpg&f=image). Utah 174113/169467 junction about 9.3 m away and TIGER 5401872/6086878 about 6.7 m away. Use the fork only, never infer which lane is open. |
| Visitor Center regular parking PASS | 37.1990079, -112.9858142 | [Node 1758008118](https://www.openstreetmap.org/node/1758008118) joins 1282531214 to [parking aisle 603855479](https://www.openstreetmap.org/way/603855479). [USGS east-side aisle](https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=-112.987,37.198,-112.985,37.200&bboxSR=4326&imageSR=4326&size=500,500&format=jpg&f=image). About 1.6 m to Utah 393573. Not the nearby foot crossing 84266958. Oversize lot entrance UNKNOWN. |
| Canyon Overlook north UNKNOWN | null | [Area 388764251 and highway 45845688](https://www.openstreetmap.org/query?lat=37.214681&lon=-112.939592) lack a separately corroborated ingress node. [Utah 169491](https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/UtahRoads/FeatureServer/0/query?geometry=-112.943,37.212,-112.937,37.216&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outSR=4326&outFields=*&f=json) is the highway. [USGS bend](https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/export?bbox=-112.942,37.212,-112.938,37.216&bboxSR=4326&imageSR=4326&size=520,520&format=jpg&f=image) does not resolve a legal ingress versus egress. Require a mapped driveway connection or georeferenced traffic plan. [Right turns in and out](https://www.nps.gov/zion/planyourvisit/zion-canyon-trail-descriptions.htm) apply immediately east of the tunnel. Do not substitute that lot for north parking. |

NPS cross-check, same retrieval date and datum. [Visitor Center polygons](https://mapservices.nps.gov/arcgis/rest/services/NationalDatasets/NPS_Public_ParkingLots_Geographic/FeatureServer/0/query?geometry=-112.992,37.196,-112.981,37.205&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outSR=4326&outFields=*&f=json) distinguish VC Parking Lot 1452 from shuttle bus parking 1884 and South Entrance parking 1725. [Canyon polygons](https://mapservices.nps.gov/arcgis/rest/services/NationalDatasets/NPS_Public_ParkingLots_Geographic/FeatureServer/0/query?geometry=-112.943,37.212,-112.937,37.216&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outSR=4326&outFields=*&f=json) share the same trailhead parking label. North 2342 has four distinct vertices. Tunnel-side 1510 is separate. Both have unknown public access and positional accuracy fields. Neither encodes an entrance. The [NPS roads query](https://mapservices.nps.gov/arcgis/rest/services/NationalDatasets/NPS_Public_Roads_Geographic/FeatureServer/0/query?geometry=-112.943,37.212,-112.937,37.216&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outSR=4326&outFields=*&f=json) returned zero features in this envelope. Missing road coverage does not imply closure.

South's facility location (37.2016667, -112.9855556) and [camp area](https://www.openstreetmap.org/way/524270563) representative point (37.2034797, -112.9839644) differ by about 246 m. Neither identifies the fork. The Visitor Center's NPS landmark and [parking area 700428014](https://www.openstreetmap.org/way/700428014) reference (37.199913, -112.990573) differ by about 306 m. Neither identifies the east aisle. Keep the raw intake unchanged. Do not average any of these points.

## Agency context checked 2026-12-19

- [Watchman map](https://www.nps.gov/zion/planyourvisit/upload/Watchman-Regulations-Handout-8-5x14-2.pdf) and [South map](https://www.nps.gov/zion/planyourvisit/upload/South-Campground-Map-and-Regs-23.pdf) identify access layout but do not certify the two source points as driveway entrances. Use the independently checked junctions above for review. Do not average the South pins.
- [NPS directions](https://www.nps.gov/zion/planyourvisit/directions.htm) give 37.200190, -112.987139 for the visitor center. This is a landmark only. [Pa'rus](https://www.nps.gov/thingstodo/hike-pa-rus-trail.htm) and [Watchman](https://www.nps.gov/thingstodo/hike-watchman-trail.htm) have separate pedestrian paths. [Watchman alert](https://www.nps.gov/zion/planyourvisit/conditions.htm) posted 2026-08-31 still reports repair closure. No automatic expiration.
- [Grotto](https://www.nps.gov/thingstodo/hike-grotto-trail.htm) begins at the Lodge at stop 5 for this itinerary, with stop 6 at the other end. [Temple of Sinawava](https://www.nps.gov/places/temple-of-sinawava.htm) is stop 9. Neither bus stop is a private-car pin. [Canyon Overlook](https://www.nps.gov/thingstodo/hike-canyon-overlook.htm) needs a north-lot entrance, not the tunnel portal.

[Draft-only preflight](../../../scripts/zion-access.js) evaluates measured limits and published fall/winter restrictions. It separates geometry for review from the outbound route point, which remains null. No-service dates do not establish private access. Winter update reviewed December 20, 2026. The [NPS shuttle table](https://www.nps.gov/zion/planyourvisit/zion-canyon-shuttle-system.htm) and [winter guide](https://www.nps.gov/zion/planyourvisit/upload/26-27-FallWinter-InfoGuide-alt.pdf) confirm holiday service through January 2. Suspension starts January 3. No exact spring restart is published. January 3 through February are winter suspension days. From March onward trip-specific service remains UNKNOWN. March 1 is not a restart date. [South Campground](https://www.nps.gov/zion/planyourvisit/south-campground.htm) lists a winter closure through March 14, including January 1, January 18 and February 15. Dates vary annually. March 15 is unconfirmed. The browser loads the same engine as a fingerprinted shell asset. Recheck all time-sensitive sources before connecting to any planner view.

## Candidate destinations

[Fall/winter NPS guide](https://www.nps.gov/zion/planyourvisit/upload/26-27-FallWinter-InfoGuide-alt.pdf) lists round trips. Shared visitor center identity is provisional. Validate each pedestrian path separately from each road endpoint.

| Hike | Miles round trip | Candidate arrival | Required behavior before promotion |
|---|---:|---|---|
| Pa'rus | 3.5 | Visitor Center | Verify walking access from each camp. No artificial zero-minute drive. |
| Watchman | 3.3 | Visitor Center | Hold closed pending explicit reopening. NPS alert dated Aug 31 reported repairs. Recheck [alerts](https://www.nps.gov/zion/planyourvisit/conditions.htm). This is a trail closure, not a camp closure. |
| Grotto | 1 | Zion Lodge, stop 5 | Resolve shuttle access and endpoints. Do not assume a lodge reservation. |
| Riverside Walk | 2.2 | Temple of Sinawava, stop 9 | Verify stop and seasonal access. Do not extend into the Narrows. |
| Canyon Overlook | 1 | North lot east of tunnel | [Compendium](https://www.nps.gov/zion/learn/management/superintendents-compendium.htm) excludes vehicles and combinations over 19 ft here. Never transfer the rule to another lot. |

[Shuttle](https://www.nps.gov/zion/planyourvisit/zion-canyon-shuttle-system.htm) service restricts private driving north of Canyon Junction. No private route without affirmative date and access evidence. A shuttle ride is separate from a drive estimate. [Entry fee](https://www.nps.gov/zion/planyourvisit/basicinfo.htm) is separate from site, parking and permit terms. Do not infer a hike permit exemption from shuttle rules.

[Highway limits](https://www.nps.gov/zion/planyourvisit/large-vehicles.htm) apply between Canyon Junction and the East Entrance. Single vehicle length cap 35 ft 9 in. Combination cap 50 ft with trailer hitch-to-rear-axle cap 26 ft. Both have width 7 ft 10 in, height 11 ft 4 in and weight 50,000 lb limits including attachments. Do not add nominal truck and fifth-wheel lengths or infer the pivot measurement. Model the South Entrance via Springdale separately. NPS explicitly distinguishes oversized vehicles arriving there for a stay at Watchman or South from through traffic. That exception authorizes neither an eastbound crossing nor an individual site fit. The existing RIDB road excerpts lack the full combination rule. Use the segment-specific NPS source. Both campgrounds require reservations. Do not treat 2026 operating windows as confirmed July 2027 access. Block unsafe requests before dispatch, including interaction with an unverified alternate route.

## Integration boundary

At the baseline, neither facility ID has a dedicated entry in data/campsites/destinations.json (generation 8f76139cbe66df9a). The generic destination fallback can label an ordinary listed point routable without marking it verified. The stay planner also discovers established camps by radius. Do not enable the region by inserting a center alone. Gate every origin by verified arrival and eligibility, including extra nearby camps, and validate each destination independently. Test zero outgoing requests before measuring route times.

## Draft planner integration · 2026-12-20

The planner uses the explicit catalog in scripts/zion-access.js. Raw candidate intake remains unpromoted. Generic listings are map-only. Only an unhitched car or pickup with positive measured length through 19 ft can request a passenger estimate from the Watchman entrance to regular Visitor Center parking for Pa'rus. The estimate covers only the road segment. A campsite, pedestrian route, parking space, highway crossing or rig fit is never authorized by that estimate. South dates, shuttle service in 2027, A001 role, oversized parking entrance and north lot ingress remain UNKNOWN. Do not extrapolate availability.

The PR-only mobile workflow builds an isolated preview on loopback and uses deterministic route responses. Run scripts/zion-mobile.cjs against dist/preview/site after building the preview package for #272. WebKit uses a stopped origin with a fresh context. Playwright 1.57.0 / WebKit 26.0 setOffline navigation and persistent CacheStorage limitations remain separate. The historical Gate 10 tests are unchanged.

## Acceptance checklist before deployment

- Resolve north-lot ingress, oversized parking, pedestrian connections and site access before enabling directions. Exercise non-drive-in, walk-in, bad coordinates and unknown dates with zero prohibited network calls. Cover 18, 19 and 20 ft at the north lot and unknown combination measurements.
- Verify winter and selected summer dates in America/Denver, including carryover, live conditions labels, dual-vehicle switches and stale requests. Require parity across search, map, detail, comparison, itinerary, directions and routing.
- Verify Save, Copy, Share and both evidence cache entries before offline reload. Require clean Chromium and WebKit origin-stopped logs. Track Playwright 1.57.0 / WebKit 26.0 offline navigation and persistent CacheStorage controls separately. Neither clears Zion.
- Verify 44 px controls, no overflow, offline print without network or clipping and preservation of dates and caveats.
- Verify the static hub and five trail pages, sitemap, canonical, dated schema and planner links on the approved build. Test saved-profile retention, full CI and authenticated preview before requesting Chuck's approval.
