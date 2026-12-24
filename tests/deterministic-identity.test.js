'use strict';
// Deterministic browser identity (2.33.0): the map elects the canonical host the published index elected,
// whatever order and timing states load with, and stored ids are never rewritten. docs/DETERMINISTIC_IDENTITY.md
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
const {identityHosts}=require('../scripts/build-identity-hosts.js');
const {listingRow,publish}=require('../scripts/build-search-index.js');
const DQ=require('../data-quality.js');
const dir=path.join(root,'data/campsites');
const {webcrypto}=require('node:crypto');
const os=require('node:os');
const indexText=fs.readFileSync(path.join(dir,'search-index.json'),'utf8'),index=JSON.parse(indexText),byId=new Map(index.sites.map(s=>[s.id,s]));

// The named cases below were measured on real records that a weekly refresh may move, rename or withdraw. This is a
// frozen copy of those records, published by the real build into its own folder. The same rules are checked on the
// current catalogue in the "current catalogue" tests, for whichever listings it holds.
const frozen=(()=>{
  const data=require('./fixtures/identity-cases.json'),folder=fs.mkdtempSync(path.join(os.tmpdir(),'kt-identity-'));
  process.on('exit',()=>fs.rmSync(folder,{recursive:true,force:true}));
  fs.mkdirSync(path.join(folder,'agency'));
  const write=(name,value)=>fs.writeFileSync(path.join(folder,name),JSON.stringify(value));
  const states=fs.readdirSync(dir).filter(name=>/^[A-Z]{2}_merged\.geojson$/.test(name)).map(name=>name.slice(0,2));
  for(const code of states)write(code+'_merged.geojson',{type:'FeatureCollection',features:data.merged[code]||[]});
  for(const [code,features] of Object.entries(data.agency))write('agency/'+code+'.geojson',{type:'FeatureCollection',features});
  write('agency/index.json',{version:1,states:Object.keys(data.agency)});
  for(const [name,value] of Object.entries(data.sidecars))write(name,value);
  write('index.json',{generated:'2026-12-24T00:00:00.000Z',total_sites:0,states:states.map(state=>({state,count:0})),version:'3.0'});
  write('search-index.json',{sites:data.sites});
  const saved=console.log;console.log=()=>{};
  try{publish(folder);}finally{console.log=saved;}
  const built=JSON.parse(fs.readFileSync(path.join(folder,'search-index.json'),'utf8'));
  return {folder,reviewed:data.sites,index:built,byId:new Map(built.sites.map(s=>[s.id,s]))};
})();

