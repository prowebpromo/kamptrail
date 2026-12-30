const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const {withEmptyHistory,webcrypto}=require('./helpers/listing-history-fixture.js');
function harness(fetcher, overrides={}) {
  const evented=target=>Object.assign(target,{handlers:{},on(type,fn){(this.handlers[type]||=[]).push(fn);return this;},fire(type,event={}){for(const fn of this.handlers[type]||[])fn(event);return this;}});
  const events=[], cluster={layers:[],addLayers(items){this.layers.push(...items);},removeLayer(item){this.layers=this.layers.filter(x=>x!==item);}};
  const bounds={getSouth:()=>42.9,getNorth:()=>43.1,getWest:()=>-75.2,getEast:()=>-75,contains:([lat,lng])=>lat>=42.9&&lat<=43.1&&lng>=-75.2&&lng<=-75};
  const map=evented({getBounds:()=>bounds,addLayer(){},removeLayer(){},hasLayer(){return false;},getZoom:()=>10,setView(){},closePopup(){const marker=this._popup;if(marker){this._popup=null;marker.opened=false;marker.fire('popupclose');this.fire('popupclose');}}});
  const context={console:{warn(){},log(){}},fetch:fetcher,Response,Headers,setTimeout,clearTimeout,AbortController,URL,CustomEvent:class{constructor(type,opts){this.type=type;this.detail=opts.detail;}},document:{addEventListener(){}},dispatchEvent:e=>events.push(e),L:{markerClusterGroup:()=>cluster,divIcon:o=>o,marker:(coords,opts)=>evented({coords,opts,bindPopup(html){this.html=html;return this;},setPopupContent(html){this.html=html;return this;},isPopupOpen(){return !!this.opened;},isOpen(){return !!this.opened;},openPopup(){this.opened=true;map._popup=this;return this;}})}};
  Object.assign(context,overrides);
  if(overrides.historyFixture!==false)context.fetch=withEmptyHistory(context.fetch);context.crypto=webcrypto;context.TextEncoder=TextEncoder;
  context.window=context;
  vm.createContext(context);
  vm.runInContext(fs.readFileSync('data-quality.js','utf8'),context);
  vm.runInContext(fs.readFileSync('listing-history.js','utf8'),context);
  vm.runInContext(fs.readFileSync('data-loader.js','utf8'),context);
  return {api:context.KampTrailData,context,map,bounds,cluster,events};
}
const feature=(props={})=>({type:'Feature',geometry:{type:'Point',coordinates:[-75.1,43]},properties:{name:'Campsite',...props}});
const response=data=>({ok:true,json:async()=>data});

function historicalFixture(){
 const history={version:1,listings:[{id:'osm:node:99',legacy_ids:['old-saved-id'],name:'Original Historical Camp',lat:43,lng:-75.1,states:['NY'],source_dates:[{source_record_id:'osm:node:99',retrieved_at:'2026-10-01',updated_at:null}],source_urls:[{source_record_id:'osm:node:99',url:'https://www.openstreetmap.org/node/99'}],reason:'historical_identity_pending_reconciliation',archived_at:'2026-11-15T12:00:00Z'}]};
 const raw=JSON.stringify(history)+'\n',hash=require('node:crypto').createHash('sha256').update(raw).digest('hex');
 const rows=[feature({id:'osm:node:99',osm_id:99,osm_type:'node',tourism:'camp_site',name:'Original Historical Camp'}),feature({id:'ridb:123',facility_id:123,name:'Current Campground',legacy_ids:['osm:node:99','old-saved-id']})];
 const sourceRaw=JSON.stringify({type:'FeatureCollection',features:rows}),sourceHash=require('node:crypto').createHash('sha256').update(sourceRaw).digest('hex');
 const searchRaw=JSON.stringify({version:1,history_sha256:hash,sites:[{id:'ridb:123',name:'Current Campground',legacy_ids:['osm:node:99','old-saved-id'],states:['NY']},{id:'osm:node:99',name:'Original Historical Camp',legacy_ids:['old-saved-id'],states:['NY']}]}),searchHash=require('node:crypto').createHash('sha256').update(searchRaw).digest('hex');
 const fetcher=async url=>{
  if(url.endsWith('withdrawn.json'))return new Response(raw);
  if(url==='data/campsites/index.json')return new Response(JSON.stringify({states:[{state:'NY',count:1}],total_sites:1,history_sha256:hash,source_sha256:{'data/campsites/NY_merged.geojson':sourceHash}}));
  if(url.endsWith('search-index.json'))return new Response(searchRaw);
  if(url.endsWith('identity-hosts.json'))return new Response(JSON.stringify({version:1,index_sites:2,index_sha256:searchHash,history_sha256:hash,hosts:{'ridb:123':['osm:node:99','old-saved-id']}}));
  if(url.endsWith('_merged.geojson'))return new Response(sourceRaw);
  return new Response('{}');
 };
 return {history,raw,hash,fetcher,sourceRaw,sourceHash};
}

test('historical own IDs and aliases never become current data, identity aliases, markers or search results',async()=>{
 const f=historicalFixture(),h=harness(f.fetcher,{historyFixture:false});await h.api.init(h.map);
 assert.deepEqual([...h.api.getAllCampsites()].map(s=>s.properties.id),['ridb:123']);
 assert.equal(h.api.getCampsiteById('old-saved-id'),undefined);assert.equal(h.api.getCampsiteById('osm:node:99'),undefined);
 assert.equal(h.api.identityIds('ridb:123').includes('old-saved-id'),false);
 assert.equal(h.api.getIdentityStatus().hosts,'published');
 const search=await h.api.loadSearchIndex();assert.equal(search.sites.length,1);assert.equal(search.sites[0].legacy_ids.length,0);
 const result=await h.api.resolveListing('old-saved-id');assert.equal(result.kind,'historical');assert.equal(result.feature.properties.id,'osm:node:99');
 assert.equal(result.record.source_dates[0].updated_at,null);assert.equal(result.feature.properties.fee_status,undefined);assert.equal(result.feature.properties.rig_friendly,undefined);
 assert.equal(h.cluster.layers.length,1);
});

test('missing history fails closed for state and search admission and explicit retry recovers',async()=>{
 const f=historicalFixture();let unavailable=true;
 const h=harness(url=>unavailable&&url.endsWith('withdrawn.json')?Promise.reject(Error('offline')):f.fetcher(url),{historyFixture:false});
 await h.api.init(h.map);assert.equal(h.api.getAllCampsites().length,0);assert.equal(h.api.getLoadStatus().history,'unavailable');
 await assert.rejects(h.api.loadSearchIndex(),/Listing history is unavailable/);
 unavailable=false;await h.api.retryHistory();await h.api.loadStates(['NY']);assert.equal(h.api.getAllCampsites().length,1);
});

test('validated historical records resolve from offline cache, but old registry with newer index fails closed',async()=>{
 const f=historicalFixture(),caches=cacheStorage(),location={href:'https://example.test/kamptrail/'};
 const first=harness(f.fetcher,{historyFixture:false,caches,location});await first.api.init(first.map);
 const offline=harness(async()=>{throw Error('offline');},{historyFixture:false,caches,location});await offline.api.init(offline.map);
 assert.equal((await offline.api.resolveListing('old-saved-id')).record.id,'osm:node:99');assert.equal(offline.api.getAllCampsites().length,1);
 const mixed=harness(async url=>{if(url==='data/campsites/index.json')return new Response(JSON.stringify({states:[],total_sites:1,history_sha256:'0'.repeat(64)}));throw Error('offline');},{historyFixture:false,caches,location});
 await mixed.api.init(mixed.map);assert.equal(mixed.api.getAllCampsites().length,0);assert.equal(mixed.api.getLoadStatus().history,'unavailable');await assert.rejects(mixed.api.loadSearchIndex());
});

const amenityPayload=()=>({version:1,source:{name:'Recreation.gov RIDB full export',url:'https://ridb.recreation.gov/downloads/RIDBFullExport_V1_CSV.zip',sha256:'a'.repeat(64),inspected_at:'2026-10-30T12:00:00Z',original_retrieved_at:null,attribute_updated_at:null,archive_entry_time:'2026-10-21T18:46:28',archive_entry_timezone:null,basis:'frozen_public_export_cache',http_last_modified:null},facilities:{'123':{sites:2,amenities:{drinking_water:{reported:1,negative:0,unknown:1,conflict:0,qualifiers:{peak_season:1,hand_pump:1}},shower:{reported:1,negative:0,unknown:0,conflict:0,qualifiers:{coin:1}},picnic_table:{reported:0,negative:1,unknown:0,conflict:1,qualifiers:{}}}}}});

test('old bound metadata rejects newer state bytes and Retry accepts a coherent generation',async()=>{
 const f=historicalFixture(),caches=cacheStorage(),location={href:'https://example.test/kamptrail/'};let newer=true;
 const h=harness(url=>url.endsWith('_merged.geojson')&&newer?Promise.resolve(new Response(f.sourceRaw+' ')):f.fetcher(url),{historyFixture:false,caches,location});
 await h.api.init(h.map);assert.equal(h.api.getAllCampsites().length,0);assert.equal(h.api.getLoadStatus().history,'unavailable');
 assert.equal(caches.writes.some(url=>url.endsWith('_merged.geojson')),false);
 newer=false;await h.api.retryHistory();assert.equal(h.api.getAllCampsites().length,1);assert.equal(h.api.getLoadStatus().history,'ready');
});

test('retry replaces mismatched metadata and removes newly historical IDs already shown in this visit',async()=>{
 const f=historicalFixture(),next=JSON.parse(f.raw);next.listings.push({...next.listings[0],id:'ridb:123',legacy_ids:[],name:'Current Campground',source_dates:[{source_record_id:'ridb:123',retrieved_at:null,updated_at:null}],source_urls:[]});
 const nextRaw=JSON.stringify(next)+'\n',nextHash=require('node:crypto').createHash('sha256').update(nextRaw).digest('hex');let phase='old';
 const h=harness(async url=>{
  if(url.endsWith('withdrawn.json'))return new Response(phase==='coherent'?nextRaw:f.raw);
  if(url==='data/campsites/index.json'&&phase!=='old')return new Response(JSON.stringify({states:[{state:'NY',count:0}],total_sites:0,history_sha256:nextHash,source_sha256:{'data/campsites/NY_merged.geojson':f.sourceHash}}));
  return f.fetcher(url);
 },{historyFixture:false});
 await h.api.init(h.map);assert.equal(h.api.getAllCampsites().length,1);
 phase='mismatched';await assert.rejects(h.api.retryHistory());assert.equal(h.api.getAllCampsites().length,0);
 phase='coherent';await h.api.retryHistory();assert.equal(h.api.getAllCampsites().length,0);assert.equal(h.api.getCampsiteById('ridb:123'),undefined);assert.equal((await h.api.resolveListing('ridb:123')).kind,'historical');
});

function agencyGenerationFixture(){
 const f=historicalFixture(),agency=id=>JSON.stringify({type:'FeatureCollection',features:[feature({id:'blm-area:'+id,name:'Agency campground '+id,type:'dispersed',source:'Bureau of Land Management',sources:['Bureau of Land Management'],camping_activity:'BLM camping area',schema_version:3,state:'NY',amenities:[],rig_friendly:[]})]});
 const oldRaw=agency(321),newRaw=agency(322),digest=raw=>require('node:crypto').createHash('sha256').update(raw).digest('hex');
 const mode={phase:'old',fail:false,delay:false};let release,started;
 const waiting=new Promise(resolve=>started=resolve);
 const fetcher=async url=>{
  if(url==='data/campsites/index.json'){const d=await (await f.fetcher(url)).json();return new Response(JSON.stringify({...d,source_sha256:{...d.source_sha256,'data/campsites/agency/NY.geojson':digest(mode.phase==='old'?oldRaw:newRaw)}}));}
  if(url==='data/campsites/agency/index.json')return new Response(JSON.stringify({version:1,states:['NY'],counts:{NY:1}}));
  if(url==='data/campsites/agency/NY.geojson'){if(mode.delay&&mode.phase==='old'){started();return new Promise(resolve=>{release=()=>resolve(new Response(oldRaw));});}return mode.fail?new Response('unavailable',{status:503}):new Response(mode.phase==='old'?oldRaw:newRaw);}
  return f.fetcher(url);
 };
 return {mode,fetcher,waiting,release:()=>release()};
}

test('history retry cannot retain old agency raw data when the new generation agency request fails',async()=>{
 const f=agencyGenerationFixture(),h=harness(f.fetcher,{historyFixture:false});await h.api.init(h.map);assert.equal(h.api.getAllCampsites().length,2);
 f.mode.phase='new';f.mode.fail=true;await h.api.retryHistory();
 assert.deepEqual([...h.api.getAllCampsites()].map(s=>s.properties.id),['ridb:123']);assert.equal(h.api.getLoadStatus().agencyFailedStates[0].state,'NY');
});

test('a delayed old agency response cannot reinsert old records or failures after a generation retry',async()=>{
 const f=agencyGenerationFixture(),h=harness(f.fetcher,{historyFixture:false});
 h.map.getBounds=()=>({getSouth:()=>-10,getNorth:()=>-9,getWest:()=>-140,getEast:()=>-139,contains:()=>false});
 await h.api.init(h.map);f.mode.delay=true;const oldLoad=h.api.loadStates(['NY']);await f.waiting;
 f.mode.phase='new';await h.api.retryHistory();await h.api.loadStates(['NY']);f.release();await oldLoad;
 assert.deepEqual([...h.api.getAllCampsites()].map(s=>s.properties.id).sort(),['blm-area:322','ridb:123']);assert.equal(h.api.getLoadStatus().history,'ready');assert.equal(h.api.getLoadStatus().agencyFailedStates.length,0);
});

// 2.67.0 second review finding 7: one catalogue check, kept by the loader, for every path that loads the name list.
function verificationFixture(){
 const f=historicalFixture(),digest=raw=>require('node:crypto').createHash('sha256').update(raw).digest('hex');
 const sources={'data/campsites/NY_merged.geojson':f.sourceHash},other={'data/campsites/NY_merged.geojson':'f'.repeat(64)};
 const committed=JSON.parse(fs.readFileSync('data/campsites/site-states.json','utf8'));
 const states=JSON.stringify({version:1,catalogue:digest(JSON.stringify(sources)),boxes:committed.boxes,exceptions:{}});
 const mode={search:sources,meta:sources,states,hold:null},asked=[];
 const fetcher=async url=>{
  if(url.endsWith('site-states.json')){asked.push(url);return mode.states===null?new Response('',{status:404}):new Response(mode.states);}
  if(url==='data/campsites/index.json'){const d=await (await f.fetcher(url)).json();return new Response(JSON.stringify({...d,source_sha256:mode.meta}));}
  if(url.endsWith('search-index.json')){const raw=JSON.stringify({...await (await f.fetcher(url)).json(),source_sha256:mode.search});if(mode.hold)await mode.hold;return new Response(raw);}
  return f.fetcher(url);
 };
 const told=h=>h.events.filter(e=>e.type==='kamptrail:catalogueverification').map(e=>({...e.detail}));
 return {mode,fetcher,asked,told};
}
const gate=()=>{let open;const wait=new Promise(resolve=>{open=resolve;});return {wait,open};};

