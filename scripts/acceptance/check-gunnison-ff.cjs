'use strict';
const {firefox} = require('playwright');

const fs = require('node:fs'), assert = require('node:assert/strict');
const out = {origin:process.env.KT_ORIGIN, source:process.env.KT_EXPECT_SHA, checkedAt:new Date().toISOString(), browser:'Firefox', width:960, height:844, errors:[], limited:false};
(async () => {
 const browser=await firefox.launch();
 const page=await browser.newPage({viewport:{width:out.width,height:out.height},serviceWorkers:'block'});
 await require('./pace.cjs')(page);
 page.on('pageerror', e=>out.errors.push(e.message));
 page.on('response', r=>{if(r.status()===429 && new URL(r.url()).hostname==='kamptrail.com')out.limited=true;});
 try {
  if(!process.env.KT_PREVIEW){
  const manifest = await page.request.get(out.origin+'/release.json?t='+Date.now());
  assert.equal((await manifest.json()).source_commit,out.source);
  }
  await page.goto(out.origin+'/',{waitUntil:'domcontentloaded'});
  out.version=await page.locator('meta[name="kamptrail-version"]').getAttribute('content');
  assert.equal(out.version,process.env.EXPECTED_VERSION || require('../../package.json').version);
  await page.locator('#explore').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>window.KampTrailLayers?.closableLegend && window.map);
  await page.locator('#destination').fill('gunni');
  await page.getByRole('button',{name:'Gunnison, CO · City'}).click();
  await page.waitForFunction(()=>map.getZoom()===10 && !map._animatingZoom && !map._panAnim?._inProgress);
  out.pin=await page.locator('.kt-search-pin-label').innerText();
  assert.equal(out.pin,'Gunnison, CO');
  out.sidewaysScroll=await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth);
  await page.locator('#map').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  const toggle=page.getByRole('checkbox',{name:'Trail-first discovery',exact:true,includeHidden:true});
  const picker=page.getByRole('button',{name:'Map layers',exact:true});
  if(await picker.getAttribute('aria-expanded')!=='true')await picker.click();
  await toggle.click();
  if(await page.locator('.leaflet-control-layers-expanded').count())await toggle.press('Escape');
  await page.locator('.leaflet-control-layers-expanded').waitFor({state:'hidden',timeout:5000});
  const panel=page.locator('.kt-trail-areas'), cells=panel.locator('.kt-trail-area-choice');
  await cells.first().waitFor({timeout:75000}).catch(async err=>{console.log('Trail status',await panel.innerText());throw err;});
  await page.waitForFunction(()=>!/Checking/.test(document.querySelector('.kt-trail-area-block-heads')?.textContent||'Checking'));
  const read=()=>cells.evaluateAll(nodes=>nodes.map(n=>[n.dataset.areaId,n.dataset.lat,n.dataset.lng]));
  out.initial=await read();
  await panel.locator('.kt-trail-area-search').click();
  await cells.first().waitFor({timeout:75000});
  out.repeated=await read();
  out.count=await panel.locator('.kt-trail-area-trails h3').innerText();
  await cells.first().click();
  await panel.locator('.kt-trail-area-cost').waitFor();
  await panel.locator('.kt-trail-area-cost').selectOption('free');
  await panel.locator('.kt-trail-area-radius').click({trial:true});
  await panel.locator('.kt-trail-area-type').click({trial:true});
  out.northwest=await cells.first().innerText();
  out.fee=await panel.locator('.kt-trail-area-cost').inputValue();
  out.scroll=await panel.evaluate(el=>({width:el.clientWidth,scrollWidth:el.scrollWidth,nested:getComputedStyle(el.querySelector('details')).overflowY}));
  const trail=panel.locator('.kt-trail-area-trail').first();
  if(!await trail.count())await cells.last().click();
  out.trail=await trail.innerText();
  await trail.click();
  await page.locator('.kt-trail-area-popup h2').waitFor();
  await page.locator('.kt-trail-area-popup').scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>!map._panAnim?._inProgress && !map._animatingZoom);
  await page.screenshot({path:'live-popup.png'});
  const hit=sel=>page.locator(sel).evaluate(el=>{const b=el.getBoundingClientRect(),top=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);return {reachable:el.contains(top),cover:top?.className}});
  out.heading=await hit('.kt-trail-area-popup h2');
  out.close=await hit('.leaflet-popup-close-button');
  if(out.close.reachable)await page.locator('.leaflet-popup-close-button').click();
  if(out.version!=='2.59.0'){
    assert.ok(out.close.reachable && out.heading.reachable);
    assert.deepEqual(out.initial,out.repeated);
    assert.equal(out.fee,'free');
    assert.ok(out.scroll.width===out.scroll.scrollWidth && !out.sidewaysScroll);
    await panel.locator('.kt-trail-area-close').click();
    await panel.waitFor({state:'detached'});
    assert.equal(await toggle.isChecked(),false);
    assert.deepEqual(out.errors,[]);
  }
  assert.ok(!out.limited);
  out.completed=true;
 } finally {
  await page.screenshot({path:'live-end.png'}).catch(()=>{});
  console.log('GUNNISON '+JSON.stringify(out));
  fs.writeFileSync('live-firefox.json',JSON.stringify(out,null,2));
  await browser.close();
 }
})().catch(e=>{console.error(e);process.exitCode=1;});