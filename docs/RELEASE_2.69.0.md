# 2.69.0: one state per campsite

Version 2.69.0, service worker cache `kt-v142`. Issue #299. Requested by Chuck on December 27, 2026.

## The problem
- The fetchers ask OpenStreetMap for a rectangle around each state. Rectangles overlap neighbors, Canada and Mexico. A record was filed in every state file that caught it. 9,303 of 34,634 listings had more than one state.
- The state circles on the map added those files up, then added the Forest Service and BLM counts a second time. They showed 51,995 in all for 34,634 listings.
- 1,052 listings were not in the United States.

## What changes
- `scripts/assign-campsite-states.js` runs in the weekly refresh after the state files are merged and before the index is built. It files each record once, in the state whose Census boundary holds its point.
- The counts in `data/campsites/index.json` use the same boundary. They now add up to the number of listings, 33,582. The index build stops if they do not.
- The 1,052 listings outside the 50 states are no longer published. Their ids, names, points and dates stay in `withdrawn.json`. Saved stops and shared links to them open the historical notice, which says the place is outside the 50 states.
- State files shrink from 62 MB to 49 MB in total.
- The app's box for each state now covers its whole boundary, so a border listing still loads when only its own state is in view.
- The data panel and circles say "campsite listings", because the number no longer includes duplicates.

## Border check before removal
Each of the 1,052 points was checked against two independent sources.
1. The Census TIGERweb state boundaries in this repo place all 1,052 outside every state.
2. National land boundaries built from OpenStreetMap (`@geo-maps/countries-land-100m` 0.6.0) place none of them in the United States: 819 in Canada, 30 in Mexico, and 203 on lakes, islands or shores that the land-only file does not cover.
3. For those 203, the country-coder 6.0.0 boundaries, which include water, say Canada.
4. Two points had been unsettled: Camping du Lac Danger and Camping du Trou du Diable, about 0.1 mile from Maine. Census and the OpenStreetMap boundaries both place them in Canada. The third source is simplified there and was overruled.

Result: 1,022 in Canada and 30 in Mexico. None in Washington DC or a US territory.

## Change log
- `docs/audit/2.69.0-state-changes.csv`: every listing whose state changed. 1,052 removed, 73 corrected to a different state, 9,272 reduced to one.
- `docs/audit/2.69.0-state-counts.csv`: what each state showed before and shows now.
- `data/sources/outside-50-states.json`: every record left out, published or not, with the date it was first left out. The weekly refresh keeps it current.

## Compared with the last release
Listing by listing, against main at 23f2765: 1,052 listings removed, all outside the 50 states. None added. No id changed and none stopped resolving. Names, filters and fees are the same on every remaining listing. One listing, Indian Creek Campground (ridb:272246), now uses its own Recreation.gov point. The difference is under 0.0000005 degrees. Its elevation is blank until the next elevation refresh.

## Held on purpose
- Steck Park (osm:way:1059339869) is in Idaho. Only the Oregon file held it. In the Idaho file it sits beside an unclassified Recreation.gov record, and the app would hide both. It stays in the Oregon file and counts in Idaho. The rule is general: a move never hides a listing the app shows today.
- Stateline Campground loads from Arizona and Utah, because its source records sit on both sides. It counts once.
- Five listings sit on a state line within the boundary tolerance. They keep the state that search already showed for them.

## Limits
- An archived id does not come back by itself. If OpenStreetMap editors place a US campground outside the country by mistake, it is archived like any other listing that leaves.
- Elevation is stored by state. About 100 border listings can miss their elevation when only their own state is loaded, until the next elevation refresh.
- The first load of `withdrawn.json` grows from 26 KB to 74 KB compressed.
- The download rectangles are unchanged. A campground outside every rectangle is still not found.
- 59 groups of listings share exact coordinates. They are not changed here and stay open in #299.

## A test correction
`tests/browser/identity.spec.js` compared the index with `rig_friendly`, a raw field. The app filters by `rigFilterSet`, which also reads the Recreation.gov site counts. Tuttle Creek Campground differs between the two, on main as well. The change in this release moved it into the test's sample. The test now reads what the app uses. The app was right.

## Test corrections after the first full CI run
- Seven browser tests in `map-usability.spec.js` looked in the published data for a listing filed under Wyoming that stands in another state, or for Utah listings in Wyoming's file. This release removes that duplication, so none are left. The tests now place the listings themselves, through the state file, and check the same behavior.
- The search hint for unconfirmed states said results come from a download area that reaches past the border. That is no longer true. It now says that the file that confirms each state could not be checked.
