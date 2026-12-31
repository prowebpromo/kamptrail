// Release 2.59.0: search suggestions and pin, expanded map, closable legends, popup position restore.
const {test,expect}=require('@playwright/test');
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
test.use({serviceWorkers:'block'});
test.describe.configure({timeout:90000});
async function ready(page,position={lat:42.65,lng:-73.75,zoom:8}){
  await page.addInitScript(position=>{if(!localStorage.getItem('kt_last_position'))localStorage.setItem('kt_last_position',JSON.stringify(position));},position);
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.KampTrailData?.getLoadStatus().totalSites>0&&!KampTrailData.getLoadStatus().loading);
}
test.beforeEach(async({context})=>{
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
});

test('typing before the map finishes loading still offers the town without another keystroke',async({page})=>{
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route(/\/app\.js(?:\?|$)/,async route=>{await gate;await route.continue();});
  const loading=page.waitForRequest(/\/app\.js(?:\?|$)/);
  await page.goto('/#explore',{waitUntil:'domcontentloaded'});
  await loading;
  try{await page.locator('#destination').fill('gunni');}finally{release();}
  await expect(page.locator('#search-results').getByRole('button',{name:'Gunnison, CO · City'})).toBeVisible();
});

test('a slow campsite index cannot move the map away from a newer search',async({page})=>{
  await ready(page);
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const index='**/data/campsites/search-index.json';
  await page.route(index,async route=>{await gate;await route.continue();});
  const loading=page.waitForRequest(index);
  const box=page.locator('#destination');
  await box.fill('Albany, NY');await box.press('Enter');
  await loading;
  try{
    await box.fill('gunni');
    await page.locator('#search-results').getByRole('button',{name:'Gunnison, CO · City'}).click();
  }finally{release();}
  await page.waitForFunction(()=>window.KampTrailSearchRegions instanceof Map);
  await expect(box).toHaveValue('Gunnison, CO');
  await expect(page.locator('#map .kt-search-pin-label')).toHaveText('Gunnison, CO');
  await expect(page.locator('#search-results')).toBeHidden();
});

test('typing shows matching places before Search is pressed, and choosing one drops a pin at that place',async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await ready(page);
  const box=page.locator('#destination'),results=page.locator('#search-results');
  await box.pressSequentially('gunni',{delay:20});
  await expect(results).toBeVisible();
  const match=results.getByRole('button',{name:'Gunnison, CO · City'});
  await expect(match).toBeVisible();
  // Arrow keys reach the matches from the box.
  await box.press('ArrowDown');
  await expect(results.locator('button').first()).toBeFocused();
  await match.click();
  await expect(results).toBeHidden();
  await expect(box).toHaveValue('Gunnison, CO');
  await expect.poll(()=>page.evaluate(()=>map.getCenter().lat)).toBeCloseTo(38.5458,2);
  expect(await page.evaluate(()=>map.getZoom())).toBe(10);
  const pin=await page.evaluate(()=>KampTrailSearchPin.get());
  expect(pin.lat).toBeCloseTo(38.5458,2);expect(pin.lng).toBeCloseTo(-106.9253,2);
  await expect(page.locator('#map .kt-search-pin')).toHaveCount(1);
  await expect(page.locator('#map .kt-search-pin-label')).toHaveText('Gunnison, CO');
  // The pin stays put when the map moves, and a new search replaces it.
  await page.evaluate(()=>map.panBy([200,0],{animate:false}));
  expect((await page.evaluate(()=>KampTrailSearchPin.get())).lat).toBeCloseTo(38.5458,2);
  await box.fill('42.65, -73.75');await box.press('Enter');
  await expect(page.locator('#map .kt-search-pin')).toHaveCount(1);
  expect((await page.evaluate(()=>KampTrailSearchPin.get())).lat).toBeCloseTo(42.65,4);
  await page.locator('#map .kt-search-pin').click();
  await page.getByRole('button',{name:'Remove pin'}).click();
  await expect(page.locator('#map .kt-search-pin')).toHaveCount(0);
  // Nothing typed leaves the device.
  await box.fill('zzzzqq');
  await expect(results).toContainText('No city or state matches yet');
  expect(errors).toEqual([]);
});

test('the map uses a wide window, expands to fill it, and never scrolls the page sideways',async({page})=>{
  await page.setViewportSize({width:1728,height:1000});
  await ready(page);
  const width=()=>page.locator('#map').evaluate(el=>el.getBoundingClientRect().width);
  expect(await width()).toBeGreaterThan(1150);
  expect((await page.locator('#map').boundingBox()).height).toBeGreaterThan(780);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);
  // One Expand map control, on the map.
  await expect(page.locator('button',{hasText:/^Expand map$/})).toHaveCount(1);
  const tool=page.locator('#map .kt-expand-control #kt-expand-map');
  await tool.click();
  await expect(tool).toHaveText('Exit expanded map');
  const box=await page.locator('#map').boundingBox();
  expect(box.width).toBeGreaterThan(1350);
  expect(box.height).toBeGreaterThan(780);
  await expect(page.locator('#destination')).toBeVisible();
  await expect(page.locator('#filters')).toBeVisible();
  await expect(page.locator('.kt-home-hero')).toBeHidden();
  expect(await page.evaluate(()=>{const s=map.getSize(),r=document.getElementById('map').getBoundingClientRect();return Math.abs(s.x-r.width)<2&&Math.abs(s.y-r.height)<2;})).toBe(true);
  // The control on the map leaves expanded mode, and Escape does too.
  // Each press here is deliberate, so it waits out the 600 ms in which a second click at the same spot is ignored.
  await page.waitForTimeout(700);await tool.click();
  await expect(tool).toHaveText('Expand map');
  await expect(page.locator('.kt-home-hero')).toBeVisible();
  await page.waitForTimeout(700);await tool.click();
  // Content behind the expanded map is out of the tab order, and Escape works from the search box.
  expect(await page.locator('#how-it-works').evaluate(el=>el.inert)).toBe(true);
  await page.locator('#destination').focus();
  await page.keyboard.press('Escape');
  expect(await page.locator('#how-it-works').evaluate(el=>el.inert)).toBe(false);
  await expect(tool).toHaveText('Expand map');
  // The filter panel still opens above the expanded map.
  await page.waitForTimeout(700);await tool.click();
  await page.locator('#filters').click();
  await expect(page.locator('#kt-filter-panel')).toBeVisible();
});

test('map legends close, reopen and remember the choice',async({page})=>{
  await ready(page);
  const key=page.locator('#map .map-key');
  await expect(key).toContainText('Reported free');
  await key.getByRole('button',{name:'Hide Fee colors'}).click();
  await expect(key.getByText('Reported free')).toBeHidden();
  const reopen=key.getByRole('button',{name:'Show Fee colors'});
  await expect(reopen).toBeVisible();
  await page.reload({waitUntil:'domcontentloaded'});
  await expect(page.locator('#map .map-key').getByText('Reported free')).toBeHidden();
  await page.locator('#map .map-key').getByRole('button',{name:'Show Fee colors'}).click();
  await expect(page.locator('#map .map-key').getByText('Reported free')).toBeVisible();
  await page.evaluate(()=>KampTrailLayers.showLand());
  const land=page.locator('#map .kt-land-legend');
  await land.getByRole('button',{name:'Hide Public land key'}).click();
  await expect(land.getByText('Forest Service')).toBeHidden();
  await expect(land.getByRole('button',{name:'Show Public land key'})).toBeVisible();
  // At either width a closed key is only its button, so nothing invisible covers the map.
  await page.locator('#map .map-key').getByRole('button',{name:'Hide Fee colors'}).click();
  for(const width of [1280,390]){
    await page.setViewportSize({width,height:844});
    for(const box of [page.locator('#map .map-key'),land]){
      await expect.poll(()=>box.evaluate(e=>Math.abs(e.getBoundingClientRect().width-e.querySelector('.kt-legend-open').getBoundingClientRect().width))).toBeLessThan(1);
    }
  }
});

test('immediately closing the Almont campground popup still restores the map',async({page})=>{
  await ready(page,{lat:38.653771,lng:-106.858045,zoom:16});
  const marker=page.locator('#map .custom-marker[title="Almont Campground - Gunnison RD"]');
  await expect(marker).toBeVisible();
  const before=await page.evaluate(()=>{
    map.panBy([0,Math.round(map.getSize().y/2)-100],{animate:false});
    const point=map.project(map.getCenter());
    return [point.x,point.y];
  });
  // Exercise a real marker and the close button in one turn, before the animation ends.
  const early=await marker.evaluate(el=>{
    el.click();
    const moving=!!map._panAnim?._inProgress;
    document.querySelector('#map .leaflet-popup:has(.kt-site-popup) .leaflet-popup-close-button').click();
    return moving;
  });
  expect(early).toBe(true);
  await expect.poll(()=>page.evaluate(point=>map._panAnim?._inProgress?Infinity:map.project(map.getCenter()).distanceTo(L.point(point)),before)).toBeLessThan(2);
});

test('closing a popup returns the map to where it was before the popup moved it',async({page})=>{
  await ready(page);
  const state=()=>page.evaluate(()=>{const c=map.getCenter();return [c.lat,c.lng,map.getZoom()];});
  const settle=()=>page.waitForFunction(()=>!map._panAnim?._inProgress&&!map._animatingZoom);
  await page.evaluate(()=>map.setView([42.65,-73.75],11,{animate:false}));
  const before=await state();
  // A popup anchored at the top edge forces the map to slide down to fit it.
  await page.evaluate(()=>{const top=map.getBounds().getNorth();L.popup().setLatLng([top,-73.75]).setContent('<div style="width:200px;height:220px">Test popup</div>').openOn(map);});
  await expect.poll(async()=>Math.abs((await state())[0]-before[0])).toBeGreaterThan(0.005);
  await settle();
  await page.evaluate(()=>map.closePopup());
  await expect.poll(async()=>Math.abs((await state())[0]-before[0])).toBeLessThan(0.0005);
  // If the visitor moves the map while the popup is open, closing it leaves the map alone.
  await settle();
  await page.evaluate(()=>{const top=map.getBounds().getNorth();L.popup().setLatLng([top,-73.75]).setContent('<div style="width:200px;height:220px">Test popup</div>').openOn(map);});
  await expect.poll(async()=>Math.abs((await state())[0]-before[0])).toBeGreaterThan(0.005);
  await settle();
  await page.evaluate(()=>map.panBy([300,0],{animate:false}));
  const moved=await state();
  await page.evaluate(()=>map.closePopup());
  await page.waitForTimeout(600);
  const after=await state();
  expect(after[1]).toBeCloseTo(moved[1],4);expect(after[0]).toBeCloseTo(moved[0],4);
});

