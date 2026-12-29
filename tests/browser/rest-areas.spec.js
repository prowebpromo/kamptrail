const {bindCampsiteFixture}=require('./helpers/campsite-fixture');
const {test,expect}=require('@playwright/test');
const AxeBuilder=require('@axe-core/playwright').default;
const source=require('../fixtures/rest-area-sources.json').TX;
const statePolicies=require('../../data/rest-areas/state-policies.json');
const montana=require('../fixtures/rest-area-sources.json').MT;
const indiana=require('../fixtures/rest-area-sources.json').IN;
test.use({serviceWorkers:'block'});
const row={...source.records[0],name:'Test rest area <img src=x>',coordinates:[-97.5623,30.9001]},data={...source,records:[row]};
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
async function setup(page,context,{mobile=false,broken=false,policyBroken=false,regions=['TX']}={}){
  if(mobile)await page.setViewportSize({width:390,height:844});const calls=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  const json=(r,d)=>r.fulfill({contentType:'application/json',body:JSON.stringify(d)});
  await page.route('**/data/rest-areas/TX.json',r=>{calls.push(r.request().url());return broken?r.fulfill({status:503,body:'unavailable'}):json(r,data);});
  await page.route('**/data/rest-areas/index.json',r=>json(r,{version:1,regions:regions.map(region=>({region,file:region+'.json',records:1}))}));
  await page.route('**/data/rest-areas/MT.json',r=>json(r,{...montana,records:[{...montana.records[0],coordinates:[-110.8961,47.3498]}]}));
  await page.route('**/data/rest-areas/IN.json',r=>json(r,{...indiana,records:[indiana.records.find(x=>x.id===statePolicies.exceptions[0].facility_id)]}));
  await page.route('**/data/rest-areas/state-policies.json',r=>policyBroken?r.fulfill({status:503,body:'unavailable'}):json(r,statePolicies));
  const camp={type:'Feature',geometry:{type:'Point',coordinates:[-97.56,30.90]},properties:{id:'camp:rest-test',name:'Nearby test campground',schema_version:3,type:'established',source:'US Forest Service',amenities:[],rig_friendly:[]}};
  await page.route('**/data/campsites/index.json',r=>json(r,{states:[{state:'TX',count:1}],total_sites:1}));
  await page.route('**/data/campsites/agency/index.json',r=>json(r,{version:1,states:[]}));
  await page.route('**/data/campsites/ridb-sites.json',r=>json(r,{version:1,facilities:{}}));
  await page.route('**/data/campsites/*_merged.geojson',r=>json(r,{type:'FeatureCollection',features:[camp]}));
  await bindCampsiteFixture(page,{states:['TX'],features:[camp]});
  await page.route('**/api/permissions.php*',r=>{const d=r.request().postDataJSON();return json(r,{ok:true,official:{status:'unknown',activity:d.activity,summary:'No current official permission evidence is recorded.',as_of:'2026-10-30T00:00:00Z',evidence:[]},reports_available:false,count:0,reports:[],next_before:null});});
  await page.addInitScript(()=>localStorage.setItem('kt_last_position',JSON.stringify({lat:30.9001,lng:-97.5623,zoom:10})));
  await page.goto('/');await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.waitForFunction(()=>window.KampTrailRestAreas&&window.map);
  return{calls,errors};
}
async function show(page,{keyboard=false,touch=false}={}){
 await page.locator('#map').scrollIntoViewIfNeeded();
 const checkbox=page.getByLabel('Official rest areas',{exact:true});
 const opener=page.getByRole('button',{name:'Map layers',exact:true});
 if(keyboard)await opener.press('Enter');
 else if(touch)await opener.tap();
 else await page.locator('.leaflet-control-layers').hover();
 await expect(page.locator('.leaflet-control-layers')).toHaveClass(/leaflet-control-layers-expanded/);
 // Leaflet suppresses clicks for one task while expanding the menu.
 await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));
 if(keyboard){await checkbox.focus();await checkbox.press('Space');}
 else if(touch)await checkbox.tap();
 else await checkbox.check();
 await expect(checkbox).toBeChecked();
 if(touch){
   // Tap open map, well away from the corner buttons: touch snaps to a nearby button.
   const size=await page.locator('#map').boundingBox();await page.locator('#map').tap({position:{x:8,y:size.height*0.6}});
   await expect(opener).toHaveAttribute('aria-expanded','false');
 }
}
async function popup(page){await page.locator('#map').click({position:{x:2,y:40}});await page.evaluate(()=>map.eachLayer(l=>{if(l.ktRestAreaId)l.openPopup();}));return page.locator('.kt-rest-popup');}
test('rest areas load only when requested, retain provenance, and never turn 24h parking into permission',async({page,context})=>{
  const {calls,errors}=await setup(page,context);expect(calls).toEqual([]);await show(page);await expect(page.locator('.kt-rest-control')).toContainText('1 official rest-area location');
  const p=await popup(page);await expect(p).toContainText('Test rest area <img src=x>');await expect(p.locator('img')).toHaveCount(0);await expect(p).toContainText('does not establish permission to sleep overnight');await expect(p).toContainText(source.source.retrieved_at);
  await expect(p.getByRole('link',{name:'TxDOT place source',exact:true})).toHaveAttribute('href',row.source_url);
  await expect(p).toContainText('State policy checked 2026-10-30');await expect(p).toContainText('overnight parking Unknown');await expect(p.getByRole('link',{name:'State policy source 1',exact:true})).toHaveAttribute('href',statePolicies.policies[0].sources[0].url);
  await p.getByRole('button',{name:'Overnight permission',exact:true}).click();const dialog=page.getByRole('dialog',{name:'Overnight permission',exact:true});await expect(dialog).toContainText('permission unknown');await expect(dialog).toContainText('Published reports are unavailable');await dialog.getByRole('button',{name:'Close',exact:true}).click();
  await p.getByRole('button',{name:'Save rest-area stop',exact:true}).click();const saved=await page.evaluate(()=>KampTrailTrip.getStops());expect(saved[0].feature.properties.type).toBe('spot');expect(saved[0].feature.properties.id).toBe('spot:30.90010,-97.56230');expect(saved[0].feature.properties.rest_area_evidence).toContain('overnight parking Unknown');expect(errors).toEqual([]);
});
test('mobile controls and popup are accessible, and an outside viewport reports missing coverage',async({page,context})=>{
  const {errors}=await setup(page,context,{mobile:true});await show(page,{keyboard:true});const c=page.locator('.kt-rest-control');await expect(c).toContainText('1 official rest-area location');expect(await c.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
  expect((await new AxeBuilder({page}).include('.kt-rest-control').analyze()).violations).toEqual([]);const p=await popup(page);await expect(p).toBeVisible();expect((await new AxeBuilder({page}).include('.kt-rest-popup').analyze()).violations).toEqual([]);
  await expect(c).toBeHidden();await expect(page.getByRole('button',{name:'Map layers',exact:true})).toBeHidden();await expect(page.locator('.kt-off-toggle')).toBeHidden();
  try{await page.getByRole('button',{name:'Close popup',exact:true}).click({timeout:5000});}catch(error){console.log('Mobile rest-area layout',await page.evaluate(()=>['#map','.leaflet-popup','.leaflet-popup-close-button','.kt-off-toggle','.kt-rest-control'].map(selector=>{const element=document.querySelector(selector),r=element?.getBoundingClientRect();return{selector,box:r?{x:r.x,y:r.y,width:r.width,height:r.height}:null,display:element?getComputedStyle(element).display:null};})));throw error;}
  await expect(c).toBeVisible();await expect(page.getByRole('button',{name:'Map layers',exact:true})).toBeVisible();await expect(page.locator('.kt-off-toggle')).toBeVisible();await page.evaluate(()=>map.setView([40.75,-111.88],10));await expect(c).toContainText('0 official rest-area locations');await expect(c).toContainText('other states are not covered');expect(errors).toEqual([]);
});
test('source failure and offline views remain unknown and support an explicit retry',async({page,context})=>{
  const {errors}=await setup(page,context,{broken:true});await show(page);const c=page.locator('.kt-rest-control');await expect(c).toContainText('catalogue unavailable');await page.route('**/data/rest-areas/TX.json',r=>r.fulfill({contentType:'application/json',body:JSON.stringify(data)}));await c.getByRole('button',{name:'Retry official rest areas'}).click();await expect(c).toContainText('1 official rest-area location');await context.setOffline(true);await expect(c).toContainText('Offline');await expect(c).toContainText('permission are unknown');expect(errors).toEqual([]);
});
test('state policy failure keeps sourced locations usable with explicit unknown policy',async({page,context})=>{
  const {errors}=await setup(page,context,{policyBroken:true});await show(page);await expect(page.locator('.kt-rest-control')).toContainText('1 official rest-area location');const p=await popup(page);await expect(p).toContainText('State rest-area policy unavailable');await expect(p.getByRole('link',{name:'State policy source 1',exact:true})).toHaveCount(0);expect(errors).toEqual([]);
});

test('a second official region shows its own publisher, scoped policy and saved coordinate identity',async({page,context})=>{
  const {errors}=await setup(page,context,{regions:['TX','MT']});await show(page);await page.evaluate(()=>map.setView([47.3498,-110.8961],10));
  const c=page.locator('.kt-rest-control');await expect(c).toContainText('1 official rest-area location');await expect(c).toContainText('Coverage: Montana, Texas');
  await page.getByTitle(montana.records[0].name,{exact:true}).click();
  const p=page.locator('.kt-rest-popup');
  await expect(p).toHaveAttribute('data-rest-area-id',montana.records[0].id);
  await expect(p).toContainText(montana.records[0].name);await expect(p).toContainText('Montana Department of Transportation location list retrieved');
  await expect(p).toContainText('does not establish permission to park or sleep overnight');await expect(p).toContainText('overnight parking Allowed');await expect(p).toContainText('camping Prohibited');await expect(p).toContainText('Maximum stay: 12 hours');
  await expect(p.getByRole('link',{name:'Montana Department of Transportation place source',exact:true})).toHaveAttribute('href','https://mdt.mt.gov/travinfo/restarea.aspx');
  await p.getByRole('button',{name:'Save rest-area stop',exact:true}).click();const saved=await page.evaluate(()=>KampTrailTrip.getStops());expect(saved[0].feature.properties.id).toBe('spot:47.34980,-110.89610');expect(saved[0].feature.properties.source).toBe('Montana Department of Transportation');
  expect(errors).toEqual([]);
});
test('an INDOT facility page tightens overnight parking with its own dated link',async({page,context})=>{
  const site=indiana.records.find(x=>x.id===statePolicies.exceptions[0].facility_id),e=statePolicies.exceptions[0];
  const {errors}=await setup(page,context,{regions:['TX','IN']});await show(page);await page.evaluate(([lng,lat])=>map.setView([lat,lng],10),site.coordinates);
  // The Texas marker can still be present while the Indiana catalogue loads.
  await page.getByTitle(site.name,{exact:true}).click();
  const p=page.locator('.kt-rest-popup');
  await expect(p).toHaveAttribute('data-rest-area-id',site.id);
  await expect(p).toContainText(site.name);await expect(p).toContainText('overnight parking Prohibited');await expect(p).toContainText('sleeping in a vehicle Unknown');await expect(p).toContainText('camping Unknown');
  await expect(p).toContainText('"Overnight Parking: No"');
  await expect(p.getByRole('link',{name:'Facility page checked '+e.sources[0].retrieved_at.slice(0,10),exact:true})).toHaveAttribute('href',e.sources[0].url);
  await expect(p.getByRole('link',{name:'State policy source 1',exact:true})).toHaveCount(0);await expect(p).toContainText('Statewide overnight rules not reviewed');
  expect(errors).toEqual([]);
});

for(const mobile of [false,true])test.describe(mobile?'mobile':'desktop',()=>{if(mobile)test.use({isMobile:true,hasTouch:true,viewport:{width:390,height:844}});test('a region that misses its own deadline never discards regions that already arrived, and can be retried ('+(mobile?'mobile':'desktop')+')',async({page,context})=>{
  const site=indiana.records.find(x=>x.id===statePolicies.exceptions[0].facility_id),nevada=require('../fixtures/rest-area-sources.json').NV,e=statePolicies.exceptions[0];
  await page.clock.install();
  const {errors}=await setup(page,context,{mobile,regions:['TX','IN','NV','MT']});
  let release,releaseRetry,nvCalls=0,held;const gate=new Promise(r=>{release=r;}),retryGate=new Promise(r=>{releaseRetry=r;}),started=new Promise(r=>{held=r;});
  await page.unroute('**/data/rest-areas/index.json');
  await page.route('**/data/rest-areas/index.json',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({version:1,regions:['IN','NV','MT','TX'].map(region=>({region,file:region+'.json',records:1}))})}));
  await page.route('**/data/rest-areas/NV.json',async r=>{nvCalls++;if(nvCalls===1){held();await gate.catch(()=>{});return r.abort().catch(()=>{});}await retryGate;return r.fulfill({contentType:'application/json',body:JSON.stringify(nevada)});});
  try{
  await show(page,{touch:mobile});await started;
  // Move past the 20 second request deadline while Nevada is still held.
  await page.clock.fastForward(21000);
  const c=page.locator('.kt-rest-control');
  // Straight after the deadline, before any map move can trigger a fresh load.
  await expect(c).toContainText('Unavailable now: Nevada.');await expect(c).not.toContainText('catalogue unavailable');
  // A touch dismissal can start a Leaflet zoom in Texas. Let pending frames
  // and the transition finish before issuing a second camera command.
  await page.clock.runFor(500);
  await expect(page.locator('#map .leaflet-map-pane')).not.toHaveClass(/\bleaflet-zoom-anim\b/);
  await page.evaluate(([lng, lat]) => map.setView([lat, lng], 10, { animate: false }), site.coordinates);
  await page.waitForFunction(id => {
    let found = false;
    map.eachLayer(marker => {
      if (marker.ktRestAreaId === id && marker.getElement()?.isConnected) found = true;
    });
    return found;
  }, site.id);
  await expect(c).toContainText('Unavailable now: Nevada.');await expect(c).toContainText('1 official rest-area location');
  await page.getByTitle(site.name,{exact:true}).click();const p=page.locator('.kt-rest-popup');
  await expect(p).toHaveAttribute('data-rest-area-id',site.id);
  await expect(p).toContainText(site.name);await expect(p).toContainText('overnight parking Prohibited');
  await expect(p.getByRole('link',{name:'Facility page checked '+e.sources[0].retrieved_at.slice(0,10),exact:true})).toHaveAttribute('href',e.sources[0].url);
  await page.getByRole('button',{name:'Close popup',exact:true}).click();
  release();
  await c.getByRole('button',{name:'Retry official rest areas',exact:true}).click();
  await expect.poll(()=>nvCalls).toBe(2);
  // Opening a retained facility remains usable while the missing region retries.
  await page.getByTitle(site.name,{exact:true}).click();await expect(p).toHaveAttribute('data-rest-area-id',site.id);await expect(p).toContainText(site.name);
  await page.locator('.leaflet-popup-close-button').click();
  // This popup-close redraw occurs while the successful retry is definitely pending.
  await page.clock.fastForward(500);releaseRetry();
  await expect(c).not.toContainText('Unavailable now');await expect(c).toContainText('Nevada');
  await page.getByTitle(site.name,{exact:true}).click();await expect(p).toHaveAttribute('data-rest-area-id',site.id);await expect(p).toContainText(site.name);
  expect(errors).toEqual([]);
  }finally{release();releaseRetry();}
});});
test('the rest-area panel hides on request and stays out of the way when nothing is in view',async({page,context})=>{
  const {errors}=await setup(page,context);await show(page);const c=page.locator('.kt-rest-control');
  await expect(c).toContainText('1 official rest-area location');await expect(c.locator('strong')).toBeVisible();
  // Nothing in view and nothing to retry: the panel shrinks to its Show button on its own.
  await page.evaluate(()=>map.setView([40.75,-111.88],10));await expect(c).toContainText('0 official rest-area locations');
  await expect(c.locator('strong')).toBeHidden();await expect(c.getByRole('button',{name:'Show Official rest areas',exact:true})).toBeVisible();
  // Back in view, it opens again because the visitor never chose.
  await page.evaluate(()=>map.setView([30.9001,-97.5623],10));await expect(c).toContainText('1 official rest-area location');await expect(c.locator('strong')).toBeVisible();
  // An explicit Hide wins over the automatic choice and is remembered.
  await c.getByRole('button',{name:'Hide Official rest areas',exact:true}).click();await expect(c.locator('strong')).toBeHidden();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('kt_legends_hidden_v1')).rest)).toBe(true);
  await c.getByRole('button',{name:'Show Official rest areas',exact:true}).click();
  await page.evaluate(()=>map.setView([40.75,-111.88],10));await expect(c).toContainText('0 official rest-area locations');await expect(c.locator('strong')).toBeVisible();
  expect(errors).toEqual([]);
});
const saved=page=>page.evaluate(()=>JSON.parse(localStorage.getItem('kt_legends_hidden_v1')||'{}').rest);
for(const width of [390,1280])test.describe(`rest-area panel at ${width} px`,()=>{
  test.use({viewport:{width,height:844}});
  const hide=c=>c.getByRole('button',{name:'Hide Official rest areas',exact:true}),reopen=c=>c.getByRole('button',{name:'Show Official rest areas',exact:true});
  async function hidden(page,context,options){
    const result=await setup(page,context,options);await show(page,{keyboard:true});const c=page.locator('.kt-rest-control');
    await expect(c).toContainText(options?.broken?'catalogue unavailable':'1 official rest-area location');
    await page.locator('#map').click({position:{x:2,y:40}});await hide(c).click();await expect(reopen(c)).toBeVisible();expect(await saved(page)).toBe(true);
    return{...result,c};
  }
  test('collapsed, it is exactly its button and the map around it takes clicks',async({page,context})=>{
    const {c,errors}=await hidden(page,context);
    const panel=await c.boundingBox(),button=await reopen(c).boundingBox();
    expect(Math.abs(panel.width-button.width)).toBeLessThan(1);expect(Math.abs(panel.height-button.height)).toBeLessThan(1);
    await page.evaluate(()=>{map.off('click');window.mapClicks=0;map.on('click',()=>window.mapClicks++);});
    await page.mouse.click(button.x-8,button.y+button.height/2);await expect.poll(()=>page.evaluate(()=>window.mapClicks)).toBe(1);
    await page.mouse.click(button.x+button.width/2,button.y-8);await expect.poll(()=>page.evaluate(()=>window.mapClicks)).toBe(2);
    expect(errors).toEqual([]);
  });
  test('after Hide, zoom, offline and error messages still show and the saved choice returns',async({page,context})=>{
    const {c,errors}=await hidden(page,context),status=c.locator('[role=status]');
    await page.evaluate(()=>map.setZoom(5,{animate:false}));await expect(status).toContainText('Zoom to level 6');await expect(status).toBeVisible();expect(await saved(page)).toBe(true);
    await page.evaluate(()=>map.setZoom(10,{animate:false}));await expect(reopen(c)).toBeVisible();await expect(status).toBeHidden();
    await context.setOffline(true);await expect(status).toContainText('Offline: reconnect');await expect(status).toBeVisible();expect(await saved(page)).toBe(true);
    // Hide puts this warning away, and a different warning still opens the panel.
    await hide(c).click();await expect(status).toBeHidden();await expect(reopen(c)).toBeFocused();
    await context.setOffline(false);await expect(status).toContainText('1 official rest-area location');await expect(status).toBeHidden();
    await context.setOffline(true);await expect(status).toBeVisible();
    await context.setOffline(false);await expect(status).toBeHidden();expect(await saved(page)).toBe(true);expect(errors).toEqual([]);
  });
  test('after Hide, a catalogue error shows on the next visit and Retry restores the saved choice',async({page,context})=>{
    const {c,errors}=await hidden(page,context,{broken:true}),status=c.locator('[role=status]');
    await page.reload();await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.waitForFunction(()=>window.KampTrailRestAreas&&window.map);
    // The layer choice is restored on reload, so the panel is already on.
    await expect(status).toContainText('catalogue unavailable');await expect(status).toBeVisible();expect(await saved(page)).toBe(true);
    expect((await new AxeBuilder({page}).include('.kt-rest-control').analyze()).violations).toEqual([]);
    await page.route('**/data/rest-areas/TX.json',r=>r.fulfill({contentType:'application/json',body:JSON.stringify(data)}));
    const retry=c.getByRole('button',{name:'Retry official rest areas',exact:true});await retry.focus();await page.keyboard.press('Enter');
    await expect(status).toContainText('1 official rest-area location');await expect(status).toBeHidden();await expect(reopen(c)).toBeFocused();expect(await saved(page)).toBe(true);expect(errors).toEqual([]);
  });
});
