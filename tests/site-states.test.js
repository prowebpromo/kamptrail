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
// A sound box for each of the 50 states. Production files need all of them.
const boxes50=()=>({...JSON.parse(fs.readFileSync(path.join(root,'data/campsites/site-states.json'),'utf8')).boxes});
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

test('2.71.1: a dotted state after a comma is the state, and nothing else is rewritten',()=>{
  const all={...names,LA:'Louisiana',NV:'Nevada'},q=text=>DataQuality.stateQualifier(text,all,normalize),plain=text=>DataQuality.plainState(text,all);
  for(const text of ['Albany, N.Y.','Albany, N.Y','Albany, N. Y.','Albany, n.y.','Albany,N.Y.','Albany, N Y','Albany, NY.'])assert.deepEqual(q(text),{name:'albany',state:'NY'},text);
  assert.deepEqual(q('New Port Richey, N.Y.'),{name:'new port richey',state:'NY'});
  assert.deepEqual(q('Mountain View, N.V.'),{name:'mountain view',state:'NV'});
  assert.deepEqual(q('Morgantown, W.V.'),{name:'morgantown',state:'WV'});
  assert.equal(plain('Washington, D.C.'),'Washington, DC');
  // No comma, not a state, or no name before it: the text stays as typed.
  for(const text of ['Albany N.Y.','Washington D.C.','D.C.','R.V.','R.V. LA','R.V., Louisiana',', N.Y.','Camp, Z.Z.','A.C. Nelsen Camping Area','Albany, N.','Albany, N.Y.C.','40.1, -105.2'])assert.equal(plain(text),text);
});
test('2.71.1: RV before a state code is read the same with dots, spaces or neither, with or without a comma',()=>{
  const all={...names,LA:'Louisiana'},q=text=>DataQuality.stateQualifier(text,all,normalize),read=text=>{const hit=q(text);return hit&&[hit.name.replaceAll(' ',''),hit.state];};
  for(const text of ['RV, LA','R.V., LA','R V, LA','RV LA','rv la','R.V. LA','R V LA','RV Louisiana','R.V. Louisiana','RV, L.A.'])assert.deepEqual(read(text),['rv','LA'],text);
  assert.deepEqual(read('rv me'),['rv','ME']);
  // Other two-word texts keep the rule: the last word may be part of a name.
  for(const text of ['fork or','camp in','mt ok','la or','el me','rv','R.V.','rv park','rv zz'])assert.equal(q(text),null,text);
});

test('the nearest city is the least great-circle distance, from arithmetic every engine computes the same way',()=>{
  const places=[{name:'A',state:'WY',lat:44.8,lng:-106.96},{name:'B',state:'MT',lat:45.78,lng:-108.5},{name:'C',state:'WY',lat:44.35,lng:-106.7}];
  const near=DataQuality.nearestPlace(places,44.2784612,-106.9455333);
  assert.equal(near.place.name,'C');
  assert.ok(Math.abs(near.miles-13.1)<0.3,String(near.miles));
  // An exact tie keeps the first city in the list, so the build and the browser agree.
  assert.equal(DataQuality.nearestPlace([{name:'first',state:'WY',lat:41,lng:-105},{name:'second',state:'CO',lat:41,lng:-105}],40,-105).place.name,'first');
  assert.equal(DataQuality.nearestPlace([],40,-105),null);
  assert.equal(DataQuality.nearestPlace(places,NaN,-105),null);
  assert.equal(DataQuality.nearestPlace(places,91,-105),null);
  // The series matches the library functions to rounding error over the whole range, and uses none of them.
  for(let d=-180;d<=180;d+=0.37){const [sin,cos]=DataQuality.fixedTrig(d),r=d*Math.PI/180;assert.ok(Math.abs(sin-Math.sin(r))<4e-15&&Math.abs(cos-Math.cos(r))<4e-15,String(d));}
  assert.doesNotMatch(DataQuality.fixedTrig.toString(),/Math\./);
  assert.doesNotMatch(DataQuality.nearestPlace.toString(),/Math\.(?:cos|sin|tan|sqrt|atan|asin|acos)/,'the comparison itself uses no library function');
});

