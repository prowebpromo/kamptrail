# KampTrail Four-Region Trailhead Vehicle Access Exceptions Report

**Retrieval date:** 2026-12-17
**Status:** Proposed independent read-only audit, pending verification by Codex
**Companion dataset:** `kamptrail_4region_trailhead_access_audit_2026-12-17.csv` (44 destinations)

## Executive Summary

Across **44 audited hiking destinations** in KampTrail's four pilot regions (Moab, UT: 10, Gunnison & Curecanti, CO: 12, South Lake Tahoe, CA/NV: 12, Zion National Park, UT: 10), **37 of 44 rows (84.1%)** contain `UNKNOWN` for maximum trailhead vehicle length because primary government pages omit numeric lot-level caps. **16 rows (36.4%)** carry active agency source conflicts, **24 rows (54.5%)** are `PARTIAL`, and **4 rows (9.1%)** are `VERIFIED`.

**Core policy recommendation for Codex review:** KampTrail must never treat `UNKNOWN` as unrestricted access. Missing lot-level limits should trigger an explicit user advisory separating the **towing combination** from the **unhitched tow vehicle**.

## 1. High-Severity Vehicle-Access Restrictions (Towing Combination vs. Unhitched)

- **Vikingsholm (South Lake Tahoe, CA State Parks):** Enforces **18 ft maximum vehicle length**, no motorhomes over 18 ft, and **no trailers**. Towing combinations are banned regardless of length, and unhitched crew-cab long-bed pickups (~20 to 22 ft) exceed the 18-ft cap. CA-89 roadside parking is tow-away.
- **Zion-Mt. Carmel Highway / Tunnel (Zion NP, UT):** Current NPS and UDOT rule (effective **2026-06-07**) enforces **35 ft 9 in single**, **50 ft combined** (26 ft max trailer hitch-to-rear-axle), 7 ft 10 in width, 11 ft 4 in height, and 50,000 lbs max with **no escort transit**. This directly affects Canyon Overlook and any east-entrance approach to Zion Canyon.
- **Zion Canyon Scenic Drive (Zion NP, UT):** Shuttle-only daily March through November plus late-December holiday period for **all private vehicles** (both towing combinations and unhitched tow vehicles). Stops 5, 6, and 9 must route to **Zion Canyon Visitor Center parking** during shuttle season, not the trailhead node.
- **Island in the Sky (Moab, UT, Canyonlands NP):** Vehicles over **25 ft total length** may park only at the Visitor Center, Shafer Canyon Overlook, Grand View Point, and Green River Overlook. Mesa Arch and Upheaval Dome are excluded for >25-ft towing combinations.
- **Fisher Towers Road (Moab, UT, BLM):** 2.2-mi gravel access road leads to a tents-only campground with **no trailer turn-around**. Unhitched tow vehicles can reach the dirt lot, towing combinations must not enter.
- **Grandstaff Campground (Moab, UT, BLM):** Adjacent campground is **No trailers / 24 ft max**. Do not route towing combinations into the campground loop or infer day-use lot suitability from missing day-use caps.
- **Fallen Leaf Road beyond Fallen Leaf CG (South Lake Tahoe, USFS):** Road continues to Glen Alpine TH as a **narrow, one-lane road** shared with bicyclists and pedestrians. Do not carry Fallen Leaf CG overnight site limits (up to 40 ft FW) past the campground gate.
- **Lava Point Road / Kolob Terrace Road (Zion NP, UT):** **19 ft max** strict cap on Lava Point Road beyond Wildcat Canyon TH. Trailers are not recommended on narrow, winding Kolob Terrace Road.
- **Pine Creek Trailhead (Curecanti NRA, CO):** Steep access road to a limited lower lot. Combined towing rigs must use the **upper trailer drop-off lot** at the top of the access road.
- **Copper Creek Trail #983 / Judd Falls (Gunnison NF, CO):** **2WD vehicles must stop** at the FSR #317 / #317.3A intersection lot. Only high-clearance 4WD vehicles should proceed the final 0.5 mi on FSR #317.3A.

## 2. Confirmed Agency Source Conflicts (16 Flagged Records)

