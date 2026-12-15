# Release 2.60.1: BLM primitive campsite capture

Second release of the 2.60 plan (`docs/PLAN_2.60.0.md`, workstream A, source 1). It adds a fetcher, its tests and the captured source file. Nothing reads the file yet.

## What changed
- `scripts/fetch_blm_recreation_sites.py` reads BLM `BLM_Natl_Recs_pts/MapServer/4`, "Campsite - Primitive", and writes `data/sources/blm-sites.json`.
- `scripts/tests/test_blm_sites.py`, 10 tests.
- `data/sources/blm-sites.json`, captured 2026-12-15: 1,386 source rows, 1,386 records, 0 quarantined.

## What did not change
- No app file. The app version stays 2.60.0 and the service worker cache stays `kt-v112`, so no visitor's cache is refreshed for a change they cannot see.
- No file under `data/campsites`. `search-index.json` and `index.json` are byte-identical to main, so every published listing id, fee, type and provenance value is unchanged.
- `scripts/build_agency_states.py`, `scripts/build-listing-history.js`, `scripts/record_health.js` and the weekly workflow are untouched. Wiring the capture into them is 2.60.2, the publishing release.
- `data/sources` is not part of the Hostinger package, so the new file is not served.

## Rules the fetcher follows
- Every value comes from the point's own record. Camping, type and fee come from its own `FET_SUBTYPE`, matched as complete text against four known values. Any other text is quarantined, never guessed.
- "No Fee" gives free with cost 0. "Fee" gives paid with no amount, because the layer has none. Name and description text are never read for a fee.
- Id: `blm-site:{GlobalID}`, lowercase, no braces. The prefix was unused. `Original_GlobalID` and `OBJECTID` are stored beside it.
- Geometry is the point BLM drew, requested in WGS84. The typed `LAT`/`LONG` attributes are only compared with it.
- A failed, changing, truncated or shrunken fetch raises before writing. The saved file is replaced whole or not at all. The same rows in any order give the same bytes.

## What the capture holds (2026-12-15)
- Fee class: 1,287 free, 99 paid. 11 reservable.
- Managing office: OR 758, CO 275, UT 102, ID 83, WY 60, AK 26, CA 24, MT 22, NV 21, NM 8, AZ 7.
- Within 25 mi of 38.465, -106.943 (Gunnison): 63 records, all free, 41 named "Hartman Dispersed Campsite". This meets the plan's 2.60.2 acceptance numbers (at least 60, at least 35).
- 24 names are shared by more than one point, 94 points in all. Each point has its own GlobalID.
- 673 records carry a BLM page link. The rest use the general BLM camping page.

## Findings for 2.60.2
1. `ADMIN_ST` is the managing BLM office, not the location. Oregon's office also manages Washington, so Washington points carry "OR" (Boundary Dam, 48.95 N). The capture stores it as `blm_admin_state` and leaves `state` empty. The publishing step must place each point inside a state boundary, as `build_agency_states.py` already does for other agency records.
2. 10 records have typed `LAT`/`LONG` more than 50 m from the drawn point, up to 12.3 km (Saddle Mountains). They are kept with `coordinate_conflict` holding the typed pair and the offset. 18 other records have an unfilled 0, 0 pair, which is treated as blank. Whether the 10 are published is a 2.60.2 decision. Recommended: hold them out until checked against BLM pages.
3. GlobalID stability is still unverified. One capture cannot show it. The weekly job does not refresh this file yet, so the first comparison happens when the fetcher is run again for 2.60.2.
4. BLM's item record states "PUBLIC" and provides the data as is, with credit "Bureau of Land Management, BLM, Headquarters (HQ)". The full licence text was read from the service on 2026-12-15 and is longer than what is quoted here.

## Tests
`scripts/tests/test_blm_sites.py`: a Hartman Rocks record end to end, fee and reservability from the complete subtype text, no fee from names or descriptions, quarantine reasons, coordinate conflict recorded and not resolved, managing office never used as state, BLM-only links, repeated GlobalID, pagination and count checks, whole-file writes with the 70 percent floor, and a check that the committed capture matches what the fetcher writes.
