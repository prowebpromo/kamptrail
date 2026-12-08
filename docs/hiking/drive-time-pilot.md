# 30-minute hiking drive-time pilot

Status as of December 8, 2026: candidate access points identified in Yosemite Valley. Precise vehicle entrances and routes are still unverified. No drive times should appear in the app from this evidence.

## Test the trip campers described

Leave the fifth wheel at a campground that fits the rig, then drive the unhitched truck from the campground's road entrance to legal trail parking. Keep the existing rig-fit and unknown-length options for choosing a campground. Keep mapped trail lines visible for exploring once a campground is selected. The 2- and 5-mile overlay measures geographic proximity to the campground catalog point. The drive-time pilot measures an estimated one-way road trip and has its own coverage.

## First source-reviewed candidates

| Use | Candidate | Verified access and remaining evidence |
| --- | --- | --- |
| Origin | Upper Pines Campground, Yosemite | NPS publishes road directions via Southside Drive and a campground map. Verify the precise vehicle entrance on that map and cross-check it on the routable road. The existing `osm:way:227298735` point is a campground catalog coordinate. [NPS Pines Campgrounds](https://www.nps.gov/yose/planyourvisit/pinescampgrounds.htm) |
| Destination | Yosemite Valley Trailhead Parking for Happy Isles and Mirror Lake | NPS identifies the lot beyond Curry Village and says parking is unavailable at Happy Isles or Mirror Lake. Confirm the lot's vehicle-entry coordinate. Keep the drive to the lot and the onward walk or shuttle separate. [NPS Trailhead Information](https://www.nps.gov/yose/planyourvisit/trailheads.htm) |
| Destination | Bridalveil Fall main parking lot | NPS identifies private-car access from Wawona Road and Southside Drive, an alternate lot, and potential congestion. Confirm the main lot's vehicle entry under current road directions. [NPS Bridalveil Fall Trail](https://www.nps.gov/yose/planyourvisit/bridalveilfalltrail.htm) |
| Destination | Yosemite Falls parking for Valley Loop Trail | NPS identifies Yosemite Falls and Yosemite Village as parking options and directs shuttle users to the start near stop 6. Confirm which lot entry is routed and document the walk. [NPS Valley Loop Trail](https://www.nps.gov/yose/planyourvisit/valleylooptrail.htm) |

Also choose one operator-verified parking access outside the cutoff before accepting the pilot. The geographic layer alone cannot tell whether a hiking segment has vehicle access, whether its endpoint is a trailhead, or where parking is allowed. A parking destination can serve multiple hike entries without requiring repeated route calculations.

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

The next acceptance run needs verified vehicle-entry coordinates, routed geometry with waypoint snaps, eligibility evidence for both sides of the cutoff, and a UI run on desktop and phone. The observed five-mile hiking load on the physical phone does not exercise this drive-time pilot.
