'use strict';
// Camping rules that differ by state, each read on the agency's own page on the date shown.
// A state is listed only when its source was read. Add nothing here from memory or from a secondary site.
// Text restates the source in plain words. It never says that a listing on the page is open or legal to use.
const READ = '2026-12-29';
const RULES = {
  AZ: [
    ['State Trust land', 'You need an Arizona State Land Department recreational permit to be on State Trust land. An individual permit is $15 and a family permit is $20, each good for one year. Camping is limited to 14 days in total per year.', 'https://land.az.gov/faqs', 'Arizona State Land Department']
  ],
  FL: [
    ['National forests', 'The National Forests in Florida generally limit stays to 14 days per month. During general gun season you may camp only in designated campsites.', 'https://www.fs.usda.gov/r08/florida/recreation/camping-cabins', 'National Forests in Florida'],
    ['Southwest Florida Water Management District', 'Camping is free but needs a reservation made no later than the day before. Stays are limited to 7 days in a row and 30 days a year. Primitive campsites are for tents and personal vehicles. Horse trailers may use the equestrian sites.', 'https://www.swfwmd.state.fl.us/recreation/camping', 'Southwest Florida Water Management District']
  ],
  GA: [
    ['Chattahoochee-Oconee National Forest', 'You may camp for 14 days in total in any 30-day period, counted across the whole forest. After that you must leave the forest until the 30 days end.', 'https://www.fs.usda.gov/r08/chattahoochee-oconee/alerts/14-day-camping-limit', 'Forest Service order']
  ],
  IL: [
    ['Shawnee National Forest', 'Camping outside developed campgrounds is free, all year, for up to 14 days in a row. It is not allowed in natural areas, along lake shores, near streams or on trails.', 'https://www.fs.usda.gov/r09/shawnee/recreation/camping-cabins', 'Shawnee National Forest']
  ],
  LA: [
    ['Kisatchie National Forest', 'You may camp from your vehicle along most forest roads, within 100 feet of the road, unless the forest’s Motor Vehicle Use Map says otherwise. Some areas, such as the Catahoula preserve, do not allow it. The stay limit is 30 days. Then you must move at least 5 road miles, and you may not return to the same campsite that calendar year.', 'https://www.fs.usda.gov/r08/kisatchie/recreation/camping-cabins', 'Kisatchie National Forest']
  ],
  MD: [
    ['C&O Canal hiker-biker campsites', 'These are free, first come, first served, and limited to one night per site per trip. Except at Swains Lock, they are 1 to 5 miles from the nearest parking area, so they do not work for an RV. Well water is not potable and is off from mid-November to mid-April.', 'https://www.nps.gov/choh/planyourvisit/camping.htm', 'National Park Service'],
    ['Green Ridge State Forest', 'The forest has about 100 primitive campsites. Backcountry camping needs a permit from headquarters or a self-registration kiosk. A state brochure from 2017 says fees apply, so do not assume these sites are free.', 'https://dnr.maryland.gov/forests/Pages/publiclands/Greenridge/recreation-trails.aspx', 'Maryland DNR']
  ],
  MO: [
    ['Mark Twain National Forest', 'Camping outside a campground needs no fee or permit, unless the area is posted closed. The limit is 14 days in any 30-day period, counted across the whole forest. Camp at least 100 feet from trails, other camps and water.', 'https://www.fs.usda.gov/r09/marktwain/recreation/camping-cabins', 'Mark Twain National Forest'],
    ['State conservation areas', 'Where a Missouri Department of Conservation area allows camping, the limit is 14 days in a row in any 30-day period, and 30 days a year across all areas without a special use permit.', 'https://mdc.mo.gov/area-regulation/6006-3csr-10-11-140-camping', 'Missouri Department of Conservation']
  ],
  NM: [
    ['BLM land', 'Dispersed camping is generally limited to 14 days in any 28-day period. Then you must move at least 25 miles. Do not camp within 900 feet of a developed water source used by wildlife or livestock.', 'https://www.blm.gov/programs/recreation/recreation-activities/new-mexico', 'BLM New Mexico'],
    ['State Trust land', 'Camping is only for licensed hunters, in areas the State Land Office marks for camping, for up to 14 days in a row.', 'https://www.nmstatelands.org/hunting/', 'New Mexico State Land Office']
  ],
  NY: [
    ['State forests and the Forest Preserve', 'You may camp at designated primitive sites, which are first come, first served. Elsewhere, camp at least 150 feet from any road, trail or water. More than three nights, or a group of 10 or more, needs a permit from a Forest Ranger. Primitive camping is not allowed on Wildlife Management Areas or Unique Areas.', 'https://dec.ny.gov/things-to-do/camping/primitive', 'New York DEC']
  ],
  OH: [
    ['State forests and parks', 'Shawnee and Zaleski state forests, and Burr Oak, East Fork and Tar Hollow state parks, have hike-in primitive campsites for tents. The limit is 10 people per campsite. Reservations are not needed or accepted.', 'https://ohiodnr.gov/go-and-do/plan-a-visit/primitive-camping', 'Ohio DNR']
  ],
  PA: [
    ['State forests, on foot', 'Backpackers may stay one night in a place without a permit. A longer stay needs a permit, which is free. Camp at least 200 feet from a forest road, 25 feet from a trail and 100 feet from open water.', 'https://www.pa.gov/agencies/dcnr/recreation/what-to-do/stay-overnight/backpacking-and-primitive-camping', 'Pennsylvania DCNR'],
    ['State forests, with a vehicle', 'Camping close enough to use your vehicle for gear counts as roadside camping. It always needs a permit and a fee, and is only allowed at designated sites.', 'https://www.dcnr.pa.gov/Recreation/WhatToDo/StayOvernight/MotorizedRoadsideCamping/Pages/default.aspx', 'Pennsylvania DCNR']
  ],
  SC: [
    ['Francis Marion and Sumter National Forests', 'Dispersed camping here means tents on foot or by canoe. RV and car camping are not allowed as dispersed camping. The Long Cane, Enoree and Francis Marion districts need a free permit, approved before you go. Apply at least 5 business days ahead. The Andrew Pickens district needs no permit.', 'https://www.fs.usda.gov/r08/francismarionsumter/permits', 'Francis Marion and Sumter National Forests']
  ],
  TN: [
    ['Cherokee National Forest', 'The limit is 14 days in a row. After dispersed camping you must move at least 10 miles away for at least 7 days.', 'https://www.fs.usda.gov/r08/cherokee/alerts/campsite-limitations', 'Forest Service order']
  ],
  TX: [
    ['National forests and grasslands', 'The limit is 14 days in any 30-day period. Do not run a gasoline generator from 10 p.m. to 6 a.m., except in designated areas.', 'https://www.fs.usda.gov/r08/texas/alerts/national-forests-and-grasslands-texas-occupancy-and-use', 'Forest Service order']
  ],
  VA: [
    ['George Washington and Jefferson National Forests', 'Dispersed camping in one place is limited to 14 days in any 30-day period. Camp within 150 feet of a road and at least 100 feet from water.', 'https://www.fs.usda.gov/r08/gwj/recreation/camping-cabins', 'George Washington and Jefferson National Forests'],
    ['State Wildlife Management Areas', 'You need a camping authorization, which costs $10. The limit is 14 nights. Camp only in places that are already cleared, and not within 300 feet of a lake or facility.', 'https://dwr.virginia.gov/camping-on-wmas/', 'Virginia DWR']
  ],
  WA: [
    ['State land managed by DNR', 'First come, first served campsites cost nothing extra when your vehicle has a valid Discover Pass. Unless posted, the limit is 10 days in any 30-day period. Dispersed camping is allowed in some forests, at least 200 feet from water, and dispersed fires are not allowed.', 'https://dnr.wa.gov/recreation/where-go-what-do', 'Washington DNR']
  ],
  WV: [
    ['Monongahela National Forest', 'The stay limit is 14 days unless otherwise noted. In areas with marked dispersed sites, camp only at those sites. Park vehicles and trailers on the campsite or driveway, not off the road.', 'https://www.fs.usda.gov/r09/monongahela/safety-ethics/general-forest-rules', 'Monongahela National Forest']
  ]
};
module.exports = {READ, RULES: Object.fromEntries(Object.entries(RULES).map(([code, rows]) => [code, rows.map(([land, text, url, source]) => ({land, text, url, source}))]))};
