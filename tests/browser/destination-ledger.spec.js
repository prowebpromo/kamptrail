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
