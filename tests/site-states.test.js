'use strict';
// 2.67.0: the state and nearest city shown on campsite search results, and a name searched with a state.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const DataQuality=require('../data-quality.js');
const {buildSiteStates,stateOf,fromRepository,catalogueOf}=require('../scripts/build-site-states.js');
const root=path.join(__dirname,'..');
const normalize=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const names={IN:'Indiana',ME:'Maine',NM:'New Mexico',NY:'New York',OK:'Oklahoma',OR:'Oregon',WV:'West Virginia',WY:'Wyoming',VA:'Virginia'};
const square=(x0,y0,x1,y1)=>[{rings:[[[x0,y0],[x1,y0],[x1,y1],[x0,y1],[x0,y0]]],box:[x0,y0,x1,y1]}];

test('a comma always marks the state, a full state name counts at the end, and a bare two-letter code needs two words before it',()=>{
  const q=text=>DataQuality.stateQualifier(text,names,normalize);
  assert.deepEqual(q('south fork campground, wy'),{name:'south fork campground',state:'WY'});
  assert.deepEqual(q('South Fork Campground, Wyoming'),{name:'south fork campground',state:'WY'});
  assert.deepEqual(q('south fork campground wy'),{name:'south fork campground',state:'WY'});
  assert.deepEqual(q('south fork new mexico'),{name:'south fork',state:'NM'});
  assert.deepEqual(q('Bear Creek West Virginia'),{name:'bear creek',state:'WV'},'the longest state name wins over Virginia');
  assert.deepEqual(q('pine, or'),{name:'pine',state:'OR'});
  // "or", "in", "me" and "ok" are also words in names.
  for(const text of ['fork or','camp in','south fork campground','wy','wyoming',', wy','south fork, zz','south fork,'])assert.equal(q(text),null,text);
});

test('the nearest city uses arithmetic every engine computes the same way, and reports straight-line miles',()=>{
  const places=[{name:'A',state:'WY',lat:44.8,lng:-106.96},{name:'B',state:'MT',lat:45.78,lng:-108.5},{name:'C',state:'WY',lat:44.35,lng:-106.7}];
  const near=DataQuality.nearestPlace(places,44.2784612,-106.9455333);
  assert.equal(near.place.name,'C');
  assert.ok(Math.abs(near.miles-13.1)<0.3,String(near.miles));
  // An exact tie keeps the first city in the list, so the build and the browser agree.
  assert.equal(DataQuality.nearestPlace([{name:'first',state:'WY',lat:41,lng:-105},{name:'second',state:'CO',lat:41,lng:-105}],40,-105).place.name,'first');
  assert.equal(DataQuality.nearestPlace([],40,-105),null);
  assert.equal(DataQuality.nearestPlace(places,NaN,-105),null);
  assert.doesNotMatch(DataQuality.nearestPlace.toString(),/Math\.(?:cos|sin|sqrt|atan|asin)/,'the comparison itself uses no library function');
});

test('the build lists only listings whose state differs from their nearest city, under every published id, and names those outside every state',()=>{
  const bounds={WY:square(-111,41,-104,45),MT:square(-116,45,-104,49)};
  const places=[{name:'Sheridan',state:'WY',lat:44.8,lng:-106.96},{name:'Billings',state:'MT',lat:45.78,lng:-108.5}];
  const index={source_sha256:{'data/campsites/WY_merged.geojson':'a'.repeat(64)},sites:[
    {id:'usfs:1',legacy_ids:[],name:'Inside Wyoming near Sheridan',states:['WY'],lat:44.6,lng:-107},
    {id:'osm:way:2',legacy_ids:['osm:node:9'],name:'Wyoming, nearest city in Montana',states:['MT','WY'],lat:44.99,lng:-108.5},
    {id:'ridb:3',legacy_ids:[],name:'Filed under Wyoming, in Montana',states:['WY'],lat:45.3,lng:-107},
    {id:'osm:node:4',legacy_ids:[],name:'North of the border',states:['MT'],lat:49.4,lng:-108.4}
  ]};
  assert.equal(stateOf(index.sites[2],bounds),'MT','the state file a record came from is not its state');
  const data=buildSiteStates(index,places,bounds);
  assert.deepEqual(data.exceptions,{MT:['ridb:3'],WY:['osm:node:9','osm:way:2'],outside:['osm:node:4']});
  assert.equal(data.count,4);assert.equal(data.outside,1);assert.equal(data.catalogue,catalogueOf(index));
  assert.ok(DataQuality.validSiteStates(data));
  const resolve=DataQuality.siteStateResolver(data,places);
  assert.equal(resolve('usfs:1',44.6,-107).state,'WY');
  assert.equal(resolve('osm:way:2',44.99,-108.5).state,'WY');
  assert.equal(resolve('osm:node:9',44.99,-108.5).state,'WY','a listing shown under a member id resolves too');
  assert.equal(resolve('osm:way:2',44.99,-108.5).near.place.name,'Billings');
  assert.equal(resolve('ridb:3',45.3,-107).state,'MT');
  assert.equal(resolve('osm:node:4',49.4,-108.4).state,'','outside every state boundary: no state is shown');
});