test('a page opened at phone width and then widened keeps map tiles clipped, with no sideways scroll',async({page})=>{
  await page.setViewportSize({width:360,height:844});
  await ready(page);
  await page.setViewportSize({width:1440,height:844});
  expect(await page.locator('#map').evaluate(el=>getComputedStyle(el).position)).not.toBe('static');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

// Release 2.59.2
test('a browser that wrongly reports offline is treated as online, and a real outage still reads offline',async({page,context})=>{
  // The flag alone says offline while this site still answers.
  await page.addInitScript(()=>{window.__fakeOffline=true;Object.defineProperty(Navigator.prototype,'onLine',{configurable:true,get:()=>!window.__fakeOffline});});
  await ready(page);
  expect(await page.evaluate(()=>navigator.onLine)).toBe(false);
  await expect(page.locator('#status-text')).toHaveText('Online');
  await expect.poll(()=>page.evaluate(()=>KampTrailNet.offline())).toBe(false);
  // A real outage: the flag says offline and the check cannot reach the site.
  await context.setOffline(true);
  await page.evaluate(()=>dispatchEvent(new Event('offline')));
  await expect(page.locator('#status-text')).toContainText('Offline');
  await expect.poll(()=>page.evaluate(()=>KampTrailNet.offline())).toBe(true);
  // Reconnecting clears it without a reload.
  await context.setOffline(false);
  await page.evaluate(()=>{window.__fakeOffline=false;dispatchEvent(new Event('online'));});
  await expect(page.locator('#status-text')).toHaveText('Online');
  expect(await page.evaluate(()=>KampTrailNet.offline())).toBe(false);
});

for(const size of [{width:1280,height:937},{width:390,height:844}]){
  test(`popups open clear of the map controls at ${size.width} px`,async({page})=>{
    await page.setViewportSize(size);
    await ready(page,{lat:38.5458,lng:-106.9253,zoom:11});
    await page.locator('#map').scrollIntoViewIfNeeded();
    for(const corner of ['left','right']){
      await page.evaluate(corner=>{const s=map.getSize();map.fire('contextmenu',{latlng:map.containerPointToLatLng(corner==='left'?[30,40]:[s.x-30,40])});},corner);
      const popup=page.locator('.leaflet-popup .kt-spot-popup');
      await expect(popup).toBeVisible();
      // The popup grows as its lookups answer. Wait for the slide to finish, then measure.
      await expect.poll(()=>page.evaluate(()=>{
        const box=document.querySelector('.leaflet-popup-content-wrapper').getBoundingClientRect();
        return [...document.querySelectorAll('#map .leaflet-top>*')].filter(c=>c.offsetParent&&getComputedStyle(c).visibility!=='hidden').filter(c=>{const k=c.getBoundingClientRect();return !(k.right<=box.left||k.left>=box.right||k.bottom<=box.top||k.top>=box.bottom);}).length;
      }),{timeout:8000}).toBe(0);
      // The close button receives a real click.
      await page.locator('.leaflet-popup-close-button').click();
      await expect(popup).toHaveCount(0);
    }
    if(size.width>960){
      // Wide screens keep the layer and Offline controls on screen while a popup is open.
      await page.evaluate(()=>{const s=map.getSize();map.fire('contextmenu',{latlng:map.containerPointToLatLng([s.x/2,s.y/2])});});
      await expect(page.locator('.leaflet-popup .kt-spot-popup')).toBeVisible();
      await expect(page.locator('#map .leaflet-control-layers-toggle')).toBeVisible();
      await expect(page.locator('#map .kt-off-toggle')).toBeVisible();
    }
  });
}

test('the Offline panel has one scroll area and a Close button',async({page})=>{
  await page.setViewportSize({width:1280,height:937});
  await ready(page);
  await page.locator('#map').scrollIntoViewIfNeeded();
  const toggle=page.locator('#map .kt-off-toggle');
  await toggle.click();
  const panel=page.locator('#kt-off-panel');
  await expect(panel).toBeVisible();
  expect(await panel.evaluate(el=>getComputedStyle(el).overflowY)).toBe('visible');
  await panel.getByRole('button',{name:'Close offline maps'}).click();
  await expect(panel).toBeHidden();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute('aria-expanded','false');
  await toggle.click();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
});

test('filter notes share one disclosure, the sort note is inset, and a saved stop reads Saved',async({page})=>{
  await page.setViewportSize({width:1280,height:937});
  await ready(page);
  await page.locator('#filters').click();
  // No two "About these filters" disclosures sit back to back.
  expect(await page.evaluate(()=>[...document.querySelectorAll('#kt-filter-panel details.kt-filter-info')].filter(d=>d.nextElementSibling?.classList.contains('kt-filter-info')).length)).toBe(0);
  await page.keyboard.press('Escape');
  const note=page.locator('#results .kt-sort-note');
  await expect(note).toContainText('Sorted by straight-line distance');
  expect(parseFloat(await note.evaluate(el=>getComputedStyle(el).paddingLeft))).toBeGreaterThanOrEqual(12);
  const save=page.locator('#results .site-actions button',{hasText:'Save stop'}).first();
  const card=save.locator('xpath=ancestor::*[.//h3][1]');
  const name=await card.locator('h3').innerText();
  await save.click();
  await expect(page.locator('#trip')).toContainText('(1)');
  const again=page.locator('#results h3',{hasText:name}).first().locator('xpath=ancestor::*[.//button][1]');
  await expect(again.getByRole('button',{name:'Saved. Open saved stops'})).toHaveText('Saved');
});

test('a second quick tap on a search match does not zoom or move the map on a phone',async({browser})=>{
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  const page=await context.newPage();
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.locator('#destination').scrollIntoViewIfNeeded();
  await page.locator('#destination').tap();
  await page.waitForFunction(()=>window.map&&window.KampTrailSearchPin);
  await page.locator('#destination').pressSequentially('gunni',{delay:20});
  const match=page.locator('#search-results').getByRole('button',{name:'Gunnison, CO · City'});
  await match.waitFor();
  const box=await match.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  await page.touchscreen.tap(x,y);
  await page.waitForTimeout(120);
  await page.touchscreen.tap(x,y);
  await page.waitForTimeout(1500);
  const state=await page.evaluate(()=>{const pin=KampTrailSearchPin.get();return {zoom:map.getZoom(),off:Math.round(map.latLngToContainerPoint(pin).distanceTo(map.latLngToContainerPoint(map.getCenter())))};});
  expect(state).toEqual({zoom:10,off:0});
  // The guard lifts, so the map accepts input again.
  await expect.poll(()=>page.evaluate(()=>document.body.classList.contains('kt-map-guard'))).toBe(false);
  await context.close();
});

// CI failure on 2026-12-16 (run 49882934495): the page was held for over half a second while the chosen place loaded,
// the 700 ms timer lifted the guard first, and the queued second tap zoomed the map to 11. The timer is made to
// fire at once here, which is that race every time: the guard must still hold for a tap made inside the window.
test('a second quick tap does not zoom the map when the guard timer runs before the tap is handled',async({browser})=>{
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  const page=await context.newPage();
  await page.addInitScript(()=>{const later=window.setTimeout;window.setTimeout=(run,ms,...rest)=>later(run,ms===700?0:ms,...rest);});
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.locator('#destination').scrollIntoViewIfNeeded();
  await page.locator('#destination').tap();
  await page.waitForFunction(()=>window.map&&window.KampTrailSearchPin);
  await page.locator('#destination').pressSequentially('gunni',{delay:20});
  const match=page.locator('#search-results').getByRole('button',{name:'Gunnison, CO · City'});
  await match.waitFor();
  // Nothing is asked of the page between the two taps: a question would wait for the page and delay the second tap.
  await page.evaluate(()=>{
    window.__mapInput=[];window.__aimed=[];
    for(const type of ['click','dblclick'])document.getElementById('map').addEventListener(type,()=>window.__mapInput.push(type));
    window.addEventListener('pointerdown',e=>window.__aimed.push({onMap:!!e.target.closest('#map'),guardClass:document.body.classList.contains('kt-map-guard'),at:e.timeStamp}),true);
    // The guard as it stands when each click is judged. This listener runs just before the app's own.
    window.__judged=[];window.addEventListener('click',e=>{const guard=KampTrailSearchPin.guard();window.__judged.push({onMap:!!e.target.closest('#map'),since:e.timeStamp-guard.from,ms:guard.ms});},true);
  });
  const box=await match.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
  await page.touchscreen.tap(x,y);
  await page.waitForTimeout(120);
  await page.touchscreen.tap(x,y);
  await page.waitForTimeout(1500);
  const state=await page.evaluate(()=>{const pin=KampTrailSearchPin.get();return {zoom:map.getZoom(),off:Math.round(map.latLngToContainerPoint(pin).distanceTo(map.latLngToContainerPoint(map.getCenter()))),reached:window.__mapInput,aimed:window.__aimed,judged:window.__judged};});
  // The second tap landed on the map with the class already gone, which is the race.
  expect(state.aimed.map(tap=>[tap.onMap,tap.guardClass])).toEqual([[false,false],[true,false]]);
  // The map never zooms or moves. A tap made inside the window also never reaches the map. A slow runner can
  // deliver the second tap after the window, and that tap is ordinary input: one click, no zoom.
  expect({zoom:state.zoom,off:state.off}).toEqual({zoom:10,off:0});
  // The window runs from the guard's real start, not from the first tap's pointerdown: the guard starts at the
  // selecting click and starts again when the page scrolls to the map. CI on c727c07 (run 51603794207) had the two
  // pointerdowns over 700 ms apart with the second tap still inside the window, and it was rightly held.
  const second=state.judged.filter(click=>click.onMap);
  expect(second.length).toBe(1);expect(second[0].ms).toBe(700);
  if(second[0].since<second[0].ms)expect(state.reached).toEqual([]);else expect(state.reached).toEqual(['click']);
  // A tap made after the window is ordinary input again: the map receives it.
  await page.waitForTimeout(300);
  const mapBox=await page.locator('#map').boundingBox();
  await page.touchscreen.tap(mapBox.x+mapBox.width/2,mapBox.y+mapBox.height/2+60);
  await expect.poll(()=>page.evaluate(()=>window.__mapInput.includes('click'))).toBe(true);
  await context.close();
});

test('the rest-area note names the 13 covered states, not a Texas pilot',async({page})=>{
  await page.goto('/',{waitUntil:'domcontentloaded'});
  const about=page.locator('dialog:has(#data-title)');
  expect(await about.evaluate(el=>el.textContent)).toContain('locations from 13 state transportation agencies');
  expect(await about.evaluate(el=>el.textContent)).not.toContain('begins with TxDOT');
});

// Independent review of 2.59.2, four findings.
test('quick taps on two map controls do not zoom the map, after the search guard has expired',async({browser})=>{
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  const page=await context.newPage();
  await page.addInitScript(()=>localStorage.setItem('kt_last_position',JSON.stringify({lat:38.5458,lng:-106.9253,zoom:10})));
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.locator('#map').scrollIntoViewIfNeeded();
  await page.locator('#destination').tap();
  await page.waitForFunction(()=>window.map&&window.KampTrailSearchPin&&document.querySelector('#map .kt-off-toggle'));
  await page.locator('#map').scrollIntoViewIfNeeded();
  // No search guard is active: nothing was searched, and the class is absent.
  expect(await page.evaluate(()=>document.body.classList.contains('kt-map-guard'))).toBe(false);
  expect(await page.evaluate(()=>map.doubleClickZoom.enabled())).toBe(true);
  const zoom=()=>page.evaluate(()=>map.getZoom());
  const start=await zoom();
  const center=async locator=>{const b=await locator.boundingBox();return [b.x+b.width/2,b.y+b.height/2];};
  // Two different controls, 80 ms apart: the Offline button, then the layers button.
  const a=await center(page.locator('#map .kt-off-toggle')),b=await center(page.locator('#map .leaflet-control-layers-toggle'));
  await page.touchscreen.tap(a[0],a[1]);await page.waitForTimeout(80);await page.touchscreen.tap(b[0],b[1]);
  await page.waitForTimeout(700);
  expect(await zoom()).toBe(start);
  // The same control twice.
  await page.keyboard.press('Escape');
  const c=await center(page.locator('#map .kt-expand-control button'));
  await page.touchscreen.tap(c[0],c[1]);await page.waitForTimeout(80);await page.touchscreen.tap(c[0],c[1]);
  await page.waitForTimeout(700);
  expect(await zoom()).toBe(start);
  // Two quick taps on the map itself still zoom in.
  await page.evaluate(()=>{document.body.classList.remove('kt-map-full');map.invalidateSize();});
  await page.locator('#map').scrollIntoViewIfNeeded();
  const m=await page.locator('#map').boundingBox(),x=m.x+m.width/2,y=m.y+m.height*0.75;
  expect(await page.evaluate(([x,y])=>document.elementFromPoint(x,y).closest('.leaflet-control-container,.leaflet-marker-icon,.leaflet-popup'),[x,y])).toBeNull();
  await page.waitForTimeout(700);
  await page.touchscreen.tap(x,y);await page.waitForTimeout(80);await page.touchscreen.tap(x,y);
  await expect.poll(zoom).toBe(start+1);
  await context.close();
});

test('an open layer follows connectivity changes that raise no browser event, in both directions',async({page,context})=>{
  test.setTimeout(150000);
  await page.addInitScript(()=>{window.__fakeOffline=false;Object.defineProperty(Navigator.prototype,'onLine',{configurable:true,get:()=>!window.__fakeOffline});});
  await page.setViewportSize({width:1280,height:937});
  await ready(page,{lat:46.9,lng:-110.5,zoom:8});
  const events=()=>page.evaluate(()=>window.__net||[]);
  await page.evaluate(()=>{window.__net=[];addEventListener('kamptrail:connectivity',e=>__net.push(e.detail.offline));});
  await page.evaluate(()=>{const box=[...document.querySelectorAll('.leaflet-control-layers-overlays label')].find(l=>/Official rest areas/.test(l.textContent)).querySelector('input');box.click();});
  const status=page.locator('.kt-rest-control [role=status]');
  await expect(status).toContainText(/official rest-area location/);
  // 1. The browser flips to offline while the site still answers. The layer first shows its
  //    offline state, then recovers on the app's own check with no online event from the browser.
  await page.evaluate(()=>{window.__fakeOffline=true;dispatchEvent(new Event('offline'));});
  await expect(status).toContainText(/official rest-area location/,{timeout:15000});
  await expect.poll(events).toEqual([false]);
  await expect(page.locator('#status-text')).toHaveText('Online');
  // 2. The connection really drops. No browser event fires, because the flag never changes.
  //    Requests to this site now fail, which is what the app's own check sees.
  await context.route('**/release.json*',route=>route.abort());
  await context.route('**/data/rest-areas/**',route=>route.abort());
  await expect(status).toContainText('Offline',{timeout:40000});
  await expect(page.locator('#status-text')).toContainText('Offline');
  expect(await events()).toEqual([false,true]);
  // 3. It returns, again with no browser event.
  await context.unroute('**/release.json*');
  await context.unroute('**/data/rest-areas/**');
  // The app checks every 15 seconds, and the layer's offline text also names rest-area locations.
  await expect(page.locator('#status-text')).toHaveText('Online',{timeout:40000});
  await expect(status).not.toContainText('Offline',{timeout:40000});
  await expect(status).toContainText(/official rest-area location/);
  expect(await events()).toEqual([false,true,false]);
});

test('after the visitor moves the map, a late lookup does not reposition the open popup',async({page,context})=>{
  await page.setViewportSize({width:1280,height:937});
  // Hold the land and forecast lookups, then release them after the visitor has moved the map.
  let release;const held=new Promise(resolve=>{release=resolve;});
  await context.route(/^https:\/\/(gis\.blm\.gov|api\.weather\.gov|[^/]*nationalmap\.gov|[^/]*usgs\.gov)\//,async route=>{await held;await route.fulfill({contentType:'image/png',body:pixel});});
  await ready(page,{lat:38.5458,lng:-106.9253,zoom:11});
  await page.locator('#map').scrollIntoViewIfNeeded();
  await page.evaluate(()=>{const s=map.getSize();map.fire('contextmenu',{latlng:map.containerPointToLatLng([s.x/2,60])});});
  const popup=page.locator('.leaflet-popup .kt-spot-popup');
  await expect(popup).toBeVisible();
  await page.waitForFunction(()=>!map._panAnim?._inProgress);
  await page.waitForTimeout(300);
  const height=()=>page.locator('.leaflet-popup-content-wrapper').evaluate(el=>el.getBoundingClientRect().height);
  const before=await height();
  // The visitor drags the map sideways. The popup stays near the top edge, where a growing popup would be slid back down.
  const box=await page.locator('#map').boundingBox();
  await page.mouse.move(box.x+box.width*0.3,box.y+box.height*0.8);await page.mouse.down();
  await page.mouse.move(box.x+box.width*0.3+160,box.y+box.height*0.8,{steps:6});await page.mouse.up();
  await page.waitForFunction(()=>!map._panAnim?._inProgress);
  // Drag inertia can still be finishing its last pixel. Record the position only once it has held
  // for 30 drawn frames, so the comparison below measures repositioning and nothing else.
  const placed=await page.evaluate(()=>new Promise(done=>{const at=()=>{const p=map.project(map.getCenter());return Math.round(p.x)+','+Math.round(p.y);};let last=at(),same=0;(function frame(){const now=at();same=now===last&&!map._panAnim?._inProgress?same+1:0;last=now;same>=30?done(now.split(',').map(Number)):requestAnimationFrame(frame);})();}));
  const moves=()=>page.evaluate(()=>window.__moves);
  await page.evaluate(()=>{window.__moves=0;map.on('movestart',()=>__moves++);});
  // Late answers arrive and the visitor also asks for the forecast, so the popup changes size.
  release();
  await popup.getByRole('button',{name:'Forecast + elevation'}).evaluate(button=>button.click());
  await expect.poll(height,{timeout:15000}).not.toBe(before);
  // A lookup that asks Leaflet to lay the popup out again must not pan the map either.
  await page.evaluate(()=>map._popup.update());
  await page.waitForTimeout(1200);
  expect(await moves()).toBe(0);
  expect(await page.evaluate(()=>{const p=map.project(map.getCenter());return [Math.round(p.x),Math.round(p.y)];})).toEqual(placed);
  expect(await page.evaluate(()=>map._popup.options.autoPan)).toBe(false);
});

test('a drag that interrupts the opening slide also ends automatic popup positioning',async({page,context})=>{
  await page.setViewportSize({width:1280,height:937});
  let release;const held=new Promise(resolve=>{release=resolve;});
  await context.route(/^https:\/\/(gis\.blm\.gov|api\.weather\.gov|[^/]*nationalmap\.gov|[^/]*usgs\.gov)\//,async route=>{await held;await route.fulfill({contentType:'image/png',body:pixel});});
  await ready(page,{lat:38.5458,lng:-106.9253,zoom:11});
  await page.locator('#map').scrollIntoViewIfNeeded();
  const box=await page.locator('#map').boundingBox();
  // Open at the top edge, which starts an automatic slide, and drag before it finishes.
  await page.evaluate(()=>{const s=map.getSize();map.fire('contextmenu',{latlng:map.containerPointToLatLng([s.x/2,60])});});
  await page.mouse.move(box.x+box.width*0.3,box.y+box.height*0.8);await page.mouse.down();
  await page.mouse.move(box.x+box.width*0.3+160,box.y+box.height*0.8,{steps:4});await page.mouse.up();
  const popup=page.locator('.leaflet-popup .kt-spot-popup');
  await expect(popup).toBeVisible();
  await page.waitForFunction(()=>!map._panAnim?._inProgress);
  await page.waitForTimeout(400);
  const height=()=>page.locator('.leaflet-popup-content-wrapper').evaluate(el=>el.getBoundingClientRect().height);
  const before=await height();
  await page.evaluate(()=>{window.__moves=0;map.on('movestart',()=>__moves++);});
  release();
  await popup.getByRole('button',{name:'Forecast + elevation'}).evaluate(button=>button.click());
  await expect.poll(height,{timeout:15000}).not.toBe(before);
  await page.evaluate(()=>map._popup.update());
  await page.waitForTimeout(1200);
  expect(await page.evaluate(()=>window.__moves)).toBe(0);
});

test('a reused popup pans into view again after an earlier opening was moved by hand',async({page})=>{
  await page.setViewportSize({width:1280,height:937});
  await ready(page,{lat:38.5458,lng:-106.9253,zoom:11});
  await page.locator('#map').scrollIntoViewIfNeeded();
  // One marker with a bound popup, the way trailhead and campsite markers hold theirs.
  await page.evaluate(()=>{
    const s=map.getSize();
    window.__marker=L.marker(map.containerPointToLatLng([s.x/2,s.y/2])).addTo(map).bindPopup('<div style="width:220px;height:260px">Reused popup</div>');
    window.__pinned=L.marker(map.containerPointToLatLng([s.x/2+200,s.y/2])).addTo(map).bindPopup('<div style="width:120px;height:60px">Pinned</div>',{autoPan:false});
  });
  const settled=()=>page.waitForFunction(()=>!map._panAnim?._inProgress&&!map._animatingZoom);
  const inside=()=>page.evaluate(()=>{
    const m=document.getElementById('map').getBoundingClientRect(),c=document.querySelector('.leaflet-popup-close-button').getBoundingClientRect();
    const top=document.elementFromPoint(c.left+c.width/2,c.top+c.height/2);
    return c.top>=m.top&&c.bottom<=m.bottom&&c.left>=m.left&&c.right<=m.right&&!!top?.closest('.leaflet-popup-close-button');
  });
  await page.evaluate(()=>__marker.openPopup());
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  await settled();
  expect(await page.evaluate(()=>__marker.getPopup().options.autoPan)).toBe(true);
  // The visitor drags the map while it is open, which ends automatic positioning for this opening.
  const box=await page.locator('#map').boundingBox();
  await page.mouse.move(box.x+box.width*0.25,box.y+box.height*0.85);await page.mouse.down();
  await page.mouse.move(box.x+box.width*0.25+90,box.y+box.height*0.85,{steps:5});await page.mouse.up();
  await settled();
  expect(await page.evaluate(()=>__marker.getPopup().options.autoPan)).toBe(false);
  await page.evaluate(()=>map.closePopup());
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  // Closing gives the popup its own setting back.
  expect(await page.evaluate(()=>__marker.getPopup().options.autoPan)).toBe(true);
  // Move the marker to the top edge, where the popup cannot fit without a pan, and reopen the same popup.
  await page.evaluate(()=>{const s=map.getSize(),at=map.latLngToContainerPoint(__marker.getLatLng());map.panBy([at.x-s.x/2,at.y-30],{animate:false});});
  await settled();
  await page.evaluate(()=>__marker.openPopup());
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  await settled();
  await expect.poll(inside).toBe(true);
  await page.locator('.leaflet-popup-close-button').click();
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  // The same after a zoom during an opening.
  await page.evaluate(()=>__marker.openPopup());
  await settled();
  await page.evaluate(()=>map.setZoom(map.getZoom()+1,{animate:false}));
  await page.evaluate(()=>map.closePopup());
  expect(await page.evaluate(()=>__marker.getPopup().options.autoPan)).toBe(true);
  // A popup that was created with panning off keeps it off through the same cycle.
  await page.evaluate(()=>__pinned.openPopup());
  await expect(page.locator('.leaflet-popup')).toBeVisible();
  const again=await page.locator('#map').boundingBox();
  await page.mouse.move(again.x+again.width*0.25,again.y+again.height*0.85);await page.mouse.down();
  await page.mouse.move(again.x+again.width*0.25+60,again.y+again.height*0.85,{steps:4});await page.mouse.up();
  await page.evaluate(()=>map.closePopup());
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
  expect(await page.evaluate(()=>__pinned.getPopup().options.autoPan)).toBe(false);
});

test('early search shows loading and resumes after focus returns',async({page})=>{
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  await page.route(/\/app\.js(?:\?|$)/,async route=>{await gate;await route.continue();});
  await page.goto('/#explore',{waitUntil:'domcontentloaded'});
  const box=page.locator('#destination'),results=page.locator('#search-results');
  try{
    await box.fill('gunni');
    await expect(results).toHaveText('Loading…');
    await box.press('Tab');
    await expect(results).toBeHidden();
  }finally{release();}
  await page.waitForFunction(()=>!!window.KampTrailSearchPin);
  await expect(results).toBeHidden();
  await box.focus();
  await expect(results.getByRole('button',{name:'Gunnison, CO · City'})).toBeVisible();
  await box.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(box).toBeFocused();
  await expect(results).toBeHidden();
});

test('saved preferences and stops preserve keyboard search and return focus after a choice',async({page})=>{
  await page.addInitScript(()=>{
    localStorage.setItem('kt_trip',JSON.stringify([{id:'ridb:232769',name:'Fallen Leaf',lat:38.926,lng:-120.047}]));
    localStorage.setItem('kt_filters_mvp',JSON.stringify({rigIncludeUnknown:false}));
  });
  await ready(page);
  const box=page.locator('#destination'),results=page.locator('#search-results');
  await box.fill('gunni');
  const match=results.getByRole('button',{name:'Gunnison, CO · City'});
  await expect(match).toBeVisible();
  await match.press('Enter');
  await expect(box).toBeFocused();
  await expect(box).toHaveValue('Gunnison, CO');
  await expect(results).toBeHidden();
  await expect(page.locator('#trip-count')).toHaveText('(1)');
});

for(const viewport of [{width:390,height:844},{width:1280,height:937}]){
  test('Plan a stay and Saved stops open separate dialogs at '+viewport.width+'px',async({page})=>{
    await page.setViewportSize(viewport);
    await page.goto('/',{waitUntil:'domcontentloaded'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const link=page.getByRole('link',{name:'Plan a stay',exact:true});
    const stay=page.getByRole('dialog',{name:'Plan a stay',exact:true});
    const drawer=page.locator('#kt-trip-drawer');
    await expect(link).toBeInViewport();
    await expect(link).toHaveAttribute('href','plan.html');
    await expect(link).toHaveAttribute('aria-haspopup','dialog');
    if(viewport.width===390)await link.click();
    else await link.press('Enter');
    await expect(stay).toBeVisible({timeout:30000});
    expect(errors).toEqual([]);
    await expect(drawer).toBeHidden();
    await expect(stay.locator('#kt-stay-rig-type')).toBeEnabled({timeout:60000});
    await page.keyboard.press('Escape');
    await expect(stay).toBeHidden();
    await expect(link).toBeFocused();
    const saved=page.locator('#trip');
    await expect(saved).toHaveAttribute('title','Saved stops');
    await saved.click();
    await expect(drawer).toBeVisible();
    await expect(stay).toBeHidden();
    await expect(page.locator('#trip-count')).toHaveText('(0)');
    await page.locator('#kt-trip-close').click();
    await expect(drawer).toBeHidden();
    await page.locator('#kt-stay-open').click();
    await expect(stay).toBeVisible();
  });
}

test('saved-stops deep link still opens only the drawer',async({page})=>{
  await page.goto('/?action=saved#explore',{waitUntil:'domcontentloaded'});
  await expect(page.locator('#kt-trip-drawer')).toBeVisible({timeout:30000});
  await expect(page.locator('#kt-stay')).toBeHidden();
});

test('the static planning guide remains reachable without the stay script',async({page})=>{
  await page.route(/\/plan-stay\.js(?:\?|$)/,route=>route.abort());
  await page.goto('/',{waitUntil:'domcontentloaded'});
  await page.locator('#kt-plan-trip').click();
  await expect(page).toHaveURL(/\/plan\.html$/);
});

// 2.66.3 (WO-08 M11): a campsite lookup carries its search run through state loading, focus and announcements.
async function recordToasts(page){
  await page.evaluate(()=>{window.__toasts=[];const o=window.showToast;window.showToast=(m,...a)=>{window.__toasts.push(String(m));return o(m,...a);};});
}
test('2.66.3: a late campsite lookup cannot undo a newer city search or its filters',async({page})=>{
  await ready(page);
  await recordToasts(page);
  let release;const gate=new Promise(resolve=>{release=resolve;});
  await page.route('**/data/campsites/UT_merged.geojson',async route=>{await gate;await route.continue();});
  const loading=page.waitForRequest('**/data/campsites/UT_merged.geojson');
  const box=page.locator('#destination');
  await box.fill('Albion Basin Campground');await box.press('Enter');
  await loading;
  // Search B finishes while A's state data is still loading.
  await box.fill('Gunnison, CO');await box.press('Enter');
  await expect(page.locator('#map .kt-search-pin-label')).toHaveText('Gunnison, CO');
  await page.evaluate(()=>{const f=KampTrailData.getCurrentFilters();window.__filters=JSON.stringify(f);});
  release();
  await page.waitForFunction(()=>KampTrailData.getLoadStatus().loadedStates.includes('UT'));
  await page.waitForTimeout(1800);
  await expect(box).toHaveValue('Gunnison, CO');
  expect(await page.evaluate(()=>map.getCenter().lat)).toBeCloseTo(38.5458,2);
  expect(await page.evaluate(()=>map.getZoom())).toBe(10);
  expect(await page.evaluate(()=>JSON.stringify(KampTrailData.getCurrentFilters())===window.__filters)).toBe(true);
  expect(await page.evaluate(()=>!!document.querySelector('.leaflet-popup'))).toBe(false);
  const toasts=await page.evaluate(()=>window.__toasts);
  expect(toasts.filter(m=>/Albion|could not load/.test(m))).toEqual([]);
  expect(toasts).toContain('Opened Gunnison, CO · City');
});
test('2.66.3: a unique campsite match that fails to open never announces Opened',async({page})=>{
  await ready(page);
  await recordToasts(page);
  await page.route('**/data/campsites/UT_merged.geojson',route=>route.fulfill({status:503,body:''}));
  const box=page.locator('#destination');
  await box.fill('Albion Basin Campground');await box.press('Enter');
  await expect.poll(()=>page.evaluate(()=>window.__toasts.some(m=>/could not load/.test(m)))).toBe(true);
  await page.waitForTimeout(500);
  expect(await page.evaluate(()=>window.__toasts.filter(m=>/^Opened/.test(m)))).toEqual([]);
});

for(const [width,lang] of [[320,'fr'],[390,'en'],[768,'en'],[768,'fr'],[1280,'en']])test(`no right-hand panel covers Expand map or zoom at ${width} px (${lang})`,async({page})=>{
  await page.setViewportSize({width,height:844});
  await page.addInitScript(l=>localStorage.setItem('kt_language',l),lang);
  await ready(page);
  await expect(page.locator('#kt-expand-map')).toHaveText(lang==='fr'?'Agrandir la carte':'Expand map');
  const corner='#map .leaflet-top.leaflet-left>',right='#map .leaflet-top.leaflet-right>';
  const covered=panel=>page.evaluate(([l,p])=>{
    const y=document.querySelector(p).getBoundingClientRect();
    return ['.kt-expand-control','.leaflet-control-zoom'].filter(q=>{const x=document.querySelector(l+q).getBoundingClientRect();return Math.min(x.right,y.right)-Math.max(x.left,y.left)>0.5&&Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top)>0.5;});
  },[corner,panel]);
  const toggle=(name,on)=>page.evaluate(([n,on])=>{const label=[...document.querySelectorAll('.leaflet-control-layers-overlays label')].find(l=>l.textContent.trim()===KampTrailI18n.t(n)),box=label.querySelector('input');if(box.checked!==on)box.click();},[name,on]);
  await page.locator('.kt-off-toggle').click();await expect(page.locator('.kt-off-panel')).toBeVisible();expect(await covered(right+'.kt-off')).toEqual([]);await page.locator('.kt-off-toggle').click();
  for(const [name,panel] of [['Services (7 categories)','.kt-services-control'],['Hiking trails near campground','.kt-trails-control'],['Near OHV use','.kt-ohv-control'],['Trail-first discovery','.kt-trail-areas']]){
    await toggle(name,true);await expect(page.locator(right+panel)).toBeVisible();
    expect(await covered(right+panel),name).toEqual([]);
    expect(await page.locator(right+'.kt-off').evaluate(e=>e.getBoundingClientRect().height),'Offline button beside '+name).toBeGreaterThanOrEqual(44);
    expect(await page.locator(right+panel).evaluate(e=>e.scrollWidth<=e.clientWidth+1),name+' fits its width').toBe(true);
    await toggle(name,false);
  }
  // Phones and portrait tablets put Expand map first in the corner, for sight and keyboard alike. Wider maps keep it under zoom.
  expect(await page.evaluate(l=>!!(document.querySelector(l+'.kt-expand-control').compareDocumentPosition(document.querySelector(l+'.leaflet-control-zoom'))&4),corner)).toBe(width<=900);
  await page.locator('#kt-expand-map').click();await expect(page.locator('body')).toHaveClass(/kt-map-full/);
});

for(const [width,lang] of [[320,'en'],[320,'fr'],[320,'es'],[390,'en']])test(`a quick second tap on Expand map presses nothing that moved under it at ${width} px (${lang})`,async({browser})=>{
  const context=await browser.newContext({viewport:{width,height:844},hasTouch:true,isMobile:true,serviceWorkers:'block'});
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  const page=await context.newPage();
  await page.addInitScript(l=>{
    localStorage.setItem('kt_language',l);window.located=0;window.pressed=[];
    navigator.geolocation.getCurrentPosition=()=>{window.located++;};
    // Record every press that reaches the page itself, whatever it lands on.
    document.addEventListener('click',e=>{if(!e.target.closest('#kt-expand-map'))window.pressed.push(e.target.id||e.target.className||e.target.tagName);},true);
  },lang);
  await ready(page);
  const tool=page.locator('#kt-expand-map'),state=()=>page.evaluate(()=>({zoom:map.getZoom(),located,pressed,dialogs:document.querySelectorAll('dialog[open]').length,full:document.body.classList.contains('kt-map-full'),focus:/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)}));
  const twice=async()=>{await tool.scrollIntoViewIfNeeded();const b=await tool.boundingBox(),x=b.x+b.width/2,y=b.y+b.height/2;await page.touchscreen.tap(x,y);await page.waitForTimeout(60);await page.touchscreen.tap(x,y);await page.waitForTimeout(700);return[x,y];};
  await page.locator('#map').scrollIntoViewIfNeeded();
  const quiet={...await state(),full:true};
  const [x,y]=await twice();expect(await state()).toEqual(quiet);
  // After the pause the same spot works again.
  await page.touchscreen.tap(x,y);await expect.poll(async()=>(await state()).pressed.length).toBe(1);
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.KampTrailData?.getLoadStatus().totalSites>0&&!KampTrailData.getLoadStatus().loading);
  // Returning to the page is protected too.
  await tool.tap();await expect(page.locator('body')).toHaveClass(/kt-map-full/);await page.waitForTimeout(700);
  await twice();expect(await state()).toEqual({...quiet,full:false});
  // A quick tap somewhere else is intentional and still works, and so does the keyboard.
  await tool.tap();await page.locator('#filters').tap();await expect(page.locator('#kt-filter-panel')).toBeVisible();
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.KampTrailData?.getLoadStatus().totalSites>0&&!KampTrailData.getLoadStatus().loading);
  await tool.tap();const zoom=(await state()).zoom;await page.locator('#map .leaflet-control-zoom-in').press('Enter');await expect.poll(async()=>(await state()).zoom).toBe(zoom+1);
  await context.close();
});

// Release 2.67.0: beta tester feedback. Campgrounds that share a name, and saved stops on the map.
// The listings these tests search for come from the published data, which a weekly refresh changes. Each is chosen by
// the property the test needs, and the reviewed listing is used while it still has it. A run-time skip fails CI.
const dataFile=name=>JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'../../data',name),'utf8'));
const stateFile=dataFile('campsites/site-states.json');
const searchKey=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const once=make=>{let value;return ()=>value??=make();};
const placed=once(()=>{
  const resolve=require('../../data-quality.js').siteStateResolver(stateFile,dataFile('places-us.json').places);
  const cities=new Set(dataFile('places-us.json').places.flatMap(p=>[p.name,...(p.aliases||[])]).map(searchKey));
  return dataFile('campsites/search-index.json').sites.map(site=>({...site,key:searchKey(site.name),state:resolve(site.id,site.lat,site.lng).state})).map(site=>({...site,city:cities.has(site.key)}));
});
// The reviewed listing, else the first that fits. A preference narrows the choice only when something meets it.
const choose=(id,fits,what,prefers=()=>true)=>{
  const found=placed().filter(fits),best=found.filter(prefers),pool=best.length?best:found,site=pool.find(s=>s.id===id)||pool[0];
  if(!site)throw new Error('No published listing is '+what);return site;
};
// The state around Wyoming's straight borders, from latitude and longitude alone. It does not use the site's state file
// or its boundaries, so a fault there cannot choose the listing and also supply the answer. '' near a line or elsewhere.
function stateByLines(lat,lng){
  const within=(s,n,w,e)=>lat>s&&lat<n&&lng>w&&lng<e;
  if(within(41.01,44.99,-111.04,-104.07))return 'WY';
  if(within(42.01,44.4,-112,-111.06))return 'ID';
  if(within(43.01,45,-104.03,-98))return 'SD';
  if(within(41.01,42.99,-104.03,-98))return 'NE';
  if(within(37.01,40.99,-109.04,-102.06))return 'CO';
  if(within(37.01,40.99,-113,-109.07))return 'UT';
  if(within(45.02,48.9,-111,-104.06))return 'MT';
  return '';
}
const byKey=once(()=>Map.groupBy(placed(),s=>s.key));
// A campground well inside Wyoming, and in Wyoming's own file, whose name is used once in Wyoming and again in other states.
const shared=once(()=>choose('osm:node:4988753123',s=>s.state==='WY'&&s.states.includes('WY')&&stateByLines(s.lat,s.lng)==='WY'&&/^[a-z ]+ campground$/i.test(s.name)&&s.lng>-109.5&&s.lng<-105.5&&s.lat>42.5&&s.lat<44.6
  &&byKey().get(s.key).filter(o=>o.states.includes('WY')||o.state==='WY').length===1&&byKey().get(s.key).some(o=>o.state&&o.state!=='WY'),'a Wyoming campground with a shared name'));