test('the state file is verified against the metadata, and a name list from any path withdraws it',async()=>{
 for(const [path,load] of [['search',h=>h.api.loadSearchIndex()],['shared link or saved stop',h=>h.api.resolveListing('osm:node:12345')]]){
  const f=verificationFixture(),h=harness(f.fetcher,{historyFixture:false});await h.api.init(h.map);
  assert.equal(h.api.catalogueVerified(),false,'nothing is claimed before the state file loads');assert.equal(h.api.getVerifiedSiteStates(),null);
  await h.api.loadSiteStates();assert.equal(h.api.catalogueVerified(),true);assert.ok(h.api.getVerifiedSiteStates());
  f.mode.search={'data/campsites/NY_merged.geojson':'f'.repeat(64)};
  await load(h);
  assert.equal(h.api.catalogueVerified(),false,path);assert.equal(h.api.getVerifiedSiteStates(),null,path);
  assert.deepEqual(f.told(h),[{verified:true,reset:false},{verified:false,reset:false}],path);
  // Asking again does not bring it back.
  await h.api.loadSiteStates();assert.equal(h.api.catalogueVerified(),false,path);
 }
});

test('a matching name list keeps the state file, and a caller holding another list gets no states',async()=>{
 const f=verificationFixture(),h=harness(f.fetcher,{historyFixture:false});await h.api.init(h.map);await h.api.loadSiteStates();
 const list=await h.api.loadSearchIndex();assert.equal(h.api.catalogueVerified(),true);
 assert.ok(h.api.getVerifiedSiteStates(list));assert.equal(h.api.getSearchIndex(),list);
 const next=await h.api.loadSearchIndex(true);assert.notEqual(next,list);
 assert.ok(h.api.getVerifiedSiteStates(next));assert.equal(h.api.getVerifiedSiteStates(list),null,'the replaced list was not the one checked');
});

test('a hash that cannot be computed, a missing or refused file and other metadata all mean unverified',async()=>{
 const cases={
  'no file':m=>{m.states=null;},
  'refused file':m=>{const d=JSON.parse(m.states);delete d.boxes.WY;m.states=JSON.stringify(d);},
  'metadata for another catalogue':m=>{m.meta={...m.meta,'data/campsites/WY_merged.geojson':'0'.repeat(64)};},
  'metadata without hashes':m=>{delete m.meta;},
 };
 for(const [why,change] of Object.entries(cases)){
  const f=verificationFixture();change(f.mode);const h=harness(f.fetcher,{historyFixture:false});await h.api.init(h.map).catch(()=>{});await h.api.loadSiteStates();
  assert.equal(h.api.catalogueVerified(),false,why);assert.equal(h.api.getVerifiedSiteStates(),null,why);
 }
 // The digest fails for the name list only, after the metadata passed.
 const f=verificationFixture(),h=harness(f.fetcher,{historyFixture:false});await h.api.init(h.map);await h.api.loadSiteStates();assert.equal(h.api.catalogueVerified(),true);
 const real=h.context.crypto;h.context.crypto={subtle:{digest:async()=>{throw Error('digest unavailable');}}};
 await h.api.loadSearchIndex();h.context.crypto=real;
 assert.equal(h.api.catalogueVerified(),false);
});

test('a catalogue reset clears the verification at once, and late answers from before it are dropped',async()=>{
 const f=verificationFixture(),h=harness(f.fetcher,{historyFixture:false});await h.api.init(h.map);await h.api.loadSiteStates();assert.equal(h.api.catalogueVerified(),true);
 const held=gate();f.mode.hold=held.wait;const late=h.api.loadSearchIndex();late.catch(()=>{});await new Promise(r=>setTimeout(r,20));
 f.mode.hold=null;f.mode.meta={...f.mode.meta,'data/campsites/WY_merged.geojson':'1'.repeat(64)};
 const retry=h.api.retryHistory();
 assert.equal(h.api.catalogueVerified(),false,'before the new metadata arrives');assert.deepEqual(f.told(h).at(-1),{verified:false,reset:true});
 await retry;held.open();await assert.rejects(late);
 assert.equal(h.api.getSearchIndex(),null,'the old name list is not recorded');
 await h.api.loadSiteStates();assert.equal(f.asked.length,2,'the state file is read again for the new catalogue');
 assert.equal(h.api.catalogueVerified(),false,'the new metadata describes other files');
});

test('a replaced name-list request cannot restore an earlier verification',async()=>{
 const f=verificationFixture(),h=harness(f.fetcher,{historyFixture:false});await h.api.init(h.map);await h.api.loadSiteStates();
 const held=gate();f.mode.hold=held.wait;const first=h.api.loadSearchIndex();await new Promise(r=>setTimeout(r,20));
 f.mode.hold=null;f.mode.search={'data/campsites/NY_merged.geojson':'f'.repeat(64)};
 await h.api.loadSearchIndex(true);assert.equal(h.api.catalogueVerified(),false);
 held.open();await first;
 assert.equal(h.api.catalogueVerified(),false,'the older, matching list arrived last and changes nothing');
});

// 2.67.0 third review finding 2: one rule decides whether a response is current, before the saved copy, the listing
// history and the caller.
const dataKey='kamptrail:https://example.test/kamptrail/:data-v1',indexURL='https://example.test/kamptrail/data/campsites/search-index.json';
// Every name-list request gets its own answer, released by the test. mark: a source hash that tells the answers apart.
function racedIndex(){
 const f=verificationFixture(),caches=cacheStorage(),requests=[];
 const fetcher=async url=>{
  if(!url.endsWith('search-index.json'))return f.fetcher(url);
  const held=gate(),request={mark:null,history:null,status:200,open:held.open};requests.push(request);await held.wait;
  if(request.status!==200)return new Response('',{status:request.status});
  const list=await (await f.fetcher(url)).json();
  return new Response(JSON.stringify({...list,...(request.mark?{source_sha256:{'data/campsites/NY_merged.geojson':request.mark.repeat(64)}}:{}),...(request.history?{history_sha256:request.history}:{})}));
 };
 const h=harness(fetcher,{historyFixture:false,caches,location:{href:'https://example.test/kamptrail/'}});
 const asked=async n=>{for(let i=0;i<200&&requests.length<n;i++)await new Promise(r=>setTimeout(r,2));assert.equal(requests.length,n);};
 const markOf=list=>list.source_sha256['data/campsites/NY_merged.geojson'][0];
 const saved=async()=>{const copy=await caches.stores.get(dataKey)?.get(indexURL)?.clone().json();return copy?markOf(copy):null;};
 return {f,h,caches,requests,asked,markOf,saved};
}
const settled=()=>new Promise(r=>setTimeout(r,20));

test('a replaced name-list answer reaches no caller, no saved copy and no history check, in either order',async()=>{
 for(const [order,bad] of [['after',false],['after',true],['before',false],['before',true]]){
  const why=`the replaced answer arrives ${order}, ${bad?'with':'without'} another history`;
  const {h,requests,asked,markOf,saved}=racedIndex();await h.api.init(h.map);assert.equal(h.api.getLoadStatus().history,'ready');
  const first=h.api.loadSearchIndex();await asked(1);const second=h.api.loadSearchIndex(true);await asked(2);
  requests[0].mark='a';requests[1].mark='b';if(bad)requests[0].history='0'.repeat(64);
  if(order==='before'){requests[0].open();await settled();assert.equal(h.api.getSearchIndex(),null,why);assert.equal(await saved(),null,why);requests[1].open();}
  else{requests[1].open();await second;requests[0].open();}
  const [one,two]=await Promise.all([first,second]);await settled();
  assert.equal(markOf(two),'b',why);assert.equal(one,two,why+': both callers hold the current list');
  assert.equal(h.api.getSearchIndex(),two,why);assert.equal(await saved(),'b',why);
  assert.equal(h.api.getLoadStatus().history,'ready',why);
  assert.equal(await h.api.loadSearchIndex(),two,why);
 }
});
test('a chain of replaced requests ends at the last one, and a failed replacement brings no older answer back',async()=>{
 const {h,requests,asked,markOf,saved}=racedIndex();await h.api.init(h.map);
 const loads=[h.api.loadSearchIndex()];await asked(1);loads.push(h.api.loadSearchIndex(true));await asked(2);loads.push(h.api.loadSearchIndex(true));await asked(3);
 requests.forEach((r,i)=>{r.mark='abc'[i];});
 requests[1].open();await settled();requests[2].open();await settled();requests[0].open();
 for(const list of await Promise.all(loads))assert.equal(markOf(list),'c');
 assert.equal(await saved(),'c');
 // The replacement fails: its own caller falls back to the saved copy, and so does the caller it replaced.
 const old=h.api.loadSearchIndex(true);await asked(4);const next=h.api.loadSearchIndex(true);await asked(5);
 requests[3].mark='d';requests[4].status=503;requests[4].open();requests[3].open();
 assert.equal(markOf(await next),'c');assert.equal(markOf(await old),'c');await settled();
 assert.equal(await saved(),'c');assert.equal(markOf(h.api.getSearchIndex()),'c');
});
test('a replaced request whose saved copy is still being written cannot overwrite the newer copy',async()=>{
 const {h,caches,requests,asked,markOf,saved}=racedIndex();await h.api.init(h.map);
 // The cache opens slowly for the first answer, so its write would land last.
 const held=gate(),open=caches.open.bind(caches);let slow=true;
 caches.open=async name=>{if(slow){slow=false;await held.wait;}return open(name);};
 const first=h.api.loadSearchIndex();await asked(1);requests[0].mark='a';requests[0].open();await settled();
 const second=h.api.loadSearchIndex(true);await asked(2);requests[1].mark='b';requests[1].open();await settled();
 held.open();
 assert.equal(markOf(await first),'b');assert.equal(markOf(await second),'b');await settled();
 assert.equal(await saved(),'b');
});
test('an answer from before a reset is not saved and does not touch the new history',async()=>{
 const {h,requests,asked,saved}=racedIndex();await h.api.init(h.map);
 const late=h.api.loadSearchIndex();late.catch(()=>{});await asked(1);requests[0].history='0'.repeat(64);
 await h.api.retryHistory();requests[0].open();await assert.rejects(late);await settled();
 assert.equal(await saved(),null);assert.equal(h.api.getLoadStatus().history,'ready');assert.equal(h.api.getSearchIndex(),null);
});
test('the same bad answer is refused, and not saved, when it is the current request',async()=>{
 const {h,requests,asked,markOf,saved}=racedIndex();await h.api.init(h.map);
 const good=h.api.loadSearchIndex();await asked(1);requests[0].mark='a';requests[0].open();await good;
 const bad=h.api.loadSearchIndex(true);await asked(2);requests[1].mark='b';requests[1].history='0'.repeat(64);requests[1].open();
 await assert.rejects(bad);await settled();
 assert.equal(h.api.getLoadStatus().history,'unavailable');assert.equal(await saved(),'a','the last good copy stays');
 assert.equal(markOf(h.api.getSearchIndex()),'a');
});
test('a request from before a reset fails even when a new one has already started',async()=>{
 const {h,caches,requests,asked,markOf,saved}=racedIndex();await h.api.init(h.map);
 // The first answer stops in its cache write.
 const held=gate(),open=caches.open.bind(caches);let slow=true;
 caches.open=async name=>{if(slow){slow=false;await held.wait;}return open(name);};
 const before=h.api.loadSearchIndex();before.catch(()=>{});await asked(1);requests[0].mark='a';requests[0].open();await settled();
 const reset=h.api.retryHistory();await settled();const after=h.api.loadSearchIndex();
 held.open();await reset;await asked(2);requests[1].mark='b';requests[1].open();
 await assert.rejects(before);assert.equal(markOf(await after),'b');await settled();assert.equal(await saved(),'b');
});
// 2.71.1: follow-ups from the last review of 2.67.0.
test('a replaced request fails with its replacement, also when an older list is loaded',async()=>{
 const {h,caches,requests,asked,markOf,saved}=racedIndex();await h.api.init(h.map);
 const good=h.api.loadSearchIndex();await asked(1);requests[0].mark='c';requests[0].open();await good;
 // A stops in its cache write, B is refused for another history, then A is released.
 const held=gate(),open=caches.open.bind(caches);let slow=true;
 const first=h.api.loadSearchIndex(true);const firstEnd=first.then(()=>'list',()=>'failed');await asked(2);
 caches.open=async name=>{if(slow){slow=false;await held.wait;}return open(name);};
 requests[1].mark='a';requests[1].open();await settled();
 const second=h.api.loadSearchIndex(true),secondEnd=second.then(()=>'list',()=>'failed');await asked(3);requests[2].mark='b';requests[2].history='0'.repeat(64);requests[2].open();
 assert.equal(await secondEnd,'failed');held.open();assert.equal(await firstEnd,'failed');await settled();
 assert.equal(await saved(),'c','the last good copy stays');assert.equal(markOf(h.api.getSearchIndex()),'c');
 // The next request is an ordinary one.
 const next=h.api.loadSearchIndex();await asked(4);requests[3].mark='d';requests[3].open();assert.equal(markOf(await next),'d');
});
// Two open tabs share the saved copies. Each harness is a tab. The older one was published with another listing history.
function twoTabs(){
 const caches=cacheStorage(),location={href:'https://example.test/kamptrail/'},digest=raw=>require('node:crypto').createHash('sha256').update(raw).digest('hex');
 // withdrawn: this publication also retires ridb:123, the one current listing of the fixture.
 const publish=(note,{withdrawn=false}={})=>{
  const f=historicalFixture(),retired=f.history.listings.map(l=>({...l,name:note}));
  if(withdrawn)retired.push({...retired[0],id:'ridb:123',legacy_ids:[],name:'Current Campground',source_dates:[{source_record_id:'ridb:123',retrieved_at:'2026-12-01',updated_at:null}],source_urls:[{source_record_id:'ridb:123',url:'https://www.recreation.gov/camping/campgrounds/123'}],reason:'source_absent_latest_feed',archived_at:'2026-12-20T12:00:00Z'});
  const raw=JSON.stringify({...f.history,listings:retired})+'\n',hash=digest(raw);
  return {hash,fetcher:async url=>{
   if(url.endsWith('withdrawn.json'))return new Response(raw);
   const answer=await f.fetcher(url);if(!/(?:campsites\/index|search-index|identity-hosts)\.json$/.test(url))return answer;
   return new Response(JSON.stringify({...await answer.json(),history_sha256:hash}));
  }};
 };
 const tab=fetcher=>harness(fetcher,{historyFixture:false,caches,location});
 const savedHistory=async name=>{const copy=await caches.stores.get(dataKey).get('https://example.test/kamptrail/data/campsites/'+name).clone().text();return name==='withdrawn.json'?digest(copy):JSON.parse(copy).history_sha256;};
 return {caches,publish,tab,savedHistory};
}
for(const held of ['search-index.json','campsites/index.json','withdrawn.json'])
test('an older tab whose '+held+' arrives last leaves the newer saved set usable offline',async()=>{
 const {publish,tab,savedHistory}=twoTabs(),before=publish('Before'),after=publish('After'),wait=gate();let asked=false;
 assert.notEqual(before.hash,after.hash);
 const old=tab(async url=>{if(url.endsWith(held)){asked=true;await wait.wait;}return before.fetcher(url);});
 const oldEnd=old.api.init(old.map).then(()=>old.api.loadSearchIndex()).catch(()=>{});
 for(let i=0;i<200&&!asked;i++)await new Promise(r=>setTimeout(r,2));assert.equal(asked,true);await settled();
 const recent=tab(after.fetcher);await recent.api.init(recent.map);await recent.api.loadSearchIndex();
 wait.open();await oldEnd;await settled();
 for(const name of ['withdrawn.json','index.json','search-index.json'])assert.equal(await savedHistory(name),after.hash,name);
 const offline=tab(async()=>{throw new TypeError('Offline');});await offline.api.init(offline.map);
 assert.equal(offline.api.getLoadStatus().history,'ready');assert.equal((await offline.api.loadSearchIndex()).sites.length,1);
 assert.equal((await offline.api.resolveListing('ridb:123')).kind,'active');
});
test('a saved copy dated ahead of the clock does not hold back later saves',async()=>{
 const {caches,publish,tab,savedHistory}=twoTabs(),before=publish('Before'),after=publish('After');
 const first=tab(before.fetcher);await first.api.init(first.map);await first.api.loadSearchIndex();
 for(const [url,copy] of caches.stores.get(dataKey))caches.stores.get(dataKey).set(url,new Response(await copy.text(),{headers:{'X-KampTrail-Requested':String(Date.now()+864e5)}}));
 const next=tab(after.fetcher);await next.api.init(next.map);await next.api.loadSearchIndex();
 for(const name of ['withdrawn.json','index.json','search-index.json'])assert.equal(await savedHistory(name),after.hash,name);
});
test('saves that belong to one listing history take turns across tabs, and a stuck turn never blocks loading',async()=>{
 const {publish,savedHistory,caches}=twoTabs(),after=publish('After'),location={href:'https://example.test/kamptrail/'},names=[];
 const navigator={locks:{request:async(name,options,run)=>{names.push(name+' '+options.mode);return run();}}};
 const h=harness(after.fetcher,{historyFixture:false,caches,location,navigator});await h.api.init(h.map);await h.api.loadSearchIndex();
 assert.equal(names.filter(name=>name===dataKey+' exclusive').length>=3,true,'history, metadata and name list share one turn');
 assert.ok(names.includes(dataKey+' shared'),'a listing file only reads the metadata');assert.equal(await savedHistory('search-index.json'),after.hash);
 const stuck={locks:{request:(name,{signal})=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('aborted'))))}};
 const quick=(run,ms,...rest)=>setTimeout(run,ms===3000?5:ms,...rest);
 const other=harness(after.fetcher,{historyFixture:false,caches:cacheStorage(),location,navigator:stuck,setTimeout:quick});
 await other.api.init(other.map);assert.equal((await other.api.loadSearchIndex()).sites.length,1);
});
// Codex review of head 92459309: the saved set stays one publication, in any order of requests and answers.
// data: a mark in the listing file. Two publications can share a listing history and differ in their listing files.
function catalogueSet(){
 const base=twoTabs(),digest=raw=>require('node:crypto').createHash('sha256').update(raw).digest('hex'),NY='data/campsites/NY_merged.geojson',root='https://example.test/kamptrail/';
 let clock=1e12;class Clock extends Date{static now(){return ++clock;}}
 const publish=(note,data,options)=>{
  const from=base.publish(note,options),raw=historicalFixture().sourceRaw+' '.repeat(data),source_sha256={[NY]:digest(raw)};
  return {hash:from.hash,source:digest(raw),fetcher:async url=>{
   if(url===NY)return new Response(raw);
   const answer=await from.fetcher(url);if(!/campsites\/(?:index|search-index)\.json$/.test(url))return answer;
   return new Response(JSON.stringify({...await answer.json(),source_sha256}));
  }};
 };
 const tab=(fetcher,extra={})=>harness(fetcher,{historyFixture:false,caches:base.caches,location:{href:root},Date:Clock,...extra});
 const text=async name=>{const copy=base.caches.stores.get(dataKey)?.get(root+'data/campsites/'+name);return copy?copy.clone().text():null;};
 // The publication each saved file belongs to.
 const saved=async()=>{const history=await text('withdrawn.json'),index=JSON.parse(await text('index.json')),search=JSON.parse(await text('search-index.json')),listing=await text('NY_merged.geojson');
  return {history:digest(history),index:index.history_sha256,search:search.history_sha256,source:index.source_sha256[NY],names:search.source_sha256[NY],listing:digest(listing)};};
 const visit=async(publication,extra)=>{const h=tab(publication.fetcher,extra);await h.api.init(h.map);await h.api.loadSearchIndex();return h;};
 const offline=async why=>{const h=tab(async()=>{throw new TypeError('Offline');});await h.api.init(h.map);
  assert.equal(h.api.getLoadStatus().history,'ready',why);assert.equal((await h.api.loadSearchIndex()).sites.length,1,why);assert.equal(h.api.getAllCampsites().length,1,why);};
 return {...base,publish,tab,saved,visit,offline,root};
}
const until=async(ready,why)=>{for(let i=0;i<500&&!ready();i++)await new Promise(r=>setTimeout(r,1));assert.ok(ready(),why);};

