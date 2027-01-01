'use strict';
// Two short national lists for the map: dump stations reported free, and RV water fills reported drinkable.
// Built from the served OpenStreetMap services and the Boondock or Bust reviews each time a release is packaged
// (and by the local server), so the lists cannot drift from either source. Nothing here is fetched.
//
// A place is listed only when its own record says so. An unknown, missing or conditional fee is never free.
const fs=require('node:fs'),path=require('node:path');
const Services=require('../services.js');
const Pages=require('./build-service-pages.js');
const {nearestPlace}=require('./build-state-pages.js').helpers;
const root=path.resolve(__dirname,'..');
const OPEN=new Set(['yes','permissive']);
// "Free per Recreation.gov." counts. "Free for registered campers. $10 for others." does not.
const FREE=/^(?:free|no charge|complimentary)\b/i;
const CONDITION=/\$|\b(?:guests?|campers?|customers?|members?|residents?|registered|reservations?|stay|camping|festival|purchase|fuel|except|unless|otherwise|only|entry|entrance|fees?|pass(?:es)?|permits?)\b/i;
// A marina or yacht club pump-out serves boats. Its tag does not show that an RV can reach it.
const BOATS=/\b(?:marina|marine|yacht|boat|landing|harbou?r|pump[- ]?out)\b/i;
const WELL=/\bwell$/i;
const access=item=>{const v=String(item.tags.access||'').trim().toLowerCase();return !v?'not_stated':OPEN.has(v)?'public':null;};

// Returns the basis for calling this dump station free, or null.
function freeDump(item,review){
  if(!item.categories.includes('dump'))return null;
  if(review){
    if(['campers_only','restricted'].includes(review.access)||review.status==='closed'&&review.closure_type!=='seasonal')return null;
    // A reviewed price decides the question, whatever the map tag says.
    if(review.price)return FREE.test(review.price)&&!CONDITION.test(review.price)?{basis:'review',access:review.access==='public'?'public':'not_stated'}:null;
    // The operator's page was read and does not say that a visitor may use it. A map tag is not enough to send one there.
    if(review.access!=='public'||/\$/.test(review.notes||''))return null;
  }
  const t=item.tags,own=access(item);
  // On a campground record "fee=no" describes the campground, so only a dump station's own record counts.
  if(t.fee!=='no'||t.amenity!=='sanitary_dump_station'||t.tourism||!own)return null;
  if(t.charge&&!/^(?:0|free|no)$/i.test(t.charge)||t['access:conditional']||['customers','no'].includes(t.sanitary_dump_station))return null;
  if(BOATS.test(item.name)||BOATS.test(t.operator||''))return null;
  return {basis:'osm',access:review?.access==='public'?'public':own};
}
// amenity=water_point is the tag for filling an RV tank. waterway=water_point is for boats, and drinking fountains,
// bottle refills and a dump station's rinse tap are not in this category at all.
function drinkableFill(item){
  if(!item.categories.includes('water'))return null;
  const t=item.tags,own=access(item);
  if(t.amenity!=='water_point'||t.drinking_water!=='yes'||!own||t['access:conditional'])return null;
  if(Pages.notFillable({id:item.id,name:item.name,drinking:t.drinking_water,access:t.access})||WELL.test(item.name)||BOATS.test(item.name))return null;
  return {basis:'osm',access:own};
}
function meters(a,b){return Services.distance(a.coordinates,b.coordinates)*1609.344;}
function row(kind,item,found,review,manifest){
  const t=item.tags,source=manifest.coverage.find(c=>c.region===item.source_region);
  const near=nearestPlace({lat:item.coordinates[1],lng:item.coordinates[0]});
  const out={kind,id:item.id,coordinates:item.coordinates,state:item.states[0],access:found.access,basis:found.basis,
    checked:found.basis==='review'?review.reviewed:String(item.retrieved_at||source.retrieved_at).slice(0,10)};
  const name=item.name||review?.name;if(name)out.name=name;
  if(near)out.near=near;
  if(!name){const camp=Pages.landmark({lat:item.coordinates[1],lng:item.coordinates[0]});if(camp)out.beside=camp;}
  if(kind==='water'){if(['yes','no'].includes(t.fee))out.fee=t.fee;if(t.charge)out.charge=t.charge;}
  const hours=review?.hours||t.opening_hours;if(hours)out.hours=hours;
  if(review?.status==='closed')out.closed='seasonal';
  if(found.basis==='review'&&review.source_url)out.source_url=review.source_url;
  return out;
}
function build(items,manifest,reviews){
  const rows=[];
  for(const item of items){
    const review=Object.hasOwn(reviews.records,item.id)?reviews.records[item.id]:null;
    const dump=freeDump(item,review),water=drinkableFill(item);
    if(dump)rows.push(row('dump',item,dump,review,manifest));
    if(water)rows.push(row('water',item,water,null,manifest));
  }
  // Several pins at one plaza are one stop. Keep the best-evidenced pin and say how many there are.
  rows.sort((a,b)=>(a.basis==='review'?0:1)-(b.basis==='review'?0:1)||(a.name?0:1)-(b.name?0:1)||(a.id<b.id?-1:1));
  const kept=[];
  for(const r of rows){const same=kept.find(k=>k.kind===r.kind&&meters(k,r)<=100);if(same)same.pins=(same.pins||1)+1;else kept.push(r);}
  kept.sort((a,b)=>a.kind<b.kind?-1:a.kind>b.kind?1:a.id<b.id?-1:1);
  return Services.validateFinders({version:1,snapshot_id:manifest.snapshot_id,reviews_at:reviews.retrieved_at,items:kept});
}
function load(dir=path.join(root,'data/services')){
  const read=f=>JSON.parse(fs.readFileSync(path.join(dir,f),'utf8')),manifest=Services.validateManifest(read('index.json'));
  return build(manifest.shards.filter(s=>s.counts.dump||s.counts.water).flatMap(s=>read(s.url).items),manifest,Services.validateReviews(read('dump-reviews.json')));
}
module.exports={build,load,freeDump,drinkableFill};
if(require.main===module){const d=load();for(const k of ['dump','water']){const x=d.items.filter(i=>i.kind===k);console.log(k,x.length,'places',x.filter(i=>i.basis==='review').length,'reviewed',Buffer.byteLength(JSON.stringify(x)),'bytes');}}
