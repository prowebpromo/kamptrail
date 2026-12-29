# 2.72.2 • Page quality fixes

Based on 2.72.1 (`fix/entity-facts`). Cache kt-v148. No listing id, routing, saved data or fee status changes. The directory page URLs are unchanged.

## Rest areas

- California: 21 CCR 2205, read in Chapter G of the Caltrans Maintenance Manual on 2026-12-29. No camping, and no more than 8 hours in any 24-hour period. Overnight parking and sleeping in a vehicle stay unknown.
- Kansas: K.A.R. 36-32-2, read on rules.ks.gov on 2026-12-29. Overnight camping for one night only, and no parking for more than 24 hours. Overnight parking without camping and sleeping in a vehicle stay unknown.
- Texas, Idaho, Nevada, Washington, California and Kansas pages open with the stated limit. The hub table has a stay-limit column. A limit is still never shown as overnight permission.
- Michigan: the page says MDOT has proposed rules and that KampTrail could not confirm they are in effect. Iowa: the page says Iowa DOT's rest area page gives no rule. Both stay "not reviewed", and so does Indiana statewide.
- Unreviewed states date their location list by the day it was read. The policy record's October 31 date was shown there before.
- `rest-areas.js` accepts the two new exact source URLs. That is the only app logic change.

## Directory pages

- Dump-station and water-fill pages count separate places as well as pins. Pins within 100 meters of each other count as one place. No pin is merged or removed.
- Free-camping descriptions say "Compiled", not "Checked". Nobody checked each listing on that date.
- Louisiana has no listing confirmed as free, so its page is titled "Dispersed camping in Louisiana".
- Listings whose own names suggest day use or a scout property carry a caution. Type, fee status and position do not change.
- Every directory and hike page footer links to "Report a correction".

## Hikes

- `/hikes/` now links Zion, Moab and Gunnison as well as South Lake Tahoe.
- Zion, Moab and Gunnison guides state the reviewed facts in plain language (`scripts/hike-copy.js`). The review record stays on each page, folded. The copy is tied to a catalog revision, so a catalog change stops the build until the copy is reread.
- South Lake Tahoe guides say "not confirmed" or "not stated" in place of the capital UNKNOWN label.

## Verification

Run npm test and the release build. After publication check release.json, rest-areas/california.html, rest-areas/kansas.html and hikes/.

Live on 2026-12-29: release.json showed 6eb23d79, version 2.72.2, cache kt-v148. The text of 20 live pages matched the release build, including the California, Kansas, Texas, Michigan and Iowa rest-area pages, `hikes/` and the North Dakota dump-station page.

## Page text after 2.72.2

No app, cache or data change, so the version stays 2.72.2.

- Rest areas: Indiana, Michigan and Nevada say what their location lists leave out. Michigan cites rulemaking record 2025-30 TP.
- Dump stations and water: unnamed pins at one place share a table row, and each pin keeps its own map link. An unnamed row names the closest campground in KampTrail's index within 250 meters, with the distance. The page says that is a landmark and not an operator.
- Hikes: the Grotto and Riverside Walk guides point to their shuttle dates instead of saying the schedule is UNKNOWN.