function harness({catalogue=null,hosts='served',delay={},fail=new Set(),sidecarDelay=0,redirects=null}={}){
  const host={mode:hosts};
  const cluster={addLayers(){},addLayer(){},removeLayer(){}};
  const ocean={getSouth:()=>-10,getNorth:()=>-9,getWest:()=>-140,getEast:()=>-139,contains:()=>false};
  const map={on(){return this;},getBounds:()=>ocean,addLayer(){},removeLayer(){},hasLayer:()=>false,getZoom:()=>10,setView(){},closePopup(){}};
  const requests=[];
  const fetcher=async(url,opts)=>{
    const rel=String(url);requests.push(rel);
    const code=(rel.match(/([A-Z]{2})(?:_merged)?\.geojson$/)||[])[1];
    if(code&&delay[code])await new Promise(r=>setTimeout(r,delay[code]));
    if(sidecarDelay&&/(ridb-amenities|usfs-site-amenities)\.json$/.test(rel))await new Promise(r=>setTimeout(r,sidecarDelay));
    if(rel.endsWith('identity-hosts.json')&&host.mode!=='served'){
      if(host.mode==='corrupt')return {ok:true,json:async()=>({version:1,hosts:[]})};
      if(host.mode==='timeout')return new Promise((_,reject)=>opts?.signal?.addEventListener('abort',()=>reject(Object.assign(new Error('aborted'),{name:'AbortError'}))));
      return {ok:false,status:404,json:async()=>({})};
    }
    if(code&&fail.has(code))return {ok:false,status:503,json:async()=>({})};
    const file=catalogue&&rel.startsWith('data/campsites/')?path.join(catalogue.folder,rel.slice(15)):path.join(root,rel);if(!fs.existsSync(file))return {ok:false,status:404,json:async()=>({})};
    if (redirects && /(?:identity-hosts|search-index)\.json$/.test(rel)) {
      return new Response(JSON.stringify({...JSON.parse(fs.readFileSync(file)), redirects}));
    }
    return new Response(fs.readFileSync(file));
  };
  const context={console:{warn(){},log(){},error(){}},fetch:fetcher,setTimeout,clearTimeout,AbortController,URL,document:{addEventListener(){}},dispatchEvent(){},
    L:{markerClusterGroup:()=>cluster,divIcon:o=>o,marker:()=>({bindPopup(){return this;},on(){return this;},setPopupContent(){return this;}})}};
  context.window=context;vm.createContext(context);
  context.crypto=webcrypto;context.TextEncoder=TextEncoder;
  vm.runInContext(fs.readFileSync(path.join(root,'data-quality.js'),'utf8'),context);
  vm.runInContext(fs.readFileSync(path.join(root,'listing-history.js'),'utf8'),context);
  vm.runInContext(fs.readFileSync(path.join(root,'data-loader.js'),'utf8'),context);
  return {api:context.KampTrailData,DQ:context.DataQuality,map,requests,serveHosts:()=>{host.mode='served';}};
}
// Values built inside the VM realm are compared as plain JSON.
const plain=v=>JSON.parse(JSON.stringify(v));
const rowOf=(h,f)=>plain(listingRow(f,h.DQ,[]));
const ids=row=>[row.id,...[...row.legacy_ids].sort()];
const claims=row=>{const m={...row.m};delete m.e;return m;};
function snapshot(h,want){
  const out={};
  for(const id of want){const f=h.api.getCampsiteById(id);assert.ok(f,`listing for ${id} is loaded`);const r=rowOf(h,f);out[id]={ids:ids(r),claims:claims(r)};}
  return out;
}
function expectIndex(h,want,rows=byId){
  for(const id of want){
    const f=h.api.getCampsiteById(id),r=rowOf(h,f),x=rows.get(id);
    assert.equal(r.id,x.id,`${id}: browser canonical id equals the index`);
    assert.deepEqual(ids(r),ids(x),`${id}: browser source-id set equals the index`);
    assert.deepEqual(claims(r),claims(x),`${id}: popup claims and filter inputs equal the index`);
  }
}

// Measured live on 2.31.0 (docs/DETERMINISTIC_IDENTITY.md) plus cases the catalogue check found.
const CASES=[['MN',['usfs:26736']],['ID',['usfs:5901']],['UT',['usfs:9461']],['NC','TN',['osm:way:1107154601']],['CA','NV',['usfs:20680','usfs:6427']]].map(c=>({states:c.slice(0,-1),ids:c[c.length-1]}));

// The current listings of these states that hold more than one source record.
// most limits the list to that many, spread evenly, where a test compares it several times.
const joined=(states,most=Infinity)=>{const ids=index.sites.filter(s=>s.legacy_ids.length&&s.states.every(c=>states.includes(c))).map(s=>s.id);assert.ok(ids.length,`${states} has joined listings`);const step=Math.max(1,Math.ceil(ids.length/most));return ids.filter((_,i)=>i%step===0);};

test('the frozen cases still publish as reviewed',()=>{
  const row=s=>[s.id,[...s.legacy_ids].sort(),s.states];
  assert.deepEqual(frozen.index.sites.map(row).sort(),frozen.reviewed.map(row).sort());
});

