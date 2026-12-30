# 2.71.0: reviewed links from a retired listing to the current one

Version 2.71.0, service worker cache `kt-v144`. Built on 2.70.0. Issue #298. Approved by Chuck on December 27, 2026: verified replacement links only, and saved listings are never changed automatically.

## What changes
- A historical listing with a reviewed replacement shows "Listed now as: (name)" and a button, "This place now has a current listing". The button opens the current listing.
- 13 historical listings get the button. All others look the same as before.
- The saved stop, its id, name, notes and dates stay as they are. The retired id still opens the historical record.
- No listing is added, removed or renamed. The campsite index and the history file are untouched.

## What counts as verified
All of these, read from the OpenStreetMap edit history on December 27, 2026:
1. One edit (changeset) took the campground tag off the old record, or deleted it, and created the new record as a campground.
2. Both records have the same name.
3. No website, phone, operator, reference, Wikidata or house number tag differs between them.

A similar name or a short distance is never enough. This shows that the mapper moved one campground to a new record. It does not show that the campground is open.

28 candidates were checked. 13 passed and 15 did not. Each one, with the reason, is in `docs/audit/2.71.0-replacements.csv`.

## The list
`data/campsites/replacements.json` holds one row per link: `old_id`, `new_id`, `verified_by`, `verified_at`, `source_note`, `source_url`. It is edited by hand. No script or weekly refresh adds a row.

`identity-merges.json` stays the ledger for two listings that are live at the same time. A retired id cannot use it, because a retired id never becomes active again. The release check stops if the two files disagree.

`scripts/check-replacements.js` runs in the release build. It refuses an old id that is not historical, a new id that does not exist, a second replacement for one id, a self link, a loop and a chain.

If a replacement later retires, its link disappears and the weekly refresh is not stopped. To link again, a reviewer changes the row to the newest listing.

## Reviews
Camper reviews are stored under the old id and do not move. The live site had no published reviews on December 27, 2026, so there is nothing to show from a prior listing yet.

Decision recorded December 30, 2026 for #298. Keep each review and its photos on the listing ID where the camper submitted them. A verified replacement link helps visitors find the current listing. It does not transfer reviews, ratings or photos. The regression test in `tests/community.test.js` checks that the original author can still edit the review, that it stays readable on the retired ID and that it does not appear on the replacement.

## Limits
- The link needs the replacement list and the current listing. If either cannot load, the record shows no button.
- The page keeps the old id in its address after the button is used. A reload opens the historical record again.