test('2.67.0 review finding 1: far from any city the nearer city wins, where a flat comparison chose Palmer over Badger',()=>{
  const places=JSON.parse(fs.readFileSync(path.join(root,'data/places-us.json'),'utf8')).places;
  // Three Alaska-file listings from the independent review, with the corrected city and miles.
  for(const [name,lat,lng,miles] of [['Porcupine Creek State Recreation Site',62.7276631,-143.8702409,181.66],['Hart D Ranch RV Park',62.7077518,-143.9700041,180.92],['1202 Motor Inn and RV Park',62.3865117,-140.8712683,263.81]]){
    const near=DataQuality.nearestPlace(places,lat,lng);
    assert.equal(near.place.name+', '+near.place.state,'Badger, AK',name);
    assert.ok(Math.abs(near.miles-miles)<0.05,name+' '+near.miles);
  }
  // Against a plain great-circle search over the whole city list, at spread-out points including high latitudes,
  // the antimeridian side of Alaska and Hawaii.
  const R=Math.PI/180,arc=(a,b,c,d)=>Math.asin(Math.min(1,Math.sqrt(Math.sin((c-a)*R/2)**2+Math.cos(a*R)*Math.cos(c*R)*Math.sin((d-b)*R/2)**2)));
  let seed=20261224;const next=()=>(seed=(seed*1103515245+12345)%2147483648)/2147483648;
  const points=[[71.29,-156.79],[51.88,-176.66],[52.9,172.9],[19.7,-155.1],[24.55,-81.78],[49,-95.15],[44.99,-108.5]];
  for(let i=0;i<400;i++)points.push([18+next()*54,-170+next()*104]);
  for(const [lat,lng] of points){
    let best=null,least=Infinity;for(const p of places){const d=arc(lat,lng,p.lat,p.lng);if(d<least){least=d;best=p;}}
    assert.equal(DataQuality.nearestPlace(places,lat,lng).place,best,lat+','+lng);
  }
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
  assert.throws(()=>buildSiteStates(index,places,bounds),/failed its own validation/,'a release file needs all 50 boxes');
  const data=buildSiteStates(index,places,bounds,{partial:true});
  assert.deepEqual(data.exceptions,{MT:['ridb:3'],WY:['osm:node:9','osm:way:2'],outside:['osm:node:4']});
  assert.deepEqual(data.boxes,{MT:[-116,45,-104,49],WY:[-111,41,-104,45]});
  assert.equal(data.count,4);assert.equal(data.outside,1);assert.equal(data.catalogue,catalogueOf(index));
  assert.ok(DataQuality.validSiteStates(data,{partial:true}));
  assert.equal(DataQuality.siteStateResolver(data,places).known,false,'a reduced file is refused unless the caller asks for a fixture');
  const resolve=DataQuality.siteStateResolver(data,places,{partial:true});
  assert.equal(resolve('usfs:1',44.6,-107).state,'WY');
  assert.equal(resolve('osm:way:2',44.99,-108.5).state,'WY');
  assert.equal(resolve('osm:node:9',44.99,-108.5).state,'WY','a listing shown under a member id resolves too');
  assert.equal(resolve('osm:way:2',44.99,-108.5).near.place.name,'Billings');
  assert.equal(resolve('ridb:3',45.3,-107).state,'MT');
  assert.equal(resolve('osm:node:4',49.4,-108.4).state,'','outside every state boundary: no state is shown');
  // The cheap test never rules out a listing's true state, and rules out the rest without a city search.
  assert.equal(resolve.known,true);
  assert.equal(resolve.possible('usfs:1',44.6,-107,'WY'),true);
  assert.equal(resolve.possible('usfs:1',44.6,-107,'MT'),false,'outside Montana\'s box');
  assert.equal(resolve.possible('osm:way:2',44.99,-108.5,'WY'),true);
  assert.equal(resolve.possible('ridb:3',45.3,-107,'WY'),false,'listed as Montana');
  assert.equal(resolve.possible('ridb:3',45.3,-107,'MT'),true);
  assert.equal(resolve.possible('osm:node:4',49.4,-108.4,'MT'),false,'listed as outside');
  assert.equal(resolve.possible('usfs:1',44.6,-107,'CA'),false,'a state with no box');
  // A city the caller already found is used as given.
  assert.equal(resolve('usfs:1',44.6,-107,{place:places[1],miles:1}).near.place.name,'Billings');
});

