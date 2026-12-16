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
| Proposed link | 591 |
| Held for review | 71 |
| Facility is not a listing in this catalogue | 1,238 |
| Recreation area is not a listing | 7 |

Guards. A proposed link is held when any of these is true:
- The two records are more than 2,000 m apart (50 held).
- Either record has no coordinates of its own. The host listing's position is never used in its place (0 on this snapshot).
- One INFRA site is named by more than one listed recreation area (5), or one facility by more than one (26). Claims are counted over every listed recreation area, including one an earlier release already joined.
- A listing appears in more than one proposed link (24).
- The two listings carry two different Recreation.gov facilities between them (3).
- Either listing hosts a BLM point (0).

Some held links have more than one reason. Proposed hosts follow the plan's order: Recreation.gov, Forest Service, BLM, OpenStreetMap.

Of the 591 proposed links, 300 would move a Forest Service listing under its Recreation.gov listing. 291 involve a listing that OpenStreetMap hosts today because an earlier rule joined the Forest Service record to it. Those rest on that earlier join as well as on the key, so they deserve the reviewer's attention before 2.60.4 applies anything.

The 1,238 facilities that are not listings are mostly campgrounds (1,102) whose Recreation.gov facility this catalogue never imported. They create no duplicate. They are a coverage question for a later release.

## Tier 2 review queue
1,283 candidate pairs. A pair is a candidate when two listings share a name within 1 km after removing case, "campground" and a ranger-district suffix, or when an OpenStreetMap element's own website names a Forest Service recreation area that is a different listing.

Each row reports the five tests from the plan, the agency or operator each record states, and one column for evidence beyond name and distance.

| Rule outcome | Count |
|---|---|
| Passes the five tests | 658 |
| Not merged, with the failed tests named | 349 |
| Covered by a Tier 1 link | 276 |

591 rows have evidence beyond name and distance. 4 rows carry a Tier 1 hold on the same pair, shown in `tier1_hold` and `tier1_hold_reasons`. `tier1_hold_with_another_listing` names a hold that involves one side of the pair and a third listing. Passing the five tests is not a decision. The decision columns are empty. Each pair is decided and logged in 2.60.5, and a pair with no evidence beyond name and distance needs an agency source first.

## The Colorado examples
- One Mile, three listings.
  - `ridb:232156` and `usfs:33452`: Tier 1, by the key above.
  - `osm:way:335221812` and `usfs:33452`: candidate. The OpenStreetMap element's website names recid 33452, its operator is the Forest Service, and the points are 159 m apart.
  - `osm:way:335221812` and `ridb:232156`: candidate by name and 227 m only. Its support comes through the two relationships above.
- Stevens Creek, two listings. `ridb:234055` and `osm:way:369742932`: candidate by name and 642 m. The OpenStreetMap operator is "National Parks Service". The saved Recreation.gov record carries no agency field. The catalogue holds no evidence beyond name and distance for this pair, so it is not proven. It stays separate until an agency source for facility 234055 is recorded.

## BLM points
A `blm-site:` listing is never linked, never a candidate and never counted as a rival listing. Neither output file contains a `blm-site:` id. A test asserts this on the saved files.

## Tests
- `tests/identity-links.test.js`, 13 cases: the One Mile fixture, each guard, name and distance alone making no link, BLM points, the five tests, read order forward and reversed, name and website parsing, spreadsheet-safe cells, and the saved files against a fresh build.
- `scripts/tests/test_usfs_infra_keys.py`, 8 cases: the One Mile key and facility, damaged keys, conflicts that stop the capture, a failed capture leaving the saved file alone, and the saved capture.

## Limits
- The links are a dated snapshot. The saved-file test compares them with a fresh build only while the catalogue and the keys are unchanged. The weekly data workflow does not run the builder yet. 2.60.4 wires the ledger into the index builder and the workflow together.
- The INFRA site half reads only rows with a `rec1stop_id`.
- The agency test reads operator wording. An operator it cannot place is compared as its own text.
- No link has been checked against a Forest Service or Recreation.gov page by a person.

## Independent review, round 1 (head 17fcc77)
Codex reproduced the outputs byte for byte and held the PR for four corrections. Each has a test that fails on 17fcc77.

1. Rival claims were counted after earlier joins were set aside. San Antonio: `usfs:83135` is already a member of `ridb:233390`, and `usfs:75816` (the group campground) names the same INFRA site 5022.002531. The builder proposed absorbing the group campground automatically at 35 m. Claims are now counted over every listed recreation area before joined pairs are excluded. The earlier join is untouched and counted as before (209). The San Antonio pair is held. Result: 591 proposals and 71 holds, as Codex predicted. One Mile still links.
2. A failed second read could replace the saved capture. An empty site response, an unrelated site or a row without `site_cn` returned success with an empty site map. The capture now stops when no key reaches a facility or when a site row lacks `site_cn`. Rows for one site that disagree on facility, name or type are set aside under `conflicting_sites`, the same way in either order, and never matched. The file is written whole beside the saved one and swapped in. A failure leaves the saved bytes and no stray file. The live capture was rerun: same keys, same sites, no conflicting site.
3. The distance guard could measure a host listing's position when a member record had no geometry. It now reads only the two linked records' own coordinates. A missing or invalid point holds the pair with the reason and a blank distance. No saved proposal was affected.
4. The review queue hid Tier 1 holds. Quaking Aspen (`osm:node:6872498677`, `ridb:232827`) and Peterson Prairie (`osm:way:1551156309`, `usfs:31878`) passed the five tests with no sign of the rival agency claim. The queue now carries the hold flag and reasons for the same pair in either order. The five-test result is unchanged and the decision columns stay empty.

Also corrected: the website parser accepted `fs.usda.gov` anywhere in a link. It now parses the link, requires the host to be fs.usda.gov, a recarea path and an exact id, and reads semicolon-separated values one by one. One candidate left the queue: `osm:way:1265114912` with `usfs:18840`, whose link ends `recid=18840=`. No link on another host was among the earlier matches.

## Before any link is applied in 2.60.4
From the same review. None of this is done in 2.60.3.
- 291 proposals have a listing OpenStreetMap hosts today on one side. The key supports the Forest Service to Recreation.gov relationship. It does not validate the earlier attachment to that OpenStreetMap record. Member attribution is preserved, and unresolved earlier joins are separated from automatic approval.
- 13 proposals would put a Recreation.gov record that is a legacy id today under a Forest Service host, and 1 would combine two OpenStreetMap hosts. Example: Barton Flats would move `ridb:231975` with `osm:way:1289161741` to `usfs:26229`. The host rule must say how it treats current ids and legacy ids, and every prior id, saved stop and link is tested so a legacy id is not promoted by accident.
- Stony Creek: the OpenStreetMap operator says NPS and the agency record is Forest Service. Eleven proposed pairs differ on established against dispersed. Conflicts are preserved, and the surviving record does not inherit a different type or fee.
- After Tier 1, the combined groups are validated and the queue is regenerated before Tier 2. A pair can acquire another agency, operator or rival through its new host. Stevens Creek stays under human review.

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
