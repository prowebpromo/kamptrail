# Zion intake review · 2026-12-19

**Hold all promotion.** The companion [input](zion.json) is research only for the [region intake](../region-candidates.md). No published arrival, season, rig suitability or routing authorization follows from this draft. An agency location, parking lot, trail and road segment have different scopes.

Run from the repository root with Node 24.

```sh
node scripts/stage-region-candidates.js < docs/hikes/candidates/zion.json
node --test tests/region-candidates.test.js
```

## Candidate origins

The UT facility export at 933f344 was retrieved 2026-11-29. Coordinates in the intake are latitude first, copied from those facility records only. RIDB site generation 46ac1c9ae8f9d06d has no independent retrieval date in its header. Reconcile active individual sites against current operator inventory before publishing counts.

| Candidate | Facility | RV | Travel trailer | Fifth wheel | Triage only |
|---|---|---:|---:|---:|---|
| Watchman | [232445](https://www.recreation.gov/camping/campgrounds/232445) | 93 / 76 | 161 / 76 | 93 / 76 | Year-round facility. C/D and F restrictions exclude combinations at or above 19 ft. E group sites are tent-only. |
| South | [272266](https://www.recreation.gov/camping/campgrounds/272266) | 104 / 85 | 104 / 82 | 104 / 83 | No hookups. [NPS winter closure](https://www.nps.gov/zion/planyourvisit/south-campground.htm) varies annually. Recreation.gov and NPS describe different March boundaries. Require explicit operating dates. |

First number counts positive named equipment lengths, weighted by class multiplicity. Second counts the subset with at least 35 ft, flags equal to zero and no shorter positive vehicle or driveway limit. These overlap across equipment. Unknown secondary measurements, loop rules, road eligibility and availability remain unresolved. Do not use as bookable counts. South's OSM way 524270563 is about 246 m from the facility point. Neither establishes a legal driveway. Check both camps independently.

## Candidate destinations

[Fall/winter NPS guide](https://www.nps.gov/zion/planyourvisit/upload/26-27-FallWinter-InfoGuide-alt.pdf) lists round trips. Shared visitor center identity is provisional. Validate each pedestrian path separately from each road endpoint.

| Hike | Miles round trip | Candidate arrival | Required behavior before promotion |
|---|---:|---|---|
| Pa'rus | 3.5 | Visitor Center | Verify walking access from each camp. No artificial zero-minute drive. |
| Watchman | 3.3 | Visitor Center | Hold closed pending explicit reopening. NPS alert dated Aug 31 reported repairs. Recheck [alerts](https://www.nps.gov/zion/planyourvisit/conditions.htm). This is a trail closure, not a camp closure. |
| Grotto | 1 | Zion Lodge, stop 5 | Resolve shuttle access and endpoints. Do not assume a lodge reservation. |
| Riverside Walk | 2.2 | Temple of Sinawava, stop 9 | Verify stop and seasonal access. Do not extend into the Narrows. |
| Canyon Overlook | 1 | North lot east of tunnel | [Compendium](https://www.nps.gov/zion/learn/management/superintendents-compendium.htm) excludes vehicles and combinations over 19 ft here. Never transfer the rule to another lot. |

[Shuttle](https://www.nps.gov/zion/planyourvisit/zion-canyon-shuttle-system.htm) service restricts private driving north of Canyon Junction. No private route without affirmative date and access evidence. A shuttle ride is separate from a drive estimate. [Entry fee](https://www.nps.gov/zion/planyourvisit/basicinfo.htm) is separate from site, parking and permit terms. Do not infer a hike permit exemption from shuttle rules.

[Highway limits](https://www.nps.gov/zion/planyourvisit/large-vehicles.htm) apply between Canyon Junction and the East Entrance. Single vehicle length cap 35 ft 9 in. Combination cap 50 ft with trailer hitch-to-rear-axle cap 26 ft. Both have width 7 ft 10 in, height 11 ft 4 in and weight 50,000 lb limits including attachments. Do not add nominal truck and fifth-wheel lengths or infer the pivot measurement. Model the South Entrance via Springdale separately. NPS explicitly distinguishes oversized vehicles arriving there for a stay at Watchman or South from through traffic. That exception authorizes neither an eastbound crossing nor an individual site fit. The existing RIDB road excerpts lack the full combination rule. Use the segment-specific NPS source. Both campgrounds require reservations. Do not treat 2026 operating windows as confirmed July 2027 access. Block unsafe requests before dispatch, including interaction with an unverified alternate route.

## Integration boundary

At the baseline, neither facility ID has a dedicated entry in data/campsites/destinations.json (generation 8f76139cbe66df9a). The generic destination fallback can label an ordinary listed point routable without marking it verified. The stay planner also discovers established camps by radius. Do not enable the region by inserting a center alone. Gate every origin by verified arrival and eligibility, including extra nearby camps, and validate each destination independently. Test zero outgoing requests before measuring route times.

## Required release evidence, all pending

- Confirm legal camp and parking arrivals with independent point evidence. Exercise non-drive-in, walk-in, bad coordinates and unknown dates with zero prohibited network calls. Cover 18, 19 and 20 ft at the north lot and unknown combination measurements.
- Verify winter and selected summer dates in America/Denver, including carryover, live conditions labels, dual-vehicle switches and stale requests. Require parity across search, map, detail, comparison, itinerary, directions and routing.
- Verify Save, Copy, Share and both evidence cache entries before offline reload. Require clean Chromium and WebKit origin-stopped logs. Track Playwright 1.57.0 / WebKit 26.0 offline navigation and persistent CacheStorage controls separately. Neither clears Zion.
- Verify 44 px controls, no overflow, offline print without network or clipping and preservation of dates and caveats.
- Hold static hub and trail pages, sitemap, canonical, dated schema and planner links until reviewed evidence exists. Test saved-profile retention, full CI and authenticated preview before requesting Chuck's approval.