test('a name list that belongs to the saved history replaces one that does not, whichever was requested later',async()=>{
 const {publish,tab,saved,visit,offline}=catalogueSet(),before=publish('Before',0),after=publish('After',1);
 const a=await visit(before),wait=gate();let asked=false;
 const b=tab(async url=>{if(url.endsWith('withdrawn.json')){asked=true;await wait.wait;}return after.fetcher(url);});
 const started=b.api.init(b.map),search=b.api.loadSearchIndex();await until(()=>asked,'B asked for its history');
 await a.api.loadSearchIndex(true);
 wait.open();await started;assert.equal((await search).sites.length,1);await settled();
 assert.deepEqual(await saved(),{history:after.hash,index:after.hash,search:after.hash,source:after.source,names:after.source,listing:after.source});
 await offline();
});
test('the time of a request is the time its file was asked for, not the time its caller began to wait',async()=>{
 // The same listing history on both sides, so only the listing files and the times tell the publications apart.
 const {publish,tab,saved,visit,offline}=catalogueSet(),before=publish('Same',0),after=publish('Same',1);
 const a=await visit(before),wait=gate();let asked=false;
 const b=tab(async url=>{if(url.endsWith('withdrawn.json')){asked=true;await wait.wait;}return after.fetcher(url);});
 const started=b.api.init(b.map),search=b.api.loadSearchIndex();await until(()=>asked);
 await a.api.loadSearchIndex(true);wait.open();await started;await search;await settled();
 assert.deepEqual(await saved(),{history:after.hash,index:after.hash,search:after.hash,source:after.source,names:after.source,listing:after.source});await offline();
});
test('a visit that ends between a new history and its metadata leaves the earlier set usable',async()=>{
 const {publish,tab,saved,visit,offline}=catalogueSet(),before=publish('Before',0),after=publish('After',1);await visit(before);
 const cut=tab(async url=>{if(!url.endsWith('withdrawn.json'))throw new TypeError('Offline');return after.fetcher(url);});await cut.api.init(cut.map);
 assert.deepEqual(await saved(),{history:before.hash,index:before.hash,search:before.hash,source:before.source,names:before.source,listing:before.source});await offline();
 // The next complete visit saves the whole new set.
 await visit(after);assert.deepEqual(await saved(),{history:after.hash,index:after.hash,search:after.hash,source:after.source,names:after.source,listing:after.source});await offline();
});
for(const [notes,what] of [[['Before','After'],'another listing history'],[['Same','Same'],'the same history and other listing files']])
test('two tabs with '+what+' leave one usable set in every tried order of answers',async()=>{
 let seed=7;const random=n=>{seed=(seed*48271)%2147483647;return seed%n;};
 for(let round=0;round<60;round++){
  const {publish,tab,saved,visit,offline}=catalogueSet(),pages=[publish(notes[0],0),publish(notes[1],1)],held=[],why='round '+round;
  await visit(pages[round%2]);
  // The browser's lock, as one queue. After every turn the history and its metadata match.
  let queue=Promise.resolve(),broken=null;
  const navigator={locks:{request:(name,options,run)=>{const turn=queue.then(run);queue=turn.catch(()=>{}).then(async()=>{const now=await saved();if(now.history!==now.index)broken=now;});return turn;}}};
  // Each tab starts, asks for the name list at once and once more later, and every answer waits for its turn.
  let open=0;const tabs=pages.map((page,i)=>{const h=tab(async url=>{if(!/campsites\/(?:withdrawn|index|search-index|NY_merged)\./.test(url))return page.fetcher(url);const turn=gate();held.push(turn);await turn.wait;return page.fetcher(url);},{navigator});
   open++;const work=Promise.all([h.api.init(h.map),h.api.loadSearchIndex()]).then(()=>i===round%2?h.api.loadSearchIndex(true):h.api.retryHistory().then(()=>h.api.loadSearchIndex())).finally(()=>{open--;});work.catch(()=>{});return work;});
  for(let idle=0;open&&idle<4000;){
   if(!held.length){idle++;await new Promise(r=>setImmediate(r));continue;}
   idle=0;held.splice(random(held.length),1)[0].open();for(let i=random(12);i>0;i--)await new Promise(r=>setImmediate(r));
  }
  assert.equal(open,0,why+': both tabs finished');await Promise.all(tabs);await queue;assert.equal(broken,null,why);const end=await saved();
  assert.equal(end.search,end.history,why);assert.equal(end.listing,end.source,why);assert.equal(end.names,end.source,why);await offline(why);
 }
});
// The real worker between the page loader and the network, on the same saved copies.
function withWorker({caches,root},network){
 const handlers={},context={URL,Response,Request,AbortSignal,Date,setTimeout,crypto:webcrypto,caches:{open:async name=>{const cache=await caches.open(name),key=item=>typeof item==='string'?item:item.url;return {match:item=>cache.match(key(item)),put:(item,copy)=>cache.put(key(item),copy)};},keys:async()=>[...caches.stores.keys()]},
  fetch:async request=>network(request.url.slice(root.length)),self:{registration:{scope:root},location:{origin:'https://example.test'},addEventListener:(type,run)=>{handlers[type]=run;},skipWaiting:async()=>{},clients:{claim:async()=>{}}}};
 vm.createContext(context);vm.runInContext(fs.readFileSync('service-worker.js','utf8'),context);
 return async(url,options={})=>{let answer;const request=new Request(new URL(url,root),{headers:options.headers});handlers.fetch({request,respondWith:value=>{answer=value;},waitUntil(){}});return answer?answer:network(url);};
}
const controlled={serviceWorker:{controller:{}}};
test('the service worker never saves catalogue files of another publication over the saved set',async()=>{
 for(const plain of [false,true])for(const name of ['index.json','search-index.json','identity-hosts.json','NY_merged.geojson']){
  const set=catalogueSet(),{publish,tab,saved,visit,offline,caches}=set,before=publish('Before',0),after=publish('After',1);await visit(after);
  const complete=await saved(),url='data/campsites/'+name,through=withWorker(set,async path=>(path===url?before:after).fetcher(path)),why=name+(plain?' asked by an earlier page':' asked by the loader');
  if(plain)await through(url);
  else{const h=tab(through,{navigator:controlled});await h.api.init(h.map);await h.api.loadSearchIndex().catch(()=>{});}
  await settled();assert.deepEqual(await saved(),complete,why);
  assert.equal(JSON.parse(await caches.stores.get(dataKey).get(set.root+'data/campsites/identity-hosts.json').clone().text()).history_sha256,after.hash,why);await offline(why);
 }
});
test('with the service worker, the loader saves the set itself and reads it back without a network',async()=>{
 const set=catalogueSet(),{publish,tab,saved}=set,after=publish('After',1);let online=true;
 const through=withWorker(set,async path=>{if(!online)throw new TypeError('Failed to fetch');return after.fetcher(path);});
 const first=tab(through,{navigator:controlled});await first.api.init(first.map);await first.api.loadSearchIndex();
 assert.deepEqual(await saved(),{history:after.hash,index:after.hash,search:after.hash,source:after.source,names:after.source,listing:after.source});
 online=false;const next=tab(through,{navigator:controlled});await next.api.init(next.map);
 assert.equal(next.api.getLoadStatus().history,'ready');assert.equal(next.api.getAllCampsites().length,1);assert.equal((await next.api.loadSearchIndex()).sites.length,1);
});
// Codex review of head 6926ed22: the history and its metadata are two writes, and each can fail or never happen.
// around(step,apply) runs in place of each change to the saved copies, counted from 0. The step names the file.
function faultyStore(set,around){
 let count=0;const steps=[];
 const caches={...set.caches,async open(name){const cache=await set.caches.open(name),change=(kind,url,apply)=>{const step={n:count++,kind,file:url.split('/').pop().replace(/[a-f0-9]{64}/,'<hash>')};steps.push(step);return around(step,apply);};
  return {...cache,put:(url,copy)=>change('put',url,()=>cache.put(url,copy)),delete:url=>change('delete',url,()=>cache.delete(url))};}};
 return {caches,steps};
}
const full=()=>{throw Object.assign(new Error('The quota has been exceeded.'),{name:'QuotaExceededError'});};
const namedHistories=set=>[...set.caches.stores.get(dataKey).keys()].filter(url=>/withdrawn\.[a-f0-9]{64}\.json$/.test(url)).map(url=>url.match(/[a-f0-9]{64}/)[0]);
// A new tab without a network always has the history and its metadata. The name list and the listings come with them
// when their saved files belong to that metadata, and are never a reason to call the history unavailable.
async function readOffline(set,why){
 const now=await set.saved(),h=set.tab(async()=>{throw new TypeError('Offline');});await h.api.init(h.map);await settled();
 assert.equal(h.api.getLoadStatus().history,'ready',why);assert.equal(h.api.getAllCampsites().length,now.listing===now.source?1:0,why);
 const names=await h.api.loadSearchIndex().then(list=>list.sites.length,()=>0);assert.equal(names,now.search===now.index?1:0,why);
 assert.equal(h.api.getLoadStatus().history,'ready',why);return now;
}
test('storage that fails while the new metadata is saved leaves the earlier catalogue usable offline',async()=>{
 const set=catalogueSet(),{publish,tab,saved,visit,offline}=set,before=publish('Before',0),after=publish('After',1);await visit(before);await offline();
 const complete=await saved(),store=faultyStore(set,(step,apply)=>step.kind==='put'&&step.file==='index.json'?full():apply());
 const h=tab(after.fetcher,{caches:store.caches});await h.api.init(h.map);await h.api.loadSearchIndex();assert.equal(h.api.getAllCampsites().length,1,'the visit itself goes on');
 assert.ok(store.steps.some(step=>step.file==='index.json'));assert.deepEqual(await saved(),complete);assert.deepEqual(namedHistories(set),[after.hash],'the new history is kept for its withdrawals');await offline();
 await visit(after);assert.equal((await saved()).index,after.hash);assert.deepEqual(namedHistories(set),[after.hash]);await offline();
});
test('a reset between the two writes, without a network, leaves the earlier catalogue usable offline',async()=>{
 const set=catalogueSet(),{publish,tab,saved,visit,offline}=set,before=publish('Before',0),after=publish('After',1);await visit(before);
 const complete=await saved(),held=gate();let online=true,written=false;
 const store=faultyStore(set,async(step,apply)=>{await apply();if(!written&&/^withdrawn/.test(step.file)){written=true;await held.wait;}});
 const h=tab(async url=>{if(!online)throw new TypeError('Offline');return after.fetcher(url);},{caches:store.caches}),work=h.api.init(h.map).catch(()=>{});
 await until(()=>written,'the new history is written');online=false;
 assert.equal((await h.api.retryHistory()).history,'ready');held.open();await work;await settled();
 assert.deepEqual(await saved(),complete);await offline();
});
// Copies as 2.71.0 leaves them: plain responses under the published names only.
const asEarlierVersion=async set=>{const store=set.caches.stores.get(dataKey);for(const [url,copy] of [...store]){if(/withdrawn\.[a-f0-9]{64}/.test(url))store.delete(url);else store.set(url,new Response(await copy.text()));}};
for(const [what,data] of [['the same listing files',0],['other listing files',1]])for(const earlier of [false,true])
test('a failure or an end at any step of saving a new catalogue with '+what+(earlier?' over copies from 2.71.0':'')+' leaves a usable one',async()=>{
 const faults={
  'fails':{around:(at,step,apply)=>step.n===at?full():apply()},
  'and all later ones fail':{around:(at,step,apply)=>step.n>=at?full():apply()},
  'never happens because the tab ends':{ends:true,around:(at,step,apply)=>step.n>=at?new Promise(()=>{}):apply()},
  'is the last before the tab ends':{ends:true,around:async(at,step,apply)=>{if(step.n<=at)await apply();if(step.n>=at)await new Promise(()=>{});}},
  'waits while the page resets without a network':{resets:true,around:async(at,step,apply,held)=>{if(step.n===at)await held.wait;return apply();}},
  'is done when the page resets without a network':{resets:true,around:async(at,step,apply,held)=>{await apply();if(step.n===at)await held.wait;}},
 };
 for(const [name,fault] of Object.entries(faults)){
  const kept=new Set();let at=0;
  for(;;at++){
   const set=catalogueSet(),{publish,tab,saved,visit,offline}=set,before=publish('Before',0),after=publish('After',data);await visit(before);if(earlier){await asEarlierVersion(set);await readOffline(set,'before');}
   const complete=await saved();
   const held=gate();let online=true,idle=false;const store=faultyStore(set,(step,apply)=>fault.around(at,step,apply,held));
   // The page goes on without the merge file after 3 seconds. Here that wait is short.
   const h=tab(async url=>{if(!online)throw new TypeError('Offline');return after.fetcher(url);},{caches:store.caches,setTimeout:(run,ms,...rest)=>setTimeout(run,ms===3000?50:ms,...rest)});
   const work=h.api.init(h.map).then(()=>h.api.loadSearchIndex()).catch(()=>{}).then(()=>{idle=true;});
   await until(()=>idle||store.steps.length>at,name);if(store.steps.length<=at)break;
   const step=store.steps[at],why=`${step.kind} ${step.file} (${at}) ${name}`;
   if(fault.resets){online=false;await settled();await readOffline(set,why+', during the wait');assert.equal((await h.api.retryHistory()).history,'ready',why);held.open();}
   if(fault.ends)await settled();else await work;await settled();
   // Until the new metadata is saved, the whole earlier catalogue is still there.
   const now=await readOffline(set,why);kept.add(now.index===before.hash?'before':'after');if(now.index===before.hash)assert.deepEqual(now,complete,why);
   await visit(after);assert.deepEqual(await saved(),{history:after.hash,index:after.hash,search:after.hash,source:after.source,names:after.source,listing:after.source},why);
   assert.deepEqual(namedHistories(set),[after.hash],why);await offline(why);
  }
  assert.ok(at>=6,name+': '+at+' steps');assert.ok(kept.has('before')&&kept.has('after'),name+': the switch is among the steps');
 }
});
test('the service worker reads the history that the saved metadata names',async()=>{
 const set=catalogueSet(),{publish,tab,visit,savedHistory}=set,before=publish('Before',0),after=publish('After',1);await visit(before);
 // withdrawn.json could not be replaced, so it is still the earlier one.
 const store=faultyStore(set,(step,apply)=>step.file==='withdrawn.json'?full():apply()),h=tab(after.fetcher,{caches:store.caches});await h.api.init(h.map);await h.api.loadSearchIndex();
 assert.equal(await savedHistory('withdrawn.json'),before.hash);assert.equal(await savedHistory('index.json'),after.hash);
 const through=withWorker(set,before.fetcher);for(const name of ['index.json','search-index.json','identity-hosts.json'])await through('data/campsites/'+name);await settled();
 for(const name of ['index.json','search-index.json','identity-hosts.json'])assert.equal(await savedHistory(name),after.hash,name);
 await set.offline();
});
// Codex review of head eaa9aa26: how old the saved publication is, and readers that overlap a switch.
const turns=()=>{let queue=Promise.resolve();return {locks:{request:(name,options,run)=>{const turn=queue.then(run);queue=turn.catch(()=>{});return turn;}}};};
for(const locked of [false,true])for(const earlier of [false,true])
test('a delayed answer cannot replace a catalogue that was visited again later'+(locked?', with browser locks':'')+(earlier?', also after a tab of 2.71.0 saved withdrawn.json again':''),async()=>{
 const set=catalogueSet(),{publish,tab,saved,visit,offline,caches}=set,before=publish('Before',0),after=publish('After',1),extra=locked?{navigator:turns()}:{};
 await visit(before,extra);await visit(after,extra);
 const wait=gate();let asked=false;const old=tab(async url=>{if(url.endsWith('withdrawn.json')){asked=true;await wait.wait;}return before.fetcher(url);},extra);
 const work=old.api.init(old.map).then(()=>old.api.loadSearchIndex()).catch(()=>{});await until(()=>asked,'the older tab asked for its history');
 await visit(after,extra);const complete=await saved();assert.equal(complete.index,after.hash);await offline();
 if(earlier){const store=caches.stores.get(dataKey),url=set.root+'data/campsites/withdrawn.json';store.set(url,new Response(await store.get(url).clone().text()));}
 wait.open();await work;await settled();assert.deepEqual(await saved(),complete);await offline();
});
test('metadata requested earlier cannot replace later metadata for the same new history',async()=>{
 const set=catalogueSet(),{publish,tab,saved,visit,offline}=set,middle=publish('After',1),late=publish('After',2);await visit(publish('Before',0));
 const hold=(publication,file)=>{const wait=gate(),h=tab(async url=>{if(url===file&&!hold[file]){hold[file]=true;await wait.wait;}return publication.fetcher(url);});return {wait,work:h.api.init(h.map).then(()=>h.api.loadSearchIndex()).catch(()=>{})};};
 const HISTORY='data/campsites/withdrawn.json',INDEX='data/campsites/index.json';
 const second=hold(late,HISTORY);await until(()=>hold[HISTORY]);const first=hold(middle,INDEX);await until(()=>hold[INDEX]);
 second.wait.open();await second.work;await settled();const complete=await saved();assert.equal(complete.source,late.source);
 first.wait.open();await first.work;await settled();assert.deepEqual(await saved(),complete);await offline();
});
for(const earlier of [false,true])
test('an offline reader that overlaps a switch by another tab uses one publication'+(earlier?', from copies of 2.71.0':''),async()=>{
 const set=catalogueSet(),{publish,saved,visit,offline}=set,before=publish('Before',0),after=publish('After',1);await visit(before);if(earlier)await asEarlierVersion(set);
 // The history is read. The request for the metadata fails and stops before the saved copy is read.
 const wait=gate();let asked=false;const h=set.tab(async url=>{if(url==='data/campsites/index.json'&&!asked){asked=true;await wait.wait;}throw new TypeError('Offline');});
 const work=h.api.init(h.map);await until(()=>asked,'the reader has its history');await settled();
 await visit(after);wait.open();await work;await settled();
 assert.equal(h.api.getLoadStatus().history,'ready');assert.equal(h.api.getAllCampsites().length,1);assert.equal((await h.api.loadSearchIndex()).sites.length,1);
 assert.equal((await h.api.resolveListing('ridb:123')).kind,'active');assert.equal((await saved()).index,after.hash);await offline();
});
test('an offline reader whose listing file was replaced before it was read starts again once',async()=>{
 const set=catalogueSet(),{publish,visit}=set,before=publish('Before',0),after=publish('After',1);await visit(before);
 const wait=gate();let asked=false;const h=set.tab(async url=>{if(url.endsWith('NY_merged.geojson')&&!asked){asked=true;await wait.wait;}throw new TypeError('Offline');});
 const work=h.api.init(h.map);await until(()=>asked,'the reader has its metadata');await visit(after);wait.open();await work;await settled();
 assert.equal(h.api.getLoadStatus().history,'ready');assert.equal(h.api.getAllCampsites().length,1);assert.equal(h.api.getLoadStatus().failedStates.length,0);assert.equal((await h.api.loadSearchIndex()).sites.length,1);
});
test('metadata from the network that does not fit the history is still refused',async()=>{
 const set=catalogueSet(),{publish,tab,saved,visit,offline}=set,before=publish('Before',0),after=publish('After',1);await visit(before);const complete=await saved();
 const h=tab(async url=>(url.endsWith('withdrawn.json')?before:after).fetcher(url));await h.api.init(h.map);
 assert.equal(h.api.getLoadStatus().history,'unavailable');assert.equal(h.api.getAllCampsites().length,0);assert.deepEqual(await saved(),complete);await offline();
});
test('visits, repeat visits, slow answers and offline readers in random order never bring an earlier publication back',async()=>{
 let seed=Number(process.env.KT_SEED)||5;const random=n=>{seed=(seed*48271)%2147483647;return seed%n;},pause=async n=>{for(let i=random(n);i>0;i--)await new Promise(r=>setImmediate(r));};
 for(let round=0;round<(Number(process.env.KT_ROUNDS)||60);round++){
  const set=catalogueSet(),{publish,tab,visit,saved,offline}=set,why='round '+round,navigator=turns();
  // Publications 0 and 1 share a listing history, and so do 2 and 3. All differ in their listing files.
  const pages=[0,1,2,3].map(i=>publish('History '+(i>>1),i)),number=source=>pages.findIndex(page=>page.source===source);let live=0,last=0;await visit(pages[0]);
  const caches={...set.caches,async open(name){const cache=await set.caches.open(name);return {...cache,
   async match(url){await pause(3);return cache.match(url);},
   async put(url,copy){await pause(3);await cache.put(url,copy);
    if(!url.endsWith('campsites/index.json'))return;
    const now=number((await saved()).source);if(now<last)last=Infinity;else last=now;}};}};
  // The site answers with what was published when it was asked. The answer can take long.
  const online=async url=>{const page=pages[live];await pause(random(4)?6:60);return page.fetcher(url);};
  const people=[];
  for(let i=0;i<6;i++){
   await pause(25);if(live<3&&random(2))live++;
   const offlineReader=random(3)===0,h=tab(offlineReader?async()=>{await pause(20);throw new TypeError('Offline');}:online,{caches,navigator});
   people.push(h.api.init(h.map).then(async()=>{
    if(offlineReader){assert.equal(h.api.getLoadStatus().history,'ready',why+', reader '+i);return;}
    await h.api.loadSearchIndex().catch(()=>{});if(random(2))await h.api.retryHistory().then(()=>h.api.loadSearchIndex(true)).catch(()=>{});
   }));
  }
  await Promise.all(people);await settled();assert.notEqual(last,Infinity,why+': an earlier publication came back');
  const h=tab(online,{navigator});await h.api.init(h.map);await h.api.loadSearchIndex();await settled();
  const now=await saved();assert.equal(number(now.source),live,why);assert.equal(now.history,now.index,why);assert.equal(now.names,now.source,why);assert.equal(now.listing,now.source,why);await offline(why);
 }
});
test('tabs that keep getting an earlier publication never replace one whose history was requested and saved later',async()=>{
 let seed=Number(process.env.KT_SEED)||5;const random=n=>{seed=(seed*48271)%2147483647;return seed%n;},pause=async n=>{for(let i=random(n);i>0;i--)await new Promise(r=>setImmediate(r));};
 for(let round=0;round<(Number(process.env.KT_ROUNDS)||60);round++){
  const set=catalogueSet(),{publish,tab,saved,offline}=set,why='round '+round,navigator=turns(),pages=['Before','After'].map((note,i)=>publish(note,i));
  // For each publication: the latest request for its history, and the latest one whose visit is complete.
  let time=0,using=null,wrong=null;const asked=[0,0],completed=[0,0];
  const caches={...set.caches,async open(name){const cache=await set.caches.open(name);return {...cache,async match(url){await pause(3);return cache.match(url);},async put(url,copy){await pause(3);await cache.put(url,copy);
   if(!url.endsWith('campsites/index.json'))return;const hash=await set.savedHistory('index.json'),now=pages.findIndex(page=>page.hash===hash);
   if(using!==null&&using!==now&&completed[using]>asked[now])wrong=`publication ${now} replaced ${using}`;using=now;}};}};
  const people=[];
  for(let i=0;i<7;i++){
   const page=i<2?i:random(2);let mine=0;const h=tab(async url=>{if(url.endsWith('withdrawn.json'))asked[page]=mine=++time;await pause(url.endsWith('withdrawn.json')&&random(2)?250:8);return pages[page].fetcher(url);},{caches,navigator});
   const visit=h.api.init(h.map).then(()=>h.api.loadSearchIndex()).catch(()=>{}).then(()=>{completed[page]=Math.max(completed[page],mine);});people.push(visit);
   if(i<2||random(2))await visit;else await pause(20);
  }
  await Promise.all(people);await settled();assert.equal(wrong,null,why);const now=await saved();assert.equal(now.history,now.index,why);assert.equal(now.listing,now.source,why);assert.equal(now.names,now.source,why);await offline(why);
 }
});
// Final review: every reader and writer against the rules in docs/RELEASE_2.71.1.md, in each of these conditions.
const conditions=[];for(const worker of [false,true])for(const locked of [false,true])for(const earlier of [false,true])conditions.push({worker,locked,earlier,name:[worker?'service worker':'no worker',locked?'locks':'no locks',earlier?'copies of 2.71.0':'current copies'].join(', ')});
// One site, many tabs. visit(network) opens a tab; look() is what a visitor finds there.
function visitors({worker,locked,earlier}){
 const set=catalogueSet(),shared=locked?turns():{},down=async()=>{throw new TypeError('Failed to fetch');};
 const open=(network,caches=set.caches)=>set.tab(worker?withWorker(set,network):network,{caches,navigator:{...shared,...(worker?controlled:{})}});
 const start=async(network,caches)=>{const h=open(network,caches);await h.api.init(h.map);await h.api.loadSearchIndex().catch(()=>{});await settled();return h;};
 const look=async h=>({history:h.api.getLoadStatus().history,listing:await h.api.resolveListing('ridb:123').then(found=>found.kind,()=>'refused'),shown:h.api.getAllCampsites().length,names:await h.api.loadSearchIndex().then(list=>list.sites.length,()=>'refused')});
 const seed=async publication=>{await start(publication.fetcher);if(earlier)await asEarlierVersion(set);};
 return {...set,set,open,start,look,seed,down,cold:async()=>look(await start(down))};
}
// The name list is saved last, so a visit that is cut short leaves it refused. It never names a listing that is withdrawn.
const agrees=(found,kinds,why)=>{assert.ok(kinds.includes(found.listing),why+': '+JSON.stringify(found));const [shown,names]={active:[1,[1]],historical:[0,[0]],missing:[0,[0,1]],refused:[0,[]]}[found.listing];assert.equal(found.shown,shown,why);assert.ok([...names,'refused'].includes(found.names),why+': '+JSON.stringify(found));};
const ACTIVE={history:'ready',listing:'active',shown:1,names:1},RETIRED={history:'ready',listing:'historical',shown:0,names:0};
// Only these files arrive. After stop() nothing does.
const only=(publication,...files)=>{const fetcher=async url=>{if(!files.some(file=>url.endsWith(file)))throw new TypeError('Failed to fetch');return publication.fetcher(url);};fetcher.stop=()=>{files=[];};return fetcher;};
for(const condition of conditions){
 test('a withdrawal confirmed by the network stays in force when its metadata fails ('+condition.name+')',async()=>{
  const v=visitors(condition),before=v.publish('Before',0),after=v.publish('After',1,{withdrawn:true});await v.seed(before);assert.deepEqual(await v.cold(),ACTIVE);
  const network=only(after,'withdrawn.json'),h=await v.start(network),found=await v.look(h);
  assert.deepEqual(found,{history:'unavailable',listing:'historical',shown:0,names:'refused'},'the network history is not exchanged for a saved one');
  // The earlier pair is still there for an offline visit, without the listing that was withdrawn.
  assert.equal((await v.saved()).index,before.hash);assert.deepEqual(await v.cold(),RETIRED);
  await assert.rejects(h.api.retryHistory(),'the same answer is refused again');network.stop();await h.api.retryHistory();assert.deepEqual(await v.look(h),RETIRED,'also after a reset without a network');
  assert.deepEqual(await v.look(await v.start(after.fetcher)),RETIRED);assert.deepEqual(await v.cold(),RETIRED);assert.equal((await v.saved()).index,after.hash);
  // A later publication can list it again.
  const later=v.publish('Later',2);await v.start(later.fetcher);assert.deepEqual(await v.cold(),ACTIVE);assert.deepEqual(namedHistories(v.set),[later.hash]);
 });
 test('a withdrawal stays in force when storage is full for its history ('+condition.name+')',async()=>{
  const v=visitors(condition),before=v.publish('Before',0),after=v.publish('After',1,{withdrawn:true});await v.seed(before);
  const store=faultyStore(v.set,(step,apply)=>step.kind==='put'?full():apply()),network=only(after,'withdrawn.json'),h=await v.start(network,store.caches);
  assert.deepEqual(await v.look(h),{history:'unavailable',listing:'historical',shown:0,names:'refused'});network.stop();await h.api.retryHistory();assert.deepEqual(await v.look(h),RETIRED,'the tab that received it still knows it');
  assert.equal((await v.saved()).index,before.hash);assert.equal((await v.cold()).history,'ready');
 });
 test('a saved history with metadata of another publication from the network is refused ('+condition.name+')',async()=>{
  const v=visitors(condition),before=v.publish('Before',0),after=v.publish('After',1);await v.seed(before);const complete=await v.saved();
  const h=await v.start(only(after,'campsites/index.json','search-index.json','_merged.geojson','identity-hosts.json')),found=await v.look(h);
  assert.equal(found.history,'unavailable');assert.equal(found.shown,0);assert.notEqual(found.listing,'active');assert.deepEqual(await v.saved(),complete);assert.deepEqual(await v.cold(),ACTIVE);
 });
 test('an offline reader that overlaps a switch follows the withdrawal in it ('+condition.name+')',async()=>{
  for(const file of ['campsites/index.json','_merged.geojson']){
   const v=visitors(condition),before=v.publish('Before',0),after=v.publish('After',1,{withdrawn:true});await v.seed(before);
   const wait=gate();let asked=false;const h=v.open(async url=>{if(url.endsWith(file)&&!asked){asked=true;await wait.wait;}return v.down();});
   const work=h.api.init(h.map);await until(()=>asked,file);await settled();await v.start(after.fetcher);wait.open();await work;await settled();
   assert.deepEqual(await v.look(h),RETIRED,file);assert.deepEqual(await v.cold(),RETIRED,file);
  }
 });
 for(const broken of ['withdrawn.json','withdrawn.<hash>.json'])
 test('a repeat visit protects the saved catalogue although '+broken+' could not be renewed ('+condition.name+')',async()=>{
  const v=visitors(condition),before=v.publish('Before',0),after=v.publish('After',1);await v.seed(before);await v.start(after.fetcher);
  const wait=gate();let asked=false;const old=v.open(async url=>{if(url.endsWith('withdrawn.json')){asked=true;await wait.wait;}return before.fetcher(url);});
  const work=old.api.init(old.map).then(()=>old.api.loadSearchIndex()).catch(()=>{});await until(()=>asked);
  const store=faultyStore(v.set,(step,apply)=>step.kind==='put'&&step.file===broken?full():apply());await v.start(after.fetcher,store.caches);
  assert.ok(store.steps.some(step=>step.file===broken),'the write was tried');const complete=await v.saved();assert.deepEqual(await v.cold(),ACTIVE);
  wait.open();await work;await settled();assert.deepEqual(await v.saved(),complete);assert.equal(complete.index,after.hash);assert.deepEqual(await v.cold(),ACTIVE);
 });
 test('three overlapping publications end at the one requested last ('+condition.name+')',async()=>{
  for(const order of [[0,1],[1,0]]){
   const v=visitors(condition),first=v.publish('First',0),middle=[v.publish('Second',1,{withdrawn:true}),v.publish('Third',2,{withdrawn:true})],last=v.publish('Fourth',3);await v.seed(first);
   const held=middle.map(page=>{const wait=gate(),h=v.open(async url=>{if(url.endsWith('withdrawn.json')){wait.asked=true;await wait.wait;}return page.fetcher(url);});return {wait,work:h.api.init(h.map).then(()=>h.api.loadSearchIndex()).catch(()=>{})};});
   await until(()=>held.every(item=>item.wait.asked));await v.start(last.fetcher);
   for(const i of order){held[i].wait.open();await held[i].work;await settled();assert.equal((await v.saved()).index,last.hash);assert.deepEqual(await v.cold(),ACTIVE,'an older withdrawal does not count against a later publication');}
  }
 });
 test('a reset during recovery ends, and keeps the withdrawal ('+condition.name+')',async()=>{
  const v=visitors(condition),before=v.publish('Before',0),after=v.publish('After',1,{withdrawn:true});await v.seed(before);await v.start(only(after,'withdrawn.json'));
  // The offline tab is reset at each of its first reads of saved copies.
  let at=0;for(;;at++){
   const wait=gate();let reads=0,stopped=false,ended=false;const caches={...v.set.caches,async open(name){const cache=await v.set.caches.open(name);return {...cache,async match(url){if(reads++===at){stopped=true;await wait.wait;}return cache.match(url);}};}};
   const h=v.open(v.down,caches),work=h.api.init(h.map).finally(()=>{ended=true;});await until(()=>stopped||ended,'read '+at);if(!stopped)break;
   const again=h.api.retryHistory();wait.open();await again;await work;await settled();assert.deepEqual(await v.look(h),RETIRED,'read '+at);
  }
  assert.ok(at>=12,at+' reads');
 });
}
test('a tab that lost its network keeps the newer publication it loaded, and does not restart from older saved copies',async()=>{
 const v=visitors(conditions[0]),before=v.publish('Before',0),after=v.publish('After',1,{withdrawn:true});await v.seed(before);
 // The new publication loads, but its metadata cannot be saved, and the network ends before the listings.
 const store=faultyStore(v.set,(step,apply)=>step.kind==='put'&&step.file==='index.json'?full():apply()),h=await v.start(only(after,'withdrawn.json','campsites/index.json'),store.caches);
 assert.deepEqual(await v.look(h),{...RETIRED,names:'refused'});assert.equal(h.api.getHistoricalById('ridb:123').name,'Current Campground');
 assert.deepEqual(await v.cold(),RETIRED);
});
test('a history that a tab of 2.71.0 saved without its metadata still withdraws its listings',async()=>{
 const v=visitors(conditions[0]),before=v.publish('Before',0),middle=v.publish('Middle',0),after=v.publish('After',1,{withdrawn:true});await v.seed(before);await v.start(middle.fetcher);
 v.caches.stores.get(dataKey).set(v.root+'data/campsites/withdrawn.json',await after.fetcher('data/campsites/withdrawn.json'));assert.deepEqual(await v.cold(),RETIRED);
});
test('visits that lose their network at any file, resets and offline readers in random order never show a withdrawn listing',async()=>{
 let seed=Number(process.env.KT_SEED)||3;const random=n=>{seed=(seed*48271)%2147483647;return seed%n;},pause=async n=>{for(let i=random(n);i>0;i--)await new Promise(r=>setImmediate(r));};
 const setups=conditions.map(()=>({tried:0,unusable:0,complete:0}));const failing=Number(process.env.KT_FAIL)||0; // One in this many writes fails. Then only the tab itself has to know.
 const rounds=Number(process.env.KT_ROUNDS)||40;
 for(let round=0;round<rounds;round++){
  const v=visitors(conditions[round%conditions.length]),why='round '+round+', '+conditions[round%conditions.length].name;
  const pages=[0,1,2,3].map(i=>({withdrawn:i>0&&random(2)===1,...v.publish('History '+i+' '+round,i,{withdrawn:false})}));
  for(const [i,page] of pages.entries())if(page.withdrawn)Object.assign(page,v.publish('History '+i+' '+round,i,{withdrawn:true}));
  let live=0,time=0,newest={at:0,page:pages[0]};await v.seed(pages[0]);
  const store=faultyStore(v.set,async(step,apply)=>{await pause(3);if(failing&&step.kind==='put'&&random(failing)===0)full();return apply();});
  const people=[];
  for(let i=0;i<6;i++){
   await pause(25);if(live<3&&random(2))live++;
   const mine={at:0,page:null};let left=random(3)?99:random(6),on=random(4)>0;
   const h=v.open(async url=>{
    if(!on||left--<=0){await pause(12);throw new TypeError('Failed to fetch');}
    const page=pages[live],at=++time;await pause(random(4)?6:60);const answer=await page.fetcher(url);
    if(url.endsWith('withdrawn.json')){if(at>mine.at)Object.assign(mine,{at,page});if(at>newest.at)newest={at,page};}
    return answer;
   },store.caches);
   people.push((async()=>{
    await h.api.init(h.map);await h.api.loadSearchIndex().catch(()=>{});if(random(2)){if(random(2))on=false;await h.api.retryHistory().catch(()=>{});}
    // A tab may know a later history than its own last one, from the saved copies. It never knows less.
    if(mine.page?.withdrawn&&newest.at===mine.at){const found=await v.look(h);assert.notEqual(found.listing,'active',why+', tab '+i);assert.equal(found.shown,0,why+', tab '+i);assert.ok([0,'refused'].includes(found.names),why+', tab '+i);}
   })());
  }
  await Promise.all(people);await settled();const cold=await v.cold(),{locked}=conditions[round%conditions.length],setup=setups[round%conditions.length];
  const crossed=cold.history!=='ready'||cold.listing==='missing';setup.tried++;if(crossed)setup.unusable++;else if(cold.names!=='refused')setup.complete++;
  // Without browser locks, tabs that save at the same moment can cross (see the limits in docs/RELEASE_2.71.1.md). The
  // copies are then refused offline and nothing is shown, until the next visit with a network saves a whole set again. A
  // withdrawal that is already known can still be reported.
  // When only the listing file crossed, a current listing is missing and its name is still found. A failed write can do that too.
  assert.ok(!crossed||!locked||failing&&cold.history==='ready',why+': '+JSON.stringify(cold));
  const earlier=pages.some(page=>page.withdrawn)?['historical']:[];
  agrees(cold,cold.history!=='ready'?['refused',...earlier]:newest.page.withdrawn&&!failing?['historical']:['active','refused','missing',...earlier],why);
  const end=await v.look(await v.start(pages[live].fetcher));assert.deepEqual(end,pages[live].withdrawn?RETIRED:ACTIVE,why);assert.deepEqual(await v.cold(),end,why);
 }
 // Rare: under 1 round in 100 without locks when tried. Many more is a fault, not the limit. So is one setup that fails
 // again and again, or that never has everything offline. Failed writes add some, so they get one more.
 const unusable=setups.reduce((sum,setup)=>sum+setup.unusable,0);
 assert.ok(unusable<=rounds/8,unusable+' of '+rounds+' rounds were not usable offline');
 for(const [i,{tried,unusable,complete}] of setups.entries()){
  assert.ok(unusable<=Math.max(failing?3:2,tried/8),conditions[i].name+': '+unusable+' of '+tried+' rounds were not usable offline');
  assert.ok(complete>0||tried<5,conditions[i].name+': no round had everything offline');
 }
});
test('settleVerification waits for metadata that is still on its way',async()=>{
 const f=verificationFixture(),held=gate();
 const h=harness(async url=>{const answer=await f.fetcher(url);if(url==='data/campsites/index.json')await held.wait;return answer;},{historyFixture:false});
 h.api.init(h.map);await settled();await h.api.loadSiteStates();assert.equal(h.api.catalogueVerified(),false);
 let done=false;const wait=h.api.settleVerification().then(()=>{done=true;});await settled();assert.equal(done,false);
 held.open();await wait;assert.equal(h.api.catalogueVerified(),true);assert.deepEqual(f.told(h).at(-1),{verified:true,reset:false});
});

