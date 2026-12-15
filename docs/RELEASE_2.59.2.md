# Release 2.59.2: outside-audit fixes

Source: an outside audit of 2.59.1 on a hosted Chromium browser at 1280 by 937 (received by the owner 2026-12-14), plus direction from the owner's reviewing agent. Scope rule from that direction: fix only reproducible defects, preserve listing ids, provenance and classification rules, and preserve real offline behavior. No catalogue data changed.

## What was reproduced, and what changed

| Report | Reproduced? | Change |
| --- | --- | --- |
| App shows Offline and blocks drive time, routing, climbing and rest areas while the connection works | Partly. A normal browser showed Online. The auditor's hosted browser reported `navigator.onLine` false, and about 20 call sites trusted that flag. | `shell.js` adds `KampTrailNet.offline()`. When the browser reports offline, one same-origin HEAD request (`release.json`, no-store, 5 s limit) decides. If it reaches the site, the flag is treated as wrong and live features run. If it fails, every offline path behaves as before. A browser that reports online is never probed. HEAD bypasses the service worker, which answers GET only, so a saved copy cannot pass for a connection. Call sites fall back to the old flag where the helper is absent. |
| "This spot" popup rises above the map, with its close button under the toolbar | Yes, when the popup's lookups answer fast. With 2.59.1 the popup top sat 50 px above the map top at 1280 by 937 and at 390 by 844, and the element under the close button was the toolbar. Cause: the popup fills in after opening and grows upward without telling Leaflet. | A popup is now watched for size changes while open. If it rises above the map top, or under a search bar pinned over the map, the map slides it back down. |
| Campground popup opens under the zoom and Expand map buttons | Yes at the left edge. Not for the Gunnison KOA popup the audit named, which opened clear. | The same check slides a popup clear of any visible corner control. If it cannot fit beside or below them, the top controls hide until it closes. The slide stops once the visitor moves or zooms the map, and closing still restores the earlier view. |
| Map layers, Offline and Trail-first vanish while any popup is open | Yes. This was deliberate, to stop controls covering popups. | Above 960 px the controls stay visible, since popups now slide clear. At 960 px and below the earlier hiding stays. |
| Purple trail lines do not respond to clicks | No. 17 of 17 direct clicks opened the trail popup on the live site. A near miss did fail: 3 px off the line missed in 2 of 3 mouse clicks and 3 of 3 taps. | Each named trail has an invisible wider twin under all drawn lines (18 px, 26 px on touch screens). After the change 3 px off hit 3 of 3 by mouse and by tap. Cell selection and the drawn lines are unchanged. |
| Search pin badge draws over an open popup | No. The pin label pane sits below the popup pane. | None. |
| Two Expand map buttons | Yes, by design in 2.59.0. | One control, on the map. |
| Offline panel has two scroll bars and no close button | Yes. | One scroll area. A Close button and Escape close the panel and return focus to its button. |
| "About these filters" appears twice in a row | Yes, in two places. Two separate notes each got their own disclosure. | Adjacent notes share one disclosure. |
| Sort note sits flush against the list edge | Yes, 0 px. | 16 px inset. |
| "Save stop" still reads "Save stop" after saving | Yes. | The list card reads "Saved" and opens saved stops. It updates when stops change. |
| My rig, Recently viewed lack `aria-expanded` | Not a defect. Both open modal dialogs. | `aria-haspopup="dialog"` added to My rig to match Recently viewed. |
| My rig checkbox change is dropped without Save | Not a defect. The dialog has an explicit Save. | None. |
| Search clear button is not reachable by Tab | Not a defect. It is the browser's own control. | None. |
| Rest-area layer described as Texas only | Yes, in About the data. The layer status text was already correct. | The note now states 587 locations from 13 state agencies and names the states. Counts come from `data/rest-areas/index.json`. |
| Rapid taps on phone search move the map | Yes. Choosing a match removes the list and scrolls the page, so a second quick tap landed on the map, zoomed it from 10 to 11 and left the pin 114 px off center. | The map ignores pointer input for 700 ms after a match is chosen or a search scrolls the page. |

## Not changed, by instruction or by scope
- Dispersed camping coverage, duplicate listings and rig fit in Trail-first discovery are planned in `docs/PLAN_2.60.0.md`.
- No listing id, source, fee class or type rule changed.

## Limits
- While the first connection check is pending (up to 5 s, at load, only when the browser reports offline), the app still treats itself as offline.
- If the connection drops after a wrong offline flag was overridden, the browser raises no event. The next check, at most 15 s later when a feature asks, corrects it. Until then requests fail through their normal error paths.
- A popup taller than the visible map cannot be made to fit. None was found at the sizes tested.
- Spanish and French strings for this release have no native review.

## Tests
- `tests/browser/map-usability.spec.js`: wrong offline flag versus a real outage, popup clearance at 1280 and 390 px with a real click on Close, one Expand map control, Offline panel, filter notes, sort note, Saved label, rapid double tap on a phone, rest-area note.
- `tests/browser/trail-areas.spec.js`: a click 6 px off a trail line opens that trail.

