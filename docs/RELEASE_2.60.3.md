# 2.60.3: identity links and review queue

Data and documentation only. No listing, id, index row or app file changes. The app version stays 2.60.2.

## Result
- `scripts/fetch_usfs_infra_keys.py` captures the Forest Service's own key for each saved recreation area, and the Recreation.gov facility each INFRA site names. Output: `data/sources/usfs-infra-keys.json`. It is not published.
- `scripts/build-identity-links.js` writes `docs/identity/tier1-links.json` and `docs/identity/review-queue-2.60.0.csv`. Nothing reads either file to build the catalogue.
- `data/campsites/search-index.json` is unchanged: sha256 a27dfda60e4bf17ef1a5b185ade04a95f52cab45abdfb0a25c99a8a11077a6c8, 34,891 listings.
- Plan acceptance: the One Mile Tier 1 link is found. `usfs:33452` carries infra_cn 9391.001191. INFRA site 9391.001191 names Recreation.gov facility 232156. The two records are 98 m apart. Proposed host `ridb:232156`, absorbed `usfs:33452`.

## Tier 1 links
A link needs the agency's two published fields to agree: a recreation area's `infra_cn` equals an INFRA `site_cn`, and that site's `rec1stop_id` is the Recreation.gov facility. A name or a nearby point is never enough.

Captured 2026-12-15: 3,806 of 4,571 saved recreation areas carry a usable key. 7 carry a damaged value, such as 6.13E+09 or two numbers in one field. Those are listed as unusable and never matched. 2,111 keys name an INFRA site with a Recreation.gov facility.

| Outcome | Count |
|---|---|
| Recreation area and facility already one listing | 209 |
| Proposed link | 592 |
| Held for review | 70 |
| Facility is not a listing in this catalogue | 1,238 |
| Recreation area is not a listing | 7 |

Guards. A proposed link is held when any of these is true:
- The two records are more than 2,000 m apart (50 held).
- One INFRA site is named by more than one listed recreation area (4), or one facility by more than one (24).
- A listing appears in more than one proposed link (24).
- The two listings carry two different Recreation.gov facilities between them (3).
- Either listing hosts a BLM point (0).

Some held links have more than one reason. Proposed hosts follow the plan's order: Recreation.gov, Forest Service, BLM, OpenStreetMap.

Of the 592 proposed links, 301 would move a Forest Service listing under its Recreation.gov listing. 291 involve a listing that OpenStreetMap hosts today because an earlier rule joined the Forest Service record to it. Those rest on that earlier join as well as on the key, so they deserve the reviewer's attention before 2.60.4 applies anything.

The 1,238 facilities that are not listings are mostly campgrounds (1,102) whose Recreation.gov facility this catalogue never imported. They create no duplicate. They are a coverage question for a later release.

## Tier 2 review queue
1,284 candidate pairs. A pair is a candidate when two listings share a name within 1 km after removing case, "campground" and a ranger-district suffix, or when an OpenStreetMap element's own website names a Forest Service recreation area that is a different listing.

Each row reports the five tests from the plan, the agency or operator each record states, and one column for evidence beyond name and distance.

| Rule outcome | Count |
|---|---|
| Passes the five tests | 658 |
| Not merged, with the failed tests named | 350 |
| Covered by a Tier 1 link | 276 |

592 rows have evidence beyond name and distance. Passing the five tests is not a decision. The decision columns are empty. Each pair is decided and logged in 2.60.5, and a pair with no evidence beyond name and distance needs an agency source first.

## The Colorado examples
- One Mile, three listings.
  - `ridb:232156` and `usfs:33452`: Tier 1, by the key above.
  - `osm:way:335221812` and `usfs:33452`: candidate. The OpenStreetMap element's website names recid 33452, its operator is the Forest Service, and the points are 159 m apart.
  - `osm:way:335221812` and `ridb:232156`: candidate by name and 227 m only. Its support comes through the two relationships above.
- Stevens Creek, two listings. `ridb:234055` and `osm:way:369742932`: candidate by name and 642 m. The OpenStreetMap operator is "National Parks Service". The saved Recreation.gov record carries no agency field. The catalogue holds no evidence beyond name and distance for this pair, so it is not proven. It stays separate until an agency source for facility 234055 is recorded.

## BLM points
A `blm-site:` listing is never linked, never a candidate and never counted as a rival listing. Neither output file contains a `blm-site:` id. A test asserts this on the saved files.

## Tests
- `tests/identity-links.test.js`, 9 cases: the One Mile fixture, each guard, name and distance alone making no link, BLM points, the five tests, read order forward and reversed, name and website parsing, spreadsheet-safe cells, and the saved files against a fresh build.
- `scripts/tests/test_usfs_infra_keys.py`, 5 cases: the One Mile key and facility, damaged keys, conflicts that stop the capture, a failed capture leaving the saved file alone, and the saved capture.

## Limits
- The links are a dated snapshot. The saved-file test compares them with a fresh build only while the catalogue and the keys are unchanged. The weekly data workflow does not run the builder yet. 2.60.4 wires the ledger into the index builder and the workflow together.
- The INFRA site half reads only rows with a `rec1stop_id`.
- The agency test reads operator wording. An operator it cannot place is compared as its own text.
- No link has been checked against a Forest Service or Recreation.gov page by a person.

## Hartman Rocks coverage
Codex verified all 41 Hartman Rocks records in the BLM national layer against the import and the live catalogue on 2026-12-15: ids, names and coordinates. None was quarantined or consolidated. BLM's own sources disagree on the count (41 in the national layer, 50 on the visitor page, 56 unique symbols on the recreation map), and Gunnison Trails lists 53. The difference is upstream. Every distinct BLM point stays its own listing. No campsite is inferred and no point is consolidated by proximity. Eight map locations 0.8 to 3.1 km from the nearest national record are unverified. No pin is added before the Gunnison Field Office confirms them.

## Logged for later, not in this release
Owner direction, 2026-12-15. These follow 2.60.5 and take no release number from the duplicate work. 2.60.4 and 2.60.5 stay separate releases.
1. Drive-distance presentation. Confirmed live by Codex: Hartman site 16 to Bambi's Trailhead reads 1.3 straight-line miles beside a 48 minute drive. Show the trailhead name once, keep straight-line and road distance apart, state the gap between the pin and the routed start, and add "Showing 20 of 63" beside Show more campgrounds.
2. Dated approach-road and turnaround evidence, extending the existing camper-reported approach filter.
3. Direct district alert and availability links, for checking before travel.
4. Shareable trip URL and QR code.
5. Crowded trail selections: keep the 18 px and 26 px hit targets, record candidates and distances at the click, and test a choice of names for ambiguous taps.
6. Discovery and real hikes: test a visible "Start with trails" entry, and pilot a small set of verified routes.

Future candidates, not scheduled: automatic cloud sync, and dimension-aware offline routing. No RV-safe routing is promised without validated coverage.
