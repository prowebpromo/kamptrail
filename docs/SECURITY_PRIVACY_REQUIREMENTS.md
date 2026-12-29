# KampTrail security and privacy requirements

Proposed baseline, December 29, 2026. This document specifies acceptance criteria. It does not certify deployed behavior. The repository owner approves exceptions, release decisions and retention periods. Contributors provide evidence for changes in scope. Review quarterly and before introducing accounts, sync, new third parties, new collection or new publication paths.

## Trust boundaries and release evidence

| ID | Boundary and potential harm | Required behavior | Evidence for review |
| --- | --- | --- | --- |
| SEC-01 | Contributor or automated change to production, unintended publication | Validate the exact candidate, rerun after changes, verify packaged commit and preserve rollback. Record owner approval for manual releases. | PR head, validation results, artifact and release SHA, desktop and mobile acceptance, rollback record |
| SEC-02 | Maintainer or workflow to repository and hosting, excessive authority | Require two-factor authentication for maintainers, review grants quarterly, isolate preview from production and scope writes to authorized jobs. | Dated access and environment review with no credentials |
| SEC-03 | Provider credentials to jobs, logs and artifacts, disclosure | Use managed secrets. Exclude credentials from source, shared links, diagnostics and public bundles. Keep push protection and scanning active. | Redacted settings review, alert owner and disposition, rotation evidence for owned exposures |
| SEC-04 | Dependencies and data providers to build and catalog, unexpected changes | Maintain inventories for npm, Python, actions and bundled libraries. Review update PRs and provenance. Preserve prior useful snapshots on failed imports, stable IDs and explicit unknowns. | Dependency review, source dates, continuity tests and package checks |
| SEC-05 | Contributor to moderation service, unauthorized changes | Enforce owner or moderator authority on the server. Keep private management codes out of public responses, analytics, shared plans and exports. | Synthetic author, unrelated visitor and moderator access matrix |
| SEC-06 | Submission to public map, harmful publication | Require validation and moderation for publication, preserve removal and reporting controls, keep private fields separate. | Synthetic pending, approved and removed records, including cached views after refresh |
| SEC-07 | Operational store to backups and release history, loss or unintended restoration | Restrict access, test restoration with synthetic data and reconcile deletions before reopening a restored store. | Restore and rollback rehearsal, dated owner review |
| PRI-01 | Device to mapping and routing providers, location exposure | Keep map navigation usable without device permission. Request location in context, disclose destinations, send only needed points or bounds and stop optional requests when disabled. | Permission denied, granted and revoked tests with synthetic locations |
| PRI-02 | Browser to analytics, unintended tracking | Keep measurement off until affirmative consent, independent of terms and location. Omit sensitive fields, query strings and fragments. Stop on withdrawal and clear analytics cookies. | Consent and analytics tests plus redacted network review for initial, allowed, declined and revoked states |
| PRI-03 | Local plans to shared links, exports and offline cache, accidental disclosure or loss | Preserve saved stops, profiles and existing links through upgrades. Share only explicitly selected fields. Disclose provider transfers and distinguish clearing device data from deleting submissions. | Returning visitor, historical link, offline, export and local removal tests |
| PRI-04 | Application to logs, moderation records, caches and backups, excess retention | Maintain a purpose, owner, access scope, expiry or review trigger, deletion method and exception record for each store. | Owner-approved schedule and synthetic deletion and restore evidence |
| PRI-05 | Uploaded photo to public media, identifying details | Strip embedded metadata, review visible identifying information and apply moderation before publication. | Approved synthetic image and metadata comparison |

## Retention and incident decisions

Use [the privacy policy](../privacy.html) as the public contract. Check the disclosed analytics cookie limit of 60 days without renewal, consent choice limit of 180 days and two-month event and user retention against actual settings. Keep local data under device controls. Verify server-side schedules separately for submissions, moderation and abuse records, logs, routing and weather caches, media and backups. Do not assume a single expiry or silently introduce automatic deletion. Record outstanding owner decisions privately before changing collection or retention.

Report privately through [SECURITY.md](../SECURITY.md). Preserve its 72-hour initial triage target. Escalate suspected active exposure immediately. Record only redacted evidence, assign an owner, contain the impact, replace affected owned credentials, verify recovery and record follow-up tests. Never publish credentials, private data, live report details or recovery codes.

See [the preview model](preview/PREVIEW.md) and [release process](CI_PIPELINE.md). A passing test suite does not establish hosting settings or provider retention.
