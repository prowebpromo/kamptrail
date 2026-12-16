// 2.60.2 independent review, round 2: no driving route, detour or whole-trip link may include a
// campsite its own record describes as reached by river or on foot.
const {boundSearchFixture,bindCampsiteFixture}=require('./helpers/campsite-fixture');
const {test,expect}=require('@playwright/test');
test.setTimeout(30000);
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
const stop=(id,lng,lat,extra={})=>({type:'Feature',geometry:{type:'Point',coordinates:[lng,lat]},properties:{id,name:id,type:'dispersed',fee_status:'unknown',...extra}});
const START=stop('Start',-105,40),END=stop('End',-104,41);
// A full record carries BLM's wording. A compact record, or a stop saved from one, carries only the kinds.
const RIVER_FULL=stop('Dolores River Camp 6',-104.6,40.4,{access_restriction:{kinds:['river'],vehicle:'not_by_vehicle',text:'Dolores River Campsites River Access Only',source:'Bureau of Land Management',field:'DESCRIPTION'}});
const RIVER_COMPACT=stop('Dolores River Camp 6',-104.6,40.4,{access_kinds:['river']});
const ROUGH=stop('Rough Road Camp',-104.6,40.4,{access_kinds:['four_wheel_drive']});
const HARTMAN=stop('Hartman Dispersed Campsite 8',-104.6,40.4);
const route=points=>({distance:200000,duration:7200,calculated_at:'2026-12-15T12:00:00Z',geometry:{type:'LineString',coordinates:points},legs:points.slice(1).map(()=>({distance:200000/(points.length-1),duration:7200/(points.length-1)})),leg_ends:points.slice(1).map((_,i)=>i+1)});
const index={version:1,filter_version:1,sites:[
  {id:'blm-site:00000001-0000-4000-8000-000000000000',name:'River only camp',states:['CO'],lng:-104.75,lat:40.25,m:{f:'free',t:'dispersed',x:['river']}},
  {id:'blm-site:00000002-0000-4000-8000-000000000000',name:'High clearance camp',states:['CO'],lng:-104.5,lat:40.5,m:{f:'free',t:'dispersed',x:['four_wheel_drive']}},
  {id:'qa:plain',name:'Plain roadside camp',states:['CO'],lng:-104.25,lat:40.75,m:{f:'free',t:'dispersed'}}]};
async function setup(page,context,stops){
  const calls=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  await context.route('**/api/route.php',r=>{const points=r.request().postDataJSON().points;calls.push(points);return r.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,route:route(points)})});});
  await context.route('**/data/campsites/search-index.json',r=>r.fulfill({contentType:'application/json',body:JSON.stringify(boundSearchFixture(index))}));
  await page.addInitScript(saved=>{if(sessionStorage.getItem('kt_seeded'))return;sessionStorage.setItem('kt_seeded','1');localStorage.setItem('kt_last_position',JSON.stringify({lat:39,lng:-98,zoom:4}));
    localStorage.setItem('kt_trip',JSON.stringify(saved.map(feature=>({id:feature.properties.id,feature,note:'',arrive:'',depart:''}))));},stops);
  await page.goto('/',{waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());
  await page.waitForFunction(n=>window.KampTrailRoutes&&window.KampTrailData&&window.KampTrailTrip?.getStops().length===n,stops.length);
  return {calls,errors};
}
const openStops=page=>page.getByRole('button',{name:/^Saved stops \(\d+\)$/}).click();
const BLOCKED='No driving route was made. BLM describes arrival by river or on foot at: Dolores River Camp 6. Your saved stops are unchanged. For a driving route, use a road-access point you have verified, such as a boat launch or trailhead, in place of that stop.';

