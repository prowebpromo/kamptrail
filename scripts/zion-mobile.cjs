'use strict';
// Loopback preview package only. No live routing or production credentials.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const {chromium, webkit, devices, expect} = require('@playwright/test');
const root = path.resolve(process.env.KT_PREVIEW_DIR || 'dist/preview/site');
const stay=require('../plan-stay.js'),Z=require('./zion-access.js');
const release=JSON.parse(fs.readFileSync(path.join(root,'release.json'),'utf8'));
// 2.66.3 (WO-08 L3): the PR under test comes from the workflow event, the version from the package and the area module.
const pkgVersion=JSON.parse(fs.readFileSync(path.join(__dirname,'..','package.json'),'utf8')).version;
assert.equal(Z.version,pkgVersion);
require('./ci/expected-preview.js').checkPreview(release,{version:pkgVersion});
assert.equal(release.source_commit,process.env.EXPECTED_SHA);
const plan=stay.clean({region:'zion',primary:'ridb:232445',backup:'ridb:272266',
  rig:{type:'fifth_wheel',lengthFt:35},day:{kind:'pickup',lengthFt:18},hikes:Z.catalog.trails.map(t=>t.id)});
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64');
const types = {'.html':'text/html', '.js':'application/javascript', '.css':'text/css',
  '.json':'application/json', '.geojson':'application/json', '.png':'image/png', '.svg':'image/svg+xml',
  '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.webp':'image/webp', '.woff2':'font/woff2', '.ico':'image/x-icon'};
