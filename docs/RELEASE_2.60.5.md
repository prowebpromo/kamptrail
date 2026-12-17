# 2.60.5: apply Tier 2 decisions

95 OpenStreetMap listings merge into the agency listing for the same campground, each on a recorded decision. Two further merges proposed in the first build are deferred after Codex's focused review of 2026-12-16. Nothing else in the catalogue changes. Version 2.60.4 to 2.60.5. Service worker cache `kt-v115`.

## Result
- Catalogue: 34,763 to 34,668 listings.
- 95 listings removed, each an OpenStreetMap listing that is now a member of its agency host. 83 hosts are Forest Service listings and 12 are Recreation.gov listings.
- 95 host rows changed, and only in their member list. No host changed name, point, type, fee, status, amenities, rig data or state.
- Every id published before still resolves: 37,855 ids before and after. 95 moved by a ledger merge. 0 lost, 0 moved otherwise, 0 claimed by two listings.
- `search-index.json` sha256 ddba9200b86263d3eed10e1be0ce643d64818f4725940a299d72e51764741966. Evidence for this commit only.
- One Mile is one card: `ridb:232156` carries `usfs:33452` (Tier 1, 2.60.4) and `osm:way:335221812` (Tier 2, this release).
- Stevens Creek stays two listings.
- All 1,376 BLM points are unchanged.
- The 128 Tier 1 entries in the ledger are byte for byte as released.

## The decision rule
The owner delegated each Tier 2 pair to Claude on 2026-12-14, to be decided with the five tests and logged. One written rule was applied to all 1,173 pairs in the queue. `scripts/decide-tier2.js` applies it and `docs/identity/tier2-decisions.json` records every outcome with its reasons and evidence. A recorded decision is never rewritten, except that a pair a review defers becomes pending and keeps the decision it replaces under `superseded`.

A pair is merged only when all of these hold:
1. It passes the five tests: same name, within 1 km, compatible agencies, no third listing of that name within 5 km, no contradiction on type or fee.
2. The OpenStreetMap element's own website is on fs.usda.gov and names one recreation area.
3. That recreation area is the head of the agency listing, or a member the Tier 1 ledger gave it. A member attached by an earlier name join does not count.
4. The pair is one OpenStreetMap listing, a single record, against one listing headed by a Recreation.gov or Forest Service record.
5. The two points are within 500 m.
6. Neither listing shares its exact point with a third listing.
7. Neither listing is in a waiting or held Tier 1 link, or under a review hold.
8. No BLM point is involved.
9. No review has deferred the pair (`tier2_deferrals` in `data/campsites/identity-review-holds.json`).

A name and a nearby point alone never merge a pair.

| Decision | Pairs |
|---|---|
| Merge | 95 |
| Keep separate: fails one of the five tests | 349 |
| Pending | 729 |

Why the 729 are pending (a pair can have more than one reason):
- No evidence beyond name and distance: 477. Stevens Creek is one.
- The two listings are in a Tier 1 link that waits for review: 202.
- Not one OpenStreetMap listing against one agency-headed listing: 101.
- More than 500 m apart: 29.
- One side is in a waiting or held Tier 1 link: 19.
- The link names a recreation area attached only by an earlier join: 8.
- A Tier 1 hold involves one side: 4.
- A shared exact point: 1. Earlier members on the OpenStreetMap listing: 1.
- Deferred by review: 2.

Applied distances: median 140 m, largest 497 m.

## What a merged host takes from its member
Nothing that changes the listing. `mergeDeclared` from 2.60.4 governs: the host keeps its own point, type, status, season and restrictions, and a known fee is never replaced. In this release no host had an unknown fee that the member could fill, so no fee changed. The element's tags stay member evidence with their source.

One correction to how states are assigned: an OpenStreetMap element is filed under every state whose download box contains it. Without a guard, 32 hosts in the first build of this release (97 merges) would have gained a neighbouring state, such as Au Train Lake in Michigan also appearing under Wisconsin. A member the ledger merged in does not lend states to an agency host. The hosts' states are unchanged.