test('the published host map is derived from the committed index and validates',()=>{
  const data=JSON.parse(fs.readFileSync(path.join(dir,'identity-hosts.json'),'utf8'));
  assert.deepEqual(data,identityHosts(indexText,require('../scripts/build-search-index.js').readDeclaredHosts(dir)),'identity-hosts.json is current with search-index.json and the merge ledger');
  assert.equal(data.index_sha256,crypto.createHash('sha256').update(indexText).digest('hex'));
  assert.ok(DQ.validIdentityHosts(data));
  for(const bad of [{...data,version:2},{...data,hosts:[]},{...data,hosts:{'a':['a']}},{...data,hosts:{'a':['b'],'c':['b']}},{...data,hosts:{'a':['b'],'b':['c']}}])assert.equal(DQ.validIdentityHosts(bad),false);
  // Every id the index ever published is in the map exactly once, as canonical or as alias.
  const opts=DQ.identityOptions(data);
  for(const s of index.sites)for(const l of s.legacy_ids)assert.equal(opts.previousHosts.get(l),s.id);
});

test('election equals the index for the measured cases, in both orders, with the published host map',async()=>{
  for(const c of CASES)for(const order of [c.states,[...c.states].reverse()]){
    const h=harness({catalogue:frozen});await h.api.init(h.map);
    for(const code of order)await h.api.loadStates([code]);
    expectIndex(h,c.ids,frozen.byId);
  }
});

test('current catalogue: election equals the index for every joined listing of the measured states, in both orders',async()=>{
  for(const {states} of CASES)for(const order of [states,[...states].reverse()]){
    const h=harness();await h.api.init(h.map);
    for(const code of order)await h.api.loadStates([code]);
    expectIndex(h,joined(states));
  }
});

test('Cosby Campground keeps the OSM element and its own toilet evidence whichever state loads first',async()=>{
  const seen=[];
  for(const order of [['NC','TN'],['TN','NC']]){
    const h=harness({catalogue:frozen});await h.api.init(h.map);for(const code of order)await h.api.loadStates([code]);
    const p=h.api.getCampsiteById('ridb:232479').properties;
    assert.equal(p.id,'osm:way:1107154601');
    seen.push(plain({own:p.osm_amenity_tags,filter:h.DQ.amenityFilterSets(p),toilet:h.DQ.amenityFilterReason(p,'toilet')}));
  }
  assert.deepEqual(seen[0],seen[1]);
  assert.ok(seen[0].filter.g.includes('toilet')||seen[0].filter.s.includes('toilet'),'the toilet evidence is there to keep');
});

test('delayed responses and parallel batches give the same listings as sequential loading',async()=>{
  const states=['CA','NV','NC','TN'],want=joined(states,60);
  const a=harness();await a.api.init(a.map);for(const code of states)await a.api.loadStates([code]);
  const b=harness({delay:{CA:120,NC:60}});await b.api.init(b.map);await b.api.loadStates(states);
  const c=harness({delay:{TN:120,NV:80}});await c.api.init(c.map);await c.api.loadStates([...states].reverse());
  const sa=snapshot(a,want);assert.deepEqual(snapshot(b,want),sa);assert.deepEqual(snapshot(c,want),sa);
  assert.equal(b.api.getAllCampsites().length,a.api.getAllCampsites().length);
  expectIndex(b,want);
});

