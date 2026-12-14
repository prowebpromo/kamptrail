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

Production verification is pending. The Mac tester's actual Vivaldi and Firefox sessions, a physical phone and the exact 2.58.0 worker cache have not been exercised.
