# 2.71.1: search and offline maintenance

Version 2.71.1, service worker cache `kt-v145`. Built on 2.71.0. Five follow-ups found after 2.67.0. All five still occurred on 2.71.0. No listing or data file changes.

## What changes
1. Campsite details open in view (`focusCampsite` and `showMap` in `data-loader.js`, `openHistorical` in `app.js`). Choosing a campsite from search on a phone opened its details partly or wholly below the screen, because only city results scrolled the page. The map now comes into view first. It scrolls only when part of the map is off screen. This applies to every way of opening a listing: search, the campsite list, saved stops, shared links, route results and historical records. On a screen shorter than the map, the top of the map is shown.
2. Dotted states after a comma (`plainState` in `data-quality.js`). `Albany, N.Y.` is now `Albany, NY`. `New Port Richey, N.Y.` opened Florida and `Mountain View, N.V.` opened California, because the single letters matched parts of the cities' other names. Only two single letters after the last comma that form a state code, or DC, are joined. City aliases and names with initials are untouched.
3. "RV" before a state code. `RV LA` found nothing while `R.V. LA` and `RV, LA` found 37. All of them now give the same matches. The exception is for "RV" only. Other short first words ("El", "La", "Mt") begin place names, so a two-letter code still needs two words before it.
4. Two open tabs (`saveResponse` in `data-loader.js`). A tab opened before a data update could save its older name list over the newer one, and offline lookup then said that listing history was unavailable. Two rules now apply in every tab. A file made for one listing history is saved only beside that history. A request made earlier never replaces a copy requested later; the request time is kept with the saved copy. Tabs take turns with a browser lock where the browser has one.
5. Replaced name-list requests (`loadSearchIndex` in `data-loader.js`). When the replacement failed, the first caller could receive the older list already in memory. It now fails with its replacement. The generation check is unchanged.

## Clarification of the 2.67.0 notes
The 2.67.0 notes say that "R.V.", "R V" and "RV" give the same matches. That holds for searches with a state, with a comma since 2.67.0 and without one since this release. Without a state the text is matched as typed: `RV` and `R.V.` still give different lists.

## Limits
- A dotted state without a comma (`Albany N.Y.`) is still read as part of the name.
- If a visit saves a newer listing history but never loads the name list, the older saved list is refused offline, as before.
- On a browser without the lock, two tabs that save at the same instant can still cross.
- Phone checks used emulated phones, not a physical one.
- Spanish and French strings for this release have no native review.
