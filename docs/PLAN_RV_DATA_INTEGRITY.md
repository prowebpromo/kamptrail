# Plan: RV data integrity release

Written 2026-12-16 for Chuck and Codex. Separate from the duplicate work (PR #247). Nothing here permits a merge or a deploy. Each step is its own PR, reviewed by Codex and merged only on the owner's approval.

## Why
The camper's question is whether a 35 ft fifth-wheel fits a campground. Codex's check of Gemini's RV reports against Recreation.gov and Forest Service sources found that KampTrail's rig data can overstate a fit in five ways. The fixes below keep raw evidence, withhold a clean result where the evidence conflicts, and never infer availability, clearance or turnaround space from a length.

## What is verified
Read by Claude from the public Recreation.gov export of 2026-12-16 (`RIDBFullExport_V1_CSV.zip`), for the 2,369 facilities in the 2.60.4 catalogue:
- 61,742 overnight campsite rows in 1,631 facilities.
- 4,027 rows in 667 facilities are typed MANAGEMENT. Most are ordinary numbered sites: 22 of 69 at Lakeview, 11 of 29 at One Mile. The type alone does not mean administrative.
- 150 rows in 114 facilities are typed MANAGEMENT and named as a host or payment row ("4 Host", "Camp Host", "Scan and Pay"). 112 of them carry an RV length.
- Rattin 232774: site 63770 "4 Host" is MANAGEMENT with a 30 ft RV length. It is the only 30 ft site. Sites 1 to 3 allow 20 ft.
- Stevens Creek 234055: row 10275020 "Stevens Creek Campground Scan and Pay" is MANAGEMENT with a 40 ft RV length.
- Export campsite types also include BOAT IN (952 rows), HIKE TO (609) and WALK TO (1,951) nationally.
- The export changed 13 catalogue facilities since the saved file was built, apart from anything in this plan.

Reported by Codex on 2026-12-16 from the campsite API and agency pages, not re-run by Claude:
- Quaking Aspen 232827: site 030 (87775) lists 35 ft and is Not Available. The facility warns of a turnaround restriction above 26 ft. Two Forest Service publications list 24 ft.
- Lakeview 232154: the campground-level campsite response carries slide-out warnings on six rows. Sites 012, 014 and 015 list 40 ft.
- Ferguson 104582 (Cedar Flat): 36 ft in the attribute, 40 ft in the equipment detail and on the page, 25 ft driveway.
- Horse Camp 87769: 30 in the attribute, 0 in the equipment detail, 42 ft driveway.
- Granite Flat 232230: 38 to 32 sites at 35 ft when management rows are withheld.
- Codex rebuilt 12 facilities from the campsite API with the unchanged builder. Ten matched the published totals exactly. Horse Camp and Needles differed.

Open: the export and the campsite API disagree on which rows are MANAGEMENT. The API marks only site 007 at Lakeview. The export marks 22.

## Step 1: administrative inventory (built in this PR, data not regenerated)
- `scripts/build_ridb_sites.py` withholds a row from the site total, the RV count, the longest length and the hookup counts only when it is typed MANAGEMENT and its own name says host or payment. Both are required.
- The withheld rows are kept per facility under `ad` with campsite id, name and length.
- A first-come site typed MANAGEMENT stays visitor inventory. A word such as Host or Fee in a name never removes a site by itself: "Host Loop 4" and "Fee Site 3" stay.
- Effect on the 2026-12-16 export: 150 rows withheld in 114 facilities. The longest RV length drops at seven: 233297 from 100 to 75, 251904 from 80 to 60, 233862 from 70 to 56, 232903 from 58 to 45, 233859 from 45 to 36, 232855 from 40 to 32, Rattin from 30 to 20.
- Rattin: 30 ft matches go from 1 to 0, 20 ft matches stay 3. Stevens Creek: 40 ft sites go from 9 to 8.
- `data/campsites/ridb-sites.json` and the index are not regenerated here. They change the published index, which PR #247 also changes. Regeneration is the last act of this step, after #247 is settled, as a diff limited to the 114 facilities plus the 13 that drifted, each listed.
- Not done in step 1: Lakeview 007 and other numbered MANAGEMENT rows. Whether a given one is a visitor site cannot be told from the export.

## Step 2: conflicting measurements
- Keep both published lengths for a site when the equipment detail and the Max Vehicle Length attribute differ. Today the builder takes the equipment value and silently drops the other.
- A site with two different lengths counts as an RV site with a disputed length. It is not a documented fit at either value. The card says both numbers and where each came from.
- Driveway length is a third, separate fact. It is shown as a warning and never used as the rig limit.
- 99 and 100 ft values are reviewed as possible placeholders. No universal sentinel is assumed.
- Zero or missing lengths stay unknown.

## Step 3: equipment-specific limits
- Store the limit per equipment type the source names (RV, trailer, fifth wheel, and the rest) per site, in place of one maximum across all RV-type equipment.
- Compare the visitor's saved rig type with that type's limit. Use a combined length only where the source states one. A rig type the site does not list is unknown, not a fit.
- This changes the site signature format in `ridb-sites.json` and in the index, and the matching in `data-quality.js`, the Filters list, Trail-first and the popup. It is the largest step and needs its own design note before code.

## Step 4: facility restrictions
- Quote the facility's own sentences on turnarounds, maximum lengths, trailers, tight turns and combined length, with the source and the date. No number is extracted into a limit from prose.
- When a facility publishes such a sentence, a length match is shown as "listed length fits, read the facility's restriction" and not as a clean fit. Quaking Aspen at 35 ft is the acceptance case.
- An enforceable cap and advice are kept apart where the wording says which it is. Where it does not, the sentence is shown as written.

## Step 5: access warnings
- A campground whose visitor sites are all BOAT IN, HIKE TO or WALK TO in the export gets the access model the BLM points have: a map point, no driving route, no drive time, zero router requests. Parking and boat launches are separate places and are not offered as the campground.
- This covers the five campgrounds Codex listed: Bartoo Island, Kalispell Island, Hideout Canyon, Jarvies Family and Fishermans Group. Each is checked against its own rows before it is labeled.
- An equestrian label alone does not state a horse requirement. The requirement is shown only where the record states it.

## Regression fixtures
- The four Gunnison cases where the nearest Recreation Opportunities point is a different facility (North Bank, One Mile, Soap Creek Campground, Soap Creek Corral) are in `tests/fixtures/gunnison-nearest-mismatch.json` with a test, in this PR. The link builder pairs by exact agency key in both read orders and never by the nearest point.
- Administrative rows: Rattin, Stevens Creek, a Lakeview first-come site and name-only cases, in `scripts/tests/test_ridb_administrative.py`, in this PR.

## Acceptance checks for the finished release
From Codex's memo. Each must show the same evidence in the Filters list, Trail-first, the route planner and the popup:
1. Quaking Aspen at 35 ft: no clean fit.
2. Rattin at 20 ft: 3 sites. At 30 ft: none.
3. Lakeview with a slide-out: the site warnings show, and they stay tied to the equipment they name.
4. A legitimate first-come site still counts.
5. A payment record that lists an RV length does not count.
6. The four nearest-match fixtures pass in both orders.

## Decisions for Chuck
1. Source for administrative status. The official export cannot tell a host row from a first-come site except by name. The campsite API can, but it is unofficial and would mean one request per facility, about 1,600. Recommendation: stay on the export with the name rule for now, and test the API on the 114 affected facilities before deciding.
2. Whether step 3 (per-equipment limits) ships before or after steps 4 and 5. Recommendation: 4 and 5 first. They are smaller and remove wrong directions and overstated fits sooner.
3. Wording for a withheld fit. Recommendation: "Listed length fits. The campground publishes a vehicle restriction. Read it before you go."

## Related findings logged, not in this release
- Fee flag: five Gunnison INFRA records have `fee_charged=N` beside an explicit overnight dollar amount (Gothic Camping Area $18, Hidden Valley $14, Middle Quartz $14, Slumgullion $10, Spruce $14). Free is never inferred from that flag. Spruce: `usfs:33566` is paid and `osm:way:335227669` says free. They stay separate, and the OSM free label needs review so a free-only filter does not present it as settled.
- Road and gate tags near Slumgullion, Brush Creek and Cement Creek are leads. No status or pin changes on that basis.
- Stevens Creek stays two cards. The NPS booking link and 17 Loop A points inside the OSM polygon support identity, and the facility point is 642 m from the polygon center. It is recorded for an exception review under the 500 m policy. The beta complaint is not resolved.
