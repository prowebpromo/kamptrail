# R7 package B: seasonal crowds and fullness

Status: built on branch `feat/seasonal-crowds-fullness-r7` (PR #211) and folded into `feat/review-dimensions-r5` (PR #162) for release as 2.52.0 on December 9, 2026, with the owner's release approval of that date. No score change. R7 stays partial until deployed evidence meets the contract in `docs/replica/COMPLETION_CONTRACTS.md`. Live on kamptrail.com since December 9, 2026: `docs/acceptance/2.52.0-live-2026-12-09.md` (38 of 38 checks, desktop and mobile).

Built December 8, 2026, in an unattended session.

## What changes

The seasonal panel in the review dialog ("Seasonal visit sub-ratings") now lists crowds and fullness per season, next to quietness, shade and personal comfort.

- Each row shows the season, the aspect, the average or "insufficient evidence", the count of explicit ratings, and the first and latest visit dates.
- An average appears only from 3 ratings for that aspect in that season. Below that the row shows the count only. Seasons never pool.
- For crowds and fullness a higher score means more crowded or fuller. Every seasonal crowds and fullness row ends with its scale: "1 = not crowded, 5 = very crowded" or "1 = nearly empty, 5 = completely full". The panel also carries the sentence "Crowds and fullness: 5 is more crowded or fuller. Other aspects: 5 is the better experience."
- Only a visit with a valid visit date enters a season. The season is the visit date's season unless the visitor confirmed an adjacent one (R5 rule). An undated visit and a non-adjacent stored season add nothing.
- Quietness by day, quietness by night and cleanliness are not seasonal rows. The contract names crowds and fullness only.

## What does not change

- No API, SQL or data change. The API has returned seasonal sums for the new axes since package A.
- The filter panel still offers the original three numeric score filters. Direction-aware filters are R6.
- The whole-site "Visit sub-rating averages" section is unchanged.

## Files

- `community-discovery.js`: `SEASONAL_SCORES` gains crowds and fullness. New `HIGHER_IS_MORE` list. `seasonalText` adds the scale to those rows.
- `community.js`: one added sentence in the seasonal panel.
- `locale-es.js`, `locale-fr.js`: two strings each.
- `tests/seasonal-crowds.test.js`: new, 6 tests.
- `tests/browser/review-dimensions-staging.spec.js`: seasonal assertions on desktop and mobile.
- `package.json`: test list.

## Contract coverage (R7)

| Contract line | Evidence |
|---|---|
| Seasonal crowds and fullness shown with counts, alongside the existing seasonal aspects | `tests/seasonal-crowds.test.js` test 1, staging browser spec |
| The minimum sample applies | test 3 (2 ratings show a count, 3 show the average, two seasons with 2 each never pool), API test |
| Only visit data that explicitly applies to a season enters it | test 4 (month edges, confirmed adjacent season, non-adjacent and undated excluded) |
| Tests cover insufficient samples, season boundaries, edits and removals | API test through the real PHP endpoints: pending, publish, boundary stay, author edit back to pending, cleared score, hide, restore, delete |

## Results in the agent workspace, December 8, 2026

PHP 8.3.6 with pdo_sqlite, gd and mbstring, Node 22, Playwright Chromium headless shell 143.

- `npm test`: 734 of 734 pass.
- `node --test tests/seasonal-crowds.test.js`: 6 of 6 pass, including the API test on the isolated SQLite harness.
- Browser, local: `review-dimensions-staging`, `discovery`, `locale` and `community` specs, 22 of 22 pass.

Not verified here: MySQL (CI runs it), a real phone, native-speaker review of the Spanish and French strings, and anything on production.

## Before release

1. Merge order: PR #162 (R5 package A) first, then this branch. Both need a version above 2.51.0 and the cache bump the release script applies.
2. CI must pass on the exact PR head SHA.
3. Live acceptance on desktop and mobile after deploy, recorded here.
4. The score changes only on deployed evidence, with the owner's approval of the R7 criterion.
