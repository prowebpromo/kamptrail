'use strict';
(function () {
const parking='https://www.nps.gov/arch/planyourvisit/parking.htm';
const windows='https://www.nps.gov/places/the-windows-section-trailhead.htm';
const sources=[
  ['UDOT sign inventory','https://services.arcgis.com/pA2nEVnB6tquxgOW/ArcGIS/rest/services/Sign_Faces/FeatureServer/0'],
  ['NPS shuttle plans, Dec 16, 2026','https://www.nps.gov/arch/learn/news/news12162026.htm'],
  ['Parking',parking],
  ['NPS entrance times','https://www.nps.gov/arch/planyourvisit/maps.htm'],
  ['Arches access','https://www.nps.gov/arch/planyourvisit/index.htm'],
  ['Campsite rules','https://www.nps.gov/arch/learn/management/compendium.htm'],
  ['Goose Island','https://www.blm.gov/visit/goose-island-campground'],
  ['BLM guide','https://www.blm.gov/sites/blm.gov/files/docs/2025-12/BLM%20Moab%20Visitor%20Guide%207.16.24%20PFD_0.pdf#page=2']
];
const records=[
  {key:'devils-garden',id:'ridb:234059',name:'Devils Garden Campground',point:[38.780508,-109.591439],
   url:'https://www.recreation.gov/camping/campgrounds/234059',
   description:'Main Park Road junction. Keep vehicles and trailers within campsite stripes on pavement or gravel, clear of the road. None of 51 public Recreation.gov listings explicitly identifies fifth-wheel fit.'},
  {key:'goose-island-individual',id:'osm:way:489316432',aliases:['ridb:202151','blm-facility:202151'],name:'Goose Island Campground (individual)',
   point:[38.6096526,-109.5574337],url:'https://www.recreation.gov/camping/poi/202151',
   description:'BLM lists 20 individual sites, its guide lists 19. Group sites excluded. The 40 ft guide entry does not confirm fit. South junction mapped inbound. No individual site equipment records. North junction mapped outbound only. UDOT recorded ONE WAY, STOP and DO NOT ENTER signs in August 2025. Current sign condition unverified.'}
];
const lots={
  'devils-garden-parking':'Devils Garden trailhead lot has 10 oversized spaces.',
  'windows-parking':'The Windows has 4 oversized spaces. Use the lower lot near Double Arch for oversized parking.',
  'wolfe-ranch-parking':'Wolfe Ranch has 28 oversized spaces across the street from the main lot.'
};
const trails=[
  ['landscape-arch','Landscape Arch','1.8 mi round trip','devils-garden-parking','https://www.nps.gov/places/landscape-arch-trail.htm'],
  ['delicate-arch','Delicate Arch','3 mi round trip','wolfe-ranch-parking',parking],
  ['windows','North and South Windows','1 mi round trip including Turret Arch','windows-parking',windows],
  ['double-arch','Double Arch','0.6 mi round trip','windows-parking','https://www.nps.gov/places/double-arch.htm'],
  ['turret-arch','Turret Arch','On the 1 mi Windows route. Separate distance UNKNOWN','windows-parking',windows]
].map(([key,name,text,lot,url])=>({id:'moab:'+key,region:'moab',key,name,distance:{text},lot,url,point:null}));
const warning='Fifth-wheel fit UNKNOWN. Road and trailhead access UNKNOWN. No verified driving route. Oversized space counts do not confirm fit. 2027 shuttle schedule and timed entry UNKNOWN.';
const reference='On Dec 16, 2026, NPS announced plans with Grand County for a March–June 2027 shuttle season. Exact dates, hours, stops and availability UNKNOWN. The 2026 timed-entry exemption does not establish 2027 policy. From the Arches entrance station or visitor center only (NPS): Balanced Rock 15–20 min, The Windows 25–30 min, Wolfe Ranch 30–35 min, Devils Garden 40–45 min. Campground drive times UNKNOWN.';
const catalog={revision:'moab-20261220-r3',records,trails,sources,lots,warning,reference,
  verified:'2026-12-20',inventoryReviewed:'2026-12-20',area:{name:'Moab and Arches, UT',timezone:'America/Denver'}};
const keys=new Set([...records,...trails].map(x=>x.key).concat(Object.keys(lots),'devils-garden-fork','goose-south','goose-north'));
function review({key, date, towing, oversized} = {}) {
  const row = keys.has(key);
  const issues = ['arrival_unverified', 'vehicle_fit_unknown', 'road_status_unknown'];
  if (!row) issues.push('unknown_candidate');
  if (key === 'goose-north') issues.push('mapped_exit_no_entry');
  if (key === 'goose-island-individual') issues.push('individual_inventory_conflict');
  if (towing !== false || oversized !== false) issues.push('oversize_eligibility_unknown');
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || !new Date(date).toISOString().startsWith(date)) issues.push('date_unknown');
  const trail=trails.find(h=>h.key===key);
  const guidance=trail ? lots[trail.lot]+' Vehicle eligibility and parking entrance UNKNOWN. NPS advises leaving oversized vehicles in town or at the visitor center.' : 'Access UNKNOWN.';
  return {guidance,key:row ? key : null, status:'UNKNOWN', routable:false, point:null,
    fifthWheelFit:'UNKNOWN', shuttle:'UNKNOWN', timedEntry:'UNKNOWN', issues};
}

function compare(camps,hikes,day,date) {
  const cells=camps.map(()=>hikes.map(h=>{
    const result=review({key:h.key,date,towing:day.towing});
    const text=result.guidance+' '+(day.towing?'Towing. Combination fit UNKNOWN.':day.lengthFt?'Day vehicle '+day.lengthFt+' ft. Fit UNKNOWN.':'Day vehicle length UNKNOWN.');
    return {text,status:'blocked',arrivalId:null};
  }));
  return {cells,batches:camps.map(c=>({campground:c.id,arrivals:[]}))};
}
function listing(p) {
  const ids=[p?.id,...(Array.isArray(p?.legacy_ids)?p.legacy_ids:[])];
  if(ids.includes('ridb:251841')||ids.includes('blm-facility:251841'))return;
  return records.find(c=>ids.includes(c.id)||c.aliases?.some(id=>ids.includes(id)));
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

const api={version:'2.66.5',review,catalog,compare,listing,caution,annotate};
if(typeof module!=='undefined' && module.exports) module.exports=api;
else window.KampTrailMoab=api;
})();
