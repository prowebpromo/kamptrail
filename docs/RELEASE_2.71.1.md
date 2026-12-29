# 2.71.1: search and offline maintenance

Version 2.71.1, service worker cache `kt-v145`. Built on 2.71.0. Five follow-ups found after 2.67.0. All five still occurred on 2.71.0. No listing or data file changes.

## What changes
1. Campsite details open in view (`focusCampsite` and `showMap` in `data-loader.js`, `openHistorical` in `app.js`). Choosing a campsite from search on a phone opened its details partly or wholly below the screen, because only city results scrolled the page. The map now comes into view first. It scrolls only when part of the map is off screen. This applies to every way of opening a listing: search, the campsite list, saved stops, shared links, route results and historical records. On a screen shorter than the map, the top of the map is shown.
2. Dotted states after a comma (`plainState` in `data-quality.js`). `Albany, N.Y.` is now `Albany, NY`. `New Port Richey, N.Y.` opened Florida and `Mountain View, N.V.` opened California, because the single letters matched parts of the cities' other names. Only two single letters after the last comma that form a state code, or DC, are joined. City aliases and names with initials are untouched.
3. "RV" before a state code. `RV LA` found nothing while `R.V. LA` and `RV, LA` found 37. All of them now give the same matches. The exception is for "RV" only. Other short first words ("El", "La", "Mt") begin place names, so a two-letter code still needs two words before it.
4. Two open tabs (`saveResponse` in `data-loader.js`, `keepsSet` in `service-worker.js`). A tab opened before a data update could save its older files over the newer ones, and offline lookup then said that listing history was unavailable. The saved catalogue files are now one set: the listing history, the metadata and name files made for it, and the listing files whose hashes the metadata names.
   - A file is saved only when it belongs to the saved set. Belonging counts before age.
   - Between two copies that belong equally, the one requested later stays. The time is taken when the file itself is requested and is kept with the copy. A repeat visit gives the saved history the new time, so a delayed answer from before that visit cannot replace it.
   - An offline page that reads both history and metadata from the saved copies uses one pair (`readSavedPair`), also when another tab switches it meanwhile. A history from the network is never exchanged for a saved one.
   - A withdrawal that the site confirmed stays in force. A new history is saved under its own name as soon as it arrives. While the earlier pair is used offline, listings that the later history withdrew are historical there too (`withLaterWithdrawals`).
   - The saved metadata decides which listing history is in use. A new history waits for its metadata. It is then saved first under its own name (`withdrawn.<hash>.json`), where it changes nothing. Saving the metadata is the single step that switches to the new pair. `withdrawn.json` is updated after that, for earlier versions. A failure or an interruption at any step leaves one complete pair (`replacePair` and `savedHistory`).
   - Copies saved by earlier versions have only `withdrawn.json`. They are read as before.
   - A saved name list or merge file made for another history counts as not saved. It no longer makes the listing history look unavailable.
   - The page loader is the only writer of the set. The service worker passes its requests through. A plain request, for example from a page of an earlier version, can add a missing file or replace one that does not belong. It cannot break the set.
   - Tabs take turns with a browser lock where the browser has one.
5. Replaced name-list requests (`loadSearchIndex` in `data-loader.js`). When the replacement failed, the first caller could receive the older list already in memory. It now fails with its replacement. The generation check is unchanged.

## Clarification of the 2.67.0 notes
The 2.67.0 notes say that "R.V.", "R V" and "RV" give the same matches. That holds for searches with a state, with a comma since 2.67.0 and without one since this release. Without a state the text is matched as typed: `RV` and `R.V.` still give different lists.

## First review (Codex, head 92459309, verdict HOLD) and what changed
- P1. A newer name list that fit the saved history was refused because an older tab had requested its own list later. The request time was also taken too early, before the wait for the listing history. Both are fixed. Belonging now comes first.
- P2. The service worker saved an older `index.json` before the page refused it. This is also in 2.71.0. The loader now owns these files, and the worker checks plain requests.
- Found while checking other orders: a visit that ended between a new listing history and its metadata broke the earlier saved set, and a listing file could replace the one the metadata names. Both are fixed. Both are also in 2.71.0.

## Second review (Codex, head 6926ed22, verdict HOLD) and what changed
- Both first findings are closed.
- P1. The history and its metadata were two writes. When storage was full, or the page was reset between them, the saved set had the new history and the old metadata, and offline use said that listing history was unavailable. This is also in 2.71.0. The switch is now one write, as described in item 4.
- Found while failing every write step: when the metadata was new but the saved merge file (`identity-hosts.json`) or name list was still the earlier one, offline use also said that listing history was unavailable. Both are also in 2.71.0. Both are fixed.