// Host file failure on a first visit (404, timeout, corrupt): no merge the index would not make, no flip
// of a shown id, saved stops and contributions keep their ids, and the file arriving converges to the index.
const owner=new Map();for(const s of index.sites)for(const id of [s.id,...s.legacy_ids])owner.set(id,s.id);
for(const mode of ['missing','timeout','corrupt'])test(`host file ${mode} on a first visit: no wrong merge, no flip, converges after retry`,async()=>{
  const states=['UT','NV','TN','NC','CA'],h=harness({hosts:mode});
  await h.api.init(h.map);assert.equal(h.api.getIdentityStatus().hosts,'fallback');
  const shown=new Set();
  for(const code of states){
    await h.api.loadStates([code]);
    const now=new Set();
    for(const f of h.api.getAllCampsites()){
      const p=f.properties,own=new Set([p.id,...(p.legacy_ids||[])].map(id=>owner.get(id)));
      assert.ok(!own.has(undefined),`${p.id}: every record is published`);
      assert.equal(own.size,1,`${p.id}: no merge of two index listings (${[...own]})`);
      now.add(p.id);
    }
    for(const id of shown)assert.ok(now.has(id),`${id}: a shown listing id is never demoted or moved`);
    for(const id of now)shown.add(id);
  }
  h.serveHosts();
  for(let i=0;i<3&&h.api.getIdentityStatus().hosts!=='published';i++)await h.api.retryIdentity();
  assert.equal(h.api.getIdentityStatus().hosts,'published');
  const loaded=new Set(states),complete=index.sites.filter(s=>s.states.every(c=>loaded.has(c)));
  for(const s of complete)for(const id of [s.id,...s.legacy_ids])assert.equal(h.api.getCampsiteById(id)?.properties.id,s.id,`${id} resolves to ${s.id} after reconcile`);
  expectIndex(h,complete.map(s=>s.id).slice(0,300));
});

test('Bird Creek Campground stays its own listing when the host file is missing on a first visit',async()=>{
  for(const mode of ['missing','timeout','corrupt']){
    const h=harness({catalogue:frozen,hosts:mode});await h.api.init(h.map);
    assert.equal(h.api.getIdentityStatus().hosts,'fallback');
    for(const code of ['UT','NV','TN','NC','CA'])await h.api.loadStates([code]);
    assert.equal(h.api.getCampsiteById('usfs:65184').properties.id,'usfs:65184');
  }
});

test('any published id resolves to one listing; publishedId and identityIds follow the index',async()=>{
  const h=harness({catalogue:frozen});await h.api.init(h.map);await h.api.loadStates(['TN']);
  // Only TN loaded: the Cosby OSM element is still present, so both ids find it.
  const a=h.api.getCampsiteById('ridb:232479'),b=h.api.getCampsiteById('osm:way:1107154601');
  assert.ok(a&&a===b);
  assert.equal(h.api.publishedId('ridb:232479'),'osm:way:1107154601');
  assert.equal(h.api.publishedId('osm:way:1107154601'),'osm:way:1107154601');
  assert.deepEqual(plain(h.api.identityIds('ridb:232479')),['osm:way:1107154601','ridb:232479']);
  await h.api.loadStates(['NC']);
  assert.equal(h.api.getCampsiteById('ridb:232479')?.properties.id,'osm:way:1107154601');
  // Every joined listing of the current catalogue follows the same rule.
  const live=harness();await live.api.init(live.map);for(const code of ['TN','NC'])await live.api.loadStates([code]);
  for(const s of index.sites.filter(s=>s.states.every(c=>['NC','TN'].includes(c))&&s.legacy_ids.length))
    for(const id of [s.id,...s.legacy_ids])assert.equal(live.api.getCampsiteById(id)?.properties.id,s.id,`${id} resolves to ${s.id}`);
});

test('sidecar evidence that arrives after states load gives the same listings as the index',async()=>{
  // The index attaches RIDB and Forest Service evidence before deduplication; late arrival must match.
  const states=['NC','TN'],want=index.sites.filter(s=>s.states.every(c=>states.includes(c))).map(s=>s.id);
  const late=harness({sidecarDelay:300});await late.api.init(late.map);for(const c of states)await late.api.loadStates([c]);
  await new Promise(r=>setTimeout(r,500));
  const early=harness();await early.api.init(early.map);await new Promise(r=>setTimeout(r,50));for(const c of states)await early.api.loadStates([c]);
  assert.deepEqual(snapshot(late,want),snapshot(early,want));
  expectIndex(late,want);
});