const sharedView=()=>({lat:Math.round(shared().lat*10)/10,lng:Math.round(shared().lng*10)/10,zoom:9});
// Serves the real state file with some listings placed in another state. Since 2.69.0 each record is filed once, in the
// state it stands in, so the published data no longer has such listings to choose from. The app still has to answer from
// the state file and not from the listing's own files, because a move that would hide a listing is held.
async function placeIn(page,...moves){
  const moved=new Set(moves.flatMap(([,ids])=>ids)),exceptions=Object.fromEntries(Object.entries(stateFile.exceptions).map(([code,list])=>[code,list.filter(id=>!moved.has(id))]));
  for(const [state,ids] of moves)exceptions[state]=[...(exceptions[state]||[]),...ids];
  await page.route('**/data/campsites/site-states.json',route=>route.fulfill({json:{...stateFile,exceptions}}));
}
// A campground in Wyoming's file, with no other listing of that name in Wyoming, and the state the test places it in. A
// state that has the same name again is preferred, so the search has several matches to list.
const acrossBorder=once(()=>{
  const site=choose('osm:node:4988753123',s=>s.states.includes('WY')&&s.state==='WY'&&/^[a-z ]+ campground$/i.test(s.name)&&byKey().get(s.key).length<=8
    &&placed().filter(o=>o.key.includes(s.key)&&(o.states.includes('WY')||o.state==='WY')).length===1
    &&byKey().get(s.key).some(o=>o.state&&o.state!=='WY'&&placed().every(p=>p.state!==o.state||!p.key.includes(s.key)||p.name===s.name)),'a Wyoming campground whose name another state uses too');
  const state=byKey().get(site.key).find(o=>o.state&&o.state!=='WY'&&placed().every(p=>p.state!==o.state||!p.key.includes(site.key)||p.name===site.name)).state;
  return {...site,state};
});
// A listing far from Wyoming, found by the start of its name alone, in one state and nationwide.
const longName=once(()=>choose('osm:way:1446277578',s=>{
  const start=s.key.split(' ').slice(0,-1).join(' ');
  return s.state&&!s.city&&s.states.length===1&&s.states[0]===s.state&&/^[a-z]{4,}(?: [a-z]{4,}){3}$/i.test(s.name)&&s.lng>-100&&placed().every(o=>o.id===s.id||!o.key.includes(start));
},'found by the start of its name alone'));
const wyoming={lat:44.3,lng:-106.9,zoom:9};
const siteChoices=page=>page.locator('#search-results').getByRole('button',{name:/ · Campsite/});
test('2.67.0: campsite matches that share a name each show their state and nearest city',async({page})=>{
  await ready(page,wyoming);
  const box=page.locator('#destination');
  await box.fill('south fork campground');await box.press('Enter');
  const choices=siteChoices(page);
  await expect(choices.first()).toBeVisible({timeout:40000});
  const labels=await choices.allInnerTexts();
  expect(labels.length).toBeGreaterThan(3);
  // Every row says where it is. A row outside every state boundary would name only its nearest city.
  for(const label of labels)expect(label).toMatch(/ · Campsite · (?:[A-Z]{2}, )?\d+ mi from .+/);
  // The listing named exactly as typed comes before names that only contain it.
  expect(labels[0]).toMatch(/^South Fork Campground · Campsite · /);
  expect(new Set(labels.map(label=>label.match(/ · Campsite · ([A-Z]{2}), /)?.[1]).filter(Boolean)).size).toBeGreaterThan(3);
  const hint=page.locator('#search-results .kt-search-hint');
  await expect(hint).toContainText(/Showing 8 of \d+ campsite names\./);
  await expect(hint).toContainText('Add a state to narrow campsite names');
  // The states shown are the ones the published state file gives, not the listing's state files.
  const agrees=await page.evaluate(async labels=>{
    const [index,states,places]=await Promise.all([KampTrailData.loadSearchIndex(),fetch('data/campsites/site-states.json').then(r=>r.json()),fetch('data/places-us.json').then(r=>r.json())]);
    const resolve=DataQuality.siteStateResolver(states,places.places);
    const want=index.sites.filter(s=>s.name==='South Fork Campground').map(s=>{const w=resolve(s.id,s.lat,s.lng);return w.state+', '+Math.max(1,Math.round(w.near.miles))+' mi from '+w.near.place.name;});
    return labels.filter(l=>l.startsWith('South Fork Campground · ')).every(l=>want.some(w=>l.endsWith(' · '+w)||l.includes(' · '+w+', ')));
  },labels);
  expect(agrees).toBe(true);
});

