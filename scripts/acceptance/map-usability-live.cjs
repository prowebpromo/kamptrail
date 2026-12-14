/* Read-only acceptance for the checked-out release against the real public sources. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const version = '2.59.1';
const {toggleLayer} = require('./trail-areas-live.cjs');

const origin = process.env.KT_ORIGIN || 'https://kamptrail.com';
const expectSha = process.env.KT_EXPECT_SHA || '';
const out = path.resolve(__dirname, '../..', process.env.KT_OUT || `docs/acceptance/map-usability-${version}-live.json`);
const sizes = [{name: 'desktop', width: 1728, height: 1000, touch: false}, {name: 'phone', width: 390, height: 844, touch: true}];

async function run(browser, size) {
  const context = await browser.newContext({viewport: {width: size.width, height: size.height}, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block'});
  const page = await context.newPage();
  await require('./pace.cjs')(page);
  const errors = [];
  const http = [];
  page.on('response', r => { const u = new URL(r.url()); if (u.origin===origin && r.status()>=400) http.push([u.pathname,r.status()]); });
  page.on('console', msg => {if(msg.type()==='error') console.log('Browser',msg.text().slice(0,135),msg.location().url?.split('?')[0].slice(0,140));});
  page.on('pageerror', error => errors.push(error.message));
  const act = locator => size.touch ? locator.tap() : locator.click();
  const row = {size: size.name, viewport: [size.width, size.height]};
  await page.goto(origin + '/', {waitUntil:'domcontentloaded'});
  row.version = await page.locator('meta[name="kamptrail-version"]').getAttribute('content');
  await page.locator('#explore').scrollIntoViewIfNeeded();
  await page.waitForFunction(() => window.map && window.KampTrailLayers?.closableLegend, null, {timeout: 240000});

  // Suggestions while typing, then the pin.
  await page.locator('#destination').pressSequentially('gunni', {delay: 40});
  const match = page.locator('#search-results').getByRole('button', {name: 'Gunnison, CO · City'});
  await match.waitFor({timeout: 160000});
  row.suggestionBeforeSearch = true;
  await act(match);
  await page.waitForFunction(() => Math.abs(map.getCenter().lat - 38.5458) < 0.01 && !!KampTrailSearchPin.get());
  row.pin = await page.evaluate(() => ({...KampTrailSearchPin.get(), zoom: map.getZoom(), label: document.querySelector('.kt-search-pin-label')?.textContent}));
  row.sidewaysScroll = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  row.mapBox = await page.locator('#map').evaluate(el => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });

  // Legends close.
  await act(page.locator('#map .map-key .kt-legend-close'));
  row.feeKeyHidden = await page.locator('#map .map-key').evaluate(el => el.classList.contains('kt-legend-collapsed'));

  // Popup position restore.
  const center = () => page.evaluate(() => [map.getCenter().lat, map.getCenter().lng]);
  const settle = () => page.waitForFunction(() => !map._panAnim?._inProgress && !map._animatingZoom);
  await settle();
  const before = await center();
  await page.evaluate(() => L.popup().setLatLng([map.getBounds().getNorth(), map.getCenter().lng]).setContent('<div style="width:180px;height:200px">Acceptance popup</div>').openOn(map));
  await page.waitForFunction(lat => Math.abs(map.getCenter().lat - lat) > 0.002, before[0]);
  await settle();
  const during = await center();
  await page.evaluate(() => map.closePopup());
  await page.waitForFunction(lat => Math.abs(map.getCenter().lat - lat) < 0.0005, before[0]);
  row.popupRestore = {movedByDegrees: +(during[0] - before[0]).toFixed(4), restored: true};

  // Expanded map.
  await act(page.locator('#kt-expand-map'));
  await page.waitForTimeout(400);
  row.expandedMapBox = await page.locator('#map').evaluate(el => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
  row.expandedSearchVisible = await page.locator('#destination').isVisible();

  if(!size.touch){
    await act(page.locator('#results-toggle'));
    await page.waitForFunction(()=>map.getSize().x===innerWidth);
    row.mapWithoutList=await page.locator('#map').evaluate(el=>[el.clientWidth,el.clientHeight]);
    await act(page.locator('#results-toggle'));
    await page.waitForFunction(()=>map.getSize().x<innerWidth);
    await page.evaluate(()=>KampTrailLayers.showLand());
    await act(page.locator('#map .kt-land-legend .kt-legend-close'));
    row.publicKeyHidden=await page.locator('#map .kt-land-legend').evaluate(el=>el.classList.contains('kt-legend-collapsed'));
    assert.equal(row.publicKeyHidden,true);
    await toggleLayer(page,page.getByRole('checkbox',{name:'Public land (BLM, USFS, NPS)',exact:true,includeHidden:true}),false);
  }
  // Trail-first discovery from the town view, with the real USGS, Forest Service and BLM services.
  const toggle = page.getByRole('checkbox', {name: 'Trail-first discovery', exact: true, includeHidden: true});
  await toggleLayer(page, toggle, size.touch);
  const panel = page.locator('.kt-trail-areas');
  await panel.locator('.kt-trail-area-choice').first().waitFor({timeout: 90000}).catch(async e=>{console.log('Trail result',await panel.innerText());throw e;});
  await page.waitForFunction(() => !/Checking/.test(document.querySelector('.kt-trail-area-block-heads')?.textContent || 'Checking'), null, {timeout: 240000});
  row.trail = {
    status: await panel.locator('.kt-trail-area-status').innerText(),
    summary: await panel.locator('.kt-trail-summary').innerText(),
    heading: await panel.locator('.kt-trail-area-trails h3').innerText(),
    trailheads: await panel.locator('.kt-trail-area-block-heads').innerText(),
    trailheadMarkers: await page.locator('#map .kt-trailhead-icon').count(),
    zoom: await page.evaluate(() => map.getZoom()),
    detailsOverflow: await panel.locator('details').evaluate(node => getComputedStyle(node).overflowY)
  };
  if(!size.touch){
    await settle();
    const visible=await page.locator('#map .kt-trailhead-icon').evaluateAll(markers=>markers.findIndex(el=>{
      const b=el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    }));
    assert.ok(visible>=0);
    await page.locator('#map .kt-trailhead-icon').nth(visible).click();
    row.trail.markerName=await page.locator('.kt-trail-area-popup h2').textContent();
    await page.locator('.kt-head-camps').click();
    row.trail.fromMarker=await panel.locator('.kt-trail-area-nearby h3').innerText();
    console.log("MARKER",JSON.stringify({title:row.trail.markerName,destination:row.trail.fromMarker,note:await panel.locator('.kt-trail-area-center').textContent(),selected:await panel.locator('.kt-trailhead-select option:checked').textContent(),cells:await panel.locator('.kt-trail-area-choice[aria-pressed=true]').allInnerTexts()}));
    await page.screenshot({path:'live-marker-result.png'});
    await page.waitForFunction(name=>document.querySelector('.kt-trail-area-nearby h3').textContent.includes(name),row.trail.markerName,{timeout:4500});
    row.trail.fromMarker=await panel.locator('.kt-trail-area-nearby h3').innerText();
    assert.ok(row.trail.fromMarker.includes(row.trail.markerName));
    await page.waitForFunction(()=>/Campgrounds within|No matching campgrounds/.test(document.querySelector('.kt-trail-camp-status')?.textContent||''));
    row.trail.campsFromMarker=await panel.locator('.kt-trail-camp-status').innerText();
    await panel.getByRole('button',{name:'All four cells',exact:true}).click();
    await settle();
    const clickPoint=await page.evaluate(()=>{
      const origin=document.querySelector('#map').getBoundingClientRect();
      let pair=null;
      map.eachLayer(line=>{
        if(pair||!(line instanceof L.Polyline)||line.options.color!=='#6a2fa0'||line.options.weight!==4)return;
        for(const latlng of line.getLatLngs().flat(3)){
          const {x,y}=map.latLngToContainerPoint(latlng);
          const vx=x+origin.x,vy=y+origin.y;
          if(document.elementFromPoint(vx,vy)?.tagName==='CANVAS'){
            pair=[vx,vy];break;
          }
        }
      });
      return pair;
    });
    assert.ok(clickPoint);
    await page.mouse.click(...clickPoint);
    const title=page.locator('.leaflet-popup .kt-trail-area-popup h2');
    await title.waitFor({timeout:15000});
    row.trail.mapLine=await title.innerText();
    assert.ok((await panel.locator('.kt-trail-area-trail').allInnerTexts()).includes(row.trail.mapLine));
    await page.locator('.leaflet-popup-close-button').click();
    await panel.waitFor({state:'visible'});
    console.log("POINTER "+JSON.stringify([row.mapWithoutList,row.publicKeyHidden,row.trail.mapLine,row.trail.fromMarker]));
  }
  const first = panel.locator('.kt-trail-area-trail').first();
  row.trail.firstTrail = await first.innerText();
  await page.screenshot({path:'live-'+size.name+'-map.png'});
  await first.scrollIntoViewIfNeeded();
  await act(first);
  const popup = page.locator('.leaflet-popup .kt-trail-area-popup');
  await popup.waitFor({timeout: 15000});
  row.trail.popup = (await popup.innerText()).split('\n').slice(0, 3);
  assert.equal(row.trail.popup[0], row.trail.firstTrail);
  // Text in the DOM can be hidden behind a panel. Check real pointer access as well.
  await popup.locator('h2').click({trial:true});
  await page.screenshot({path:'live-'+size.name+'-popup.png'});
  await act(page.locator('.leaflet-popup-close-button'));
  await panel.waitFor({state:'visible'});
  const northwest = panel.locator('.kt-trail-area-choice').first();
  await act(northwest);
  row.trail.northwest = await northwest.innerText();
  const fee = panel.locator('.kt-trail-area-cost');
  await fee.selectOption('free');
  await panel.locator('.kt-trail-area-type').click({trial:true});
  await panel.locator('.kt-trail-area-radius').click({trial:true});
  assert.equal(await fee.inputValue(), 'free');
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
  row.trail.freeFiltersReachable=true;
  await fee.selectOption('all');
  await act(panel.getByRole('button', {name:'All four cells', exact:true}));
  const picker = panel.locator('.kt-trailhead-select');
  assert.ok(row.trail.trailheadMarkers > 0, 'No agency trailheads returned at Gunnison');
  await picker.selectOption({index:1});
  row.trail.selectedHead = await picker.locator('option:checked').innerText();
  row.trail.origin = await panel.locator('.kt-trail-area-nearby h3').innerText();
  await page.waitForFunction(() => /Campgrounds within|No matching campgrounds/.test(document.querySelector('.kt-trail-camp-status')?.textContent || ''));
  row.trail.campsAtHead = await panel.locator('.kt-trail-camp-status').innerText();
  row.trail.campNote = await panel.locator('.kt-trail-area-center').innerText();
  await page.screenshot({path:'live-'+size.name+'-camps.png'});
  assert.ok(row.trail.origin.includes(row.trail.selectedHead.split(' · ')[0]));
  const busiest = panel.locator('.kt-trail-area-choice').nth(3);
  await busiest.scrollIntoViewIfNeeded();
  await act(busiest);
  await page.waitForFunction(() => /Campgrounds within|No matching campgrounds/.test(document.querySelector('.kt-trail-camp-status')?.textContent || ''), null, {timeout: 240000});
  row.trail.cell = {
    heading: await panel.locator('.kt-trail-area-trails h3').innerText(),
    trailheads: await panel.locator('.kt-trail-area-heads').innerText(),
    camps: await panel.locator('.kt-trail-camp-status').innerText()
  };
  const close = panel.locator('.kt-trail-area-close');
  await close.scrollIntoViewIfNeeded();
  await act(close);
  await page.waitForFunction(() => !document.querySelector('.kt-trail-areas'));
  row.trail.closedLeavesNothing = await page.evaluate(() => !document.querySelector('.kt-trail-areas') && !document.querySelector('.kt-trailhead-icon'));

  // Check a real Almont marker immediately after opening it, and after a deliberate move.
  if(!size.touch) {
    await page.evaluate(()=>map.setView([38.653771,-106.858045],16,{animate:false}));
    const marker=page.locator('#map .custom-marker[title="Almont Campground - Gunnison RD"]');
    await marker.waitFor({state:'visible'});
    await page.waitForFunction(()=>!KampTrailData.getLoadStatus().loading);
    const start=await page.evaluate(()=>{
      map.panBy([0,Math.round(map.getSize().y/2)-100],{animate:false});
      const pt=map.project(map.getCenter());
      return [pt.x,pt.y];
    });
    const early=await marker.evaluate(el=>{
      el.click();
      const moving=!!map._panAnim?._inProgress;
      document.querySelector('#map .leaflet-popup:has(.kt-site-popup) .leaflet-popup-close-button').click();
      return moving;
    });
    await page.waitForTimeout(750);
    const delta=xy=>page.evaluate(p=>map.project(map.getCenter()).distanceTo(L.point(p)),xy);
    row.almont={closedDuringPan:early,displacementPixels:await delta(start)};
    await marker.click();
    await settle();
    await page.evaluate(()=>map.panBy([120,0],{animate:false}));
    const moved=await page.evaluate(()=>{const pt=map.project(map.getCenter());return [pt.x,pt.y];});
    await page.locator('.leaflet-popup-close-button').click();
    await page.waitForTimeout(750);
    row.almont.manualPanDisplacementPixels=await delta(moved);
    console.log('ALMONT '+JSON.stringify(row.almont));
    assert.ok(early && row.almont.displacementPixels<2 && row.almont.manualPanDisplacementPixels<2);
  }
  row.pageErrors = errors;
  assert.equal(row.version, version);
  assert.equal(row.sidewaysScroll, false);
  assert.ok(row.feeKeyHidden && row.expandedSearchVisible);
  assert.ok(row.trail.closedLeavesNothing);
  assert.deepEqual(errors, []);
  row.firstPartyErrors = http;
  console.log("READBACK "+JSON.stringify(row));
  assert.ok(!http.some(r=>r[1]===429));
  await context.close();
  return row;
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox']});
  const result = {origin, checkedAt: new Date().toISOString(), runs: []};
  try {
    if(!process.env.KT_PREVIEW){
    const page = await browser.newPage();
    // A local source checkout has no release.json. The deployed site does.
    try { result.release = JSON.parse(await (await page.goto(origin + '/release.json?t=' + Date.now())).text()); } catch { result.release = null; }
    await page.close();
    if (expectSha) assert.equal(result.release?.source_commit, expectSha);
    }
    for (const size of sizes) {
      if (size.touch && origin==='https://kamptrail.com') await new Promise(r=>setTimeout(r,30000));
      result.runs.push(await run(browser, size));
    }
  } finally {
    await browser.close();
    await fs.mkdir(path.dirname(out), {recursive: true});
    await fs.writeFile(out, JSON.stringify(result, null, 2) + '\n');
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exit(1); });
