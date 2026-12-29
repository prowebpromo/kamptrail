# CI and release pipeline

Since the deployment-acceleration change (PR #252). Codex audited release runs 49940124952 and 49944992588: browser tests took about 79 percent of the release job, and the Hostinger branch push about 14 seconds.

## Before
Every merge to main started two workflows that each ran everything once:

| Workflow | Job | Typical | Browser tests |
|---|---|---|---|
| Test KampTrail (push to main) | regression | 32 to 35 min | 25.6 to 28.0 min |
| Publish Hostinger release | release | 29 to 32 min | 23.4 to 24.9 min |

Measured from runs 49875971318, 49875971414, 49940124952, 49940125006, 49944992588, 49944992636 and 49949989796 (2026-12-16 and 17). About 64 runner minutes per merge. The release job held `contents: write` for its whole run, including `npm ci` and every test. The release job's MySQL step omitted `tests/review-dimensions.test.js`, which the regression job ran.

## After

### Test KampTrail (`.github/workflows/test.yml`)
The one validation suite. Pull requests run it. The release workflow and the data refreshes call it for the exact commit they publish or commit (`inputs.ref`). It no longer runs on its own for pushes to main.

| Job | What it runs |
|---|---|
| checks | `npm test` with PHP, the MySQL API tests including review dimensions (the union of both old workflows), the MySQL backup restore, the Python suite |
| browser-plan | Lists every browser test once (`playwright test --list`) and splits the spec files into four groups by historical seconds per file |
| browser (1 to 4) | One group each, on its own runner, with one Playwright worker as before. PHP installed. Results, report and traces kept per group |
| browser-verify | Fails unless every listed test ran in exactly one group and passed. A missing group, a duplicated file, a retry, a test outside the list or a test skipped at run time fails it |
| build | The test build (`kamptrail-static` artifact), beside the tests |
| regression | Passes only if every job above passed. It keeps the single result name that callers and branch protection read |

Nothing was disabled, relaxed or retried. `retries: 0` and `workers: 1` are unchanged. `playwright.config.js` now matches `*.spec.js`, the same 431 tests as the former explicit list, so a new spec file cannot be left out. A file never splits across groups, so each file keeps its own test order.

Balancing reads `tests/browser/durations.json` (seconds per file, from the verified run 49961917111 on this PR). The first history, averaged from the older runs above, left one group 45 percent heavy: `identity-merges.spec.js` grew from 17 to 70 seconds with 2.60.5 and `map-usability.spec.js` from 154 to 200 with #249. A file with no history counts as the median. Each verified run uploads `browser-durations` with fresh numbers. Copy it over the history file when the groups drift.

### Publish Hostinger release (`.github/workflows/publish-hostinger.yml`)

| Job | Role |
|---|---|
| resolve | Pins the one commit for the run: the pushed commit, or main's head after an FCC refresh. Classifies a push. Holds a newly requested FCC adoption for its own workflow, as before |
| docs | Documentation-only push: parses every docs JSON file and runs `npm test` (several unit tests read docs). No deployment |
| validate | Calls `test.yml` once for the pinned commit |
| build | Builds the production package (`KAMPTRAIL_PUBLIC_URL`, FCC packaging) from the same commit, beside the tests, and records that commit |
| publish | Runs only after validate and build both pass. Confirms the package names the validated commit, then publishes. The only job with `contents: write`. It installs nothing |

[Reviewed data refreshes](MAIN_REFRESH_REVIEW.md) publish through a merged main push. The FCC completion triggers remain in place. Retained controls include the FCC adoption hold, one release at a time (`kamptrail-hostinger-release`), release history on the `hostinger` branch, the package checks in `scripts/publish-hostinger.js`, and rollback by redeploying an earlier release commit in Hostinger.

### Stale publication
`scripts/publish-hostinger.js` reads the live `release.json` from the `hostinger` branch before it publishes. It refuses a commit that is older than the live release or that does not descend from it. A rerun of an old workflow run therefore cannot replace newer files. `--expect-source` refuses a checkout that is not the validated commit.

### Documentation-only pushes
`scripts/ci/classify-change.js` compares the push with the commit the live release was built from: `source_commit` in `release.json` on the `hostinger` branch. It does not compare with the previous push. A queued application release can be replaced by a later push (one release at a time, newest queued run wins), and a failed release publishes nothing. Either way the application change is still unpublished, so the next push must deploy it. The check runs inside the release queue, after any running release has finished. It exempts a push only when every path changed since the live release is one of:
- a Markdown file under `docs/`
- a `.md`, `.json`, `.csv` or `.txt` file under `docs/acceptance/`
- a Markdown file at the repository root, except `DATA_SOURCES.md`, which the release package ships

Anything else deploys in full: scripts (acceptance scripts included), data, workflows, configuration, application files, and docs JSON that builders read (identity decisions, tourism ledgers, proofs). So does anything uncertain: no `hostinger` branch, a missing or unreadable `release.json`, a record with no valid commit, a commit not in the repository's history, a live release that is not an ancestor of the push, no change since the live release, a refresh release or a manual release. The FCC adoption hold still compares the push with the previous main commit and still comes first. Renames list both paths. Pull requests always run the full suite, so required checks are unchanged.

### FCC adoption
A push that changes `.github/fcc-conus48-adoption.json` is held. The adoption workflow (`Refresh lower 48 FCC mobile coverage`) checks the request, publishes the qualified data to the `fcc-mobile-data` branch, and its completion triggers the release. No other workflow publishes, adopts or rolls back FCC data.

A later push cannot bypass an outstanding adoption, whether it is pending or failed. The request file is outside the documentation allowlist, and the comparison is with the live release, so a later documentation push deploys in full. Every release build packages FCC coverage only from the verified data branch, with `--require-contiguous`. The request on `main` never reaches a package, so a release made while an adoption is outstanding ships the last adopted generation. Tests: `test_an_outstanding_fcc_adoption_is_not_bypassed_by_later_pushes` and `test_the_fcc_adoption_workflow_alone_publishes_fcc_data_and_its_completion_releases` (`scripts/tests/test_workflow_safety.py`), and `test_an_outstanding_adoption_request_never_reaches_a_release_package` (`scripts/tests/test_fcc_packed_publication.py`).

### Dry runs
Any run whose ref is not main is a dry run, whatever was asked. A dispatch on main can ask for one. A dry run does every step, builds the release commit and stops before the push. Dry runs have their own concurrency group, so they never displace or delay a real release. Only a dry run honours the `sha` and `compare_from` inputs. `compare_from` stands in for the live release as the documentation baseline.

## Cost and limits
The repository is public. Standard GitHub-hosted runners are free for public repositories. A release now runs up to eight jobs at once (four browser groups, checks, plan, build, then verify and publish). The account's concurrent-job limit is shared across its repositories: 20 on GitHub Free, 40 on Pro. A release and a pull request run at the same time stay under 20. Beyond the limit, jobs queue. They do not fail.

## Tests for the pipeline
- `tests/ci-pipeline.test.js`: grouping, verification failures, declared skips, the docs allowlist, and that every root Markdown file the release package copies is never exempt.
- `scripts/tests/test_hostinger_publish.py`: older and off-history commits refused, descendants published with history, dry runs push nothing, the validated commit enforced.
- `scripts/tests/test_workflow_safety.py`: the job graph, write permissions, checkout refs, artifact source, concurrency, and the release pin script run for push, docs-only push, FCC adoption, refresh, manual and dry-run dispatches. The docs-only cases run against a real `hostinger` branch: a docs push after a replaced queued application release, a docs push after a failed application release, a docs push with production current, and every way the live release record can be missing or unreadable.

## Branch preview
`Preview build` (`.github/workflows/preview-build.yml`) builds a password-protected preview package for every pull request, with no credentials. `Publish preview` (`.github/workflows/publish-preview.yml`) publishes one approved PR head to `preview.kamptrail.com` through the private `kamptrail-preview` repository. Neither touches the `hostinger` branch or production. Details: `docs/preview/PREVIEW.md`.