// Partial loads (2.35.0): with the published hosts, a record joins a listing only when both have the same
// index owner. A record whose host has not loaded yet stays its own marker and never borrows another owner.
const pt=(id,name,lon,lat,extra={})=>({type:'Feature',geometry:{type:'Point',coordinates:[lon,lat]},properties:{id,name,type:'established',camping_activity:true,...extra}});
test('owner-only joins: same-name records of different index owners stay apart, same owner joins, the index build is unchanged',()=>{
  const hosts={version:1,index_sites:3,index_sha256:'0'.repeat(64),hosts:{'osm:way:1':['ridb:2']}};
  const base=DQ.identityOptions(hosts),browser={...base,ownerOnly:true};
  // usfs:3 is its own index listing; ridb:2 belongs to osm:way:1, whose record has not loaded.
  const partial=[pt('usfs:3','Bird Creek Campground',-114.6545,39.4636),pt('ridb:2','Bird Creek Campground',-114.6530,39.4633)];
  const shown=DQ.cleanAndDedupeGeoJSON({features:partial},browser).features.map(f=>[f.properties.id,f.properties.legacy_ids.filter(x=>x!==f.properties.id)]);
  assert.deepEqual(shown,[['usfs:3',[]],['ridb:2',[]]]);
  // Without ownerOnly (the index build path) the shared function still makes its proximity merge.
  assert.equal(DQ.cleanAndDedupeGeoJSON({features:partial},base).features.length,1);
  // The host arrives: its own alias joins it, the other owner stays separate, in either input order.
  for(const input of [[...partial,pt('osm:way:1','Bird Creek Campground',-114.6543,39.4633)],[pt('osm:way:1','Bird Creek Campground',-114.6543,39.4633),...partial]]){
    const got=DQ.cleanAndDedupeGeoJSON({features:input},browser).features.map(f=>[f.properties.id,[...new Set(f.properties.legacy_ids)].filter(x=>x!==f.properties.id).sort()]).sort();
    assert.deepEqual(got,[['osm:way:1',['ridb:2']],['usfs:3',[]]]);
  }
  // The same record in two state files still joins by its id.
  assert.equal(DQ.cleanAndDedupeGeoJSON({features:[pt('usfs:3','Aspen Campground',-100,40),pt('usfs:3','Aspen Campground',-100,40)]},browser).features.length,1);
});

test('Bird Creek Campground: NV alone keeps usfs:65184 and the OSM/RIDB listing apart; both orders converge',async()=>{
  const owner=new Map(frozen.index.sites.flatMap(s=>[s.id,...s.legacy_ids].map(id=>[id,s.id])));
  const owners=s=>new Set([s.properties.id,...(s.properties.legacy_ids||[])].map(id=>owner.get(id)));
  for(const order of [['NV','CA'],['CA','NV']]){
    const h=harness({catalogue:frozen});await h.api.init(h.map);
    for(const [i,code] of order.entries()){
      await h.api.loadStates([code]);
      if(code==='NV'){
        const usfs=h.api.getCampsiteById('usfs:65184');
        assert.equal(usfs.properties.id,'usfs:65184',`${order}: usfs:65184 resolves to itself after ${code}`);
        assert.deepEqual([...owners(usfs)],['usfs:65184'],`${order}: usfs:65184 holds no other owner's record`);
        const other=h.api.getCampsiteById('osm:way:1236741631');
        assert.ok(other&&other!==usfs,`${order}: the OSM/RIDB listing is a separate listing`);
        assert.deepEqual([...owners(other)],['osm:way:1236741631']);
      }
      // Every loaded listing holds records of one index owner only, at every checkpoint.
      for(const f of h.api.getAllCampsites())assert.equal(owners(f).size,1,`${order} after ${code}: ${f.properties.id} holds one index owner`);
    }
    expectIndex(h,['usfs:65184','osm:way:1236741631'],frozen.byId);
    assert.equal(h.api.getCampsiteById('ridb:234209').properties.id,'osm:way:1236741631');
  }
});