test('2.67.0: a campground name with a state lists it while typing and opens it on Search',async({page})=>{
  await ready(page,{lat:42.65,lng:-73.75,zoom:8});
  const box=page.locator('#destination');
  // Wyoming is not loaded in an Albany view. The name with a state loads the national name list without a press.
  await box.fill(shared().key+', wy');
  const choices=siteChoices(page);
  await expect(choices.first()).toBeVisible({timeout:40000});
  for(const label of await choices.allInnerTexts()){expect(label).toMatch(/ · Campsite · WY, \d+ mi from /);expect(searchKey(label.split(' · ')[0])).toContain(shared().key);}
  for(const query of [shared().key+', wy',shared().name+', Wyoming',shared().key+' wy']){
    await box.fill(query);await box.press('Enter');
    await expect(page.locator('#toast')).toContainText(new RegExp('Opened '+shared().name+' · Campsite · WY, \\d+ mi from '),{timeout:40000});
    const popup=page.locator('.kt-site-popup');
    await expect(popup).toBeVisible({timeout:40000});
    await expect(popup.locator('h2,h3,strong').first()).toContainText(shared().name);
    const where=await page.evaluate(()=>{const id=document.querySelector('.kt-site-popup').dataset.ktPlaceId,site=KampTrailData.getCampsiteById(id);return site.geometry.coordinates;});
    // Inside Wyoming's box, well away from every border.
    expect(where[0]).toBeGreaterThan(-110);expect(where[0]).toBeLessThan(-105);expect(where[1]).toBeGreaterThan(42);expect(where[1]).toBeLessThan(44.9);
    await page.evaluate(()=>document.querySelector('#map .leaflet-popup-close-button')?.click());
  }
  // A city with its state still opens the city, and loads no campsite it did not ask for.
  await box.fill('Albany, NY');await box.press('Enter');
  await expect(page.locator('#toast')).toContainText('Opened Albany, NY · City');
});

