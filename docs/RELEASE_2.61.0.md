# 2.61.0: shared RV suitability engine

Release A of the four-release MVP sequence (owner approval 2026-12-16). Design: `docs/DESIGN_2.61.0_SUITABILITY.md`, with Codex's review decisions of 2026-12-16 at the end of that note. Version 2.61.0, service worker cache `kt-v116`.

Rebased onto 2.60.5 (`1510c25`, #247) with every dependent data file regenerated. Code head `9987990`, verified by Codex including catalogue identity in both orders. This report was regenerated on that base on 2026-12-17 and sits on branch `docs/2.61.0-report`, one docs commit above `9987990`. #250 is unchanged.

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
- `scripts/fetch_ridb_site_status.py` caches campsite status from the Recreation.gov campsite API at build time. The app makes no request to recreation.gov. Reconciliation is below.
- `data/campsites/facility-restrictions.json` holds reviewed limits. Only Mammoth Pool (30 ft) is in the catalogue today. Five more are recorded for facilities not yet imported.
- The index rows name their facility (`m.c`) and the evidence generation (`m.k`). The evidence is read from `ridb-sites.json`, one copy for every surface.
- Export of 2026-12-16. 13 facilities differ from the saved file under the old rule alone (source drift). One index fee value changed with it.

## Recreation.gov status reconciliation
- 667 catalogue campgrounds have overnight MANAGEMENT rows in the 2026-12-16 export. All 667 were requested.
- 3 were stored by a trial run (10000305, 10003362, 10004620). The full run requested the other 664: 663 stored, 1 incomplete, 0 failed. 667 = 3 + 663 + 1.
- The incomplete one is 253730. Its API list omits export campsite 646128 ("16"), so the whole list was kept out. Its 3 MANAGEMENT rows have no cached status.
- The cache holds 666 facilities and 4,585 MANAGEMENT status rows: 1,649 "Not Available", 1,503 "Not Reservable", 1,402 "Not Reservable Management", 31 "Open".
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
- Gunnison, 35 ft fifth wheel: 13 RIDB campgrounds. 8 list 35 ft only for other equipment (Elk Creek, Lake Irwin, Lakeview, Lakeview Gunnison, Lodgepole, One Mile, Stevens Creek, White Star), 3 have conflicting lengths (Cascade, Chalk Lake, Lake Fork), 2 are unknown (Collegiate Peaks, Ohaver Lake). The result is zero, shown as zero, with the other-equipment group beside it.
- Elk Creek (Clearwater NF), `ridb:234505`, the electric and length test case: any rig at 35 ft with electric gives 13 sites (11 fit, 2 fit with a driveway caveat), amperage unknown. A 35 ft fifth wheel with electric gives 0 fits; the campground goes to the other-equipment group.
- Elk Creek in the Gunnison pilot, `ridb:234053`, is a different campground: 28 sites fit any rig at 35 ft with 50-amp electric. A 35 ft fifth wheel gets 0 fits (36 other equipment, 37 conflict, 61 unknown without the hookup filter).

Offline size, gzip level 9: index 1,890,572 to 1,899,826 bytes (+9 KB). `ridb-sites.json` 42,651 to 152,492 bytes (+110 KB). Total +119 KB, inside the 150 KB budget.

### Filter time (budget: no more than 20 percent slower)
Node, full catalogue, median of 7: 12.3 ms before, 14.8 ms after (+20 percent, at the limit).

Chromium (`docs/acceptance/suitability-2.61.0-bench.json`): three runs, each the median of 9 passes. Median of the three, then the range. Phone is 390x844 with CPU throttled 4x.

| Pass | Desktop before | Desktop after | Phone before | Phone after |
|---|---|---|---|---|
| 35 ft, any rig, electric | 6.5 (4.4-7.3) | 6.3 (4.2-8.2) | 24.9 (21.4-32.2) | 30.8 (30.3-31.0) |
| Unknown listings included | 7.5 (4.7-7.5) | 10.4 (7.4-10.8) | 27.1 (22.3-27.8) | 44.4 (43.2-48.7) |
| 35 ft fifth wheel, electric | none | 4.5 (3.7-5.7) | none | 31.1 (24.1-32.0) |
| Other-equipment group | none | 5.4 (3.6-6.2) | none | 25.2 (21.3-28.4) |
| List and group together | none | 8.7 (6.8-12.9) | none | 49.3 (43.0-50.9) |

Budget exceptions:
1. Unknown listings included: desktop +39 percent, phone +64 percent.
2. Any rig with electric on phone: +24 percent.
3. List and group together on phone: 49 ms per full pass, about three frames. It runs once per filter change, not per frame.
The default any-rig desktop pass is within budget. The cost is the per-site verdict for listings with site classes. Reducing it changes #250's head, so it is held for your decision.

## Tests on the final code head `9987990` (CI)
- Node 930 of 930. Python 551 tests OK. Browser 433 passed, 0 failed, 0 retries (25.2 min). Also 25 and 1 in the MySQL and backup steps.
- Catalogue identity default and reversed orders: success, 0 differences (Codex verified both independently).
- Upgrade (`tests/browser/upgrade-2610.spec.js`): saved rig, filters and trip from 2.60.x survive the 2.61.0 service worker upgrade, desktop and phone.
- New: `tests/suitability.test.js` (14), `tests/rig-profile-v2.test.js` (4, including type-only precedence and labelling), `scripts/tests/test_ridb_suitability.py` (11), `scripts/tests/test_ridb_administrative.py` (5), `tests/nearest-match-fixtures.test.js` (2).
- Lighthouse and live-guides checks: success.

## #247 (2.60.5) live acceptance
Recorded in draft PR #251. Production at `1510c25`, desktop and phone: catalogue files byte-identical to the repository, 34,668 listings, 223 merges applied (128 Tier 1, 95 Tier 2), deferred pairs and group camps separate, One Mile three ids, router requests 0, page errors 0. Map, BLM and rig-fit live checks passed.

## Not in this release
- Road and approach evidence, destinations and drive times (2.62.0). Hikes and comparison (2.63.0). Itinerary and phone handoff (2.64.0).
- Site data for campgrounds with none. They stay "No campsite details".
- Campsite ids on the card. They are in the audit report only, to stay inside the size budget.

## Open for review
1. Filter time exceeds the 20 percent budget in the three passes above. Held: any fix changes #250's head.
2. Status cache provenance: `retrieved_at` records when the run started, not when each facility was fetched. The full run took several minutes, so stamps are early by at most that. Held for the same reason. The fix is one line in `fetch_ridb_site_status.py`.
3. 25 rows are nonvisitor by name while the API calls them "Open". The name rule wins. Codex may want to see the list (`ridb-site-audit.json`, reason `name`).
4. The saved profile drives fit wording when the filters hold no rig. The map list is filtered only by the filters.
