# 2.60.4: apply Tier 1 merges

128 Forest Service listings merge into their Recreation.gov listings, on the Forest Service's own key and with the agencies' names in agreement. Nothing else in the catalogue changes. Version 2.60.2 to 2.60.4 (2.60.3 carried no app change). Service worker cache `kt-v114`.

This note describes the head after Codex's round 1 review of PR #245. The ledger was unpublished, so it was rebuilt from the released baseline (7741ad6). The round 1 head applied 282 merges. This head applies 128.

## Result
- Catalogue: 34,891 to 34,763 listings.
- 128 listings removed, each a Forest Service listing that is now a member of its Recreation.gov host.
- 128 host rows changed. No other row changed, and no listing was added.
- Every id published before still resolves: 37,855 ids before and after. 128 moved by a ledger merge. 0 lost, 0 moved otherwise, 0 claimed by two listings.
- `search-index.json` sha256 b031ed2b660e612e3fa1f55651b914c6f67e0b37d867c4d2b6c07b8095574eae. Evidence for this commit only.
- One Mile: `ridb:232156` now carries `usfs:33452`. `osm:way:335221812` is still its own listing and waits for a person, so the three ids are two rows.
- Shady Pines (`usfs:5032`) and Antelope (`ridb:232016`) stay separate. Steel Bridge (`usfs:73971`, `ridb:251909`) stays separate.
- Spruce (`ridb:233805`), Ponderosa (`ridb:233804`), Bartoo (`ridb:233263`) and Cedar Flat (`ridb:273816`) stay separate from their Forest Service listings, under recorded review holds. So do Rattin (`ridb:232774`) and Crags (`ridb:232367`).
- All 1,376 BLM points are unchanged: each its own listing, no members.

## What "automatic" means
The owner approved Tier 1 merges as automatic on 2026-12-14. A link is applied only when all of these hold:
1. No review hold is recorded for the pair.
2. The Forest Service maps no separate camping site carrying the recreation area's name within 5 km of the linked site.
3. The names agree: the Forest Service recreation area against the Recreation.gov facility, and against the linked INFRA site. A site whose own two names are different places waits.
4. The two records head their own listings, and the Forest Service listing carries no member from an earlier join.
5. No member of either listing names another agency or operator.
6. The two listings do not differ on type, and do not differ free against paid.
7. Neither listing shares its exact point with a third listing.
8. The two points are within 500 m. Beyond that the merge would drop a point that may be the better one.
9. Every 2.60.3 guard holds: one recreation area, one INFRA site, one facility, counted over earlier joins. Each record's own coordinates within 2,000 m. One Recreation.gov facility between the two listings. No BLM point.

Name agreement ignores case, punctuation, a ranger-district suffix, a forest or state in parentheses, "campground", "CG", "family", "day use", plurals, spacing and common abbreviations. "Group", a number or any other word is material.

| Tier 1 links from the released baseline | Count |
|---|---|
| Already one listing | 209 |
| Applied in this release | 128 |
| Waiting for review | 454 |
| Held | 80 |

Why the 454 wait (a link can have more than one reason):
- Rests on an earlier join: 292.
- Forest Service and Recreation.gov names differ: 144.
- The two points are more than 500 m apart: 104. Salmon Cove is one. Many are a group campground against a family one.
- The linked INFRA site carries another name than the recreation area: 52.
- A listing shares its exact point with a third listing: 12. Heart Bar and Hirz Bay are two.
- A member names another agency or operator: 23. Stony Creek is one.
- The linked INFRA site has two names that are different places: 12. Frenchman (public name Big Cove) and Peace Valley (public name Silver Creek) are the two leads Codex named. Neither is merged. Neither is established as a false link.
- Type differs: 11.
- The Forest Service listing carries earlier members: 6.

## Independent review, round 1 (head 9010856)
Codex reproduced the round 1 catalogue and held the PR for four findings and a validation gap. Each has tests that fail on 9010856. Codex's read-only reproduction script was run before and after.