// Review findings 7 and 8: a state is shown, and a state-qualified match opened, only with a verified state file.
const noState=/ · Campsite · \d+ mi from .+, [A-Z]{2}$/;
async function unverifiedSearch(page){
  const box=page.locator('#destination'),popup=page.locator('.kt-site-popup'),toast=page.locator('#toast');
  // Typing, before the national name list has loaded: loaded listings are named without a state.
  await box.fill(shared().key);
  const choices=siteChoices(page);
  await expect(choices.first()).toBeVisible({timeout:40000});
  expect(await page.evaluate(()=>window.KampTrailSearchRegions instanceof Map)).toBe(false);
  for(const label of await choices.allInnerTexts()){expect(label).toMatch(noState);expect(label).not.toContain('· TX,');}
  expect(await page.evaluate(()=>KampTrailSearchState.verified())).toBe(false);
  // A name with a state still narrows by the state's files, says so, and opens nothing by itself.
  await box.fill(shared().key+', wy');await box.press('Enter');
  await expect(toast).toContainText('The state could not be confirmed. Check the result before you open it.',{timeout:40000});
  await expect(page.locator('#search-results .kt-search-hint')).toContainText('State not confirmed for these results.');
  await expect(choices.first()).toBeVisible();
  for(const label of await choices.allInnerTexts())expect(label).toMatch(noState);
  await expect(toast).not.toContainText('Opened');await expect(popup).toHaveCount(0);
  // The visitor can still choose it.
  await choices.first().click();
  await expect(popup).toBeVisible({timeout:40000});
  await page.evaluate(()=>document.querySelector('#map .leaflet-popup-close-button')?.click());
  // After the name list has loaded the answer is the same.
  await box.fill(shared().key);await box.press('Enter');
  await expect(choices.first()).toBeVisible({timeout:40000});
  for(const label of await choices.allInnerTexts())expect(label).toMatch(noState);
}
test('2.67.0: without the state file no state is shown and a name with a state is listed, not opened',async({page})=>{
  await page.route('**/data/campsites/site-states.json',route=>route.fulfill({status:404,body:''}));
  await ready(page,sharedView());
  await unverifiedSearch(page);
});
test('2.67.0: a state file for another catalogue is never used, before or after the name list loads',async({page})=>{
  await page.route('**/data/campsites/site-states.json',route=>route.fulfill({json:{...stateFile,catalogue:'0'.repeat(64),boxes:{...stateFile.boxes,TX:[-180,-90,180,90]},exceptions:{TX:[shared().id]}}}));
  await ready(page,sharedView());
  await unverifiedSearch(page);
});
test('2.67.0: when the catalogue hash cannot be computed the real state file is not trusted',async({page})=>{
  // Only the catalogue hash fails: the text hashed is the list of source file hashes. Other integrity checks run.
  await page.addInitScript(()=>{const real=crypto.subtle.digest.bind(crypto.subtle);crypto.subtle.digest=(algorithm,bytes)=>{let text='';try{text=new TextDecoder().decode(bytes).slice(0,40);}catch{}return text.startsWith('{"data/campsites/')?Promise.reject(new Error('digest unavailable')):real(algorithm,bytes);};});
  await ready(page,sharedView());
  await unverifiedSearch(page);
});
test('2.67.0: a state file that matches the name list but not the catalogue metadata is not used',async({page})=>{
  // The metadata the map loaded describes other source files than the state file was built from.
  await ready(page,sharedView());
  await page.evaluate(()=>{const real=KampTrailData.getCatalogueSources();KampTrailData.getCatalogueSources=()=>({...real,'data/campsites/WY_merged.geojson':'f'.repeat(64)});});
  await unverifiedSearch(page);
});
test('2.67.0: a campground in Wyoming\'s file that sits in another state: a verified search finds it only under its own state',async({page})=>{
  await placeIn(page,[acrossBorder().state,[acrossBorder().id]]);
  await ready(page,wyoming);
  const box=page.locator('#destination'),toast=page.locator('#toast'),popup=page.locator('.kt-site-popup');
  const record=acrossBorder();
  await box.fill(record.name+', WY');await box.press('Enter');
  await page.waitForFunction(()=>window.KampTrailSearchRegions instanceof Map);
  await expect(page.locator('#search-results')).toContainText('No match.',{timeout:40000});
  expect(await page.evaluate(()=>KampTrailSearchState.verified())).toBe(true);
  await expect(siteChoices(page)).toHaveCount(0);
  await expect(toast).not.toContainText('Opened');await expect(popup).toHaveCount(0);
  // Under its own state it is listed with that state's other campgrounds of that name, each with its nearest city.
  await box.fill(record.name+', '+record.state);await box.press('Enter');
  const choices=siteChoices(page);
  const want=await page.evaluate(async ({name,state})=>{const [index,states,places]=await Promise.all([KampTrailData.loadSearchIndex(),fetch('data/campsites/site-states.json').then(r=>r.json()),fetch('data/places-us.json').then(r=>r.json())]);const resolve=DataQuality.siteStateResolver(states,places.places);
    return index.sites.filter(s=>s.name===name).map(s=>({id:s.id,...resolve(s.id,s.lat,s.lng)})).filter(w=>w.state===state).map(w=>({id:w.id,label:name+' · Campsite · '+state+', '+Math.max(1,Math.round(w.near.miles))+' mi from '+w.near.place.name+(w.near.place.state===state?'':', '+w.near.place.state)}));},{name:record.name,state:record.state});
  expect(want.map(w=>w.id)).toContain(record.id);
  // Several are listed. A whole name used once in the state opens by itself.
  if(want.length>1){
    await expect(choices).toHaveCount(want.length,{timeout:40000});
    expect((await choices.allInnerTexts()).sort()).toEqual(want.map(w=>w.label).sort());
    await choices.filter({hasText:want.find(w=>w.id===record.id).label}).first().click();
  }else await expect(toast).toContainText('Opened '+want[0].label,{timeout:40000});
  await expect(popup).toBeVisible({timeout:40000});
});
test('2.67.0: the same campground without the state file is listed under Wyoming\'s files and never opened for the visitor',async({page})=>{
  await page.route('**/data/campsites/site-states.json',route=>route.fulfill({status:404,body:''}));
  await ready(page,wyoming);
  const box=page.locator('#destination'),toast=page.locator('#toast'),popup=page.locator('.kt-site-popup');
  // The national name list is loaded first.
  const name=acrossBorder().name;await page.evaluate(()=>KampTrailData.loadSearchIndex().then(()=>null));
  await box.fill(name+', WY');await box.press('Enter');
  await expect(toast).toContainText('The state could not be confirmed. Check the result before you open it.',{timeout:40000});
  const choices=siteChoices(page);
  await expect(choices).toHaveCount(1);
  await expect(choices).toHaveText(noState);
  await page.waitForTimeout(1500);
  await expect(popup).toHaveCount(0);await expect(toast).not.toContainText('Opened');
});
test('2.67.0: a broad name in one state searches the city list only for listings that could be in that state',async({page})=>{
  await ready(page,sharedView());
  const box=page.locator('#destination');
  await box.fill(shared().key+', wy');await box.press('Enter');
  await expect(page.locator('.kt-site-popup')).toBeVisible({timeout:40000});
  const counts=await page.evaluate(async()=>{
    const index=(await KampTrailData.loadSearchIndex()).sites,norm=s=>String(s).toLowerCase();
    const named=index.filter(s=>norm(s.name).includes('campground')).length;
    const real=DataQuality.nearestPlace;let calls=0;DataQuality.nearestPlace=(...args)=>{calls++;return real(...args);};
    const input=document.getElementById('destination');input.value='campground, ca';
    document.getElementById('search-form').requestSubmit();
    const listed=()=>new Promise(resolve=>{const wait=()=>{const rows=[...document.querySelectorAll('#search-results button')];rows.length&&rows.every(b=>b.textContent.includes(' · CA, '))&&!document.getElementById('search-results').hidden?resolve():setTimeout(wait,20);};wait();});
    await listed();
    const first=calls;calls=0;
    document.getElementById('search-results').replaceChildren();
    document.getElementById('search-form').requestSubmit();
    await listed();
    DataQuality.nearestPlace=real;
    return {named,first,repeat:calls,labels:[...document.querySelectorAll('#search-results button')].map(b=>b.textContent)};
  });
  expect(counts.named).toBeGreaterThan(8000);
  // California's box holds a fraction of the country's campgrounds. Every other listing is ruled out for free.
  expect(counts.first).toBeGreaterThan(0);expect(counts.first).toBeLessThan(counts.named/3);
  // A repeated search finds no city again.
  expect(counts.repeat).toBe(0);
  expect(counts.labels.length).toBe(8);
  for(const label of counts.labels)expect(label).toMatch(/ · Campsite · CA, /);
});

// Second review of 2.67.0 (head c727c07). Findings 7 and 8, and the counts.
const searchIndexURL='**/data/campsites/search-index.json';
// The real name list, with the source hash of Wyoming's file changed: it no longer describes the loaded catalogue.
async function mismatchedIndex(page,gate=null){
  const index=dataFile('campsites/search-index.json');index.source_sha256['data/campsites/WY_merged.geojson']='f'.repeat(64);const body=JSON.stringify(index);
  await page.route(searchIndexURL,async route=>{if(gate)await gate;await route.fulfill({contentType:'application/json',body});});
}
const verified=page=>page.evaluate(()=>KampTrailSearchState.verified());
const labelsOf=page=>siteChoices(page).allInnerTexts();
const claimed=/ · Campsite · [A-Z]{2}, /;
// Results of the real matching rules on the committed data, worked out here without the app's search code.
// Two RIDB records at the reviewed Crowley Lake pin give one choice if both match.
// Compute independently of displayPins. The separate OSM record must still count.
function countedChoices(rows){
  const ids=new Set(rows.map(s=>s.id));
  return ids.has('ridb:14901')&&ids.has('ridb:10007462')?rows.filter(s=>s.id!=='ridb:10007462'):rows;
}
function inState(name,state){
  const DataQuality=require('../../data-quality.js'),index=dataFile('campsites/search-index.json').sites,resolve=DataQuality.siteStateResolver(stateFile,dataFile('places-us.json').places);
  const key=s=>String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  return countedChoices(index.filter(s=>name.length<3?key(s.name).split(' ').includes(name):key(s.name).includes(name)).filter(s=>resolve(s.id,s.lat,s.lng).state===state));
}
const missing=page=>page.route('**/data/campsites/site-states.json',route=>route.fulfill({status:404,body:''}));
const wrongCatalogue=page=>page.route('**/data/campsites/site-states.json',route=>route.fulfill({json:{...stateFile,catalogue:'0'.repeat(64)}}));

// A published listing far from the map, so opening it needs the national name list.
const cosby=once(()=>choose('osm:way:1107154601',s=>s.lng>-90&&s.states.every(code=>!['WY','MT','ID','UT','CO','NE','SD'].includes(code)),'east of the Mississippi').id);
for(const [path,seed,load] of [
  ['a shared link',()=>[],page=>page.evaluate(id=>{location.hash='site='+encodeURIComponent(id);},cosby())],
  ['a saved stop',()=>[{id:cosby(),feature:null,note:'',arrive:'',depart:''}],async()=>{}]
])test('2.67.0: a mismatched name list loaded by '+path+' takes the state off matches already on screen',async({page})=>{
  let release;const gate=new Promise(resolve=>{release=resolve;});
  await mismatchedIndex(page,gate);
  await page.addInitScript(stops=>{if(stops.length)localStorage.setItem('kt_trip',JSON.stringify(stops));},seed());
  // Nothing in this test searches before the list is asked for: the link or the saved stop asks for it.
  const asked=page.waitForRequest(searchIndexURL);
  await ready(page,sharedView());
  const box=page.locator('#destination');
  await box.fill(shared().key);
  await expect(siteChoices(page).first()).toHaveText(claimed);
  expect(await verified(page)).toBe(true);
  expect(await page.evaluate(id=>!!KampTrailData.getCampsiteById(id),cosby()),'the listing asked for is not loaded yet').toBe(false);
  await load(page);await asked;
  expect(await verified(page)).toBe(true);
  release();
  await expect.poll(()=>verified(page),{timeout:40000}).toBe(false);
  for(const label of await labelsOf(page))expect(label).toMatch(noState);
  // Typing again, and Search, claim nothing either.
  await box.fill(shared().key.slice(0,-1));await expect(siteChoices(page).first()).toHaveText(noState);
  await box.fill(shared().key+', wy');await box.press('Enter');
  await expect(page.locator('#toast')).toContainText('The state could not be confirmed.',{timeout:40000});
  for(const label of await labelsOf(page))expect(label).toMatch(noState);
});
test('2.67.0: a focused match loses its state and keeps focus when a delayed name list does not match',async({page})=>{
  let release;const gate=new Promise(resolve=>{release=resolve;});
  await mismatchedIndex(page,gate);
  await ready(page,sharedView());
  const box=page.locator('#destination'),asked=page.waitForRequest(searchIndexURL);
  await box.fill(shared().key+', wy');
  await expect(siteChoices(page).first()).toHaveText(claimed);
  await asked;
  await box.press('ArrowDown');
  const first=siteChoices(page).first();
  await expect(first).toBeFocused();
  await first.evaluate(node=>{window.__focused=node;});
  release();
  await expect.poll(()=>verified(page),{timeout:40000}).toBe(false);
  await expect(first).toHaveText(noState);
  expect(await page.evaluate(()=>document.activeElement===window.__focused&&window.__focused.isConnected)).toBe(true);
  for(const label of await labelsOf(page))expect(label).toMatch(noState);
  await expect(page.locator('#search-results .kt-search-hint')).toContainText('State not confirmed for these results.');
  // The visitor's own choice still opens it.
  await page.keyboard.press('Enter');
  await expect(page.locator('.kt-site-popup')).toBeVisible({timeout:40000});
  await expect(page.locator('#toast')).not.toContainText(claimed);
});
test('2.67.0: a catalogue reset takes the state off a focused match, and an answer from before it changes nothing',async({page})=>{
  let release;const gate=new Promise(resolve=>{release=resolve;});
  await page.route(searchIndexURL,async route=>{await gate;await route.continue();});
  await ready(page,sharedView());
  const box=page.locator('#destination'),asked=page.waitForRequest(searchIndexURL);
  await box.fill(shared().key+', wy');
  const first=siteChoices(page).first();
  await expect(first).toHaveText(claimed);await asked;
  await box.press('ArrowDown');await expect(first).toBeFocused();
  // The new catalogue describes other source files than the state file and the held name list.
  await page.route('**/data/campsites/index.json',async route=>{const index=dataFile('campsites/index.json');index.source_sha256['data/campsites/AK_merged.geojson']='1'.repeat(64);await route.fulfill({json:index});});
  await page.evaluate(()=>{window.__reset=KampTrailData.retryHistory().catch(()=>{});});
  await expect(first).toHaveText(noState);await expect(first).toBeFocused();
  release();await page.evaluate(()=>window.__reset);
  await page.waitForTimeout(500);
  expect(await verified(page)).toBe(false);
  for(const label of await labelsOf(page))expect(label).toMatch(noState);
});
test('2.67.0: verification lost while a match is opening stops the automatic opening',async({page})=>{
  await ready(page,{lat:42.65,lng:-73.75,zoom:8});
  await page.evaluate(()=>{const real=KampTrailData.loadStates;KampTrailData.loadStates=async states=>{const done=await real(states);if(states.includes('WY'))KampTrailData.getVerifiedSiteStates=()=>null;return done;};});
  const box=page.locator('#destination');
  await box.fill(shared().key+', wy');await box.press('Enter');
  await expect(page.locator('#toast')).toContainText('The state could not be confirmed.',{timeout:40000});
  await expect(siteChoices(page).first()).toHaveText(noState);
  await expect(page.locator('.kt-site-popup')).toHaveCount(0);
});

