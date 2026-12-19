'use strict';
// Draft-only preflight. No routing service or release import. See docs/hikes/candidates/zion.md.
// A rule can forbid a request. Clearing one limit never authorizes a trip.
const directions = new Map([
  ['parus', 'Pa\'rus Trail: start at the Zion Canyon Visitor Center, stop 1. Use the underpass, never walk on Canyon Junction Bridge.'],
  ['watchman', 'Watchman Trail closed pending repairs. The campground is separate.'],
  ['grotto', 'Grotto Trail: Zion Lodge, stop 5. The Grotto at stop 6 is the other end.'],
  ['riverside', 'Riverside Walk: Temple of Sinawava, stop 9.'],
  ['canyon-overlook', 'Canyon Overlook north lot, east of the tunnel. Parking is limited.']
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
function seasonal(date) {
  const valid = typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10) === date;
  const within = (from, to) => valid && date >= from && date <= to;
  let shuttle = 'UNKNOWN';
  if (within('2026-10-25','2026-11-28') || within('2026-12-26','2027-01-02')) shuttle = 'service';
  if (within('2026-11-29','2026-12-25')) shuttle = 'no_service';
  return {shuttle, south: within('2026-10-23','2026-12-31') ? 'closed' : 'UNKNOWN'};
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
  // No reviewed camp entrances or trailhead routing pins yet. Never trust caller-supplied coordinates.
  issues.push('camp_entrance_unverified', 'arrival_unverified');
  let guidance = directions.get(hike) || 'UNKNOWN';
  if (issues.includes('beyond_lodge_authorization_required')) guidance += ' Over 19 ft: do not drive past Zion Lodge without verified authorization.';
  if (issues.includes('shuttle_only')) guidance += ' Private driving blocked during shuttle service.';
  if (issues.includes('shuttle_dates_unknown')) guidance += ' Shuttle schedule UNKNOWN for this date.';
  return {guidance, issues, routable: false, point: null};
}
module.exports = {dimensions, approach, seasonal, review};
