const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),path=require('node:path');
const {bindCampsiteFixture}=require('./helpers/campsite-fixture');
test.use({serviceWorkers:'block'});
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
const cases = require('../fixtures/trails/synthetic');
// Campground fixture geometry and properties are the repository's actual source records.
const stateFiles=new Map();
function campground(c){
  const state=c.meta.campground.states[0];if(!stateFiles.has(state))stateFiles.set(state,JSON.parse(fs.readFileSync(path.join(__dirname,'../../data/campsites',state+'_merged.geojson'))));
  const feature=stateFiles.get(state).features.find(f=>f.properties.id===c.meta.campground.id);if(!feature)throw Error('Actual campground source record missing: '+c.key);return feature;
}
const camps=cases.map(campground);
async function setup(page,context,{key='wildwood',mode='normal',saved=true}={}){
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
  await bindCampsiteFixture(page,{states:['CA','NH','UT'],features:camps});
  await page.route('**/data/campsites/*_merged.geojson',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({type:'FeatureCollection',features:camps})}));
  await page.route('**/data/campsites/ridb-sites.json',r=>r.fulfill({contentType:'application/json',body:'{"version":1,"facilities":{}}'}));
  await page.addInitScript(({camp,saved})=>{localStorage.setItem('kt_last_position',JSON.stringify({lat:camp.lat,lng:camp.lng,zoom:12}));if(saved)localStorage.setItem('kt_layers_v1',JSON.stringify({overlays:{'Hiking trails near campground':true}}));},{camp:selected.meta.campground,saved});
  await page.goto('/');await page.evaluate(()=>window.KampTrailMapLoader.start());
  await page.waitForFunction(id=>window.KampTrailTrails&&window.KampTrailData?.getCampsiteById(id),selected.meta.campground.id);
  return {calls,errors,selected};
}
async function activate(locator) {
  if (test.info().project.use.hasTouch) await locator.tap();
  else await locator.click();
}
async function clearLayerPicker(page) {
  const picker = page.getByRole('button', {name: 'Map layers', exact: true});
  if (await picker.getAttribute('aria-expanded') === 'true') {
    const map = page.locator('#map');
    if (test.info().project.use.hasTouch) await map.tap({position: {x: 2, y: 40}});
    else await map.hover({position: {x: 2, y: 40}});
  }
  await expect(picker).toHaveAttribute('aria-expanded', 'false');
}
async function enable(page){
  const opener=page.getByRole('button',{name:'Map layers',exact:true});
  const box=page.getByRole('checkbox',{name:'Hiking trails near campground',exact:true});
  // The layer list can close between opening it and the click (deploy run 49808208113 timed out there with the
  // checkbox hidden). Reopen and try again until the box is checked. A box that is already checked is never clicked.
  const checked=()=>page.getByRole('checkbox',{name:'Hiking trails near campground',exact:true,includeHidden:true}).isChecked();
  await expect(async()=>{
    if(await checked())return;
    if(await opener.getAttribute('aria-expanded')!=='true')await activate(opener);
    if(test.info().project.use.hasTouch)await box.tap({timeout:3000});else await box.click({timeout:3000});
    expect(await checked()).toBe(true);
  }).toPass({timeout:30000});
  await expect(page.getByRole('checkbox',{name:'Hiking trails near campground',exact:true,includeHidden:true})).toBeChecked();
  await clearLayerPicker(page);
  await expand(page);
}
async function selectCamp(page,c){
  // Open the actual catalogue popup without the unrelated marker-cluster focus fallback timer.
  await page.evaluate(id=>{const site=KampTrailData.getCampsiteById(id),[lng,lat]=site.geometry.coordinates;map.closePopup();map.setView([lat,lng],14,{animate:false});L.popup({maxWidth:300,maxHeight:400}).setLatLng([lat,lng]).setContent(KampTrailData.popupHTML(site)).openOn(map);},c.meta.campground.id);
  await expect(page.locator('.kt-site-popup[data-kt-place-id="'+c.meta.campground.id+'"]')).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().selectedId)).toBe(c.meta.campground.id);
  // Existing map CSS hides upper-right controls while a campground popup is open.
  await activate(page.locator('.leaflet-popup').filter({has:page.locator('.kt-site-popup[data-kt-place-id="'+c.meta.campground.id+'"]')}).getByRole('button',{name:'Close popup',exact:true}));
  await expect(page.locator('.kt-site-popup[data-kt-place-id="'+c.meta.campground.id+'"]')).toHaveCount(0);
  await clearLayerPicker(page);
  await expect(page.locator('.kt-trail-popup')).toHaveCount(0);
  await expect(page.locator('.leaflet-control-layers')).not.toHaveClass(/leaflet-control-layers-expanded/);
}
async function expand(page){const details=page.locator('.kt-trails-control details');if(!await details.evaluate(e=>e.open))await activate(details.locator('summary'));}
for(const viewport of [{name:'desktop',width:1440,height:1000},{name:'phone',width:390,height:844}]){
  test(viewport.name+': defaults off despite saved true, three catalogue campgrounds render with synthetic source responses and unrated difficulty',async({page,context})=>{
    await page.setViewportSize(viewport);const s=await setup(page,context);
    expect(s.calls).toHaveLength(0);expect(await page.evaluate(()=>KampTrailTrails.getStatus().enabled)).toBe(false);
    await expect(page.locator('.kt-trails-control')).toHaveCount(0);
    await enable(page);await expand(page);await expect(page.locator('.kt-trails-status')).toContainText('Select a campground');expect(s.calls).toHaveLength(0);
    for(const c of cases){
      await selectCamp(page,c);await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(c.data.features.length);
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
      const rating=panel.locator('.kt-trail-rating');expect(await rating.allTextContents()).toEqual(Array(Math.min(30,c.data.features.length)).fill('Not rated'));
      await expect(page.locator('.leaflet-control-attribution')).toContainText('Data compiled by the U.S. Geological Survey');
      await expect(panel).toContainText('Straight-line radius');await expect(panel).toContainText('Missing trails and hiking-use flags are unknown');
      const before=s.calls.length;await expect(panel.locator('.kt-trail-list button').first()).toBeVisible();await activate(panel.locator('.kt-trail-list button').first());const popup=page.locator('.kt-trail-popup');await expect(popup).toBeVisible();await expect(popup).toContainText('Difficulty: Not rated');await expect(popup).toContainText('Source provider:');await expect(popup).toContainText('Source published date:');await expect(popup.getByRole('link',{name:'USGS source record'})).toHaveAttribute('href',/^https:\/\/partnerships\.nationalmap\.gov\/arcgis\/rest\/services\/USGSTrails\/MapServer\/0\/query\?f=pjson&objectIds=/);
      expect(s.calls.length).toBe(before);expect(await page.evaluate(()=>KampTrailTrails.getStatus().selectedId)).toBe(c.meta.campground.id);
      await activate(page.locator('.leaflet-popup').filter({has:popup}).getByRole('button',{name:'Close popup',exact:true}));await expect(popup).toHaveCount(0);
      await clearLayerPicker(page);
      await expect(panel).toBeVisible();
      expect(await panel.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
      expect(await panel.evaluate(e=>{const box=e.getBoundingClientRect(),details=e.querySelector('details').getBoundingClientRect(),style=getComputedStyle(e),map=document.getElementById('map').getBoundingClientRect();return box.bottom<=map.bottom+1&&(details.bottom<=box.bottom+1||['auto','scroll'].includes(style.overflowY));})).toBe(true);
    }
    await expand(page);
    await activate(page.locator('.kt-trails-control').getByRole('button',{name:'Hide trails',exact:true}));
    await expect(page.locator('.kt-trails-control')).toHaveCount(0);await expect(page.locator('.leaflet-control-attribution')).not.toContainText('Data compiled by the U.S. Geological Survey');
    expect(await page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(0);const before=s.calls.length;await selectCamp(page,cases[1]);expect(s.calls.length).toBe(before);
    await page.reload();await page.evaluate(()=>window.KampTrailMapLoader.start());await page.waitForFunction(()=>window.KampTrailTrails);expect(await page.evaluate(()=>KampTrailTrails.getStatus().enabled)).toBe(false);expect(s.calls.length).toBe(before);expect(s.errors).toEqual([]);
  });
}
test('changing to two miles filters synthetic segments without inventing ratings or hiding unrated nearby records',async({page,context})=>{
  await setup(page,context);await selectCamp(page,cases[1]);await enable(page);await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(5);
  await page.getByLabel('Trail search radius',{exact:true}).selectOption('2');await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().loading)).toBe(false);
  // All synthetic Wildwood lines lie between two and five miles.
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
  await selectCamp(page,cases[2]);await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(cases[2].data.features.length);release();
  await expect.poll(()=>page.evaluate(()=>KampTrailTrails.getStatus().selectedId)).toBe(cases[2].meta.campground.id);expect(await page.evaluate(()=>KampTrailTrails.getStatus().count)).toBe(cases[2].data.features.length);
  await expand(page);
  const hide=page.getByRole('button',{name:'Hide trails',exact:true});
  if(test.info().project.use.hasTouch)await hide.tap();
  else await hide.click();
  await expect(page.locator('.kt-trails-control,.kt-trail-popup')).toHaveCount(0);
  await expect(page.locator('.leaflet-control-attribution')).not.toContainText('Data compiled by the U.S. Geological Survey');
  expect(await page.evaluate(()=>KampTrailTrails.getStatus())).toMatchObject({enabled:false,loading:false,count:0});
  expect(s.errors).toEqual([]);
});