test('optional amenity details retain record scope, qualifiers and safe source links, and filters match the shown scope',async()=>{
  const caches=cacheStorage(),location={href:'https://example.test/kamptrail/'};
  const row=feature({name:'<img src=x onerror=alert(1)> Campground',facility_id:'123',schema_version:3});
  let online=true;
  const h=harness(async url=>{
    if(!online)throw new Error('offline');
    if(url.endsWith('ridb-amenities.json'))return new Response(JSON.stringify(amenityPayload()));
    if(url.endsWith('_merged.geojson'))return new Response(JSON.stringify({type:'FeatureCollection',features:[row]}));
    return new Response('{}');
  },{caches,location});
  await h.api.init(h.map);await new Promise(resolve=>setImmediate(resolve));
  const p=h.api.getAllCampsites()[0].properties,html=h.cluster.layers[0].html;
  assert.ok(p.ridb_amenity_evidence);assert.equal(p.amenities.length,0);assert.equal(p.fee_status,'unknown');
  assert.match(html,/Recreation.gov campsite records report/);assert.match(html,/mentioned in 1 of 2 records/);assert.match(html,/peak season: 1 records/);assert.match(html,/hand pump: 1 records/);assert.match(html,/coin operated: 1 records/);
  assert.match(html,/explicit no: 1 records/);assert.match(html,/conflicting values: 1 records/);assert.match(html,/retrieval date unknown/);
  assert.match(html,/campgrounds\/123/);assert.ok(!html.includes('<img'));assert.match(html,/&lt;img/);
  // 2.31.0: the filter uses what the popup shows, at its scope (some campsite records, not every site).
  assert.match(html,/data-amenity="water" data-status="present"><strong>Drinking water:<\/strong> reported: Recreation.gov facility 123 <span class="kt-muted">\(1 of 2 campsite records, not every site · date unknown\)/);
  assert.match(html,/data-amenity="toilet" data-status="unknown"/);assert.doesNotMatch(html,/Amenities reported:/);
  h.api.updateFilters({amenities:['water']});assert.equal(h.api.getVisibleCampsites().length,1);
  h.api.updateFilters({amenities:['toilet']});assert.equal(h.api.getVisibleCampsites().length,0);
  online=false;
  const offline=harness(async()=>{throw new Error('offline');},{caches,location});
  await offline.api.init(offline.map);await new Promise(resolve=>setImmediate(resolve));
  assert.ok(offline.api.getAllCampsites()[0].properties.ridb_amenity_evidence);
});

