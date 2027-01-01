const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const sp=require('../scripts/build-state-pages.js'),svc=require('../scripts/build-service-pages.js');
const freeSlugs=new Map(sp.build().rows.map(r=>[sp.slugOf(r.name),r.free]));
const services=svc.build({freeSlugs});
const withLinks=sp.build({services:services.rows});
// Live files change with every data refresh, so tests on them check behavior only. Exact counts, and which state has a
// list, use the fixed records below. Reads of the four data files are swapped, and a fresh copy of the builder is loaded.
const path=require('node:path'),builder=require.resolve('../scripts/build-service-pages.js');
function fixtureBuild({items,sites=[],records={},freeSlugs=new Map()}){
  const at='2026-01-02T00:00:00Z',swap=new Map(Object.entries({
    'data/services/services.json':{version:1,items},
    'data/services/index.json':{coverage:[{region:'US',kind:'geofabrik',retrieved_at:at,extract_timestamp:at}]},
    'data/services/dump-reviews.json':{version:1,source:{name:'Boondock or Bust',url:'https://boondockorbust.com/rv-water-dump-station-finder/',license:'ODbL-1.0',feed_revision:1},retrieved_at:at,count:Object.keys(records).length,records},
    'data/campsites/search-index.json':{sites}
  }).map(([file,data])=>[path.join(__dirname,'..',file),JSON.stringify(data)]));
  const read=fs.readFileSync,cached=require.cache[builder];
  delete require.cache[builder];
  fs.readFileSync=(file,...rest)=>swap.get(file)??read(file,...rest);
  try{return require(builder).build({freeSlugs});}finally{fs.readFileSync=read;require.cache[builder]=cached;}
}
let nextId=1;
// `n` pins about 1.1 km apart, the first `named` of them with a name.
const pins=(code,n,named,lat,lng,extra={})=>Array.from({length:n},(_,i)=>[lng,+(lat+i*0.01).toFixed(4),code,i<named?`Fixture stop ${i+1}`:'',{t:'node',o:String(nextId++),...extra}]);
const ld=html=>JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\u003c/g,'<'));