for (const input of ['mouse', 'keyboard', 'touch']) {
  const phone = input === 'touch';
  test.describe('layer picker with ' + input, () => {
    test.use({hasTouch: phone, isMobile: phone, viewport: phone ? {width: 390, height: 844} : {width: 1280, height: 900}});
    test((phone ? 'phone: ' : 'desktop: ') + 'toggle and dismiss trails through the visible map controls', async ({page, context}) => {
      const s = await setup(page, context);
      const site = s.selected.meta.campground.id;
      await page.goto('/#site=' + encodeURIComponent(site));
      const popup = page.locator('.leaflet-popup').filter({has: page.locator('.kt-site-popup[data-kt-place-id="' + site + '"]')});
      const close = popup.getByRole('button', {name: 'Close popup', exact: true});
      await expect(close).toBeVisible();
      if (phone) await close.tap();
      else if (input === 'keyboard') await close.press('Enter');
      else await close.click();
      await expect(popup).toHaveCount(0);
      await expect.poll(() => page.evaluate(() => KampTrailTrails.getStatus().selectedId)).toBe(site);
      expect(s.calls).toHaveLength(0);
      const opener = page.getByRole('button', {name: 'Map layers', exact: true});
      if (phone) {
        expect(await page.evaluate(() => matchMedia('(hover: none)').matches)).toBe(true);
        // The browser can deliver a compatibility mouseover to the layer picker
        // revealed by the popup's close. Only tapping the opener should expand it.
        await opener.dispatchEvent('mouseover', {bubbles: true});
        await expect(opener).toHaveAttribute('aria-expanded', 'false');
        await expect(page.locator('.leaflet-control-layers')).not.toHaveClass(/leaflet-control-layers-expanded/);
      }
      const box = page.getByRole('checkbox', {name: 'Hiking trails near campground', exact: true});
      const mapState = () => page.evaluate(() => [map.getZoom(), map.getCenter().lat, map.getCenter().lng, KampTrailLayers.getBase()]);
      const before = await mapState();
      for (const enabled of [true, false]) {
        if (input === 'keyboard') {
          await opener.press('Enter');
          await expect(opener).toHaveAttribute('aria-expanded', 'true');
          // Follow the normal focus order from the layer opener to the checkbox.
          const fields = await page.locator('.leaflet-control-layers input').count();
          for (let i = 0; i <= fields && !await box.evaluate(el => el === document.activeElement); i++) {
            await page.keyboard.press('Tab');
          }
          await expect(box).toBeFocused();
          await page.keyboard.press('Space');
        } else if (phone) {
          await opener.tap();
          await box.tap();
        } else {
          await opener.click();
          await box.click();
        }
        await expect.poll(() => page.evaluate(() => KampTrailTrails.getStatus().enabled)).toBe(enabled);
        await expect(page.getByRole('checkbox', {name: 'Hiking trails near campground', exact: true, includeHidden: true})).toBeChecked({checked: enabled});
        // A second map tap can trigger Leaflet's double-tap zoom. Once off,
        // compare the camera before sending any further map gesture.
        if (phone && !enabled) break;
        if (input === 'keyboard') {
          await page.keyboard.press('Escape');
          await expect(opener).toBeFocused();
        } else if (phone) {
          await page.locator('#map').tap({position: {x: 8, y: (await page.locator('#map').boundingBox()).height * 0.6}});
        } else {
          await page.locator('#map').hover({position: {x: 2, y: 40}});
        }
        await expect(opener).toHaveAttribute('aria-expanded', 'false');
        if (enabled) {
          await expect(page.locator('.kt-trails-control')).toBeVisible();
          await expect.poll(() => page.evaluate(() => KampTrailTrails.getStatus().count)).toBeGreaterThan(0);
        }
      }
      await expect(page.locator('.kt-trails-control')).toHaveCount(0);
      await expect(page.locator('.leaflet-control-attribution')).not.toContainText('Data compiled by the U.S. Geological Survey');
      expect(await mapState()).toEqual(before);
      expect(s.errors).toEqual([]);
    });
  });
}
