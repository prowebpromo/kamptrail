# 2.72.4 • Quality audit fixes

Fixes from the outside quality rater audit of December 29, 2026 (items KT-FIX-01 to KT-FIX-10). Cache kt-v150. Routing, saved data, listing ids and fee status do not change.

## Change log, December 29, 2026

| Item | Pages | Change |
|---|---|---|
| 01 | `/rv-water-fill/` | Stock and wildlife tanks, water tagged as not for drinking, and private or closed points are left out before counting. Unnamed pins with no landmark or note are a count, not rows. Arizona falls under the 8-name minimum, so a short note at the old anchor says why the list is gone. The map still shows every point, and a stock tank there now carries a warning. |
| 02 | All generated pages, sitemap | `dateModified` is the newest of the data date, the rule read dates and the review dates. Every sitemap entry has `lastmod`. |
| 03 | 4 hike guides | Linked from state, rest-area, plan and guides pages. |
| 04 | Generated pages, how-to, privacy, terms, safety | Name line “Compiled by KampTrail, created by Chuck Price”, publisher and author in the structured data, and feedback links. The how-to video data was already complete. |
| 05 | Dump stations | A name under 3 characters (B1, 1F to 9F, 15) counts as unnamed. |
| 06 | 10 root pages, app, hike guides | Large image previews, `mobile-web-app-capable`, a name on every form control, and 3 new share images. |
| 07 | Louisiana, New Hampshire, 7 thin states | Louisiana has no free listing. It keeps its address and stays indexed as “Dispersed camping in Louisiana, fee not stated”, by owner decision. The 7 thin states carry agency rules. New Hampshire labels hike-in and backcountry sites. |
| 08 | Free camping | Rules for 21 more states (38 in all), each with its own read date. Listings that share a name, manager and details within 10 miles share a row, and each keeps its map link. Day use sites and scout or group camps are listed apart and not counted. |
| 09 | Dump stations | Pins with only a position are links grouped by city. Kansas, Oklahoma, Pennsylvania and Texas have no reviewed station yet. They stay indexed by owner decision. |
| 10 | Rest areas | Florida’s interstate rule sits in its own section. Michigan cites the state’s statement that no rules exist yet. |

## Rules to keep

- A sitemap date for a hand-written page is in `ROOT_MODIFIED` in `scripts/build-state-pages.js`. Change it only when the page says something new.
- Reread a source before changing its read date in `scripts/state-camping-rules.js`.
- A row note comes only from the listing’s own record. A name never changes a fee status or a count, except a scout ranch or reservation, which is a group camp.

## Limits

- Iowa DOT has not answered on overnight parking, and no statewide Indiana rule was found. Both stay unknown.
- FDOT publishes its interstate rest areas in an app, so the Florida page links to that list.
- The Minnesota fee note for Le Sueur County comes from the Boondock or Bust finder and must be edited there.
- Four places appear in two or more agency feeds at the same spot: Agency Creek Campground and Popcorn Island (Idaho), Black Bluff Rapids (Montana) and Cowskin Camping Area (Utah). Each record still counts.

## Check after publication

- `release.json` shows the merge commit.
- `/free-camping/louisiana.html` returns 200 with its new title. `/rv-water-fill/arizona.html` returns 301 to the note at `/rv-water-fill/#arizona`.
- `sitemap.xml` has a `lastmod` on every entry.
- `/rv-water-fill/`, `/free-camping/new-hampshire.html`, `/rest-areas/florida.html` and `/hikes/zion.html` load on a phone and a desktop.

## Live check, December 29, 2026

`release.json` showed cdd34063, version 2.72.4 and cache kt-v150. The Louisiana page kept its address and showed its new title. The old Arizona water address, with and without a query string, reached the note at `/rv-water-fill/#arizona`. All 111 sitemap entries had a `lastmod`. The New Hampshire, Florida, Zion and Texas dump pages loaded with their changes and were indexable. Phone width was checked on a local build with the same shell digest (3fc40fcfd538), not on the live site.
