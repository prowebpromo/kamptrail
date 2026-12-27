'use strict';
// 2.69.0: each campsite is filed and counted once, in the state whose Census boundary holds it.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {assign,validateLog,bestCopy}=require('../scripts/assign-campsite-states.js');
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
test('the weekly refresh files records by state before it builds the index',()=>{
  const yml=fs.readFileSync(path.join(root,'.github/workflows/fetch-campsite-data.yml'),'utf8');
  const a=yml.indexOf('node scripts/merge_campsite_data.js --state'),b=yml.indexOf('node scripts/assign-campsite-states.js'),c=yml.indexOf('Rebuild index from all saved merged snapshots');
  assert.ok(a>0&&a<b&&b<c);
});
