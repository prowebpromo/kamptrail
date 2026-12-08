# 30-minute hiking drive-time pilot

On December 8, 2026, three car-route probes from Upper Pines reached independently reviewed parking driveways on opposite sides of the 30-minute cutoff. These are static model estimates for an unhitched pickup with access open. The timed probes did not measure traffic, live accessibility, parking wait or walking time. [Route evidence](evidence/drive-time-pilot.json)

## Test the trip campers described

Leave the fifth wheel at a campground that fits the rig, then drive the unhitched truck from the campground's road entrance to legal trail parking. Keep the existing rig-fit and unknown-length options for choosing a campground. Keep mapped trail lines visible for exploring once a campground is selected. The 2- and 5-mile overlay measures geographic proximity to the campground catalog point. The drive-time pilot measures an estimated one-way road trip and has its own coverage.

## Observed road estimates

| Parking access from Upper Pines | Raw duration | Road distance | Cutoff result when access is open |
| --- | ---: | ---: | --- |
| Bridalveil Fall main parking | 1,210.7 seconds | 13,124.3 m | Within 30 minutes |
| Yosemite Falls day-use parking | 543.7 seconds | 4,616.9 m | Within 30 minutes |
| Chilnualna Falls parking, Wawona | 3,749.2 seconds | 50,137.3 m | Outside 30 minutes |

The NPS Pines map and NPS Public Roads show the campground driveway at Happy Isles Loop Road. The NPS and OpenStreetMap junctions are about 3 meters apart. The route starts about 14 meters inside the campground-side connection so it snaps to the campground driveway. The FOSSGIS OSRM response reported zero offset for both inputs in each route. The stored geometry and steps show the shared departure via Happy Isles Loop Road, the one-way valley approach and the turn into each distinct parking driveway. For Chilnualna Falls, the agency's general estimate of an hour between Yosemite Valley and the Wawona area is consistent with the observed model result. [NPS Pines map](https://www.nps.gov/yose/planyourvisit/images/pinescombined.jpg) · [NPS Public Roads](https://mapservices.nps.gov/arcgis/rest/services/NationalDatasets/NPS_Public_Roads_Geographic/FeatureServer/0) · [NPS Wawona area](https://www.nps.gov/yose/planyourvisit/wawonahikes.htm)