test('slow, missing and corrupt optional amenity evidence cannot block campground loading or populate caches',async()=>{
  let release;
  const pending=new Promise(resolve=>release=resolve);
  const h=harness(async url=>url.endsWith('ridb-amenities.json')?pending:url.endsWith('_merged.geojson')?response({type:'FeatureCollection',features:[feature({facility_id:123})]}):response({}));
  await h.api.init(h.map);assert.equal(h.api.getAllCampsites().length,1);release(response({}));await new Promise(resolve=>setImmediate(resolve));
  assert.match(h.cluster.layers[0].html,/amenity evidence unavailable/);
  const data=amenityPayload();data.source.url='javascript:alert(1)';
  const caches=cacheStorage(),location={href:'https://example.test/kamptrail/'};
  const bad=harness(async url=>url.endsWith('ridb-amenities.json')?new Response(JSON.stringify(data)):url.endsWith('_merged.geojson')?new Response(JSON.stringify({type:'FeatureCollection',features:[feature({facility_id:123})]})):new Response('{}'),{caches,location});
  await bad.api.init(bad.map);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(bad.api.getAllCampsites()[0].properties.ridb_amenity_evidence,undefined);
  assert.ok(!caches.writes.some(url=>url.endsWith('ridb-amenities.json')));
  assert.match(bad.cluster.layers[0].html,/amenity evidence unavailable/);
});

