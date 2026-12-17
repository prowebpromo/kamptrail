// 2.62.0, Codex review 2026-12-17: the trip planner on a cold start, while the reviewed destination list is
// still loading, when it cannot be loaded, and after it arrives. No route request is made for a stop whose
// state is not yet known, and a status written while loading never stays on screen.
const {boundSearchFixture}=require('./helpers/campsite-fixture');
const {test,expect}=require('@playwright/test');
test.setTimeout(45000);
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
const stop=(id,lng,lat)=>({type:'Feature',geometry:{type:'Point',coordinates:[lng,lat]},properties:{id,name:id,type:'established',fee_status:'paid'}});
const START=stop('qa:start',-105,40),MIDDLE=stop('qa:middle',-104.6,40.4),END=stop('qa:end',-104,41);
const route=points=>({distance:200000,duration:7200,calculated_at:'2026-12-17T12:00:00Z',geometry:{type:'LineString',coordinates:points},legs:points.slice(1).map(()=>({distance:200000/(points.length-1),duration:7200/(points.length-1)})),leg_ends:points.slice(1).map((_,i)=>i+1)});
const index={version:1,filter_version:1,sites:[{id:'qa:plain',name:'Plain roadside camp',states:['CO'],lng:-104.25,lat:40.75,m:{f:'free',t:'dispersed'}}]};
const ledger=(entries={})=>({version:1,generation:'0123456789abcdef',entries});
const UNDER_REVIEW={'qa:middle':{state:'disputed',reason:'Location under review: test.',source:'test',verified_by:'Codex',verified_at:'2026-12-17'}};
const READY='Calculate a road route to draw roads and search along the trip.';
const WAITING='No driving route was made. Your saved stops are unchanged. Checking which places can be routed. Try again in a moment.';