test('current catalogue: NV and CA listings hold records of one index owner at every checkpoint, in both orders',async()=>{
  for(const order of [['NV','CA'],['CA','NV']]){
    const h=harness();await h.api.init(h.map);
    for(const code of order){
      await h.api.loadStates([code]);
      for(const f of h.api.getAllCampsites())assert.equal(new Set([f.properties.id,...(f.properties.legacy_ids||[])].map(id=>owner.get(id))).size,1,`${order} after ${code}: ${f.properties.id} holds one index owner`);
    }
    expectIndex(h,joined(order,60));
  }
});

test('saved links resolve to the active campground without adding missing sources to the marker',async()=>{
  const old='ridb:99999999',host='osm:way:1107154601',redirects={[old]:host};
  for(const mode of ['served','missing']){
    const h=harness({catalogue:frozen,hosts:mode,redirects});
    await h.api.init(h.map);
    const result=await h.api.resolveListing(old);
    assert.equal(result.kind,'active');
    assert.equal(result.feature.properties.id,host);
    assert.ok(!result.feature.properties.legacy_ids.includes(old));
    assert.ok(!h.DQ.ridbFacilityIds(result.feature.properties).includes(old.slice(5)));
    if(mode==='served'){
      assert.equal(h.api.publishedId(old),host);
      assert.ok(h.api.identityIds(host).includes(old));
    }
  }
});

// 2.60.2: BLM primitive campsite points. Independent review reproduced 1,376 points becoming 1,342
// listings in one build order and 1,341 in the other, with 55 ids changing hosts.
test('each BLM primitive campsite point stays one listing in every input order, and nothing joins it by name',()=>{
  const blm=(n,name,lng,lat)=>({type:'Feature',geometry:{type:'Point',coordinates:[lng,lat]},properties:{id:`blm-site:0000000${n}-0000-4000-8000-000000000000`,name,type:'dispersed',
    source:'Bureau of Land Management',sources:['Bureau of Land Management'],camping_activity:'BLM primitive campsite',fee_status:'free',cost:0,schema_version:3,amenities:[],rig_friendly:[]}});
  // Three points share one name in a chain: 1 to 2 and 2 to 3 are within 300 m, 1 to 3 is not. Two more share a point.
  const points=[blm(1,'River Camp',-110.0000,40.0000),blm(2,'River Camp',-110.0025,40.0000),blm(3,'River Camp',-110.0050,40.0000),
    blm(4,'Shoreline Camping (Dispersed)',-111.0000,41.0000),blm(5,'Shoreline Camping (Dispersed)',-111.0000,41.0000)];
  // Other records with the same name beside them: they may join each other as before, never a BLM point.
  const others=[pt('usfs:9','River Camp',-110.0012,40.0001),pt('ridb:8','River Camp',-110.0013,40.0000)];
  const read=input=>DQ.cleanAndDedupeGeoJSON({features:input},{includeUnverified:true}).features
    .map(f=>[f.properties.id,[...new Set(f.properties.legacy_ids||[])].filter(id=>id!==f.properties.id).sort(),f.geometry.coordinates.join(',')]).sort((a,b)=>a[0]<b[0]?-1:1);
  const forward=read([...points,...others]),reversed=read([...others,...points].reverse()),mixed=read([points[2],others[0],points[0],points[4],others[1],points[1],points[3]]);
  const ownListings=rows=>rows.filter(row=>row[0].startsWith('blm-site:'));
  for(const rows of [forward,reversed,mixed]){
    assert.equal(ownListings(rows).length,5);
    assert.ok(ownListings(rows).every(row=>row[1].length===0),'A record joined a BLM point');
    assert.ok(rows.every(row=>row[1].every(id=>!id.startsWith('blm-site:'))),'A BLM point became an alias');
  }
  assert.deepEqual(ownListings(reversed),ownListings(forward));
  assert.deepEqual(ownListings(mixed),ownListings(forward));
  // Each point keeps its own coordinates.
  assert.deepEqual(ownListings(forward).map(row=>row[2]),['-110,40','-110.0025,40','-110.005,40','-111,41','-111,41']);
  // The other two records still make the proximity join they made before.
  assert.equal(forward.length,6);assert.equal(reversed.length,6);
  // The same BLM record read from two files is still one listing.
  assert.equal(DQ.cleanAndDedupeGeoJSON({features:[points[0],structuredClone(points[0])]},{includeUnverified:true}).features.length,1);
  // The browser's owner-only path follows the same rule.
  const browser={...DQ.identityOptions({version:1,index_sites:7,index_sha256:'0'.repeat(64),hosts:{}}),ownerOnly:true,includeUnverified:true};
  assert.equal(DQ.cleanAndDedupeGeoJSON({features:[...points,...others]},browser).features.filter(f=>f.properties.id.startsWith('blm-site:')).length,5);
});

