# 2.72.6 • Read dump station reviews made in the finder's field editor

Cache kt-v152. Routing, saved data, listing ids and service data files do not change in this release.

## Change

The Boondock or Bust finder's field editor (v2.1) keeps the import's source label and snapshot date on a record it corrects. `scripts/build-dump-reviews.js` read only records labeled as editorial reviews, so it skipped reviews entered that way.

It now also reads a WhimTrav record when both hold:

- its source link is https and no longer points at whimtrav.com
- its notes end with the date the source page was read, such as "Read 2026-12-29."

The review date is the later of that read date and the snapshot. Matching is unchanged: a review attaches by OpenStreetMap id or by the exact same node point, never by name or nearness.

Two comments that named the wrong release for the event-camp work now name 2.72.3.

## Data

On December 29, 2026 reviews for Kansas, Oklahoma, Pennsylvania and Texas were entered in the finder (feed revision 179). They record what the station's operator says. Nobody visited. A simulated import from the entered values attached 85 of them (KS 13, OK 12, PA 34, TX 26) and the corrected Le Sueur County, Minnesota entry. It did not run on the full live feed, which the build container cannot reach.

`dump-reviews.json` is not rebuilt here. The scheduled refresh on Sunday at 03:00 UTC, or a manual run of that workflow, brings the reviews in.

## Check after publication

- `release.json` shows the merge commit.
- After the next refresh, `dump-reviews.json` has a feed revision of 179 or higher, and the Kansas, Oklahoma, Pennsylvania and Texas dump station pages show reviewed stations.
- The Le Sueur County entry reads campground users only.

## Live check

December 30, 2026, after the refresh in PR #330: Kansas showed 13 reviewed stations, Oklahoma 12, Pennsylvania 34 and Texas 26. The Le Sueur County entry read campground users only.

December 31, 2026, after PR #339: the live `dump-reviews.json` held 875 reviews at feed revision 209. The Kansas page showed 33 of 68 stations reviewed and Texas 27 of 173.
