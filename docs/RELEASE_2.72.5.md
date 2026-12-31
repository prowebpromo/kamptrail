# 2.72.5 • Maryland wetlands off the water fill list

Cache kt-v151. Routing, saved data, listing ids and service data files do not change.

## Change

`/rv-water-fill/` listed ten named Maryland points that appear to be natural wetlands. They are now left out of the list and of the counts.

- Four sit 4 to 18 meters from wetlands in Table 1 of https://doi.org/10.3389/fenvs.2020.593942, read December 29, 2026: North Dogbone, Dark Bay, Dank Bay and one of the two points named "Tiger ?".
- Six are inferred from similar names, nearby positions and edits in the same months of 2017: Bubbly Bay, Flux Natural, Grassy Bay, Greg Natural, Julianna's Bay and the other "Tiger ?".
- The other 16 Maryland points have no name, so Maryland falls under the 8-name minimum. A note at `#maryland` says why the list is gone, and the old Maryland address still lands there.
- The map keeps all ten points. Each now carries a caution in English, Spanish and French.

The ids are in `WETLANDS` in `services.js`. The source record is wrong in OpenStreetMap and was not edited.

## Check after publication

- `release.json` shows the merge commit.
- `/rv-water-fill/maryland.html` reaches the note at `/rv-water-fill/#maryland`.
- The page counts two states and names none of the ten points.

## Live check

December 29, 2026: `release.json` showed b62cccbc. The water page listed two states and the old Maryland address reached the note. Phone width was checked on a local build with the same shell digest (e070bc62eb68), not on the live site.

Read again December 31, 2026: the page counts two states (Minnesota and Tennessee), explains why Maryland has no list and names none of the ten points.
