# 2.67.0: beta tester feedback. Same-named campgrounds, saved stops on the map, saved trailheads

Three requests from the beta tester's email of 2026-12-24. Version 2.67.0, service worker cache `kt-v139`.

No listing, fee, access or identity data changes. The search index is not rebuilt. One new published data file is added (`data/campsites/site-states.json`).

## What changes for a camper

### 1. Campgrounds that share a name can be told apart
- Every campsite match in search shows its state and the straight-line miles to the nearest city in the city list (GeoNames cities of 5,000 or more people). Example: `South Fork Campground · Campsite · WY, 36 mi from Sheridan`. This applies to suggestions while typing and to the list after Search.
- A name can be searched with a state: `south fork campground, wy`, `South Fork Campground, Wyoming`, `south fork campground wy`. A comma always marks the state. Without a comma, a full state name at the end counts, and a bare two-letter code counts only after two or more other words, because "or", "in", "me" and "ok" are also words in campground names.
- One listing with the typed name in the typed state opens directly on Search.
- Typing a name with a state, where no city has that name, loads the national name list without a press. Before, the box said "No city or state matches yet" until Search was pressed. A city with its state (`Albany, NY`) still loads nothing extra.
- A listing named exactly as typed is listed before names that only contain the text.
- When more names match than the list shows, the list says so: "Showing 8 of 17 campsite names." The hint names the fix: add a state.

### 2. Saved stops show on the map
- Each saved stop has a heart on the map. It shows at every zoom, in every region, whatever the filters, and after a reload.
- The heart sits up and to the right of the point. Only the heart shape takes clicks, so the listing's own marker and a trailhead's TH marker stay selectable.
- Selecting the heart (mouse, touch, Enter or Space) opens the stop, the same as "View on map" in Saved stops.
- An open listing popup now reads "Saved" once its listing is saved, as the listing cards already did.

### 3. Trailheads can be saved
- The TH marker popup in Trail-first discovery has "Save trailhead" under "Find camps here".
- A saved trailhead is a map point: id `spot:<lat>,<lng>`, type `spot`, name "Trailhead: <agency's name>", with `trailhead`, `trailhead_name` and `trailhead_agency` kept beside it. It uses the existing saved-spot path, so GPX export, the JSON backup, routes and the permission lookup work unchanged.
- Reopened from Saved stops or its heart, it reads "Saved trailhead, listed by <agency>. Confirm parking, access and closures with the land manager." Nothing about parking, access or permission is added.

## How the state is known
A listing's state files are download boxes. A listing near a border sits in two or three of them, and 65 single-file listings sit outside the state whose file holds them (a Recreation.gov record for Lake Alpine, California is filed under Nevada). So the state file is not the state.

- `scripts/build-site-states.js` reads each listing's state from the Census state boundaries in `data/reference/us-state-boundaries`, the same boundaries the state pages use.
- It writes only the exceptions: listings whose state differs from the state of their nearest city, under every id the listing was published under. The browser repeats the nearest-city step and applies the exceptions. The file is 87 KB (24 KB compressed) in place of a state for all 34,668 listings.
- The nearest-city comparison uses only `+ - * /`, which every engine computes identically. `Math.cos` is not required to. Build and browser therefore choose the same city. An exact tie keeps the first city in the list.
- Measured on the 2.66.8 catalogue: 34,668 listings. Nearest city gives the wrong state for 2,692. 1,052 lie outside every state boundary (mostly Canadian listings inside a border state's download box) and show no state, only the nearest city with that city's state. 4,017 ids are listed as exceptions.
- The file carries the hash of the index's own source file hashes (`catalogue`). Once the browser has the index, a state file for another catalogue is dropped. Results then show the nearest city with its own state and claim no state for the listing. The same happens when the file cannot load. A name searched with a state then falls back to the listing's state files.
- `npm run build` and `npm run build:search` rebuild the file right after the index, so every release ships a file built from the index it ships. The data-refresh workflows call `build-search-index.js` directly and do not rebuild it. Until the next release build the committed copy can describe an older catalogue, which the hash check handles as above.

## Limits
- Miles are straight-line to the nearest city of 5,000 or more people. In remote country that city can be far away (median 18 miles, 1 in 10 over 52 miles).
- Two listings can still share a name, a state and a nearest city. On this catalogue South Fork Campground in Utah has an OpenStreetMap listing and a Forest Service listing about 250 m apart, and Idaho has a similar pair. Those are identity-ledger candidates. This release merges nothing.
- A saved trailhead keeps the point and name the agency published on the day it was saved. It is not refreshed.
- Spanish and French strings for this release have no native review.

## Files
- `data-quality.js`: `nearestPlace`, `validSiteStates`, `siteStateResolver`, `stateQualifier`.
- `scripts/build-site-states.js` (new), `data/campsites/site-states.json` (new), `scripts/build-release.js`, `package.json`, `service-worker.js` (validated visited-data rule).
- `app.js`: labels, state-qualified search, ordering, the count line, background load of the name list.
- `trip-planner.js`: saved-stop hearts, popup "Saved" state, saved-trailhead wording.
- `trail-areas.js`, `trail-areas.css`: "Save trailhead".
- `locale-es.js`, `locale-fr.js`, `updates.html`.

## Tests
- `tests/site-states.test.js` (new, 6 tests): state parsing, the nearest-city arithmetic and tie rule, the exception build on fixtures (wrong state file, border listing, member id, outside every boundary), refusal of malformed files, the committed file equal to a fresh build, and the release wiring.
- `tests/browser/map-usability.spec.js`, five tests titled "2.67.0": labels with state and city agree with the published state file, a name with a state lists while typing from an Albany view and opens on Search in three spellings, results without the state file, a state file for another catalogue, and the heart (appears on save, popup reads Saved, listing marker not covered, present zoomed out and after reload, opens by click and by Enter, gone after removal).
- `tests/browser/trail-areas.spec.js`: "2.67.0: a listed trailhead can be saved as a stop, shows a heart, and reopens with its agency and no campsite wording".
- `tests/browser/tahoe-rendered.spec.js`: the campsite choice is matched by name and the "· Campsite" marker, since the label now continues with the place.
