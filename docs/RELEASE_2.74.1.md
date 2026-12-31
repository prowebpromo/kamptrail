# 2.74.1 • BLM scenic roads and day-use areas

Issues #297 and #299. Cache kt-v157. Owner decision, December 30, 2026: "Keep 5 roads, remove 20", with the six day-use or no-camping areas removed as well.

## The problem
BLM's camping layer holds more than places to camp. The site published all of it as campsites.
- 25 Back Country Byways were listed. The pin is one point on a road up to 131 miles long. "No fee" for driving the road was shown as free camping. Lower Crooked River and Lower Deschutes River were listed as free, and the campgrounds along both charge $8 a night or more.
- 6 areas are day use only, or prohibit camping. Four listings with that wording were shown as free: Chain of Craters, Bonanza Springs, Row River Trail and South Fork Walla Walla River.

## What changes
- 26 listings leave: 20 byways and 6 areas. The catalogue goes from 33,458 to 33,432. No listing is added and no id changes.
- 5 byways stay, because BLM's own text says camping is along the road itself: Big Sheep Creek, Black Hills, Bradshaw Trail, Parker Dam Road and Route 66 Oatman Road. Each says "Scenic road. The pin marks the road, not a campsite." in the popup, list, route results and state page. The fee is unknown.
- Removed ids are in `withdrawn.json`. Saved stops and shared links open the historical notice.

Each decision, with BLM's wording and the page it came from, is in `docs/audit/2.74.1-blm-areas.csv`. All 538 records in BLM's camping area layer were searched for day-use and no-camping wording.

## The rule
`notCampingArea` in `data-quality.js`. It reads BLM recreation area records only.
- A stay limit that is only "Day use" or "Day use only" removes the area.
- A name with "Back Country Byway" is removed, unless its id is on the reviewed list. A new byway stays out until someone reviews it, so a weekly refresh cannot bring one back. Until 2.74.3 the list matched id and name together, see `RELEASE_2.74.3.md`.
- South Fork Walla Walla River ACEC is listed by id. Its stay limit is blank and its description prohibits camping.
- "Scenic Drive RV Park" and "Zion Scenic Byway Dispersed Camping" are OpenStreetMap campsites. Tests cover both.

## State counts (#299)
The count fix shipped in 2.69.0. Checked on the live site on December 30, 2026: 33,458 listings, and the state counts add up to 33,458. The last open part was the audit of listings that share exact coordinates. It found 59 groups, 127 listings. 49 groups have different names and stay separate. 10 are possible duplicates by name. None is merged here, because a merge needs its own evidence in the identity ledger. The list is in `docs/audit/2.74.1-shared-coordinates.csv`.

## Limits
- An archived id does not come back by itself, even if BLM changes its text.
- Two reviewed roads name campgrounds not found in the catalogue by name: Graves Springs (South Bighorn/Red Wall) and Deadwood (Big Sheep Creek, which stays).
- Koosharem Reservoir stays. BLM says its facilities are day use only and lists camping as an activity. That does not settle it.
- Wilderness, river and trail areas in the same layer also have a pin that is not a campsite. They are not changed.

## Live check, December 31, 2026

The live site served a177a009, version 2.74.2 and cache kt-v158. Checked in desktop Chrome, in page frames 390 and 1280 pixels wide. No physical phone was used. Big Sheep Creek (blm-area:624) showed the scenic road notice. The removed byway blm-area:16739 opened the historical notice and no campsite popup. The other 4 kept roads and 25 removed listings were not opened live.
