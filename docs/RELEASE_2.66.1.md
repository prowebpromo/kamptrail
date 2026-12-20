# 2.66.1: over-limit lengths and shared-pin holds

Fixes from the WO-08 independent review of 3eec704 (Codex, 2026-12-20). Both High findings were still present in 2.66.0. Version 2.66.0 to 2.66.1. Service worker cache `kt-v131`. PR #277, merged as b4b535c on top of PR #276 (CSP report-only header retired).

## Changes
- Plan a stay lengths keep two decimals and round up in every region, through input, storage and share links. 18.001 ft is 18.01 ft, so it stays over the Vikingsholm 18 ft single-vehicle limit. Replaces the Zion-only correction (WO-08 H1).
- `DataQuality.drivable(p, coordinates)` uses the place's own point. Trip planner, routes and trail areas pass it. A GPX stop at the disputed Preston Valley pin (ridb:247316) under a new id gets no whole-trip directions link (WO-08 H2).
- A share link with an invalid day-vehicle kind, towing flag or length, or the wrong field count, is refused instead of relaxed to a pickup, unhitched or 1 ft (WO-08 M2). The hostile-link test now expects refusal for bad vehicle fields and cleaning for the rest.

## Verification
- CI on the exact PR head 8b0f666: all checks green.
- Publish Hostinger release run 50665149870: first attempt failed on `remediation.spec.js:38` at 1280px (trip drawer `:modal` check right after click, unrelated to this change, passed on the PR). Failed jobs rerun, completed success.
- Live 2026-12-20, desktop Chrome and iPhone Safari user agents: `release.json` source_commit b4b535ca3e52b70cc3ad1b8428124e23d249a580, version 2.66.1, cache kt-v131, shell bf1ca3b48bdf. Index meta 2.66.1. Served `plan-stay.js`, `data-quality.js` and `trip-planner.js` carry the new code. No `Content-Security-Policy-Report-Only` header.

## Open from WO-08
Medium M1, M3 to M12 and Low L1 to L7 remain open. See `Reports/2026/Codex/WO-08/KampTrail_Review_3eec704_v1.md` in the agency Dropbox.
