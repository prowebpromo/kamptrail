# Fold thin template pages

Follows the page text changes after 2.72.2. App code, cache name, listing ids, data files, saved plans and routing do not change, so the version stays 2.72.2.

## Hikes: 24 pages to 5

- `/hikes/zion.html`, `/hikes/moab.html` and `/hikes/gunnison.html` now hold a section for each trail. The 15 single-trail pages are gone. Between 2.6% and 9% of the words on those pages were unique.
- The five South Lake Tahoe guides are sections of the new `/hikes/south-lake-tahoe.html`. Every parking, fee, permit and season answer and every source moved with them.
- `/hikes/` lists the four region guides and all 20 trails.
- Each trail section keeps its own Plan a stay link.

## Water fill: 5 pages to 1

`/rv-water-fill/` holds the Arizona, Maryland, Minnesota and Tennessee lists. All 123 pins are on it.

## Redirects

`hosting.htaccess` sends each of the 24 retired addresses to its section with a 301. A query string on an old address is dropped, because Apache would otherwise add it after the `#`.

## Free camping

- Each listing shows who manages it and any stay limit, RV or permit detail, read from the listing's own record by exact id.
- Each state page says who manages its places and what the records say about RVs, permits and stay limits.
- 17 states (38 since 2.72.4) show camping rules read on the agency's own page on December 29, 2026 (`scripts/state-camping-rules.js`). Reread a source before changing its date.
- Records with an OpenStreetMap end date are temporary event camps and are left off the pages. Nevada had 104 of them, counted as free. They stayed in the index and on the map until 2.72.3 (`docs/RELEASE_2.72.3.md`).
- A name that suggests an RV park or mobile home park carries a caution. Its fee status does not change.

## Phones

The release build labels each table cell with its column and lets the text wrap under 600 px (`scripts/phone-tables.js`). Long cells were cut off before. This covers free camping, dump station, water, rest-area and hike tables.

## Check after publication

- `release.json` shows the merge commit.
- `/hikes/moab-windows.html`, `/hikes/vikingsholm.html` and `/rv-water-fill/arizona.html` each return 301 to the matching section, with and without a query string.
- `/hikes/`, `/hikes/south-lake-tahoe.html`, `/rv-water-fill/` and `/free-camping/nevada.html` load on a phone and a desktop.
- `sitemap.xml` lists none of the 24 retired addresses.

Live on 2026-12-29: release.json showed 230525dd. Retired addresses, with and without a query string, reached their sections. The sitemap lists none of them.
