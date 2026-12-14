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