for(const size of [{width:1280,height:937},{width:390,height:844}])for(const [label,river] of [['full record',RIVER_FULL],['compact record',RIVER_COMPACT]]){
  test(`whole-trip directions and the road route are refused for a river-access stop (${label}, ${size.width}x${size.height})`,async({page,context})=>{
    await page.setViewportSize(size);
    const s=await setup(page,context,[START,river,END]);
    await openStops(page);
    // The reason is on screen before anything is pressed.
    await expect(page.locator('#kt-trip-route-status')).toHaveText(BLOCKED);
    // Whole trip: the stop is named, a road-access point is suggested, and no Google Maps driving link exists.
    await page.getByRole('button',{name:'Directions for the whole trip',exact:true}).click();
    const legs=page.locator('#kt-trip-legs');
    await expect(legs).toBeVisible();await expect(legs).toHaveText(BLOCKED);
    await expect(legs.locator('a')).toHaveCount(0);
    expect(await page.locator('#kt-trip-drawer a[href*="maps/dir/"]').evaluateAll(links=>links.map(a=>decodeURIComponent(a.href)).filter(href=>href.includes('40.4,-104.6')||href.includes('waypoints')))).toEqual([]);
    // Road route: nothing is sent to the router.
    await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
    await expect(page.locator('#kt-trip-route-status')).toHaveText(BLOCKED);
    await page.waitForTimeout(600);
    expect(s.calls).toEqual([]);
    await expect(page.locator('#kt-trip-summary')).not.toContainText('driving');
    await expect(page.locator('path.kt-road-route')).toHaveCount(0);
    // The saved campsite is still there, with a map point link and no driving link of its own.
    expect(await page.evaluate(()=>KampTrailTrip.getStops().map(x=>x.id))).toEqual(['Start','Dolores River Camp 6','End']);
    const own=page.locator('.kt-saved-stop').nth(1).locator('.kt-saved-actions a');
    await expect(own).toHaveText('Map point (no driving route)');
    expect(await own.getAttribute('href')).toBe('https://www.google.com/maps/search/?api=1&query=40.4,-104.6');
    // Removing it with the stop's own Remove button, the visitor's choice, restores routing for the rest.
    await page.getByRole('button',{name:'Remove Dolores River Camp 6',exact:true}).click();
    expect(await page.evaluate(()=>KampTrailTrip.getStops().map(x=>x.id))).toEqual(['Start','End']);
    await expect(page.locator('#kt-trip-route-status')).toHaveText('Calculate a road route to draw roads and search along the trip.');
    await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
    await expect(page.locator('#kt-trip-summary')).toContainText('2 hr 0 min driving');
    expect(s.calls).toEqual([[[-105,40],[-104,41]]]);
    await expect(page.locator('path.kt-road-route')).toHaveCount(1);
    await page.getByRole('button',{name:'Directions for the whole trip',exact:true}).click();
    await expect(page.locator('#kt-trip-legs a')).toHaveCount(1);
    expect(s.errors).toEqual([]);
  });
}

for(const [label,middle] of [['an ordinary campsite',HARTMAN],['a campsite where BLM names four-wheel drive',ROUGH]]){
  test(`${label} still gets a road route and whole-trip directions`,async({page,context})=>{
    const s=await setup(page,context,[START,middle,END]);
    await openStops(page);
    await expect(page.locator('#kt-trip-route-status')).toHaveText('Calculate a road route to draw roads and search along the trip.');
    await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
    await expect(page.locator('#kt-trip-summary')).toContainText('2 hr 0 min driving');
    expect(s.calls).toEqual([[[-105,40],[-104.6,40.4],[-104,41]]]);
    await page.getByRole('button',{name:'Directions for the whole trip',exact:true}).click();
    const link=page.locator('#kt-trip-legs a');
    await expect(link).toHaveCount(1);
    expect(decodeURIComponent(await link.getAttribute('href'))).toContain('40.4,-104.6');
    await expect(page.locator('#kt-trip-legs')).not.toContainText('No driving route was made');
    const own=page.locator('.kt-saved-stop').nth(1).locator('.kt-saved-actions a');
    await expect(own).toHaveText(middle===ROUGH?'Directions (BLM names 4WD)':'Directions');
    expect(await own.getAttribute('href')).toBe('https://www.google.com/maps/dir/?api=1&destination=40.4,-104.6');
    expect(s.errors).toEqual([]);
  });
}