for(const [kind,setup] of [['verified',null],['missing',missing],['mismatched',wrongCatalogue]])
test('2.67.0: a one or two letter name with a state lists only that state and opens nothing, state file '+kind,async({page})=>{
  if(setup)await setup(page);
  await ready(page,wyoming);
  const box=page.locator('#destination'),toast=page.locator('#toast'),popup=page.locator('.kt-site-popup'),results=page.locator('#search-results');
  for(const [query,state,wrong] of [['RV, ME','ME','Tiny Cabins/ RV Memorial Camp'],['RV, MI','MI','RV Midland'],['RV, WI','WI','RV with Hookups'],['RV, OR','OR','RV Orla'],['K, WY','WY','']]){
    await box.fill(query);await box.press('Enter');
    await expect(results).toBeVisible({timeout:40000});
    await expect(results).toContainText('Type more of the campground name.',{timeout:40000});
    const labels=await labelsOf(page);
    if(wrong)expect(labels.join('\n')).not.toContain(wrong);
    if(kind==='verified'){
      const want=inState(query.split(',')[0].toLowerCase(),state);
      expect(labels.length).toBe(Math.min(8,want.length));
      for(const label of labels)expect(label).toContain(' · Campsite · '+state+', ');
      if(want.length>8)await expect(results).toContainText('Showing 8 of '+want.length+' campsite names.');
    }else{
      for(const label of labels)expect(label).toMatch(noState);
      if(labels.length)await expect(results).toContainText('State not confirmed for these results.');
    }
    await page.waitForTimeout(400);
    await expect(popup).toHaveCount(0);await expect(toast).not.toContainText('Opened');
  }
  // The same words without a comma are a name search. Its lone match in Kentucky is listed, not opened.
  await box.fill('rv me');await box.press('Enter');
  await expect(siteChoices(page).first()).toBeVisible();
  await page.waitForTimeout(400);
  await expect(popup).toHaveCount(0);await expect(toast).not.toContainText('Opened');
});
for(const [kind,setup] of [['verified',null],['missing',missing],['mismatched',wrongCatalogue]])
test('2.67.0: a city with its state opens the city, state file '+kind,async({page})=>{
  if(setup)await setup(page);
  await ready(page,wyoming);
  const box=page.locator('#destination');
  for(const city of ['Casper, WY','Cody, WY','Albany, NY']){
    await box.fill(city);await box.press('Enter');
    await expect(page.locator('#toast')).toContainText('Opened '+city+' · City',{timeout:40000});
    // The label of the city before it fades out first.
    await expect(page.locator('#map .kt-search-pin-label')).toHaveCount(1);
    await expect(page.locator('#map .kt-search-pin-label')).toHaveText(city);
    await expect(page.locator('.kt-site-popup')).toHaveCount(0);
  }
  expect(await verified(page)).toBe(kind==='verified');
});
test('2.67.0: the count for a name in a state is the number of such listings in that state',async({page})=>{
  await ready(page,wyoming);
  const box=page.locator('#destination'),hint=page.locator('#search-results .kt-search-hint');
  for(const [query,name,state] of [['campground, ca','campground','CA'],['campground, tx','campground','TX'],['fork, wy','fork','WY']]){
    const want=inState(name,state).length;
    await box.fill(query);await box.press('Enter');
    if(want>8)await expect(hint).toContainText('Showing 8 of '+want+' campsite names.',{timeout:40000});
    else await expect(siteChoices(page)).toHaveCount(want,{timeout:40000});
    for(const label of await labelsOf(page))expect(label).toContain(' · Campsite · '+state+', ');
  }
});


// Third review of 2.67.0 (head 1e8ea3f).
const metadataURL='**/data/campsites/index.json';
// Resets the catalogue, holds its new metadata and then the hash of it (made by checkMetadata), and sends one search.
// The state file and the national name list both finish before the state can be confirmed. Nothing is searched again.
async function searchBeforeMetadata(page,query){
  await page.addInitScript(()=>{
    const real=crypto.subtle.digest.bind(crypto.subtle);window.__hash=null;
    crypto.subtle.digest=async(...args)=>{if(window.__hash&&new Error().stack.includes('checkMetadata'))await window.__hash;return real(...args);};
  });
  await ready(page,wyoming);
  let metadata;const gate=new Promise(resolve=>{metadata=resolve;});
  await page.route(metadataURL,async route=>{await gate;await route.continue();});
  await page.evaluate(()=>{window.__hash=new Promise(resolve=>{window.__release=resolve;});KampTrailData.retryHistory().catch(()=>{});});
  const states=page.waitForResponse('**/data/campsites/site-states.json'),box=page.locator('#destination');
  await box.fill(query);await box.press('Enter');
  await states;await page.waitForTimeout(500);metadata();
  await page.waitForFunction(()=>KampTrailData.getSearchIndex());await page.waitForTimeout(1000);
  expect(await verified(page)).toBe(false);
  await expect(page.locator('.kt-site-popup')).toHaveCount(0);
  await page.evaluate(()=>window.__release());
  await expect.poll(()=>verified(page),{timeout:40000}).toBe(true);
}
test('2.67.0: a search sent before the catalogue metadata arrives ends without a listing in another state',async({page})=>{
  await placeIn(page,[acrossBorder().state,[acrossBorder().id]]);
  await searchBeforeMetadata(page,acrossBorder().name+', WY');
  const results=page.locator('#search-results');
  await expect(results).toContainText('No match.');
  await expect(siteChoices(page)).toHaveCount(0);await expect(results).not.toContainText('State not confirmed');
  await expect(page.locator('#toast.show')).toHaveCount(0);await expect(page.locator('.kt-site-popup')).toHaveCount(0);
});
test('2.67.0: a count sent before the catalogue metadata arrives is the count in the state',async({page})=>{
  await searchBeforeMetadata(page,'campground, ca');
  const hint=page.locator('#search-results .kt-search-hint');
  await expect(hint).toContainText('Showing 8 of '+inState('campground','CA').length+' campsite names.');
  await expect(hint).not.toContainText('State not confirmed');
  for(const label of await labelsOf(page))expect(label).toContain(' · Campsite · CA, ');
});
test('2.67.0: matches on screen are found again when a mismatched catalogue is replaced by the right one',async({page})=>{
  // Three campgrounds in California's file are placed in Nevada, so the count from California's file and the confirmed
  // count differ: the page must show the first with a warning, and the second only after the state file is trusted.
  const listed=countedChoices(placed().filter(s=>s.states.includes('CA')&&s.key.includes('campground'))),away=listed.filter(s=>s.state==='CA'&&s.id!=='ridb:14901').slice(0,3).map(s=>s.id);
  const confirmed=inState('campground','CA').length-away.length;
  expect(away).toHaveLength(3);expect(confirmed).toBeGreaterThan(8);expect(listed.length).not.toBe(confirmed);
  await placeIn(page,['NV',away],[acrossBorder().state,[acrossBorder().id]]);
  const wrong=dataFile('campsites/index.json');wrong.source_sha256['data/campsites/AK_merged.geojson']='1'.repeat(64);
  await page.route(metadataURL,route=>route.fulfill({json:wrong}));
  await ready(page,wyoming);
  const box=page.locator('#destination'),results=page.locator('#search-results'),hint=results.locator('.kt-search-hint');
  const recover=async()=>{await page.unroute(metadataURL);await page.evaluate(async()=>{await KampTrailData.retryHistory();});};
  await box.fill('campground, ca');await box.press('Enter');
  await expect(hint).toContainText('State not confirmed for these results.',{timeout:40000});
  await expect(hint).toContainText('Showing 8 of '+listed.length+' campsite names.',{timeout:40000});
  await expect(hint).not.toContainText(' of '+confirmed+' campsite names.');
  await recover();
  await expect(hint).toContainText('Showing 8 of '+confirmed+' campsite names.',{timeout:40000});
  await expect(hint).not.toContainText('State not confirmed');
  // The same for a match that turns out to be in another state. It had keyboard focus, which goes back to the box.
  await page.route(metadataURL,route=>route.fulfill({json:wrong}));await page.evaluate(async()=>{await KampTrailData.retryHistory();});
  await box.fill(acrossBorder().name+', WY');await box.press('Enter');
  await expect(siteChoices(page).first()).toBeVisible({timeout:40000});
  await expect(page.locator('#toast')).toContainText('The state could not be confirmed.');
  await box.press('ArrowDown');await expect(siteChoices(page).first()).toBeFocused();
  await recover();
  await expect(results).toContainText('No match.',{timeout:40000});await expect(siteChoices(page)).toHaveCount(0);
  await expect(box).toBeFocused();await expect(page.locator('#toast.show')).toHaveCount(0);
});
test('2.67.0: keyboard focus stays on the same listing when the matches around it are found again',async({page})=>{
  const wrong=dataFile('campsites/index.json');wrong.source_sha256['data/campsites/AK_merged.geojson']='1'.repeat(64);
  await page.route(metadataURL,route=>route.fulfill({json:wrong}));
  await ready(page,wyoming);
  const box=page.locator('#destination');
  await box.fill('fork, wy');await box.press('Enter');
  await expect(page.locator('#toast')).toContainText('Several places match.',{timeout:40000});
  // A listing that is in Wyoming and stays on the list, with others around it that may not.
  const kept=inState('fork','WY').map(s=>s.name),labels=await labelsOf(page),at=labels.findIndex((label,i)=>i>0&&kept.includes(label.split(' · ')[0]));
  expect(at).toBeGreaterThan(0);
  await box.press('ArrowDown');for(let i=0;i<at;i++)await page.keyboard.press('ArrowDown');
  await expect(siteChoices(page).nth(at)).toBeFocused();
  await page.evaluate(()=>{window.__focused=document.activeElement;});
  await page.unroute(metadataURL);await page.evaluate(async()=>{await KampTrailData.retryHistory();});
  await expect.poll(()=>verified(page),{timeout:40000}).toBe(true);
  await expect.poll(async()=>(await labelsOf(page)).every(label=>label.includes(' · Campsite · WY, ')),{timeout:20000}).toBe(true);
  expect(await page.evaluate(()=>window.__focused.isConnected&&document.activeElement===window.__focused)).toBe(true);
  expect((await page.evaluate(()=>window.__focused.textContent)).split(' · ')[0]).toBe(labels[at].split(' · ')[0]);
});
test('2.67.0: a replaced name list never becomes the search list, whichever answer arrives last',async({page})=>{
  await ready(page,wyoming);
  let release,asked=0;const gate=new Promise(resolve=>{release=resolve;}),old=dataFile('campsites/search-index.json');
  old.sites=old.sites.slice(0,1);old.source_sha256={'data/campsites/WY_merged.geojson':'f'.repeat(64)};old.history_sha256='0'.repeat(64);
  await page.route(searchIndexURL,async route=>{if(asked++)return route.continue();await gate;await route.fulfill({json:old}).catch(()=>{});});
  const box=page.locator('#destination'),first=page.waitForRequest(searchIndexURL);
  await box.fill('campground, ca');await box.press('Enter');await first;
  await page.evaluate(async()=>{await KampTrailData.loadSearchIndex(true);});release();
  await expect(page.locator('#search-results .kt-search-hint')).toContainText('Showing 8 of '+inState('campground','CA').length+' campsite names.',{timeout:40000});
  await page.waitForTimeout(500);
  const state=await page.evaluate(async()=>{const url=new URL('data/campsites/search-index.json',location.href).href,copy=await (await caches.match(url)).json();
    return {regions:KampTrailSearchRegions.size,current:KampTrailData.getSearchIndex().sites.length,saved:copy.sites.length,history:KampTrailData.getLoadStatus().history};});
  expect(state.regions).toBe(state.current);expect(state.saved).toBeGreaterThan(1000);expect(state.current).toBeGreaterThan(1000);expect(state.history).toBe('ready');
});
test('2.67.0: a catalogue reset clears the map areas, and any later load of the name list fills them again',async({page})=>{
  await ready(page,wyoming);
  const size=()=>page.evaluate(()=>window.KampTrailSearchRegions?.size??0);
  // Loaded by something other than the search box, which keeps suggesting nearby listings from the ones on the map.
  const total=await page.evaluate(async()=>(await KampTrailData.loadSearchIndex()).sites.length);
  expect(await size()).toBe(total);
  await page.locator('#destination').fill('campground');
  await expect(siteChoices(page).first()).toBeVisible({timeout:40000});
  const loaded=await page.evaluate(()=>KampTrailData.getAllCampsites().map(s=>s.properties.name));
  for(const label of await labelsOf(page))expect(loaded).toContain(label.split(' · ')[0]);
  await page.locator('#destination').press('Escape');
  expect(await page.evaluate(()=>{const done=KampTrailData.retryHistory();const left=window.KampTrailSearchRegions?.size??0;return done.then(()=>left);})).toBe(0);
  expect(await size()).toBe(0);
  await page.evaluate(async()=>{await KampTrailData.loadSearchIndex();});
  expect(await size()).toBe(total);
});
for(const [kind,setup] of [['verified',null],['missing',missing],['mismatched',wrongCatalogue]])
test('2.67.0: a city opens by itself only in the state that was typed and never for a short name, state file '+kind,async({page})=>{
  if(setup)await setup(page);
  await ready(page,wyoming);
  const box=page.locator('#destination'),toast=page.locator('#toast'),results=page.locator('#search-results'),pin=page.locator('#map .kt-search-pin');
  const cities=()=>results.getByRole('button').filter({hasText:' · City'}).allInnerTexts();
  for(const [query,state] of [['Morgantown, Virginia','VA'],['Wheeling, Virginia','VA'],['Morgantown Virginia','VA'],['Morgantown, VA','VA'],['Wichita, Arkansas','AR'],['Hi, TX','TX'],['E, AK','AK'],['Mt, SC','SC'],['Hi TX','TX'],['c','']]){
    await box.fill(query);await box.press('Enter');
    await expect(results).toBeVisible({timeout:40000});await expect(results).not.toHaveText('Loading…',{timeout:40000});
    await page.waitForTimeout(300);
    for(const city of state?await cities():[])expect(city,query).toContain(', '+state+' · City');
    if(/^(hi|e|mt),/i.test(query))await expect(results).toContainText('Type more of the campground name.');
    await expect(toast,query).not.toContainText('Opened');await expect(pin,query).toHaveCount(0);await expect(page.locator('.kt-site-popup')).toHaveCount(0);
  }
  for(const [query,city] of [['Morgantown, West Virginia','Morgantown, WV'],['Wheeling, WV','Wheeling, WV'],['Wheeling West Virginia','Wheeling, WV'],['Kansas City, Missouri','Kansas City, MO'],['Port Washington, NY','Port Washington, NY'],['Casper, Wyoming','Casper, WY']]){
    await box.fill(query);await box.press('Enter');
    await expect(toast).toContainText('Opened '+city+' · City',{timeout:40000});await expect(pin).toHaveCount(1);
  }
});

