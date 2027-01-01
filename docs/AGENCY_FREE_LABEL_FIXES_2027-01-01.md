# Agency free labels corrected, January 1, 2027

KampTrail showed nine campgrounds as free because the agency data feed says so. Each place's own agency page, read once on January 1, 2027, states a charge. All nine now show an unknown fee with a conflict flag. No price is shown, because the two agency sources disagree.

| Listing | Agency page says | Page last updated |
|---|---|---|
| Mosquito Flat Reservoir, ID (usfs:76034) | $10 per night | July 1, 2026 |
| Morse Creek, ID (usfs:76036) | $5 per night, "fees updated" 12/09/26 | July 1, 2026 |
| Big Creek, ID (usfs:76038) | $5 per night | July 1, 2026 |
| Big Bayhorse, ID (usfs:76030) | $5 per night, and also "No fees are required" | July 1, 2026 |
| Golden Lake, MI (usfs:12306) | $16 per night | May 5, 2026 |
| Sparrow Rapids, MI (usfs:12320) | $16 per night | May 5, 2026 |
| Hazlett Hollow, AZ (usfs:67171) | $10 per night, and also "No fee" | April 29, 2025 |
| Mills Canyon Rim, NM (usfs:64058) | $10 per night | October 19, 2026 |
| Yellowbottom, OR (blm-facility:274721) | "Standard fees apply", and also "No Fees" | Not stated |

The page for Little Bayhorse, ID did not load (404), so usfs:77354 is unchanged.

- Forest Service pages are kept in `scripts/fixtures/usfs_fee_overrides.json`. BLM pages are kept in the new `scripts/fixtures/blm_fee_overrides.json`, which can only remove a free label. The weekly refresh applies both.
- The saved data was corrected with the importers' own code. Exactly nine listings change in the search index. No listing id changes.

## Random check of the remaining free labels
The first eight were reported as suspect. To see how common the error is, 50 of the other 695 Forest Service records marked free were drawn at random (seed 20270101) and their own pages were read once on January 1, 2027.

| Result | Pages |
|---|---|
| Page says free | 39 |
| Page gives no fee information | 5 |
| Page states a charge (Mills Canyon Rim) | 1 |
| Page not found at the address tried | 5 |

One of the 45 pages read states a charge. The sample is small, so the true share could be well above or below that. 694 other records still rest on the feed's wording.