## Third review (Codex, head eaa9aa26, verdict HOLD) and what changed
- The paired-write finding is closed.
- P1. A delayed answer from an older tab could replace a catalogue that had been visited again later. The repeat visit renewed the time on `withdrawn.json`, but the age was read from the copy under its own name. Both copies now take the new time, and the later of the two counts. 2.71.0 has the same result for another reason.
- P2. An offline page that read the history, and then the metadata after another tab had switched both, said that listing history was unavailable. This is also in 2.71.0. It now reads the saved pair again. Metadata from the network that does not fit the history is still refused.
- Found while testing orders in combination: metadata requested earlier could replace later metadata when two publications share a new history, and an offline page whose listing file was replaced before it was read showed no listings. In the second case the page starts again once from the current copies, if it shows no listings yet.

## Fourth review (Codex, head a7f85dd7, verdict HOLD) and what changed
- The two findings of the third review are closed.
- P1. When a new history arrived and its metadata failed, the page went back to the earlier saved pair, and a withdrawn campsite was active again. This was new in a7f85dd7. The page now fails closed, as 2.71.0 does. The same withdrawal also stayed unknown to a later offline visit. That was new in this release (2.71.0 shows no listings there). The later history now counts in offline visits as well.
- P2. When the write that renews the time on one copy of the history failed, the other copy was not renewed. Both are now tried on their own.

## The rules for saved catalogue files, and what enforces them (`data-loader.js` unless named)
1. A confirmed withdrawal never becomes active through older saved data: `useHistory`, `withLaterWithdrawals`, `stageHistory`.
2. A compatible saved pair survives an interrupted replacement: `replacePair`, one switching write.
3. An older request never displaces a later saved compatible publication: `historyTime`, `isOlder`, `belongsToSet`, `saveIndex`.
4. A failed write never invalidates a usable publication: `replacePair`, `renewHistory`, `stageHistory`.
5. Files of different publications are never combined and shown as verified: `checkHistoryBinding`, the listing file hash in `decodeDataset`, and `keepsSet` in `service-worker.js`. Rule 1 only removes listings.
6. Offline recovery is bounded: `readSavedPair` tries three times, and `loadState` starts again once per page.
7. A replaced caller gets the result of its replacement, a rejection included: `loadSearchIndex`.
8. A history from the network is never exchanged for an older saved one: `historyFromSaved` in `loadIndex` and `loadState`.

Readers: `fetchJSON`, `savedHistory`, `readSavedPair`, `withLaterWithdrawals`, and `visitedData` in the worker. Writers: `saveResponse` and the functions it calls, `cacheStayEvidence` (hike and destination files only), and `visitedData` through `keepsSet`. No other script reads or writes these files (`offline-maps.js` only lists their names).

## Remaining issues
Blockers: none known.

Follow-up, not in this release:
- Without browser locks, several tabs that save at the same moment can still cross, above all when writes also fail.
- If both copies of the history fail to renew on a repeat visit, a delayed older answer can still replace the catalogue. This is the same in 2.71.0.
- If storage is full, a new withdrawal cannot be saved. The page that received it still applies it. A later offline visit does not know it. This is the same in 2.71.0.
- The limits for 2.71.0 tabs below.

## Limits
- If saving `withdrawn.json` fails after the switch, a tab of 2.71.0 finds no usable history offline until the next complete visit. Version 2.71.1 is not affected. Codex accepted this as a disclosed limit.
- An open page keeps the publication it loaded. Offline, it does not use name lists or listing files that another tab saved for a newer one until the page is loaded again.
- The saved listing history takes about 0.7 MB more, because it is kept under two names after a data update. It takes 0.7 MB more again while a newer history waits for its metadata.
- A dotted state without a comma (`Albany N.Y.`) is still read as part of the name.
- If a visit saves a newer listing history and its metadata but never loads the name list, the older saved list is refused offline, as before. In the same way, saved listing files of states not visited since a data update are refused offline.
- A tab still running an earlier version keeps that version's saving rules until it is reloaded. The same is true of an earlier service worker until the update takes over.
- On a browser without the lock, two tabs that save at the same instant can still cross.
- Phone checks used emulated phones, not a physical one.
- Spanish and French strings for this release have no native review.