## Named pairs
- One Mile, `osm:way:335221812` into `ridb:232156`. The element links to the Forest Service page for recreation area 33452, which is the host's Tier 1 member. Its operator is the Forest Service. 227 m from the host point. Codex asked that this element be reviewed apart from the Tier 1 link. This is that decision. The Forest Service notice on fee and electric hookup wording stays on the card as that record's statement.
- Stevens Creek, `osm:way:369742932` and `ridb:234055`: pending, two cards. Codex verified that the NPS campground page embeds reservation id 234055, that the OpenStreetMap outline encloses Loops A, B and C as the NPS map draws them, and that 17 Recreation.gov site points fall inside it. Same facility is well supported. The 642 m separation, the missing website on the element and the lack of a verified road arrival remain, so the general rule is not weakened and no new point is routed to. NPS says 53 sites and the older map shows 54 numbers. Nothing establishes why. The payment record is not counted as a site.
- Stony Creek, Barton Flats, San Antonio, Quaking Aspen, Peterson Prairie, Wench Creek and Devil Creek from Codex's 2.60.5 notes: none is merged. Each is pending or kept separate under the rule.
- Shady Pines, Steel Bridge, Spruce, Ponderosa, Bartoo, Cedar Flat, Rattin and Crags stay under their review holds.
- Frenchman, Peace Valley and Salmon Cove (waiting Tier 1 links with supported identity) are not applied. No review decision for them was requested.

## Codex's focused review of this PR (2026-12-16, head 6476fb5)
Two proposed merges are deferred. Each is recorded in `tier2_deferrals` with its evidence, date and follow-up. The decision script records a deferred pair as pending and the ledger builder refuses it, so a later run cannot add it back. A deferral that names a pair outside the queue, or a pair already merged in the ledger, stops the script.
- Red Tail Rim Trail South Trailhead, `osm:node:3430546635` and `usfs:71304` (review id KT087), 27 m apart. The current Forest Service page describes trail staging and points to Ash Creek for camping. The older agency feed says Campground Camping. Overnight permission is unconfirmed. The published point is not moved: the Forest Service north and south pages both print one pair of coordinates 21.27 km away. No closure or prohibition is established. Follow-up: the free-camping classification of both records. The deferral does not correct it.
- Twin Falls, Washington, `osm:way:980370706` and `usfs:31682` (KT072), 49 m apart. The evidence favors one campground. Both records say free, while the Forest Service page describes reservation-only group use from August 2026 with a $50 group rate for up to 25 people. The agency's Recreation.gov link showed page not found during Codex's check. No closure or booking status is inferred. Follow-up: the free classification of both records. Both stay visible with their current fees.

Four parent campground merges are kept, and the group camp beside each stays its own listing with its own price, restrictions and booking inventory:
- Hat Creek: `osm:way:330968086` into `ridb:232248`. `usfs:11426` (group camp) separate.
- Walton Lake: `osm:relation:12797522` into `ridb:233895`. `usfs:77527` separate.
- Spire Rock: `osm:way:1163080802` into `usfs:5626`. `usfs:5627` separate.
- Cove Creek: `osm:way:702606109` into `usfs:4216`. `usfs:4217` and `osm:node:6598179957` separate. Whether those two should join each other is not decided here.

The unreleased decisions, ledger and catalogue were regenerated from the released baseline. A second regeneration is byte-identical. A regeneration with no earlier decision file gives the same 1,173 decisions apart from the `superseded` record on the two deferred pairs. Against the first build, four index rows differ: the two deferred hosts and the two OpenStreetMap listings, each byte-identical to its 2.60.4 row.

Codex's review certifies the disputed cases and the decision paths. It does not certify each of the 95 facilities independently.

## Corrections from Codex's final review of 2.60.4
1. `docs/RELEASE_2.60.4.md` attributed campsite 87769 to Red Feather. It belongs to Horse Campground, facility 233729, site 001. Corrected in the 2.60.4 acceptance record.
2. Publishing now replaces all files or none. `publish()` writes every new file beside the old one, sets the old ones aside, moves the new ones in, and on any failure puts back every file already replaced and removes the leftovers. Before: a rename failure on `identity-hosts.json` left a new index beside an old host map with a stray `.tmp`. After: the directory is byte for byte as it was. A test fails each output's rename in turn, and a write failure.
3. The 500 m limit is inclusive and read to the millimetre, so an exact 500 m is accepted despite floating-point dust. The message keeps one decimal and names the limit: "the records are 500.1 m apart, over the 500 m limit".