### 1. Shady Pines
The key for recreation area 5032 (Shady Pines) points at INFRA site 5271.002731, which the agency calls Antelope and links to facility 232016. The same inventory maps a separate Shady Pines Campground, site 45262010602, with no facility id, 143 m away. The capture read only rows with a facility id, so that site was invisible.
- The capture now reads every site that names a facility and every camping site with or without one. It records each linked site's internal name, public name and point, and every other camping site within 5 km.
- The link builder holds a link when a separately mapped site carries the recreation area's name. That caught Shady Pines, and Shoreline (`usfs:5135`, `ridb:232098`).
- `data/campsites/identity-review-holds.json` is a durable hold with its evidence. The link builder reads it on every run, and the ledger builder refuses a held pair. Shady Pines and Steel Bridge are recorded.
- The agency rows were read again on 2026-12-16 and match Codex's account.
- Before: `usfs:5032` absorbed into `ridb:232016`. After: held, two listings, old links unchanged.

### 2. Status, season and restrictions
The general merge filled a host's blank status from the member with no date or source. 211 hosts took a status from the November 29 capture, including "unreachable".
- For a ledger merge the host keeps its own opening status, season, restrictions and stay limit, including when it has none. Nothing from the member enters the compact index status, the route summaries or an open filter.
- The member's wording is kept as `member_notices` with its record id, agency, page link, retrieval date and source date when known. The popup shows it as "A separate Forest Service record for this campground, imported 2026-11-29, says:" with the wording, a statement that it does not set the listing's status and may be out of date, and a link to that record's page.
- A host closure is never hidden or replaced. "Unreachable" is not treated as a status.
- Before: One Mile showed "closed" as its own status. After: 0 of the 128 hosts changed status. One Mile shows no status of its own and the Forest Service notice beside it.
- Scope: ledger merges only. The 608 earlier joins behave as before.

### 3. Fees and refresh safety
- A fee class the host already has is never replaced, not by a conditional donor either. An unknown host fee takes the member's class with the member's record id, agency, wording and date. 88 hosts are filled: 87 paid, 1 conditional. No known fee changed.
- Steel Bridge is under a review hold for individual fee review and is not merged. The popup's standing line on reservation charges still shows for every free or conditional listing.
- Identity and eligibility are now separate. The ledger keeps the two ids together, so a published redirect is never removed. Before a member lends any fact, the build rechecks the records as they are now: both points valid, within 500 m, neither point shared with an independent listing, no type conflict, no free against paid conflict, no existing fee conflict. A member that fails lends nothing, and the index build stops with the reason so the last published catalogue stays until a person looks. The browser applies the same guard and takes no facts.
- Before, in Codex's simulation: a conditional donor overwrote a known free host and a known paid host, and a donor moved hundreds of kilometres still set the host's fee and status. After: both known fees survive, and the moved donor stops the build with "the records are 312467 m apart".
- Not rechecked at build time: operator. The Forest Service record's operator is the forest itself. The operator test stays in the link builder.

### 4. Archiving a host
- The history builder stops before writing when a ledger host has left the catalogue while a declared member is still published. It archives only when `host_retirements` in the review holds file names that host with an approver and a date.
- When only the member disappears, the host stays and the old id still redirects to it.
- Archived ids are never reactivated, as before.
- Before, in Codex's simulation: the host and its alias were archived and the pair had zero active rows even after both records returned. After: the history pass stops, nothing is archived, continuity reports the host lost and the member moved, and the pair is whole when the host returns.

### Owner instruction during the corrections (2026-12-16)
Spruce (`ridb:233805`) and Ponderosa (`ridb:233804`) at Lake Isabel are published by Recreation.gov at one coordinate, 1.5 to 1.6 km from their two distinct Forest Service points. Merging would have removed those points and sent both campgrounds to the same place. Bartoo (`ridb:233263`) and Cedar Flat (`ridb:273816`) are held pending review.
- All four pairs are recorded as review holds with their coordinates. None was in the rebuilt ledger: the name test already kept them out. The round 1 ledger had applied all four.
- A general guard follows from Spruce and Ponderosa: a link waits when either listing shares its exact point with a third listing. It moved four more pairs out of the ledger, Heart Bar and Hirz Bay among them.
- No coordinate from Gemini's research was applied, and nothing here asserts a bridge or road condition.

