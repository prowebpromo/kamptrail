'use strict';
// Draft-only. Do not expose candidate geometry or register this region in the live planner.
const batch = require('../docs/hikes/candidates/gunnison.json');
const {stage} = require('./stage-region-candidates.js');
const {queue} = stage(batch);
const verified = '2026-12-20';
const sources = {
  "elk": "https://www.nps.gov/cure/planyourvisit/camp_elk_creek.htm",
  "lake": "https://www.nps.gov/cure/planyourvisit/camp_lake_fork.htm",
  "winter": "https://www.nps.gov/cure/planyourvisit/conditions.htm",
  "compendium": "https://www.nps.gov/cure/learn/management/superintendents-compendium.htm",
  "bridge": "https://www.codot.gov/news/2024/december/us50-lake-fork-bridge-reopens-friday",
  "highway": "https://www.nps.gov/thingstodo/co-hwy92.htm",
  "hiking": "https://www.nps.gov/cure/planyourvisit/hiking.htm",
  "map": "https://www.nps.gov/blca/planyourvisit/upload/BLCA-CURE_Trails_2025_508.pdf#page=2",
  "pine": "https://www.nps.gov/thingstodo/pine-creek-trail.htm",
  "horses": "https://www.nps.gov/cure/planyourvisit/horsebackriding.htm",
  "elkRoad": "https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/32/query?objectIds=9923718,35719473,35719472&outFields=*&outSR=4326&f=pjson",
  "lakeRoad": "https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer/32/query?objectIds=35719426&outFields=*&outSR=4326&f=pjson",
  "elkOSM": "https://www.openstreetmap.org/way/369742929"
};
const records = [
  {key:'elk-creek', id:'ridb:234053', name:'Elk Creek Campground',
   inventory:{npsTotal:155, directoryRows:153, publicListings:150, managementRows:3},
   observation:'Loops A and D open. Seasonal water, dump station and flush toilets offline.'},
  {key:'lake-fork', id:'ridb:234054', name:'Lake Fork Campground',
   inventory:{npsTotal:90, directoryRows:83, publicListings:83},
   observation:'Campground and boat ramp closed.'}
].map(c => ({...c, point:null, routable:false,
  url:'https://www.recreation.gov/camping/campgrounds/'+c.id.slice(5),
  description:'NPS total '+c.inventory.npsTotal+'. Directory records '+c.inventory.directoryRows+
    '. Recreation.gov public listings '+c.inventory.publicListings+'. Availability and fifth-wheel fit UNKNOWN.'}));
const guidance = {
  'pine-creek':'Steep access road and limited parking. Trailer drop-off at the top. The NPS trail page lists 1.3 mi, the map lists 1.0 mi.',
  'dillon-pinnacles':'Horse-trailer parking is allowed. Fifth-wheel parking eligibility UNKNOWN.',
  'crystal-creek':'Seasonal alternate. Verify snow and access before departure.'
};
const trails = batch.candidates.filter(x=>x.kind==='hike').map(({name,key,evidence})=>{
  const distance = evidence.find(x=>x.field==='distance');
  return {id:'gunnison:'+key, key, name, region:'gunnison', point:null, routable:false,
    distance:{text:distance.quote+' one way'}, url:distance.url, guidance:guidance[key]||''};
});
const warning='Fifth-wheel fit, trailer approach clearance and trailhead access UNKNOWN. No verified driving route.';
const reference='US 50 Lake Fork Bridge reopened to two-way travel December 6, 2024. CO 92 is normally open year-round with winter snow and ice exposure. Check COtrip.';
const catalog={revision:'gunnison-20261220-draft1',area:{name:'Gunnison and Curecanti, CO',timezone:'America/Denver'},
  verified, records, trails, warning, reference, sources, winter:{asOf:verified,gateview:'Open'}};
function review({key,date}={}) {
  const camp=records.find(x=>x.key===key);
  const trail=trails.find(x=>x.key===key);
  const known=queue.some(x=>x.id.split(':').pop()===key);
  const snapshot=camp && date===verified ? camp.observation : null;
  return {key:known?key:null, status:'UNKNOWN', routable:false, point:null, arrivalId:null,
    season:'UNKNOWN', snapshot, fifthWheelFit:'UNKNOWN', trailerClearance:'UNKNOWN',
    parking:'UNKNOWN', availableSites:null, driveMinutes:null,
    guidance:[trail?.distance.text,trail?.guidance,warning].filter(Boolean).join(' ')};
}
function compare(camps,hikes,day,date) {
  const cells=camps.map(c=>hikes.map(h=>{
    const camp=records.find(r=>r.id===c.id);
    const hike=trails.find(t=>t.id===h.id);
    const observation=review({key:camp?.key,date}).snapshot;
    const access=review({key:hike?.key,date});
    return {status:'blocked',arrivalId:null,text:[observation||'Trip-date status UNKNOWN.',
      day?.towing?'Towing. Combination fit UNKNOWN.':'',access.guidance].filter(Boolean).join(' ')};
  }));
  return {cells,batches:camps.map(c=>({campground:c.id,arrivals:[]}))};
}
module.exports={catalog,review,compare};