test('service pages have one h1, canonical, valid structured data, as-of date and no active free-camping nav state',()=>{
  assert.ok(services.files.size>=36); // A sharp loss of state lists should stop a refresh for review.
  for(const [rel,html] of services.files){
    assert.equal((html.match(/<h1\b/g)||[]).length,1,rel);
    const url='https://kamptrail.com/'+(rel.endsWith('index.html')?rel.replace('index.html',''):rel);
    assert.ok(html.includes(`<link href="${url}" rel="canonical"/>`),rel);
    const data=ld(html);assert.ok(data['@graph'].some(n=>n['@type']==='CollectionPage'),rel);
    assert.match(html,/(?:Data as of|as of) [A-Z][a-z]+ \d+, 20\d\d/i,rel);
    assert.ok(!html.includes('aria-current="page">Free camping'),rel);
    assert.match(html,/OpenStreetMap contributors/,rel);
  }
});
test('service pages state what is not verified and make no fee, hours or drinkability claims',()=>{
  for(const [rel,html] of services.files){
    const copy=html.replace(/<table[\s\S]*?<\/table>/g,'');
    assert.match(copy,/not verified|Not verified|does not verify|nobody from KampTrail/i,rel);
    assert.ok(!/\b(?:open 24|24 hours|free to use|no charge|potable water|safe to drink)\b/i.test(copy),rel);
  }
});
test('hub counts equal the sum of state page rows for each kind',()=>{
  for(const kind of ['dump']){
    const rows=services.rows.filter(r=>r.kind===kind);assert.ok(rows.length>=3,kind);
    let tableRows=0;
    for(const r of rows){const html=services.files.get(`${svc.KINDS[kind].dir}/${r.slug}.html`);assert.ok(html,r.slug);const n=(html.match(/<a href="\/#spot=/g)||[]).length;assert.equal(n,r.count,r.slug);tableRows+=n;assert.ok(r.count>=svc.MIN_ITEMS,r.slug);}
    const hub=services.files.get(`${svc.KINDS[kind].dir}/index.html`);assert.ok(hub.includes(tableRows.toLocaleString('en-US')),kind);
  }
});
test('all water fill points sit on one page, in a section per state, and every pin is linked or counted as map only',()=>{
  assert.deepEqual([...services.files.keys()].filter(f=>f.startsWith('rv-water-fill/')),['rv-water-fill/index.html']);
  const html=services.files.get('rv-water-fill/index.html'),rows=services.rows.filter(r=>r.kind==='water');assert.ok(rows.length>0);
  const pins=[...html.matchAll(/facility=([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(pins).size,pins.length);
  const bare=part=>Number(part.match(/<p>([\d,]+) more pins? ha(?:s|ve) no useful name, landmark or access note in the source, so/)?.[1].replace(",","")||0);
  for(const r of rows){
    const section=html.split('<h2 ').find(part=>part.startsWith('id="'+r.slug+'"'));assert.ok(section,r.slug);
    assert.equal((section.match(/<a href="\/#spot=/g)||[]).length+bare(section),r.count,r.slug);
  }
});
test('every spot link carries valid coordinates inside the lower 48, Alaska or Hawaii range',()=>{
  for(const [rel,html] of services.files)for(const m of html.matchAll(/\/#spot=(-?\d+\.\d+),(-?\d+\.\d+)/g)){const lat=+m[1],lng=+m[2];assert.ok(lat>17&&lat<72&&lng>-180&&lng<-60,rel+': '+m[0]);}
});
test('state free-camping pages link to the service pages that exist for the same state',()=>{
  let links=0;
  for(const r of services.rows.filter(r=>r.kind==='dump')){
    const html=withLinks.files.get(`free-camping/${r.slug}.html`);if(!html)continue;
    assert.match(html,/RV dump stations \([\d,]+\)/,r.slug);links++;
  }
  assert.ok(links>0);
});
test('sitemap includes every service page',()=>{
  const map=sp.sitemap(new Map([...withLinks.files,...services.files]));
  for(const [rel] of services.files){const url='https://kamptrail.com/'+(rel.endsWith('index.html')?rel.replace('index.html',''):rel);assert.ok(map.includes(`<loc>${url}</loc>`),url);}
});

test('service state pages link to the free-camping page for the same state',()=>{
  for(const r of services.rows.filter(r=>r.kind==='dump')){
    const link=`<a href="/free-camping/${r.slug}.html">${freeSlugs.get(r.slug)===0?'Dispersed':'Free'} camping in `;
    assert.equal(services.files.get(`rv-dump-stations/${r.slug}.html`).includes(link),freeSlugs.has(r.slug),r.slug);
  }
});
test('state page titles stay under 70 characters and no generated copy claims unknown-fee areas charge nothing',()=>{
  for(const [rel,html] of withLinks.files){const t=html.match(/<title>(.*?)<\/title>/)[1];assert.ok(t.length<=70,rel+' '+t.length);assert.ok(!/charge nothing/.test(html),rel);}
});
test('service pages need enough named rows and no placeholder site names appear on free pages',()=>{
  for(const r of services.rows.filter(r=>r.kind==='dump')){const h=services.files.get(`${svc.KINDS[r.kind].dir}/${r.slug}.html`);assert.ok((h.match(/<th scope="row">Unnamed /g)||[]).length<=r.count-8,r.slug);}
  for(const [rel,html] of withLinks.files)assert.ok(!/>(?:Camp)?Sites? #?\d+</i.test(html),rel);
});

test('every water directory warns before the first table and retains the detailed warning',()=>{
  for(const [rel,html] of services.files)if(rel.startsWith('rv-water-fill/')){
    const first=html.indexOf('<table');
    assert.match(html.slice(0,first),/Water quality and public access are unverified/,rel);
    assert.match(html.slice(first),/Whether the water is drinkable is not verified/,rel);
  }
});

test('map identities, source restrictions and review citations belong to that exact service',()=>{
  const {items}=require('../data/services/services.json');
  const {records}=require('../data/services/dump-reviews.json');
  const points=new Map(items.filter(i=>['d','w'].includes(i[2])).map(i=>[i[2]+':osm:'+i[4].t+':'+i[4].o,i]));
  for(const [rel,html] of services.files){
    if(rel==='rv-dump-stations/index.html')continue;
    const dates=[];
    for(const [row] of html.matchAll(/<tr><th scope="row">[\s\S]*?<\/tr>/g)){
      const link=row.match(/href="\/#spot=([^&]+)&amp;facility=([^"]+)"/);
      assert.ok(link,rel);
      const key=decodeURIComponent(link[2]),point=points.get(key);
      assert.ok(point,key);
      assert.equal(point[2],rel.startsWith('rv-water-fill/')?'w':'d');
      assert.equal(link[1],point[1].toFixed(5)+','+point[0].toFixed(5));
      if(point[4].dw==='no')assert.match(row,/Not for drinking/);
      if(point[4].a==='private')assert.match(row,/Access: private/);
      const review=point[2]==='d'&&records[key.slice(2)];
      assert.equal(row.includes('<details>'),Boolean(review),key);
      if(review){
        dates.push(review.reviewed);
        if(review.source_url)assert.ok(row.includes('href="'+sp.helpers.esc(review.source_url)+'"'),key);
        if(review.notes)assert.ok(row.includes(sp.helpers.esc(review.notes)),key);
      }else assert.doesNotMatch(row,/Source checked/);
    }
    if(dates.length){
      const latest=dates.sort().at(-1);
      assert.ok(html.includes('Latest dump station review: '+sp.helpers.longDate(latest)));
      assert.ok(ld(html)['@graph'][0].dateModified>=latest);
    }
  }
});

test('cross-border service links are reciprocal and lead to published lists',()=>{
  for(const [rel,html] of services.files){
    const block=html.match(/<p>Looking near the state line\?.*?<\/p>/)?.[0]||'';
    for(const [,other] of block.matchAll(/href="\/([^"]+)"/g)){
      assert.notEqual(rel,other);
      assert.ok(services.files.get(other)?.includes('href="/'+rel+'"'),other);
    }
  }
});

test('titles and hub rows count separate places, keep every pin, and use a 100 meter rule',()=>{
  const near={lat:46,lng:-100},same={lat:46.0005,lng:-100},far={lat:46.01,lng:-100};
  assert.equal(svc.countPlaces([near,same,far]),2);
  assert.equal(svc.countPlaces([near,far]),2);
  assert.equal(svc.countPlaces([]),0);
  for(const r of services.rows.filter(r=>r.kind==='dump')){
    const html=services.files.get(`${svc.KINDS[r.kind].dir}/${r.slug}.html`),title=html.match(/<title>(.*?)<\/title>/)[1];
    assert.ok(r.places<=r.count,r.slug);
    assert.match(title,new RegExp(': '+r.places.toLocaleString('en-US')+' mapped'),r.slug);
    assert.equal(html.includes('separate places. Pins within 100 meters'),r.places<r.count,r.slug);
    assert.ok(!/non-customers\./.test(html)||/or whether the site is open to non-customers\./.test(html),r.slug);
  }
});

test('unnamed pins share a row only when nothing sets them apart, and a landmark is a distance, not an owner',()=>{
  const pin=(id,lat,extra={})=>({id,lat,lng:-100,name:'',review:null,beside:null,...extra});
  const rows=svc.tableRows([pin('a',46),pin('b',46.0005),pin('c',46.01),pin('d',46.0001,{name:'Named'}),pin('e',46.0002,{access:'private'}),pin('f',46.0003,{review:{status:'open'}})]);
  assert.deepEqual(rows.map(r=>r.map(s=>s.id).join('')),['ab','c','d','e','f']);
  // 38 unnamed pins a few meters apart beside one campground. A review sets its pin apart, so 37 stay grouped.
  const loop=Array.from({length:38},(_,i)=>[-99,+(47+i*0.00001).toFixed(5),'d','',{t:'node',o:String(9000+i)}]);
  const items=[...loop,...pins('d',8,8,47.2,-99)],camps=[{id:'camp',name:'Fixture Bay Campground',lat:47.001,lng:-99,m:{t:'established'}}];
  const page=records=>fixtureBuild({items,sites:camps,records}).files.get('rv-dump-stations/north-dakota.html');
  const before=page({}),after=page({'osm:node:9000':{match:'osm_id',finder_id:'wt-1',status:'listed',access:'public',reviewed:'2026-01-01'}});
  assert.match(before,/Unnamed dump station, 38 pins<br><small>About \d+ ft from Fixture Bay Campground<\/small>/);
  assert.match(after,/Unnamed dump station, 37 pins<br><small>About \d+ ft from Fixture Bay Campground<\/small>/);
  assert.equal((after.match(/<td>Public access, January 1, 2026<\/td>/g)||[]).length,1);
  for(const html of [before,after]){
    assert.equal((html.match(/\/#spot=/g)||[]).length,46);
    assert.match(html,/does not mean the campground runs the dump station or lets visitors use it/);
  }
  const sites=JSON.parse(fs.readFileSync('data/campsites/search-index.json','utf8')).sites,names=new Set(sites.map(s=>sp.helpers.esc(s.name)));
  for(const html of services.files.values())for(const [,feet,name] of html.matchAll(/<small>About ([\d,]+) ft from ([^<]+)<\/small>/g)){
    assert.ok(Number(feet.replace(',',''))<=svc.LANDMARK_METERS*3.28084+50,name);assert.ok(names.has(name),name);
  }
});

test('the water page lists no stock tank, undrinkable or private point, and retired sections redirect',()=>{
  assert.equal(svc.notFillable({name:'Tub 66'}),true);assert.equal(svc.notFillable({name:'JTUB 078'}),true);
  assert.equal(svc.notFillable({name:'City Water Tank Fill Station'}),false);
  assert.equal(svc.notFillable({name:'',drinking:'no'}),true);assert.equal(svc.notFillable({name:'',access:'private'}),true);
  assert.equal(svc.notFillable({name:'',access:'customers'}),false);
  // Ten Maryland pins are likely wetlands. Four match coordinates in a published wetland study.
  assert.equal(svc.notFillable({name:'Dark Bay',id:'osm:node:5064224223'}),true);
  assert.equal(svc.notFillable({name:'Dark Bay',id:'osm:node:1'}),false);
  const listed=new Map(require('../data/services/services.json').items.filter(i=>i[2]==='w').map(i=>['w:osm:'+i[4].t+':'+i[4].o,i]));
  const live=services.files.get('rv-water-fill/index.html');
  for(const [,key] of live.matchAll(/facility=([^"]+)"/g)){
    const id=decodeURIComponent(key),point=listed.get(id);assert.ok(point,id);
    assert.equal(svc.notFillable({name:point[3],id:id.slice(2),access:point[4].a,drinking:point[4].dw}),false,id);
  }
  assert.match(live,/This page leaves out [\d,]+ points/);
});

test('the water page explains a state that lost its list, drops the explanation if the list returns, and keeps old addresses working',()=>{
  const {WETLANDS}=require('../services.js'),wetlands=[...WETLANDS].map((id,i)=>[-75.8,+(39+i*0.01).toFixed(4),'w','Dark Bay',{t:'node',o:id.split(':')[2]}]);
  const items=[...pins('d',15,8,46.3,-94.5),...pins('w',15,8,46.3,-94.5),...pins('w',15,8,35.8,-86.4),
    ...pins('w',12,0,34.5,-111.5),...pins('w',8,8,34.7,-111.5).map((p,i)=>[p[0],p[1],p[2],`Tub ${i}`,p[4]]),
    ...pins('w',14,0,39.2,-76.8),...wetlands,...pins('w',1,1,46.6,-94.5,{a:'private'}),...pins('w',1,1,46.7,-94.5,{dw:'no'})];
  const water=(extra=[])=>{const r=fixtureBuild({items:[...items,...extra]});return {rows:r.rows.filter(r=>r.kind==='water').map(r=>r.code),html:r.files.get('rv-water-fill/index.html')};};
  const {rows,html}=water();
  assert.deepEqual(rows,['MN','TN']);
  assert.match(html,/Why there is no Arizona list<\/h2>\n[^\n]*The 12 points that remain/);
  assert.match(html,/Why there is no Maryland list<\/h2>\n[^\n]*None of the 14 points that remain/);
  assert.match(html,/This page leaves out 20 points/);
  assert.doesNotMatch(html,/\bTub \d|Dark Bay|Not for drinking<|Access: private/i);
  const rules=fs.readFileSync('hosting.htaccess','utf8'),anchored=rules.match(/\^rv-water-fill\/\(([a-z|]+)\)/)[1].split('|');
  assert.deepEqual(anchored,['arizona','maryland','minnesota','tennessee']);
  for(const slug of anchored)assert.ok(html.includes(`<h2 id="${slug}"`),slug);
  const back=water([...pins('w',8,8,34.9,-111.5),...pins('w',8,8,39.4,-76.8)]);
  assert.deepEqual(back.rows,['AZ','MD','MN','TN']);
  assert.doesNotMatch(back.html,/Why there is no/);
  for(const slug of anchored)assert.equal(back.html.split(`<h2 id="${slug}"`).length,2,slug);
});

test('a camping link says dispersed when the state has no free area, and neighbouring lists link both ways',()=>{
  // Breckenridge, Minnesota is closest to Wahpeton, North Dakota among cities of 5,000 or more.
  const items=[...pins('d',15,8,46.26,-96.57),...pins('d',15,8,47,-99)];
  const {files}=fixtureBuild({items,freeSlugs:new Map([['minnesota',0],['north-dakota',3]])});
  const mn=files.get('rv-dump-stations/minnesota.html'),nd=files.get('rv-dump-stations/north-dakota.html');
  assert.match(mn,/>Dispersed camping in Minnesota</);assert.match(nd,/>Free camping in North Dakota</);
  assert.match(mn,/Looking near the state line\?[^\n]*rv-dump-stations\/north-dakota\.html/);
  assert.match(nd,/Looking near the state line\?[^\n]*rv-dump-stations\/minnesota\.html/);
});
// Mr Price decided on December 29, 2026 to keep the dump lists with no review yet in search.
test('a bay number is not a name, and a dump list with no review stays indexed and shows no review section',()=>{
  const reviewNames=new Set(Object.values(require('../data/services/dump-reviews.json').records).map(r=>r.name&&sp.helpers.esc(r.name)));
  for(const r of services.rows.filter(r=>r.kind==='dump')){
    const html=services.files.get(`rv-dump-stations/${r.slug}.html`);
    assert.ok(html.includes('<meta name="robots" content="max-image-preview:large"/>'),r.slug);
    if(!/<details><summary>Review details/.test(html)){assert.doesNotMatch(html,/id="reviews"/,r.slug);}
    // A review may give a pin a short brand name. The source's own one or two character bay number never shows.
    for(const m of html.matchAll(/<th scope="row">([^<]*)/g))assert.ok(m[1].trim().length>=3||reviewNames.has(m[1]),r.slug+': '+m[1]);
  }
  // Review coverage changes on refresh. Exercise the empty case even when all states have reviews.
  const source=require('../data/services/dump-reviews.json');
  const empty=svc.build({freeSlugs,reviews:{...source,count:0,records:{},beside:{}}});
  for(const r of services.rows.filter(r=>r.kind==='dump')){
    const html=empty.files.get(`rv-dump-stations/${r.slug}.html`);
    assert.ok(html.includes('<meta name="robots" content="max-image-preview:large"/>'),r.slug);
    assert.doesNotMatch(html,/id="reviews"|href="#reviews"|<summary>Review details|Latest dump station review:/,r.slug);
  }
});
test('the ten likely Maryland wetlands carry a caution on the map, in every language',()=>{
  const {WETLANDS,describeSource}=require('../services.js'),dir='data/services/snapshots/'+JSON.parse(fs.readFileSync('data/services/index.json','utf8')).snapshot_id;
  const text='The name and position suggest a natural wetland, not a water supply. RV use not confirmed.';
  // Fixed points prove each caution. The live files may drop a wetland, but may never show one without its caution.
  for(const id of WETLANDS){
    const point={id,name:'Dark Bay',categories:['water'],tags:{}};
    assert.ok(describeSource(point).includes(text),id);assert.ok(!describeSource({...point,id:'osm:node:1'}).includes(text));
  }
  for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.json')))for(const item of JSON.parse(fs.readFileSync(dir+'/'+f,'utf8')).items||[])if(item.categories.includes('water')){
    assert.equal(describeSource(item).includes(text),WETLANDS.has(item.id),item.id);
  }
  for(const l of ['es','fr'])assert.ok(fs.readFileSync(`locale-${l}.js`,'utf8').includes(`"${text}": "`),l);
});

test('a pin the source names only “Water” or “Dump Station” counts as unnamed, and no page says a site was visited',()=>{
  const built=svc.build();
  for(const [rel,html] of built.files){
    assert.doesNotMatch(html,/<th scope="row">(?:Water|Drinking Water|Potable Water|Dump Station|RV Dump(?: Station)?|Sanidump)</i,rel);
    assert.doesNotMatch(html,/visited each site/,rel);
    assert.match(html,/Nobody from KampTrail visited the sites/,rel);
  }
  for(const name of ['Mine Lick Creek','Water source (river)','Radium Hot Spring','Triathlon turn point','Water and shower stop for bikes'])assert.equal(svc.notFillable({name}),true,name);
  for(const name of ['Spring Lake Campground','River Run RV Park','Porter Sesnon Water Filling Station'])assert.equal(svc.notFillable({name}),false,name);
  assert.match(built.files.get('rv-water-fill/index.html'),/or only a general one such as “Water”/);
});

test('one pin per exact service identity, distinct pins at the same site keep their own map links',()=>{
  const items=pins('d',15,8,47,-99);
  const [x,y,kind,name,meta]=items[0];
  const repeat=[x,y,kind,name,{o:meta.o,t:meta.t}];
  const second=[x,y,kind,name,{o:meta.o,t:'way'}];
  const result=fixtureBuild({items:[...items,repeat,second]});
  assert.equal(result.rows.find(r=>r.kind==='dump'&&r.code==='ND').count,16);
  assert.equal((result.files.get('rv-dump-stations/north-dakota.html').match(/\/#spot=/g)||[]).length,16);
  assert.throws(()=>fixtureBuild({items:[...items,[x,y,kind,name,{...meta,a:'private'}]]}),/Conflicting service records/);
});
test('Saranac Lake pins share a row without merging IDs, nearby chains and opposite directions stay separate',()=>{
  const pins=[[44.3040263,-74.3801464],[44.3040079,-74.3800529],[44.304003,-74.3799201]]
    .map(([lat,lng],i)=>({id:'osm:node:'+(12095809617+i),lat,lng}));
  assert.deepEqual(svc.tableRows(pins),[pins]);
  assert.equal(svc.countPlaces(pins),1);
  const chain=[0,1,2].map(i=>({id:'test'+i,lat:46+i*0.0007,lng:-100}));
  assert.equal(svc.countPlaces(chain),2);
  assert.equal(svc.countPlaces([...chain].reverse()),2);
  assert.equal(svc.tableRows(chain).length,2);
  assert.equal(svc.countPlaces([{...chain[0],name:'Eastbound'},{...chain[1],name:'Westbound'}]),2);
});
