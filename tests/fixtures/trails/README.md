# Hiking trail test inputs

The three campsite records identify catalogue pins for Upper Pines Campground, Wildwood Campground and Sand Flats Recreation Area Group Campsites. `synthetic.js` generates invented trail names, identifiers and line coordinates around those pins for offline tests. Test fixture sizes exercise empty radius results, changing campground and the 30-row display limit.

The per-campground metadata, query URLs and summary describe live source checks on December 7, 2026. Counts, timings and response hashes are historical observations. The app queries USGS when a visitor enables the hiking overlay. Run the [live browser check](../../../scripts/acceptance/hiking-live-browser.js) for current results.

The campground contexts used in the live check come from agency records:

- [Upper Pines in Yosemite National Park](https://www.nps.gov/yose/planyourvisit/pinescampgrounds.htm)
- [Wildwood in White Mountain National Forest](https://www.recreation.gov/camping/campgrounds/270967)
- [Sand Flats Recreation Area Group Campsites](https://www.blm.gov/visit/sand-flats-recreation-area-group-campsites), within the [area managed jointly by Grand County and BLM](https://www.blm.gov/visit/sand-flats-recreation-area)
