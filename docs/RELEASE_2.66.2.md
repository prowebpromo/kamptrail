# 2.66.2: WO-08 medium findings in Plan a stay, catalogue builders and the publish guard

Second fix release from the independent WO-08 review of `3eec704` (KampTrail_Review_3eec704_v1). 2.66.1 fixed H1, H2 and M2. This release fixes M3, M4, M5, M7, M8, M9, M10, M12, L4, L5 and L7. Version 2.66.2, service worker cache `kt-v132`.

No catalogue data is rebuilt or republished. The RIDB, identity and Forest Service changes are builder code and tests only. They take effect at the next reviewed refresh.

## What changes for a camper
- A cleared or impossible trip date stays unresolved. "Use My rig" and an area change no longer fill in today on their own. Only a valid date or the Today button resolves it (M3).
- A campground that lists your length only for other equipment can no longer be made a base or backup. Both buttons are disabled and the handler refuses it. A saved or shared plan that already names one keeps it as a warning and leaves it out of the comparison, the printed sheet and drive times (M4).
- Changing the day vehicle while a drive-time batch is still out no longer leaves "Getting drive time…" on screen. The newer comparison joins the batch in flight instead of skipping it. The same batch is never sent twice at once (M5).
- The printed field sheet lists every dated condition for each lot and campground, with its citation, whatever the campground status. With both Tahoe camps closed it still prints Taylor Creek's winter parking closure and its pedestrian exception (M7).
- A plan restored from a Zion, Moab or Gunnison link names that area's catalog revision (for example `zion-20261220-r1`), not the Tahoe hike generation. The note ends when the area changes (L4).
- The Bayview fee citation uses one URL and retrieval-date mapping in the printed sheet and the published guide: the rechecked site 9310 query, retrieved 2026-12-18 (L5).

## Builders and publication
- `scripts/build_ridb_sites.py`: an amperage counts only from recognized amperage syntax ("50", "30 amp", "20/30/50") and only for 15, 20, 30, 50 or 100. Voltage ("110 volts"), other numbers and unfamiliar text prove nothing. The "Full Hookup" label stays electric, water and sewer with unknown amperage. Contradictions stay conflicts. The legacy `t`/`r`/`L`/`g` fields are unchanged (M8).
- `scripts/build-identity-merges.js`: the Tier 2 validator uses the link builder's recid parser. The website must name exactly the pair's recreation area, so `?recid=99999&actid=33452` no longer validates `usfs:33452`. Ledger evidence must record the passed five review tests. Before append, the decision's pair is compared with its evidence pair, unordered, and a mismatch or a failed review stops the build. All 95 approved pairs still validate (M9).
- `scripts/fetch_usfs_infra_keys.py`: an object id read twice across the two site reads must carry the same site key and site entry. A divergent duplicate stops the refresh before the saved capture is replaced (M10).
- `scripts/publish-hostinger.js`: with an existing release branch, publication requires a readable `release.json` whose `source_commit` is a full lowercase 40-hex SHA before the ancestry checks. A missing file, unreadable file, missing field or malformed SHA stops publication, dry runs included. The first publication (no branch yet) is unchanged. The live record at `b4b535c` meets the rule (M12).
- Parity records (docs only): `docs/replica/parity-queue.md` states 102.5/109 = 94.0 as current. The R2 and R4 headings in `COMPLETION_CONTRACTS.md` say yes since 2.30.0 and mark partial as the October 31 baseline. No score changed (L7).

## Tests
- `tests/browser/plan-stay.spec.js`: "a cleared or impossible trip date stays unresolved through Use My rig and an area change" (M3), "other-equipment matches cannot be chosen, and restored or shared ones stay warnings outside the comparison" (M4), "a superseded comparison never leaves drive times pending and never sends the same batch twice at once" (M5), "the printed sheet keeps dated lot closures, the pedestrian exception and one Bayview citation with both camps closed" (M7, L5). All four fail on 2.66.1 and pass here.
- `tests/browser/zion.spec.js`, `tests/browser/moab.spec.js`: revision assertions on restored links and "2.66.2: the restored link's evidence note ends when the area changes" (L4).
- `tests/plan-stay.test.js`: one Bayview citation mapping for both outputs (L5), only own-equipment matches are selectable (M4).
- `scripts/tests/test_ridb_suitability.py`: "test_amperage_needs_recognized_syntax_and_value", "test_amps_parser_accepts_only_listed_amperages" (M8).
- `tests/tier2-decisions.test.js`: unrelated actid, area number outside a recarea link, two areas, failed review, substituted pair, and all 95 approved pairs (M9).
- `scripts/tests/test_usfs_infra_keys.py`: "test_divergent_duplicate_object_ids_abort_before_replacing_the_capture" (M10).
- `scripts/tests/test_hostinger_publish.py`: "test_an_existing_release_without_a_full_source_commit_is_never_replaced" covers missing file, unreadable file, missing and null field, short, uppercase, non-string and overlong SHA, with and without `--dry-run`, and no push (M12).

## Remaining from WO-08
M1 (trip planner stop snapshot), M6 (expiry of displayed fire and weather), M11 (late campsite lookup), L1 (distance precision), L2 (cache slot collisions), L3 (mobile workflow PR numbers), L6 (popup clipping acceptance).

## Verification
- PR #280. CI on the exact PR head 6fee680: all checks green (checks, build, Catalogue default and reversed, browser 1 to 4, browser-plan, browser-verify, regression, build-preview, live-guides, lhci). Main had not moved. Merged as a3f335c.
- Publish Hostinger release run 50676229701: completed success on the first attempt.
- Live 2026-12-20, desktop Chrome and iPhone Safari user agents: `release.json` source_commit a3f335cf9bc3559515745050193bad6975081431, version 2.66.2, cache kt-v132, shell 5b41339248ba. Index meta kamptrail-version 2.66.2. Worker `VERSION = 'kt-v132'`. Served `plan-stay.js` carries the 2.66.2 code (citation mapping, joined drive-time jobs, separate date initialization). `hikes/cascade-falls.html` cites the Bayview fee as retrieved 2026-12-18.
