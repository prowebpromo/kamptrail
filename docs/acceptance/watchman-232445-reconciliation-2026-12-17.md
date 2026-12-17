# Watchman Campground (ridb:232445): campsite-level reconciliation, 35 ft fifth wheel

Date: 2026-12-17. Evidence: Recreation.gov RIDB export retrieved 2026-12-15 and the Recreation.gov campsite API retrieved 2026-12-17 (cached in data/sources/ridb-site-lengths.json, conflict rows in data/sources/ridb-length-conflicts.csv). Engine: data-quality.js at 2.62.1.

## Result

- 2.62.0: 92 visitor sites counted as matches, all with a caveat. The caveat came from a campground sentence about C and D Loop limits.
- 2.62.1: 76 matches, all still with that caveat. 84 conflicts, 0 documented clean fits, 0 unknown, 0 tent-only exclusions.
- The 16 removed sites are all in Loop B. The export gives each a vehicle limit equal to its equipment length. The campsite API gives 30 ft (25 ft for B015). The builder keeps the stricter value, so each site has a fifth-wheel length of 37 ft or more but a vehicle limit shorter than 35 ft. The engine treats that as a conflict and never as a clean fit.
- With electric required: 76 matches, 16 conflicts, 68 sites without electric.
- Road restrictions are attached separately and do not change campsite fit. Description: "Vehicles exceeding 35'-9" in length ... will not be allowed to travel through the park on the Zion Mt. Carmel Highway." Active notice: "Beginning June 7, 2026, vehicles exceeding 35'9" long, 11'4" tall, and 7'10" wide will not be allowed to travel through the park on the Zion Mt Carmel Highway."

Neither 92 nor 76 was assumed. 76 is what the engine returns on the rebuilt data.

## The 16 sites

| Campsite ID | Site | Type | Fifth wheel (ft) | Vehicle limit, export / API / used (ft) | Driveway, export / API (ft) | Restriction wording | 2.62.0 decision | 2.62.1 decision | Evidence |
|---|---|---|---|---|---|---|---|---|---|
| 505 | B008 | STANDARD ELECTRIC | 52 | 52 / 30 / 30 | 52 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 508 | B012 | STANDARD ELECTRIC | 41 | 41 / 30 / 30 | 41 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 375 | B015 | STANDARD ELECTRIC | 37 | 37 / 25 / 25 | 37 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 387 | B017 | STANDARD ELECTRIC | 38 | 38 / 30 / 30 | 38 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 452 | B018a | STANDARD ELECTRIC | 37 | 37 / 30 / 30 | 37 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 374 | B023 | STANDARD ELECTRIC | 47 | 47 / 30 / 30 | 47 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 379 | B024 | STANDARD ELECTRIC | 37 | 37 / 30 / 30 | 37 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 357 | B027 | STANDARD ELECTRIC | 37 | 37 / 30 / 30 | 37 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 394 | B028 | STANDARD ELECTRIC | 38 | 38 / 30 / 30 | 38 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 425 | B041 | STANDARD ELECTRIC | 45 | 45 / 30 / 30 | 45 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 411 | B046 | STANDARD ELECTRIC | 45 | 45 / 30 / 30 | 45 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 436 | B047 | STANDARD ELECTRIC | 46 | 46 / 30 / 30 | 46 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 468 | B048 | STANDARD ELECTRIC | 41 | 41 / 30 / 30 | 41 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 491 | B055 | STANDARD ELECTRIC | 54 | 54 / 30 / 30 | 54 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 347 | B060 | STANDARD ELECTRIC | 42 | 42 / 30 / 30 | 42 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |
| 492 | B061 | STANDARD ELECTRIC | 45 | 45 / 30 / 30 | 45 / not listed | C and D Loop sentence (not this loop) | Match with caveat | Conflict, not counted | Export; campsite API updated 2025-12-01 |

## Not resolved here

- The export lists every site's vehicle limit equal to its driveway. The API lists no driveway for these sites. The disagreement is reported, not settled. A newer export or a campground answer could reverse it.
- The campground-wide caveat quotes a C and D Loop sentence that does not describe the remaining Loop A and B matches. Narrowing campground text to loops needs an owner decision and is not in 2.62.1.