### Codex addendum to round 1 (ten sampled pairs)
Applied to the ledger:
- Rattin (`usfs:60831`, `ridb:232774`) and Crags (`usfs:65218`, `ridb:232367`) are under review holds. The facilities match, but the merge would keep a Recreation.gov point 1.3 to 2.0 km from the campsites and drop the Forest Service point beside them. Both had been in the rebuilt ledger.
- A general guard follows: a link waits when the two points are more than 500 m apart. The saved campsite data carries no coordinates, so the build cannot tell which point serves visitors. 104 links wait for this. The largest applied distance is now 497 m and the median 150 m.
- Shady Pines, Cedar Flat, Bartoo, Spruce and Ponderosa stay held, as above.
- Frenchman, Peace Valley and Salmon Cove: Codex finds the identity supported. They are not in the ledger. Frenchman waits on its two INFRA names, Peace Valley on the group wording and Salmon Cove on the 1,883 m between its stored points. Applying them needs a recorded review decision, which this release does not make.
- The shared-point groups Codex listed (Pike Community, Heart Bar, Red Feather, Hirz Bay) are not merged. No facility is collapsed for sharing a point.
- Rattin's bridge: the sources conflict. Nothing here states that it is open or closed.

Logged, not in this release:
1. Directions for boat-only and hike-only campgrounds: Bartoo Island, Kalispell Island, Hideout Canyon, Jarvies Family and Fishermans Group all get driving directions today, on the base as well. Holding a merge does not repair that. It needs dated record-level evidence, a map point with no road route, and the same coverage as the BLM access work. Fishermans Group (`usfs:26273`, `ridb:233993`, 12 m apart) is merged in this release. Its directions are unchanged by the merge.
2. Rattin rig fit: the only 30 ft site is campsite 63770, labeled host and not available. The public 25 ft and 30 ft counts should be zero. Audit site aggregation for host-only and management inventory, without excluding first-come sites.
3. Independent review of the four shared-point groups.

### Codex focused review of ac6f046: refresh safety
The 500 m and shared-point tests applied only when a link was created. A later source refresh could move a merged facility onto another campground, or pull the member and host more than 500 m apart, and the saved ledger kept applying the merge and lending the member's fee. Codex reproduced it on the full catalogue by moving the Cascade host (`ridb:231866`) onto the Chalk Lake host (`ridb:231867`) in memory. The build completed with every id intact. Nothing in the saved data had moved.
- Every rebuild now rechecks each ledger pair against the records as they are: the two points within 500 m (it was 2,000 m), and neither point exactly shared with an independent listing. The other record of the pair, a second copy of the same record and a record that is already a member of the host are not independent.
- All pairs are judged against the listings as they stand before any pair is joined, so the result does not depend on order.
- A pair that fails lends no member fact. The ids stay together, the released aliases keep resolving, and the build stops with the reason. The browser applies the same guard with the records it has loaded.
- A failed validation leaves the previous catalogue intact: `publish()` in `scripts/build-search-index.js` computes every output before it touches a file. After validation, the builder replaces files individually. A filesystem error during replacement can leave mixed local outputs, so discard or rebuild them before reuse. The GitHub refresh workflow stops before committing a failed build. (Corrected after Codex's final review: this line first said publishing was all or nothing. 2.60.5 makes the replacement a set with rollback.)
- A shared point is a reason to look, not proof of a false match. A documented shared entrance can still be approved later by a person.
- Before: the Cascade and Chalk Lake reproduction completed, 34,763 listings, 0 lost or moved. After: it stops with "usfs:12640 into ridb:231866 (the records are 998 m apart; ridb:231866 shares its exact point with ridb:231867) | usfs:12645 into ridb:231867 (ridb:231867 shares its exact point with ridb:231866)".
- Codex's single-change cases: a third unrelated campground on the Cascade host now stops the build. A shift of +0.0085 degrees on Cascade alone now stops it. The +0.030 degree shift still stops it.
- The saved catalogue is unchanged by this correction: same 128 merges, same index hash.
- Five new cases in `tests/identity-merges.test.js` cover a newly shared host point, a newly shared member point, an unrelated listing placed on the host, an alias of the same listing, 499 m against 502 m, both load orders, and the ordinary rebuild path on the whole catalogue with the published files compared before and after. Four fail on ac6f046.

Gemini's four shared-point groups: the five pairs (Pike Community, Heart Bar Family, Heart Bar Equestrian, Red Feather, Hirz Bay) are not in the ledger and stay separate listings. A test asserts it. No coordinate was copied into the app. Campsite record 87769 carries a point about 1,138 km away. It belongs to Horse Campground, facility 233729, site 001, not to Red Feather as this note first said (corrected after Codex's final review). It is flagged for exclusion from spatial evidence when campsite coordinates are first used, and nothing reads campsite coordinates today. The separate Red Feather review stays open.

