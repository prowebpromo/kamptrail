'use strict';
// 2.68.0: Boondock or Bust's reviewed dump station facts, attached to the exact OpenStreetMap station.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash,webcrypto}=require('node:crypto');
const S=require('../services.js'),B=require('../scripts/build-dump-reviews.js');
const root=path.resolve(__dirname,'..'),stamp='2026-01-01T00:00:00Z';
const station=(id,coordinates,over={})=>({id:`osm:${over.type||'node'}:${id}`,osm_type:over.type||'node',osm_id:String(id),osm_version:1,edited_at:stamp,coordinates,name:over.name||'',categories:over.categories||['dump'],tags:over.tags||{amenity:'sanitary_dump_station'},states:['UT'],source_region:'UT'});
const finder=(id,lng,lat,over={})=>({id:'wt-'+id,name:'Reviewed park dump station',lat,lon:lng,services:['dump'],access:'unknown',price:'Price not reported.',hours:'Hours and seasonal access not reported.',notes:'Checked with the park.',source:B.EDITORIAL,source_url:'https://example.gov/park',snapshot:'2026-12-26',original_source:'osm',source_record_id:id,status:'listed',...over});
const filler=Array.from({length:5000},(_,i)=>({id:'x'+i,source:'other',services:['jug_refill'],status:'listed'}));
const feed=(...records)=>({revision:3,records:[...filler,...records]});