// Fourth review of 2.67.0 (head f2f035b).
for(const [kind,setup] of [['verified',null],['missing',missing],['mismatched',wrongCatalogue]])
test('2.67.0: initials with dots or spaces are a short name like RV and open nothing, state file '+kind,async({page})=>{
  if(setup)await setup(page);
  if(kind==='verified')await page.setViewportSize({width:390,height:844});
  await ready(page,wyoming);
  const box=page.locator('#destination'),toast=page.locator('#toast'),results=page.locator('#search-results');
  const ask=async query=>{
    await box.fill(query);await box.press('Enter');
    await expect(results).toContainText('Type more of the campground name.',{timeout:40000});await page.waitForTimeout(400);
    await expect(toast,query).not.toContainText('Opened');await expect(page.locator('.kt-site-popup')).toHaveCount(0);
    return labelsOf(page);
  };
  for(const [query,state,wrong] of [['R.V., LA','LA','Water View Premium Campsites'],['R V, MD','MD','River Valley Ranch'],['R.V., TN','TN','River View'],['R.V., MO','MO','Deer Valley Park']]){
    const labels=await ask(query);
    expect(labels.join('\n')).not.toContain(wrong);
    expect(labels).toEqual(await ask('RV, '+state));
  }
});
test('2.67.0: with a state, a campsite opens by itself only by its whole name',async({page})=>{
  await ready(page,wyoming);
  const box=page.locator('#destination'),toast=page.locator('#toast');
  const {name,key,state}=longName(),start=key.split(' ').slice(0,-1).join(' ');
  await box.fill(start+', '+state);await box.press('Enter');
  await expect(siteChoices(page)).toHaveCount(1,{timeout:40000});
  await expect(siteChoices(page)).toContainText(name+' · Campsite · '+state);
  await page.waitForTimeout(400);
  await expect(page.locator('.kt-site-popup')).toHaveCount(0);await expect(toast).not.toContainText('Opened');
  await box.fill(name+', '+state);await box.press('Enter');
  await expect(toast).toContainText('Opened '+name,{timeout:40000});
});
for(const focused of [true,false])
test('2.67.0: the count follows the national list when it arrives, '+(focused?'with':'without')+' a focused match',async({page})=>{
  // Listings from Wyoming's file, loaded with the map, that count as Utah's.
  const early=placed().filter(s=>s.states.includes('WY')&&s.state==='WY'&&s.key.includes('campground')).slice(0,6).map(s=>s.id);expect(early).toHaveLength(6);
  await placeIn(page,['UT',early]);
  let release;const gate=new Promise(resolve=>{release=resolve;});
  await page.route(searchIndexURL,async route=>{await gate;await route.continue();});
  await ready(page,wyoming);
  const box=page.locator('#destination'),hint=page.locator('#search-results .kt-search-hint'),total=inState('campground','UT').length+early.length;
  expect(total).toBeGreaterThan(100);
  await box.fill('campground, ut');
  await expect(siteChoices(page).first()).toBeVisible({timeout:40000});
  await expect(hint).not.toContainText(' of '+total+' campsite names.');
  if(focused){await box.press('ArrowDown');await expect(siteChoices(page).first()).toBeFocused();}
  release();
  await expect(hint).toContainText('Showing 5 of '+total+' campsite names.',{timeout:40000});
  if(focused)expect(await page.evaluate(()=>document.activeElement.id==='destination'||document.getElementById('search-results').contains(document.activeElement))).toBe(true);
  else await expect(box).toBeFocused();
});
test('2.67.0: a focused match that still qualifies keeps focus while the national list fills in around it',async({page})=>{
  // One listing from Wyoming's file, loaded with the map, that counts as Utah's, and a word of its name that one to four
  // listings in Utah's own file have too. All of them fit in the list of five.
  const named=(word,state)=>placed().filter(s=>s.state===state&&s.key.includes(word));
  const [early,word]=placed().filter(s=>s.states.includes('WY')&&s.state==='WY').flatMap(s=>s.key.split(' ').filter(w=>/^[a-z]{6,}$/.test(w)).map(w=>[s,w])).find(([,w])=>named(w,'WY').length===1&&named(w,'UT').length>0&&named(w,'UT').length<5);
  await placeIn(page,['UT',[early.id]]);
  let release;const gate=new Promise(resolve=>{release=resolve;});
  await page.route(searchIndexURL,async route=>{await gate;await route.continue();});
  await ready(page,wyoming);
  const box=page.locator('#destination');
  await box.fill(word+', ut');
  await expect(siteChoices(page).first()).toBeVisible({timeout:40000});
  const before=await siteChoices(page).count(),name=(await labelsOf(page))[0].split(' · ')[0];
  await box.press('ArrowDown');await page.evaluate(()=>{window.__focused=document.activeElement;});
  release();
  await expect.poll(()=>siteChoices(page).count(),{timeout:40000}).toBeGreaterThan(before);
  expect(await page.evaluate(()=>window.__focused.isConnected&&document.activeElement===window.__focused)).toBe(true);
  expect((await page.evaluate(()=>window.__focused.textContent)).split(' · ')[0]).toBe(name);
});
test('2.67.0: a search that failed to load the national list is answered when another part of the app loads it',async({page})=>{
  await page.route(searchIndexURL,route=>route.fulfill({status:503,body:''}));
  await ready(page,wyoming);
  const box=page.locator('#destination'),results=page.locator('#search-results');
  await box.fill(longName().name);await box.press('Enter');
  await expect(results).toContainText('No match.',{timeout:40000});
  await page.unroute(searchIndexURL);
  await page.evaluate(async()=>{await KampTrailData.loadSearchIndex();});
  await expect(siteChoices(page)).toHaveCount(1,{timeout:20000});await expect(results).not.toContainText('No match.');
});
test('2.67.0: city matches stay in the state that was typed, with a code and no comma too',async({page})=>{
  await ready(page,wyoming);
  const box=page.locator('#destination'),results=page.locator('#search-results'),toast=page.locator('#toast');
  const cities=()=>results.getByRole('button').filter({hasText:' · City'}).allInnerTexts();
  for(const [query,state] of [['Houston HI','HI'],['Detroit MO','MO'],['Miami MI','MI'],['West Virginia','WV']]){
    await box.fill(query);await expect(results.locator('.kt-search-hint')).toBeVisible({timeout:40000});
    for(const city of await cities())expect(city,query+' typed').toContain(', '+state+' · City');
    await box.press('Enter');await expect(results).toBeVisible({timeout:40000});await page.waitForTimeout(300);
    for(const city of await cities())expect(city,query).toContain(', '+state+' · City');
    await expect(toast,query).not.toContainText('Opened');
  }
  // State words that are part of a city's own name still find it, and an unfinished name is not taken for a state.
  for(const [query,city] of [['Port Washington','Port Washington, NY'],['Kansas City','Kansas City, MO'],['fort co','Fort Collins, CO']]){
    await box.fill(query);
    await expect(results.getByRole('button',{name:city+' · City'})).toBeVisible({timeout:40000});
  }
  await box.fill('Houston TX');await box.press('Enter');await expect(toast).toContainText('Opened Houston, TX · City',{timeout:40000});
});
test('2.67.0: a search normalizes each city name a fixed number of times',async({page})=>{
  await page.addInitScript(()=>{const real=String.prototype.normalize;window.__normalized=0;String.prototype.normalize=function(form){window.__normalized++;return real.call(this,form);};});
  await ready(page,wyoming);
  const places=dataFile('places-us.json').places,names=places.reduce((sum,p)=>sum+1+(p.aliases||[]).length,0);
  const box=page.locator('#destination'),hint=page.locator('#search-results .kt-search-hint');
  await box.fill('Sheridan');await expect(hint).toBeVisible({timeout:40000});
  const before=await page.evaluate(()=>window.__normalized);
  await box.fill('Gunnison');await expect(page.locator('#search-results').getByRole('button',{name:/^Gunnison/}).first()).toBeVisible({timeout:40000}).catch(()=>expect(hint).toBeVisible());
  const count=await page.evaluate(()=>window.__normalized)-before;
  // Every city name and alias once, its state twice, and a small fixed part.
  expect(count).toBeGreaterThan(0);expect(count).toBeLessThan(names+2*places.length+3000);
});
// The real service worker and the real loader, behind a server that holds each answer for the national name list.
for(const [bad,what] of [[false,'a valid'],[true,'an invalid']])
test('2.67.0: with the service worker, a replaced answer with '+what+' history is never saved when its replacement fails',async({browser,baseURL})=>{
  const http=require('node:http'),held=[];
  const server=http.createServer(async(request,response)=>{
    const answer=await fetch(new URL(request.url,baseURL)),type=answer.headers.get('content-type')||'text/plain';let body=Buffer.from(await answer.arrayBuffer()),status=answer.status;
    if(request.url.includes('/data/campsites/search-index.json')){
      const item={};item.wait=new Promise(resolve=>{item.answer=resolve;});held.push(item);const mode=await item.wait;
      if(mode==='fail'){status=503;body=Buffer.from('');}
      if(mode==='bad')body=Buffer.from(JSON.stringify({...JSON.parse(body),history_sha256:'0'.repeat(64)}));
    }
    response.on('error',()=>{});response.writeHead(status,{'Content-Type':type});response.end(body);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const context=await browser.newContext({serviceWorkers:'allow'});
  try{
    await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
    const page=await context.newPage(),origin='http://127.0.0.1:'+server.address().port+'/';
    await page.addInitScript(position=>localStorage.setItem('kt_last_position',JSON.stringify(position)),wyoming);
    const open=async()=>{await page.goto(origin,{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.KampTrailData?.getLoadStatus().totalSites>0&&!KampTrailData.getLoadStatus().loading);};
    await open();await page.evaluate(async()=>{await navigator.serviceWorker.ready;});await open();
    expect(await page.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
    const saved=()=>page.evaluate(async()=>{const copy=await caches.match(new URL('data/campsites/search-index.json',location.href).href);return copy?(await copy.json()).sites.length:null;});
    expect(await saved()).toBe(null);
    const start=(name,force)=>page.evaluate(([name,force])=>{window[name]=KampTrailData.loadSearchIndex(force).then(()=>'list',()=>'failed');},[name,force]);
    await start('A',false);await expect.poll(()=>held.length).toBe(1);
    await start('B',true);await expect.poll(()=>held.length).toBe(2);
    held[0].answer(bad?'bad':'good');await page.waitForTimeout(1500);held[1].answer('fail');
    expect(await page.evaluate(async()=>[await A,await B])).toEqual(['failed','failed']);
    await page.waitForTimeout(500);
    expect(await saved()).toBe(null);
    expect(await page.evaluate(()=>[KampTrailData.getLoadStatus().history,KampTrailData.getSearchIndex()])).toEqual(['ready',null]);
    // The next request is served and saved, and a later failure falls back to that copy.
    await start('C',false);await expect.poll(()=>held.length).toBe(3);held[2].answer('good');
    expect(await page.evaluate(()=>window.C)).toBe('list');expect(await saved()).toBeGreaterThan(30000);
    await start('D',true);await expect.poll(()=>held.length).toBe(4);held[3].answer('fail');
    expect(await page.evaluate(()=>window.D)).toBe('list');
  }finally{held.forEach(item=>item.answer('fail'));await context.close();server.closeAllConnections();server.close();}
});
test('2.67.0: a saved stop keeps a heart on the map at every zoom, after reload, and opens from the heart',async({page})=>{
  await ready(page,sharedView());
  const box=page.locator('#destination');
  await box.fill(shared().key+', wy');await box.press('Enter');
  const popup=page.locator('.kt-site-popup');
  await expect(popup).toBeVisible({timeout:40000});
  const hearts=page.locator('#map .kt-saved-heart');
  await expect(hearts).toHaveCount(0);
  const save=popup.locator('[data-kt-action="trip"]');
  await expect(save).toHaveText('Save stop');
  await save.click();
  await expect(page.locator('#kt-trip-drawer .kt-saved-note')).toContainText('Each saved stop shows as a heart on the map.');
  await page.locator('#kt-trip-close').click();
  await expect(hearts).toHaveCount(1);
  await expect(hearts).toHaveAttribute('title','Saved stop: '+shared().name);
  // The open popup now says the listing is saved.
  await expect(save).toHaveText('Saved');
  await expect(save).toHaveAttribute('aria-label','Saved. Open saved stops');
  // Review finding 10: popup markup written or replaced while the stop is saved reads Saved at once.
  const fresh=await page.evaluate(()=>{const id=document.querySelector('.kt-site-popup').dataset.ktPlaceId,site=KampTrailData.getCampsiteById(id),holder=document.createElement('div');holder.innerHTML=KampTrailData.popupHTML(site);const button=holder.querySelector('[data-kt-action="trip"]');return {text:button.textContent,label:button.getAttribute('aria-label'),saved:button.classList.contains('kt-saved-stop'),has:KampTrailTrip.hasStop(id)};});
  expect(fresh).toEqual({text:'Saved',label:'Saved. Open saved stops',saved:true,has:true});
  await page.evaluate(()=>{const content=document.querySelector('#map .leaflet-popup-content'),id=document.querySelector('.kt-site-popup').dataset.ktPlaceId;content.innerHTML=KampTrailData.popupHTML(KampTrailData.getCampsiteById(id));});
  expect(await page.locator('#map .leaflet-popup [data-kt-action="trip"]').textContent()).toBe('Saved');
  // Even markup that arrives with the wrong state is put right without another save or reopen.
  await page.evaluate(()=>{const button=document.querySelector('#map .leaflet-popup [data-kt-action="trip"]'),stale=document.createElement('button');stale.type='button';stale.dataset.ktAction='trip';stale.dataset.siteid=button.dataset.siteid;stale.textContent='Save stop';button.replaceWith(stale);});
  await expect(page.locator('#map .leaflet-popup [data-kt-action="trip"]')).toHaveText('Saved');
  // The heart sits beside the listing's own marker and does not cover its center.
  await page.evaluate(()=>document.querySelector('#map .leaflet-popup-close-button')?.click());
  // Closing the popup puts the marker back and moves it into place, so wait for the settled position.
  // Playwright can scroll the page to click Save stop while the map is still panning. Then the marker is below the screen, where nothing can be measured.
  const covered=()=>page.evaluate(name=>{document.querySelector('#map').scrollIntoView({block:'nearest',behavior:'instant'});const dot=[...document.querySelectorAll('#map .custom-marker')].find(node=>node.title===name);if(!dot)return 'no marker';const box=dot.getBoundingClientRect(),top=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);return top?.closest('.custom-marker')===dot?'clear':'covered by '+(top?.className||top?.tagName);},shared().name);
  await expect(popup).toHaveCount(0);
  await expect.poll(covered).toBe('clear');
  // Zoomed far out, where listings are grouped, the heart is still there.
  await page.locator('#map .leaflet-control-zoom-out').click();await page.locator('#map .leaflet-control-zoom-out').click();await page.locator('#map .leaflet-control-zoom-out').click();
  await expect(hearts).toHaveCount(1);await expect(hearts).toBeVisible();
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>window.KampTrailTrip&&document.querySelector('#map .kt-saved-heart'));
  await expect(hearts).toHaveCount(1);
  // Selecting the heart opens the saved listing, by mouse and by keyboard.
  await hearts.click();
  await expect(popup).toBeVisible({timeout:40000});
  await expect(popup.locator('[data-kt-action="trip"]')).toHaveText('Saved');
  await page.evaluate(()=>document.querySelector('#map .leaflet-popup-close-button')?.click());
  await expect(popup).toHaveCount(0);
  await hearts.focus();await page.keyboard.press('Enter');
  await expect(popup).toBeVisible({timeout:40000});
  // Removing the stop removes the heart and resets the popup button.
  await page.locator('#trip').click();
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#kt-trip-clear').click();
  await expect(hearts).toHaveCount(0);
  expect(await page.evaluate(id=>{const stop=KampTrailData.getCampsiteById(id);const holder=document.createElement('div');holder.innerHTML=KampTrailData.popupHTML(stop);return holder.querySelector('[data-kt-action="trip"]').textContent;},shared().id)).toBe('Save stop');
});

// 2.71.1: the details of a chosen campsite open inside the visible screen, however the campsite was chosen.
const inView=page=>page.evaluate(()=>{const {top,bottom}=document.querySelector('.leaflet-popup').getBoundingClientRect();return top>=0&&bottom<=innerHeight;});
for(const [phone,viewport] of [['iPhone 13',{width:390,height:664}],['Pixel 7',{width:412,height:839}]])
test('2.71.1: on a phone, campsite details open on screen from search, the list and a shared link, '+phone,async({browser})=>{
  const context=await browser.newContext({viewport,hasTouch:true,isMobile:true,serviceWorkers:'block'});
  try{
    await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
    const page=await context.newPage(),popup=page.locator('.kt-site-popup');
    await ready(page,wyoming);
    const {name,state}=longName();
    await page.locator('#destination').fill(name+', '+state);
    const match=siteChoices(page).first();await expect(match).toBeVisible({timeout:40000});
    // As much of the map as a visitor sees while typing.
    await page.evaluate(()=>scrollBy({top:document.getElementById('map').getBoundingClientRect().top-(innerHeight-320),behavior:'instant'}));
    await match.tap();
    await expect(popup).toBeVisible({timeout:40000});
    await expect.poll(()=>inView(page)).toBe(true);
    const id=await popup.getAttribute('data-kt-place-id');
    await page.evaluate(()=>{map.closePopup();scrollTo({top:0,behavior:'instant'});});
    await expect(popup).toHaveCount(0);
    // The scroll moves the map under the finger, so the guard against a second quick tap starts again.
    expect(await page.evaluate(id=>{const from=KampTrailSearchPin.guard().from;KampTrailData.focusCampsite(id);return KampTrailSearchPin.guard().from>from;},id)).toBe(true);
    await expect(popup).toBeVisible();await expect.poll(()=>inView(page)).toBe(true);
    await page.goto('/how-to.html');await page.goto('/#site='+encodeURIComponent(id),{waitUntil:'domcontentloaded'});
    await expect(popup).toBeVisible({timeout:40000});await expect.poll(()=>inView(page)).toBe(true);
  }finally{await context.close();}
});
test('2.71.1: the page does not scroll for a campsite when the whole map is on screen',async({page})=>{
  await ready(page,wyoming);
  const box=page.locator('#destination'),{name,state}=longName();
  await page.evaluate(()=>document.getElementById('map').scrollIntoView({block:'end',behavior:'instant'}));
  const before=await page.evaluate(()=>scrollY);
  await page.evaluate(([value])=>{const box=document.getElementById('destination');box.value=value;document.getElementById('search-form').requestSubmit();},[name+', '+state]);
  await expect(page.locator('.kt-site-popup')).toBeVisible({timeout:40000});
  expect(await page.evaluate(()=>scrollY)).toBe(before);await expect(box).toBeAttached();
});
test('2.71.1: a dotted state after a comma gives the same answer as the plain code',async({page})=>{
  await ready(page,wyoming);
  const box=page.locator('#destination'),toast=page.locator('#toast'),results=page.locator('#search-results'),pin=page.locator('#map .kt-search-pin');
  for(const query of ['New Port Richey, N.Y.','New Port Richey, NY','Mountain View, N.V.','Mountain View, NV']){
    await box.fill(query);await box.press('Enter');
    await expect(results).toBeVisible({timeout:40000});await expect(results).not.toHaveText('Loading…',{timeout:40000});await page.waitForTimeout(300);
    expect((await results.innerText()).match(/, (?:FL|CA) · City/),query).toBe(null);
    await expect(pin,query).toHaveCount(0);await expect(toast,query).not.toContainText('Opened');
  }
  for(const [query,city] of [['Albany, N.Y.','Albany, NY'],['Casper, W.Y.','Casper, WY'],['Albany, NY','Albany, NY'],['Washington, D.C.','Washington, DC']]){
    await box.fill(query);await box.press('Enter');await expect(toast).toContainText('Opened '+city+' · City',{timeout:40000});await expect(pin).toHaveCount(1);
  }
});
test('2.71.1: RV with a state code lists the same campgrounds with or without the comma or dots',async({page})=>{
  await ready(page,wyoming);
  const box=page.locator('#destination'),results=page.locator('#search-results'),total=inState('rv','LA').length;expect(total).toBeGreaterThan(8);
  const ask=async query=>{await box.fill(query);await box.press('Enter');await expect(results).toContainText('Showing 8 of '+total+' campsite names.',{timeout:40000});await expect(page.locator('.kt-site-popup')).toHaveCount(0);return labelsOf(page);};
  const want=await ask('RV, LA');
  for(const query of ['R.V., LA','R.V. LA','RV LA','rv la'])expect(await ask(query),query).toEqual(want);
});
test('2.71.1: an older tab does not replace the newer saved name list, and the newer list works offline',async({context})=>{
  const digest=text=>require('node:crypto').createHash('sha256').update(text).digest('hex'),raw=name=>require('node:fs').readFileSync(require('node:path').join(__dirname,'../../data/campsites',name),'utf8');
  // The older publication: the same data under another listing history.
  const history=raw('withdrawn.json')+' ',was=digest(raw('withdrawn.json')),hash=digest(history),bound=name=>raw(name).replace(was,hash);
  expect(bound('search-index.json')).toContain(hash);
  const json=body=>route=>route.fulfill({contentType:'application/json',body});
  let release;const gate=new Promise(resolve=>{release=resolve;});
  const older=await context.newPage(),newer=await context.newPage();
  await older.route('**/data/campsites/withdrawn.json',json(history));
  for(const name of ['index.json','identity-hosts.json'])await older.route('**/data/campsites/'+name,json(bound(name)));
  await older.route(searchIndexURL,async route=>{await gate;await json(bound('search-index.json'))(route).catch(()=>{});});
  await ready(older,wyoming);
  const asked=older.waitForRequest(searchIndexURL);
  await older.evaluate(()=>{window.__list=KampTrailData.loadSearchIndex().then(()=>'list',()=>'failed');});await asked;
  await ready(newer,wyoming);await newer.evaluate(async()=>{await KampTrailData.loadSearchIndex();});
  const saved=()=>newer.evaluate(async()=>(await (await caches.match(new URL('data/campsites/search-index.json',location.href).href)).json()).history_sha256);
  expect(await saved()).toBe(was);
  release();expect(await older.evaluate(()=>window.__list)).toBe('list');
  expect(await saved()).toBe(was);
  // The newer tab reads its saved copies when the server is out of reach.
  await newer.route('**/data/campsites/**',route=>route.abort());
  const offline=await newer.evaluate(async()=>{await KampTrailData.retryHistory();return [(await KampTrailData.loadSearchIndex()).sites.length,KampTrailData.getLoadStatus().history];});
  expect(offline[0]).toBeGreaterThan(30000);expect(offline[1]).toBe('ready');
});

for(const phone of [false,true])test('directory identity, exact colocated records and legacy spot links '+(phone?'phone':'desktop'),async({page})=>{
  if(phone)await page.setViewportSize({width:390,height:844});
  const water='spot=33.37857,-111.53797&facility=w%3Aosm%3Anode%3A6260880449';
  await page.goto('/#'+water,{waitUntil:'domcontentloaded'});
  const service=page.locator('.leaflet-popup .kt-svc-popup').last();
  await expect(service).toHaveAttribute('data-service-id','osm:node:6260880449',{timeout:40000});
  await expect(service).toContainText('Water quality and access are unverified');
  await expect(service).toContainText('Apache Junction Water District');
  await expect(service.getByRole('link',{name:'Directions'})).toBeVisible();
  expect(await page.evaluate(()=>KampTrailShare.linkFor(KampTrailShare.parse()).split('#')[1])).toEqual(water);
  await service.getByRole('button',{name:'Save service stop'}).click();
  await page.goto('/#spot=40.65600,-93.85556&facility=d%3Aosm%3Anode%3A10003283866');
  await expect(service).toHaveAttribute('data-service-id','osm:node:10003283866');
  await expect(service.locator('.kt-svc-review-closed')).toBeVisible();
  for(const id of ['wsdot:5412va00','wsdot:5412vb00']){
    await page.goto('/#spot=46.43629,-117.42471&facility='+encodeURIComponent('rest:'+id));
    await expect(page.locator('.leaflet-popup .kt-rest-popup').last()).toHaveAttribute('data-rest-area-id',id);
  }
  await page.goto('/#'+water.replace('33.37857','33.37867'));
  await expect(page.locator('.leaflet-popup').last()).toContainText('Facility details unavailable');
  await page.goto('/#spot=33.37857,-111.53797');
  await expect(page.locator('.kt-spot-popup')).toContainText('This spot');
});
