# 2.60.4: apply Tier 1 merges

282 Forest Service listings merge into their Recreation.gov listings, on the Forest Service's own key. Nothing else in the catalogue changes. Version 2.60.2 to 2.60.4 (2.60.3 carried no app change). Service worker cache `kt-v114`.

## Result
- Catalogue: 34,891 to 34,609 listings.
- 282 listings removed, each a Forest Service listing that is now a member of its Recreation.gov host.
- 282 host rows changed. No other row changed, and no listing was added.
- Every id published before still resolves: 37,855 ids before and after. 282 moved by a ledger merge. 0 lost, 0 moved otherwise, 0 claimed by two listings.
- One Mile: `ridb:232156` now carries `usfs:33452`. One card where there were two. `osm:way:335221812` is still its own listing and waits for a person.
- All 1,376 BLM points are unchanged: each its own listing, no members.
- Browser against index, state files in default and reversed order: 34,609 listings each, 0 canonical, source id, claim, missing or extra differences.

## What "automatic" means here
The owner approved Tier 1 merges as automatic on 2026-12-14. After Codex's round 1 notes on 2.60.3, automatic is narrower than "has a key". A link is applied only when all of these hold:
1. The two records head their own listings. A record that is a member of another listing through an earlier join is not applied.
2. The Forest Service listing carries no member from an earlier join.
3. No member of either listing names another agency or operator.
4. The two listings do not differ on type, and do not differ free against paid.
5. Every 2.60.3 guard holds: one recreation area, one INFRA site, one facility, counted over earlier joins. Each record's own coordinates within 2,000 m. One Recreation.gov facility between the two listings. No BLM point.

| Tier 1 links, 591 proposed in 2.60.3 | Count |
|---|---|
| Applied in this release | 282 |
| Waiting for review | 309 |

Why the 309 wait (a link can have more than one reason):
- Rests on an earlier join, because one of the two records is a member of an OpenStreetMap or other listing: 292.
- A member names another agency or operator: 23. Stony Creek is one.
- Type differs, established against dispersed: 11.
- The Forest Service listing carries earlier members: 6.

The 71 held links from 2.60.3 stay held. San Antonio, Quaking Aspen and Peterson Prairie are among them.

## How Codex's four preconditions are met
1. Earlier joins are separated from automatic approval. None of the 291 proposals with an OpenStreetMap host is applied. Member attribution is unchanged: the host keeps its own record, and the absorbed record is a member with its own id.
2. Host precedence. In every applied merge the Recreation.gov record is the current id of its listing and stays the host. The Forest Service id becomes a member. No legacy id is promoted. The 13 proposals that would put a legacy Recreation.gov record under a Forest Service host, and the one joining two OpenStreetMap hosts, are not applied. Barton Flats is among them.
3. Type and fee. Type never moves between records. No applied pair differs on type, or free against paid. What does change on a host is listed under "Values a host gains" below.
4. The queue is regenerated against the merged catalogue. `docs/identity/review-queue-2.60.0.csv` now has 1,109 pairs: 583 pass the five tests, 355 not merged, 171 covered by a waiting Tier 1 link. Decision columns are empty. Stevens Creek stays under human review.

## Values a host gains
A merged listing reads its member's values the same way the 608 Recreation.gov listings that already carried a Forest Service member do. For the 282 hosts:
- Fee: 183 hosts had no fee class and now show the Forest Service record's: 179 paid, 3 conditional, 1 free. The fee names its source record. No host that had a fee class changed it.
- Open status: 211 hosts gain the Forest Service record's status wording, such as closed for the season.
- Type, name, coordinates, amenities and rig data of the host: unchanged on all 282. Member amenities and rig values stay attributed to the member.
- 3 hosts gain a second state, from a member recorded across a state line.

This is the point most worth the reviewer's attention: whether a fee or a seasonal status from the Forest Service record should appear on the Recreation.gov host with attribution, as it does for earlier joins, or stay member evidence only.

## How it works
- `data/campsites/identity-merges.json` is the ledger: absorbed listing, host, tier, evidence, approver, date, release. An entry is never removed or rewritten. `scripts/build-identity-merges.js <release>` adds the links that `docs/identity/tier1-links.json` marks automatic. It refuses a BLM point, a duplicate, a chain, and an entry without evidence or approval.
- `data-quality.js`, `cleanAndDedupeGeoJSON`: after name and distance matching, each ledger pair is joined when both listings are present as the head of their own listing. The host is the one the ledger names. A record with a declared host neither joins nor is joined by name, so a later source record with a similar name cannot pull a merged listing apart. The same code runs in the index build and in the browser.
- `scripts/build-search-index.js` reads the ledger on every build, so the weekly data refresh keeps the merges. It stops if a ledger pair is published as two listings or under the wrong host.
- `data/campsites/identity-hosts.json` carries `merges`, limited to pairs the index applied. The browser validates each against the host map before use.
- `scripts/check-id-continuity.js` takes the ledger as a fifth argument and reports ledger moves apart from any other move. Any other move still fails.
- `scripts/build-listing-history.js` does not archive a listing that the ledger merged into its host.
- `scripts/build-identity-links.js` marks each Tier 1 link `automatic` or lists `not_automatic_reasons`.

Adding ledger entries is a reviewed step run by hand. The weekly workflow does not run the ledger builder or the link builder.

## Tests
- `tests/identity-merges.test.js`, 10 cases: One Mile in either read order with real records, type never moving, skipped merges, a declared record staying with its host against a same-name neighbor in four orders, BLM points, ledger validation, append-only ledger, host map validation, continuity, history, and the saved ledger against the saved index and host map with one Recreation.gov facility per merged group.
- `tests/browser/identity-merges.spec.js`, desktop and phone: the former link `#site=usfs:33452` opens the ONE MILE listing, a stop saved under the old id is kept, and the OpenStreetMap listing stays separate.
- Local: 887 Node tests, 533 Python tests, the browser identity check in both orders.

## Limits
- No merged pair was checked against an agency page by a person. The basis is the two agency fields.
- 2,000 m is a guard, not proof. The largest applied distance is in the ledger for each entry.
- The index builder's order dependence for non-BLM rows, known since 2.60.2, is unchanged. The merges themselves do not depend on order.
- Not tested: Firefox, Safari, Vivaldi, a physical phone.

## For production acceptance after approval
- Yosemite and Gunnison counts change because merged listings sit there. Four merged listings are within 25 miles of the Yosemite acceptance point and one near Gunnison (One Mile). The recorded 2.60.2 totals of 87 and 63 are not the expected values after this release. BLM points near Gunnison stay at 63.

## Test hardening carried in this PR
The 2.60.3 deploy (run 49808208113) failed once on `tests/browser/trails.spec.js:69`: the layer list closed between opening it and the click on "Hiking trails near campground", and the click waited 45 seconds on a hidden checkbox. The same commit passed the full suite in the Test workflow, and the rerun deployed. The helper now reopens the list and retries until the box is checked, and never clicks a box that is already checked. No app code changed for this.
