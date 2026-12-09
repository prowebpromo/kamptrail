'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');

const origin = 'https://kamptrail.com';
const sha = 'ddd2d6f8b84f94bbf6e3a66bb604d75daff06417';
const out = 'test-results/published-210';
const source = 'Data compiled by the U.S. Geological Survey';
const sourceURL = 'https://www.usgs.gov/national-digital-trails/how-access-or-view-usgs-trails-dataset';
const report = {expected:sha, site:origin, checks:{}, failures:[]};
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
let browser;

async function capture(page, filename) {
  await page.screenshot({path:path.join(out,filename+'.png'),timeout:10000});
}
async function check(name, action, viewport={width:1280,height:900}) {
  const context = await browser.newContext({viewport, locale:'en-US', isMobile:viewport.width === 390, hasTouch:viewport.width === 390});
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  const requests = [], sourceResponses = [];
  page.on('request', request => {
    if (new URL(request.url()).hostname === 'partnerships.nationalmap.gov') requests.push(request.method());
  });
  page.on('response', response => {
    if (new URL(response.url()).hostname === 'partnerships.nationalmap.gov') sourceResponses.push(response.status());
  });
  try {
    const result = await action(page, requests, sourceResponses);
    report.checks[name] = result;
    console.log('PASS ' + name + ' ' + JSON.stringify(result));
  } catch(error) {
    const details = await page.evaluate(() => ({
      url:location.href,
      trailStatus:document.querySelector('.kt-trails-status')?.textContent,
      popup:document.querySelector('.leaflet-popup h2')?.textContent,
      checkboxes:[...document.querySelectorAll('.leaflet-control-layers input:checked')].map(e=>e.closest('label')?.innerText),
      regionMarkers:[...document.querySelectorAll('.kt-rest-icon')].slice(0,8).map(e=>e.title)
    })).catch(()=>null);
    report.failures.push({name,message:error.message,details});
    console.error('FAIL ' + name + ' ' + error.message + ' ' + JSON.stringify(details));
    await capture(page,name+'-failure').catch(()=>{});
  } finally {await context.close();}
}
async function navigate(page,url){
  const documentResponse=await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
  assert(documentResponse?.ok(),'Public navigation failed for '+url);
  assert.equal(new URL(page.url()).origin,origin);
}
async function verifyRelease(){
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    let seen;
    for(let i=0;i<24;i++){
      try {
        const r=await page.goto(origin+'/release.json?verify210='+Date.now(),{waitUntil:'domcontentloaded',timeout:15000});
        if(r?.ok()) seen=(await r.json()).source_commit;
      }catch(error){console.log('Waiting for public release receipt: '+error.message.split('\n')[0]);}
      if(seen===sha) break;
      if(i%4===0) console.log('Last public release receipt: '+String(seen));
      if(i<23) await pause(15000);
    }
    assert.equal(seen,sha,'The published release receipt must match the approved merge');
    console.log('PUBLIC RELEASE '+seen);
    report.sourceCommit=seen;
  } finally {await context.close();}
}
async function openPicker(page){
  const picker=page.getByRole('button',{name:'Map layers',exact:true});
  if(await picker.getAttribute('aria-expanded')!=='true') await picker.click();
}
async function dismissPicker(page){
  if(await page.locator('.leaflet-control-layers-expanded').count())
    await page.locator('#map').click({position:{x:2,y:40}});
}
async function closePopup(page){
  const close=page.locator('.leaflet-popup').getByRole('button',{name:'Close popup',exact:true});
  if(await close.isVisible()) await close.click();
}
async function trail(page,requests,responses,id,camp,filename){
  await navigate(page,origin+'/#site='+encodeURIComponent(id));
  const selected=page.locator('.kt-site-popup[data-kt-place-id="'+id+'"]');
  await selected.waitFor({state:'visible',timeout:65000});
  assert((await selected.innerText()).includes(camp),'Expected selected campground');
  await closePopup(page);
  await page.locator('#map').scrollIntoViewIfNeeded();
  await openPicker(page);
  const checkbox=page.getByRole('checkbox',{name:'Hiking trails near campground',exact:true});
  await checkbox.waitFor({state:'visible'});
  assert.equal(await checkbox.isChecked(),false);
  assert.equal(await page.locator('.kt-trails-control').count(),0);
  assert.equal(await page.locator('.leaflet-control-attribution').getByRole('link',{name:source,exact:true}).count(),0);
  const offRequests=requests.length;
  assert.equal(offRequests,0);
  await capture(page,filename+'-off');
  await checkbox.check();
  await dismissPicker(page);
  await closePopup(page);
  const panel=page.locator('.kt-trails-control details');
  await panel.waitFor();
  if(!await panel.evaluate(el=>el.open)) await panel.locator('summary').click();
  const list=panel.locator('.kt-trail-list');
  const first=list.getByRole('button',{name:/^Open trail segment /}).first();
  await first.waitFor({timeout:45000});
  const ratings=await list.locator('li .kt-trail-rating').allTextContents();
  assert(ratings.length>0 && ratings.every(text=>text==='Not rated'));
  assert.equal(ratings.length,await list.locator('li').count());
  const mapCredit=page.locator('.leaflet-control-attribution').getByRole('link',{name:source,exact:true});
  const panelCredit=panel.locator('.kt-trails-credit').getByRole('link',{name:source,exact:true});
  for (const link of [mapCredit,panelCredit]) {
    await link.waitFor({state:'visible'}); assert.equal(await link.getAttribute('href'),sourceURL);
  }
  assert(requests.length>0 && responses.includes(200),'Live USGS response missing');
  const status=await panel.locator('.kt-trails-status').innerText();
  await capture(page,filename+'-trails');
  const name=(await first.innerText()).trim();
  await first.click();
  const popup=page.locator('.kt-trail-popup');
  await popup.waitFor({state:'visible'});
  assert.equal(await popup.getByRole('heading').innerText(),name);
  await popup.getByText('Difficulty: Not rated',{exact:true}).waitFor({state:'visible'});
  await capture(page,filename+'-popup');
  return {camp,status,offRequests,sourceResponseStatuses:responses,listed:ratings.length,trail:name,difficulty:'Difficulty: Not rated',credit:source,creditLocations:['map','trail list']};
}
async function main(){
  await fs.mkdir(out,{recursive:true});
  browser=await chromium.launch({channel:'chrome',headless:true});
  try {
    await verifyRelease();
    await check('homepage',async page=>{
      const loadedBundle=page.waitForResponse(r=>new URL(r.url()).pathname==='/app.bundle.js' && r.ok(),{timeout:60000});
      loadedBundle.catch(()=>{});
      await navigate(page,origin+'/');
      const heading=page.locator('#home-title');
      await heading.waitFor({state:'visible'});
      assert.match(await heading.innerText(),/Find camping,/);
      const hero=page.locator('.kt-home-hero');
      await hero.getByText('Check land management, save your stops and plan your trip.',{exact:true}).waitFor({state:'visible'});
      await capture(page,'homepage');
      await hero.getByRole('link',{name:'Explore the map'}).click();
      const picker=page.getByRole('button',{name:'Map layers',exact:true});
      await picker.waitFor({state:'visible',timeout:55000});
      const bundle=await loadedBundle, bytes=await bundle.body();
      const blob=crypto.createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
      return {heading:(await heading.textContent()).replace(/\s+/g,' ').trim(),mapOpened:true,bundleStatus:bundle.status(),bundleBlob:blob};
    });
    await check('wildwood',(page,r,s)=>trail(page,r,s,'osm:way:360962932','Wildwood Campground','wildwood'));
    await check('sand-flats',(page,r,s)=>trail(page,r,s,'ridb:266144','Sand Flats Recreation Area Group Campsites','sand-flats'),{width:390,height:844});
    const areas=[
      {key:'anaconda',spot:'46.09500,-112.80500',name:'Anaconda',id:'mdt:anaconda',agency:'Montana Department of Transportation',href:'https://mdt.mt.gov/travinfo/restarea.aspx',mobile:false},
      {key:'greenfield',spot:'39.82800,-85.70000',name:'Greenfield Rest Area Westbound',id:'indot:0db7d09b-31eb-439c-b8bc-f6322669b016',agency:'Indiana Department of Transportation',href:'https://www.in.gov/indot/resources/maps/welcome-centers-and-rest-areas/',mobile:true}
    ];
    for (const area of areas) await check(area.key,async page=>{
      await navigate(page,origin+'/#spot='+area.spot);
      await page.locator('.leaflet-popup').waitFor({state:'visible',timeout:55000});
      await closePopup(page);
      await page.locator('#map').scrollIntoViewIfNeeded();
      await openPicker(page);
      const checkbox=page.getByRole('checkbox',{name:'Official rest areas',exact:true});
      await checkbox.check();
      await dismissPicker(page);
      await closePopup(page);
      const marker=page.getByTitle(area.name,{exact:true});
      await marker.waitFor({state:'visible',timeout:50000});
      await marker.click();
      const popup=page.locator('.kt-rest-popup[data-rest-area-id="'+area.id+'"]');
      await popup.waitFor({state:'visible'});
      assert((await popup.innerText()).includes(area.name));
      const links=popup.locator('a');
      const recorded=await links.evaluateAll(as=>as.map(a=>({href:a.href,label:a.textContent.trim()})));
      const exact=recorded.find(x=>x.href===area.href);
      assert(exact,'Missing agency source link. Visible links: '+JSON.stringify(recorded));
      await popup.getByRole('link',{name:exact.label,exact:true}).first().waitFor({state:'visible'});
      await capture(page,area.key+'-rest-area');
      return {name:area.name,id:area.id,agency:area.agency,source:exact.href,sourceLabel:exact.label,width:page.viewportSize().width};
    },{width:area.mobile?390:1280,height:area.mobile?844:900});
    assert.equal(report.failures.length,0,'One or more published site checks failed');
  } finally {
    report.finishedAt=new Date().toISOString();
    await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
    await browser.close();
  }
}
main().catch(error=>{console.error(error.stack);process.exitCode=1;});