test('delayed amenity evidence refreshes after popup close without replacing open controls or adding held markers',async()=>{
  let release;
  const pending=new Promise(resolve=>release=resolve);
  const h=harness(async url=>{
    if(url.endsWith('ridb-amenities.json'))return pending;
    if(url.endsWith('_merged.geojson'))return response({type:'FeatureCollection',features:[url.includes('/PA_')?feature({id:'pa:456',name:'Second Campground'}):feature({facility_id:123})]});
    return response({});
  });
  await h.api.init(h.map);
  const marker=h.cluster.layers[0];marker.openPopup();
  assert.match(marker.html,/amenity evidence unavailable/);
  marker.html+='<div class="kt-popup-extra">Camper opened fee evidence</div>';
  const openContent=marker.html;
  release(response(amenityPayload()));await new Promise(resolve=>setImmediate(resolve));
  assert.ok(h.api.getCampsiteById('ridb:123').properties.ridb_amenity_evidence);
  assert.equal(marker.html,openContent,'The active popup and its controls survive sidecar completion');
  await h.api.loadStates(['PA']);
  assert.equal(marker.html,openContent);assert.equal(h.cluster.layers.length,1,'New markers wait while the popup is open');
  h.map.closePopup();marker.openPopup();
  assert.match(marker.html,/Recreation.gov campsite records report/);
  assert.match(marker.html,/mentioned in 1 of 2 records/);
  assert.doesNotMatch(marker.html,/amenity evidence unavailable/);
  await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(h.cluster.layers.length,1,'An immediately reopened popup still holds additions');
  h.map.closePopup();await new Promise(resolve=>setTimeout(resolve,5));
  assert.equal(h.cluster.layers.length,2,'Held markers flush after the popup remains closed');
});

test('transient state failure is visible and explicit retry succeeds',async()=>{
  let attempts=0;
  const h=harness(async url=>{
    if(url.endsWith('index.json')||url.endsWith('ridb-sites.json')||url.endsWith('ridb-amenities.json')||url.endsWith('usfs-site-amenities.json')||url.endsWith('identity-hosts.json'))return response({});
    attempts++;
    return attempts===1?{ok:false,status:503}:response({type:'FeatureCollection',features:[feature({id:'NY-1',facility_id:123})]});
  });
  await h.api.init(h.map);
  assert.equal(h.api.getLoadedStates().length,0);
  assert.equal(h.api.getLoadStatus().failedStates[0].state,'NY');
  await h.api.refresh();
  assert.equal(h.api.getLoadStatus().failedStates.length,0);assert.equal(h.api.getAllCampsites().length,1);
  assert.equal(h.api.getCampsiteById('NY-1').properties.id,'ridb:123');assert.ok(h.events.some(e=>e.type==='kamptrail:dataupdated'));
});
test('same-state concurrent loads share one request and markers escape untrusted content',async()=>{
  let requests=0;
  const h=harness(async url=>{
    if(url.endsWith('index.json')||url.endsWith('identity-hosts.json'))return response({});
    requests++;
    await new Promise(r=>setTimeout(r,5));
    return response({type:'FeatureCollection',features:[feature({name:'<img src=x onerror=alert(1)>',osm_id:1,tourism:'camp_site'})]});
  });
  await Promise.all([h.api.loadStates(['NY']),h.api.loadStates(['NY'])]);
  assert.equal(requests,1);
  await h.api.init(h.map);
  assert.equal(h.cluster.layers.length,1);
  const html=h.cluster.layers[0].html;
  assert.ok(html.includes('&lt;img'));assert.ok(html.includes('Fee not verified'));assert.ok(!html.includes('>FREE<'));
});
test('malformed feature coordinates are excluded and invalid collection stays retryable',async()=>{
  let valid=false;
  const h=harness(async url=>url.endsWith('index.json')?response({}):response(valid?{type:'FeatureCollection',features:[feature({osm_id:1,tourism:'camp_site'}),{...feature(),geometry:{type:'Point',coordinates:[null,43]}}]}:{features:[]}));
  await h.api.init(h.map);assert.equal(h.api.getLoadStatus().failedStates.length,1);
  valid=true;await h.api.refresh();assert.equal(h.api.getAllCampsites().length,1);
});
test('visible sites honor fee filter and viewport; filters survive data loading',async()=>{
  const h=harness(async url=>url.endsWith('index.json')?response({}):response({type:'FeatureCollection',features:[feature({name:'Free camp',osm_id:1,tourism:'camp_site',fee:'no'}),{...feature({name:'Paid camp',osm_id:2,tourism:'camp_site',fee:'yes'}),geometry:{type:'Point',coordinates:[-75.15,43.05]}}]}));
  h.context.kamptrailFilters={cost:'paid'};
  await h.api.init(h.map);
  assert.equal(h.api.getVisibleCampsites().length,1);assert.equal(h.api.getVisibleCampsites()[0].properties.fee_status,'paid');
  assert.equal(h.cluster.layers.length,1);
});
test('world-wrapped map still loads the geographic state',()=>{
  const h=harness(async()=>response({}));
  h.bounds.getWest=()=>284.8;h.bounds.getEast=()=>285;
  assert.ok(h.api.getVisibleStates(h.map).includes('NY'));
});

test('known agency closures appear before fee claims without changing free matches',async()=>{
  const statuses=['closed','temporarily closed','unknown','none'];
  const rows=statuses.map((open_status,i)=>feature({name:`Closure ${i} Campground`,osm_id:100+i,tourism:'camp_site',fee:'no',open_status}));
  const h=harness(async url=>url.endsWith('.json')?response({}):response({type:'FeatureCollection',features:rows}));
  h.context.kamptrailFilters={cost:'free'};
  await h.api.init(h.map);
  assert.equal(h.api.getVisibleCampsites().length,4);
  for(const [i,status] of statuses.entries()){
    const html=h.cluster.layers.find(marker=>marker.html.includes(`Closure ${i} Campground`)).html;
    if(i<2){assert.ok(html.includes(`Agency reports: ${status}.`));assert.ok(html.indexOf('kt-closure-notice')<html.indexOf('<strong>Cost:'));assert.ok(html.includes('Confirm reopening with the operator.'));}
    else{assert.ok(!html.includes('kt-closure-notice'));assert.ok(!html.includes('Agency reports: open'));}
  }
});

test('unverified records cannot acquire camping eligibility from an earlier state load',async()=>{
  for(const fee_status of ['unknown','paid'])for(const order of [['ID','OR'],['OR','ID']]){
    const ridb={type:'Feature',geometry:{type:'Point',coordinates:[-117.2177778,44.36611111]},properties:{id:'ridb:255223',facility_id:'255223',name:'Steck Park',schema_version:3,fee_status,cost:null,description:'Reservoir access and boat ramps.'}};
    const osm={type:'Feature',geometry:{type:'Point',coordinates:[-117.2184182,44.3652693]},properties:{id:'osm:way:1059339869',osm_id:1059339869,osm_type:'way',name:'Steck Park',tourism:'camp_site'}};
    const h=harness(async url=>url.endsWith('ridb-sites.json')?response({facilities:{'255223':{f:'paid'}}}):url.endsWith('ID_merged.geojson')?response({type:'FeatureCollection',features:[ridb]}):url.endsWith('OR_merged.geojson')?response({type:'FeatureCollection',features:[osm]}):response({}));
    for(const name of ['getSouth','getNorth','getWest','getEast'])h.bounds[name]=()=>0;
    await h.api.init(h.map);for(const code of order)await h.api.loadStates([code]);
    const rows=h.api.getAllCampsites();assert.equal(rows.length,1);
    const p=rows[0].properties;assert.equal(p.id,'osm:way:1059339869');assert.equal(p.fee_status,'unknown');
    assert.ok(!p.legacy_ids.includes('ridb:255223'));assert.equal(h.api.getCampsiteById('ridb:255223'),undefined);
  }
});

test('overlapping OK and TX snapshots leave Stoney state unreported in either load order',async()=>{
  const ids=['osm:node:13646560949','osm:way:1116183696'],snapshots=require('./fixtures/stoney-records.json').states;
  for(const order of [['OK','TX'],['TX','OK']]){
    const h=harness(async url=>{
      const code=/\/(OK|TX)_merged\.geojson$/.exec(url)?.[1];
      return response(code?{type:'FeatureCollection',features:snapshots[code]}:{});
    });
    for(const code of order)await h.api.loadStates([code]);
    assert.equal(h.api.getAllCampsites().length,2);
    for(const id of ids){
      const actual=h.api.getCampsiteById(id),original=snapshots.TX.find(f=>f.properties.id===id);
      assert.equal(actual.properties.id,id);
      assert.deepEqual(Array.from(actual.geometry.coordinates),original.geometry.coordinates);
      assert.deepEqual(Array.from(actual.properties.source_ids),original.properties.source_ids);
      assert.equal(actual.properties.source,original.properties.source);
      assert.deepEqual(Array.from(actual.properties.forecastStates).sort(),['OK','TX']);
      assert.equal(actual.properties.state,id===ids[0]?null:'TX');
    }
    assert.equal(h.api.getAllCampsites().filter(f=>f.properties.state==='OK').length,0);
    assert.deepEqual(Array.from(h.api.getLoadedStates()).sort(),['OK','TX']);
  }
});

function cacheStorage() {
  const stores=new Map(),writes=[];
  return {stores,writes,async open(name){
    if(!stores.has(name))stores.set(name,new Map());const records=stores.get(name);
    return {async put(url,response){writes.push(url);records.set(url,response.clone());},async match(url){return records.get(url)?.clone();},async delete(url){return records.delete(url);},async keys(){return [...records.keys()].map(url=>({url}));}};
  }};
}
const indexed=()=>new Response(JSON.stringify({states:[{state:'NY',count:1}],total_sites:1}),{headers:{'Content-Type':'application/json'}});
const dataset=()=>new Response(JSON.stringify({type:'FeatureCollection',features:[feature({osm_id:1,tourism:'camp_site'})]}),{headers:{'Content-Type':'application/geo+json'}});

test('first online visit caches raw validated data before any worker controls it; offline reload restores it',async()=>{
  const caches=cacheStorage(),location={href:'https://example.test/kamptrail/'};
  const first=harness(async url=>url.endsWith('index.json')?indexed():dataset(),{caches,location});
  await first.api.init(first.map);
  const key='kamptrail:https://example.test/kamptrail/:data-v1';
  assert.ok(caches.stores.has(key));assert.equal(caches.writes.length,3);
  assert.ok(caches.stores.get(key).has('https://example.test/kamptrail/data/campsites/withdrawn.json'));
  const raw=await caches.stores.get(key).get('https://example.test/kamptrail/data/campsites/NY_merged.geojson').clone().json();
  assert.equal(raw.features[0].properties.id,undefined); // Original source response, not normalized runtime data.
  const offline=harness(async()=>{throw new TypeError('Offline');},{caches,location});
  await offline.api.init(offline.map);
  assert.equal(offline.api.getAllCampsites().length,1);assert.equal(offline.api.getLoadStatus().failedStates.length,0);
});
test('invalid and failed responses never enter the persistent cache',async()=>{
  for(const invalid of [new Response(JSON.stringify({features:[]})),new Response('Unavailable',{status:503})]) {
    const caches=cacheStorage(),location={href:'https://example.test/kamptrail/index.html'};
    const h=harness(async url=>url.endsWith('index.json')?indexed():invalid.clone(),{caches,location});
    await h.api.init(h.map);
    assert.equal(h.api.getLoadStatus().failedStates.length,1);
    assert.ok(!caches.writes.some(url=>url.endsWith('NY_merged.geojson')));
  }
});
test('unavailable Cache API storage does not prevent successful online loading',async()=>{
  const h=harness(async url=>url.endsWith('index.json')?indexed():dataset(),{location:{href:'https://example.test/kamptrail/'},caches:{async open(){throw new Error('Storage blocked');}}});
  await h.api.init(h.map);assert.equal(h.api.getAllCampsites().length,1);assert.equal(h.api.getLoadStatus().failedStates.length,0);
});
test('focus on a filter-hidden site explains the problem instead of silently panning',async()=>{
  const messages=[];
  const h=harness(async url=>url.endsWith('index.json')?response({}):response({type:'FeatureCollection',features:[feature({osm_id:1,tourism:'camp_site',fee:'yes'})]}),{showToast:message=>messages.push(message)});
  await h.api.init(h.map);const id=h.api.getAllCampsites()[0].properties.id;
  h.api.updateFilters({cost:'free'});let moved=false;h.map.setView=()=>moved=true;
  assert.equal(h.api.focusCampsite(id),false);assert.equal(moved,false);assert.ok(messages[0].includes('hidden by your filters'));
  h.context.KampTrailFilters={reset:()=>h.api.updateFilters(h.api.getDefaultFilters())};
  assert.equal(h.api.focusCampsite(id,{preserveFilters:true}),false);assert.equal(h.api.getCurrentFilters().cost,'free');
  let closed=0;h.map.closePopup=()=>closed++;
  assert.equal(h.api.focusCampsite(id),true);assert.equal(moved,true);assert.equal(closed,1);
});
test('zoomed-out view requests no state listings and reports an overview',async()=>{
  const urls=[];
  const h=harness(async url=>{urls.push(url);if(url.endsWith('campsites/index.json'))return response({states:[{state:'NY',count:120},{state:'VT',count:30}],total_sites:150});return response({type:'FeatureCollection',features:[feature({id:'NY-1',facility_id:9})]});},{});
  h.context.location={href:'https://example.test/kamptrail/'};
  h.map.getZoom=()=>4;
  h.context.L.layerGroup=()=>({layers:[],addLayer(m){this.layers.push(m);}});
  const marker=h.context.L.marker;h.context.L.marker=(c,o)=>Object.assign(marker(c,o),{on(){}});
  await h.api.init(h.map);
  assert.equal(urls.some(u=>/_merged\.geojson/.test(u)),false);
  assert.equal(urls.some(u=>u.includes('/elevation/')),false);
  const status=h.api.getLoadStatus();
  assert.equal(status.overview,true);assert.equal(status.catalogueTotal,150);
  assert.equal(h.api.getVisibleCampsites().length,0);
  h.map.getZoom=()=>10;
  await h.api.refresh();
  assert.ok(urls.some(u=>/NY_merged\.geojson/.test(u)));
  assert.ok(urls.some(u=>u.endsWith('/elevation/index.json')));
});

