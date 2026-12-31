'use strict';
// 2.69.0: each campsite is filed and counted once, in the state whose Census boundary holds it.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {assign,run,unfiled,validateLog,bestCopy}=require('../scripts/assign-campsite-states.js');
const {CampsiteMerger,mergeState}=require('../scripts/merge_all_states.js');
const {loadBoundaries,stateOf}=require('../scripts/build-site-states.js');
const {buildHistory}=require('../scripts/build-listing-history.js');
const H=require('../listing-history.js');
const root=path.join(__dirname,'..'),BOUNDS=loadBoundaries(),DAY='2026-12-27';
const rec=(id,[lng,lat],extra={})=>({type:'Feature',geometry:{type:'Point',coordinates:[lng,lat]},properties:{id,name:'Camp '+id,source_retrieved_at:'2026-12-27T10:00:00Z',source_ids:[id],...extra}});
const files=(map,all=['IL','KY','MO','NY','VT'])=>all.map(state=>({state,features:map[state]||[]}));
const where=result=>Object.fromEntries(result.collections.filter(c=>c.features.length).map(c=>[c.state,c.features.map(f=>f.properties.id)]));
// Fillers keep the out-of-country share under the safety limit.
const filler=Array.from({length:60},(_,i)=>rec('osm:node:9'+i,[-89.4+i/1000,39.8]));

