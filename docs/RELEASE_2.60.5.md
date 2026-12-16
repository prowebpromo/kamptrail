# 2.60.5: apply Tier 2 decisions

97 OpenStreetMap listings merge into the agency listing for the same campground, each on a recorded decision. Nothing else in the catalogue changes. Version 2.60.4 to 2.60.5. Service worker cache `kt-v115`.

## Result
- Catalogue: 34,763 to 34,666 listings.
- 97 listings removed, each an OpenStreetMap listing that is now a member of its agency host. 85 hosts are Forest Service listings and 12 are Recreation.gov listings.
- 97 host rows changed, and only in their member list. No host changed name, point, type, fee, status, amenities, rig data or state.
- Every id published before still resolves: 37,855 ids before and after. 97 moved by a ledger merge. 0 lost, 0 moved otherwise, 0 claimed by two listings.
- `search-index.json` sha256 02e2482e2a205a203ea858e9d88278cd4083cb21edd2647d760872766fc8b364. Evidence for this commit only.
- One Mile is one card: `ridb:232156` carries `usfs:33452` (Tier 1, 2.60.4) and `osm:way:335221812` (Tier 2, this release).
- Stevens Creek stays two listings.
- All 1,376 BLM points are unchanged.
- The 128 Tier 1 entries in the ledger are byte for byte as released.

## The decision rule
The owner delegated each Tier 2 pair to Claude on 2026-12-14, to be decided with the five tests and logged. One written rule was applied to all 1,173 pairs in the queue. `scripts/decide-tier2.js` applies it and `docs/identity/tier2-decisions.json` records every outcome with its reasons and evidence. A recorded decision is never rewritten.

A pair is merged only when all of these hold:
1. It passes the five tests: same name, within 1 km, compatible agencies, no third listing of that name within 5 km, no contradiction on type or fee.
2. The OpenStreetMap element's own website is on fs.usda.gov and names one recreation area.
3. That recreation area is the head of the agency listing, or a member the Tier 1 ledger gave it. A member attached by an earlier name join does not count.
4. The pair is one OpenStreetMap listing, a single record, against one listing headed by a Recreation.gov or Forest Service record.
5. The two points are within 500 m.
6. Neither listing shares its exact point with a third listing.
7. Neither listing is in a waiting or held Tier 1 link, or under a review hold.
8. No BLM point is involved.

A name and a nearby point alone never merge a pair.

| Decision | Pairs |
|---|---|
| Merge | 97 |
| Keep separate: fails one of the five tests | 349 |
| Pending | 727 |

Why the 727 are pending (a pair can have more than one reason):
- No evidence beyond name and distance: 477. Stevens Creek is one.
- The two listings are in a Tier 1 link that waits for review: 202.
- Not one OpenStreetMap listing against one agency-headed listing: 101.
- More than 500 m apart: 29.
- One side is in a waiting or held Tier 1 link: 19.
- The link names a recreation area attached only by an earlier join: 8.
- A Tier 1 hold involves one side: 4.
- A shared exact point: 1. Earlier members on the OpenStreetMap listing: 1.

Applied distances: median 136 m, largest 497 m.

## What a merged host takes from its member
Nothing that changes the listing. `mergeDeclared` from 2.60.4 governs: the host keeps its own point, type, status, season and restrictions, and a known fee is never replaced. In this release no host had an unknown fee that the member could fill, so no fee changed. The element's tags stay member evidence with their source.

One correction to how states are assigned: an OpenStreetMap element is filed under every state whose download box contains it. Without a guard, 32 of the 97 hosts would have gained a neighbouring state, such as Au Train Lake in Michigan also appearing under Wisconsin. A member the ledger merged in does not lend states to an agency host. The hosts' states are unchanged.

## Named pairs
- One Mile, `osm:way:335221812` into `ridb:232156`. The element links to the Forest Service page for recreation area 33452, which is the host's Tier 1 member. Its operator is the Forest Service. 227 m from the host point. Codex asked that this element be reviewed apart from the Tier 1 link. This is that decision. The Forest Service notice on fee and electric hookup wording stays on the card as that record's statement.
- Stevens Creek, `osm:way:369742932` and `ridb:234055`: pending. Codex verified that the NPS campground page embeds reservation id 234055, which ties NPS to the Recreation.gov facility. It does not identify the OpenStreetMap polygon 642 m away, whose bounds exclude the facility point.
- Stony Creek, Barton Flats, San Antonio, Quaking Aspen, Peterson Prairie, Wench Creek and Devil Creek from Codex's 2.60.5 notes: none is merged. Each is pending or kept separate under the rule.
- Shady Pines, Steel Bridge, Spruce, Ponderosa, Bartoo, Cedar Flat, Rattin and Crags stay under their review holds.
- Frenchman, Peace Valley and Salmon Cove (waiting Tier 1 links with supported identity) are not applied. No review decision for them was requested.

## Corrections from Codex's final review of 2.60.4
1. `docs/RELEASE_2.60.4.md` attributed campsite 87769 to Red Feather. It belongs to Horse Campground, facility 233729, site 001. Corrected in the 2.60.4 acceptance record.
2. Publishing now replaces all files or none. `publish()` writes every new file beside the old one, sets the old ones aside, moves the new ones in, and on any failure puts back every file already replaced and removes the leftovers. Before: a rename failure on `identity-hosts.json` left a new index beside an old host map with a stray `.tmp`. After: the directory is byte for byte as it was. A test fails each output's rename in turn, and a write failure.
3. The 500 m limit is inclusive and read to the millimetre, so an exact 500 m is accepted despite floating-point dust. The message keeps one decimal and names the limit: "the records are 500.1 m apart, over the 500 m limit".

## How it works
- `scripts/decide-tier2.js <release> <date>` reads the queue, the index, the Tier 1 links, the ledger and the review holds, and appends decisions.
- `scripts/build-identity-merges.js <release> tier2 <released-ledger>` adds the merge decisions to `data/campsites/identity-merges.json` and checks that no released entry changed. Tier 2 evidence is bound to the pair: the element is the absorbed listing, the recreation area is the host or its Tier 1 member, the website is the Forest Service page for that recreation area, and the distance is inside 500 m.
- The rest is the 2.60.4 machinery: the join in `data-quality.js`, the recheck of every ledger pair on every rebuild, the host map for the browser, continuity and history.
- `docs/identity/review-queue-2.60.0.csv` shows each recorded decision in its decision columns. Regenerated against the merged catalogue it holds 1,076 pairs.

Adding ledger entries stays a reviewed step run by hand.

## Tests
- `tests/tier2-decisions.test.js`, 8 cases: the One Mile decision, name and distance alone never merging, each safeguard, decisions never rewritten, queue order, Tier 2 ledger evidence and its negative cases, One Mile as one listing in four read orders with the host's own facts and states, a moved element stopping the build, the 500 m boundary and message, publishing all or nothing, and the saved decisions against the saved ledger.
- `tests/identity-merges.test.js` and `tests/identity-links.test.js` cover both tiers in the saved ledger.
- `tests/browser/identity-merges.spec.js`, desktop and phone: the former links for both One Mile members open ONE MILE, with one Forest Service notice.
- Local: 908 Node tests, 535 Python tests.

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
