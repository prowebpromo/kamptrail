'use strict';
// The South Lake Tahoe campground list from the shared engine, for one published index and its Recreation.gov site lists:
// a 35 ft fifth wheel, no hookups. Exact counts are expected only of the frozen inventory. Checks on the current
// catalogue compare what the app shows with what this returns.
const fs = require('node:fs'), path = require('node:path');
global.DataQuality ||= require('../../data-quality.js');
const DQ = global.DataQuality, S = require('../../plan-stay.js'), hikes = require('../../data/hikes/hikes.json');
const region = hikes.regions['south-lake-tahoe'];
const Routes = {
  miles: (a, b) => { const R = 3958.8, r = x => x * Math.PI / 180, dLat = r(b[1] - a[1]), dLng = r(b[0] - a[0]);
    return 2 * R * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(r(a[1])) * Math.cos(r(b[1])) * Math.sin(dLng / 2) ** 2)); },
  indexFeature: (row, table) => DQ.attachSiteDetails({type: 'Feature', geometry: {type: 'Point', coordinates: [row.lng, row.lat]}, properties: {id: row.id, name: row.name, facility_id: row.m?.c || null, type: row.m?.t}}, table),
};
const plan = S.clean({region: 'south-lake-tahoe', rig: {type: 'fifth_wheel', lengthFt: 35, hookups: []}});
const campgrounds = (sites, facilities) => S.campgroundsIn(region, {sites}, facilities, plan, {DataQuality: DQ, Routes});
const read = file => JSON.parse(fs.readFileSync(path.join(__dirname, '../../data/campsites', file), 'utf8'));
const current = () => ({sites: read('search-index.json').sites, facilities: read('ridb-sites.json').facilities});
module.exports = {campgrounds, current, region, frozen: require('../fixtures/south-lake-tahoe-inventory.json')};