test('a review attaches by the OSM id or by the same source point, and never by nearness or name',()=>{
  const items=[station(11,[-111.5,40.5],{type:'way'}),station(12,[-111.4,40.4]),station(13,[-111.3,40.3],{name:'Reviewed park dump station'})];
  const {records,counts}=B.build(feed(
    finder('osm_w11',-111.6,40.6),                 // own id, a different point for the same element
    finder('dump_aa',-111.4,40.4),                 // same OSM point to six decimals
    finder('dump_bb',-111.300002,40.3)),items);    // about 17 cm away with the same name: not the same point
  assert.deepEqual(Object.keys(records),['osm:node:12','osm:way:11']);
  assert.equal(records['osm:way:11'].match,'osm_id');assert.equal(records['osm:node:12'].match,'source_point');
  assert.deepEqual(counts,{reviewed:3,osm_id:1,source_point:1,not_served:1,conflicting:0});
});
test('an id with another element type, a shared point, a non-OSM point and two claims are all refused',()=>{
  const items=[station(11,[-111.5,40.5]),station(12,[-111.4,40.4]),station(14,[-111.2,40.2]),station(15,[-111.2,40.2]),station(16,[-111.1,40.1])];
  const {records}=B.build(feed(
    finder('osm_w11',-111.5,40.5),                                                     // way 11 is not node 11, even at its point
    finder('dump_aa',-111.4,40.4),{...finder('dump_ab',-111.4,40.4),source:'other'},   // two finder records on one point
    finder('dump_cc',-111.2,40.2),                                                     // two stations on one point
    finder('dump_dd',-111.1,40.1,{original_source:'usace_recreation'})),items);
  assert.deepEqual(records,{});
  const alone=(items,...more)=>B.build(feed(finder('dump_ee',-111.6,40.6),...more),items).records;
  assert.equal(Object.keys(alone([station(20,[-111.6,40.6])])).length,1,'control: a lone node at the point matches');
  assert.deepEqual(alone([station(20,[-111.6,40.6],{type:'way'})]),{},'a way centre is not a source point');
  assert.deepEqual(alone([station(20,[-111.6,40.6]),station(21,[-111.6,40.6],{categories:['water']})]),{},'another served element on the point');
  assert.deepEqual(alone([station(20,[-111.6,40.6])],finder('fed_1',-111.6,40.6,{original_source:'usace_recreation'})),{},'a finder record from another source on the point');
  const twice=B.build(feed(finder('osm_11',-111.5,40.5),{...finder('osm_11',-111,40),id:'wt-other',status:'closed'}),items);
  assert.deepEqual(twice.records,{});assert.equal(twice.counts.conflicting,2);
});
test('only reviewed dump records are read, placeholders are not evidence, and unlisted fields never travel',()=>{
  const items=[1,2,3,4].map(n=>station(n,[-111-n/10,40]));
  const {records}=B.build(feed(
    finder('osm_1',0,0,{status:'closed',closure_type:'seasonal',closure_effective_date:'2026-11-01',private_notes:'secret',closure_reason:'secret',price:'Source fee field: yes. Confirm current price.'}),
    finder('osm_2',0,0,{source:'WhimTrav'}),finder('osm_3',0,0,{status:'review'}),finder('osm_4',0,0,{services:['tank_fill']})),items);
  assert.deepEqual(records,{'osm:node:1':{match:'osm_id',finder_id:'wt-osm_1',status:'closed',access:'unknown',reviewed:'2026-12-26',name:'Reviewed park dump station',notes:'Checked with the park.',closure_type:'seasonal',closure_effective_date:'2026-11-01',source_url:'https://example.gov/park'}});
});
test('a record corrected in the finder\'s field editor counts as reviewed, and is dated by the day its page was read',()=>{
  const items=[1,2,3,4,5,6].map(n=>station(n,[-111-n/10,40])),edited={source:'WhimTrav / osm',snapshot:'2026-12-02',notes:'The park lists a dump station. Read 2026-12-29.'};
  const {records}=B.build(feed(
    finder('osm_1',0,0,edited),
    finder('osm_2',0,0,{...edited,source_url:'https://whimtrav.com/open-data'}),   // still the import's own link
    finder('osm_3',0,0,{...edited,notes:'Read 2026-12-29. Call first.'}),          // the read date does not close the notes
    finder('osm_4',0,0,{...edited,notes:'Read 2026-02-30x.'}),
    finder('osm_5',0,0,{...edited,source:'Somebody else'}),
    finder('osm_6',0,0,{notes:'County rules say campers only. Read 2026-12-29.'})),items);   // an editorial review corrected later
  assert.deepEqual(Object.keys(records),['osm:node:1','osm:node:6']);
  assert.equal(records['osm:node:1'].reviewed,'2026-12-29');assert.equal(records['osm:node:6'].reviewed,'2026-12-29');
});
test('a short feed or duplicate ids stop the build',()=>{
  assert.throws(()=>B.build({records:[]},[]),/Finder feed/);assert.throws(()=>B.build(feed(filler[0]),[]),/duplicate/);
});
test('the shipped file is valid, every review belongs to a served dump station, and it holds public fields only',()=>{
  const raw=fs.readFileSync(path.join(root,'data/services/dump-reviews.json')),data=S.validateReviews(JSON.parse(raw));
  assert.ok(raw.length<=S.REVIEW_LIMIT);assert.equal(B.encode(data),raw.toString());
  const index=JSON.parse(fs.readFileSync(path.join(root,'data/services/index.json'),'utf8')),served=new Set(index.shards.flatMap(s=>JSON.parse(fs.readFileSync(path.join(root,'data/services',s.url),'utf8')).items).filter(i=>i.categories.includes('dump')).map(i=>i.id));
  // A weekly run may keep saved reviews while the snapshot moves on. A few may then have no station, never many.
  const orphans=Object.keys(data.records).filter(id=>!served.has(id));assert.ok(orphans.length<=data.count*0.1,`${orphans.length} of ${data.count} reviews have no served station`);
  assert.doesNotMatch(raw.toString(),/private_notes|closure_reason|closure_review_date|last_edited|editor|field_verifications/);
});
test('the schema refuses bad identities, links, dates, unknown fields and a closure on a listed station',()=>{
  const base=()=>B.wrap({revision:1},{'osm:node:1':{match:'osm_id',finder_id:'wt-1',status:'listed',access:'public',reviewed:'2026-12-26'}},'2026-12-26T00:00:00Z');
  assert.ok(base());
  for(const change of [d=>{d.count=2;},d=>{d.records={'osm:thing:1':d.records['osm:node:1']};},d=>{d.records['osm:node:1'].source_url='javascript:alert(1)';},d=>{d.records['osm:node:1'].source_url='http://example.gov';},d=>{d.records['osm:node:1'].reviewed='2026-02-30';},d=>{d.records['osm:node:1'].closure_type='seasonal';},d=>{d.records['osm:node:1'].editor='x';},d=>{d.records['osm:node:1'].notes='x'.repeat(901);},d=>{d.source.url='https://elsewhere.example/';}]){const d=base();change(d);assert.throws(()=>S.validateReviews(d),/Invalid services review/);}
});

