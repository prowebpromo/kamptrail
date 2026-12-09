#!/usr/bin/env node
// Live saved-session upgrade check for 2.53.0 (R12). A visitor who saved settings and a stop on 2.52.0 returns:
// their saved basemap, layers, stop and language survive, fire weather stays off until chosen, and once chosen it
// loads the live NWS answer and is restored on the next visit. A second context keeps the service worker on.
// Usage: node scripts/acceptance/live-2.53.0-fire-weather-upgrade-check.js [base] [expected source commit]
const {chromium}=require('@playwright/test');
const base=(process.argv[2]||'https://kamptrail.com').replace(/\/$/,''),commit=process.argv[3]||'',version='2.53.0';
const LAYER='Fire weather alerts (NWS)',LAND='Public land (BLM, USFS, NPS)';
const results=[];const ok=(name,pass,detail='')=>{results.push({name,pass:!!pass,detail});console.log((pass?'PASS ':'FAIL ')+name+(detail?' | '+detail:''));};
const saved252={base:'Topo',overlays:{[LAND]:true,'Smoke plumes (NOAA)':false},landOpacity:0.5};
const stop=[{id:'osm:way:1068725008',feature:null,note:'saved on 2.52.0',arrive:'',depart:''}];
async function ready(page){await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.waitForFunction(()=>window.KampTrailFireWeather&&window.KampTrailLayers&&window.KampTrailData&&!KampTrailData.getLoadStatus().loading,null,{timeout:120000});await page.waitForTimeout(1500);}
(async()=>{
 let release={};try{release=await (await fetch(base+'/release.json?ts='+Date.now())).json();}catch{}
 ok('release.json source commit',commit?release.source_commit===commit:true,release.source_commit||'');
 const direct=await (await fetch(base+'/api/environment.php?kind=firewx')).json().catch(()=>null);
 const liveCount=direct?.data?.features?.length??-1;ok('live proxy answer read',direct?.ok===true,liveCount+' message(s)');
 const browser=await chromium.launch();
 for(const v of [{name:'desktop',width:1440,height:1000,lang:'en'},{name:'mobile',width:390,height:844,isMobile:true,hasTouch:true,lang:'es'}]){
  const tag=v.name+': ';
  const context=await browser.newContext({viewport:{width:v.width,height:v.height},isMobile:!!v.isMobile,hasTouch:!!v.hasTouch,serviceWorkers:'block'});
  await context.addInitScript(([prefs,trip,lang])=>{if(!sessionStorage.getItem('seeded')){sessionStorage.setItem('seeded','1');localStorage.setItem('kt_layers_v1',JSON.stringify(prefs));localStorage.setItem('kt_trip',JSON.stringify(trip));localStorage.setItem('kt_last_position',JSON.stringify({lat:20.8,lng:-156.45,zoom:9}));if(lang!=='en')localStorage.setItem('kt_language',lang);}},[saved252,stop,v.lang]);
  const page=await context.newPage();const errors=[],asked=[];page.on('pageerror',e=>errors.push(String(e)));
  page.on('request',r=>{if(r.url().includes('/api/environment.php'))asked.push(new URL(r.url()).searchParams.get('kind'));});
  try{
   await page.goto(base+'/?ts='+Date.now(),{waitUntil:'domcontentloaded',timeout:60000});await ready(page);
   ok(tag+'visit 1 runs 2.53.0',await page.locator('meta[name="kamptrail-version"]').getAttribute('content')===version);
   const s1=await page.evaluate(([LAND,LAYER])=>({base:KampTrailLayers.getBase(),land:KampTrailLayers.isOn(LAND),fire:KampTrailLayers.isOn(LAYER),prefs:JSON.parse(localStorage.getItem('kt_layers_v1')),trip:JSON.parse(localStorage.getItem('kt_trip')).map(s=>s.id),lang:window.KampTrailI18n?.language}),[LAND,LAYER]);
   ok(tag+'saved basemap kept',s1.base==='Topo',s1.base);
   ok(tag+'saved public land layer restored',s1.land===true);
   ok(tag+'saved land opacity kept',s1.prefs.landOpacity===0.5);
   ok(tag+'saved stop kept',JSON.stringify(s1.trip)===JSON.stringify(['osm:way:1068725008']),s1.trip.join(','));
   ok(tag+'saved language kept',s1.lang===v.lang,s1.lang);
   ok(tag+'fire weather stays off for a returning visitor',s1.fire===false&&!asked.includes('firewx'));
   const box=page.locator('.leaflet-control-layers-overlays input[type=checkbox]').nth(await page.evaluate(LAYER=>{const t=window.KampTrailI18n?.t?.(LAYER)||LAYER;return [...document.querySelectorAll('.leaflet-control-layers-overlays label')].findIndex(l=>l.textContent.trim()===t);},LAYER));
   if(!await box.isVisible()){await page.locator('.leaflet-control-layers-toggle').first().click();await page.waitForTimeout(300);}
   await box.check();
   await page.waitForFunction(()=>/\d/.test(document.querySelector('[data-firewx-status]')?.textContent||''),null,{timeout:60000});
   const status=(await page.locator('[data-firewx-status]').textContent()).trim();
   const want=v.lang==='es'?'Alertas vigentes: '+liveCount+'.':'Current alerts: '+liveCount+'.';
   ok(tag+'fire weather loads the live answer in the saved language',status.startsWith(want),status.slice(0,90));
   const p2=await page.evaluate(()=>JSON.parse(localStorage.getItem('kt_layers_v1')));
   ok(tag+'choice saved beside the earlier settings',p2.overlays?.[LAYER]===true&&p2.overlays?.[LAND]===true&&p2.base==='Topo'&&p2.landOpacity===0.5,JSON.stringify(p2));
   asked.length=0;await page.reload({waitUntil:'domcontentloaded'});await ready(page);
   await page.waitForFunction(()=>/\d/.test(document.querySelector('[data-firewx-status]')?.textContent||''),null,{timeout:60000}).catch(()=>{});
   const s3=await page.evaluate(([LAND,LAYER])=>({base:KampTrailLayers.getBase(),land:KampTrailLayers.isOn(LAND),fire:KampTrailLayers.isOn(LAYER),trip:JSON.parse(localStorage.getItem('kt_trip')).map(s=>s.id)}),[LAND,LAYER]);
   ok(tag+'visit 2 restores fire weather and every earlier setting',s3.fire&&s3.land&&s3.base==='Topo'&&s3.trip.length===1&&asked.includes('firewx'),JSON.stringify(s3));
   ok(tag+'no page errors',errors.length===0,errors.slice(0,2).join(' ; '));
  }catch(e){ok(tag+'run completed',false,String(e).slice(0,400));}
  await context.close();
 }
 // Service worker on: two visits, the second served under the 2.53.0 cache.
 const ctx=await browser.newContext({viewport:{width:1440,height:1000}});const page=await ctx.newPage();
 try{
  await page.goto(base+'/?ts='+Date.now(),{waitUntil:'domcontentloaded'});await page.evaluate(()=>navigator.serviceWorker.ready);await page.waitForTimeout(3000);
  await page.reload({waitUntil:'domcontentloaded'});await page.waitForTimeout(2000);
  const caches=await page.evaluate(async()=>(await caches.keys()));
  ok('service worker: 2.53.0 cache in use, no older KampTrail cache left',caches.some(k=>/:kt-v99$/.test(k))&&!caches.some(k=>{const m=k.match(/:kt-v(\d+)$/);return m&&Number(m[1])<99;}),caches.join(','));
  ok('service worker: second visit runs 2.53.0',await page.locator('meta[name="kamptrail-version"]').getAttribute('content')===version);
 }catch(e){ok('service worker run completed',false,String(e).slice(0,300));}
 await ctx.close();await browser.close();
 const failed=results.filter(r=>!r.pass);console.log(JSON.stringify({base,version,release,live_messages:liveCount,checked:results.length,failed:failed.length,at:new Date().toISOString()}));
 process.exit(failed.length?1:0);
})();
