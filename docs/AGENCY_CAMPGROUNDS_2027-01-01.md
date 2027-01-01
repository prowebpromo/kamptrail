# Forest Service and Park Service campgrounds the map was missing (January 1, 2027)

Release 2.75.0 added the Army Corps campgrounds that the Recreation.gov state list leaves out. Its notes say 767 campgrounds of other agencies are left out the same way. This is the follow-up.

## The 767 figure
It could not be reproduced, and it counted records, not places. The December 31 export holds 1,862 Recreation.gov records with overnight campsites that are run by other agencies and not on the map under their own number. Records with only cabins, lookouts, yurts or shelters are not counted. Bureau of Land Management records are not counted either, because the BLM's own service already supplies every one that has a position.

| Records | Result |
|---|---|
| 35 | New places. Added |
| 1,273 | Already on the map from OpenStreetMap, the Forest Service or another Recreation.gov record |
| 382 | No usable position in the export |
| 131 | Undecided: a similar name nearby, or possibly part of a listing |
| 41 | Not added: rental cabins, wide-area permits, military or Scout only, moorings |

"Already on the map" means one of three things: the same name within 300 m (431), a Forest Service key that names the listing (599), or the same campground name within 4 km (243). Every record held back is in `docs/audit/2027-01-01-agency-campgrounds-held.csv`, with its reason and the nearest match.

## What changes
- 35 campgrounds are added: 25 Forest Service and 10 Park Service, in 15 states. Pinnacles, for example, is not among them because the map already has it.
- The catalogue goes from 33,752 to 33,787. No published id is lost or moved, and no other listing changes its name, fee, type, place or filters.
- Each one was read one at a time and was still shown by Recreation.gov on January 1, 2027. The reviewed list is `data/sources/ridb-agency-reviews.json`.
- `scripts/build_ridb_agencies.py` reads the public export and writes `data/sources/ridb-agencies.json`. The state download adds the campgrounds on it, as it does for the Army Corps list.
- No app file changes, so the version and cache name stay the same.

## Why the 431 exact matches are not joined
Joining them would attach a Recreation.gov number to an existing pin. It was built and tested. An OpenStreetMap edit that renames or moves one of those pins more than 300 m then separates the two again, and the published-id check stops the whole weekly refresh. That is too much risk for small gains: 53 listings would get a fee label.

## Weekly refresh
The step that rebuilds the Army Corps list now rebuilds both lists from one download. Either can fail without the other, and a failure keeps the saved list. A campground that is not reviewed never appears by itself.

## Limits
- Camp Richardson's three campgrounds (Badger's Den, Eagle's Nest, RV Village) share the one position Recreation.gov gives them.
- Wolverton Stock, Cedar Grove Stock and the Stevens Pass RV lot use one campsite's position, and their records say so.
- 26 of the 35 have no clear fee wording, so their fee shows as unknown.
