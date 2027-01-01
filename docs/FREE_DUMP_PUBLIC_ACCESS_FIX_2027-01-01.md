# Free dump stations: public access first (January 1, 2027)

Reported by the owner. `scripts/build-finders.js` accepted a reviewed free price before it checked who may use the station. Two stations were listed as confirmed free although their source does not say a visitor may use them:

| Station | Record | Source read | Access |
|---|---|---|---|
| Cedar Pass Campground, Badlands, SD | osm:node:12945157901 | December 25, 2026 | Unknown |
| Potwisha Campground, Sequoia, CA | osm:node:11777688764 | December 25, 2026 | Unknown |

The access check now runs before the price check. A reviewed station is listed only when its review says access is public. Unreviewed stations with an OpenStreetMap `fee=no` tag keep their "Not confirmed with the operator" label.

Result: 93 free dump stations become 91. Four rest on a published source and 87 on the map tag. The 120 water points do not change. These counts replace the ones in `RELEASE_2.76.0.md`.

The list is built when a release is packaged, so this needs no version or cache bump.
