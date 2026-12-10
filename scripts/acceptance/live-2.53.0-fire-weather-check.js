#!/usr/bin/env node
// Live acceptance for 2.54.0 (R12 fire-weather alert overlay). Read-only: turns the layer on and reads what the
// production proxy returns from the National Weather Service at that moment. It compares the panel with that answer.
// Usage: node scripts/acceptance/live-2.54.0-fire-weather-check.js [base] [expected source commit] [lat,lng,zoom]
const {chromium}=require('@playwright/test');
const base=(process.argv[2]||'https://kamptrail.com').replace(/\/$/,''),commit=process.argv[3]||'',version='2.54.0';
const [lat,lng,zoom]=(process.argv[4]||'20.80,-156.45,9').split(',').map(Number);   // Maui by default: the December 9, 2026 warning area
const LAYER='Fire weather alerts (NWS)';
const results=[];const ok=(name,pass,detail='')=>{results.push({name,pass:!!pass,detail});console.log((pass?'PASS ':'FAIL ')+name+(detail?' | '+detail:''));};
(async()=>{
 let release={};try{release=await (await fetch(base+'/release.json?ts='+Date.now())).json();}catch{}
 ok('release.json source commit',commit?release.source_commit===commit:true,release.source_commit||'not published at this base');
 // The proxy's own answer, fetched directly, is the reference for what the panel must show.
 let direct=null;try{const r=await fetch(base+'/api/environment.php?kind=firewx');direct={status:r.status,body:await r.json()};}catch(e){direct={status:0,error:String(e)};}
 const live=direct.body?.data?.features||[];
 ok('proxy answers the fixed fire-weather query',direct.status===200&&direct.body?.ok===true&&direct.body?.kind==='firewx'&&direct.body?.partial===false,'HTTP '+direct.status+', '+live.length+' message(s), retrieved '+(direct.body?.retrieved_at||''));
 ok('proxy never marks live data as a fixture',!JSON.stringify(direct.body||{}).includes('"fixture"'));
 ok('proxy forwards no long NWS text',live.every(f=>!('description' in f.properties)&&!('instruction' in f.properties)));
 for(const f of live)console.log('  live: '+f.properties.event+' | '+f.properties.messageType+' | '+(f.properties.areaDesc||'')+' | expires '+f.properties.expires+' | zones '+(f.properties.zones||[]).join(',')+' | geometry '+(f.geometry?f.geometry.type:'none'));
 const browser=await chromium.launch();
 for(const viewport of [{name:'desktop',width:1440,height:1000},{name:'mobile',width:390,height:844,isMobile:true,hasTouch:true}]){
  const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},isMobile:!!viewport.isMobile,hasTouch:!!viewport.hasTouch,serviceWorkers:'block'});
  const page=await context.newPage();const errors=[],asked=[];page.on('pageerror',e=>errors.push(String(e)));
  page.on('response',async r=>{if(r.url().includes('/api/environment.php')){const u=new URL(r.url());asked.push({kind:u.searchParams.get('kind'),zone:u.searchParams.get('zone'),status:r.status()});}});
  const tag=viewport.name+': ';
  try{
   await page.addInitScript(p=>localStorage.setItem('kt_last_position',JSON.stringify(p)),{lat,lng,zoom});
   await page.goto(base+'/?ts='+Date.now(),{waitUntil:'domcontentloaded',timeout:60000});
   ok(tag+'page version meta',await page.locator('meta[name="kamptrail-version"]').getAttribute('content')===version);
   await page.evaluate(()=>window.KampTrailMapLoader?.start());
   await page.waitForFunction(()=>window.KampTrailFireWeather&&window.KampTrailEnvironment&&window.KampTrailData&&!KampTrailData.getLoadStatus().loading,null,{timeout:120000});
   ok(tag+'fire-weather module version',await page.evaluate(()=>window.KampTrailFireWeather.version)===version);
   ok(tag+'nothing is requested before the layer is turned on',asked.filter(a=>a.kind==='firewx'||a.kind==='zone').length===0);
   const checkbox=page.getByRole('checkbox',{name:LAYER,exact:true});
   if(!await checkbox.isVisible()){await page.getByRole('button',{name:/Map layers/}).press('Enter');await page.waitForTimeout(150);}
   ok(tag+'layer is off by default',!(await checkbox.isChecked()));
   await checkbox.press('Space');
   const panel=page.locator('.kt-firewx-control');await panel.waitFor({timeout:30000});
   await page.waitForFunction(()=>/Updated|No active|Could not/i.test(document.querySelector('.kt-firewx-control')?.textContent||''),null,{timeout:60000});
   const details=panel.locator('details');if(!await details.evaluate(e=>e.open))await panel.locator('summary').press('Enter');
   await page.waitForTimeout(6000);   // zone outlines arrive after the alert list
   const text=(await panel.textContent()).replace(/\s+/g,' ').trim();
   const firewx=asked.filter(a=>a.kind==='firewx');
   ok(tag+'layer requests the fixed query and gets HTTP 200',firewx.length>=1&&firewx.every(a=>a.status===200),JSON.stringify(firewx));
   ok(tag+'panel shows when the data was retrieved',/Updated/i.test(text),text.slice(0,220));
   ok(tag+'no test-data banner on live data',!/Synthetic test data|Historical captured test data/i.test(text));
   ok(tag+'not labelled stale or failed',!/Stale|Could not refresh/i.test(text));
   const cards=await page.locator('.kt-firewx-alert').evaluateAll(n=>n.map(e=>({id:e.getAttribute('data-alert-id'),text:e.textContent.replace(/\s+/g,' ').trim().slice(0,260)})));
   const now=Date.now(),retired=new Set(direct.body?.data?.retired||[]);
   const replaced=new Set(live.flatMap(f=>f.properties.messageType==='Alert'?[]:(f.properties.references||[])));
   const expected=live.filter(f=>f.properties.messageType!=='Cancel'&&Date.parse(f.properties.expires||f.properties.ends)>now&&!replaced.has(f.properties.id)&&!retired.has(f.properties.id)).map(f=>f.properties.id).sort();
   ok(tag+'panel lists exactly the current alerts from the proxy',JSON.stringify(cards.map(c=>c.id).sort())===JSON.stringify(expected),'shown '+cards.length+', expected '+expected.length);
   for(const c of cards)console.log('  shown: '+c.text);
   if(expected.length){
    const zoneOnly=live.filter(f=>expected.includes(f.properties.id)&&!f.geometry).flatMap(f=>f.properties.zones||[]);
    const zoneAsked=asked.filter(a=>a.kind==='zone');
    ok(tag+'zone outlines requested only for zone-only alerts, all HTTP 200',zoneAsked.every(a=>a.status===200&&zoneOnly.includes(a.zone))&&(zoneOnly.length===0||zoneAsked.length>0),JSON.stringify(zoneAsked));
    const drawn=await page.evaluate(()=>document.querySelectorAll('.leaflet-overlay-pane path').length);
    ok(tag+'an outline is drawn on the map',drawn>0,drawn+' path(s)');
   }else{
    ok(tag+'empty state is stated, not left blank',/No active/i.test(text),text.slice(0,160));
   }
   ok(tag+'page and panel fit the viewport width',await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&[...document.querySelectorAll('.kt-firewx-control')].every(e=>e.getBoundingClientRect().right<=innerWidth+1)));
   ok(tag+'fire and smoke layers stay off',await page.getByRole('checkbox',{name:'Fire perimeters (NIFC)',exact:true}).isChecked()===false&&await page.getByRole('checkbox',{name:'Smoke plumes (NOAA)',exact:true}).isChecked()===false);
   ok(tag+'no page errors',errors.length===0,errors.slice(0,2).join(' ; '));
   if(process.env.KT_SHOT)await page.screenshot({path:process.env.KT_SHOT+'-'+viewport.name+'.png'});
  }catch(e){ok(tag+'run completed',false,String(e).slice(0,400));}
  await context.close();
 }
 await browser.close();
 const failed=results.filter(r=>!r.pass);console.log(JSON.stringify({base,version,release,live_messages:live.length,checked:results.length,failed:failed.length,at:new Date().toISOString()}));
 process.exit(failed.length?1:0);
})();