const sha=s=>createHash('sha256').update(s).digest('hex'),bounds={south:40.1,west:-111.9,north:40.9,east:-111.1};
function client(items,reviews,{fail=false}={}){
  const snapshot='a'.repeat(24),raw=JSON.stringify({version:2,snapshot_id:snapshot,shard_id:'cell',items}),counts=Object.fromEntries(Object.keys(S.categories).map(k=>[k,items.filter(i=>i.categories.includes(k)).length]));
  const manifest={version:2,snapshot_id:snapshot,generated_at:stamp,source:{name:'OpenStreetMap contributors',license:'ODbL-1.0',copyright_url:'https://www.openstreetmap.org/copyright'},total:items.length,coverage:[{region:'UT',kind:'geofabrik',url:'https://download.geofabrik.de/north-america/us/utah-latest.osm.pbf',extract_timestamp:stamp,retrieved_at:stamp,sha256:'b'.repeat(64),license:'ODbL-1.0',categories:Object.keys(S.categories),count:items.length}],shards:[{id:'cell',url:`snapshots/${snapshot}/cell.json`,bbox:[-112,40,-111,41],sha256:sha(raw),bytes:Buffer.byteLength(raw),count:items.length,counts}]};
  const files={'index.json':JSON.stringify(manifest),[`snapshots/${snapshot}/cell.json`]:raw,'dump-reviews.json':JSON.stringify(reviews)},calls=[],store=new Map(),state={fail};
  const caches={open:async()=>({match:async u=>store.get(typeof u==='string'?u:u.url)?.clone(),put:async(u,r)=>{store.set(u,r.clone());},delete:async u=>store.delete(typeof u==='string'?u:u.url),keys:async()=>[...store.keys()].map(url=>({url}))})};
  const env={location:{href:'https://example.test/app/'},navigator:{onLine:true},crypto:webcrypto,caches,fetch:async url=>{const name=new URL(url).pathname.replace('/app/data/services/','');calls.push(name);return state.fail&&name==='dump-reviews.json'?new Response('no',{status:503}):new Response(files[name]);}};
  return{env,calls,state,files,store,make:()=>S.createClient(env)};
}
const reviews=B.wrap({revision:1},{
  'osm:node:1':{match:'osm_id',finder_id:'wt-1',status:'closed',access:'public',reviewed:'2026-12-26',name:'Hill Park dump station',hours:'Camping season May 1 to October 15.',closure_type:'seasonal',closure_effective_date:'2026-10-16',source_url:'https://example.gov/hill'},
  'osm:node:2':{match:'osm_id',finder_id:'wt-2',status:'listed',access:'campers_only',reviewed:'2026-12-25',price:'$5.'}},'2026-12-26T00:00:00Z');
const three=[station(1,[-111.5,40.5],{categories:['dump','water'],tags:{amenity:'sanitary_dump_station',waterway:'water_point'}}),station(2,[-111.4,40.5],{name:'Own name'}),station(3,[-111.3,40.5])];