const routes = [];
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const json = value => { res.setHeader('Content-Type','application/json'); res.end(JSON.stringify(value)); };
  try {
    if (url.pathname === '/api/drive-times.php') {
      let body = '';
      for await (const chunk of req) body += chunk;
      const query = JSON.parse(body);
      routes.push(query);
      return json({ok:true, calculated_at:new Date().toISOString(), origin_gap_m:10,
        results:query.destinations.map(() => ({duration:5.3, distance:36.3, destination_gap_m:10}))});
    }
    if (url.pathname === '/api/route.php') routes.push({unexpected:'single route'});
    if (url.pathname.startsWith('/api/')) return json({ok:false, enabled:false});
    const file = path.resolve(root, '.' + decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!file.startsWith(root + path.sep) || !types[path.extname(file)]) throw Error('Unsupported asset');
    const bytes = await fs.promises.readFile(file);
    res.setHeader('Content-Type', types[path.extname(file)]);
    res.end(bytes);
  } catch { res.writeHead(404); res.end(); }
});
const nav = {waitUntil:'domcontentloaded', timeout:45000};
async function isolate(context) {
  await context.route(/^https?:\/\/(?!127\.0\.0\.1:)/, r => r.fulfill({contentType:'image/png', body:pixel}));
}
async function run(engine,device,stop) {
  const errors=[],network=[];
  const browser=await engine.launch(device==='Desktop Chrome'?{channel:'chrome'}:{});
  routes.length=0;
  try{
    const context=await browser.newContext({...devices[device],timezoneId:'America/New_York'});
    await isolate(context);
    await context.addInitScript(()=>{
      Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async url=>{window.copied=url;}}});
      Object.defineProperty(navigator,'share',{configurable:true,value:async ({url})=>{window.shared=url;throw new DOMException('Cancel','AbortError');}});
    });
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text()+' '+m.location().url);});
    page.on('request',r=>network.push([r.resourceType(),r.url()]));
    const d=page.locator('#kt-stay');
    const origin='http://127.0.0.1:'+server.address().port+'/';
    const expected={...plan,tripDate:'2027-01-02'};
    async function verify(){
      await expect(d.locator('.kt-stay-cell')).toHaveCount(10,{timeout:40000});
      assert.deepEqual(await page.evaluate(()=>KampTrailStay.plan()),expected);
      await expect(d.locator('#kt-stay-trip-date')).toHaveValue(expected.tripDate);
      await expect(d).toContainText('Private driving blocked during shuttle service');
      await expect(d).toContainText('Closed on selected date');
      await expect(d).toContainText('current reports');
      await expect(d).toContainText('North entrance UNKNOWN');
      const layout=await d.evaluate(dialog=>{
        const widths=[document.documentElement,document.body,dialog].map(n=>[n.scrollWidth,n.clientWidth]);
        const small=[...dialog.querySelectorAll('button, select, input, a')].filter(el=>el.getClientRects().length).flatMap(el=>{
          const target=el.type==='checkbox'?el.closest('label'):el;
          const {width,height}=target.getBoundingClientRect();
          return width<44||height<44?[[el.id||el.textContent,width,height]]:[];
        });
        return {widths,small};
      });
      if(device!=='Desktop Chrome')assert.deepEqual(layout.small,[]);
      assert(layout.widths.every(([a,b])=>a<=b),JSON.stringify(layout.widths));
    }
    await page.goto(origin+'?plan-date=2027-01-02#'+stay.encode(plan),nav);
    await verify();
    await expect(d.locator('[data-status=drive]')).toContainText('Under 1 min · Under 0.1 mi by road',{timeout:20000});
    for(const act of ['copy','share','save']) await d.locator('[data-act='+act+']')[device==='Desktop Chrome'?'click':'tap']();
    await expect(d.locator('#kt-stay-status')).toContainText('Plan saved');
    assert.deepEqual(await page.evaluate(()=>[window.copied,window.shared]),Array(2).fill(origin+'#'+stay.encode(expected)));
    const checkCache=async()=>{
      const cached=await page.evaluate(async revision=>{
        const paths=['data/hikes/'+revision+'.json','data/hikes/hikes.json','data/campsites/destinations.json'];
        return Promise.all(paths.map(async p=>(await caches.match('/'+p,{ignoreSearch:true}))?.json()));
      },Z.catalog.revision);
      assert.deepEqual(cached[0],Z.catalog);
      assert(cached[1]?.generation && cached[2]?.generation);
    };
    await checkCache();
    const article=await context.newPage();
    try{
      for(const h of [null,...Z.catalog.trails]){
        const rel='hikes/zion.html';
        const result=await article.goto(origin+rel,nav);
        assert.equal(result.status(),200);
        await expect(article.locator('main')).toContainText(Z.catalog.reference);
        await expect(article.locator('main')).toContainText('Mar 14, 2027');
        await article.locator((h?'#'+h.key+' ':'')+'a[href^="/#stay="]').first().click();
        await expect(article.locator('#kt-stay-hikes input:checked')).toHaveCount(h?1:5,{timeout:30000});
        const state=await article.evaluate(()=>[KampTrailStay.plan(),JSON.parse(localStorage.getItem(KampTrailStay.KEY))]);
        assert.deepEqual(state[0].hikes,h?[h.id]:plan.hikes);
        assert.deepEqual(stay.clean(state[1]),expected);
      }
    }finally{await article.close();}
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated',null,{timeout:90000});
    if(device==='Desktop Chrome') assert(await page.evaluate(async()=>{
      const urls=['media/onboarding/browse.jpg','media/onboarding/filters.jpg',
        'media/onboarding/offline.jpg','media/about/chuck-and-cindy.jpg'];
      return (await Promise.all(urls.map(u=>caches.match('/'+u)))).every(r=>r?.ok);
    }));
    if(stop) await new Promise(done=>{server.close(done);server.closeAllConnections();});
    else {await context.unrouteAll({behavior:'wait'});await context.setOffline(true);}
    const response=await page.reload(nav);
    assert.equal(response.status(),200);
    await page.locator('#kt-stay-open')[device==='Desktop Chrome'?'click':'tap']();
    await verify();
    await checkCache();
    await expect(d.locator('[data-status=drive]')).toContainText('saved',{timeout:15000});
    for(const act of ['copy','share','save']) await d.locator('[data-act='+act+']')[device==='Desktop Chrome'?'click':'tap']();
    await expect(d.locator('#kt-stay-status')).toContainText('Plan saved');
    assert.deepEqual(await page.evaluate(()=>[window.copied,window.shared]),Array(2).fill(origin+'#'+stay.encode(expected)));
    network.length=0;
    await page.emulateMedia({media:'print'});
    await page.evaluate(()=>window.dispatchEvent(new Event('beforeprint')));
    const sheet=page.locator('#kt-field-sheet');
    await expect(sheet).toBeVisible();
    for(const s of ['UNKNOWN','2026-12-20','2026-12-19',expected.tripDate,'A001','50,000 lb','Under 1 min · Under 0.1 mi by road','8:00 a.m.','4:30 p.m.','5:45 p.m.','Spring restart date UNKNOWN','Watchman Trail closed pending repairs','Mar 14, 2027',...Z.catalog.trails.map(h=>h.name)])await expect(sheet).toContainText(s);
    assert(await sheet.evaluate(s=>[s,...s.querySelectorAll('section,article')].every(n=>n.scrollWidth<=n.clientWidth+1 && n.scrollHeight<=n.clientHeight+1)));
    if(!stop) assert((await page.pdf({format:'Letter'})).length>1000);
    assert.deepEqual(network.filter(([type,u])=>type==='font'||u.includes('/api/')),[]);
    assert.equal(routes.length,1);
    assert.deepEqual(errors,[]);
    console.log(device,browser.version(),stop?'origin stopped':'offline','PASS',release);
  }finally{
    if(errors.length)console.error(errors);
    await browser.close();
  }
}
(async()=>{
  await new Promise(done=>server.listen(0,'127.0.0.1',done));
  try {
    for(const args of [[chromium,'Desktop Chrome',false],[chromium,'Pixel 7',false],[webkit,'iPhone 14',true]]){
      try{await run(...args);}catch(e){console.error(args[1],e);process.exitCode=1;}
    }
  } finally {server.close();server.closeAllConnections();}
})();
