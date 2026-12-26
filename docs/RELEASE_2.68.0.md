# 2.68.0: reviewed dump station closures and access from Boondock or Bust

Version 2.68.0, service worker cache `kt-v140`. Owner request, December 26, 2026: sync the reviewed dump station corrections, exact matches only, one way.

## Why
KampTrail's dump stations come from OpenStreetMap. Boondock or Bust runs its own finder, and each reviewed record there was checked against operator or agency sources. Until now KampTrail showed the same stations with no sign that some were closed.

## What changes for a camper
- 769 of the 3,887 mapped dump stations carry a review (feed revision 30). 144 are marked closed or not available. Of the rest, 85 are for registered campers, 9 need permission, 123 are open to the public and 408 are not confirmed.
- A closed station stays on the map in gray with a line through it. Its marker title and popup lead with the closure.
- The review shows the price, season, note, review date, the source checked and a link to the finder. The OpenStreetMap facts follow, unchanged and labeled as before.
- A station with no OpenStreetMap name takes the reviewed name. A given name is never replaced.
- The nearby list picks another dump station before a closed one. If the only one within 30 miles is closed, it is shown and marked.
- Route results and newly saved stops carry the review too. A stop saved before this release keeps its old evidence.
- State dump station pages gain a Review column and a short section with counts. Water pages do not change.
- If the reviews cannot load, every station still shows and the panel says closures may be missing.

## Identity rule
A review attaches only in one of two ways. Name and nearness are never used.

| Match | Rule | Stations |
|---|---|---:|
| `osm_id` | The finder record carries the same OSM element type and id | 214 |
| `source_point` | Both records come from OpenStreetMap, the points are equal to six decimals, and the pair is unique on both sides | 555 |

`source_point` exists because the finder's provider replaces many OSM ids with its own hash. Uniqueness is checked against every finder dump record, not only the reviewed ones. 78 reviewed records had no match and are left out. None conflicted.

**For the reviewer:** is `source_point` a verified exact identity under the standing rule? If not, remove that branch in `build()` and rebuild. 214 reviews would remain.

## Data
- `data/services/dump-reviews.json`, 393 KB, about 66 KB compressed. ODbL-1.0. OSM snapshots, station ids, coordinates, counts and the search index do not change.
- `scripts/build-dump-reviews.js` reads the public finder feed. It never writes to Boondock or Bust. Only records marked as editorial reviews are read. Review dates set for staff, closure reasons and editor names are not in that public feed, and the importer copies only a fixed list of fields.
- The file holds the client to a strict schema: exact ids, HTTPS links, real dates, size limits, no unknown fields. One bad record refuses the whole file.
- Weekly: the refresh rebuilds it after service promotion. A failed fetch, a bad feed or a drop of more than 20% keeps the saved file and records the failure in `data/health.json`. An unchanged result writes nothing.
- A review is never reopened by a date. It changes only when the finder record changes.

## Also fixed
Opening a service popup near the map edge pans the map. The pan reloaded the services layer and closed the popup. After a pan, only the stations that changed are redrawn now. The longer popups would have made this common on phones.

## Not verified
- The weekly step has not run on GitHub. The site's host may refuse requests from GitHub runners. If it does, the saved file stays in use and health shows the failure.
- No physical phone was used.
- Notes and hours are in English in the Spanish and French views.
