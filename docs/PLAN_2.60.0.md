# KampTrail 2.60.0 development plan

Prepared 2026-12-14 from main at 6c4479e (2.59.1), by a read-only review of the code, the shipped data and public agency service metadata. No file was changed to produce it. Requested by the owner after an outside audit near Gunnison, Colorado. [V] means verified in code, data or a fetched response. [U] means unverified.

## 1. Current state

- data/campsites/search-index.json: 33,515 listings (osm 28,602, usfs 2,204, ridb 2,179, blm-area 530). Types: established 32,615, dispersed 819. Fees: unknown 23,036, paid 8,258, free 2,163, conditional 58. [V]
- Within 25 mi of 38.465, -106.943: 48 listings, 4 free, 15 paid, 29 unknown, 0 dispersed. This reproduces the audit. [V]
- No Hartman Rocks record exists in data/campsites or data/sources/blm.json. [V]
- Weekly job .github/workflows/fetch-campsite-data.yml runs fetch_recreation_gov_data.py, fetch_osm_data.py and merge_campsite_data.js per state, then fetch_usfs_recreation.py, fetch_blm_recreation.py, build_agency_states.py and build-search-index.js. scripts/build-data.js is an unused iOverlander converter. [V]
- BLM: fetch_blm_recreation.py reads BLM_Natl_Recreation_Sites_Facilities layers 2 and 8 only. Layer 2 rows become dispersed unless the name says campground. [V]
- USFS: fetch_usfs_recreation.py reads EDW_RecreationOpportunities_01. Dispersed comes from markeractivity "Dispersed Camping". It does not request infra_cn. [V]
- RIDB: FacilityTypeDescription containing dispersed or primitive maps to dispersed. [V]
- OSM: normalizeFeature in data-quality.js types every OSM element established. backcountry and camp_site tags never set a type. [V]
- Fee classes come from the record's own fee_status, cost or OSM fee tag in normalizeFeature. mergeFeatures blocks fee and access from another OSM element. [V]
- Identity: cleanAndDedupeGeoJSON joins on equal normalizeName within 300 m or a shared facility_id. merge_campsite_data.js never merges two published canonicals. scripts/check-id-continuity.js fails on any lost or moved id not in withdrawn.json. api/_lib/community.php resolves legacy ids through identity-hosts.json. [V]

Duplicates [V]

| Id | Name | Source | Fee | Point |
|---|---|---|---|---|
| ridb:234055 | STEVENS CREEK CAMPGROUND | recreation.gov, facility_id 234055 | unknown | 38.49111, -107.09694 |
| osm:way:369742932 | Stevens Creek Campground | openstreetmap, operator National Parks Service | paid | 38.48682, -107.09201 |
| ridb:232156 | ONE MILE | recreation.gov, facility_id 232156 | unknown | 38.72722, -106.75917 |
| osm:way:335221812 | One Mile Campground | openstreetmap, website recid=33452 | unknown | 38.72867, -106.75731 |
| usfs:33452 | One Mile Campground - Gunnison RD | US Forest Service | paid | 38.72809, -106.75899 |

Stevens Creek is 642 m apart, past the 300 m rule. One Mile is three cards, split by name. Six more USFS and OSM pairs near Gunnison differ only by the "- Gunnison RD" suffix. [V]

Rig fit: rig-profile.js toFilters gives rigLength and rigIncludeUnknown. applyFilters and matchingSites enforce them on rv_sigs. trail-area-camps.js nearby passes only cost and type. routes.js indexFeature already maps index field m.g to rv_sigs. [V]

## 2. Workstream A: dispersed camping ingestion