Version 2.59.2, service worker cache `kt-v111`.

## Independent review, round 1 (head 13b8482)
Codex reviewed the pull request and returned four findings. Each has a fix and a regression test. Each test was run against the reviewed source and failed there, then passed on the fix.

| Finding | Cause | Fix | Test |
| --- | --- | --- | --- |
| Rapid taps across map controls trigger Leaflet's double-tap zoom, even after the search guard expires | Leaflet counts any two quick taps inside the map box as a double tap, including taps on controls. `disableClickPropagation` does not stop this. | Double-tap zoom now ignores a pair when either tap landed on a control, popup or marker. Two taps on the map still zoom. | `quick taps on two map controls do not zoom the map, after the search guard has expired` |
| Active layers do not follow `kamptrail:connectivity` | Features listened only to the browser's `online` and `offline` events, so a layer drawn while a wrong offline flag was being checked kept its offline state, and later changes raised no event at all. | The event now carries `detail.offline` and fires whenever the app's judgment changes with no browser event. Rest areas, fire weather, environment layers, forecast, clearances, carrier coverage, route search, route elevation, permissions, offline maps and the identity loader listen to it. While the browser reports offline, the connection is rechecked every 15 s, so a drop after a wrong flag and a recovery after a real outage are both noticed. | `an open layer follows connectivity changes that raise no browser event, in both directions` |
| Automatic popup repositioning continues after manual movement, including delayed `spot-info.js` lookups | A drag during the opening slide was read as the end of that slide, and Leaflet's own pan stayed armed. | The popup is anchored when it opens. A drag, a zoom, or any move away from that anchor ends positioning for that popup and sets its `autoPan` off. | `after the visitor moves the map, a late lookup does not reposition the open popup`, `a drag that interrupts the opening slide also ends automatic popup positioning` |
| Invisible hit areas and cell rectangles take clicks meant for visible lines, including unnamed segments | Unnamed segments were drawn before the hit areas, and selecting a cell raised the cell above them. | Draw and raise order is now cell outlines, hit areas, unnamed segments, named lines. | `a visible unnamed segment wins the click over a named trail hit area and over a selected cell` |

## Independent review, round 2 (head 418c167)
Codex confirmed the four round 1 fixes and found one regression they introduced.

| Finding | Cause | Fix | Test |
| --- | --- | --- | --- |
| Reopening the same popup after a drag or zoom can leave its close button outside the map | Ending positioning set `popup.options.autoPan` to false for good. Leaflet reuses a marker's bound popup, so the next opening no longer panned into view. | The setting the popup opened with is captured at open and restored when the popup is removed. A popup created with panning off, such as the search pin, stays off. | `a reused popup pans into view again after an earlier opening was moved by hand`. It failed on 418c167 and passes on the fix. |

## CI time limit
The regression job limit rose from 35 to 50 minutes in `.github/workflows/test.yml`. Two of four runs on this branch were cancelled at 35 minutes with no failed test (360 and 369 browser cases passed). Per-test times in those runs were about 1.4 times the passing runs across unrelated specs, and local timing of the same tests on old and new code matched, so the cause is runner speed and a suite that has grown past the old estimate. No test was removed or shortened.

## Independent review, round 3
Codex approved head 933b384 and approved raising `jobs.release.timeout-minutes` from 35 to 50 in `publish-hostinger.yml`. That one-line change is 4213f2d. CI on 4213f2d passed: 849 Node tests, 25 Python tests, 398 browser cases (run 49453420607, 32.6 minutes), both catalogue jobs, lhci and live-guides.

## Live acceptance (2026-12-15)
- The owner approved the merge on 2026-12-15. PR #237 was squash-merged at 4213f2d as 23f94f879742e89172ca6da5d940134a8b1f6fe7.
- Publish run 49557861141 passed, gate and release. `https://kamptrail.com/release.json` shows `source_commit` 23f94f8. The live service worker cache is `kt-v111`.
- Runner: `scripts/acceptance/map-usability-live.cjs` with `KT_EXPECT_SHA` set to the merge commit, against https://kamptrail.com with the real USGS, Forest Service and BLM services. Output: `docs/acceptance/map-usability-2.59.2-live-2026-12-15.json`. Headless Chromium, service workers blocked. The check is a point-in-time check.
- Passed at desktop 1728x1000 and phone 390x844 with touch: version 2.59.2, search suggestion and pin at Gunnison, no sideways scroll, legend close, popup view restore, expanded map, Trail-first discovery with 7 agency trailhead markers, trailhead picker, cell campgrounds, clean close, no page errors.
- New checks for this release, both sizes: one Expand control, `KampTrailNet.offline()` false, the 13-state rest-area note, and the trail popup with its Close button inside the map.
- The runner changed after merge. The rest-area note sits in a closed disclosure, so the check reads text content. The popup position is read on drawn frames, because a single read taken straight after Playwright's trial click returned a position on the phone size that a per-frame sampler never saw drawn (4 runs).
- Not tested: Firefox, Safari, Vivaldi, a physical phone.
