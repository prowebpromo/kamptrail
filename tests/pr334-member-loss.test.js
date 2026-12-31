'use strict';
// 2.69.0: each campsite is filed and counted once, in the state whose Census boundary holds it.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {assign,run,unfiled,validateLog,bestCopy}=require('../scripts/assign-campsite-states.js');
const {CampsiteMerger,mergeState}=require('../scripts/merge_all_states.js');
const {loadBoundaries,stateOf}=require('../scripts/build-site-states.js');
const {buildHistory}=require('../scripts/build-listing-history.js');
const H=require('../listing-history.js');
const root=path.join(__dirname,'..'),BOUNDS=loadBoundaries(),DAY='2026-12-27';
function checkout(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kt-states-')),campsites=path.join(dir,'campsites'),osmDir=path.join(dir,'opencampingmap');
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));fs.mkdirSync(campsites);fs.mkdirSync(osmDir);
  const save=(file,features)=>fs.writeFileSync(file,JSON.stringify({type:'FeatureCollection',features}));
  const ridb=(facility_id,name,coordinates)=>({type:'Feature',geometry:{type:'Point',coordinates},properties:{id:'ridb:'+facility_id,facility_id:String(facility_id),name,schema_version:3,source:'recreation.gov',source_retrieved_at:'2026-12-27T10:00:00Z'}});
  const states=Object.keys(BOUNDS),inside=state=>{for(const p of BOUNDS[state])for(let i=1;i<40;i++)for(let j=1;j<40;j++){const lng=p.box[0]+(p.box[2]-p.box[0])*i/40,lat=p.box[1]+(p.box[3]-p.box[1])*j/40;if(stateOf({states:[state],lng,lat},BOUNDS)===state)return [lng,lat];}throw Error('no point in '+state);};
  states.forEach((state,i)=>save(path.join(campsites,state+'.geojson'),[ridb(1000+i,'Camp '+state,inside(state)),...(state==='PA'?[ridb(248325,'Onoville Marina Park',[-78.96785247,42.02867559])]:[])]));
  const log=path.join(dir,'outside.json'),quiet=async fn=>{const write=console.log;console.log=()=>{};try{return await fn();}finally{console.log=write;}};
  const merge=list=>quiet(async()=>{const merger=new CampsiteMerger();for(const state of list)await mergeState(state,merger,{campsitesDir:campsites,osmDir});});
  const bytes=()=>states.map(state=>fs.readFileSync(path.join(campsites,state+'_merged.geojson'),'utf8')).join('\n');
  const holders=id=>states.filter(state=>JSON.parse(fs.readFileSync(path.join(campsites,state+'_merged.geojson'),'utf8')).features.some(f=>f.properties.id===id));
  return {campsites,osmDir,states,merge,bytes,holders,assignAll:()=>run(campsites,log,DAY),log};
}
test('probe: same host, different source members',async t=>{
 const c=checkout(t);
 const pa=JSON.parse(fs.readFileSync(path.join(c.campsites,'PA.geojson')));
 const ny=JSON.parse(fs.readFileSync(path.join(c.campsites,'NY.geojson')));
 const host=pa.features.at(-1);
 ny.features.push(host);
 fs.writeFileSync(path.join(c.campsites,'NY.geojson'),JSON.stringify(ny));
 for(const [state,id] of [['NY',51],['PA',52]])fs.writeFileSync(path.join(c.osmDir,state+'.geojson'),JSON.stringify({type:'FeatureCollection',features:[{type:'Feature',geometry:host.geometry,properties:{osm_id:id,osm_type:'node',name:host.properties.name,source:'openstreetmap',tourism:'camp_site'}}]}));
 await c.merge(c.states);
 const members=()=>['NY','PA'].map(st=>JSON.parse(fs.readFileSync(path.join(c.campsites,st+'_merged.geojson'))).features.map(f=>f.properties.source_ids));
 const before=c.bytes()
 const logExists=fs.existsSync(c.log)
 try { c.assignAll() } catch(error) {
   assert.match(error.message,/osm:node:(51|52)/)
   assert.equal(c.bytes(),before)
   assert.equal(fs.existsSync(c.log),logExists)
   return
 }
 const remaining=new Set(members().flat(2))
 for(const id of ['osm:node:51','osm:node:52']) assert.ok(remaining.has(id),'lost '+id)
 const after=c.bytes()
 c.assignAll()
 assert.equal(c.bytes(),after)
})
