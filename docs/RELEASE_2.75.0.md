# 2.75.0 • Army Corps campgrounds

Cache kt-v160.

## The problem
Many campgrounds run by the US Army Corps of Engineers were not on the map. Two causes:

- The Recreation.gov (RIDB) state list leaves campgrounds out. 220 of the 610 on the new list were missing from every state file. 200 of the 220 have no address of type "Default" in the export. All 390 that were present have one. RIDB does not document this rule, and the other 20 are unexplained.
- Site details were built only for listings already published. A campground whose name and first sentence do not mention camping is published on its own overnight campsites, so it could never get in.

## What changes
- `scripts/build_ridb_corps.py` reads the public full export and writes `data/sources/ridb-corps.json`: 610 enabled Corps campgrounds with their own overnight campsites. 582 use the facility's position. 28 have none, so they use one real campsite's position, and the record says so.
- The state download adds the Corps campgrounds it missed and marks every one on the list with `managing_agency`. The mark stays with the Recreation.gov record.
- Site details are built for the whole Corps list, published or not.
- A Corps campground is no longer merged by a similar name into another Recreation.gov facility. Fourteen had been folded away, among them Lofers Bend East into Lofers Bend West.
- New map view, `?mode=army-corps`, with a link on the homepage. It works with a state, rig length and hookups. It is a filter on the map, not a new page.

## Result with the saved data
- 329 new listings, all Corps. 33,432 becomes 33,761. No published id is lost.
- 600 of the 610 appear in the Army Corps view, in 35 states. The other 10 resolve to a listing from another source and are not in the view.
- 528 of the 600 have a reported RV length. 531 have an electric site.

## Weekly refresh
One new step downloads the export and rebuilds the list. If it fails, or the list shrinks by more than 10 percent, the saved list is used and the refresh continues. A damaged saved list stops the download on purpose.

## Limits
- 33 Corps campgrounds are left out: 32 have no usable position in the export and one is a test record.
- 59 of the new listings sit within 500 meters of an OpenStreetMap listing with a similar name, so one place can show two pins. The map already had 767 such pairs. Joining them needs the reviewed merge ledger.
- 767 campgrounds from other agencies are left out of the state list in the same way, mostly Forest Service, National Park Service and BLM. They are not changed here.
