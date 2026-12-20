# 2.66.3: the remaining WO-08 findings in the trip planner, search, Plan a stay, identity builders, PHP caches and CI

Third and last fix release from the independent WO-08 review of `3eec704` (KampTrail_Review_3eec704_v1). 2.66.1 fixed H1, H2 and M2. 2.66.2 fixed M3, M4, M5, M7, M8, M9, M10, M12, L4, L5 and L7. This release fixes M1, M6, M11, L1, L2, L3 and L6. Nothing from WO-08 is left open. Version 2.66.3, service worker cache `kt-v133`.

No catalogue data is rebuilt or republished. The identity change is builder and build-check code with tests. Every recorded Tier 1 and Tier 2 decision is unchanged, and a test recomputes the ledgers to prove it.

## What changes for a camper
- Saved stops: a stop removed or replaced while the destination list is still loading is never sent to the road router or saved with the new trip's route. The calculation stops with "Your stops changed while routing. Calculate the updated trip." The route key, the points and the places checked all come from one snapshot taken after the check. The router also refuses a place list that does not match the points it is given (M1).
- Plan a stay: a fire or weather card left open is checked again at the earliest alert expiry, forecast period end or freshness deadline (15 minutes for fire perimeters and statewide alerts, 60 for the forecast). It is checked again when the page is shown (pageshow) or the tab becomes visible. Expired alerts and ended periods leave the card. A result past its freshness reads UNKNOWN, Stale, with its fetch time, until the camper asks again (M6).
- Search: a campsite chosen in one search can no longer undo a later search. The search run travels with the selection and is checked after the state's listings arrive, before the map moves or filters reset, and before any message. A unique campsite match that fails to open no longer announces "Opened" (M11).

## Builders, server and CI
- Identity distance (L1): `data-quality.js` holds one distance function (`identityMeters`, mean Earth radius 6,371,008.8 m) and one 500 m radius, shared by `scripts/build-identity-links.js`, `scripts/decide-tier2.js` and the declared-merge check at build time. Limits are compared to the millimetre. Rounding is for display only, so 500.2 m is reported as 500.2 m and is outside the limit. The Tier 2 decision now reads the two listings' own points, not the queue's rounded `distance_m`, so 500.2 m no longer passes as 500. Before this release the builder and the client used different Earth radii.
- PHP caches (L2): `api/_lib/stay-weather.php`, `stay-fire.php` and `stay-nps.php` share `kf_slot_cache` in `api/_lib/forecast.php`. Each key has its fixed slot and one bounded second slot (256 per cache kind), both locked in a fixed order. Every reuse checks the exact key. A fresh entry for another key is never evicted. When both slots hold fresh entries for other keys nothing is fetched or written and the answer is unavailable, as before.
- Mobile regression workflows (L3): `zion-mobile.yml`, `moab-mobile.yml` and `gunnison-mobile.yml` no longer carry a fixed PR number. They run for any pull request that touches the area's own files or the shared planner (plan-stay, excursions, trip planner, routes, data quality, data loader, app, index, service worker, release and preview builders). The workflow passes the event PR number as `EXPECTED_PR`, and `scripts/ci/expected-preview.js` checks the preview record against that number and the package version.
- Popup acceptance (L6): `scripts/acceptance/map-usability-live.cjs` requires all four edges of the popup and of its Close button to lie inside the map, and names the clipped edges when it fails.

## Tests
- `tests/browser/routes.spec.js`: "2.66.3 (WO-08 M1): a stop replaced while the destination ledger loads is never sent or cached for the new trip". Fails on 2.66.2.
- `tests/drive-times.test.js`: "2.66.3 (WO-08 M1): a whole trip that changes while the ledger loads sends and caches nothing, and places must match the points".
- `tests/browser/plan-stay.spec.js`: "2.66.3: fire and weather cards drop expired items and turn UNKNOWN at their deadlines on a fake clock" and "2.66.3: returning to the page re-checks a shown result even when its timer never ran" (M6). Both fail on 2.66.2.
- `tests/browser/map-usability.spec.js`: "2.66.3: a late campsite lookup cannot undo a newer city search or its filters" and "2.66.3: a unique campsite match that fails to open never announces Opened" (M11). Both fail on 2.66.2.
- `tests/tier2-decisions.test.js`: "2.66.3: 500.000 m is inside every identity check, 500.001 m and 500.2 m are outside, and 500.2 m is never shown as 500 m" and "2.66.3: recomputing the recorded ledgers with the shared distance changes no Tier 1 or Tier 2 decision" (L1). The saved Tier 1 links and review queue still equal a fresh build (`tests/identity-links.test.js`).
- `tests/stay-weather.test.js`, `tests/stay-fire.test.js`, `tests/stay-nps.test.js`: colliding keys get independent hits and storage stays bounded; the shared two-slot cache checks exact keys and never evicts a fresh entry (L2). The three wrapper tests fail on 2.66.2.
- `tests/ci-pipeline.test.js`: "the regional mobile workflows run for any PR touching the area or the shared planner, and check that PR" (L3).
- `tests/acceptance-runner.test.js`: "2.66.3: popup acceptance fails a popup or Close button clipped on any side" (L6).

## Remaining from WO-08
None.

## Verification
- PR #282. CI on the exact PR head e9ac92d: all checks green (checks, build, Catalogue default and reversed, browser 1 to 4, browser-plan, browser-verify, regression, build-preview, live-guides, lhci, and the Zion, Moab and Gunnison mobile preview checks, which ran for the first time with the PR number from the event). Main had not moved. Merged as 527a273.
- Publish Hostinger release run 50689270157: completed success on the first attempt.
- Live 2026-12-20, desktop Chrome and iPhone Safari user agents: `release.json` source_commit 527a2730a59dd147a08c73be59b6afd5d55a9d16, version 2.66.3, cache kt-v133, shell 3c1d801617c9. Index meta kamptrail-version 2.66.3. Worker `VERSION = 'kt-v133'`. Served `plan-stay.js` carries the lookup re-evaluation (M6), `trip-planner.js` the stop snapshot (M1) and `app.js` the search-run checks (M11).