test('2.67.0 review finding 3: a state file with an unknown state, an id in two states, a blank id or a bad box is refused whole',()=>{
  const places=[{name:'Sheridan',state:'WY',lat:44.8,lng:-106.96}];
  const file=over=>({version:1,catalogue:'a'.repeat(64),boxes:boxes50(),exceptions:{},...over}),box=(code,value)=>file({boxes:{...boxes50(),[code]:value}});
  assert.equal(DataQuality.validSiteStates(file({exceptions:{WY:['a'],outside:['b']}})),true);
  const bad=[null,{},file({version:2}),file({catalogue:'short'}),file({exceptions:[]}),file({exceptions:{wy:['x']}}),file({exceptions:{WY:[5]}}),file({exceptions:{WY:'usfs:1'}}),
    file({exceptions:{ZZ:['a']}}),file({exceptions:{DC:['a']}}),file({exceptions:{WY:['a'],CA:['a']}}),file({exceptions:{WY:['a','a']}}),file({exceptions:{WY:['a'],outside:['a']}}),
    file({exceptions:{WY:['']}}),file({exceptions:{WY:['  ']}}),file({exceptions:{WY:[' a']}}),
    file({boxes:undefined}),file({boxes:[]}),box('ZZ',[-1,-1,1,1]),box('WY',[-104,41,-111,45]),box('WY',[-111,41,-104]),box('WY',[-111,41,-104,'45'])];
  for(const data of bad){
    assert.equal(DataQuality.validSiteStates(data),false,JSON.stringify(data));
    const resolve=DataQuality.siteStateResolver(data,places),answer=resolve('a',44.6,-107);
    assert.equal(resolve.known,false);assert.equal(answer.state,null,'no state from a refused file');assert.equal(answer.near.place.name,'Sheridan');
    assert.equal(resolve.possible('a',44.6,-107,'WY'),true,'nothing is ruled out on the strength of a refused file');
  }
});

test('2.67.0 second review finding 3: a missing, empty, flat or impossible box refuses the whole file, for every state',()=>{
  const committed=JSON.parse(fs.readFileSync(path.join(root,'data/campsites/site-states.json'),'utf8')),places=JSON.parse(fs.readFileSync(path.join(root,'data/places-us.json'),'utf8')).places;
  assert.equal(Object.keys(committed.boxes).length,50);
  const good=DataQuality.siteStateResolver(committed,places);
  assert.equal(good.known,true);assert.equal(good('x',42.87,-106.3).state,'WY');
  const refuse=(change,why)=>{
    const data=structuredClone(committed);change(data.boxes,data);
    assert.equal(DataQuality.validSiteStates(data),false,why);
    const resolve=DataQuality.siteStateResolver(data,places);
    assert.equal(resolve.known,false,why);assert.equal(resolve('x',42.87,-106.3).state,null,why);assert.equal(resolve.possible('x',42.87,-106.3,'WY'),true,why+': nothing is ruled out');
  };
  // The three mutations from the review.
  refuse(b=>{b.WY=[-111,95,-104,100];},'latitudes above the pole');
  refuse(b=>{b.WY=[0,0,0,0];},'a point');
  refuse(b=>{delete b.WY;},'no Wyoming');
  const bad={'no width':[-111,41,-111,45],'no height':[-111,41,-104,41],'reversed longitude':[-104,41,-111,45],'reversed latitude':[-111,45,-104,41],'west of -180':[-181,41,-104,45],'east of 180':[-111,41,181,45],'south of -90':[-111,-91,-104,45],'north of 90':[-111,41,-104,91],
    'empty':[],'three numbers':[-111,41,-104],'five numbers':[-111,41,-104,45,0],'text':[-111,41,-104,'45'],'NaN':[NaN,41,-104,45],'Infinity':[-111,41,Infinity,45],'null':null,'an object':{0:-111,1:41,2:-104,3:45}};
  for(const [why,value] of Object.entries(bad))refuse(b=>{b.WY=value;},why);
  for(const code of Object.keys(committed.boxes)){refuse(b=>{delete b[code];},'no '+code);refuse(b=>{b[code]=[-111,95,-104,100];},code+' impossible');}
  refuse(b=>{b.DC=[-77.2,38.7,-76.9,39];},'an unknown state');
  refuse(b=>{b.ZZ=b.WY;delete b.WY;},'50 boxes, one of them unknown');
  refuse((b,data)=>{data.boxes={};},'no boxes');
  // A fixture may leave states out. Every other rule still holds for it.
  const partial=boxes=>DataQuality.validSiteStates({...committed,boxes},{partial:true});
  assert.equal(partial({WY:committed.boxes.WY}),true);
  for(const boxes of [{WY:[0,0,0,0]},{WY:[-111,95,-104,100]},{ZZ:committed.boxes.WY}])assert.equal(partial(boxes),false);
  // Only tests may ask for it.
  for(const name of ['app.js','data-loader.js','service-worker.js'])assert.doesNotMatch(fs.readFileSync(path.join(root,name),'utf8'),/partial\s*:\s*true/,name);
  assert.doesNotMatch(fs.readFileSync(path.join(root,'scripts/build-site-states.js'),'utf8'),/partial\s*:\s*true/);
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
  // ridb:238999 is Blowout Campground: in Wyoming's file, nearest city in Wyoming, inside Idaho (review finding 8).
  const expected={'osm:node:4988753123':'WY','ridb:274410':'CA','osm:way:1039718373':'VT','usfs:16656':'ID','osm:node:4897809145':'MT','ridb:238999':'ID'};
  // No id is assigned twice, and every listing's own state passes the cheap test.
  const all=Object.values(saved.exceptions).flat();assert.equal(new Set(all).size,all.length);
  for(const site of index.sites){const where=resolve(site.id,site.lat,site.lng);if(where.state)assert.equal(resolve.possible(site.id,site.lat,site.lng,where.state),true,site.id);}
  for(const [id,code] of Object.entries(expected))if(state(id)!==undefined)assert.equal(state(id),code,id);
});