test('without a valid state file no state is claimed, and a malformed file is refused',()=>{
  const places=[{name:'Sheridan',state:'WY',lat:44.8,lng:-106.96}];
  for(const bad of [null,{},{version:2,catalogue:'a'.repeat(64),exceptions:{}},{version:1,catalogue:'short',exceptions:{}},{version:1,catalogue:'a'.repeat(64),exceptions:[]},{version:1,catalogue:'a'.repeat(64),exceptions:{wy:['x']}},{version:1,catalogue:'a'.repeat(64),exceptions:{WY:[5]}},{version:1,catalogue:'a'.repeat(64),exceptions:{WY:'usfs:1'}}]){
    assert.equal(DataQuality.validSiteStates(bad),false,JSON.stringify(bad));
    const answer=DataQuality.siteStateResolver(bad,places)('usfs:1',44.6,-107);
    assert.equal(answer.state,null);assert.equal(answer.near.place.name,'Sheridan');
  }
});

test('the committed state file, when it describes the committed index, equals a fresh build and places known listings',()=>{
  const index=JSON.parse(fs.readFileSync(path.join(root,'data/campsites/search-index.json'),'utf8'));
  const saved=JSON.parse(fs.readFileSync(path.join(root,'data/campsites/site-states.json'),'utf8'));
  assert.ok(DataQuality.validSiteStates(saved));
  // A data refresh rebuilds the index first. The release build always rebuilds this file from the index it ships.
  if(saved.catalogue!==catalogueOf(index))return;
  assert.deepEqual(saved,fromRepository(index));
  const places=JSON.parse(fs.readFileSync(path.join(root,'data/places-us.json'),'utf8')).places;
  const resolve=DataQuality.siteStateResolver(saved,places),state=id=>{const site=index.sites.find(s=>s.id===id);return site?resolve(site.id,site.lat,site.lng).state:undefined;};
  // Each listing is checked only while it is still published under this id.
  const expected={'osm:node:4988753123':'WY','ridb:274410':'CA','osm:way:1039718373':'VT','usfs:16656':'ID','osm:node:4897809145':'MT'};
  for(const [id,code] of Object.entries(expected))if(state(id)!==undefined)assert.equal(state(id),code,id);
});

test('the browser loads the state file lazily, the worker validates it, and the release ships a freshly built copy',()=>{
  const read=file=>fs.readFileSync(path.join(root,file),'utf8');
  const app=read('app.js'),pkg=JSON.parse(read('package.json'));
  assert.match(app,/fetch\('data\/campsites\/site-states\.json'\)/);
  assert.match(app,/siteStateData\.catalogue===indexCatalogue/,'a state file for another catalogue is not used');
  assert.match(read('service-worker.js'),/path\.endsWith\('site-states\.json'\) \? data\?\.version===1/);
  assert.match(read('scripts/build-release.js'),/'site-states\.json'\]\.includes\(file\)/);
  for(const name of ['build','build:search'])assert.match(pkg.scripts[name],/build-search-index\.js && node scripts\/build-site-states\.js/,name);
});