function terrainFixture(){
 const crypto=require('node:crypto'),Q=require('../data-quality.js'),snapshot='a'.repeat(24),date='2026-10-29T10:00:00Z';
 const record={status:'known',elevation_m:0,coordinate_key:'43.0000000,-75.1000000',sample_coordinates:{lat:43,lng:-75.1},retrieved_at:date,source:{url:Q.ELEVATION_SOURCE,sample_url:Q.ELEVATION_SOURCE+'/getSamples',units:'metres',interpolation:'RSP_BilinearInterpolation',horizontal_crs:'EPSG:4326'}};
 const sidecar={version:1,snapshot_id:snapshot,state:'NY',records:{known:record},sources:{}},raw=JSON.stringify(sidecar);
 const manifest={version:1,snapshot_id:snapshot,generated_at:date,source:{url:Q.ELEVATION_SOURCE,units:'metres',interpolation:'RSP_BilinearInterpolation'},states:{NY:{url:`snapshots/${snapshot}/NY.json`,sha256:crypto.createHash('sha256').update(raw).digest('hex'),count:1}}};
 return{sidecar,raw,manifest,overrides:{crypto:crypto.webcrypto,TextEncoder,Response,location:{href:'https://example.test/kamptrail/'}}};
}
test('validated terrain survives a newer unavailable manifest and offline reload; moved coordinates remain unknown',async()=>{
 const {raw,manifest,overrides}=terrainFixture(),caches=cacheStorage();let mode='online',moved=false;const urls=[];
 const fetcher=async url=>{urls.push(url);if(mode==='offline')throw new Error('offline');if(url.endsWith('/elevation/index.json'))return new Response(JSON.stringify(mode==='rotated'?{...manifest,snapshot_id:'b'.repeat(24),states:{NY:{...manifest.states.NY,url:`snapshots/${'b'.repeat(24)}/NY.json`}}}:manifest));if(url.includes('/elevation/snapshots/')){if(mode==='rotated')throw new Error('new snapshot unavailable');return new Response(raw);}if(url.endsWith('ridb-sites.json'))return new Response('{"version":1,"facilities":{}}');if(url.endsWith('agency/index.json'))return new Response('{"version":1,"states":[]}');if(url.endsWith('campsites/index.json'))return indexed();return new Response(JSON.stringify({type:'FeatureCollection',features:[{...feature({id:'known'}),geometry:{type:'Point',coordinates:[moved?-75.12:-75.1,43]}}, {...feature({id:'unknown',name:'Unknown Heights Campground'}),geometry:{type:'Point',coordinates:[-75.15,43.05]}}]}));};
 const first=harness(fetcher,{...overrides,caches});await first.api.init(first.map);first.api.updateFilters({elevationMin:0,elevationMax:0});assert.equal(first.api.getVisibleCampsites().length,1);assert.equal(first.api.getElevationStatus().unknown,1);
 assert.ok(urls.indexOf('data/campsites/NY_merged.geojson')<urls.findIndex(u=>u.endsWith('/elevation/index.json')));
 const key='https://example.test/kamptrail/data/campsites/elevation/__saved_NY__';assert.ok(caches.writes.includes(key));
 mode='rotated';const second=harness(fetcher,{...overrides,caches});await second.api.init(second.map);second.api.updateFilters({elevationMax:0});assert.equal(second.api.getVisibleCampsites().length,1);assert.equal(second.api.getElevationStatus().saved,true);
 mode='offline';const offline=harness(fetcher,{...overrides,caches});await offline.api.init(offline.map);offline.api.updateFilters({elevationMin:0});assert.equal(offline.api.getVisibleCampsites().length,1);assert.equal(offline.api.getElevationStatus().saved,true);
 mode='rotated';moved=true;const movedPage=harness(fetcher,{...overrides,caches});await movedPage.api.init(movedPage.map);movedPage.api.updateFilters({elevationMin:0});assert.equal(movedPage.api.getVisibleCampsites().length,0);assert.equal(movedPage.api.getElevationStatus().unknown,2);
});
test('bad terrain checksum never populates a stable cache or turns unknown into a match',async()=>{
 const {raw,manifest,overrides}=terrainFixture(),caches=cacheStorage();
 const h=harness(async url=>{if(url.endsWith('/elevation/index.json'))return new Response(JSON.stringify(manifest));if(url.includes('/elevation/snapshots/'))return new Response(raw+' ');if(url.endsWith('index.json'))return indexed();if(url.endsWith('ridb-sites.json'))return new Response('{"version":1,"facilities":{}}');return new Response(JSON.stringify({type:'FeatureCollection',features:[feature({id:'known'})]}));},{...overrides,caches});
 await h.api.init(h.map);h.api.updateFilters({elevationMin:0});assert.equal(h.api.getVisibleCampsites().length,0);assert.equal(h.api.getElevationStatus().unknown,1);assert.equal(caches.writes.some(u=>u.includes('__saved_NY__')),false);
});

test('slow optional terrain requests do not delay unfiltered campsite markers',async()=>{
 const {raw,manifest,overrides}=terrainFixture();let release,started;
 const began=new Promise(r=>started=r);
 const h=harness(async url=>{if(url.endsWith('/elevation/index.json'))return new Response(JSON.stringify(manifest));if(url.includes('/elevation/snapshots/')){started();return new Promise(r=>release=()=>r(new Response(raw)));}if(url.endsWith('index.json'))return indexed();if(url.endsWith('ridb-sites.json'))return new Response('{"version":1,"facilities":{}}');return new Response(JSON.stringify({type:'FeatureCollection',features:[feature({id:'known'})]}));},{...overrides,caches:cacheStorage()});
 const pending=h.api.init(h.map);await began;assert.equal(h.cluster.layers.length,1);assert.equal(h.api.getVisibleCampsites().length,1);assert.equal(h.api.getElevationStatus().loading,true);release();await pending;assert.equal(h.context.DataQuality.elevationInfo(h.api.getVisibleCampsites()[0]).m,0);
});

test('cache storage failure still labels validated in-memory terrain as saved on failed refresh',async()=>{
 const {raw,manifest,overrides}=terrainFixture();let offline=false;
 const h=harness(async url=>{if(offline)throw new Error('offline');if(url.endsWith('/elevation/index.json'))return new Response(JSON.stringify(manifest));if(url.includes('/elevation/snapshots/'))return new Response(raw);if(url.endsWith('index.json'))return indexed();if(url.endsWith('ridb-sites.json'))return new Response('{"version":1,"facilities":{}}');return new Response(JSON.stringify({type:'FeatureCollection',features:[feature({id:'known'})]}));},{...overrides,caches:{async open(){throw new Error('Cache Storage unavailable');}}});
 await h.api.init(h.map);h.api.updateFilters({elevationMin:0,elevationMax:0});assert.equal(h.api.getVisibleCampsites().length,1);
 offline=true;await h.api.refresh();assert.equal(h.api.getVisibleCampsites().length,1);assert.equal(h.api.getElevationStatus().saved,true);assert.equal(h.api.getElevationStatus().unavailable.length,0);
});

test('corrupt stable terrain bytes cannot become offline matches',async()=>{
 const {manifest,overrides}=terrainFixture(),caches=cacheStorage();
 const cache=await caches.open('kamptrail:https://example.test/kamptrail/:elevation-v1');
 await cache.put('https://example.test/kamptrail/data/campsites/elevation/__saved_NY__',new Response(JSON.stringify({sha256:manifest.states.NY.sha256,raw:'{}'})));
 const h=harness(async url=>{if(url.includes('/elevation/'))throw new Error('offline');if(url.endsWith('index.json'))return indexed();if(url.endsWith('ridb-sites.json'))return new Response('{"version":1,"facilities":{}}');return new Response(JSON.stringify({type:'FeatureCollection',features:[feature({id:'known'})]}));},{...overrides,caches});
 await h.api.init(h.map);h.api.updateFilters({elevationMin:0});assert.equal(h.api.getVisibleCampsites().length,0);assert.equal(h.api.getElevationStatus().unknown,1);assert.equal(h.api.getElevationStatus().saved,false);
});

test('Spanish amenity details retain exact counts, qualifiers, original place words and unknown fee/eligibility',async()=>{
  const translations={Intl,Date,localStorage:{getItem:()=> 'es'}};translations.window=translations;vm.runInNewContext((fs.readFileSync('locale-es.js','utf8')+'\n'+fs.readFileSync('locale.js','utf8')),translations);
  const row=feature({name:'Original publisher Campground <img src=x>',facility_id:'123',schema_version:3});
  const h=harness(async url=>new Response(JSON.stringify(url.endsWith('ridb-amenities.json')?amenityPayload():url.endsWith('_merged.geojson')?{type:'FeatureCollection',features:[row]}:{})),{KampTrailI18n:translations.KampTrailI18n,caches:cacheStorage(),location:{href:'https://example.test/kamptrail/'}});
  await h.api.init(h.map);await new Promise(resolve=>setImmediate(resolve));
  const p=h.api.getAllCampsites()[0].properties,markup=h.cluster.layers[0].html;
  assert.match(markup,/Original publisher Campground &lt;img src=x&gt;/);assert.match(markup,/Los registros de parcelas de Recreation.gov indican/);assert.match(markup,/mencionado en 1 de 2 registros/);assert.match(markup,/bomba manual: 1 registros/);assert.match(markup,/negativo explícito: 1 registros/);assert.match(markup,/fecha de recuperación desconocida/);assert.match(markup,/2026-10-30/);assert.ok(markup.includes('https://www.recreation.gov/camping/campgrounds/123'));assert.equal(p.fee_status,'unknown');assert.deepEqual(Array.from(p.amenities),[]);assert.equal(h.context.DataQuality.applyFilters([h.api.getAllCampsites()[0]],{amenities:['water']}).length,1);
  assert.match(markup,/Pruebas de servicios:/);assert.match(markup,/1 de 2 registros de parcelas, no todas las parcelas · fecha desconocida/);
});

const usfsPayload=()=>{
  const rec=(extra={})=>({cn:'5005.1',name:'Pine <b>Campground</b>',type:'CAMPGROUND',water:{text:'Yes, drinking water is available from a hand pump',class:'drinking_water',qualifiers:['hand_pump']},toilet:{text:'Yes',class:'unknown'},season:{open_season:'05/15 - 09/30',description:'Water off in winter'},updated:'2026-08-05',edw_modified:'2026-08-06',...extra});
  return {version:1,source:{name:'USDA Forest Service Recreation Site record',layer_url:'https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_RecInfraRecreationSites_02/MapServer/0',license:'CC BY 4.0',basis:'saved_download',retrieved:'2026-10-31',rows_sha256:'c'.repeat(64)},
    facilities:{'123':{records:[rec()],conflicts:[]},'456':{records:[rec({cn:'1',water:{text:'Potable Water',class:'drinking_water'}}),rec({cn:'2',water:{text:'No water is available',class:'no_water'}})],conflicts:['water']}}};
};
test('Forest Service site statements show exact text, credit and dates apart from Recreation.gov records, with no label when ambiguous or conflicting',async()=>{
  const rows=[feature({name:'Matched Campground',facility_id:'123',schema_version:3}),feature({name:'Conflicted Campground',facility_id:'456',schema_version:3}),feature({name:'Unmatched Campground',facility_id:'789',schema_version:3})];
  rows[1].geometry.coordinates=[-75.12,43.01];rows[2].geometry.coordinates=[-75.14,43.02];
  const h=harness(async url=>new Response(JSON.stringify(url.endsWith('usfs-site-amenities.json')?usfsPayload():url.endsWith('_merged.geojson')?{type:'FeatureCollection',features:rows}:{})),{caches:cacheStorage(),location:{href:'https://example.test/kamptrail/'}});
  await h.api.init(h.map);await new Promise(resolve=>setImmediate(resolve));
  const by=Object.fromEntries(h.api.getAllCampsites().map(f=>[f.properties.name,f.properties]));
  const htmlFor=name=>h.cluster.layers.find(l=>l.html.includes(`>${name}</h2>`)).html;
  const matched=htmlFor('Matched Campground');
  assert.ok(by['Matched Campground'].usfs_site_evidence);assert.equal(by['Matched Campground'].ridb_amenity_evidence,undefined);assert.equal(by['Matched Campground'].amenities.length,0);
  assert.match(matched,/Forest Service site record says/);assert.match(matched,/“Yes, drinking water is available from a hand pump”/);
  assert.match(matched,/Normalized: Drinking water stated, hand pump/);assert.match(matched,/“Yes”/);assert.match(matched,/No normalized label: the wording is ambiguous\./);
  assert.match(matched,/Source: USDA Forest Service Recreation Site record, updated 2026-08-05\./);assert.match(matched,/Data retrieved 2026-10-31\. CC BY 4\.0\./);
  assert.match(matched,/Season text on this record \(context only, not about water or restrooms\): Open season: 05\/15 - 09\/30; Season description: Water off in winter/);
  assert.ok(!matched.includes('<b>'));assert.match(matched,/Pine &lt;b&gt;Campground/);assert.ok(!/Recreation\.gov campsite records report/.test(matched),'no merge with Recreation.gov counts');
  const conflicted=htmlFor('Conflicted Campground');
  assert.match(conflicted,/Forest Service records for this ID disagree/);assert.doesNotMatch(conflicted,/Normalized: /);assert.match(conflicted,/“Potable Water”/);assert.match(conflicted,/“No water is available”/);
  const unmatched=htmlFor('Unmatched Campground');assert.doesNotMatch(unmatched,/Forest Service site record says|kt-usfs-site/);assert.equal(by['Unmatched Campground'].usfs_site_evidence,undefined);
  // 2.31.0: popup and filter agree. Explicit class with its date matches; disagreeing records and no source do not.
  assert.match(matched,/data-amenity="water" data-status="present"><strong>Drinking water:<\/strong> reported: Forest Service site record: Pine &lt;b&gt;Campground&lt;\/b&gt; <span class="kt-muted">\(site record · value “Yes, drinking water is available from a hand pump” · updated 2026-08-05\)/);
  assert.match(matched,/data-amenity="toilet" data-status="unrecognized"/);
  assert.match(conflicted,/data-amenity="water" data-status="conflict"><strong>Drinking water:<\/strong> sources disagree/);
  assert.match(unmatched,/data-state="no_source"><strong>Amenity evidence:<\/strong> No amenity source for this listing\./);
  h.api.updateFilters({amenities:['water']});assert.deepEqual(Array.from(h.api.getVisibleCampsites(),f=>f.properties.name),['Matched Campground']);
  h.api.updateFilters({amenities:['toilet']});assert.equal(h.api.getVisibleCampsites().length,0);
});
test('Spanish Forest Service statements keep the agency text in English and translate only interface words',async()=>{
  const translations={Intl,Date,localStorage:{getItem:()=> 'es'}};translations.window=translations;vm.runInNewContext((fs.readFileSync('locale-es.js','utf8')+'\n'+fs.readFileSync('locale.js','utf8')),translations);
  const row=feature({name:'Matched Campground',facility_id:'123',schema_version:3});
  const h=harness(async url=>new Response(JSON.stringify(url.endsWith('usfs-site-amenities.json')?usfsPayload():url.endsWith('_merged.geojson')?{type:'FeatureCollection',features:[row]}:{})),{KampTrailI18n:translations.KampTrailI18n,caches:cacheStorage(),location:{href:'https://example.test/kamptrail/'}});
  await h.api.init(h.map);await new Promise(resolve=>setImmediate(resolve));
  const html=h.cluster.layers[0].html;
  assert.match(html,/El registro del sitio del Servicio Forestal indica/);assert.match(html,/“Yes, drinking water is available from a hand pump”/);assert.match(html,/Normalizado: Agua potable indicada, bomba manual/);
  assert.match(html,/actualizado 2026-08-05/);assert.match(html,/Datos descargados 2026-10-31/);
});