## Live acceptance (2026-12-17 01:57 UTC)
Merged as `1510c25` (#247). Publish run 49949989796 succeeded. `release.json` reports `1510c2599a645721997767a3b194438dcf87e760`. Checks were read-only. The router was intercepted. Desktop 1728x1000 and phone 390x844 both ran.
- Identity (`identity-merges-2.60.5-live-2026-12-16.json`): search index, identity hosts and coordinate index served byte-identical to the repository. 34,668 listings. 223 ledger merges applied (128 Tier 1, 95 Tier 2), 223 host-map entries. 1,376 BLM points with no members. 8 review holds separate. The two deferred pairs (Red Tail Rim, Twin Falls) separate. The five group camps beside Hat Creek, Walton Lake, Spire Rock and Cove Creek keep their own listings. Stevens Creek separate. One Mile resolves `usfs:33452` to `ridb:232156` with `osm:way:335221812` as its other member, and a stop saved under the old id still opens. The ledger, holds and working files return 404. Router requests 0. Page errors 0.
- Map usability, BLM points and rig fit: passed on both sizes, page errors 0.

The identity script was written for 2.60.4 and needed two corrections before it could judge this release. It required every merged host to hold exactly one RIDB facility. 83 Tier 2 hosts hold none, by design (USFS and OSM records with no RIDB facility). The check now requires exactly one for Tier 1 and at most one for any merge. It also expected One Mile's OSM outline to stay separate, which 2.60.5 changed on purpose. Both corrections tighten the check for this release: it now also confirms the deferred pairs and group camps.

## How it works
- `scripts/decide-tier2.js <release> <date>` reads the queue, the index, the Tier 1 links, the ledger and the review holds, and appends decisions.
- `scripts/build-identity-merges.js <release> tier2 <released-ledger>` adds the merge decisions to `data/campsites/identity-merges.json` and checks that no released entry changed. Tier 2 evidence is bound to the pair: the element is the absorbed listing, the recreation area is the host or its Tier 1 member, the website is the Forest Service page for that recreation area, and the distance is inside 500 m.
- The rest is the 2.60.4 machinery: the join in `data-quality.js`, the recheck of every ledger pair on every rebuild, the host map for the browser, continuity and history.
- `docs/identity/review-queue-2.60.0.csv` shows each recorded decision in its decision columns. Regenerated against the merged catalogue it holds 1,078 pairs.

Adding ledger entries stays a reviewed step run by hand.

## Tests
- `tests/tier2-decisions.test.js`, 12 cases, four of them for the deferrals (a deferred pair pending in either order with the earlier decision kept, a deferral that names no queued pair or a merged pair stopping the script, the ledger refusing a deferred pair even from a stale decision, and the saved catalogue with the four group camps separate), and: the One Mile decision, name and distance alone never merging, each safeguard, decisions never rewritten, queue order, Tier 2 ledger evidence and its negative cases, One Mile as one listing in four read orders with the host's own facts and states, a moved element stopping the build, the 500 m boundary and message, publishing all or nothing, and the saved decisions against the saved ledger.
- `tests/identity-merges.test.js` and `tests/identity-links.test.js` cover both tiers in the saved ledger.
- `tests/browser/identity-merges.spec.js`, desktop and phone: the former links for both One Mile members open ONE MILE, with one Forest Service notice. A stop saved under the One Mile element opens the merged card. The deferred records, the four group camps and both Stevens Creek records resolve to themselves, and Twin Falls and Stevens Creek each open their own card.
- Local: 912 Node tests, 535 Python tests.

## Limits
- A website tag is a mapper's statement. It is the evidence the plan names for Tier 2, and it is checked against the name, the distance and the agency. No pair was checked against an agency page by a person.
- The merged listing keeps the agency point. Where the OpenStreetMap outline is the better location, that is lost from the card. The 500 m limit bounds the loss.
- 477 pairs with no evidence beyond name and distance stay duplicated on the map. Resolving them needs an agency source per pair.
- The index builder's order dependence for non-BLM rows, known since 2.60.2, is unchanged.
- Spanish and French strings have no native review.
- Not tested: Firefox, Safari, Vivaldi, a physical phone.

## Logged for later
- Directions for boat-only and hike-only campgrounds, Rattin rig fit counting a host-only site, and review of the shared-point groups, all from the 2.60.4 review.
- Horse Camp (`usfs:11221`, `ridb:233729`): the stored Forest Service point is about 87.7 km from the point on the current agency page. Needs its own check of the vehicle entrance. Campsite coordinates 87769 and the 0,0 host site are excluded from spatial evidence when campsite coordinates are first used.
- Shady Pines: the saved reservation text mixes Shady Pines and Antelope. A content review, separate from identity.