| Priority and source | Can prove | Cannot prove |
|---|---|---|
| 1. BLM_Natl_Recs_pts layer 4 "Campsite - Primitive": 1,386 points, 1,276 "Non Reservable - No Fee". Fields FET_SUBTYPE, FET_NAME, UNIT_NAME, ADM_UNIT_CD, GlobalID, Original_GlobalID. [V] | Camping and fee from its own FET_SUBTYPE. 63 such points within 25 mi of Bambi's Trailhead, 41 named "Hartman Dispersed Campsite" by the planning review. A separate count on 2026-12-14 with FET_NAME LIKE 'Hartman%' returned 39, all in unit "Hartman Rocks SRMA" with subtype "Campsite - Primitive - Non Reservable - No Fee". Recount at build time. [V] | Season, stay limit, rig fit |
| 2. USFS EDW_RecInfraRecreationSites_02 site_type CAMPING AREA: about 10,800 rows, 10,568 fee_charged N, 46 in a Colorado envelope. [V] | Own fee_charged | Public status. Most have recarea_enable N and names like "FS1302-03" [V] |
| 3. OSM own tags: backcountry=yes 12,703, camp_site=basic 1,760, fee=no 3,095 snapshot rows, may double count. [V] | backcountry=yes can set type backcountry | camp_site=basic does not prove dispersed |
| 4. EDW_MVUM_02 layer 1 [V] | Nothing about camping. None of its 60 fields covers dispersed camping | Any campsite |
| 5. BLM Recs_pts layers 2 Campground and 3 Developed [V] | Layer 3 has Fee or No Fee | Layer 2 has no fee and no FacilityID. Skip both |

RIDB BLM facilities already arrive through layer 8. Whether RIDB lists Hartman Rocks needs a keyed call. [U]

Rules for source 1: camping_activity "BLM primitive campsite" supplies agency camping evidence. Type dispersed from "Campsite - Primitive". Fee free from "No Fee", paid from "Fee". Nothing comes from nearby records.

Changes
- New scripts/fetch_blm_recreation_sites.py, modelled on fetch_layer in fetch_blm_recreation.py (count, OBJECTID paging, 0.7 shrink guard, quarantine). Output data/sources/blm-sites.json.
- scripts/build_agency_states.py SOURCES gains the file.
- normalizeFeature sets type_evidence {kind structured_classification, field FET_SUBTYPE}.
- scripts/build-listing-history.js sourceOf maps blm-site: to scope blm_sites:US. An unknown prefix throws today. [V]
- scripts/record_health.js and the workflow agency step gain blm_sites.
- Test: scripts/tests/test_blm_sites.py with a fixture.

Id: blm-site:{GlobalID, lowercase, no braces}. The prefix is unused. [V] Provenance: source_layer, source_record_id, blm_original_global_id, unit_name, fee_source_field FET_SUBTYPE, fee_evidence_records with sha256, retrieved_at.

Gunnison acceptance: in search-index.json, rows within 25 mi of 38.465, -106.943 with m.t dispersed number at least 60, all m.f free, and at least 35 named "Hartman Dispersed Campsite". nearby with type dispersed returns the same set.

Risks: GlobalID stability under an "interim data standard" [U]. 41 markers in one area. Stale "No Fee" values [U].

## 3. Workstream B: verified campground deduplication

- Tier 1, automatic: same RIDB FacilityID, or usfs:{recareaid} whose infra_cn equals an INFRA site_cn whose rec1stop_id is the ridb facility. One Mile proves it: 33452, 9391.001191, 232156. [V] usfs-site-amenities.json already stores cn per facility. [V] Guard: within 2 km.
- Tier 2, owner review: same name after stripping " - X RD" and campground, within 1 km. Or an OSM element's own website naming the id. The 2026-12-11 decision bars website links as automatic identity. [V]
- Scale: 598 normalized-name pairs within 300 m, 1,200 within 1 km. 409 OSM listings name a separately listed USFS recid. [V counts, U precision]
- Canonical: ridb, then usfs, then blm, then osm. The host keeps its own type and fee. A Tier 1 agency donor may fill an unknown fee with attribution. Absorbed values stay in amenity_members, rig_members and unverified_osm_matches. [V existing code]
- Continuity: new data/campsites/identity-merges.json lists absorbed id, host, tier, evidence and approver. build-search-index.js elects hosts from it. check-id-continuity.js accepts only listed moves. cleanAndDedupeGeoJSON gains options.identityLinks, joined by id, not the 300 m grid. The browser ownerOnly path joins equal owners regardless of name.
- Queue: new scripts/build-identity-links.js writes Tier 1 links and docs/identity/review-queue-2.60.0.csv.
- Tests: deterministic-identity.test.js forward and reversed with a One Mile fixture, id-continuity.test.js, merge-safety.test.js.

## 4. Workstream C: rig fit in Trail-first discovery

