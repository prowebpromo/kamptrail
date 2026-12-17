# 2.62.0 design: shared destinations and driving times

Release B of the approved MVP sequence (owner approval 2026-12-16). Design and research only. No implementation until Codex reviews this note and the owner approves. Written 2026-12-17 on main at `6754993` (2.60.5 live, 2.61.0 in review on #250).

MVP step this release serves: from one base campground, see driving times to several trailheads, with no route offered to a place a car cannot reach and no time shown for a location in doubt.

Acceptance (from the approved plan): zero routing requests to an ineligible place, one calculation per result, stale results discarded.

## What exists today (verified in code on main)
- One router: FOSSGIS OSRM car routing through `api/route.php`. 2 to 26 points per request. The server allows one request per 1.1 s across all users and 60 an hour per client. Results cached on the device for 24 hours.
- Four callers reach it: Trail-first "Check drive time" (`trail-areas.js`, one campground to one trailhead per click), the trip planner (`trip-planner.js`), route discovery detours (`routes.js`), and outbound direction links (`DataQuality.routingAction`, used by popups and the trip planner).
- One eligibility check exists: `DataQuality.drivable` and `routingAction` read BLM access wording only. A site BLM describes as reached by river or on foot gets a map point, never a route.
- Not covered: Recreation.gov and Forest Service boat-in or walk-in campgrounds, known wrong pins, disputed arrivals (Stevens Creek), and the gap between a pin and the nearest road.
- Trail-first drive time: one route per click, to the trailhead nearest in a straight line, minutes only. No road distance, no straight-line distance beside it, no pin-to-road gap. Results keyed by area, trailhead and campground. A late answer for an old selection is dropped, but the display is not tied to the calculation that made it.

## Proposed design

### 1. One destination record for every place the app can route to
`DataQuality.destination(p)` returns, for a campground, dispersed site or trailhead:

| State | Meaning | Drive time and directions |
|---|---|---|
| `arrival` | A reviewed vehicle arrival point, kept apart from the listing pin | Routed to the arrival point. Labelled "to the reviewed arrival point" |
| `listed_point` | No review. The listing's own coordinates | Routed to the pin. Labelled "to the listed location", with the pin-to-road gap when it is large |
| `map_point` | Agency wording or a reviewed entry says arrival is by boat, on foot or by river | No route, drive time or detour. A map link only. Same as today's BLM rule |
| `disputed` | Sources place the listing in different spots, or the arrival is under review | No drive time and no route. A map link with "Location under review", and the reason |

Today every listing behaves as `listed_point` unless BLM wording makes it `map_point`. The new states come only from evidence:
- BLM access wording, as now.
- A reviewed ledger, `data/campsites/destinations.json`: `{id: {state, point?, reason, source, reviewed_by, reviewed_at}}`. Entries are keyed by published listing id and follow merges like the identity ledger. The build rejects an entry for an id that no longer resolves.
- Initial entries, all from findings already recorded, with no new investigation: Cascade River `usfs:36913` (disputed, about 44 km from its Forest Service reference, sharing a pin with Wilson Lake `usfs:36965`), Devil Creek `usfs:66330` (disputed, 23.3 km), Red Bridge `usfs:13388` (disputed, 15.3 km), Wood Camp (now merged into `ridb:247012` since 2.60.4, so the check moves to that host's point and is recomputed before an entry is written), Stevens Creek `ridb:234055` (disputed arrival until reviewed). Boat-in and walk-in campgrounds already logged as needing no driving route: Bartoo, Kalispell, Hideout Canyon, Jarvies, Fishermans Group (`map_point`, each checked against its own agency record when entered).
- Site data alone marks no campground `map_point`. In the 2026-12-16 data no Recreation.gov campground has only walk-in, boat-in or hike-in visitor sites, and 6 mix them with drive-in sites. Those keep a route, with the access note 2.61.0 already shows.

`drivable` and `routingAction` become thin readers of `destination`, so every existing caller follows the new states with no change of its own.

### 2. One gate in front of the router
Every routing request goes through `KampTrailRoutes.driveTimes(origin, destinations)` or `calculate(stops)`. Both take destination records, not raw coordinates. Both refuse, before any network request, a `map_point` or `disputed` destination and an origin in either state. A browser test intercepts `api/route.php` and the new endpoint and counts zero requests for every ineligible case on every surface.

### 3. Base-to-many drive times
- New endpoint `api/drive-times.php`: one origin and up to 25 destinations. It calls OSRM's `table` service with `sources=0` and `annotations=duration,distance`, so one request gives every road time and distance from the base. It keeps the same server rate limit and hourly budget as `api/route.php`, counting one request per table.
- Each result keeps the router's snapped points. Their snapping distances give the pin-to-road gap at both ends.
- Fallback, if FOSSGIS does not serve `table`: one `route` request per destination, spaced at the server's interval. Five trailheads take about 6 seconds. The response shape is the same, so the client does not change.
- Results cached on the device by rounded coordinates and destination state, for 24 hours as routes are, and reused offline with their date.

### 4. Drive-time presentation (Gemini audit ticket 1, Codex-verified)
- One line per destination. The trailhead name once. Road time, road distance and straight-line distance kept apart: "To Bambi's Trailhead: 18 min, 6.2 road mi (3.9 mi straight line)."
- When the router snaps either end more than a set distance from the pin, say so: "The listed location is 0.4 mi from the nearest road the router knows."
- Every result carries the id of the one calculation that made it (origin, destination, destination state, date). A newer request for the same panel cancels the older one. A late answer for a changed selection is discarded before it is displayed or saved.
- "Showing 20 of 63" beside "Show more campgrounds".
- Test case from the audit: Hartman Dispersed Campsite 16 to Bambi's Trailhead.

### 5. Pilot checks
- Gunnison: a base and a backup among the pilot campgrounds, drive times to five trailheads, the four Gunnison nearest-match fixtures, Stevens Creek shown as under review, BLM river-access sites with no time.
- Moab: drive times from a base to trailheads, and check PIN-38 Onion Creek (two group sites on one shared point) before the pilot relies on it.

## Research findings
- FOSSGIS's terms for its routing servers allow at most one request per second, guarantee no availability, and say the services exist mainly for its own website and for OpenStreetMap contributors. KampTrail already depends on it for routes, and base-to-many times raise that dependence. The full terms page is behind bot protection, so only the search summary could be read.
- OSRM's `table` service returns the duration matrix for chosen sources and destinations in one request, with distances when asked. Whether FOSSGIS enables `table` on its car endpoint could not be checked from this workspace (no network route to the provider). The first implementation step is one test request from the server, with the fallback above if it is off.
- OSRM's public demo server refuses tables over 10,000 cells. A 1 by 25 table is far below that.

## Decisions requested
1. Unreviewed pins (`listed_point`) get drive times, labelled "to the listed location". Without this, nearly every campground would have none. Recommended: yes.
2. Pin-to-road gap shown above a threshold. Recommended: show it when either end snaps more than 400 m (about a quarter mile). It never withholds the time. Only `disputed` does.
3. `disputed` withholds the drive time entirely rather than showing it with a warning. Recommended: withhold. A time to the wrong place is worse than none.
4. Provider risk: accept FOSSGIS for 2.62.0 and the MVP, and revisit a self-hosted or paid router before any traffic growth. A decision for the owner.
5. Ledger review: who may add `arrival` and `disputed` entries. Recommended: Codex-verified entries only, as with identity merges.

## Not in this release
- New trail or hike records and the base-and-backup comparison view (2.63.0).
- Saving drive times in an itinerary and phone handoff (2.64.0).
- Road condition, seasonal closure or rig clearance on the drive. Existing route clearance stays as it is.
- Moving any pin. Wrong pins become `disputed`, never edited coordinates.

## Tests to write first
- Destination states from BLM wording, ledger entries, merged ids and a stale ledger id. The build stops on an unresolved id.
- Zero requests to `map_point` and `disputed` places, from Trail-first, the trip planner, route discovery and the new drive-times panel, as origin and as destination, intercepted at both endpoints.
- One calculation per result: two quick selections, one late answer, nothing stale displayed or saved.
- `table` response parsing, the per-destination fallback with identical output, the rate limit and hourly budget, and partial results when one destination has no route.
- Presentation: road and straight-line distance apart, the gap note above the threshold only, "Showing N of M".
- Pilot fixtures for Gunnison and Moab, including the Hartman to Bambi's case.

Sources: FOSSGIS terms of use (https://fossgis.de/arbeitsgruppen/osm-server/nutzungsbedingungen, read through a search summary), FOSSGIS routing about page (https://routing.openstreetmap.de/about.html), OSRM HTTP API (https://project-osrm.org/docs/v5.24.0/api).