The NPS road status page, updated December 4, listed Yosemite Valley roads and Wawona Road open, Upper Pines open by reservation, and the trail to the top of Chilnualna Falls reopened. It also lists weekday work delays at El Capitan Bridge. NPS says Bridalveil Fall can be reached year-round, but the mapped parking driveway has a gate with no operator hours established in this review. Live access and lot capacity were unverified for all lots. Keep these estimates conditional on access being open, and defer to operator information for date-specific access. [NPS Current Conditions](https://www.nps.gov/yose/planyourvisit/conditions.htm) · [NPS Bridalveil Fall Trailhead](https://www.nps.gov/places/000/bridalveil-fall-trailhead.htm)

## Source-reviewed access points

| Use | Candidate | Verified access and remaining evidence |
| --- | --- | --- |
| Origin | Upper Pines Campground, Yosemite | NPS publishes road directions and a campground map. NPS Public Roads features 14352 and 13934 corroborate the road junction at OpenStreetMap node 89046368. The route uses the vehicle entrance rather than the campground catalog point. [NPS Pines Campgrounds](https://www.nps.gov/yose/planyourvisit/pinescampgrounds.htm) · [Entrance junction](https://www.openstreetmap.org/node/89046368) |
| Destination | Yosemite Valley Trailhead Parking for Happy Isles and Mirror Lake | NPS identifies the lot beyond Curry Village and says parking is unavailable at Happy Isles or Mirror Lake. Confirm the lot's vehicle-entry coordinate. Keep the drive to the lot and the onward walk or shuttle separate. [NPS Trailhead Information](https://www.nps.gov/yose/planyourvisit/trailheads.htm) |
| Routed destination | Bridalveil Fall main parking lot | NPS identifies private-car access from Wawona Road and Southside Drive, an alternate lot, and potential congestion. NPS POI 20476 corroborates the parking area served by the mapped driveway. The paved walk begins at the lot. [NPS Bridalveil Fall Trail](https://www.nps.gov/yose/planyourvisit/bridalveilfalltrail.htm) · [Lot driveway](https://www.openstreetmap.org/way/220380917) |
| Routed destination | Chilnualna Falls parking | NPS identifies a vault toilet at the trailhead parking area. NPS POIs 20231 and 21941 place the toilet beside the mapped lot and the trail start farther east. The route ends on the connected gravel driveway. [NPS Chilnualna Falls Trailhead](https://www.nps.gov/places/000/chilnualna-falls-trailhead.htm) · [Lot driveway](https://www.openstreetmap.org/way/108849479) |
| Destination | Yosemite Falls parking for Valley Loop Trail | NPS identifies Yosemite Falls and Yosemite Village as parking options and directs shuttle users to the start near stop 6. Confirm which lot entry is routed and document the walk. [NPS Valley Loop Trail](https://www.nps.gov/yose/planyourvisit/valleylooptrail.htm) |

The geographic layer alone cannot tell whether a hiking segment has vehicle access, whether its endpoint is a trailhead, or where parking is allowed. A parking destination can serve multiple hike entries without requiring repeated route calculations.

## Calculate locally and keep the evidence

1. Start with one campground and at most four verified parking destinations. For every pair record stable campground and access IDs, vehicle-entry coordinates, agency and coordinate-source links, access restrictions, and review date. Have a second reviewer check driveway placement and inspect any park-provided seasonal or road status. [Yosemite Current Conditions](https://www.nps.gov/yose/planyourvisit/conditions.htm)
2. Route each pair separately using an approved car router or a local OpenStreetMap road extract. The existing `api/route.php` returns distance, duration and geometry, but its normalized response omits provider waypoint snaps. For the pilot capture provider waypoint positions and distances, record the road data snapshot when available, and inspect the route start and end, one-way roads and access gates against the official map. Reject snaps to an adjacent road or across a barrier. The public FOSSGIS instance is a light-use service with a one-request-per-second limit and no heavy usage, so the trail layer must never trigger a request per segment. [Routing implementation](../../api/_lib/routing.php) · [FOSSGIS policy](https://routing.openstreetmap.de/about.html)
3. Store reviewed estimates keyed by campground entrance and parking access, with raw seconds, distance, source and calculation date. Read that local snapshot for the pilot. A missing result, route failure, closure or uncertain access shows the appropriate unavailable or unknown state. Keep closure and congestion caveats visible, and put parking walk or shuttle notes alongside the estimate.

## Acceptance before exposing drive-time results

| Check | Pass condition |
| --- | --- |
| Route accuracy | An agency map and road geometry confirm that each route reaches the intended legal vehicle entry. A known no-parking trailhead resolves to the documented separate parking access or has no drive estimate. |
| 30-minute cutoff | A verified pair at or below 1,800 unrounded seconds is eligible. A pair above 1,800 seconds is ineligible. Deterministic tests also cover exactly 1,800 seconds, 1,801 seconds and missing durations. |
| Coverage | The app explains that estimates are available for selected trail access points only. An empty result distinguishes an area with no pilot data from an area with reviewed access points outside the selected time. |
| Access changes | A posted closure, restricted vehicle access or wrong snap cannot display a qualifying estimate. An estimate has an as-of date and excludes live traffic and parking delays. |
| Offline and requests | The bounded data snapshot remains readable when the app is available offline. Opening the trail layer or changing the filter sends no route requests. |
| RV planning | Campground fit remains separately filterable, including the existing unknown-length option. Pickup estimates never imply fifth-wheel fit or tow-route suitability. |
| Trail discovery | A valid agency-listed hike can appear without reviews or popularity data. Missing foot traffic information stays unknown. |

The route probes cover both sides of the cutoff. A second review of the coordinates and access caveats, a current access check for the planned visit, and desktop and phone UI acceptance remain open. The earlier physical-phone observation covered the five-mile hiking overlay only.

## Review in the map

On the separate pilot branch, start the local app and open `/?source=pwa&trail-drive-time=pilot`. Select Upper Pines Campground, close the campground popup, enable the hiking layer, and open the hiking panel. The pilot defaults to destinations within 30 minutes by road. Clear that filter to see the over-cutoff example. The difficulty filter uses National Park Service descriptions of complete hikes. Individual USGS segments keep their existing unrated status.

The controls read a local snapshot. Filter changes make no route requests. The pilot covers three reviewed parking destinations from Upper Pines and four hikes. Columbia Rock and Top of Yosemite Falls share a verified Yosemite Falls day-use approach. The hike distances exclude the walk from that lot. See the [NPS hike descriptions](https://www.nps.gov/yose/planyourvisit/yosemitefallstrail.htm) and [parking listing](https://www.nps.gov/places/000/yosemite-falls-parking.htm). This branch is for review before any rollout.

Choose **My rig** to set the campsite fit length and apply the profile before selecting a campground. Result cards distinguish reported fit from undocumented fit. Exact site fit still depends on the site record. Open a reviewed hike for its source, elevation gain and parking notes. **List nearby unrated trail segments** controls the separate USGS segment list. Difficulty and drive-time filters apply to the reviewed hikes, while the purple overlay remains a geographic view.
