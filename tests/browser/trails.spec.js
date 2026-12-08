const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),path=require('node:path');
const {bindCampsiteFixture}=require('./helpers/campsite-fixture');
test.use({serviceWorkers:'block'});
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
const FIX=path.join(__dirname,'../fixtures/trails');
const cases=['upper-pines','wildwood','sand-flats-group'].map(key=>({key,meta:JSON.parse(fs.readFileSync(path.join(FIX,key+'-meta.json'))),data:JSON.parse(fs.readFileSync(path.join(FIX,key+'.geojson')))}));
// Campground fixture geometry and properties are the repository's actual source records.
const stateFiles=new Map();
function campground(c){
  const state=c.meta.campground.states[0];if(!stateFiles.has(state))stateFiles.set(state,JSON.parse(fs.readFileSync(path.join(__dirname,'../../data/campsites',state+'_merged.geojson'))));
  const feature=stateFiles.get(state).features.find(f=>f.properties.id===c.meta.campground.id);if(!feature)throw Error('Actual campground source record missing: '+c.key);return feature;
}
const camps=cases.map(campground);
async function setup(page,context,{key='wildwood',mode='normal',saved=true,launchPath='/',additional=[]}={}){
  const selected=cases.find(c=>c.key===key),calls=[],errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  await page.route('https://partnerships.nationalmap.gov/**',async route=>{
    const url=new URL(route.request().url());calls.push(url.toString());
    if(mode==='error')return route.fulfill({status:503,body:'Unavailable'});
    const lng=Number(url.searchParams.get('geometry').split(',')[0]);const c=cases.reduce((a,b)=>Math.abs(lng-a.meta.campground.lng)<Math.abs(lng-b.meta.campground.lng)?a:b);
    if(url.searchParams.get('returnCountOnly')==='true')return route.fulfill({contentType:'application/json',body:JSON.stringify({count:mode==='empty'?0:mode==='dense'?1001:c.data.features.length})});
    return route.fulfill({contentType:'application/geo+json',body:JSON.stringify(mode==='empty'?{type:'FeatureCollection',features:[]}:c.data)});
  });
  const fixtures = camps.concat(additional.map(campground));
  await bindCampsiteFixture(page,{states:['CA','NH','UT'],features:fixtures});
  await page.route('**/data/campsites/*_merged.geojson',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({type:'FeatureCollection',features:fixtures})}));
  await page.route('**/data/campsites/ridb-sites.json',r=>r.fulfill({contentType:'application/json',body:'{"version":1,"facilities":{}}'}));
  await page.addInitScript(({camp,saved})=>{localStorage.setItem('kt_last_position',JSON.stringify({lat:camp.lat,lng:camp.lng,zoom:12}));if(saved)localStorage.setItem('kt_layers_v1',JSON.stringify({overlays:{'Hiking trails near campground':true}}));},{camp:selected.meta.campground,saved});
  await page.goto(launchPath);await page.evaluate(()=>window.KampTrailMapLoader.start());
  await page.waitForFunction(id=>window.KampTrailTrails&&window.KampTrailData?.getCampsiteById(id),selected.meta.campground.id);
  return {calls,errors,selected};
}
async function enable(page){
  await page.getByRole('button',{name:'Map layers',exact:true}).press('Enter');
  const box=page.getByRole('checkbox',{name:'Hiking trails near campground',exact:true});await expect(box).toBeVisible();await box.press('Space');await expect(page.getByRole('checkbox',{name:'Hiking trails near campground',exact:true,includeHidden:true})).toBeChecked();
  await page.locator('#map').click({position:{x:2,y:40}});
  await expect(page.locator('.leaflet-control-layers')).not.toHaveClass(/leaflet-control-layers-expanded/);
  await expand(page);
}
async function selectCamp(page,c){
  // Open the actual catalogue popup without the unrelated marker-cluster focus fallback timer.
  await page.evaluate(id=>{const site=KampTrailData.getCampsiteById(id),[lng,lat]=site.geometry.coordinates;map.closePopup();map.setView([lat,lng],14,{animate:false});L.popup({maxWidth:300,maxHeight:400}).setLatLng([lat,lng]).setContent(KampTrailData.popupHTML(site)).openOn(map);},c.meta.campground.id);
  await expect(page.locator('.kt-site-popup[data-kt-place-id="'+c.meta.campground.id+'"]')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().selectedId)).toBe(c.meta.campground.id);
  // Existing map CSS hides upper-right controls while a campground popup is open.
  await page.locator('.leaflet-popup').filter({has:page.locator('.kt-site-popup[data-kt-place-id="'+c.meta.campground.id+'"]')}).getByRole('button',{name:'Close popup',exact:true}).click();
  await expect(page.locator('.kt-site-popup[data-kt-place-id="'+c.meta.campground.id+'"]')).toHaveCount(0);
  // Move the pointer off the layer picker without clicking a newly loaded trail.
  await page.locator('#map').hover({position:{x:2,y:40}});
  await expect(page.locator('.kt-trail-popup')).toHaveCount(0);
  await expect(page.locator('.leaflet-control-layers')).not.toHaveClass(/leaflet-control-layers-expanded/);
}
async function expand(page){const details=page.locator('.kt-trails-control > details');if(!await details.evaluate(e=>e.open))await details.locator(':scope > summary').click();}
for(const viewport of [{name:'desktop',width:1440,height:1000},{name:'phone',width:390,height:844}]){
  test(viewport.name+': defaults off despite saved true, all three actual agency areas render with native data and unrated difficulty',async({page,context})=>{
    await page.setViewportSize(viewport);const s=await setup(page,context);
    expect(s.calls).toHaveLength(0);expect(await page.evaluate(()=>KampTrailTrails.getStatus().enabled)).toBe(false);
    await expect(page.locator('.kt-trails-control')).toHaveCount(0);
    await enable(page);await expand(page);await expect(page.locator('.kt-trails-status')).toContainText('Select a campground');expect(s.calls).toHaveLength(0);
    for(const c of cases){
      await selectCamp(page,c);await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(c.meta.features);
      await expand(page);const panel=page.locator('.kt-trails-control');await expect(panel).toContainText(c.meta.campground.name);
      const offline=page.getByRole('button',{name:'Offline',exact:true});await expect(offline).toBeVisible();
      expect(await offline.evaluate(button=>{const box=button.getBoundingClientRect(),host=button.closest('.kt-off').getBoundingClientRect(),map=document.getElementById('map').getBoundingClientRect();return Math.min(box.bottom,host.bottom,map.bottom)-Math.max(box.top,host.top,map.top)>=30;})).toBe(true);
      if(test.info().project.use.hasTouch){
        await offline.tap();
        await expect(offline).toHaveAttribute('aria-expanded','true');
        await expect(page.getByRole('region',{name:'Offline maps',exact:true})).toBeVisible();
        await offline.tap();
        await expect(offline).toHaveAttribute('aria-expanded','false');
      }
      const rating=panel.locator('.kt-trail-rating');expect(await rating.allTextContents()).toEqual(Array(Math.min(30,c.meta.features)).fill('Not rated'));
      await expect(page.locator('.leaflet-control-attribution')).toContainText('Data compiled by the U.S. Geological Survey');
      await expect(panel).toContainText('Straight-line radius');await expect(panel).toContainText('Missing trails and hiking-use flags are unknown');
      const before=s.calls.length;await expect(panel.locator('.kt-trail-list button').first()).toBeVisible();await panel.locator('.kt-trail-list button').first().press('Enter');const popup=page.locator('.kt-trail-popup');await expect(popup).toBeVisible();await expect(popup).toContainText('Difficulty: Not rated');await expect(popup).toContainText('Source provider:');await expect(popup).toContainText('Source published date:');await expect(popup.getByRole('link',{name:'USGS source record'})).toHaveAttribute('href',/^https:\/\/partnerships\.nationalmap\.gov\/arcgis\/rest\/services\/USGSTrails\/MapServer\/0\/query\?f=pjson&objectIds=/);
      expect(s.calls.length).toBe(before);expect(await page.evaluate(()=>KampTrailTrails.getStatus().selectedId)).toBe(c.meta.campground.id);
      await page.locator('.leaflet-popup').filter({has:popup}).getByRole('button',{name:'Close popup',exact:true}).click();await expect(popup).toHaveCount(0);
      expect(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
      expect(await panel.evaluate(e=>{const box=e.getBoundingClientRect(),details=e.querySelector('details').getBoundingClientRect(),style=getComputedStyle(e),map=document.getElementById('map').getBoundingClientRect();return box.bottom<=map.bottom+1&&(details.bottom<=box.bottom+1||['auto','scroll'].includes(style.overflowY));})).toBe(true);
    }
    await page.locator('.kt-trails-control').getByRole('button',{name:'Hide trails',exact:true}).click();
    await expect(page.locator('.kt-trails-control')).toHaveCount(0);await expect(page.locator('.leaflet-control-attribution')).not.toContainText('Data compiled by the U.S. Geological Survey');
    expect(await page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(0);const before=s.calls.length;await selectCamp(page,cases[1]);expect(s.calls.length).toBe(before);
    await page.reload();await page.evaluate(()=>window.KampTrailMapLoader.start());await page.waitForFunction(()=>window.KampTrailTrails);expect(await page.evaluate(()=>KampTrailTrails.getStatus().enabled)).toBe(false);expect(s.calls.length).toBe(before);expect(s.errors).toEqual([]);
  });
}
test('changing to two miles filters real segments without inventing ratings or hiding unrated nearby records',async({page,context})=>{
  await setup(page,context);await selectCamp(page,cases[1]);await enable(page);await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(5);
  await page.getByLabel('Trail search radius',{exact:true}).selectOption('2');await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().loading)).toBe(false);
  // Every captured Wildwood segment is beyond 4.8 miles, so none is inside two miles.
  expect(await page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(0);await expect(page.locator('.kt-trails-status')).toContainText('Coverage and hiking-use flags are incomplete');
  await page.getByLabel('Trail search radius',{exact:true}).selectOption('5');await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(5);await expect(page.locator('.kt-trail-rating')).toHaveText(Array(5).fill('Not rated'));
});
for(const mode of ['error','empty','dense'])test(mode+': honest unknown status, no stale paths, retry remains available',async({page,context})=>{
  const s=await setup(page,context,{mode});await selectCamp(page,cases[1]);await enable(page);await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().loading)).toBe(false);
  await expect(page.locator('.kt-trails-status')).toContainText(mode==='empty'?'Coverage and hiking-use flags are incomplete':'could not load');
  expect(await page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(0);await expect(page.getByRole('button',{name:'Retry trails',exact:true})).toBeEnabled();
  if(mode==='dense'){await expect(page.locator('.kt-trails-status')).toContainText('Too many trail segments; choose 2 miles.');expect(s.calls.every(u=>new URL(u).searchParams.get('returnCountOnly')==='true')).toBe(true);}
});
test('changing campground or disabling the layer cancels work and prevents stale results and popups',async({page,context})=>{
  const s=await setup(page,context);await selectCamp(page,cases[1]);await enable(page);await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(5);
  await page.locator('.kt-trail-list button').first().press('Enter');await expect(page.locator('.kt-trail-popup')).toBeVisible();
  // Delay only the first subsequent geometry response. The service fixtures themselves remain unmodified.
  let release;const gate=new Promise(resolve=>{release=resolve;});let held=false;
  await page.route('https://partnerships.nationalmap.gov/**',async route=>{
    const u=new URL(route.request().url());if(u.searchParams.get('returnCountOnly')==='true')return route.fallback();
    if(!held){held=true;await gate;try{return await route.fulfill({contentType:'application/geo+json',body:JSON.stringify(cases[0].data)});}catch{return;}}
    return route.fallback();
  });
  await selectCamp(page,cases[0]);await expect.poll(()=>held).toBe(true);await expect(page.locator('.kt-trail-popup')).toHaveCount(0);expect(await page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(0);
  await selectCamp(page,cases[2]);await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(50);release();
  await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().selectedId)).toBe(cases[2].meta.campground.id);expect(await page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(50);
  await expand(page);
  const hide=page.getByRole('button',{name:'Hide trails',exact:true});
  if(test.info().project.use.hasTouch)await hide.tap();
  else await hide.click();
  await expect(page.locator('.kt-trails-control,.kt-trail-popup')).toHaveCount(0);
  await expect(page.locator('.leaflet-control-attribution')).not.toContainText('Data compiled by the U.S. Geological Survey');
  expect(await page.evaluate(()=>KampTrailTrails.getStatus())).toMatchObject({enabled:false,loading:false,count:0});
  expect(s.errors).toEqual([]);
});

