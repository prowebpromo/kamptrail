# 2.61.0: shared RV suitability engine

Release A of the four-release MVP sequence (owner approval 2026-12-16). Design: `docs/DESIGN_2.61.0_SUITABILITY.md`, with Codex's review decisions of 2026-12-16 at the end of that note. Version 2.61.0, service worker cache `kt-v116`.

Rebased onto 2.60.5 (`1510c25`, #247) with every dependent data file regenerated. Codex verified the rebase and catalogue identity in both orders at `9987990`. The corrections authorized on 2026-12-17 (filter performance, status provenance, Elk Creek identification) follow at `8efefeb`, then the note scoping Codex required in its review of `8efefeb`.

## What changes for a camper
- My rig and Filters offer Any, Tent, Travel trailer, Fifth wheel, Motorhome, Truck camper, Pop-up camper and Camper van.
- A rig type is checked against the limit Recreation.gov lists for that equipment on the same campsite. Length, every required hookup and every limit must hold on one site.
- One answer per campground and one wording, in the map list, the campground card, Trail-first and route discovery: fits, fits with a named caveat, other equipment only, sources disagree, unknown, does not fit.
- Campgrounds that list the length only for other equipment are a separate, collapsed group. They are never counted as matches.
- Host, payment and placeholder rows are not campsites. Sites typed electric count as electric with unknown amperage.
- A reviewed campground limit shorter than the rig excludes it even when a site lists more. Where a campground publishes restriction wording with no reviewed limit, the answer carries a warning.
- Every fit line reads one resolved rig: the active filters when they hold a length or hookups, otherwise the saved My rig profile. Only the map's own filtering requires the filters.
- Notes describe the sites that fit. When some sites match, a note about particular sites (amperage, driveway, walk-in, a shorter vehicle length) comes only from the matching sites. A campground-wide note (a reviewed limit, combined length, published restriction wording, a site over the campground limit) always stays. When nothing matches, the reasons for the exclusion stay and amperage, which never excludes, is not mentioned. When matching sites with electric include some with a listed amperage and some without, the note says so: "Some of these sites list electric amperage and some do not." (Codex review, 2026-12-17.)

## Data
- `scripts/build_ridb_sites.py` writes site classes (`v`) and reviewed limits (`lim`) per facility, a `generation` hash, and keeps the old `t`, `r`, `L`, `g` fields for one release. Campsite ids for every left-out row are in `data/sources/ridb-site-audit.json` (not published).
- `scripts/fetch_ridb_site_status.py` caches campsite status from the Recreation.gov campsite API at build time. The app makes no request to recreation.gov. Reconciliation is below.
- `data/campsites/facility-restrictions.json` holds reviewed limits. Only Mammoth Pool (30 ft) is in the catalogue today. Five more are recorded for facilities not yet imported.
- The index rows name their facility (`m.c`) and the evidence generation (`m.k`). The evidence is read from `ridb-sites.json`, one copy for every surface.
- Export of 2026-12-16. 13 facilities differ from the saved file under the old rule alone (source drift). One index fee value changed with it.

## Recreation.gov status reconciliation
- 667 catalogue campgrounds have overnight MANAGEMENT rows in the 2026-12-16 export. All 667 were requested.
- 3 were stored by a trial run (10000305, 10003362, 10004620). The full run requested the other 664: 663 stored, 1 incomplete, 0 failed. 667 = 3 + 663 + 1.
- The incomplete one is 253730. Its API list omits export campsite 646128 ("16"), so the whole list was kept out. Its 3 MANAGEMENT rows have no cached status.
- The cache holds 666 facilities and 4,585 MANAGEMENT status rows: 1,649 "Not Available", 1,503 "Not Reservable", 1,402 "Not Reservable Management", 31 "Open".
- Provenance. From 2026-12-17 each facility records when its own response arrived, labelled `"retrieved_at_basis": "response"`. The 666 entries above were stamped with their run's start time, 2026-12-16 22:29:20 UTC for the trial run and 22:29:30 UTC for the full run, because nothing finer was recorded. They keep those times, labelled `"run_start"`: each request was made later in that run. The label changes no published file. The site file and audit rebuild byte-identical.
- One stored facility, 232465, has a complete API list that no longer includes export MANAGEMENT campsite 2639 (A045). That row has no cached status either.

Classification of the 4,027 overnight MANAGEMENT rows (`data/sources/ridb-site-audit.json`, generation `34e6d48d13de2cdf`):

| Role | Basis | Status | Rows |
|---|---|---|---|
| Nonvisitor | Host, payment or placeholder name | Not Reservable | 677 |
| Nonvisitor | Name | Not Available | 226 |
| Nonvisitor | Name | Not Reservable Management | 225 |
| Nonvisitor | Name | Open | 25 |
| Nonvisitor | Status | Not Reservable Management | 1,113 |
| Unknown | Status | Not Available | 935 |
| Unknown | Status | Not Reservable | 816 |
| Unknown | Status | Open | 6 |
| Unknown | No cached status (253730 x3, 232465 x1) | none | 4 |

Totals: 2,266 nonvisitor (1,153 by name, 1,113 by status). 1,761 role unknown, never counted. Per Codex, all 816 "Not Reservable" rows stay role unknown.

## Measured against 2.60.5 (`docs/acceptance/suitability-2.61.0-measure.json`)
Baseline: 2.60.5 code and data at `1510c25`, 34,668 listings. The baseline index and site file are byte-identical to that commit. Published listings a search keeps, before and after. Gunnison pilot: 50 miles of Gunnison, CO.

| Search | National before | National after | Gunnison before | Gunnison after |
|---|---|---|---|---|
| 35 ft, any rig | 1,019 | 833 | 11 | 9 |
| 35 ft, any rig, electric | 337 | 313 | 3 | 3 |
| 35 ft travel trailer | 0 | 766 | 0 | 8 |
| 35 ft fifth wheel | 0 | 88 | 0 | 0 |
| 35 ft fifth wheel, electric | 0 | 30 | 0 | 0 |

- The counts match the pre-rebase run. 2.60.5 changed merges, not RIDB site evidence.
- Before 2.61.0 a rig type never combined with a length, so every typed search returned nothing.
- Any-rig matches fall because nonvisitor rows no longer count and conflicting vehicle and equipment lengths no longer give a clean fit.
- Gunnison, 35 ft fifth wheel: 13 RIDB campgrounds. 8 list 35 ft only for other equipment (Elk Creek `ridb:234053`, Lake Irwin, Lakeview, Lakeview Gunnison, Lodgepole, One Mile, Stevens Creek, White Star), 3 have conflicting lengths (Cascade, Chalk Lake, Lake Fork), 2 are unknown (Collegiate Peaks, Ohaver Lake). The result is zero, shown as zero, with the other-equipment group beside it.
- Two campgrounds are named Elk Creek. They are different facilities about 700 km apart, pinned by id in `tests/fixtures/elk-creek-facilities.json` and `tests/suitability-elk-creek.test.js`:

| | Elk Creek (Clearwater NF) | Elk Creek (Gunnison pilot) |
|---|---|---|
| Id | `ridb:234505` | `ridb:234053` |
| State, location | Idaho, 46.7919, -116.1731 | Colorado, 38.4678, -107.1758 |
| Managed by (RIDB export) | USDA Forest Service, Nez Perce-Clearwater National Forests | National Park Service, Curecanti National Recreation Area |
| 35 ft, any rig, electric | 13 sites: 11 fit, 2 fit with a driveway caveat. Notes: amperage not listed, driveway shorter than the vehicle length | 28 sites fit, every one listing 50 amps. No amperage note (until 2026-12-17 four non-matching sites without an amperage produced "Electric amperage is not listed") |
| 35 ft fifth wheel | 0 fits. Other equipment only | 0 fits. 36 other equipment, 37 conflict, 61 unknown |

  The 13-site electric and length test case in the 2.61.0 requirements is the Clearwater campground.

Offline size, gzip level 9: index 1,890,572 to 1,899,826 bytes (+9 KB). `ridb-sites.json` 42,651 to 152,492 bytes (+110 KB). Total +119 KB, inside the 150 KB budget.

### Filter time (budget: no more than 20 percent slower than 2.60.5)
Corrected on 2026-12-17 at Codex's request:
- One pass, `DataQuality.filterBuckets`, gives the matches, the listings left out only for unknown evidence and the other-equipment group. The list and Trail-first used up to three full passes. `applyFilters` and `suitabilityAlternatives` are thin wrappers with unchanged results.
- A listing's verdict is cached for the criteria, evidence and evidence generation it came from. The hidden-unknown count, the group and the card fit lines reuse it. Results are frozen, so one surface cannot change another's answer.
- The per-class check allocates nothing. Feet-to-millimetre conversion reads a table with identical values (the profile showed 35 percent of the time there).
- Accuracy: `tests/suitability-single-pass.test.js` compares every list, for 216 filter combinations (every rig type, 0, 20, 35 and 45 ft, travel length, each hookup set, unknown included or not) over the full catalogue, with the engine computed afresh. Every cached verdict equals a fresh one for every listing with site classes. Coverage counts, the Gunnison detail and sizes are identical to the first 2.61.0 head.

Every timed pass below uses a different rig length from the one before (35 and 36 ft in turn), so no cached verdict is reused. This is the first pass after a filter change, the worst case. "List render" is what the list runs on a filter change: 2.60.5 ran matches and the hidden-unknown count, the first 2.61.0 head added the group pass, the correction runs matches plus one `filterBuckets` pass.

Node, full catalogue (`docs/acceptance/suitability-2.61.0-measure.json`, 41 passes, median of three runs): 11.9 ms for 2.60.5 and 6.6 ms at `8efefeb` in one session. 12.5 ms and 8.8 ms with note scoping in a later, slower session. The previous head measured 8.0 to 10.9 ms back to back in that same session, so note scoping costs nothing measurable. About 30 to 45 percent faster than 2.60.5 either way.

Chromium (`docs/acceptance/suitability-2.61.0-bench.json`): three runs, each the median of 30 passes. Median of the three, then the range, in ms. Phone is 390x844 with CPU throttled 4x.

| Pass | Desktop 2.60.5 | Desktop first 2.61.0 | Desktop now | Phone 2.60.5 | Phone first 2.61.0 | Phone now |
|---|---|---|---|---|---|---|
| 35 ft, any rig, electric | 6.9 (5.4-7.2) | 4.1 (3.6-5.0) | 4.3 (3.8-4.6) | 21.2 (20.0-36.3) | 25.3 (21.6-36.6) | 21.3 (19.3-26.0) |
| Unknown listings included | 4.1 (3.9-7.0) | 7.8 (6.1-10.1) | 5.5 (5.5-5.9) | 25.6 (20.9-40.5) | 41.4 (35.9-57.9) | 25.2 (22.3-30.2) |
| 35 ft fifth wheel, electric | none | 3.9 (3.4-4.2) | 5.2 (4.4-5.5) | none | 22.8 (21.4-31.5) | 19.3 (17.7-29.8) |
| Other-equipment group | none | 3.7 (3.5-4.8) | 4.2 (3.0-4.7) | none | 21.0 (20.5-21.4) | 19.5 (18.4-29.0) |
| List render | 41.3 (28.6-43.5) | 18.4 (18.1-24.1) | 4.3 (3.3-5.2) | 118.5 (112.0-214.3) | 100.0 (95.2-178.3) | 22.9 (21.0-29.9) |

2.60.5's list render is slow because its fifth-wheel path did more work per listing, then returned nothing.

Budget, against 2.60.5:
- Within budget: every phone pass (any rig +0 percent, unknown included -2 percent, list render -81 percent), desktop any rig (-38 percent), desktop list render (-90 percent).
- One exception, approved by Codex on 2026-12-17: desktop, unknown listings included, 5.5 ms against 4.1 ms (+34 percent, 1.4 ms). Node shows the same pass 41 percent faster than 2.60.5, and 2.60.5's own desktop range on this pass is 3.9 to 7.0 ms, so this is near the noise floor of the browser measurement. Optimization for this release stops here.
- Run-to-run spread on this machine is wide (2.60.5's phone any-rig pass ranged 20.0 to 36.3 ms across runs). Treat single figures as approximate.

## Tests
- First 2.61.0 head `9987990` (CI): Node 930 of 930, Python 551 OK, browser 433 passed, 0 failed, 0 retries. Catalogue identity default and reversed: 0 differences (Codex verified both independently).
- Corrections at `8efefeb` (CI): Node 938 of 938, MySQL 25, backup 1, Python 556 OK, browser 433 passed, Catalogue default and reversed green.
- Note scoping, locally: Node 945 of 945. CI on the final head is recorded in the PR.
- New with note scoping: `tests/suitability-notes.test.js` (5: mixed amperage, warnings from non-matching sites left out, campground-wide restrictions kept with and without matches, exclusion reasons kept and amperage dropped when nothing matches, counts unaffected) and two Elk Creek cases (no amperage warning for `ridb:234053`, the Clearwater campground keeps its own notes).
- New with the corrections: `tests/suitability-single-pass.test.js` (5: single pass against a fresh engine over the full catalogue and 216 filter combinations, cache equality, cache invalidation by criteria, evidence and generation, frozen results, other filters still applied), `tests/suitability-elk-creek.test.js` (3), `scripts/tests/test_fetch_ridb_site_status.py` (5: per-facility response time, run-start label, incomplete list keeps the previous entry, 403 stops and keeps what was stored, the builder reads both labels).
- Upgrade (`tests/browser/upgrade-2610.spec.js`): saved rig, filters and trip from 2.60.x survive the 2.61.0 service worker upgrade, desktop and phone.
- From the first head: `tests/suitability.test.js` (14), `tests/rig-profile-v2.test.js` (4), `scripts/tests/test_ridb_suitability.py` (11), `scripts/tests/test_ridb_administrative.py` (5), `tests/nearest-match-fixtures.test.js` (2).

## #247 (2.60.5) live acceptance
Recorded in PR #251, merged 2026-12-17 as `6754993`. Production at `1510c25`, desktop and phone: catalogue files byte-identical to the repository, 34,668 listings, 223 merges applied (128 Tier 1, 95 Tier 2), deferred pairs and group camps separate, One Mile three ids, router requests 0, page errors 0. Map, BLM and rig-fit live checks passed.

## Not in this release
- Road and approach evidence, destinations and drive times (2.62.0). Hikes and comparison (2.63.0). Itinerary and phone handoff (2.64.0).
- Site data for campgrounds with none. They stay "No campsite details".
- Campsite ids on the card. They are in the audit report only, to stay inside the size budget.

## Open for review
1. 25 rows are nonvisitor by name while the API calls them "Open". The name rule wins. Codex may want to see the list (`ridb-site-audit.json`, reason `name`).
2. The saved profile drives fit wording when the filters hold no rig. The map list is filtered only by the filters.