test('Red Cedar Campground, once tagged Illinois, Kentucky and Missouri, is in Illinois only',()=>{
  const red=()=>rec('osm:node:14384443901',[-89.2068005,37.5974242]);
  const out=assign(files({IL:[red()],KY:[red()],MO:[red()]}),BOUNDS,undefined,DAY);
  assert.deepEqual(where(out),{IL:['osm:node:14384443901']});assert.equal(out.collections.find(c=>c.state==='IL').features[0].properties.state,'IL');
});
test('a record only a neighbour caught moves to its own state, and its id does not change',()=>{
  const out=assign(files({NY:[rec('osm:way:1043597190',[-73.4086393,44.0336094])]}),BOUNDS,undefined,DAY);
  assert.deepEqual(where(out),{VT:['osm:way:1043597190']});assert.deepEqual(out.changes.moved,[{id:'osm:way:1043597190',from:['NY'],to:'VT'}]);
});
test('a record outside all 50 states is left out and logged, and a second run changes nothing',()=>{
  const canada=rec('osm:node:899061413',[-67.5028443,45.4892773]);
  const first=assign(files({NY:[canada],IL:filler}),BOUNDS,undefined,DAY);
  assert.ok(!where(first).NY);assert.deepEqual(first.log.listings,[{id:'osm:node:899061413',name:'Camp osm:node:899061413',lat:45.4892773,lng:-67.5028443,files:['NY'],first_left_out:DAY}]);
  const second=assign(first.collections,BOUNDS,first.log,'2027-01-03');assert.deepEqual(second.log,first.log,'the log keeps its first date');assert.deepEqual(second.collections,first.collections);
  const back=assign(files({IL:filler,VT:[rec('osm:node:899061413',[-72.7,44.2])]}),BOUNDS,first.log,DAY);assert.equal(back.log.listings.length,0,'a corrected point is no longer logged');
});
test('a sudden share of records outside all states stops the step',()=>{
  assert.throws(()=>assign(files({NY:[rec('a',[-75.5,45.4])],IL:[rec('b',[-89.4,39.8])]}),BOUNDS),/outside all states; nothing written/);
  for(const bad of [{version:1,listings:[{id:'a'}]},{version:2,listings:[]},null])assert.throws(()=>validateLog(bad),/outside-50-states log/);
});
test('the fullest copy of a record is kept, then the copy from its own state',()=>{
  const p=[-89.2068005,37.5974242],a=rec('x',p,{note:'KY'}),b=rec('x',p,{note:'IL'}),c=rec('x',p,{note:'MO',source_ids:['x','ridb:1']});
  assert.equal(bestCopy([{state:'KY',feature:a},{state:'IL',feature:b}],'IL').feature.properties.note,'IL');
  assert.equal(bestCopy([{state:'KY',feature:a},{state:'IL',feature:b},{state:'MO',feature:c}],'IL').feature.properties.note,'MO');
});
test('a move never hides a listing the app shows today (Steck Park)',()=>{
  const at=[-89.2068005,37.5974242],camp=rec('osm:way:1',at),input=()=>files({KY:[camp,rec('k',[-85,37.5])],IL:[...filler]});
  const hides=(state,features)=>new Set(features.map(f=>f.properties.id).filter(id=>!(state==='IL'&&id==='osm:way:1')));
  const out=assign(input(),BOUNDS,undefined,DAY,hides);
  assert.deepEqual(out.changes.held,[{id:'osm:way:1',file:'KY',state:'IL'}]);assert.ok(where(out).KY.includes('osm:way:1'));assert.ok(!where(out).IL.includes('osm:way:1'));
  assert.equal(out.collections.find(c=>c.state==='KY').features.find(f=>f.properties.id==='osm:way:1').properties.state,'IL','it is still an Illinois listing');
  assert.deepEqual(assign(out.collections,BOUNDS,out.log,DAY,hides).collections,out.collections,'a second run holds it again');
  assert.ok(where(assign(input(),BOUNDS,undefined,DAY,(s,f)=>new Set(f.map(x=>x.properties.id)))).IL.includes('osm:way:1'),'a visible record moves');
});
test('a listing outside the 50 states is archived with a note, though its source still has it',()=>{
  const id='osm:node:899061413',f=rec(id,[-67.5028443,45.4892773],{tourism:'camp_site'}),site={id,legacy_ids:[],name:'Scott Brook Provincial Park',lat:45.4892773,lng:-67.5028443,states:['ME']};
  const args={previousIndex:{sites:[site]},currentIndex:{sites:[]},previousRecords:[{state:'ME',feature:f}],currentRecords:[{state:'ME',feature:f}],archivedAt:'2026-12-27T16:30:00Z'};
  assert.throws(()=>buildHistory(args),/Source refresh not successful/,'without the boundary log nothing is archived');
  const [row]=buildHistory({...args,outside:new Set([id])}).listings;
  assert.equal(row.reason,'no_longer_in_current_catalogue','a reason 2.68.1 pages already accept');assert.equal(row.note,'outside_50_states');assert.deepEqual(row.states,['ME']);
  assert.throws(()=>H.validateHistory({version:1,listings:[{...row,note:'other'}]}),/Invalid historical listing/);
});
test('published counts give each listing one state and add up to the number of listings',()=>{
  const read=name=>JSON.parse(fs.readFileSync(path.join(root,'data/campsites',name),'utf8')),index=read('search-index.json'),meta=read('index.json');
  assert.equal(meta.total_sites,index.sites.length);assert.equal(meta.states.reduce((n,s)=>n+s.count,0),index.sites.length);
  assert.deepEqual(index.sites.filter(s=>!stateOf(s,BOUNDS)).map(s=>s.id),[],'no listing is outside the 50 states');
  const count=new Map(meta.states.map(s=>[s.state,s.count])),ny=index.sites.filter(s=>stateOf(s,BOUNDS)==='NY').length;assert.equal(count.get('NY'),ny);
});
test('the app loads a state wherever its boundary is in view, so no border listing is missed',()=>{
  const code=fs.readFileSync(path.join(root,'data-loader.js'),'utf8'),boxes=vm.runInNewContext('('+code.match(/const STATE_BOUNDS = (\{[\s\S]*?\n  \})/)[1]+')');
  for(const [state,polys] of Object.entries(BOUNDS)){if(state==='AK'||state==='HI')continue;const b=boxes[state];
    for(const p of polys)assert.ok(p.box[0]>=b.w&&p.box[1]>=b.s&&p.box[2]<=b.e&&p.box[3]<=b.n,state+' box is smaller than its boundary');}
  assert.ok(!/agencyCounts/.test(code),'agency listings are already in the state counts');
});
test('a refresh rebuilds every state file, then files records by state, then builds the index',()=>{
  const yml=fs.readFileSync(path.join(root,'.github/workflows/fetch-campsite-data.yml'),'utf8');
  const loop=yml.indexOf('for state in $STATE_INPUT; do'),done=yml.indexOf('\n          done\n',loop),a=yml.indexOf('node scripts/merge_all_states.js'),b=yml.indexOf('node scripts/assign-campsite-states.js'),c=yml.indexOf('Rebuild index from all saved merged snapshots');
  assert.ok(loop>0&&loop<done&&done<a&&a<b&&b<c);assert.ok(!yml.includes('merge_campsite_data.js --state'),'one state is never merged alone');
});
// Onoville Marina Park stands in New York, but only the Pennsylvania source holds it. A New York refresh dropped it.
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
  return {states,campsites,osmDir,save,merge,bytes,holders,assignAll:()=>run(campsites,log,DAY),log};
}
test('a refresh of one state keeps the records only a neighbour\'s source holds',async t=>{
  const c=checkout(t);await c.merge(c.states);c.assignAll();const before=c.bytes();
  assert.equal(c.states.length,50);assert.deepEqual(c.holders('ridb:248325'),['NY']);
  c.assignAll();assert.equal(c.bytes(),before,'filing again changes nothing');
  await c.merge(c.states);c.assignAll();assert.deepEqual(c.holders('ridb:248325'),['NY']);assert.equal(c.bytes(),before);
});
test('state files with a dropped record stop the step, name it and change nothing',async t=>{
  const c=checkout(t);await c.merge(c.states);c.assignAll();
  await c.merge(['NY']);const partial=c.bytes(),log=fs.readFileSync(c.log,'utf8');assert.deepEqual(c.holders('ridb:248325'),[]);
  assert.throws(c.assignAll,/1 saved source records are in no state file, for example ridb:248325 \(PA source, in NY\)\. Run scripts\/merge_all_states\.js first\. Nothing written/);
  assert.equal(c.bytes(),partial);assert.equal(fs.readFileSync(c.log,'utf8'),log);
});
// Codex review of PR 334: the check ran before filing, and filing keeps one copy of a record. What only another copy
// had absorbed was lost after the check had passed.
const member=(id,fields)=>({source_record_id:id,source:'OpenStreetMap contributors',fields});
const TWO=[-89.2068005,37.5974242];
test('source records merged into different copies of one record are all kept, as evidence only',()=>{
  const host=(id,fields,more={})=>rec('ridb:9',TWO,{type:'established',source:'recreation.gov',sources:['recreation.gov','openstreetmap'],source_ids:['ridb:9',id],member_evidence:[member(id,fields)],...more});
  const out=assign(files({IL:[host('osm:node:51',{tourism:'camp_site',fee:'yes'})],KY:[host('osm:node:52',{tourism:'caravan_site',fee:'no'},{type:'rv_park',tourism:'caravan_site',fee_status:'free',cost:0,data_conflicts:['member_fee_disagreement'],access_hold:{value:'private',source_record_id:'osm:node:52'}})]}),BOUNDS,undefined,DAY);
  assert.deepEqual(where(out),{IL:['ridb:9']});const p=out.collections.find(c=>c.state==='IL').features[0].properties;
  assert.deepEqual(p.source_ids,['ridb:9','osm:node:51','osm:node:52']);assert.deepEqual(p.member_evidence.map(row=>row.source_record_id),['osm:node:51','osm:node:52']);
  assert.deepEqual(out.changes.attached,[{id:'osm:node:52',host:'ridb:9'}]);
  assert.equal(p.type,'established');for(const field of ['tourism','fee_status','cost'])assert.ok(!(field in p),field+' stays with the member');
  assert.deepEqual(p.data_conflicts,['member_fee_disagreement']);assert.deepEqual(p.access_hold,{value:'private',source_record_id:'osm:node:52'},'a private member still holds the listing back');
  assert.deepEqual(assign(out.collections,BOUNDS,out.log,DAY).collections,out.collections,'a second run changes nothing');
});
test('a fuller copy at an older point still gives its members to the newest copy',()=>{
  const older=rec('x',TWO,{source_ids:['x','osm:node:51']}),newer=rec('x',[TWO[0]+0.0001,TWO[1]],{source_retrieved_at:'2026-12-28T10:00:00Z'});
  const [f]=assign(files({IL:[older],KY:[newer]}),BOUNDS,undefined,DAY).collections.find(c=>c.state==='IL').features;
  assert.equal(f.geometry.coordinates[0],TWO[0]+0.0001);assert.deepEqual(f.properties.source_ids,['x','osm:node:51']);
});
test('a member that another record holds is not attached twice',()=>{
  const out=assign(files({IL:[rec('x',TWO),rec('osm:node:51',[-89.5,39.8])],KY:[rec('x',TWO,{source_retrieved_at:'2026-12-20T10:00:00Z',source_ids:['x']}),rec('y',[-85,37.5],{source_ids:['y','osm:node:52']})],MO:[rec('x',[TWO[0]+0.0001,TWO[1]],{source_retrieved_at:'2026-12-20T10:00:00Z',source_ids:['x','osm:node:51','osm:node:52']})]}),BOUNDS,undefined,DAY);
  assert.deepEqual(out.collections.find(c=>c.state==='IL').features.find(f=>f.properties.id==='x').properties.source_ids,['x']);assert.deepEqual(out.changes.attached,[]);
});
test('a source record inside a state, merged into one across the border, is filed on its own',()=>{
  const inside=[-72.5,45.008],across=[-72.5,45.0085],raw={type:'Feature',geometry:{type:'Point',coordinates:inside},properties:{id:'osm:node:7',osm_id:7,osm_type:'node',name:'Border Camp',tourism:'camp_site',source:'openstreetmap'}};
  assert.equal(stateOf({states:['VT'],lng:inside[0],lat:inside[1]},BOUNDS),'VT');assert.equal(stateOf({states:['VT'],lng:across[0],lat:across[1]},BOUNDS),'');
  const input=files({VT:[rec('ridb:5',across,{source_ids:['ridb:5','osm:node:7']})],IL:filler}),sources=[{state:'VT',features:[raw]}];
  const out=assign(input,BOUNDS,undefined,DAY,null,sources);
  assert.deepEqual(where(out).VT,['osm:node:7']);assert.deepEqual(out.log.listings.map(row=>row.id),['ridb:5']);assert.deepEqual(out.changes.alone,[{id:'osm:node:7',state:'VT'}]);
  const p=out.collections.find(c=>c.state==='VT').features[0].properties;assert.equal(p.state,'VT');assert.equal(p.tourism,'camp_site');assert.deepEqual(p.source_ids,['osm:node:7']);assert.deepEqual(p.sources,['openstreetmap']);
  assert.deepEqual(assign(out.collections,BOUNDS,out.log,DAY,null,sources).collections,out.collections);
});
test('on 50 files, two copies that absorbed different members lose neither, and a second run changes no byte',async t=>{
  const c=checkout(t),point=[-78.96785247,42.02867559];
  const osm=(osm_id,coordinates)=>({type:'Feature',geometry:{type:'Point',coordinates},properties:{id:'osm:node:'+osm_id,osm_id,osm_type:'node',name:'Onoville Marina Park',tourism:'camp_site',source:'openstreetmap'}});
  const hold=JSON.parse(fs.readFileSync(path.join(c.campsites,'PA.geojson'),'utf8')).features.at(-1);
  const ny=JSON.parse(fs.readFileSync(path.join(c.campsites,'NY.geojson'),'utf8')).features;c.save(path.join(c.campsites,'NY.geojson'),[...ny,hold]);
  c.save(path.join(c.osmDir,'NY.geojson'),[osm(51,point)]);c.save(path.join(c.osmDir,'PA.geojson'),[osm(52,[point[0]+0.0001,point[1]])]);
  await c.merge(c.states);c.assignAll();const once=c.bytes();
  const p=JSON.parse(fs.readFileSync(path.join(c.campsites,'NY_merged.geojson'),'utf8')).features.find(f=>f.properties.id==='ridb:248325').properties;
  assert.deepEqual([...p.source_ids].sort(),['osm:node:51','osm:node:52','ridb:248325']);assert.deepEqual(c.holders('ridb:248325'),['NY']);
  c.assignAll();assert.equal(c.bytes(),once);
});
test('if filing would still drop a source record, nothing is written',async t=>{
  const c=checkout(t);await c.merge(c.states);const before=c.bytes();
  // Stands in for any future fault in filing: the final state files are missing one record.
  const real=Array.prototype.sort;t.after(()=>{Array.prototype.sort=real;});
  Array.prototype.sort=function(...args){const out=real.apply(this,args);const i=out.findIndex?.(f=>f?.properties?.id==='ridb:248325'&&f.properties.state==='NY');if(i>=0)out.splice(i,1);return out;};
  let error;try{c.assignAll();}catch(e){error=e;}finally{Array.prototype.sort=real;}
  assert.match(error?.message||'',/1 saved source records would be dropped by filing, for example ridb:248325 \(PA source, in NY\)\. Nothing written\./);
  assert.equal(c.bytes(),before);assert.ok(!fs.existsSync(c.log));
});
test('a merged member counts as held, and a record outside the 50 states is not reported',()=>{
  const source=[{state:'NY',features:[rec('osm:node:1',[-75,43]),rec('osm:node:2',[-75.5,45.4]),rec('osm:node:3',[-75.1,43])]}];
  assert.deepEqual(unfiled(source,[{state:'NY',features:[rec('ridb:9',[-75,43],{source_ids:['ridb:9','osm:node:1']})]}],BOUNDS),[{id:'osm:node:3',source:'NY',state:'NY'}]);
});
