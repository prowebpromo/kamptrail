# Reviewed data refresh and main checks

This is a rollout proposal. Do not activate the merge rules until the rehearsal below passes. Keep the existing deletion and force-push rules separate. No bypass is needed.

## Proposed second ruleset

Target main only. Require a PR, conversation resolution and up-to-date GitHub Actions checks. Select the actual emitted check names for `regression` from test.yml and `Branch comes from a current copy` from check-branch-base.yml. Confirm them on the candidate PR before saving. Retain the owner's exact-head authorization and merge only the SHA reviewed. Do not configure mandatory self-approval or automatic merge.

## Migration and rehearsal

1. Keep the scheduled triggers, source-validation jobs, job locks, continuity checks and failure artifacts. In an isolated rehearsal replace only the final pushes in fetch-campsite-data.yml (general, agency, elevation and services) and refresh-national-clearances.yml (clearances). Inventory other main writers before enforcement. Preserve the separate FCC data, preview and Hostinger branches.
2. After a validated local data commit, run `bash scripts/stage-refresh-candidate.sh` in a checkout with full parent history. It checks one regular-file data commit against current origin/main. A no-change run must create no branch. Unexpected paths or stale ancestry must stop. Path checks supplement source-specific validation.
3. In a rehearsal repository only, run the same command with `--publish-candidate`. Confirm the new review branch matches the tested SHA and main has not moved. Have a maintainer open the PR. This preserves the existing restriction on Actions creating and approving PRs. Do not enable unattended promotion. Agree on review ownership and timing before switching the schedule.
4. Preserve the candidate SHA outputs for downstream verification. Require the PR suite on each new candidate. If main moves, rebuild against the new base, repeat source checks and obtain fresh approval. Do not reuse a previous pass. Rehearse no-op, success, stale base, unexpected file, failed validation and canceled runs for each writer.
5. Gate refresh-triggered publication so staging a candidate cannot publish an old main as the new refresh. Retain the normal merged-main release path. Prove one package per approved change, no release for rejected candidates, and no duplicate publication. Preserve FCC adoption checks, release serialization and rollback.
6. Confirm the candidate branch and expected checks in GitHub, review the workflow changes separately and verify an entire cycle before enabling the second ruleset. Observe the first scheduled cycle. If blocked, hold the candidate, retain evidence and obtain owner approval before any rollback. Never disable the independent history protections.

The helper is dormant. It adds no workflow triggers, credentials or permissions. It does not change automated direct pushes until the reviewed migration is integrated.
