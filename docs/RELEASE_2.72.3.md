# 2.72.3 • Event camps leave the map

Built on `feat/fold-thin-pages` (PR 312), which is built on PR 311. Cache kt-v149. Routing, saved data and fee status do not change.

## The problem

122 published listings in Nevada were theme camps in Black Rock City, the Burning Man event city. They showed on the map and in search, 106 of them as free camping. The event was over.

## What changes

The map and search no longer show them. No other listing is added, removed or changed. The catalogue goes from 33,582 to 33,460 listings.

| Why it leaves | Listings |
|---|---|
| Its own end date had passed when OpenStreetMap was read on December 27, 2026 | 116 |
| Its end date is September 7, 2027, and its own record says no tents, no RVs and no cabins | 4 |
| No date. Reviewed by id and name: Palinka Lounge and VICE: Vietnamese Iced Coffee Experience | 2 |

The two undated camps stand inside the same event city, and Burning Man's own sites list both names: [Palinka Lounge](https://directory.burningman.org/camps/1106/) and [VICE](https://playaevents.burningman.org/2017/playa_event/23417/).

Every state was checked. No record outside Black Rock City has an end date. The full list is in `docs/audit/2.72.3-event-camps.csv`.

## Saved stops and shared links

All 122 ids are in `withdrawn.json` and still resolve. A saved stop or shared link opens the historical notice, which gives the end date from the source. The date is a new optional field, `source_end_date`. Pages from older releases ignore it and show their general notice.

## The rule

`temporaryPlace` in `data-quality.js`. It reads only the OpenStreetMap element's own record.

- An end date counts as passed when it is before the day the source was read. No clock is used, so a build and every browser agree.
- A real campground with a later closing date stays until that date passes.
- The weekly refresh applies the same rule and archives newly ended places by itself.
- When two records merge, the absorbed one no longer lends its end date to the one that stays. No published record had this fault.

## Limits

- An archived id does not come back by itself. If OpenStreetMap editors reuse the same element for a later event, it stays archived.
- A new event camp with no end date is not recognized.

## Live check, December 29, 2026

`release.json` showed 77a5effc, version 2.72.3 and cache kt-v149. The live catalogue had 33,460 listings, the Nevada page showed 59 free, and a retired camp link showed its end date. Phone width and the search index were checked on a local build with the same shell digest, not on the live site.
