'use strict';
(function(){
const junctions={
  "lake-fork-turn": [
    38.4535345,
    -107.3270322
  ],
  "elk-creek-turn": [
    38.4700589,
    -107.1635176
  ],
  "elk-creek-camp-road": [
    38.4657533,
    -107.1666551
  ]
};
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
].map(c => {
  const elk=c.key==='elk-creek';
  const referencePoint=junctions[c.key+'-turn'];
  const turn=(elk?'US 50 at Elk Creek Main Road':'CO 92 at Lake Fork')+' ('+referencePoint.join(', ')+')'+
    (elk?'. Internal campground turn ('+junctions['elk-creek-camp-road'].join(', ')+')':'');
  const n=c.inventory;
  return {...c,referencePoint,point:null,routable:false,
    url:'https://www.recreation.gov/camping/campgrounds/'+c.id.slice(5),
    description:'Mapped reference only. '+turn+'. Signage unconfirmed. NPS total '+n.npsTotal+
      '. Directory records '+n.directoryRows+'. Recreation.gov public listings '+n.publicListings+'. Explicit fifth-wheel listings 0. Fit UNKNOWN. '+
      (elk?'Three directory records are host or management entries. ':'')+
      'Unexplained NPS to directory gap: '+(n.npsTotal-n.directoryRows)+'. Counts do not show availability. Winter report '+verified+': '+c.observation};
});
const guidance = {
  'pine-creek':'Steep access road and limited parking. Trailer drop-off at the top. The NPS trail page lists 1.3 mi, the map lists 1.0 mi.',
  'dillon-pinnacles':'Horse-trailer parking is allowed. Fifth-wheel parking eligibility UNKNOWN.',
  'crystal-creek':'Seasonal alternate. Verify snow and access before departure.'
};
const trails=[
  [
    "neversink",
    "Neversink",
    "0.5 mi"
  ],
  [
    "pine-creek",
    "Pine Creek",
    "1.3 mi"
  ],
  [
    "dillon-pinnacles",
    "Dillon Pinnacles",
    "1.9 mi"
  ],
  [
    "curecanti-creek",
    "Curecanti Creek",
    "2.0 mi"
  ],
  [
    "crystal-creek",
    "Crystal Creek",
    "1.5 mi"
  ]
].map(([key,name,miles])=>({
  id:'gunnison:'+key, key, name, region:'gunnison', point:null, routable:false,
  distance:{text:miles+' one way'}, url:key==='pine-creek'?sources.pine:sources.map, guidance:guidance[key]||''
}));
const warning='Fifth-wheel fit UNKNOWN. Trailer approach clearance and trailhead access UNKNOWN. No verified driving route. Campground-to-trailhead drive times UNKNOWN. 2027 seasonal dates UNKNOWN.';
const reference='US 50 Lake Fork Bridge reopened to two-way travel December 6, 2024. CO 92 normally stays open year-round. Expect winter snow and ice. East Portal Road only: NPS prohibits vehicles over 22 ft including trailers. This limit does not establish trailer clearance on US 50 or CO 92. Check COtrip. Winter report '+verified+': Gateview open. Check current conditions before departure.';
const catalog={revision:'gunnison-20261220-r2',area:{name:'Gunnison and Curecanti, CO',timezone:'America/Denver'},
  verified, inventoryReviewed:verified, records, trails, warning, reference, junctions,
  sources:[['Elk Creek',sources.elk],['Lake Fork',sources.lake],['NPS conditions',sources.winter],
    ['NPS inventory',sources.compendium],['CDOT bridge',sources.bridge],['CO 92',sources.highway],
    ['NPS East Portal Road','https://www.nps.gov/blca/learn/upload/East_Portal_English_2026_508-2.pdf#page=1'],['COtrip','https://www.cotrip.org/'],['Hikes',sources.hiking],['Trail map',sources.map],
    ['Pine Creek',sources.pine],['Horse trailers',sources.horses],
    ['Elk directory','https://campsiteatlas.com/campgrounds/234053/'],['Lake directory','https://campsiteatlas.com/campgrounds/234054/']],
  winter:{asOf:verified,gateview:'Open'}};
function review({key,date}={}) {
  const camp=records.find(x=>x.key===key);
  const trail=trails.find(x=>x.key===key);
  const known=!!camp || !!trail || Object.hasOwn(junctions,key);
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
    return {status:'blocked',arrivalId:null,text:[observation||'Trip-date status UNKNOWN.',
      day?.lengthFt?'Day vehicle '+day.lengthFt+' ft. Fit UNKNOWN.':'Day vehicle length UNKNOWN.',
      day?.towing?'Towing. Combination fit UNKNOWN.':'',hike?.guidance].filter(Boolean).join(' ')};
  }));
  return {cells,batches:camps.map(c=>({campground:c.id,arrivals:[]}))};
}
function listing(p){
  const ids=[p?.id,...(Array.isArray(p?.legacy_ids)?p.legacy_ids:[])];
  return records.find(c=>ids.includes(c.id));
}
function unknownFit(p,criteria){
  return criteria?.type==='fifth_wheel' && !!listing(p);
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

const api={version:'2.67.0',unknownFit,review,catalog,compare,listing,caution,annotate};
if(typeof module!=='undefined' && module.exports) module.exports=api;
else window.KampTrailGunnison=api;
})();
