# 2.61.0: shared RV suitability engine

Release A of the four-release MVP sequence (owner approval 2026-12-16). Design: `docs/DESIGN_2.61.0_SUITABILITY.md`, with Codex's review decisions of 2026-12-16 at the end of that note. Version 2.61.0, service worker cache `kt-v116`.

Built on main (2.60.4). It must be rebased after 2.60.5 (PR #247) merges, and its data regenerated on that base, before review at a final head.

## What changes for a camper
- My rig and Filters offer Any, Tent, Travel trailer, Fifth wheel, Motorhome, Truck camper, Pop-up camper and Camper van.
- A rig type is checked against the limit Recreation.gov lists for that equipment on the same campsite. Length, every required hookup and every limit must hold on one site.
- One answer per campground and one wording, in the map list, the campground card, Trail-first and route discovery: fits, fits with a named caveat, other equipment only, sources disagree, unknown, does not fit.
- Campgrounds that list the length only for other equipment are a separate, collapsed group. They are never counted as matches.
- Host, payment and placeholder rows are not campsites. Sites typed electric count as electric with unknown amperage.
- A reviewed campground limit shorter than the rig excludes it even when a site lists more. Where a campground publishes restriction wording with no reviewed limit, the answer carries a warning.
- Every fit line reads one resolved rig: the active filters when they hold a length or hookups, otherwise the saved My rig profile. Only the map's own filtering requires the filters.

## Data
- `scripts/build_ridb_sites.py` writes site classes (`v`) and reviewed limits (`lim`) per facility, a `generation` hash, and keeps the old `t`, `r`, `L`, `g` fields for one release. Campsite ids for every left-out row are in `data/sources/ridb-site-audit.json` (not published).
- `scripts/fetch_ridb_site_status.py` caches campsite status from the Recreation.gov campsite API at build time for the 667 catalogue campgrounds with MANAGEMENT rows: 663 stored, 1 incomplete (kept out), 0 failed, retrieved 2026-12-16. The app makes no request to recreation.gov.
- `data/campsites/facility-restrictions.json` holds reviewed limits. Only Mammoth Pool (30 ft) is in the catalogue today. Five more are recorded for facilities not yet imported.
- The index rows name their facility (`m.c`) and the evidence generation (`m.k`). The evidence is read from `ridb-sites.json`, one copy for every surface.
- Export of 2026-12-16. 13 facilities differ from the saved file under the old rule alone (source drift). One index fee value changed with it.

Rows left out of visitor inventory: 2,266 nonvisitor (1,153 by host, payment or placeholder name, 1,113 by status "Not Reservable Management"). 1,761 MANAGEMENT rows are role unknown and never count (935 "Not Available", 816 "Not Reservable", 6 "Open", 4 with no cached status).

## Measured (`docs/acceptance/suitability-2.61.0-measure.json`)
Published listings that a search keeps, before (2.60.4 rules and data) and after. Gunnison pilot: 50 miles of Gunnison, CO.

| Search | National before | National after | Gunnison before | Gunnison after |
|---|---|---|---|---|
| 35 ft, any rig | 1,019 | 833 | 11 | 9 |
| 35 ft, any rig, electric | 337 | 313 | 3 | 3 |
| 35 ft travel trailer | 0 | 766 | 0 | 8 |
| 35 ft fifth wheel | 0 | 88 | 0 | 0 |
| 35 ft fifth wheel, electric | 0 | 30 | 0 | 0 |

- Before 2.61.0 a rig type never combined with a length (0 listings carried both), so every typed search returned nothing.
- Any-rig matches fall because nonvisitor rows no longer count and conflicting vehicle and equipment lengths no longer give a clean fit.
- Gunnison: no campground documents a fifth-wheel limit of 35 ft or more. Eight list 35 ft for other equipment, three have conflicting lengths, two are unknown. The result is zero and it is shown as zero, with the other-equipment group beside it.

Size, gzip level 9: index 1,893,849 to 1,903,143 bytes (+9 KB). `ridb-sites.json` 42,651 to 152,492 bytes (+110 KB). Total +119 KB, inside the 150 KB budget.

Filter time for the whole catalogue (34,763 listings, Node, median of 7): 9.5 ms before, 13.7 ms after. That is over the 20 percent budget in the design note, by about 4 ms per full pass. Not yet measured on a throttled phone profile.

## Tests
- `tests/suitability.test.js` (13), `tests/rig-profile-v2.test.js` (3), `scripts/tests/test_ridb_suitability.py` (11), `scripts/tests/test_ridb_administrative.py` (5, carried from #248 with Codex's role rule), `tests/nearest-match-fixtures.test.js` (2, from #248).
- Existing tests that read the old signature were moved to site classes: data quality, amenity ownership, rig profile, routes, Trail-first camps, and the Trail-first and feature browser specs.
- Local: 916 Node, Python suite OK, browser identity default order 0 differences.

## Not in this release
- Road and approach evidence, destinations and drive times (2.62.0). Hikes and comparison (2.63.0). Itinerary and phone handoff (2.64.0).
- Site data for campgrounds with none. They stay "No campsite details".
- Campsite ids on the card. They are in the audit report only, to stay inside the size budget.

## Open for review
1. Filter time is over the stated budget by about 4 ms per full pass.
2. MANAGEMENT rows with status "Not Reservable" (816) are role unknown. Some may be visitor first-come sites typed MANAGEMENT. Codex's rule keeps them out until evidence says otherwise.
3. The saved profile drives the fit wording when the filters hold no rig, while the map list is filtered only by the filters.