test('Yosemite pilot combines drive and source difficulty filters without routing requests', async ({page,context}) => {
  const externalRoutes=[];
  await page.route('**/api/route.php*',async route=>{externalRoutes.push(route.request().url());await route.abort();});
  await setup(page,context,{key:'upper-pines',launchPath:'/?trail-drive-time=pilot'});
  await page.getByRole('button',{name:'My rig',exact:true}).click();
  await page.locator('#kt-rig-name').fill('Fifth-wheel test rig');
  await page.locator('#kt-rig-campsiteFitLengthMm').fill('30');
  await page.getByRole('button',{name:'Save profile',exact:true}).click();
  await page.locator('#kt-rig-use').check();
  await page.getByRole('button',{name:'Close rig profile',exact:true}).click();
  const campCard=page.locator('.site-card').filter({has:page.getByRole('heading',{name:'Upper Pines Campground',exact:true})});
  await expect(campCard).toHaveCount(0);
  const results=page.locator('#results');
  if(!await results.isVisible())await page.locator('#results-toggle').click();
  await page.getByRole('button',{name:'Include them, labeled',exact:true}).click();
  await expect(campCard).toContainText('RV fit not documented');
  await campCard.getByRole('button',{name:'View on map'}).click();
  const popup=page.locator('.leaflet-popup').filter({has:page.locator('.kt-site-popup[data-kt-place-id="'+cases[0].meta.campground.id+'"]')});
  await expect(popup).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().selectedId)).toBe(cases[0].meta.campground.id);
  await popup.getByRole('button',{name:'Close popup',exact:true}).click();
  await page.locator('#map').hover({position:{x:2,y:40}});
  await enable(page);
  const pilot=page.locator('.kt-trail-drive-pilot');
  const bridalveil=pilot.locator('details').filter({has:page.getByText('Bridalveil Fall Trail',{exact:true})});
  await bridalveil.locator('summary').click();
  await expect(bridalveil).toContainText('80 ft elevation gain');
  await expect(bridalveil.getByRole('link',{name:'Official hike details'})).toBeVisible();
  await expect(pilot.getByText('Chilnualna Falls',{exact:true})).toHaveCount(0);
  const unrated=page.getByLabel('List nearby unrated trail segments');
  const segments=page.getByRole('list',{name:'Nearby hiking trail segments'});
  await expect(unrated).toBeChecked();
  await expect(segments).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(cases[0].meta.features);
  const drawn=await page.evaluate(()=>KampTrailTrails.getStatus().count);
  await unrated.uncheck();
  await expect(segments).toBeHidden();
  expect(await page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(drawn);
  await unrated.check();
  await expect(segments).toBeVisible();
  await pilot.getByLabel('Hike difficulty').selectOption('Moderate');
  await expect(pilot.getByText('Columbia Rock',{exact:true})).toBeVisible();
  await expect(pilot.getByText('Top of Yosemite Falls',{exact:true})).toHaveCount(0);
  await pilot.getByLabel('Maximum drive time').selectOption('60');
  await pilot.getByLabel('Hike difficulty').selectOption('Very challenging');
  await expect(pilot).toContainText('No reviewed trailheads match these filters.');
  await pilot.getByLabel('Maximum drive time').selectOption('90');
  await pilot.getByLabel('Hike difficulty').selectOption('Very challenging');
  const chilnualna=pilot.locator('details').filter({has:page.getByText('Chilnualna Falls',{exact:true})});
  await chilnualna.locator('summary').click();
  await expect(chilnualna).toContainText('2,400 ft elevation gain');
  await chilnualna.getByRole('button',{name:'Save parking to trip'}).click();
  await expect(page.locator('#kt-trip-drawer')).toContainText('Chilnualna Falls trailhead parking');
  const parked=await page.evaluate(()=>KampTrailTrip.getStops()[0].feature);
  expect(parked.properties.type).toBe('spot');
  const gpx=await page.evaluate(()=>KampTrailTrip.toGPX());
  expect(gpx).toContain('<wpt lat="37.5481341" lon="-119.6347466">');
  await page.locator('#kt-trip-close').click();
  await expect(pilot.getByText('Bridalveil Fall Trail',{exact:true})).toHaveCount(0);
  await selectCamp(page,cases[1]);
  await expect(pilot).toContainText('No reviewed drive-time estimates for this campground.');
  await expect(pilot.getByLabel('Hike difficulty')).toBeHidden();
  expect(externalRoutes).toHaveLength(0);
});


