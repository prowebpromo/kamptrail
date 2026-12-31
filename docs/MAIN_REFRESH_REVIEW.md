# Main branch refresh and release procedure

## Routine refresh

The Sunday catalogue job, agency, elevation, services and national clearance jobs retain their source checks, schedules and locks. On main, a changed result creates one data commit on a branch named `refresh/review-<full commit SHA>`. The job summary provides a GitHub comparison link. An unchanged result creates no branch. Explicit runs on an existing non-main branch still update that selected branch if its tip has not moved.

1. Wait for the entire source run to succeed, including downstream validation where applicable. Ignore links from failed or canceled runs. The owner opens the linked PR against main. Actions does not need permission to open or approve PRs.
2. Check the source run, expected data paths, identity continuity, source dates and scope. Confirm the PR head matches the summary and the sole parent is still current main. If main moved or the candidate changed, rerun the source job. Do not use Update branch or reuse a previous approval.
3. Wait for both GitHub Actions checks below on that PR. Obtain owner approval for the exact SHA and use the normal GitHub merge path. Do not use a workflow token to merge. The resulting main push starts the existing automatic Hostinger release. The two FCC completions retain their separate release path. No catalogue or clearance staging job triggers production.
4. Verify the release record against the merged commit, the desktop and mobile application, existing saved stops, shared links and offline behavior. Keep the prior Hostinger deployment available. If an approved rollback is needed, redeploy the previous known-good Hostinger commit using the existing procedure. Never reset main.

## Kept dump station reviews

If boondockorbust.com refuses the review feed after every retry, the catalogue job keeps the last saved reviews and still passes. It then shows a warning and a bold line in the job summary with the review count, finder revision and read date. Rerun the job before you approve its PR if that refresh was meant to bring in new reviews.

## One-state refreshes

A refresh of one state fetches only that state, then rebuilds all 50 state files from the saved sources. A listing is filed in the state that holds it, and its record can sit in a neighbor's source file. Rebuilding one state alone dropped such records: Onoville Marina Park (ridb:248325) left the New York file on December 30, 2026, because only the Pennsylvania source holds it. On that day's data 177 records in 32 states depended on a neighbor. `scripts/assign-campsite-states.js` now stops, with every file unchanged, if a saved source record inside a state is in no state file. It keeps every source record merged into any copy of a listing, files a record on its own when its merged listing stands outside the 50 states, and checks the finished files against the saved sources before writing them.

## Required check cutover

Leave the independent history ruleset active. After owner approval and deployment of this change, rehearse a changed refresh on GitHub before activating the second ruleset. Ensure no old direct-write jobs are outstanding. Require a PR to main, resolved conversations, up-to-date branches and the following checks from GitHub Actions.

| Required context | Workflow | Expected result |
| --- | --- | --- |
| Branch comes from a current copy | check-branch-base.yml | Current repository ancestry and unchanged review head on its original base |
| regression | test.yml | Checks, build, browser plan, all groups and browser verification succeeded |

Select the names from a real PR run. Avoid similarly named post-merge jobs and conditional preview checks. Keep owner approval separate from required reviewer counts if the owner authors the PR. No bypass or automated merge is needed.

Before activation, confirm the candidate PR runs both checks, a stale candidate is held, and rejected or canceled runs do not publish. Confirm one approved merge triggers one release with the matching SHA, the prior release remains recoverable, and the first scheduled cycle completes. Halt cutover if any evidence is missing. If reverting the workflow migration, suspend the new PR requirement before restoring direct writers under owner approval. Keep deletion and force-push protection active.

## Offline verification

Run `PYTHONPATH=scripts/tests python3 -m unittest scripts.tests.test_refresh_candidates scripts.tests.test_workflow_safety scripts.tests.test_national_clearances scripts.tests.test_hostinger_publish scripts.tests.test_fcc_packed_publication` from the repository root. Disposable repositories exercise the actual commit steps and PR ancestry check. Fixtures replace upstream downloads. They do not exercise hosted permissions, real provider responses, or a production deployment.