test('reviews lead the evidence, name a blank station, keep a given name, and leave unreviewed stations unchanged',async()=>{
  const c=client(three,reviews),k=c.make(),r=await k.loadBounds(bounds),[a,b,d]=r.items;
  assert.equal(a.name,'Hill Park dump station');assert.equal(b.name,'Own name');assert.equal(d.review,undefined);
  assert.match(k.describe(a,r.manifest),/^Dump station closed for the season · Boondock or Bust review, 2026-12-26 · Season and hours: Camping season/);
  assert.match(k.describe(b,r.manifest),/^Dump station for registered campers only · Boondock or Bust review, 2026-12-25 · Price: \$5\./);
  assert.doesNotMatch(k.describe(d,r.manifest),/Boondock/);assert.doesNotMatch(k.describeSource(a,r.manifest),/Boondock/);
  assert.match(k.feature(a,r.manifest).properties.service_evidence,/closed for the season/,'a saved stop keeps the closure');
  assert.ok(k.dumpClosed(a)&&!k.dumpClosed(b)&&!k.dumpClosed(d));assert.doesNotMatch(r.message,/could not load/);
});
test('no dump station in view means no review request',async()=>{
  const c=client([station(9,[-111.5,40.5],{categories:['water'],tags:{amenity:'water_point'}})],reviews);await c.make().loadBounds(bounds);
  assert.ok(!c.calls.includes('dump-reviews.json'));
});
test('stations still show when reviews cannot load, the status says so, and a later search recovers',async()=>{
  const c=client(three,reviews,{fail:true}),k=c.make(),r=await k.loadBounds(bounds);
  assert.equal(r.items.length,3);assert.ok(r.items.every(i=>!i.review));assert.match(r.message,/closures could not load/);
  c.state.fail=false;const again=await k.loadBounds(bounds);assert.equal(again.items[0].review.status,'closed');assert.doesNotMatch(again.message,/could not load/);
});
test('offline uses the saved reviews, and a tampered copy is refused',async()=>{
  const c=client(three,reviews),k=c.make();await k.loadBounds(bounds);await k._cacheSettled();c.env.navigator.onLine=false;
  assert.equal((await c.make().loadBounds(bounds)).items[0].review.status,'closed');
  const url='https://example.test/app/data/services/dump-reviews.json',saved=c.store.get(url);c.store.set(url,new Response((await saved.clone().text()).replace('"closed"','"listed"'),{headers:saved.headers}));
  const r=await c.make().loadBounds(bounds);assert.equal(r.items[0].review,undefined);assert.match(r.message,/closures could not load/);
});
test('an invalid live review file is refused whole',async()=>{
  const bad=structuredClone(reviews);bad.records['osm:node:1'].source_url='javascript:alert(1)';
  const r=await client(three,bad).make().loadBounds(bounds);assert.ok(r.items.every(i=>!i.review));assert.match(r.message,/closures could not load/);
});
test('nearby offers an open dump station before a nearer closed one, and other services there still count',()=>{
  const vm=require('node:vm'),context={console,URL,AbortController,setTimeout,clearTimeout,document:{addEventListener(){},createElement:()=>({}),querySelectorAll:()=>[]},addEventListener(){},KampTrailServices:S};context.window=context;vm.createContext(context);vm.runInContext(fs.readFileSync(path.join(root,'data-loader.js'),'utf8'),context);
  const items=three.map(i=>S.attachReview(i,reviews)),near=context.KampTrailData.nearestServices;
  for(const order of [items,[...items].reverse()]){const best=near(order,40.5,-111.5,['dump','water']);assert.equal(best.dump.item.id,'osm:node:2');assert.equal(best.water.item.id,'osm:node:1');}
  assert.equal(near([items[0]],40.5,-111.5,['dump']).dump.item.id,'osm:node:1','a closed station is still shown, marked, when it is the only one');
});
test('state dump station pages show each review beside its station and never call one live',()=>{
  // A fixed review on a served Wisconsin station, so a later refresh of the real file cannot change this result.
  const index=JSON.parse(fs.readFileSync(path.join(root,'data/services/index.json'),'utf8')),ids=index.shards.flatMap(s=>JSON.parse(fs.readFileSync(path.join(root,'data/services',s.url),'utf8')).items).filter(i=>i.categories.includes('dump')&&i.states[0]==='WI').map(i=>i.id).slice(0,2);
  const one=reviews.records['osm:node:1'],two=reviews.records['osm:node:2'],fixed=B.wrap({revision:1},{[ids[0]]:{...one,name:'<b>Hill</b> Park'},[ids[1]]:two},'2026-12-26T00:00:00Z');
  const pages=require('../scripts/build-service-pages.js').build({reviews:fixed}),html=pages.files.get('rv-dump-stations/wisconsin.html');
  assert.match(html,/<td>Closed for the season, December 26, 2026<\/td>/);assert.match(html,/<td>Registered campers only, December 25, 2026<\/td>/);assert.match(html,/<td>Not reviewed<\/td>/);
  assert.match(html,/has reviewed 2 of these \d+ stations/);assert.match(html,/It marks 1 closed, out of season or withdrawn/);assert.match(html,/A review is not a live status/);assert.doesNotMatch(html,/<b>Hill/);
  assert.doesNotMatch(pages.files.get('rv-dump-stations/ohio.html'),/id="reviews"/,'no claim of reviews where there are none');
  for(const [rel,page] of pages.files)if(rel.startsWith('rv-water-fill/'))assert.doesNotMatch(page,/id="reviews"|scope="col">Review/,rel);
});

