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
| `source_point` | Both records come from OpenStreetMap, the element is a node, the points are equal to six decimals, and nothing else in the finder's dump records or KampTrail's served stations sits on that point | 555 |

`source_point` exists because the finder's provider, WhimTrav, replaces most OSM node ids with its own code. Its raw public file does not carry the OSM id either, and no common hash of the id, name or point reproduces the code, so the id cannot be proved directly. 78 reviewed records had no match and are left out. None conflicted.

**Owner exception, approved by Chuck on December 26, 2026.** KampTrail may use the reviews matched by exact OpenStreetMap point. Codex had ruled that `source_point` is not a verified exact identity under the standing rule, so it needed this decision. The exception covers dump station reviews from Boondock or Bust only, under the limits in the table. It does not extend to any other source or layer. Evidence behind the decision, measured the same day:
- All 555 are OSM nodes. The largest gap between the two points is about 7 cm, which is rounding.
- Nothing else served or listed sits on any of the 555 points.
- 192 can be checked against another fact: the fee, access, operator or name in the provider's raw row equals the OSM tag. None disagree. The other 363 carry no such fact in either source.
- Remaining risk: a mapper deletes a node and adds a different station at the same point to six decimals.

## Data
- `data/services/dump-reviews.json`, 393 KB, about 66 KB compressed. ODbL-1.0. OSM snapshots, station ids, coordinates, counts and the search index do not change.
- `scripts/build-dump-reviews.js` reads the public finder feed. It never writes to Boondock or Bust. Only records marked as editorial reviews are read. Review dates set for staff, closure reasons and editor names are not in that public feed, and the importer copies only a fixed list of fields.
- The file holds the client to a strict schema: exact ids, HTTPS links, real dates, size limits, no unknown fields. One bad record refuses the whole file.
- Weekly: the refresh rebuilds it after service promotion. A failed fetch, a bad feed or a drop of more than 20% keeps the saved file and records the failure in `data/health.json`. An unchanged result writes nothing.
- A review is never reopened by a date. It changes only when the finder record changes.

## Also fixed
Opening a service popup near the map edge pans the map. The pan redrew the services layer and closed the popup. The longer popups would have made this common on phones. Now, while a station's popup is open and the station is in view, a pan does not redraw the layer. Stations in the newly shown area appear when the popup closes, or when the station leaves the view. This also covers two cases Codex found in 354d1af: an unfolded cluster, and a lone marker joined by a close neighbor.

## Not verified
- The weekly step has not run on GitHub. The site's host may refuse requests from GitHub runners. If it does, the saved file stays in use and health shows the failure.
- No physical phone was used.
- Notes and hours are in English in the Spanish and French views.
