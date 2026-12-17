# Investigation: Chula Vista, Sawmill and Cabin Flat

Opened 2026-12-17 at Codex's request after Gemini's audit. Status: open. No coordinate is changed. Chula Vista and Sawmill vehicle arrivals remain under review. Cabin Flat and its OSM twin (usfs:41728 and osm:node:4225912097) are disputed until current access is verified. Parking arrivals: walk-in-parking-arrivals.md.

## usfs:10982 Chula Vista Walk-in Campground (Los Padres NF)
- Published point 34.813305, -119.122812, equal to the Forest Service record.
- The record's whole description is "Jeffery pine shaded camp". "Walk-in" appears only in the name.
- Codex: insufficient current descriptive evidence.
- Needed: a current agency statement of how campers arrive, and where vehicles park. Until then no map-only entry is proposed.

## usfs:20610 Sawmill Walk-in Campground (Inyo NF)
- Published point 37.955946, -119.266715, equal to the Forest Service record.
- The record: campers "walk more than a quarter mile on a dirt trail to reach the 12 campsites", and "There are 15 overnight parking spaces at the campground entrance from Saddlebag Road."
- So a car can reach the entrance lot, not the sites. The right treatment is an arrival entry (a reviewed vehicle point at the entrance parking), not map-only.
- Earlier finding (Codex addendum 2026-12-16): a keyed INFRA site is about 1 m from this point, while the portal-linked point is 55.8 km away. Neither justifies moving a pin.
- Needed: the coordinates of the entrance parking on Saddlebag Road from an agency source (INFRA parking site, a map, or the Recreation.gov facility if one exists). An arrival entry then needs Codex verification.

## usfs:41728 Cabin Flat Campground (Hike-in Campground) (Angeles NF)
- Published point 34.343947, -117.699643, equal to the Forest Service record.
- The record: open year-round, but "hike-in only from early-November to late-April through June due to seasonal closures of Blue Ridge Road (Forest Service Road 3N06)". The road between Lupine and Cabin Flat "is severely overgrown and very hard to follow". Hike-in from Lupine Campground, 3 miles. 12 miles from the gate. Facilities not maintained until the road reopens.
- The destination rule has no seasonal state. A drive time in summer would still send a car down an overgrown road the agency calls very hard to follow.
- Options for review: (a) map_point year-round with the agency's wording, because the agency describes the access road as overgrown in any season; (b) an arrival entry at Lupine Campground, the hike start, with the 3-mile hike stated; (c) a seasonal state in a later release. Recommended for 2.62.0: (b) if an agency point for Lupine Campground is verified, otherwise (a). The owner or Codex decides.

## Scope
Coordinates and identities remain unchanged. These three are listed as candidates in the geographic anomaly report.

## 2026-12-17 update (Tahoe handoff v2, Gate 5)

Codex directed blocking usfs:10982 and usfs:20610 pending vehicle arrival review. Both are now disputed in the ledger.
- [OpenStreetMap way 227076661](https://www.openstreetmap.org/way/227076661) is a separate published listing. Its own record in `data/campsites/CA_merged.geojson` carries `access=foot`, `caravans=no`, and "Walk in from Chula Vista Parking." Its website points at Forest Service recid 10982. Codex verified these fields against the 2026-11-29 snapshot. The campground way is map-only on its own evidence. The separate Forest Service entry remains disputed. Neither pin represents verified parking.
- Withhold both campsite coordinates for saved point-only stops. Mount Pinos retains its own routing decision. A future reviewed parking arrival requires separate evidence.
