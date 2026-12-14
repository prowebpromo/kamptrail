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
  const tool=page.locator('#kt-expand-map');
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
  await page.locator('.kt-expand-control button').click();
  await expect(tool).toHaveText('Expand map');
  await expect(page.locator('.kt-home-hero')).toBeVisible();
  await tool.click();
  // Content behind the expanded map is out of the tab order, and Escape works from the search box.
  expect(await page.locator('#how-it-works').evaluate(el=>el.inert)).toBe(true);
  await page.locator('#destination').focus();
  await page.keyboard.press('Escape');
  expect(await page.locator('#how-it-works').evaluate(el=>el.inert)).toBe(false);
  await expect(tool).toHaveText('Expand map');
  // The filter panel still opens above the expanded map.
  await tool.click();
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
  page.on('console',m=>{if(m.text().includes('DIAG'))console.log(m.text())});
  await page.evaluate(()=>{
    const base=map.project(map.getCenter());
    const log=msg=>console.log('DIAG',msg,'movement',map.project(map.getCenter()).distanceTo(base),'zoom',map.getZoom(),'moving',map._panAnim?._inProgress,'popup',map._popup?.isOpen?.(),Math.round(performance.now()));
    map.on('popupopen zoomstart zoomend movestart moveend popupclose autopanstart dragstart',e=>log(e.type));
    for (const name of ['panTo','panBy','stop','setView']) {
      const fn=map[name];
      map[name]=function(...args){log(name+' '+JSON.stringify(args));return fn.apply(this,args)};
    }
    [50,250,500,850,1500].forEach(n=>setTimeout(()=>log('timer '+n),n));
  });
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