// Codex round 3 of PR 292. The states here come from geography, not from the site's own resolver: Wyoming's borders are
// straight lines at 41 and 45 degrees north and about 111.05 and 104.05 degrees west, and Utah and Colorado end at 41
// north. The points are frozen, so a data refresh cannot change them.
test('listings on both sides of Wyoming\'s straight borders are placed by geography',()=>{
  const all=['ID','UT','WY','MT','SD','NE','CO'],points=[
    ['blowout',43.17134,-111.07291,'ID'],['south-fork',44.2784612,-106.9455333,'WY'],['black-fox',44.1448048,-103.8456029,'SD'],
    ['west-line-in',43,-111.03,'WY'],['west-line-out',43,-111.07,'ID'],['north-line-in',44.98,-107,'WY'],['north-line-out',45.02,-107,'MT'],
    ['south-line-in',41.02,-106,'WY'],['south-line-out',40.98,-106,'CO'],['utah-notch-in',41.02,-110,'WY'],['utah-notch-out',40.98,-110,'UT'],['above-utah',41.5,-111.07,'UT'],
    ['east-line-in',42,-104.07,'WY'],['east-line-out',42,-104.03,'NE'],['east-line-out-north',44,-104.03,'SD']];
  // Every listing claims every nearby state, and the order is reversed for a second build, so the file it came from decides nothing.
  for(const states of [all,[...all].reverse()]){
    const data=fromRepository({source_sha256:{},sites:points.map(([id,lat,lng])=>({id,legacy_ids:[],name:id,states,lat,lng}))});
    const resolve=DataQuality.siteStateResolver(data,JSON.parse(fs.readFileSync(path.join(root,'data/places-us.json'),'utf8')).places);
    for(const [id,lat,lng,state] of points){
      assert.equal(resolve(id,lat,lng).state,state,id);
      for(const other of all)if(other===state)assert.equal(resolve.possible(id,lat,lng,other),true,id);
    }
  }
});

test('the browser loads the state file lazily, the worker validates it, and the release ships a freshly built copy',()=>{
  const read=file=>fs.readFileSync(path.join(root,file),'utf8');
  const app=read('app.js'),loader=read('data-loader.js'),pkg=JSON.parse(read('package.json'));
  // The loader owns the file and the check. The search box only asks, and never reads the file or a hash itself.
  assert.match(loader,/fetchJSON\('data\/campsites\/site-states\.json'\)/);
  assert.match(loader,/const catalogueVerified=\(\)=>!!check\.states&&!!state\.index&&check\.meta\?\.index===state\.index&&check\.meta\.hash===check\.states\.catalogue&&\(!check\.index\|\|check\.index\.hash===check\.states\.catalogue\);/,'a state is shown only for a state file verified against the catalogue in use');
  assert.doesNotMatch(app,/site-states\.json|subtle\.digest/);
  assert.match(app,/const verifiedStates=\(\)=>KampTrailData\.getVerifiedSiteStates\(indexData\);/);
  assert.match(read('service-worker.js'),/path\.endsWith\('site-states\.json'\) \? data\?\.version===1/);
  assert.match(read('scripts/build-release.js'),/'site-states\.json'\]\.includes\(file\)/);
  for(const name of ['build','build:search'])assert.match(pkg.scripts[name],/build-search-index\.js && node scripts\/build-site-states\.js/,name);
});

test('a state name that holds another state name is read as the longer state',()=>{
  const DataQuality=require('../data-quality.js'),names={VA:'Virginia',WV:'West Virginia',KS:'Kansas',AR:'Arkansas',WA:'Washington'};
  const normalize=s=>String(s).toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),read=q=>DataQuality.stateQualifier(q,names,normalize);
  assert.equal(read('West Virginia'),null);assert.equal(read('Virginia'),null);
  assert.deepEqual(read('Morgantown West Virginia'),{name:'morgantown',state:'WV'});assert.deepEqual(read('Morgantown, West Virginia'),{name:'morgantown',state:'WV'});
  assert.deepEqual(read('Morgantown Virginia'),{name:'morgantown',state:'VA'});assert.deepEqual(read('Camden Arkansas'),{name:'camden',state:'AR'});
  // A comma says where the name ends.
  assert.deepEqual(read('West, Virginia'),{name:'west',state:'VA'});
});