test('Horsethief pilot combines flexible budgets and unrated hikes without qualifying closed access', async ({page,context}) => {
  const utahCamp = id => ({meta:{campground:{id,states:['UT']}}});
  const horsethief = utahCamp('osm:relation:17579544');
  const redCanyon = utahCamp('osm:way:174308605');
  await setup(page,context,{key:'sand-flats-group',launchPath:'/?trail-drive-time=pilot',additional:[horsethief,redCanyon]});
  await selectCamp(page,horsethief);
  await enable(page);
  const pilot=page.locator('.kt-trail-drive-pilot');
  await expect(pilot).toContainText('BLM reports RV-capable loops');
  await expect(pilot).toContainText('No reviewed trailheads match these filters.');
  await pilot.getByLabel('Maximum drive time').selectOption('60');
  for(const name of ['Grandstaff Canyon','Syncline Loop','Mill Creek North Fork','Corona Arch']) {
    await expect(pilot.getByText(name,{exact:true})).toBeVisible();
  }
  await pilot.getByLabel('Hike difficulty').selectOption('Strenuous');
  await expect(pilot.getByText('Mill Creek North Fork',{exact:true})).toBeVisible();
  await pilot.getByLabel('Include unrated hikes').uncheck();
  await expect(pilot.getByText('Mill Creek North Fork',{exact:true})).toHaveCount(0);
  await expect(pilot.getByText('Syncline Loop',{exact:true})).toBeVisible();
  await selectCamp(page,redCanyon);
  await expect(pilot).toContainText('No reviewed drives are eligible while access is held.');
  await expect(pilot.getByLabel('Maximum drive time')).toBeHidden();
  await pilot.getByText('Routes held for access checks',{exact:true}).click();
  await expect(pilot.getByText('Golden Wall via Buckhorn',{exact:true})).toBeVisible();
  await expect(pilot.getByRole('button',{name:'Save parking to trip'})).toHaveCount(0);
});
