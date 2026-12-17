# 2.62.1 usability work order

Opened 2026-12-17 from Codex's review of Gemini's independent audit. Separate from #254 (2.62.0). Reproduce each item before changing anything. No default changes without a reproduction.

## Verified in code before starting (2.62.0 branch, 2026-12-17)
- Unknown listings are off by default. `filters.js` defaults set `rigIncludeUnknown:false`. A saved value is read only when it is exactly `true`. A new rig profile (`rig-profile.js` `create`) sets `includeUnknownLength:false`. Trail-first copies the profile or filter value and turns unknowns on only from "Include them, labeled". Gemini's claim that unknowns are on by default conflicts with all three. Item 1 starts by reproducing the screen Gemini saw.

## Items

| # | Item | Reproduction | Done when |
|---|---|---|---|
| 1 | Separate documented matches, incomplete evidence and other-equipment alternatives on every rig surface (Filters list, map list, card, Trail-first). Unknown listings never add to the documented match count. | Fresh context and saved-profile context, 35 ft fifth wheel, Gunnison and Moab. Record each count shown and the listings behind it. Reproduce Gemini's "unknowns on by default" screen first. | Three labelled groups. The match count equals the engine's `fits` and `caveat` count, never including unknown or other-equipment. Browser test per surface at 1280x937 and 390x844. |
| 2 | Popup overlap. | 1280x937, hiking trails on, open Sun Outdoors Arches Gateway. Screenshot the popup and every control it touches. | No overlap at 1280x937, 960 and 390. Regression test with the same listing and layers. |
| 3 | Autocomplete. | A fresh browser context, typing while the app is still loading, and a context with saved preferences and a saved trip. Record suggestions, focus and keyboard behavior. | Suggestions appear or a clear loading state shows in all three. Tests for each. |
| 4 | Trip planner discoverability. | A first-visit context with no saved state. Can the planner be found from the home and map screens without prior knowledge? Record the path and time. | A first-time visitor reaches the planner in one visible step. A browser test follows that path. |
| 5 | Rig measurement display. | Profiles at 22 ft (6,706 mm), 35 ft, 9.144 m. Find every place that shows a length with spurious decimals. | Displayed values round to 0.1 ft or 0.01 m (or whole feet where the label says so). Stored millimetres and every fit calculation unchanged, checked against the existing exact-length tests. |
| 6 | Map crowding with hiking trails and Trail-first discovery on together. | Moab and Gunnison at zoom 11 to 14, desktop and phone. Count overlapping labels, markers and controls. Screenshot each. | A short finding with screenshots and a proposed change, then a separate approved fix. |

## Not in scope
Destination rules, drive times and ledger entries (2.62.0, #254). Hiking discovery (2.63.0).