// The ledger answers only when the test says so: held (no answer yet), failing (500) or with a given body.
async function setup(page,context){
  const calls=[],errors=[],ledgerRequests=[];let answer=null,release;const held=new Promise(r=>{release=r;});
  page.on('pageerror',e=>errors.push(e.message));
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  await context.route('**/api/route.php',r=>{const points=r.request().postDataJSON().points;calls.push(points);return r.fulfill({json:{ok:true,route:route(points)}});});
  await context.route('**/data/campsites/search-index.json',r=>r.fulfill({json:boundSearchFixture(index)}));
  await context.route('**/data/campsites/destinations.json',async r=>{ledgerRequests.push(Date.now());await held;
    return answer==='fail'?r.fulfill({status:500,body:'unavailable'}):r.fulfill({json:answer});});
  await page.addInitScript(saved=>{if(sessionStorage.getItem('kt_seeded'))return;sessionStorage.setItem('kt_seeded','1');localStorage.setItem('kt_last_position',JSON.stringify({lat:39,lng:-98,zoom:4}));
    localStorage.setItem('kt_trip',JSON.stringify(saved.map(feature=>({id:feature.properties.id,feature,note:'',arrive:'',depart:''}))));},[START,MIDDLE,END]);
  await page.goto('/',{waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());
  await page.waitForFunction(()=>window.KampTrailRoutes&&window.KampTrailData&&window.KampTrailTrip?.getStops().length===3);
  await page.getByRole('button',{name:/^Saved stops \(\d+\)$/}).click();
  return {calls,errors,ledgerRequests,answer:value=>{answer=value;release();}};
}

test('cold start: the trip planner asks for the reviewed list itself, waits for it, and routes once it arrives',async({page,context})=>{
  const s=await setup(page,context);
  // Nothing on this page loaded a state file: the planner's own start-up asked for the list.
  await expect.poll(()=>s.ledgerRequests.length).toBeGreaterThan(0);
  await expect(page.locator('#kt-trip-route-status')).toHaveText(WAITING);
  // A click while the list is still loading sends nothing, then routes when it arrives.
  await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
  await page.waitForTimeout(500);
  expect(s.calls).toEqual([]);
  s.answer(ledger());
  await expect(page.locator('#kt-trip-summary')).toContainText('2 hr 0 min driving');
  expect(s.calls).toEqual([[[-105,40],[-104.6,40.4],[-104,41]]]);
  expect(s.errors).toEqual([]);
});

test('delayed list: a status written while it loads is replaced when it arrives, with no click',async({page,context})=>{
  const s=await setup(page,context);
  await expect(page.locator('#kt-trip-route-status')).toHaveText(WAITING);
  s.answer(ledger());
  await expect(page.locator('#kt-trip-route-status')).toHaveText(READY);
  expect(s.calls).toEqual([]);
});

test('unavailable list: no route is made, the reason is shown, and the next attempt recovers',async({page,context})=>{
  const s=await setup(page,context);
  s.answer('fail');
  await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
  await expect(page.locator('#kt-trip-route-status')).toHaveText(WAITING);
  expect(s.calls).toEqual([]);
  expect(await page.evaluate(()=>window.DataQuality.destinationGeneration())).toBeFalsy();
  // The list becomes available. The next attempt asks again and routes.
  const before=s.ledgerRequests.length;
  await context.unroute('**/data/campsites/destinations.json');
  await context.route('**/data/campsites/destinations.json',r=>{s.ledgerRequests.push(Date.now());return r.fulfill({json:ledger()});});
  await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
  await expect(page.locator('#kt-trip-summary')).toContainText('2 hr 0 min driving');
  expect(s.ledgerRequests.length).toBeGreaterThan(before);
  expect(s.calls).toHaveLength(1);
  expect(s.errors).toEqual([]);
});

test('after loading, a stop under review is named and never routed',async({page,context})=>{
  const s=await setup(page,context);
  s.answer(ledger(UNDER_REVIEW));
  await expect(page.locator('#kt-trip-route-status')).toHaveText('No driving route was made. Your saved stops are unchanged. Location under review: qa:middle.');
  await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
  await expect(page.locator('#kt-trip-route-status')).toContainText('Location under review: qa:middle.');
  expect(s.calls).toEqual([]);
  expect(s.errors).toEqual([]);
});

// Final #254 acceptance (Codex, 2026-12-17): every published restriction, read from the real ledger and catalogue,
// sends nothing to either routing endpoint, as origin, as an intermediate stop or as destination.
test('no routing request reaches any published restricted destination, in any position',async({page,context})=>{
  test.setTimeout(120000);
  const requests=[];
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  await context.route(/\/api\/(route|drive-times)\.php/,r=>{requests.push(r.request().url());return r.abort();});
  await page.goto('/',{waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());
  await page.waitForFunction(()=>window.KampTrailRoutes&&window.KampTrailData&&window.DataQuality);
  const out=await page.evaluate(async()=>{
    await KampTrailData.ensureDestinations();
    const ledger=await (await fetch('data/campsites/destinations.json')).json();
    const sites=new Map((await (await fetch('data/campsites/search-index.json')).json()).sites.map(s=>[s.id,s]));
    const f=(id,lng,lat)=>({properties:{id,name:id},geometry:{coordinates:[lng,lat]}});
    const A=f('qa:a',-105,40),B=f('qa:b',-104,41),rows=[];
    for(const id of Object.keys(ledger.entries)){
      const s=sites.get(id);if(!s){rows.push({id,missing:true});continue;}
      const X=f(id,s.lng,s.lat),r={id,state:ledger.entries[id].state};
      const refused=async fn=>{try{await fn();return false;}catch{return true;}};
      r.origin=await refused(()=>KampTrailRoutes.calculate([X.geometry.coordinates,B.geometry.coordinates],{places:[X,B]}));
      r.middle=await refused(()=>KampTrailRoutes.calculate([A.geometry.coordinates,X.geometry.coordinates,B.geometry.coordinates],{places:[A,X,B]}));
      r.destination=await refused(()=>KampTrailRoutes.calculate([A.geometry.coordinates,X.geometry.coordinates],{places:[A,X]}));
      r.table_origin=await refused(()=>KampTrailRoutes.driveTimes(X,[B]));
      r.table_destination=(await KampTrailRoutes.driveTimes(A,[X])).results[0].status;
      rows.push(r);
    }
    return {generation:ledger.generation,count:Object.keys(ledger.entries).length,rows};
  });
  expect(out.rows.filter(r=>r.missing)).toEqual([]);
  for(const r of out.rows)expect([r.id,r.origin,r.middle,r.destination,r.table_origin,r.table_destination]).toEqual([r.id,true,true,true,true,'withheld']);
  expect(out.count).toBe(59);
  for(const id of ['osm:node:3608364006','osm:node:4225912097','ridb:247316','usfs:10982','usfs:20610','osm:node:2330847223','osm:way:227076661'])expect(out.rows.find(r=>r.id===id)).toBeTruthy();
  expect(requests).toEqual([]);
});

// A route and a drive time calculated before a place was restricted are never shown or reused, online or offline,
// once the ledger generation changes.
test('cached routes and drive times to a newly restricted place are withheld after the ledger generation changes, offline too',async({page,context})=>{
  const X={properties:{id:'qa:later',name:'Later restricted'},geometry:{coordinates:[-104.6,40.4]}},A={properties:{id:'qa:a',name:'A'},geometry:{coordinates:[-105,40]}};
  const requests=[];let gen=ledger();
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  await context.route('**/data/campsites/destinations.json',r=>r.fulfill({json:gen}));
  await context.route('**/api/route.php',r=>{requests.push('route');const points=r.request().postDataJSON().points;return r.fulfill({json:{ok:true,route:{...route(points),waypoint_gaps_m:points.map(()=>5)}}});});
  await context.route('**/api/drive-times.php',r=>{requests.push('table');return r.fulfill({json:{ok:true,origin_gap_m:5,calculated_at:new Date().toISOString(),results:[{duration:900,distance:9000,destination_gap_m:5}]}});});
  await page.goto('/',{waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());
  await page.waitForFunction(()=>window.KampTrailRoutes&&window.KampTrailData);
  const first=await page.evaluate(async([A,X])=>{await KampTrailData.ensureDestinations();
    const route=await KampTrailRoutes.calculate([A.geometry.coordinates,X.geometry.coordinates],{places:[A,X]});
    const table=(await KampTrailRoutes.driveTimes(A,[X])).results[0];
    return {route:route.duration,table:table.status};},[A,X]);
  expect(first).toEqual({route:7200,table:'ok'});
  expect(requests).toEqual(['route','table']);
  // The reviewed list changes: this place is now restricted. Then the device goes offline.
  gen={version:1,generation:'fedcba9876543210',entries:{'qa:later':{state:'disputed',reason:'Location under review: test.',source:'test',verified_by:'Codex',verified_at:'2026-12-17'}}};
  await page.evaluate(()=>KampTrailData.ensureDestinations(true));
  await context.setOffline(true);await page.waitForFunction(()=>navigator.onLine===false);
  const after=await page.evaluate(async([A,X])=>{
    let route;try{await KampTrailRoutes.calculate([A.geometry.coordinates,X.geometry.coordinates],{places:[A,X]});route='shown';}catch{route='refused';}
    const table=(await KampTrailRoutes.driveTimes(A,[X])).results[0];
    return {generation:DataQuality.destinationGeneration(),route,table:table.status,duration:table.duration};},[A,X]);
  expect(after).toEqual({generation:'fedcba9876543210',route:'refused',table:'withheld',duration:null});
  expect(requests).toEqual(['route','table']);
});