// 2.68.1: an unreviewed pin next to a closed station points at that review and stays unreviewed.
const north=m=>40.5+m/111195.08;
const pins=[station(1,[-111.5,40.5],{name:'Closed one'}),station(2,[-111.5,north(30)]),station(3,[-111.5,north(99.6)]),station(4,[-111.5,north(101)]),station(5,[-111.5,north(-40)]),station(6,[-111.5,north(20)],{categories:['water'],tags:{amenity:'water_point'}}),station(7,[-111.5,north(60)])];
const nearFeed=()=>feed(finder('osm_1',0,0,{status:'closed',closure_type:'seasonal',closure_effective_date:'2026-11-01'}),finder('osm_5',0,0,{access:'public'}),finder('osm_7',0,0,{status:'closed'}));
test('the importer notes unreviewed dump pins within 100 m of a closed station, and nothing else',()=>{
  const {records,beside,counts}=B.build(nearFeed(),pins);
  assert.deepEqual(beside,{'osm:node:2':{id:'osm:node:1',meters:30},'osm:node:3':{id:'osm:node:7',meters:40},'osm:node:4':{id:'osm:node:7',meters:41}},'nearest closed station wins');
  assert.ok(!('osm:node:5' in beside),'a pin with its own review keeps it');assert.ok(!('osm:node:6' in beside),'a water point is not a dump station');
  assert.ok(!Object.hasOwn(records,'osm:node:2'),'the pin gets no review');assert.equal(counts.osm_id,3);
  const one=B.build(feed(finder('osm_1',0,0,{status:'closed'})),pins).beside;assert.deepEqual(Object.keys(one),['osm:node:2','osm:node:3','osm:node:5','osm:node:7'],'101 m is out of range');
  assert.deepEqual(B.build(feed(finder('osm_1',0,0)),pins).beside,{},'an open station leaves no note');
});
test('the schema refuses a note on a reviewed pin, to an open or missing station, too far, or with extra facts',()=>{
  const {records,beside}=B.build(nearFeed(),pins),make=b=>()=>B.wrap({revision:1},records,'2026-12-26T00:00:00Z',b);
  assert.ok(make(beside)());assert.ok(S.validateReviews({...make({})(),beside:undefined}),'a file from before 2.68.1 still loads');
  for(const b of [{'osm:node:5':{id:'osm:node:1',meters:40}},{'osm:node:2':{id:'osm:node:5',meters:40}},{'osm:node:2':{id:'osm:node:99',meters:40}},{'osm:node:2':{id:'osm:node:1',meters:101}},{'osm:node:2':{id:'osm:node:1',meters:30,status:'closed'}},{'bad':{id:'osm:node:1',meters:30}},[]])assert.throws(make(b),/Invalid services review neighbor/);
});
test('the note says the pin is not reviewed, gives distance and date, and never classifies the pin',async()=>{
  const {records,beside}=B.build(nearFeed(),pins),k=client(pins,B.wrap({revision:1},records,'2026-12-26T00:00:00Z',beside)).make(),r=await k.loadBounds(bounds),by=Object.fromEntries(r.items.map(i=>[i.osm_id,i]));
  assert.equal(by[2].review,undefined);assert.equal(by[2].name,'','no borrowed name');assert.ok(!k.dumpClosed(by[2]));assert.deepEqual(by[2].tags,pins[1].tags);
  assert.equal(k.reviewStatus(by[2]),'','no status of its own');assert.ok(k.matches(by[2],['dump'],false));
  assert.match(k.describe(by[2],r.manifest),/^This pin is not reviewed\. Another dump station about 100 ft away was marked closed for the season\. Boondock or Bust review, 2026-12-26\. · /);
  assert.match(k.describe(by[3],r.manifest),/about 130 ft away was marked not available\./);
  assert.match(k.feature(by[2],r.manifest).properties.service_evidence,/^This pin is not reviewed/);
  assert.deepEqual([1,2,3,4,5].map(n=>k.dumpRank(by[n])),[2,1,1,1,0]);assert.equal(by[6].beside,undefined);
});
test('nearby ranks a plain station, then a pin next to a closed one, then the closed one, and distance decides within a step',()=>{
  const vm=require('node:vm'),context={console,URL,AbortController,setTimeout,clearTimeout,document:{addEventListener(){},createElement:()=>({}),querySelectorAll:()=>[]},addEventListener(){},KampTrailServices:S};context.window=context;vm.createContext(context);vm.runInContext(fs.readFileSync(path.join(root,'data-loader.js'),'utf8'),context);
  const near=context.KampTrailData.nearestServices,closed=reviews.records['osm:node:1'],at=(id,lng,extra={})=>({...station(id,[lng,40.5]),...extra});
  const shut=at(1,-111.5,{review:closed}),twin=at(2,-111.5003,{beside:{id:'osm:node:1',meters:25,review:closed}}),farTwin=at(3,-111.4,{beside:{id:'osm:node:1',meters:25,review:closed}}),plain=at(4,-111.2),pick=list=>near(list,40.5,-111.5,['dump']).dump.item.osm_id;
  for(const flip of [x=>x,x=>[...x].reverse()]){assert.equal(pick(flip([shut,twin,farTwin,plain])),'4');assert.equal(pick(flip([shut,farTwin,twin])),'2');assert.equal(pick(flip([shut,farTwin])),'3');assert.equal(pick(flip([shut])),'1');}
});
test('a state page row for a pin next to a closed one stays "Not reviewed" and names the other',()=>{
  const index=JSON.parse(fs.readFileSync(path.join(root,'data/services/index.json'),'utf8')),ids=index.shards.flatMap(s=>JSON.parse(fs.readFileSync(path.join(root,'data/services',s.url),'utf8')).items).filter(i=>i.categories.includes('dump')&&i.states[0]==='WI').map(i=>i.id).slice(0,2);
  const fixed=B.wrap({revision:1},{[ids[0]]:reviews.records['osm:node:1']},'2026-12-26T00:00:00Z',{[ids[1]]:{id:ids[0],meters:10}}),html=require('../scripts/build-service-pages.js').build({reviews:fixed}).files.get('rv-dump-stations/wisconsin.html');
  assert.match(html,/<td>Not reviewed\. Another about 35 ft away: closed for the season, December 26, 2026<\/td>/);assert.match(html,/has reviewed 1 of these/,'the note does not count as a review');
});
