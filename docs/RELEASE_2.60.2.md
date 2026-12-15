# Release 2.60.2: BLM primitive campsites published

Third release of the 2.60 plan (`docs/PLAN_2.60.0.md`, workstream A, source 1). It publishes the points captured in 2.60.1.

## Result
- 1,386 captured points. 10 are held for a coordinate conflict. 1,376 are published, one listing each.
- Catalogue: 33,515 listings before, 34,891 after. Every one of the 33,515 earlier rows is byte-identical. 0 ids lost, 0 moved, 0 claimed twice (`scripts/check-id-continuity.js`).
- Fee class of the 1,376: 1,277 free, 99 paid. All typed dispersed.
- States, assigned by Census polygon: OR 743, CO 276, UT 102, ID 81, WY 56, CA 27, AK 26, MT 22, NV 18, WA 11, NM 8, AZ 6.
- Gunnison acceptance (plan section 2): within 25 mi of 38.465, -106.943 the index holds 63 BLM points, all free and dispersed, 41 named "Hartman Dispersed Campsite". Targets were 60 and 35.

## Review instructions and how each was met
1. Hold the ten coordinate conflicts. `scripts/build_agency_states.py` quarantines a record carrying `coordinate_conflict` with reason `coordinate_conflict`. The ten are in `data/sources/agency-quarantine.json` and in no published file.
2. Assign states geographically. The capture leaves `state` empty and the builder places each point with the same Census polygon containment used for other agency records. `blm_admin_state` keeps the managing office. 11 points managed by the Oregon office publish in Washington.
3. GlobalID validation. A GUID is accepted with both braces or with neither. One brace, surrounding characters, a trailing newline, non-text values and the all-zero GUID are rejected, and the row is quarantined. A damaged `Original_GlobalID` is dropped and the row kept. Braces and letter case do not make a different record: a repeat raises.
4. One listing per BLM point, deterministic in both directions. See below.

## Unintended consolidation
Independent review found that the index builder turned 1,376 eligible points into 1,342 listings in one order and 1,341 in the other, with 55 ids changing hosts.

Cause: `cleanAndDedupeGeoJSON` joins records with the same normalized name within 300 m. BLM publishes each primitive campsite as its own point and many share a name, such as "River Camp" or "Shoreline Camping (Dispersed)". The join is not transitive, so the surviving host depended on read order. In my reproduction 69 points became aliases, 39 of them of listings from other sources.

Fix: a record whose id starts with `blm-site:` has its own point identity. It never joins another record by name and distance, and no record joins it. The same record read from two files is still one listing. The rule is in the shared function, so the index build and the browser follow it alike. A verified duplicate between a BLM point and another listing is left for the identity ledger in 2.60.3 to 2.60.5. It is not inferred here.

The normalizer also binds the type: a `blm-site:` record is dispersed only when its own `FET_SUBTYPE` evidence is one of the four complete primitive campsite texts and matches its fee wording. Otherwise it is typed other.

Evidence
- Index build: 1,376 `blm-site:` rows, each with empty `legacy_ids`. No other row lists a `blm-site:` alias. No redirect names one.
- `scripts/check-browser-identity.js`, default and reversed load orders: 34,891 listings in each, 0 canonical, source id, claim, missing or extra differences.
- Reversed state files through the index builder: the same listing ids, and every BLM row byte-identical.
- Reversed state files and reversed records within each file: every BLM row byte-identical, and no BLM alias.
- Without the BLM points, every other row is byte-identical to the build with them.

## An order dependence that predates this release
With state files read in reverse, 6 non-BLM rows differ in coordinate precision or elevation. With records also reversed, 161 differ and 5 more listings appear. The same counts occur with every BLM point removed, so they come from the existing name and distance join, not from this release. They are not changed here. They belong to workstream B.

## Other changes
- `scripts/build-listing-history.js`: `blm-site:` ids have their own health scope, `blm_sites:US`.
- `scripts/record_health.js` and `data/health.json`: new source "BLM primitive campsites", seeded from the capture date. The file's `generated` time is unchanged, because no source was refreshed by this edit.
- `.github/workflows/fetch-campsite-data.yml`: the weekly and the reviewed agency refresh run the new fetcher, record its health and commit its file. `check-catalogue-identity.yml` also runs when the capture or the agency builder changes.
- `scripts/build-search-index.js`: `buildFromDirectory` takes optional `order` and `features` functions so tests can prove the rows do not depend on read order. Builds pass neither.
- Every `data/campsites/agency/*.geojson` file changes by its `sources` header, which now names the new capture.
- Version 2.60.0 to 2.60.2. 2.60.1 changed no app file and carried no version stamp. Service worker cache `kt-v112` to `kt-v113`. Release note in `updates.html`, with Spanish and French, no native review.

## What a visitor sees
A BLM point reads "Cost: Free (source reported)" with BLM's own subtype wording quoted, "Type: dispersed", its coordinates, and "No amenity source for this listing". The layer gives no site length, so Fit my rig never calls one a fit. It counts them, and labels them when included.

## Limits
- GlobalID stability is still unverified. Two captures on 2026-12-15 returned the same 1,386 ids and identical bytes. That shows nothing about change over weeks. The weekly job now refreshes the file, and a changed GlobalID would appear as a lost id and stop the refresh at the continuity check.
- "No Fee" is BLM's class for the point. It was not checked against field office pages.
- Points that duplicate an existing OpenStreetMap or Recreation.gov listing show as two listings until the identity ledger links them.
- 673 points carry a BLM page link. The rest link to the general BLM camping page.

## Tests
- `scripts/tests/test_blm_sites.py`: GUID edge cases and repeats.
- `scripts/tests/test_agency_states.py`: a conflict is held, the managing office is not the state, and the committed agency files hold every eligible point in its geographic state.
- `tests/deterministic-identity.test.js`: chained same-name points in three input orders, the browser path, and the real catalogue rebuilt forward, with reversed states, with reversed records and without the BLM points.
- `tests/data-quality.test.js`: type and fee only from the complete subtype text.
- `tests/trail-area-camps.test.js`: the Gunnison acceptance against the published index, and rig fit never calling a BLM point a fit.
- `tests/listing-history.test.js`, `tests/health.test.js`: the new scope and source.
