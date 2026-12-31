# 2.73.0 • Lake George and Whiteface arrival pilot

Cache kt-v153. Three opted-in records display campground directions in their existing popup. No imported coordinates, aliases, routing, fit classifications, analytics or storage formats change. Existing consent-gated marker_viewed still measures campsite popup views. No additional dimensions or place identifiers go to GA4.

Operator pages reviewed online December 29, 2026. No road test.

- [Lake George Battleground](https://dec.ny.gov/places/lake-george-battleground-campground), osm:relation:8428259, Exit 21.
- [Hearthstone Point](https://dec.ny.gov/places/hearthstone-point-campground-and-day-use-area), osm:way:429545489, Exit 22.
- [Lake Placid / Whiteface Mtn. KOA Holiday](https://koa.com/campgrounds/lake-placid/), osm:way:1144361693. Listing address 5591 NY-86, Wilmington. Check the reservation for Riverside versus Mountainside. The 45 ft published maximum is for RV sites. It is not an approach or travel-combination limit.

No exact record in the current NY snapshot for Lake George Camping Village. Do not attach its length-dependent exits to another campground. Refresh directions against operator pages before the next camping season and remove disputed notes pending confirmation.

## Live acceptance, December 29, 2026

PR #321 head ceb5490f394e0a67bf91a866215db7ea6861e38c passed CI after a browser rerun. Hostinger run 52657531035 passed all four browser groups and regression. Live release.json matched 2ca41d563d3bdebf559945373e4e44caf0ee06b0, kt-v153, shell 757b45ee0bf1.

Chrome Incognito at 1920 × 897 and 390 × 844 opened all three shared links with the correct operator links. Adirondack Park had no directions panel. The returning 2.72.6 session retained one saved KOA stop, 58 ft travel length and 46 ft site length. GA4 Realtime showed kt_marker_viewed in KampTrail Beta Funnel. This event measures marker views, not directions clicks.

Partial pass. Opening KOA at 46 ft warned and opening at 45 ft did not. An already-open popup kept the previous fit text after a filter change until reopened. Reproduce by entering 45 ft with undocumented lengths included, opening KOA, then clearing the length with a saved 46 ft rig. Verify the warning returns without closing the popup. The operator note does not populate the structured length filter.

## Follow-up, December 31, 2026

2.73.1 (PR #323) fixed the open popup that kept old fit text, with a browser regression test. The live site was not retested for that one case, because it means changing a saved rig in the owner's browser.

The live site served a177a009, version 2.74.2 and cache kt-v158. Checked in desktop Chrome, in page frames 390 and 1280 pixels wide. No physical phone was used. The KOA popup opened at both widths and showed its arrival directions.
