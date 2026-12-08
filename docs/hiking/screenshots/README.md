# Browser screenshots

| View | Before | After |
| --- | --- | --- |
| Desktop, 1440 × 1000 | ![Before desktop](before-desktop.jpg) | ![After desktop](after-desktop.jpg) |
| Phone, 390 × 844 | ![Before phone](before-phone.jpg) | ![After phone](after-phone.jpg) |

Both pairs use Upper Pines Campground, the existing USGS Topo basemap, zoom 14, and center approximately 37.7357656, -119.5630074. Desktop scroll position is 0. Phone scroll position is 147 so the map attribution is visible. Before uses unchanged main 9236bffa8902737deff6dc170128be84e998a387. After uses the completed branch prototype.

These JPEGs were captured directly from the browser. Each is under 200 KB. The feature capture replays exact USGS responses from approximately 9:44 p.m. Eastern on December 7, preserving native source-record dates. It does not establish a new source refresh. No synthetic map imagery or fabricated campground or trail data was used.

Direct browser transport could not reach the remote services in this environment. Exact source bytes were fetched through Python and replayed at their actual USGS URLs. See [source records](../evidence/transport-records.json), [capture metadata](../evidence/jpeg-captures.json), and [verification](../verification-2026-12-07.md).

The panel stays contained at both widths. Existing Offline controls remain visible and were opened and closed in live acceptance. All difficulty labels are **Not rated**.