test('a saved road route is not restored offline once a stop is known to be reached by river',async({page,context})=>{
  // First visit: nothing marks the stop, so the route is calculated and cached.
  const s=await setup(page,context,[START,HARTMAN,END]);
  await openStops(page);
  await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
  await expect(page.locator('#kt-trip-summary')).toContainText('2 hr 0 min driving');
  await page.waitForFunction(async()=>(await caches.keys()).some(k=>k.endsWith(':routes-v1')));
  expect(s.calls).toHaveLength(1);
  // An ordinary trip does restore from the cache with no connection.
  await page.reload({waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.waitForFunction(()=>window.KampTrailRoutes&&window.KampTrailTrip?.getStops().length===3);
  await context.setOffline(true);
  await openStops(page);
  await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
  await expect(page.locator('#kt-trip-summary')).toContainText('2 hr 0 min driving');
  await expect(page.locator('#kt-trip-route-status')).toContainText('Saved');
  expect(s.calls).toHaveLength(1);
  // The same coordinates, now with the access kinds its record carries: the cached route is not used.
  await context.setOffline(false);
  await page.evaluate(river=>{const saved=JSON.parse(localStorage.getItem('kt_trip'));saved[1]={...saved[1],id:river.properties.id,feature:river};localStorage.setItem('kt_trip',JSON.stringify(saved));},RIVER_COMPACT);
  await page.reload({waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.waitForFunction(()=>window.KampTrailRoutes&&window.KampTrailTrip?.getStops().length===3);
  await context.setOffline(true);
  await openStops(page);
  await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
  await expect(page.locator('#kt-trip-route-status')).toHaveText(BLOCKED);
  await expect(page.locator('#kt-trip-summary')).not.toContainText('driving');
  await expect(page.locator('path.kt-road-route')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Find campsites along route',exact:true})).toBeDisabled();
  await expect(page.getByRole('button',{name:'View road route',exact:true})).toBeDisabled();
  expect(s.calls).toHaveLength(1);
});

test('route discovery offers no driving detour through a river-access campsite, keeps it addable, and then refuses the route',async({page,context})=>{
  const s=await setup(page,context,[START,END]);
  await openStops(page);
  await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
  await expect(page.locator('#kt-trip-summary')).toContainText('2 hr 0 min driving');
  await page.getByRole('button',{name:'Find campsites along route',exact:true}).click();
  await expect(page.locator('#kt-route-discovery')).toBeVisible();
  const card=name=>page.locator('.kt-route-result').filter({hasText:name});
  await expect(page.locator('.kt-route-result')).toHaveCount(3);
  // River only: no detour control, so its coordinates cannot be sent.
  await expect(card('River only camp').getByRole('button',{name:'Estimate driving detour'})).toHaveCount(0);
  await expect(card('River only camp')).toContainText('BLM describes arrival by river or on foot. No driving detour is offered.');
  // Four-wheel drive and ordinary sites keep the detour.
  await expect(card('High clearance camp').getByRole('button',{name:'Estimate driving detour'})).toHaveCount(1);
  await expect(card('High clearance camp')).toContainText('BLM names four-wheel drive for this site.');
  await card('Plain roadside camp').getByRole('button',{name:'Estimate driving detour'}).click();
  await expect(card('Plain roadside camp')).toContainText('Estimated added car driving');
  expect(s.calls).toHaveLength(2);
  expect(s.calls.flat().some(point=>point[1]===40.25)).toBe(false);
  // It can still be saved as a stop. The route is then refused, and the stop stays.
  await card('River only camp').getByRole('button',{name:/^Add after stop/}).click();
  await expect(page.locator('#kt-trip-drawer')).toBeVisible();
  expect(await page.evaluate(()=>KampTrailTrip.getStops().length)).toBe(3);
  await page.getByRole('button',{name:'Calculate road route',exact:true}).click();
  await expect(page.locator('#kt-trip-route-status')).toContainText('No driving route was made. BLM describes arrival by river or on foot at: River only camp.');
  await page.getByRole('button',{name:'Directions for the whole trip',exact:true}).click();
  await expect(page.locator('#kt-trip-legs a')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(s.calls).toHaveLength(2);
  expect(s.calls.flat().some(point=>point[1]===40.25)).toBe(false);
  expect(await page.evaluate(()=>KampTrailTrip.getStops().length)).toBe(3);
  expect(s.errors).toEqual([]);
});

// Round 3: a restriction that arrives later changes neither the stop's id nor its coordinates.
const CAMP_ID='blm-site:0000000a-0000-4000-8000-000000000000',NO_FEE='Campsite - Primitive - Non Reservable - No Fee';
// The stop as an older copy saved it, before the record carried BLM's access wording.
const OLDER_COPY={type:'Feature',geometry:{type:'Point',coordinates:[-104.6,40.4]},properties:{id:CAMP_ID,name:'Dolores River Camp 6',type:'dispersed',fee_status:'free'}};
// The record the data loader delivers afterwards, at the same point.
const CURRENT_RECORD={type:'Feature',geometry:{type:'Point',coordinates:[-104.6,40.4]},properties:{id:CAMP_ID,name:'Dolores River Camp 6',type:'dispersed',type_evidence:{kind:'structured_classification',field:'FET_SUBTYPE',value:NO_FEE},
  source:'Bureau of Land Management',sources:['Bureau of Land Management'],source_url:'https://www.blm.gov/camping',camping_activity:'BLM primitive campsite',fee_status:'free',cost:0,fee_text:NO_FEE,fee_source:'Bureau of Land Management',
  fee_source_field:'FET_SUBTYPE',fee_checked:'2026-12-15',schema_version:3,amenities:[],rig_friendly:[],state:'CO',source_description:'Dolores River Campsites River Access Only'}};
const SIZES=[{width:1280,height:937,touch:false},{width:390,height:844,touch:true}];
const PLAIN={id:'osm:node:71',name:'Plain roadside camp',legacy_ids:[],states:['CO'],lng:-104.8,lat:40.2,m:{f:'free',t:'dispersed'}};
// A trip saved from the older copy, with the current record held back until the test releases it.
// `router` holds each routing answer until the test settles it, so an answer can arrive after the restriction.
async function delayed(page,context,size,{holdRouter=false}={}){
  await page.setViewportSize({width:size.width,height:size.height});
  const calls=[],errors=[],pending=[];page.on('pageerror',e=>errors.push(e.message));
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  const state={hold:holdRouter};
  await context.route('**/api/route.php',async r=>{const points=r.request().postDataJSON().points;calls.push(points);
    const answer=status=>status===200?r.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,route:route(points)})}):r.fulfill({status,contentType:'application/json',body:JSON.stringify({message:'Road routing is temporarily unavailable.'})});
    if(state.hold)pending.push(answer);else await answer(200);});
  const search={version:1,filter_version:1,sites:[PLAIN,{id:CAMP_ID,name:'Dolores River Camp 6',legacy_ids:[],states:['CO'],lng:-104.6,lat:40.4,m:{f:'free',t:'dispersed',x:['river']}}]};
  await bindCampsiteFixture(page,{states:['CO'],features:[CURRENT_RECORD],search});
  let releaseState;const held=new Promise(resolve=>{releaseState=resolve;});
  await page.route('**/data/campsites/*_merged.geojson',async r=>{await held;await r.fulfill({contentType:'application/json',body:JSON.stringify({type:'FeatureCollection',features:[CURRENT_RECORD]})});});
  await page.addInitScript(saved=>{if(sessionStorage.getItem('kt_seeded'))return;sessionStorage.setItem('kt_seeded','1');localStorage.setItem('kt_last_position',JSON.stringify({lat:30,lng:-90,zoom:4}));
    localStorage.setItem('kt_trip',JSON.stringify(saved.map(feature=>({id:feature.properties.id,feature,note:'',arrive:'',depart:''}))));},[START,OLDER_COPY,END]);
  await page.goto('/',{waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());
  await page.waitForFunction(()=>window.KampTrailRoutes&&window.KampTrailData&&window.KampTrailTrip?.getStops().length===3);
  // The older copy has no access wording, so the trip starts as an ordinary one.
  expect(await page.evaluate(id=>[KampTrailData.getCampsiteById(id)==null,DataQuality.drivable(KampTrailTrip.getStops()[1].feature.properties)],CAMP_ID)).toEqual([true,true]);
  const shape=()=>page.evaluate(()=>({revision:KampTrailTrip.getRevision(),ids:KampTrailTrip.getStops().map(x=>x.id),points:KampTrailTrip.getStops().map(x=>x.feature.geometry.coordinates.join(','))}));
  // The current record loads: same id, same point, now with BLM's access wording. The named warning follows.
  const restrict=async()=>{const before=await shape();page.evaluate(()=>KampTrailData.loadStates(['CO'])).catch(()=>{});releaseState();
    await page.waitForFunction(id=>KampTrailData.getCampsiteById(id)&&!DataQuality.drivable(KampTrailTrip.getStops()[1].feature.properties),CAMP_ID);
    await expect(page.locator('#kt-trip-route-status')).toHaveText(BLOCKED);
    const after=await shape();expect([after.ids,after.points]).toEqual([before.ids,before.points]);expect(after.revision).toBeGreaterThan(before.revision);};
  // Hold the saved-route lookup, as Codex's recipe does, so the restriction can arrive while a calculation waits on it.
  const holdCache=()=>page.evaluate(()=>{const original=Cache.prototype.match;const wait=new Promise(resolve=>{window.releaseRouteCache=resolve;});window.waitingForRouteCache=false;
    Cache.prototype.match=async function(...args){const result=await original.apply(this,args);if(String(args[0]).includes('__saved_road_route__')){window.waitingForRouteCache=true;await wait;}return result;};});
  const savedRoutes=()=>page.evaluate(async()=>{const out=[];for(const name of await caches.keys())if(name.endsWith(':routes-v1'))for(const request of await (await caches.open(name)).keys())out.push(decodeURIComponent(request.url.split('points=')[1]));return out;});
  const calculate=()=>page.getByRole('button',{name:'Calculate road route',exact:true}).click();
  const act=locator=>size.touch?locator.tap():locator.click();
  return {calls,errors,pending,state,restrict,holdCache,savedRoutes,calculate,act};
}
const TRIP=[[-105,40],[-104.6,40.4],[-104,41]];
const settled=page=>page.waitForFunction(()=>!document.querySelector('#kt-trip-drive').disabled);
async function stillBlocked(page,t){
  await expect(page.locator('#kt-trip-route-status')).toHaveText(BLOCKED);
  await expect(page.locator('#kt-trip-summary')).not.toContainText('driving');
  await expect(page.locator('path.kt-road-route')).toHaveCount(0);
  for(const name of ['View road route','Find campsites along route'])await expect(page.getByRole('button',{name,exact:true})).toBeDisabled();
  expect(await page.evaluate(()=>KampTrailTrip.getStops().map(x=>x.id))).toEqual(['Start','blm-site:0000000a-0000-4000-8000-000000000000','End']);
  expect(t.errors).toEqual([]);
}
async function recovers(page,t,sent){
  // The visitor removes the restricted stop with its own Remove button. Routing works again for the rest.
  await page.getByRole('button',{name:'Remove Dolores River Camp 6',exact:true}).click();
  await t.calculate();
  await expect(page.locator('#kt-trip-summary')).toContainText('2 hr 0 min driving');
  await expect(page.locator('path.kt-road-route')).toHaveCount(1);
  expect(t.calls).toEqual([...sent,[[-105,40],[-104,41]]]);
}

for(const size of SIZES){
  const at=`${size.width}x${size.height}`;
  test.describe(at,()=>{
    test.use({hasTouch:size.touch});

    test('a restriction that arrives later ends the old road route and its discovery, with no further routing request',async({page,context})=>{
      const t=await delayed(page,context,size);
      await openStops(page);await t.calculate();
      await expect(page.locator('#kt-trip-summary')).toContainText('2 hr 0 min driving');
      await expect(page.locator('path.kt-road-route')).toHaveCount(1);
      expect(t.calls).toEqual([TRIP]);
      await page.getByRole('button',{name:'Find campsites along route',exact:true}).click();
      await expect(page.locator('#kt-route-discovery')).toBeVisible();
      await expect(page.locator('.kt-route-result').filter({hasText:'Plain roadside camp'}).getByRole('button',{name:'Estimate driving detour'})).toHaveCount(1);
      await t.restrict();
      await expect(page.locator('path.kt-road-route')).toHaveCount(0);
      const discovery=page.locator('#kt-route-discovery'),WITHDRAWN='Your stops changed. Calculate the new route before using these results.';
      await expect(discovery).toContainText(WITHDRAWN);
      await expect(page.locator('.kt-route-result')).toHaveCount(0);
      // Round 4: nothing brings the withdrawn results back while this view is open.
      await discovery.getByLabel('Search distance on each side of route').locator('visible=true').first().selectOption('10');
      await discovery.getByLabel('Sort route results').locator('visible=true').first().selectOption('distance');
      await discovery.getByLabel('Filter campsite names').locator('visible=true').first().fill('Plain');
      await page.evaluate(()=>{for(const name of ['kamptrail:forecastupdated','kamptrail:discoveryupdated','kamptrail:tripchanged'])window.dispatchEvent(new Event(name));});
      await page.waitForTimeout(700);
      await expect(page.locator('.kt-route-result')).toHaveCount(0);
      await expect(page.getByRole('button',{name:'Estimate driving detour'})).toHaveCount(0);
      await expect(page.getByRole('button',{name:'Show more campsites'})).toBeHidden();
      await expect(discovery).toContainText(WITHDRAWN);
      await discovery.getByRole('button',{name:'Close',exact:true}).click();
      await openStops(page).catch(()=>{});
      await expect(page.locator('#kt-trip-drawer')).toBeVisible();
      await t.calculate();
      await page.getByRole('button',{name:'Directions for the whole trip',exact:true}).click();
      await expect(page.locator('#kt-trip-legs a')).toHaveCount(0);
      await page.waitForTimeout(500);
      expect(t.calls).toEqual([TRIP]);
      await stillBlocked(page,t);
      await recovers(page,t,[TRIP]);
      // After recalculating, discovery opens normally again.
      await page.getByRole('button',{name:'Find campsites along route',exact:true}).click();
      await expect(page.locator('.kt-route-result').filter({hasText:'Plain roadside camp'}).getByRole('button',{name:'Estimate driving detour'})).toHaveCount(1);
    });

    test('a road route whose saved-route lookup finishes after the restriction sends nothing to the router',async({page,context})=>{
      const t=await delayed(page,context,size);
      await openStops(page);await t.holdCache();
      await t.calculate();
      await page.waitForFunction(()=>window.waitingForRouteCache===true);
      expect(t.calls).toEqual([]);
      await t.restrict();
      await page.evaluate(()=>window.releaseRouteCache());
      await settled(page);await page.waitForTimeout(500);
      expect(t.calls).toEqual([]);
      expect(await t.savedRoutes()).toEqual([]);
      await stillBlocked(page,t);
      await recovers(page,t,[]);
    });

    test('a detour whose saved-route lookup finishes after the restriction sends nothing to the router',async({page,context})=>{
      const t=await delayed(page,context,size);
      await openStops(page);await t.calculate();
      await expect(page.locator('#kt-trip-summary')).toContainText('2 hr 0 min driving');
      await page.getByRole('button',{name:'Find campsites along route',exact:true}).click();
      const card=page.locator('.kt-route-result').filter({hasText:'Plain roadside camp'});
      await expect(card).toHaveCount(1);
      await t.holdCache();
      await t.act(card.getByRole('button',{name:'Estimate driving detour'}));
      await page.waitForFunction(()=>window.waitingForRouteCache===true);
      expect(t.calls).toEqual([TRIP]);
      await t.restrict();
      await page.evaluate(()=>window.releaseRouteCache());
      await page.waitForTimeout(900);
      // The only request ever sent built the original route. Nothing carried the restricted point after the warning.
      expect(t.calls).toEqual([TRIP]);
      await expect(page.locator('.kt-route-result')).toHaveCount(0);
      await expect(page.locator('#kt-route-discovery')).not.toContainText('Estimated added car driving');
      await expect(page.locator('#kt-route-discovery')).toContainText('Your stops changed. Calculate the new route before using these results.');
      expect((await t.savedRoutes()).filter(key=>key.includes('-104.8,40.2'))).toEqual([]);
      await page.locator('#kt-route-discovery').getByRole('button',{name:'Close',exact:true}).click();
      await openStops(page).catch(()=>{});
      await stillBlocked(page,t);
      await recovers(page,t,[TRIP]);
    });

    for(const [label,status] of [['a valid answer',200],['an HTTP 503 answer',503]]){
      test(`${label} to a request sent before the restriction changes nothing after it`,async({page,context})=>{
        const t=await delayed(page,context,size,{holdRouter:true});
        await openStops(page);await t.calculate();
        await expect.poll(()=>t.pending.length).toBe(1);
        expect(t.calls).toEqual([TRIP]);
        await t.restrict();
        // The router answers only now.
        t.state.hold=false;await t.pending[0](status);
        await settled(page);await page.waitForTimeout(500);
        // The named warning stays. No route is drawn, none is saved, and the router's error does not replace the warning.
        await stillBlocked(page,t);
        await expect(page.locator('#kt-trip-route-status')).not.toContainText('temporarily unavailable');
        expect(await t.savedRoutes()).toEqual([]);
        expect(t.calls).toEqual([TRIP]);
        await recovers(page,t,[TRIP]);
      });
    }

    test('an ordinary edit keeps discovery results visible and refuses each stale action',async({page,context})=>{
      const t=await delayed(page,context,size);
      await openStops(page);await t.calculate();
      await expect(page.locator('#kt-trip-summary')).toContainText('2 hr 0 min driving');
      await page.getByRole('button',{name:'Find campsites along route',exact:true}).click();
      const discovery=page.locator('#kt-route-discovery'),card=page.locator('.kt-route-result').filter({hasText:'Plain roadside camp'});
      await expect(card).toHaveCount(1);
      await page.evaluate(()=>KampTrailTrip.addStop('Changed',{type:'Feature',geometry:{type:'Point',coordinates:[-103,42]},properties:{id:'Changed',name:'Changed'}}));
      await page.locator('#kt-trip-close').click();
      // Results stay, also through a corridor change and a forecast update.
      await expect(card).toHaveCount(1);
      await discovery.getByLabel('Search distance on each side of route').locator('visible=true').first().selectOption('10');
      await page.evaluate(()=>window.dispatchEvent(new Event('kamptrail:forecastupdated')));
      await expect(card).toHaveCount(1);
      await expect(discovery).not.toContainText('Calculate the new route before using these results.');
      await t.act(card.getByRole('button',{name:'Estimate driving detour'}));
      await expect(card).toContainText('Your stops changed. Calculate the new route first.');
      await page.waitForTimeout(400);
      expect(t.calls).toEqual([TRIP]);
      expect(t.errors).toEqual([]);
    });
  });
}
