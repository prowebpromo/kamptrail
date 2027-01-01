# 2.76.0 • Free dump stations and drinkable RV water

Cache kt-v161. Built on 2.75.0.

## What changes
- `?mode=free-dump-stations` lists dump stations whose own record says free, closest first, and maps them.
- `?mode=rv-water` does the same for RV tank-fill points tagged as drinking water.
- Both open from the dump-station view, the state list pages and the tools page. No new indexed pages.
- The tools page links to the Boondock or Bust truck stop shower finder.

## What counts as free
- A reviewed price decides. It must say free with no condition.
- Without a reviewed price, the station needs its own OpenStreetMap `fee=no` tag. A campground's `fee=no` describes the campground, so it does not count.
- An unknown fee is never shown as free. Camper-only, restricted, closed (other than for the season), boat and conditional records are left out. A reviewed station whose source does not state public access is left out too.
- Each row says whether a published source or only the map tag supports it.

## What counts as drinkable water
- `amenity=water_point` with `drinking_water=yes`, open or with no access tag. Bottle refills, drinking fountains, boat water points, wells, stock tanks and rinse taps are left out.

## Result with the saved data
- 93 free dump stations. 6 rest on a published source and 87 on the map tag alone.
- 120 water points. None has been tested or confirmed with an operator.

## How it is built
`scripts/build-finders.js` writes `data/services/finders.json` when a release is packaged. The list is never committed, so it cannot drift from the services data or the reviews.

## Limits
- RV size limits are not verified. Distances are straight lines.
- OpenStreetMap coverage is incomplete, so an empty area does not mean there is none.