test('a known own-record closure cannot become an open claim when later wording is missing',()=>{
  const {api}=harness(async()=>response({}));
  const row=feature({id:'ridb:233178',name:'SHAW HOUSE',type:'lodging',fee_status:'unknown',open_status:'open',
    own_closure_notice:{status:'temporarily closed',notice_date:'2026-09-10',retrieved_at:'2026-10-29T02:47:24Z',current_record_retrieved_at:'2030-01-01T00:00:00Z',current_record_supports_notice:false}});
  const html=api.popupHTML(row);
  assert.match(html,/Earlier agency notice:/);assert.match(html,/temporarily closed/);assert.match(html,/Notice dated 2026-09-10/);
  assert.match(html,/Current status is unverified/);assert.doesNotMatch(html,/Status \(agency\):/);assert.doesNotMatch(html,/Agency reports:/);
});

test('a refreshed admission hold does not contradict the still-supported own-record type',()=>{
  const {api}=harness(async()=>response({}));
  const row=feature({id:'ridb:243218',name:'Coleman Lake Recreation Area',type:'established',fee_status:'unknown',
    camping_classification:'published_pending_review',camping_evidence:'previously_published_pending_adjudication',
    type_evidence:{kind:'owner_reviewed_own_record',source_record_id:'ridb:243218',field:'FacilityDescription',quote:'There are 39 campsites with water and electrical hookups'}});
  const html=api.popupHTML(row);
  assert.match(html,/This listing remains under review/);
  assert.match(html,/Camping and this camping type are described in this facility’s own Recreation.gov record/);
  assert.doesNotMatch(html,/record does not establish the camping type/);
  assert.equal(row.properties.camping_classification,'published_pending_review');
});

test('a held published label states that the camping type remains unverified',()=>{
  const {api}=harness(async()=>response({}));
  const html=api.popupHTML(feature({id:'ridb:249902',name:'Wolf Gap Recreation Area',type:'established',fee_status:'unknown',
    camping_classification:'published_pending_review',type_evidence:{kind:'held_published_label'}}));
  assert.match(html,/The type shown is the label published before this review/);
  assert.match(html,/Its camping type is unverified/);
  assert.doesNotMatch(html,/Camping and this camping type are described/);
});

// 2.60.2 independent review, round 1: BLM primitive campsite popups.
test('a BLM point shows BLM access wording before any routing action and never offers a driving route to a site reached by river or on foot',()=>{
  const fs=require('node:fs'),path=require('node:path'),DQ=require('../data-quality.js');
  const {api,context}=harness(async()=>response({}));context.DataQuality.setDestinationLedger({version:1,generation:'test',entries:{}});
  const held=new Set(JSON.parse(fs.readFileSync(path.join(__dirname,'../data/sources/agency-quarantine.json'),'utf8')).records.map(row=>row.id));
  const published=JSON.parse(fs.readFileSync(path.join(__dirname,'../data/sources/blm-sites.json'),'utf8')).features.filter(f=>!held.has(f.properties.id));
  const counts={},reservable=[];let plain=0,described=0;
  for(const raw of published){
    const site=DQ.normalizeFeature(structuredClone(raw),{state:'CO'}),p=site.properties,html=api.popupHTML(site);
    const actions=html.indexOf('class="kt-popup-actions"');assert.ok(actions>0);
    const [lng,lat]=site.geometry.coordinates,drive=`maps/dir/?api=1&amp;destination=${lat},${lng}`,pointLink=`maps/search/?api=1&amp;query=${lat},${lng}`;
    const access=DQ.accessRestriction(p);
    if(p.reservable)reservable.push(html);
    if(!access){
      plain++;
      assert.ok(html.includes(drive)&&html.includes('data-kt-routing="directions"'),p.id);
      assert.doesNotMatch(html,/kt-access-restriction/);
      // Any BLM description is shown as BLM wrote it, attributed, even when it names no restriction.
      if(p.source_description){described++;assert.ok(html.includes('BLM description')&&html.indexOf('kt-source-description')<actions,p.id);}
      continue;
    }
    for(const kind of access.kinds)counts[kind]=(counts[kind]||0)+1;
    // The wording is BLM's own text from this record, attributed and dated, above the actions.
    assert.equal(access.text,raw.properties.source_description.replace(/\s+/g,' ').trim());
    assert.deepEqual([access.source,access.field,access.source_record_id,access.retrieved_at],['Bureau of Land Management','DESCRIPTION',p.id,p.fee_checked]);
    const shown=html.indexOf('class="kt-access-restriction"');
    assert.ok(shown>0&&shown<actions,p.id);
    assert.ok(html.slice(shown,actions).includes('Access, in BLM’s words:')&&html.slice(shown,actions).includes('Bureau of Land Management, imported '+p.fee_checked),p.id);
    assert.doesNotMatch(html,/Access not verified/,p.id);
    if(access.vehicle==='not_by_vehicle'){
      assert.ok(!html.includes('maps/dir/'),'A driving route is offered to '+p.id);
      assert.ok(html.includes(pointLink)&&html.includes('data-kt-routing="map_point"')&&html.includes('Map point (no driving route)'),p.id);
      assert.match(html,/no driving directions are offered/);
    }else{
      assert.deepEqual(access.kinds,['four_wheel_drive']);
      assert.ok(html.includes(drive)&&html.includes('data-kt-routing="directions_four_wheel_drive"')&&html.includes('Directions (BLM names 4WD)'),p.id);
      assert.match(html,/BLM names four-wheel drive for this site/);
    }
  }
  // No totals are fixed here: the catalogue changes with every BLM refresh. Each record above was checked on its own.
  assert.ok(published.length>0&&plain+Object.keys(counts).length>0&&described>=0);
  // BLM's record names no booking provider, so none is claimed, however many reservable points BLM lists.
  for(const html of reservable){assert.doesNotMatch(html,/Recreation\.gov/);assert.match(html,/BLM lists this site as reservable\. Its record does not name where to book\./);}
  // Other sources keep their wording and their directions.
  const other=api.popupHTML(feature({id:'ridb:1',reservable:true,source_description:'River access only'}));
  assert.match(other,/Reservable on Recreation\.gov/);assert.ok(other.includes('maps/dir/'));assert.doesNotMatch(other,/kt-access-restriction/);
  // A record that only looks like a BLM point by its text gets no access wording.
  const copy=DQ.normalizeFeature({type:'Feature',geometry:{type:'Point',coordinates:[-110,40]},properties:{id:'osm:node:5',name:'Camp',tourism:'camp_site',source:'openstreetmap',source_description:'Walk in, tent only'}});
  assert.equal(DQ.accessRestriction(copy?.properties),null);
});

test('fixed BLM access cases: each wording gets its kind, its attributed text and the right map link',()=>{
  const DQ=require('../data-quality.js');DQ.setDestinationLedger({version:1,generation:'test',entries:{}});
  const {api,context}=harness(async()=>response({}));context.DataQuality.setDestinationLedger({version:1,generation:'test',entries:{}});
  const NO_FEE='Campsite - Primitive - Non Reservable - No Fee';
  const record=(n,description,extra={})=>DQ.normalizeFeature({type:'Feature',geometry:{type:'Point',coordinates:[-108.5-n/100,38.5]},properties:{id:`blm-site:0000000${n}-0000-4000-8000-000000000000`,name:'Fixture camp '+n,
    type:'dispersed',type_evidence:{kind:'structured_classification',field:'FET_SUBTYPE',value:NO_FEE},source:'Bureau of Land Management',sources:['Bureau of Land Management'],source_url:'https://www.blm.gov/camping',
    camping_activity:'BLM primitive campsite',fee_status:'free',cost:0,fee_text:NO_FEE,fee_source:'Bureau of Land Management',fee_source_field:'FET_SUBTYPE',fee_checked:'2026-12-15',schema_version:3,amenities:[],rig_friendly:[],
    source_description:description,...extra}},{state:'CO'});
  const cases=[
    ['Dolores River Campsites River Access Only',['river'],'map_point'],
    ['Walk in, tent only',['walk_in'],'map_point'],
    ['Campsite designated for boating visitors only.',['boat'],'map_point'],
    ['Campsite designated for hiking visitors only.',['hike'],'map_point'],
    ['Campsite designated for hiking or boating visitors.',['hike_or_boat'],'map_point'],
    ['Primitive Campsite accessible only by 4WD High Clearance Vehicle',['four_wheel_drive'],'directions_four_wheel_drive'],
    ['Indiviudal site 21. Includes fire ring and picnic table. $15 per night. 4X4 is highly recommended for this site.',['four_wheel_drive'],'directions_four_wheel_drive'],
    ['Dispersed camping',null,'directions'],['RV pull through',null,'directions'],[null,null,'directions']
  ];
  const kinds={};
  cases.forEach(([description,expected,link],n)=>{
    const site=record(n+1,description),p=site.properties,html=api.popupHTML(site),access=DQ.accessRestriction(p);
    assert.deepEqual(access?.kinds||null,expected,String(description));
    assert.equal(DQ.drivable(p),link!=='map_point');
    assert.ok(html.includes(`data-kt-routing="${link}"`),String(description));
    assert.equal(html.includes('maps/dir/'),link!=='map_point');
    if(expected){for(const kind of expected)kinds[kind]=(kinds[kind]||0)+1;assert.ok(html.includes('“'+description.replace(/&/g,'&amp;')+'”')&&html.indexOf('kt-access-restriction')<html.indexOf('kt-popup-actions'));assert.doesNotMatch(html,/Access not verified/);}
    else if(description)assert.ok(html.includes('BLM description')&&html.includes('“'+description+'”'));
  });
  assert.deepEqual(kinds,{river:1,walk_in:1,boat:1,hike:1,hike_or_boat:1,four_wheel_drive:2});
  // Reservable wording: two fixture points, and a twelfth or a hundredth would read the same.
  const booked=[record(1,'Dispersed camping',{reservable:true}),record(2,null,{reservable:true})].map(site=>api.popupHTML(site));
  assert.equal(booked.length,2);
  for(const html of booked){assert.doesNotMatch(html,/Recreation\.gov/);assert.match(html,/BLM lists this site as reservable\. Its record does not name where to book\./);}
  assert.doesNotMatch(api.popupHTML(record(3,'Dispersed camping')),/BLM lists this site as reservable|Reservable on/);
  // A compact record and a stop saved from one carry only the kinds. The same check gives the same answer.
  assert.equal(DQ.drivable({access_kinds:['river']}),false);assert.equal(DQ.drivable({access_kinds:['four_wheel_drive']}),true);
  assert.equal(DQ.drivable({access_kinds:['four_wheel_drive','walk_in']}),false);assert.equal(DQ.drivable({access_kinds:['something new']}),false);
  assert.equal(DQ.drivable({access_kinds:[]}),true);assert.equal(DQ.drivable({}),true);assert.equal(DQ.drivable(null),true);
  assert.deepEqual(DQ.routingAction({access_kinds:['river']},38.5,-107).kind,'map_point');
  assert.deepEqual(DQ.routingAction({access_kinds:['four_wheel_drive']},38.5,-107).kind,'directions_four_wheel_drive');
});

test('Adirondack arrival notes use exact identities and current fit criteria without editing records',()=>{
  let rig={};
  const {api}=harness(async()=>response({}),{KampTrailFilters:{rigCriteria:()=>rig}});
  const show=(id,name,extra={})=>api.popupHTML(feature({id,name,state:'NY',type:'established',fee_status:'unknown',...extra}));
  const ko=['osm:way:1144361693','Lake Placid / Whiteface Mtn. KOA Holiday'];
  assert.match(show('osm:relation:8428259','Lake George Battleground Campground'),/Exit 21/);
  assert.match(show('osm:way:429545489','Hearthstone Point Campground'),/Exit 22/);
  assert.match(show(...ko),/Exit 30.*Exit 34.*5591.*5636.*45 ft/);
  assert.doesNotMatch(show(...ko),/exceeds|My rig ·/);
  rig={type:'trailer',lengthFt:46,source:'profile'};
  assert.match(show(...ko),/My rig · campsite fit length: 46 ft.*exceeds.*unhitch/);
  rig={type:'motorhome',lengthFt:45,source:'filters'};
  assert.match(show(...ko),/Filters · campsite fit length: 45 ft.*disconnect/);
  assert.doesNotMatch(show(...ko),/exceeds/);
  for(const extra of [{state:'VT'},{id:'osm:way:33',legacy_ids:[ko[0]]},{name:'Other'},{open_status:'closed'}])
    assert.doesNotMatch(show(...ko,extra),/kt-arrival/);
});

test('open KOA arrival note follows filter changes, clearing filters and rig edits',()=>{
  const handlers={},note={closest:()=>({dataset:{ktPlaceId:'osm:way:1144361693'}})};
  let rig={source:'profile',lengthFt:46};
  const {context}=harness(async()=>response({}),{
    KampTrailFilters:{rigCriteria:()=>rig},
    addEventListener:(key,fn)=>{handlers[key]=fn;}
  });
  context.document.querySelectorAll=selector=>selector==='.kt-site-popup[data-kt-place-id] .kt-arrival > p'?[note]:[];
  const change=()=>handlers['kamptrail:filterschanged']();
  change();
  assert.match(note.textContent,/My rig .*46 ft.*exceeds/);
  rig={source:'filters',lengthFt:45};
  change();
  assert.match(note.textContent,/Filters .*45 ft/);
  assert.doesNotMatch(note.textContent,/exceeds/);
  rig={source:'profile',lengthFt:46};
  change();
  assert.match(note.textContent,/My rig .*46 ft.*exceeds/);
  rig={};
  handlers['kamptrail:rigprofilechanged']();
  assert.doesNotMatch(note.textContent,/exceeds|My rig|Filters/);
});

test('booking links require the facility record itself and window rules require exact matches',()=>{
 const {api}=harness(async()=>response({}));
 const show=(extra={})=>api.popupHTML(feature({id:'ridb:232487',source_url:'https://www.recreation.gov/camping/campgrounds/232487',name:'ELKMONT CAMPGROUND',state:'TN',type:'established',fee_status:'unknown',...extra}));
 assert.match(show(),/six months ahead[\s\S]*#booking-232487/);
 assert.match(show({state:'AZ'}),/#booking-custom/);
 assert.doesNotMatch(show({name:'Elkmont Group Camp'}),/six months ahead/);
 for(const extra of [{id:'osm:way:1',legacy_ids:['ridb:232487']},{source_url:'https://www.recreation.gov/camping/campgrounds/232436'},{open_status:'closed'}])assert.doesNotMatch(show(extra),/kt-booking/);

 const way={id:'osm:way:1107154596',source_url:'https://www.openstreetmap.org/way/1107154596'};
 assert.match(show(way),/campgrounds\/232487[\s\S]*#booking-232487/);
 assert.doesNotMatch(show({...way,name:'Elkmont Group Campground'}),/kt-booking/);
 assert.match(show({id:'osm:way:171124802',source_url:'https://www.openstreetmap.org/way/171124802',name:'Mather Campground',state:'AZ'}),/#booking-232490/);
});
