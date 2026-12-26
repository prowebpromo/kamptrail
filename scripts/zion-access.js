(function () {
'use strict';
// Zion access and planner policy. See docs/hikes/candidates/zion.md.
// A rule can forbid a request. Clearing one limit never authorizes a trip.
const directions = new Map([
  ['parus', 'Pa\'rus Trail: use Zion Canyon Visitor Center parking, then walk to the trail at stop 1. Use the underpass, never walk on Canyon Junction Bridge.'],
  ['watchman', 'Watchman Trail closed pending repairs. The campground is separate.'],
  ['grotto', 'Grotto Trail: Zion Lodge, stop 5. The Grotto at stop 6 is the other end.'],
  ['riverside', 'Riverside Walk: Temple of Sinawava, stop 9.'],
  ['canyon-overlook', 'Canyon Overlook north lot, east of the tunnel. Over 19 ft including combinations prohibited in the north lot. The parking area immediately east of the tunnel requires right turns on entry and exit.']
]);

function dimensions(vehicle, lengthOnly = false) {
  if (!vehicle || typeof vehicle.towing !== 'boolean') return ['configuration_unknown'];
  const {towing} = vehicle;
  // Measured overall dimensions in inches (including attachments), weight in pounds.
  const length = towing ? 'combinedIn' : 'lengthIn';
  const limits = lengthOnly ? [[length, 228]] : [
    [length, towing ? 600 : 429], ['widthIn', 94], ['heightIn', 136], ['weightLb', 50000]
  ];
  if (towing && !lengthOnly) limits.push(['hitchToRearAxleIn', 312]);
  const issues = [];
  for (const [field, cap] of limits) {
    const value = vehicle[field];
    if (!Number.isFinite(value) || value <= 0) issues.push(field + '_unknown');
    else if (value > cap) issues.push(field + '_exceeded');
  }
  return issues;
}

function approach({entrance, camp, rig, camping, crossesHighway}) {
  if (!['watchman','south'].includes(camp)) return ['camp_unknown'];
  // South Entrance exception for actual campers only. An east crossing still requires checks.
  if (entrance === 'south' && camping === true && crossesHighway === false) return [];
  if (entrance === 'east' || crossesHighway === true) return dimensions(rig);
  return ['approach_unknown'];
}

// Only reviewed date-specific restrictions. No inference outside a published window.
// NPS fall/winter 2026–27 guide and South Campground hours, checked Dec 20.
const holiday = 'Dec 26, 2026–Jan 2, 2027: first canyon shuttle from the Visitor Center at 8:00 a.m., last departure at 4:30 p.m., last return from Temple of Sinawava at 5:45 p.m. (local time).';
const pause = 'No winter shuttle from Jan 3, 2027 until spring. Spring restart date UNKNOWN. Check NPS before travel.';
const southWinter = 'South Campground closed Oct 23, 2026–Mar 14, 2027, including Jan 1, Jan 18 and Feb 15. Dates vary annually. Reopening UNKNOWN.';
const holidayDate = date => date >= '2026-12-26' && date <= '2027-01-02';
function seasonal(date) {
  const valid = typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;
  const within = (from, to) => valid && date >= from && date <= to;
  let shuttle = 'UNKNOWN';
  if (within('2026-10-25','2026-11-28') || (valid && holidayDate(date))) shuttle = 'service';
  // Jan and Feb precede spring. March onward has no confirmed restart day.
  if (within('2026-11-29','2026-12-25') || within('2027-01-03','2027-02-28')) shuttle = 'no_service';
  return {shuttle, south: within('2026-10-23','2027-03-14') ? 'closed' : 'UNKNOWN'};
}

// WGS84 [lat, lon]. Physical junctions only. Never pass these to directions as authorization.
const entrances = new Map([
  ['watchman', Object.freeze([37.1987233, -112.9860116])],
  ['south', Object.freeze([37.2046815, -112.9833816])]
]);
const visitorAisle = Object.freeze([37.1990079, -112.9858142]);

function arrivalFor(hike, shuttle, issues) {
  if (hike === 'watchman') return {mode:'closed', junction:null};
  if (hike === 'parus') {
    const regular = !issues.includes('day_length_unknown') && !issues.includes('visitor_center_large_vehicle_lot_only');
    return {mode:'parking_walk', junction:regular ? visitorAisle : null};
  }
  if (hike === 'grotto' || hike === 'riverside') {
    return {mode:shuttle === 'service' ? 'shuttle_walk' : 'access_unconfirmed',
      stop:hike === 'grotto' ? 5 : 9, junction:null};
  }
  if (hike === 'canyon-overlook') return {mode:'private_vehicle', junction:null};
  return {mode:'UNKNOWN', junction:null};
}

function review(trip = {}) {
  const {hike, camp, dayVehicle, date} = trip;
  const issues = approach(trip);
  const season = seasonal(date);
  if (camp === 'south') issues.push(season.south === 'closed' ? 'south_closed' : 'south_dates_unknown');
  if (!directions.has(hike)) issues.push('hike_unknown');
  if (hike === 'watchman') issues.push('trail_closed');
  if (hike === 'grotto' || hike === 'riverside') {
    if (season.shuttle === 'service') issues.push('shuttle_only');
    else issues.push(season.shuttle === 'no_service' ? 'private_access_unverified' : 'shuttle_dates_unknown');
  }
  // Zion compendium (a)(1)(xv), (a)(2)(ii). No permit/pass is assumed.
  if (hike === 'riverside' || hike === 'grotto' || hike === 'parus') {
    const size = dimensions(dayVehicle, true);
    if (size.some(issue => issue.endsWith('_unknown'))) issues.push('day_length_unknown');
    if (size.some(issue => issue.endsWith('_exceeded'))) {
      if (hike === 'riverside') issues.push('beyond_lodge_authorization_required');
      if (hike === 'grotto') issues.push('lodge_designated_oversize_spaces_only');
      if (hike === 'parus') issues.push('visitor_center_large_vehicle_lot_only');
    }
  }
  if (hike === 'canyon-overlook') {
    for (const issue of dimensions(dayVehicle)) issues.push('day_highway_' + issue);
    for (const issue of dimensions(dayVehicle, true)) issues.push('north_lot_' + issue);
  }
  const campJunction = entrances.get(camp) || null;
  const arrival = arrivalFor(hike, season.shuttle, issues);
  if (!campJunction) issues.push('camp_entrance_unverified');
  if (!arrival.junction) issues.push('arrival_unverified');
  // No verified site eligibility or pedestrian connection in the release ledger.
  issues.push('site_access_unverified');
  if (hike === 'parus') issues.push('walking_connection_unverified');
  let guidance = directions.get(hike) || 'UNKNOWN';
  if (issues.includes('beyond_lodge_authorization_required')) guidance += ' Over 19 ft: do not drive past Zion Lodge without verified authorization.';
  if (issues.includes('shuttle_only') && holidayDate(date)) guidance += ' '+holiday;
  if (issues.includes('private_access_unverified') && date >= '2027-01-03') guidance += ' '+pause;
  if (issues.includes('shuttle_dates_unknown') && typeof date === 'string' && date.startsWith('2027-03-')) guidance += ' '+pause;
  if (issues.includes('shuttle_only')) guidance += ' Private driving blocked during shuttle service.';
  if (issues.includes('shuttle_dates_unknown')) guidance += ' Shuttle schedule UNKNOWN for this date.';
  if (issues.includes('visitor_center_large_vehicle_lot_only')) guidance += ' Use only designated large-vehicle parking. Entrance UNKNOWN.';
  if (issues.includes('lodge_designated_oversize_spaces_only')) guidance += ' Over 19 ft: designated Lodge spaces only. Do not drive beyond the Lodge.';
  return {guidance, issues, campJunction, arrival, season, routable: false, point: null};
}

// The catalog is bundled with the rules so every view reads the same revision.
const highway = 'Zion-Mt. Carmel Highway and tunnel, Canyon Junction to East Entrance: maximum single 35 ft 9 in, combined 50 ft, hitch to rear axle 26 ft, width 7 ft 10 in, height 11 ft 4 in, weight 50,000 lb. Include attachments. South Entrance campground access via Springdale does not authorize a highway crossing.';
const warning = 'Site fit and road status UNKNOWN. Reservations required. No RV route verified. ' + highway+' '+pause+' '+directions.get('watchman');
const records = [
  ['watchman','ridb:232445','Watchman Campground',184,93,76,'Year-round campground. A001 role UNKNOWN, excluded. C/D and F exclude 19 ft or longer. E is tent-only.'],
  ['south','ridb:272266','South Campground',124,104,83,'No hookups. '+southWinter]
].map(([key,id,name,total,count,screened,note]) => ({key,id,name,point:entrances.get(key),
  description:total+' public site labels. Fifth-wheel screening: '+count+' positive length records, '+screened+' at 35 ft after initial checks. These counts do not confirm fit or availability. '+note,
  url:'https://www.recreation.gov/camping/campgrounds/'+id.split(':')[1]}));
const trails = [
  ['parus',"Pa'rus Trail",'3.5 mi listed in the park guide. Confirm turnaround distance.','https://www.nps.gov/thingstodo/hike-pa-rus-trail.htm'],
  ['watchman','Watchman Trail','3.3 mi round trip','https://www.nps.gov/zion/planyourvisit/conditions.htm'],
  ['grotto','Grotto Trail','1 mi round trip','https://www.nps.gov/thingstodo/hike-grotto-trail.htm'],
  ['riverside','Riverside Walk','2.2 mi round trip','https://www.nps.gov/places/temple-of-sinawava.htm'],
  ['canyon-overlook','Canyon Overlook','1 mi round trip','https://www.nps.gov/zion/planyourvisit/zion-canyon-trail-descriptions.htm']
].map(([key,name,text,url])=>({key,name,id:'zion:'+key,region:'zion',distance:{text},url}));
const sources = [
  ['Highway limits','https://www.nps.gov/zion/planyourvisit/large-vehicles.htm'],
  ['Parking rules','https://www.nps.gov/zion/learn/management/superintendents-compendium.htm'],
  ['South Campground winter closure','https://www.nps.gov/zion/planyourvisit/south-campground.htm'],
  ['Shuttle schedule','https://www.nps.gov/zion/planyourvisit/zion-canyon-shuttle-system.htm'],
  ['Trail guide','https://www.nps.gov/zion/planyourvisit/upload/26-27-FallWinter-InfoGuide-alt.pdf']
];
const catalog = {revision:'zion-20261220-r2',records,trails,sources,visitorAisle,northLot:null,reference:holiday,verified:'2026-12-20',inventoryReviewed:'2026-12-19',
  area:{name:'Zion National Park, UT',timezone:'America/Denver'},warning,
  guidance:Object.fromEntries(directions)};
function listing(p) {
  return records.find(c=>p?.id===c.id || (Array.isArray(p?.legacy_ids) && p.legacy_ids.includes(c.id)));
}
function caution(p) {
  const c=listing(p);
  return c ? c.description+' '+warning : '';
}
function annotate(el,p) {
  const text=caution(p);
  if (!text) return;
  const node=el.ownerDocument.createElement(el.tagName==='BUTTON'?'span':'p');
  node.className='kt-stay-warn';
  node.style.display='block';
  node.textContent=text;
  el.append(node);
}
function compare(camps,hikes,day,date) {
  // A pickup length is not the measured combination length. Never add nominal lengths.
  const dayVehicle={towing:day.towing,lengthIn:day.lengthFt ? day.lengthFt*12 : null};
  const passenger=['pickup','car'].includes(day.kind) && day.towing===false;
  const cells=camps.map(c=>hikes.map(h=>{
    const r=review({camp:c.key,hike:h.key,date,dayVehicle});
    let text=r.guidance;
    if (h.key==='canyon-overlook') text+=' North entrance UNKNOWN. '+highway;
    if (r.issues.includes('private_access_unverified')) text+=' Shuttle not scheduled. Private road access UNKNOWN.';
    if (h.key==='riverside') text+=' Over 19 ft beyond Zion Lodge blocked even outside shuttle season without authorization.';
    if (day.towing) text+=' Towing: measured combination UNKNOWN. No private route.';
    if (r.issues.includes('day_length_unknown')) text+=' Vehicle length UNKNOWN.';
    if (h.key==='parus' && !passenger) text+=' Regular parking limited here to qualifying cars and pickups.';
    if (h.key==='parus' && !r.arrival.junction) text+=' Oversize parking entrance UNKNOWN.';
    if (c.key==='south') text+=r.season.south==='closed'?' South Campground closed.':' South season UNKNOWN.';
    // A local passenger estimate starts at the public fork, never at a site.
    // It says nothing about getting a rig to camp or walking from a campsite.
    const drive=c.id===records[0].id && c.key==='watchman' && h.id==='zion:parus' &&
      h.key==='parus' && passenger && !!r.arrival.junction && c.point===entrances.get('watchman') &&
      typeof date==='string' && /^\d{4}-\d\d-\d\d$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().startsWith(date);
    return {text,arrivalId:drive?'zion:visitor':null,status:drive?'drive':'blocked'};
  }));
  return {cells,batches:camps.map((c,i)=>({campground:c.id,arrivals:cells[i].some(x=>x.arrivalId)?['zion:visitor']:[]}))};
}
const api={version:'2.68.0',dimensions,approach,seasonal,review,catalog,listing,caution,annotate,compare};
if (typeof module!=='undefined' && module.exports) module.exports=api;
else window.KampTrailZion=api;
})();