1. **Zion-Mt. Carmel Tunnel / Highway limits (Zion, affects 7+ hikes):** Legacy 2020 NPS info sheet states 40 ft single-vehicle limit and $15 escort transit (up to 13 ft 1 in tall). Current NPS and UDOT policy (effective **2026-06-07**) enforces **35 ft 9 in single** and reroutes oversize rigs instead of escorting them.
2. **Lower Emerald Pool distance (Zion):** 1.0 mi RT (Shuttle System page) vs 0.6 mi OW / 1.2 mi RT (Trail Access Information and 2020 PDF).
3. **Watchman Trail distance (Zion):** 3.3 mi RT (Info Guides) vs 1.4 mi OW to Overlook (2.8 mi implied RT, Trail Access Info).
4. **Taylor Creek winter parking (Zion Kolob Canyons):** Trail page lists Winter/Spring/Summer/Fall, while Superintendent's Compendium restricts year-round parking to Kolob VC and Timber Creek Overlook only.
5. **Kolob Terrace Rd vs Lava Point Rd 19-ft wording (Zion):** One NPS Lava Point page writes "Vehicles longer than 19 feet are not permitted on the Kolob Terrace Road", while the Foundation Document specifies "Lava Point Road".
6. **Lake of the Sky distance (South Lake Tahoe):** LTBMU trail page states **3/8 mi**, while the USFS National Accessibility page states **0.5 mi**.
7. **Vikingsholm elevation and trailer wording (South Lake Tahoe):** `parks.ca.gov/EmeraldBay` cites both **500 ft** and **400 ft** elevation change on the same page, and lists **Max trailer: 15 feet** in the day-use box while stating **No trailers** for the Vikingsholm Parking Lot.
8. **Desolation Wilderness winter day-use permits (South Lake Tahoe, affects Eagle Falls, Floating Island, Cathedral, Mt. Tallac):** Eldorado NF states winter day-use permits are not required roughly Oct to Mar, whereas Recreation.gov (`233261`) states a valid permit is required for day and overnight visits year-round.
9. **Oh-Be-Joyful Trail #836 river crossing (Gunnison):** USFS page (Dec 2025) warns hikers must cross the river (avoid during spring runoff), while BLM and Recreation.gov state a **footbridge** provides access. Minor BLM Road 3220 variance (0.3 mi BLM vs 0.4 mi USFS).
10. **Snodgrass Trail #590 distance (Gunnison):** USFS states **2.6 mi**, while tourism partner `gunnisoncrestedbutte.com` states **4 mi**.
11. **Mesa Creek Trail approach drive (Curecanti):** `reservoirs.htm` states **1 mi** to Morrow Point Dam lot, while `boat-crystal.htm` states **1.5 mi**.
12. **Curecanti NRA fees boilerplate (Curecanti):** Multiple NPS `thingstodo` pages display `"Entrance fees may apply"`, conflicting with `fees.htm` confirming Curecanti NRA is entrance fee-free year-round.
13. **Curecanti seasonal status (Pine Creek, Mesa Creek, Curecanti Creek, Crystal Creek):** `hiking.htm` lists seasonal ranges while Current Conditions (2026-11-23) lists them Open.
14. **Landscape Arch distance (Arches NP):** `devils-garden.htm` lists **1.9 mi (3.1 km)** RT, while `audio-brochure.htm` lists **1.6 mi (2.6 km)**.
15. **Fisher Towers approach mileage (Moab BLM):** BLM Visitor Guide cites **21 mi** from US-191 for the trailhead (22 mi for campground), while the BLM web page cites **22 mi**.
16. **Van Sickle Bi-State Park winter gate phrasing (South Lake Tahoe NV):** Standard hours list vehicles open May 1 to Oct 31, while 2026 alert banner sets winter gate closure on Nov 2.

## 3. Missing Primary-Source Data (`UNKNOWN` Gaps for Codex Follow-Up)

- **Missing parking polygon coordinates (5 of 44):** Wolfe Ranch (Delicate Arch), Mesa Arch, Grand View Point, Upheaval Dome (Moab), and Mill Castle Trail #450 (Gunnison).
- **Missing numeric max vehicle length (37 of 44):** Includes all Curecanti US-50/CO-92 trailheads, all South Lake Tahoe USFS trailheads except Vikingsholm (CA State Parks), Park Avenue/Windows/Devils Garden/Wolfe Ranch oversize stall lengths at Arches NP, Corona Arch (Moab), and Timber Creek/Taylor Creek (Kolob Canyons).
- **Pending 2026 fee/policy changes to monitor:** Arches NP **lifted timed-entry reservations for 2026** (Feb 18, 2026 release). LTBMU published an **Oct 5, 2026 fee proposal** ($10/veh Yr 1 to $15/veh Yr 5) affecting currently free Taylor Creek VC and $5 Eagle Falls lots.