### Ledger validation
`validate()` now requires an approver with at least three letters, a real calendar date, a release number, and for Tier 1 the evidence bound to the entry: the two record ids equal the absorbed and host ids, the facility equals the host, a key, a distance inside the guard and two retrieval dates. Tier 2 entries are refused until 2.60.5 defines their evidence. `immutable()` checks that every released entry is still present byte for byte, and the ledger builder takes the released ledger as an optional second argument. All five of Codex's negative inputs are rejected.

### Tests moved off the snapshot
Expectations that name particular listings (One Mile, Shady Pines, Stevens Creek, the 128 count) now run only when the catalogue matches `tests/fixtures/identity-snapshot.json`. Fixture tests carry the invariants. The redirect path has its own test.

## How it works
- `data/campsites/identity-merges.json` is the ledger: absorbed listing, host, tier, evidence, approver, date, release. `scripts/build-identity-merges.js <release> [released-ledger.json]` adds the links that `docs/identity/tier1-links.json` marks automatic.
- `data/campsites/identity-review-holds.json` holds review holds and approved host retirements.
- `data-quality.js`: after name and distance matching, each ledger pair is joined when both listings are present as the head of their own listing. `mergeDeclared` decides what the member may lend. A record with a declared host neither joins nor is joined by name. The same code runs in the index build and in the browser.
- `scripts/build-search-index.js` reads the ledger on every build. It stops if a ledger pair is published as two listings, under the wrong host, or with a member that failed the eligibility recheck.
- `data/campsites/identity-hosts.json` carries `merges`, limited to pairs the index applied.
- `scripts/check-id-continuity.js` takes the ledger as a fifth argument and reports ledger moves apart from any other move.

Adding ledger entries is a reviewed step run by hand. The weekly workflow does not run the ledger builder or the link builder.

## Tests
- `tests/identity-merges.test.js`, 21 cases. `tests/identity-links.test.js`, 15 cases, including the shared-point and 500 m cases. `scripts/tests/test_usfs_infra_keys.py`, 10 cases.
- `tests/browser/identity-merges.spec.js`, desktop and phone, fixed date, local catalogue files: the former link `#site=usfs:33452` opens ONE MILE, a stop saved under the old id is kept, the OpenStreetMap listing stays separate, the Forest Service notice shows with its date and link, no closure notice is raised from it, and the compact index row carries no status.
- Fail on 9010856, pass here: 10 Node cases and 5 Python cases.
- Local: 900 Node tests, 535 Python tests, the browser identity check in default and reversed order with 0 differences.

## Review queue
Regenerated against the merged catalogue: 1,173 pairs. 622 pass the five tests, 349 not merged, 202 covered by a waiting Tier 1 link, 5 with a Tier 1 hold on the same pair. Decision columns are empty. Stevens Creek stays under human review.