- trail-area-camps.js nearby: pass rigLength, rigIncludeUnknown, hookups and rigSize to applyFilters. Return fitSites from matchingSites.
- trail-areas.js: add checkbox kt-trail-area-rig. Read KampTrailFilters.getFilters() when rigLength is above 0, else KampTrailRigProfile.toFilters(getProfile()). Hide it with no length. Reload on change and on kamptrail:rigprofilechanged.
- Wording: "Fit my rig ({length} site length)". "Include listings with no documented RV length". Rows: "{n} sites list {length} or more" or "RV length not documented". When some are hidden: "{n} more here have no documented RV length." plus the existing "Include them, labeled" button.
- Undocumented length is excluded unless included, then labelled. It never counts as a fit.
- Strings go in locale-es.js and locale-fr.js. Tests: tests/trail-area-camps.test.js and tests/browser/trail-areas.spec.js.

## 5. Sequencing

One PR per release. Merge on green CI at the head SHA. Verify live on desktop and mobile.

| Release | Scope | Acceptance |
|---|---|---|
| 2.60.0 | Workstream C | Fit, unknown off and unknown on tests pass |
| 2.60.1 | BLM fetcher and blm-sites.json only | 1,386 rows. Index sha256 unchanged |
| 2.60.2 | Publish blm-site listings | Gunnison acceptance. 0 lost, 0 moved ids |
| 2.60.3 | infra_cn, links builder, review queue | One Mile Tier 1 link found. Index unchanged |
| 2.60.4 | Apply Tier 1 merges | ridb:232156 hosts usfs:33452. Moves equal the ledger. 0 load order differences |
| 2.60.5 | Approved Tier 2 pairs | Stevens Creek and One Mile one card each |

## 6. Owner decisions (decided 2026-12-14)

The owner accepted every recommendation on December 14, 2026.

| # | Question | Decision |
|---|---|---|
| 1 | One listing per BLM primitive campsite, or hold for grouping? | One listing per point. A group has no record of its own. |
| 2 | Label "Campsite - Primitive" as Dispersed? | Yes, as the RIDB import already does. |
| 3 | USFS CAMPING AREA rows: now, a one-forest pilot, or defer? | One-forest pilot. Most rows are off the public portal. |
| 4 | Approve the merge ledger and Tier 1 automatic merges? | Yes. Tier 2 pairs are approved one pair at a time. |
| 5 | Fit my rig on by default in Trail-first discovery? | On when a saved rig length exists. |

On the same day the owner delegated the two remaining decisions to Claude ("use your judgement"). AGENTS.md reserves owner decisions for the owner, so this delegation is recorded here and covers these two items only.

| # | Question | Decision |
|---|---|---|
| 6 | Which forest hosts the USFS CAMPING AREA pilot? | Grand Mesa, Uncompahgre and Gunnison National Forests. The audit and the beta tester both worked the Gunnison area, so results can be checked against known ground. If that forest has fewer than 10 usable rows, the pilot moves to the Colorado forest with the most. |
| 7 | Tier 2 duplicate pairs | Claude decides each pair by the rule below and logs every decision, with its evidence, in data/campsites/identity-merges.json and the review queue file. |

Tier 2 rule. Merge a pair only when all of these hold:
1. The names match after removing case, "campground" and a ranger-district suffix such as " - Gunnison RD".
2. The points are within 1 km.
3. The managing agency or operator on both records is the same or compatible, and neither record names a different one.
4. No third listing with the same normalized name sits within 5 km. If one does, the pair is ambiguous.
5. The records do not contradict each other on type (for example campground against dispersed) or on a stated fee.

Anything that fails a test stays separate and is listed in the queue as "not merged" with the reason. A merge never rewrites an id. The absorbed id keeps resolving to the host, and absorbed values stay attributed as member evidence. Any pair can be reversed by removing its ledger row.

## 7. Unknowns

| Unknown | Resolution |
|---|---|
| GlobalID stability | Snapshot for three weeks and diff |
| "No Fee" accuracy | Check 20 points against field office pages |
| Hartman Rocks in RIDB | Keyed RIDB query in CI |
| USFS fee_charged meaning | EDW data dictionary |
| National OSM tag counts | My Overpass count failed. Rerun |
| Inherited website in counts | Recount on own-element tags |
| BLM data license | Service metadata record |