test('the published index lists every eligible BLM point once, in both build orders, and changes no earlier listing',()=>{
  const {buildFromDirectory}=require('../scripts/build-search-index.js');
  const eligible=new Set(),held=new Set();
  for(const feature of JSON.parse(fs.readFileSync(path.join(root,'data/sources/blm-sites.json'),'utf8')).features)(feature.properties.coordinate_conflict?held:eligible).add(feature.properties.id);
  const quarantined=new Set(JSON.parse(fs.readFileSync(path.join(root,'data/sources/agency-quarantine.json'),'utf8')).records.filter(row=>String(row.id).startsWith('blm-site:')).map(row=>row.id));
  for(const id of held)assert.ok(quarantined.has(id),'A record with two positions is not held: '+id);
  const published=index.sites.filter(site=>site.id.startsWith('blm-site:'));
  const expected=[...eligible].filter(id=>!quarantined.has(id)).sort();
  assert.deepEqual(published.map(site=>site.id).sort(),expected);
  assert.ok(expected.length>0);
  for(const site of published){
    assert.deepEqual(site.legacy_ids,[]);assert.equal(site.m.t,'dispersed');assert.ok(['free','paid'].includes(site.m.f));assert.equal(site.states.length,1);
  }
  assert.ok(index.sites.every(site=>site.legacy_ids.every(id=>!id.startsWith('blm-site:'))),'A BLM point is an alias of another listing');
  assert.ok(Object.keys(index.redirects||{}).every(id=>!id.startsWith('blm-site:')));
  // Rebuilding from the same files gives the committed rows.
  const forward=buildFromDirectory(dir);
  assert.equal(JSON.stringify(forward.sites),JSON.stringify(index.sites));
  const own=result=>JSON.stringify(result.sites.filter(site=>site.id.startsWith('blm-site:')));
  const ids=result=>JSON.stringify(result.sites.map(site=>site.id).sort());
  // Reading the state files in reverse elects the same listing ids, and every BLM row is byte-identical.
  const reversedStates=buildFromDirectory(dir,{order:files=>files.reverse()});
  assert.equal(ids(reversedStates),ids(forward));
  assert.equal(own(reversedStates),own(forward));
  // Reading every record in reverse as well still gives each BLM point its own identical row.
  const reversedRecords=buildFromDirectory(dir,{order:files=>files.reverse(),features:list=>list.reverse()});
  assert.equal(own(reversedRecords),own(forward));
  assert.ok(reversedRecords.sites.every(site=>site.legacy_ids.every(id=>!id.startsWith('blm-site:'))));
  // The BLM points change no other listing: without them, every other row is byte-identical.
  const without=buildFromDirectory(dir,{features:list=>list.filter(feature=>!String(feature.properties?.id).startsWith('blm-site:'))});
  assert.equal(JSON.stringify(without.sites),JSON.stringify(forward.sites.filter(site=>!site.id.startsWith('blm-site:'))));
});
