# Gunnison and Curecanti | Draft access review

Reviewed December 20, 2026. Latitude precedes longitude in decimal degrees (WGS84). This batch is for review only. Keep all arrivals null, suppress route requests and omit Gunnison from public builds until Chuck explicitly approves promotion. Gate 10 remains closed. Leave Tahoe Tasks 10–12 and the Zion and Moab rules unchanged.

## Arrival evidence

| Candidate | Latitude, longitude | Meaning |
| --- | --- | --- |
| Lake Fork | 38.4535345, -107.3270322 | CO 92 junction with the road feeding the campground levels |
| Elk Creek | 38.4700589, -107.1635176 | US 50 junction with Elk Creek Main Road |
| Elk Creek internal turn | 38.4657533, -107.1666551 | Elk Creek Main Road meets Elk Creek Campground Road |

**Lake Fork.** The Recreation.gov 234054 pin (38.4588889, -107.3300000) and [OSM 369595508](https://www.openstreetmap.org/way/369595508) representative point (38.4547809, -107.3249923) are 631.5 m apart on a 6,371 km sphere. They lie 649 m and 225 m from the junction respectively. Neither should serve as the arrival. [CO 92 segments 35719424 and 35719425](https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/31/query?objectIds=35719424,35719425&outFields=*&outSR=4326&f=pjson) share a node with [35719426](https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/32/query?objectIds=35719426&outFields=*&outSR=4326&f=pjson). The separate spur 35719432 does not lead to the loops. Compare the [NPS map](https://www.nps.gov/cure/planyourvisit/upload/CURE_Lake_Fork_Campground_Map_2025_508.pdf). USGS layers use the same December 2021 NPS Roads data. Obtain independent entrance and signage evidence before routing.

**Elk Creek.** [US 50 segments 15671054 and 31443642](https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/30/query?objectIds=15671054,31443642&outFields=*&outSR=4326&f=pjson) meet [Elk Creek Main Road 9923718](https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/32/query?objectIds=9923718,35719473,35719472&outFields=*&outSR=4326&f=pjson). Follow the geometry of 35719473 to the internal junction with 35719472. [OSM Elk Creek Road](https://www.openstreetmap.org/way/369742929) ends at 38.4700178, -107.1634986, about 4.9 m from the highway junction. [OSM 17060153](https://www.openstreetmap.org/way/17060153) starts at 38.4657010, -107.1667069, about 7.4 m from the internal turn. [GIS output](https://github.com/prowebpromo/kamptrail/actions/runs/50649305287). Compare the [NPS loop map](https://www.nps.gov/cure/planyourvisit/upload/CURE_Elk_Creek_Campground_Map_2025_508.pdf). Neither a legal turn for a particular tow combination nor signed inbound travel has been established. Exclude East Elk Creek group 234057 and Rio Grande 273348.

## Counts by definition

[NPS compendium, §2.10](https://www.nps.gov/cure/learn/management/superintendents-compendium.htm) and the campground detail panels give developed totals. Recreation.gov counts below reflect individual public site links on the review date, including seasonally closed listings. They do not measure availability.

| Facility | NPS total | Secondary directory | Public Recreation.gov rows |
| --- | ---: | ---: | ---: |
| [Elk Creek](https://www.nps.gov/cure/planyourvisit/camp_elk_creek.htm) | 155 | [153](https://campsiteatlas.com/campgrounds/234053/) | [150](https://www.recreation.gov/camping/campgrounds/234053?tab=seasons) |
| [Lake Fork](https://www.nps.gov/cure/planyourvisit/camp_lake_fork.htm) | 90 | [83](https://campsiteatlas.com/campgrounds/234054/) | [83](https://www.recreation.gov/camping/campgrounds/234054) |

Elk Creek's directory includes three host/management records. Removing those yields 150, matching the public loop counts (A 53, B 38, C 31, D 28). Two records between 153 and 155 remain unexplained. Lake Fork's seven-site gap is also unexplained. Do not infer closures or invent missing sites. Exclude administrative, host, payment and walk-in-only rows from towable inventory. The initial HTTP 403 was superseded by the December 20, 2026 [284-record audit](moab.md). The Recreation.gov API showed zero explicit fifth-wheel listings among [150 public Elk Creek records](https://www.recreation.gov/api/camps/campgrounds/234053/campsites) and [83 Lake Fork records](https://www.recreation.gov/api/camps/campgrounds/234054/campsites). Zero positive fifth-wheel records or missing data always mean UNKNOWN. RV limits, trailer classes, hookups and parking facilities cannot establish fifth-wheel fit.

## Dated operations and trails

[Winter observations](https://www.nps.gov/cure/planyourvisit/conditions.htm) on December 20, 2026 show Lake Fork campground and ramp closed, Elk Creek loops A and D open and Gateview open. No guarantee of vacancy. Keep 2027 operating dates UNKNOWN until published. [CDOT](https://www.codot.gov/news/2024/december/us50-lake-fork-bridge-reopens-friday) restored two-way travel on the US 50 Lake Fork Bridge December 6, 2024. [CO 92](https://www.nps.gov/thingstodo/co-hwy92.htm) normally remains open year-round with snow and ice exposure. Consult [COtrip](https://www.cotrip.org/) for current restrictions. Trailer approach clearance remains UNKNOWN.

[NPS one-way convention](https://www.nps.gov/cure/planyourvisit/hiking.htm) and [trail map](https://www.nps.gov/blca/planyourvisit/upload/BLCA-CURE_Trails_2025_508.pdf#page=2).

| Trail | Miles one way | Access qualification |
| --- | ---: | --- |
| Neversink | 0.5 | Trailhead arrival unverified |
| Pine Creek | 1.3 | [Dedicated NPS page](https://www.nps.gov/thingstodo/pine-creek-trail.htm) takes precedence over the 1.0 mi map entry. Steep access, limited parking and trailer drop-off at the top. |
| Dillon Pinnacles | 1.9 | [NPS horse-trailer parking](https://www.nps.gov/cure/planyourvisit/horsebackriding.htm) does not authorize fifth-wheel use. |
| Curecanti Creek | 2.0 | Pioneer Point, CO 92 |
| Crystal Creek | 1.5 | Seasonal alternate, confirm conditions |

## Parity gates before promotion

Run `node --test tests/gunnison-access.test.js`. The shared module powers the draft planner and six generated guides. Run scripts/gunnison-mobile.cjs on the PR 274 preview package and tests/browser/gunnison.spec.js against its site directory. The following checks must pass on the exact release candidate.

- Consume one access decision across search, map, detail, comparison, itinerary, directions and routing. Test the 35 ft fifth wheel with 18, 19, 20 ft and unknown pickup lengths and towing toggled. Require zero requests to unverified destinations.
- Round-trip the trip picker, dated links and saved choices. Keep current weather, alerts and fire reports separate.
- Verify Save, Copy and Share, CacheStorage revision, offline reload on Pixel 7 Chromium and origin-stopped WebKit, no console errors, 44 px targets and no horizontal overflow.
- Check offline field sheets for complete warnings, retrieval dates, no clipping and no font or API requests.
- Build the hub and five trail pages with dated structured data, direct answers, agency citations, canonicals, sitemap entries and exact planner handoffs only once the regional planner is wired.
- Require independent entrance review and Chuck's explicit production approval. Do not enable routing on the strength of this batch.

## East Portal Road

[NPS East Portal guide, page 1](https://www.nps.gov/blca/learn/upload/East_Portal_English_2026_508-2.pdf#page=1), checked December 20, 2026. Vehicles over 22 ft including trailers are prohibited on East Portal Road. Do not apply this limit to US 50 or CO 92. General trailer approach clearance remains UNKNOWN.
