'use strict';
// Camping rules that differ by state, each read on the agency's own page on the date shown.
// A state is listed only when its source was read. Add nothing here from memory or from a secondary site.
// Text restates the source in plain words. It never says that a listing on the page is open or legal to use.
// Each row is [land, text, url, source, read]. `read` is the day the copy of the page that was read was taken, and
// defaults to READ. Do not list a page whose copy has no known date, or an order that has ended.
const READ = '2026-12-29';
const RULES = {
  AK: [
    ['State land', 'A personal camp may stay at one site for up to 14 days. Moving the whole camp at least two miles starts a new 14-day period. Tents and platforms must be easy to remove, and cabins are not allowed.', 'https://dnr.alaska.gov/mlw/cdn/pdf/factsheets/generally-allowed-uses.pdf', 'Alaska DNR']
  ],
  AR: [
    ['Ouachita National Forest', 'In the general forest the limit is 30 days in a row and 90 days in a calendar year. After 30 days, remove your camp for 14 days. A new camp must be at least one mile from the old one. The order runs to June 26, 2028.', 'https://www.fs.usda.gov/r08/ouachita/alerts/forest-order-occupancy-and-use', 'Forest Service order', '2026-12-04'],
    ['Leased wildlife management areas', 'Camping on the leased areas, such as Big Timber, Casey Jones, Gum Flats and Lake Greeson, needs a $75 leased land permit. Campers aged 15 and younger do not need one.', 'https://www.agfc.com/hunting/where-to-hunt/leased-land-permits/', 'Arkansas Game and Fish Commission', '2026-12-28'],
    ['Cherokee WMA', 'The limit is 14 days in a row and 30 days in a calendar year. Do not leave a camp empty for more than 48 hours. The $75 leased land permit applies here too.', 'https://www.agfc.com/wma/cherokee-wma/', 'Arkansas Game and Fish Commission']
  ],
  CA: [
    ['BLM land', 'Dispersed camping is limited to 14 days in any 28-day period. Then you must move more than 25 miles away. Within the Bishop Field Office the limit is 14 days a year. Clear Creek and the King Range Wilderness need a permit.', 'https://www.blm.gov/programs/recreation/recreation-activities/california', 'BLM California', '2026-12-28']
  ],
  CO: [
    ['BLM land', 'You may not camp in one place for more than 14 days in any 30-day period. Then you must move at least 30 air miles away. Do not leave belongings unattended for more than 48 hours.', 'https://www.blm.gov/upper-colorado-river-do-grand-junction-fo/public-room/fact-sheet/colorado-camping-and-occupancy', 'BLM Colorado', '2026-12-28']
  ],
  IA: [
    ['State wildlife management areas', 'Primitive camping is allowed for up to 14 days in a row, unless signs at the area restrict or prohibit it.', 'https://www.legis.iowa.gov/docs/iac/chapter/571.51.pdf', 'Iowa Administrative Code 571, chapter 51'],
    ['State forests', 'You may camp for up to 14 nights in a row. Then you must take your gear and leave for at least 3 nights before you camp there again.', 'https://www.iowadnr.gov/places-go/state-parks/make-reservation/overnight-camping', 'Iowa DNR'],
    ['Yellow River State Forest backpack sites', 'The five backpack camping areas are free and first come, first served. Each has four sites and no restroom. Sign in at the forest headquarters before you camp.', 'https://www.iowadnr.gov/places-go/state-forests/yellow-river-state-forest', 'Iowa DNR', '2026-12-28']
  ],
  ID: [
    ['BLM land', 'In undeveloped areas you may camp for up to 14 days in a 28-day period. Then you must move at least 25 miles. Camp at least 200 feet from water.', 'https://www.blm.gov/sites/default/files/docs/2022-07/BLM_ID_Camping_Guidelines_2022.pdf', 'BLM Idaho', '2026-11-26'],
    ['Salmon-Challis National Forest', 'You may not camp within the same five-mile radius for more than 14 days in any 30-day period. The order runs to March 30, 2028.', 'https://www.fs.usda.gov/r04/salmon-challis/alerts/14-day-stay-limit-occupancy-and-use', 'Forest Service order', '2026-11-01'],
    ['Payette National Forest', 'The same limit applies here: 14 days in any 30-day period within one five-mile radius. The order runs to May 31, 2027.', 'https://www.fs.usda.gov/r04/payette/alerts/payette-occupancy-and-use-14-day-stay-limit', 'Forest Service order', '2026-09-30']
  ],
  MA: [
    ['State forests and parks', 'On DCR land, camp only in a designated campsite, structure or camping area. Along the Appalachian Trail, camp only at designated campsites and shelters.', 'https://www.mass.gov/doc/302-cmr-1200-parks-and-recreation-rules/download', 'Massachusetts DCR, 302 CMR 12'],
    ['State backcountry campsites and shelters', 'The limit is two nights in a row, except in an emergency or illness. A group may not be larger than 10 people.', 'https://www.mass.gov/doc/302-cmr-1200-parks-and-recreation-rules/download', 'Massachusetts DCR, 302 CMR 12']
  ],
  ME: [
    ['North Maine Woods', 'Most adults pay to camp on this land. Maine residents pay $13 a day plus $12 a night. Other visitors pay $18 a day plus $15 a night. Day use and camping are free under age 18. The page does not give a year for these rates.', 'https://northmainewoods.org/information/fees/', 'North Maine Woods']
  ],
  MI: [
    ['State forest land', 'Dispersed camping is free if your site is more than one mile from a state forest campground. Post a camp registration card at the site for your whole stay. It is not allowed in state parks, recreation areas or state game areas, or where signs say no camping.', 'https://www.michigan.gov/dnr/faqs/state-parks-and-camping/camping-in-a-state-forest', 'Michigan DNR', '2026-12-25']
  ],
  MN: [
    ['State forests', 'Dispersed camping is free. Camp at least one mile from any designated campsite or campground and at least 150 feet from water. The limit in one area is 14 days from the first Saturday in May to the second Sunday in September, and 21 days the rest of the year. Then you must move at least 15 miles.', 'https://www.dnr.state.mn.us/state-forests/dispersed-camping.html', 'Minnesota DNR', '2026-12-28'],
    ['Superior National Forest', 'You may not camp for more than 14 days in a row at one location.', 'https://www.fs.usda.gov/r09/superior/recreation/camping-cabins', 'Superior National Forest', '2026-12-06']
  ],
  MT: [
    ['State trust land', 'With a tent, camp within 200 feet of an access point. With an RV or trailer, the distance is 50 feet. The limit is 2 days on leased land and 16 days a month on unleased land. The state was reviewing these rules in 2026.', 'https://dnrc.mt.gov/TrustLand/public-use/RecreationalUseRules', 'Montana DNRC'],
    ['License for state trust land', 'You need a Conservation License. It is listed at $8 for residents, $10 for other visitors and $4 for youth and seniors. Children under 12 do not need one.', 'https://dnrc.mt.gov/_docs/Trust-Land/Recreation/RecreationalUseGuidelines.pdf', 'Montana DNRC', '2026-12-15']
  ],
  NC: [
    ['National forests', 'You may camp for 14 days or less in a 30-day period. Moving to a spot within 10 miles does not start a new stay. Do not leave gear unattended for more than 24 hours.', 'https://www.fs.usda.gov/r08/northcarolina/recreation/camping-cabins', 'National Forests in North Carolina', '2026-12-15']
  ],
  ND: [
    ['Dakota Prairie Grasslands', 'Dispersed camping is free outside developed campgrounds, for up to 14 days in any 30-day period. You may drive up to 300 feet off a designated Forest Service road to reach a campsite.', 'https://www.fs.usda.gov/r01/dpg/recreation/dispersed-camping-grasslands', 'Dakota Prairie Grasslands', '2026-11-12'],
    ['State wildlife management areas', 'You may not camp for more than 10 days in a row. Some areas do not allow overnight camping at all, and many are closed to camping on Tuesdays and Wednesdays, except holidays. Check the list on the page and the signs at the entrance.', 'https://gf.nd.gov/wma', 'North Dakota Game and Fish']
  ],
  NH: [
    ['White Mountain National Forest backcountry', 'Camping and fires are not allowed within a quarter mile of shelters, huts, trailheads and certain roads, within 200 feet of certain trails and water, or in the alpine zone.', 'https://www.fs.usda.gov/r09/whitemountain/recreation/camping-cabins', 'White Mountain National Forest', '2026-12-20'],
    ['White Mountain shelters and tentsites', 'Expect a fee at any site run by the Appalachian Mountain Club, the Harvard Mountaineering Club or the Randolph Mountain Club. Dartmouth Outing Club sites are free and first come, first served.', 'https://www.fs.usda.gov/sites/nfs/files/r09/whitemountain/publication/Backcountry%20Camping%20Regulations%20%26%20Guide%20%28Web%20Version%29.pdf', 'White Mountain National Forest guide', '2026-10-19']
  ],
  NV: [
    ['BLM land', 'Unless otherwise noted, you may stay up to 14 days in a 28-day period. Then you must move at least 25 miles. Do not leave belongings unattended for more than 10 days.', 'https://www.blm.gov/programs/recreation/recreation-activities/nevada', 'BLM Nevada', '2026-12-22']
  ],
  OK: [
    ['State fishing areas', 'On Department Fishing Areas, camp only in designated camping areas. The limit is three days at most of them. It is 14 days in a row at Lakes Watonga and Carl Etling. You need a fishing or hunting license or a Wildlife Conservation Passport, unless you are exempt.', 'https://www.wildlifedepartment.com/fishing/regs/department-fishing-areas', 'Oklahoma Department of Wildlife Conservation'],
    ['Ouachita National Forest', 'In the general forest the limit is 30 days in a row and 90 days in a calendar year. The state wildlife department lists a 14-day limit on the Le Flore unit, so ask the ranger district before a longer stay.', 'https://www.fs.usda.gov/r08/ouachita/alerts/forest-order-occupancy-and-use', 'Forest Service order', '2026-12-04']
  ],
  OR: [
    ['Umatilla, Wallowa-Whitman and Malheur National Forests', 'You may not camp for more than 14 days in a row within any 30-day period. The order runs to May 26, 2028.', 'https://www.fs.usda.gov/r06/umatilla/alerts/14-day-stay-limit', 'Forest Service order', '2026-11-15'],
    ['Ochoco National Forest and Crooked River National Grassland', 'The limit is 14 days in a row at one location and 28 days in any 365-day period. The order runs to June 26, 2027.', 'https://www.fs.usda.gov/r06/ochoco/alerts/14-day-stay-order', 'Forest Service order', '2026-11-10']
  ],
  SD: [
    ['State hunting land', 'You may not rough camp on Game Production Areas or Walk-In Areas.', 'https://gfp.sd.gov/faq/detail/197/', 'South Dakota Game, Fish and Parks']
  ],
  UT: [
    ['BLM land', 'The limit is 14 days at any campsite. Dispersed camping needs no fee, permit or pass.', 'https://www.blm.gov/sites/default/files/docs/2023-08/BLM%20Utah%20Dispersed%20Camping.pdf', 'BLM Utah', '2026-11-27'],
    ['Dixie National Forest', 'Outside developed sites, you may not camp within 10 miles of the same location for more than 16 days in a row, or for more than 16 days in a 60-day period. The order runs to March 11, 2030.', 'https://www.fs.usda.gov/r04/dixie/alerts/forestwide-occupancy-and-use-camping-order-0407-25-01', 'Forest Service order', '2026-11-03']
  ],
  WI: [
    ['Flambeau River State Forest', 'Backpack camping is allowed except in the Native Community Management Areas. Camp at least one mile from your vehicle and 100 feet from any designated trail or road. River campsites are free, first come, first served and limited to one night.', 'https://dnr.wisconsin.gov/topic/StateForests/flambeauriver/recreation/camping', 'Wisconsin DNR', '2026-12-23'],
    ['Oneida County Forest', 'Remote camping needs a county permit. It costs $20 and covers up to 14 days in a row.', 'https://www.oneidacountywi.gov/departments/fr/hunting/', 'Oneida County Forestry']
  ],
  WY: [
    ['BLM land around Casper', 'You may camp for up to 14 days. Then you must move at least 5 miles, and you may not return to that area for 28 days.', 'https://www.blm.gov/sites/default/files/docs/2025-05/ConnectWithYourPublicLands.Condensed.pdf', 'BLM Wyoming'],
    ['State wildlife habitat management areas', 'Many of these areas allow camping in marked campgrounds. The limit is 14 days unless the sign says less. Then you must leave for at least 72 hours. Do not leave a camp unattended for more than 48 hours.', 'https://wgfd.wyo.gov/Ask-Game-and-Fish/span-id-docs-internal-guid-2781a06a-7fff-4130-667a', 'Wyoming Game and Fish'],
    ['Bridger-Teton National Forest', 'You may stay up to 16 days in a row in one place, which includes everything within five miles. Then wait at least seven days before you return. Some areas have shorter limits.', 'https://www.fs.usda.gov/r04/bridger-teton/alerts/general-forest-restrictions-forest-wide', 'Forest Service order', '2026-10-23']
  ],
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
module.exports = {READ, RULES: Object.fromEntries(Object.entries(RULES).map(([code, rows]) => [code, rows.map(([land, text, url, source, read = READ]) => ({land, text, url, source, read}))]))};
