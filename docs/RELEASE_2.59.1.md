# KampTrail 2.59.1 beta feedback follow-up

## Audit on December 14, 2026

The homepage identified itself as 2.59.0. Its production publish succeeded for 6a164732c3a7ee2bbbe176f496e20861c57fb3f7. The earlier Gunnison desktop and phone acceptance record is in PR #235. That runner read trail popup text, then closed the popup in code. It could pass even if a visitor could not use the close button.

Using the 2.59.0 trail controls and a local fixture, two pointer checks failed. At a 960 by 844 viewport the trail grid intercepted the trail heading. At 390 by 844 the Offline button intercepted the popup close button. Both checks passed with the new controls.

## What to check

1. Type **gunni** before the map finishes starting, select Gunnison, CO and verify the labeled pin. Expand the map. Hide both legends. Open and quickly dismiss an Almont campsite, then repeat with a manual pan. Only the first case should restore the previous view.
2. Enable Trail-first discovery. Repeat the search without moving the map, then pan outside the grid and search again. Only the second action should change the area. Pick Northwest, choose Free and check both remaining filters. Select a named trail and close its popup with the visible button.
3. Select a TH marker and choose **Find camps here**. The heading names that point. The radius and straight-line miles start there. Drive-time requests start at the campground and end at the chosen trailhead. Switch to a second trailhead. Results and drive times must follow the new choice.
4. Use **All four cells** to compare areas. Close the control and confirm that all discovery markers, outlines and controls leave the map.

Each cell counts names of mapped trails crossing it. The total counts each name once. Listed trailheads are a separate count of Forest Service and BLM points within the cell. No geographic match is presented as proof of access to a particular trail. A cell search without a selected trailhead retains its labeled center-based radius and routes to the nearest listed trailhead in that cell, falling back to the center.

## Verification

The local trail, elevation, locale and service worker tests passed (70), as did the runtime version check. Local browser tests use the repo fixture and cached catalogue data. They do not verify live agency responses. The post-deploy check in `scripts/acceptance/map-usability-live.cjs` now exercises the popup controls, fee change and point selection. Set `KT_EXPECT_SHA` to the deployed merge commit before running it. Keep the results separate from #235.

## Live acceptance on December 14, 2026

[PR #236](https://github.com/prowebpromo/kamptrail/pull/236) passed all five checks at `8b00779a60a535c620bc5eb8f25fb9690c4fa359`. The [merged regression run](https://github.com/prowebpromo/kamptrail/actions/runs/49379642570) passed 849 Node tests, 509 Python tests and 384 browser tests, plus the database checks. The first publishing job reached its 35-minute limit after the last browser case and before deployment. The [retry](https://github.com/prowebpromo/kamptrail/actions/runs/49379642675/job/152000556961) ran the full tests again and published without code changes. The public [release manifest](https://kamptrail.com/release.json) matched `6c4479ef9c0867ae73b01f93a5e286d386431411`. The search index retained 33,515 entries and SHA-256 `95d3c444c1648e51a8df4433496eee5c190e3be4ff9964eb8bfed4ff18ae39dd`.

### Gunnison, Colorado

The [live results](acceptance/map-usability-2.59.1-live-2026-12-14.json) include the repository's map acceptance test, supplemental trailhead checks and a returning visitor check. The map tests used headless Chromium at 1728 × 1000 and touch emulation at 390 × 844 with service workers blocked. The returning visitor check used a persistent browser profile with service workers enabled.

- Both layouts suggested Gunnison for “gunni” and showed the labeled pin. The map expanded without sideways page scrolling. The fee legend closed, and the map returned to its prior position after the popup closed.
- Both layouts showed 43 distinct trail names and 7 trailhead markers. South Rim opened from the list and its visible close button worked. After selecting Free in Northwest, the camping type and radius controls stayed accessible. The Southeast cell showed 30 trail names, 5 trailheads and 2 campgrounds within 5 miles of its center.
- At a 5-mile radius, selecting Bambi's Trailhead via **Find camps here** returned Gunnison KOA (4.4 miles) and Mesa RV Resort (4.7 miles). Choosing Hartman Rocks Base Area returned three camps. The tests independently recalculated straight-line distances using the live catalogue and checked the route requests from Gunnison KOA to each selected point. Drive estimates depend on the route at the time of the check.
- Repeating the search preserved the grid. Moving the map and searching again changed it. **All four cells** cleared the selected point. Closing discovery removed its controls and markers.
- On desktop the Almont popup restored the original view after a quick close and preserved the new view after a manual pan. Both legends could be hidden.
- The saved 2.59.0 profile moved from `kt-v109` to `kt-v110` and found Gunnison on 2.59.1 without clearing site data.

### Open mobile issue

A separate rapid-tap check reproduced a shifted search twice at 390 × 844. Type “gunni” during startup, choose Gunnison, expand the map, hide the fee legend and immediately open Map layers and enable Trail-first discovery. The search moved northeast to a smaller grid with zero named trails and zero trailhead markers. In the instrumented repeat the map went from zoom 10 to 11. Waiting 700 ms between hiding the legend and opening Map layers preserved zoom 10 and returned 43 names. The full touch test also passed when the fee key was closed before expanding. No cause has been confirmed. Retest consecutive touches on a physical handset. Acceptance for a fix should require the same four cell IDs in both timing cases.

### Limits and follow-up

The live checks did not cover a physical handset, native macOS, Vivaldi or Firefox. The agencies do not supply a reliable link from each named trail to a specific trailhead. The live drive label repeated “trailhead” after Bambi's Trailhead. This is a wording issue in the displayed estimate.