## Final review and merge
Codex's technical review passed at e86aed52e7c34b005a03389bceee539abe91fb4c on 2026-12-16, with three nonblocking corrections: the Horse Campground attribution above, the failure-handling wording above, and the 500 m message rounding 500.1 m to "500 m" (clarified in 2.60.5). The owner approved the merge at that head. The PR title and description were corrected first. Squash-merged as b66a0aa19f93d48d6bf778c2affbe9535fa94ebd.

## Live acceptance (2026-12-16)
- Publish run 49875971414 passed on its first attempt. `https://kamptrail.com/release.json` shows b66a0aa. The live page reports 2.60.4 and the service worker cache is `kt-v114`.
- New runner: `scripts/acceptance/identity-merges-live.cjs`. Headless Chromium at desktop 1728x1000 and phone 390x844 with touch, service workers blocked, read-only, 0 requests to the routing service.
- Catalogue: the live index, host map and coordinate index are byte-identical to the repository. 34,763 listings. All 128 ledger merges are applied and present in the host map. 0 merged hosts carry a status of their own taken from a member. 1,376 BLM points, none with members. All 8 held pairs are separate listings. The ledger, the review holds, the INFRA keys and the link file return 404.
- One Mile, both sizes: the former link `#site=usfs:33452` opens ONE MILE (`ridb:232156`). The stop saved under the old id is kept. The listing shows no status of its own and no closure notice. The Forest Service notice reads "A separate Forest Service record for this campground, imported 2026-11-29, says: status “closed”; season “May 23 to Oct. 7 (weather dependent)” ..." with the link to that record's page. The fee is paid, named as coming from `usfs:33452`. No sideways overflow.
- Rig fit, both sizes, at the centre the panel used (37.775, -119.575), 25 miles, counted from the served index: 85 campgrounds with no rig, 8 fits at 30 ft and at 22 ft with "76 more here have no documented RV length.", 84 with unknown lengths included. These are the values predicted below.
- BLM points, both sizes: 63 free BLM points within 25 miles of Gunnison at 63 separate coordinates, none called a rig fit. The restricted-routing checks pass as in 2.60.2.
- Map usability passed at both sizes. No page errors in any run.
- Outputs: `docs/acceptance/identity-merges-2.60.4-live-2026-12-16.json`, and the `rig-fit`, `blm-sites` and `map-usability` files of the same date.
- Not covered: Firefox, Safari, Vivaldi, a physical phone, an installed copy with the service worker active.

## For production acceptance after approval
- Yosemite, at the centre the Trail-first panel really uses (37.775, -119.575), 25 miles, counted from the built index and confirmed by a local run of the runner at both sizes: 85 campgrounds with no rig length. 8 fits at 30 ft and at 22 ft, with 76 more that have no documented RV length. 84 with unknown lengths included. The 2.60.2 sample of 87 held both sides of four pairs (Cherry Valley, Saddlebag, Dry Gulch, Dirt Flat). Two of those pairs merge in this release and two wait.
- `scripts/acceptance/rig-fit-live.cjs` now records the centre and radius the panel searches from and counts its expected total from the served index at that centre. It carries no total from an earlier release.
- Gunnison, direct distance at 38.465, -106.943, 25 miles: 111 to 110 listings, 63 BLM points both times.

## Limits
- No merged pair was checked against an agency page by a person. The basis is the agency key, the agency names and the guards.
- The name test is conservative by design. It sends real duplicates with differing names to review.
- The eligibility recheck does not cover operator, as noted above.
- The index builder's order dependence for non-BLM rows, known since 2.60.2, is unchanged. The merges do not depend on order.
- Member notices show the import date. A field date is shown only when the source record carries one, and the Forest Service capture carries none today.
- Spanish and French strings have no native review.
- Not tested: Firefox, Safari, Vivaldi, a physical phone.

## Test hardening carried in this PR
The 2.60.3 deploy (run 49808208113) failed once on `tests/browser/trails.spec.js:69`: the layer list closed between opening it and the click on "Hiking trails near campground". The same commit passed the full suite in the Test workflow, and the rerun deployed. The helper now reopens the list and retries until the box is checked, and never clicks a box that is already checked. No app code changed for this.
