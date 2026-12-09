#!/usr/bin/env node
// Live acceptance for 2.52.0 (R5 review dimensions, R7 seasonal crowds and fullness, overnight hub link).
// Read-only: opens a campsite's reviews and the review form on production and never submits anything.
// Usage: node scripts/acceptance/live-2.52.0-review-dimensions-check.js [base] [expected source commit]
const {chromium}=require('@playwright/test');
const base=(process.argv[2]||'https://kamptrail.com').replace(/\/$/,''),commit=process.argv[3]||'',version='2.52.0';
const results=[];const ok=(name,pass,detail='')=>{results.push({name,pass:!!pass,detail});console.log((pass?'PASS ':'FAIL ')+name+(detail?' | '+detail:''));};
(async()=>{
 let release={};try{release=await (await fetch(base+'/release.json?ts='+Date.now())).json();}catch{}
 ok('release.json source commit',commit?release.source_commit===commit:true,release.source_commit||'not published at this base');
 const hubSource=await (await fetch(base+'/overnight-guides.js?v='+version)).text();
 ok('overnight hub link uses the current BoB address',hubSource.includes("/resources/overnight-rv-parking/#state-guides")&&!hubSource.includes('free-rv-parking-is-disappearing'));
 const browser=await chromium.launch();
 for(const viewport of [{name:'desktop',width:1440,height:1000},{name:'mobile',width:390,height:844,isMobile:true,hasTouch:true}]){
  const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},isMobile:!!viewport.isMobile,hasTouch:!!viewport.hasTouch,serviceWorkers:'block'});
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  let posts=0;page.on('request',r=>{if(r.method()==='POST'&&r.url().includes('/api/community.php'))posts++;});
  const tag=viewport.name+': ';
  try{
   await page.addInitScript(()=>localStorage.setItem('kt_last_position',JSON.stringify({lat:39.33,lng:-108.7,zoom:11})));
   await page.goto(base+'/?ts='+Date.now(),{waitUntil:'domcontentloaded',timeout:60000});
   ok(tag+'page version meta',await page.locator('meta[name="kamptrail-version"]').getAttribute('content')===version);
   await page.evaluate(()=>window.KampTrailMapLoader?.start());
   await page.waitForFunction(()=>window.KampTrailData?.getLoadStatus().totalSites>0&&!KampTrailData.getLoadStatus().loading,null,{timeout:120000});
   const versions=await page.evaluate(()=>({discovery:window.KampTrailDiscovery?.version,seasonal:window.KampTrailDiscovery?.SEASONAL_SCORES,more:window.KampTrailDiscovery?.HIGHER_IS_MORE,scores:Object.keys(window.KampTrailDiscovery?.SCORES||{})}));
   ok(tag+'discovery module version',versions.discovery===version,versions.discovery);
   ok(tag+'seasonal list includes crowds and fullness',JSON.stringify(versions.seasonal)===JSON.stringify(['quietness','shade','comfort','crowds','fullness'])&&JSON.stringify(versions.more)===JSON.stringify(['crowds','fullness']));
   ok(tag+'five new score axes defined',['crowds','fullness','noise_day','noise_night','cleanliness'].every(k=>versions.scores.includes(k)),versions.scores.join(','));
   const site=await page.evaluate(()=>{const p=KampTrailData.getVisibleCampsites()[0].properties;KampTrailData.focusCampsite(p.id);return {id:String(p.id),name:String(p.name||'')};});
   await page.locator('.leaflet-popup').getByRole('button',{name:'Reviews and photos',exact:true}).click({timeout:30000});
   const dialog=page.getByRole('dialog',{name:'Reviews and photos'});await dialog.waitFor({timeout:30000});
   const averages=page.getByRole('region',{name:'Visit sub-rating averages'});await averages.waitFor({timeout:30000});
   await page.waitForFunction(()=>!/Loading visit sub-ratings/.test(document.querySelector('.kt-site-score-values')?.textContent||''),null,{timeout:30000});
   ok(tag+'reviews dialog opens for a live campsite',true,site.id+' '+site.name);
   const seasonal=page.getByRole('region',{name:'Seasonal visit sub-ratings'});
   ok(tag+'seasonal panel states the scale direction',(await seasonal.textContent()).includes('Crowds and fullness: 5 is more crowded or fuller. Other aspects: 5 is the better experience.'));
   await page.getByRole('button',{name:'Write a review',exact:true}).click();
   const form=page.getByRole('dialog',{name:'Write a review'});await form.waitFor({timeout:30000});
   for(const label of ['Crowds (how crowded it felt)','Fullness (camping spaces occupied)','Quietness by day','Quietness by night','Cleanliness','Season being rated']){
    ok(tag+'form field: '+label,await form.getByLabel(label,{exact:true}).count()===1);
   }
   const crowdOptions=await form.getByLabel('Crowds (how crowded it felt)',{exact:true}).locator('option').allTextContents();
   ok(tag+'crowds scale states its direction',crowdOptions.some(t=>/not crowded/i.test(t))&&crowdOptions.some(t=>/very crowded/i.test(t)),crowdOptions.join(' / '));
   const season=form.getByLabel('Season being rated',{exact:true});
   ok(tag+'season is disabled without a visit date',await season.isDisabled());
   await form.getByLabel('Date visited',{exact:true}).fill('2026-03-01');
   ok(tag+'a March 1 visit offers spring, winter and summer',JSON.stringify(await season.locator('option').evaluateAll(o=>o.map(x=>x.value)))===JSON.stringify(['spring','winter','summer']));
   ok(tag+'form fits the viewport width',await form.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
   ok(tag+'nothing was submitted',posts===0,'POSTs: '+posts);
   ok(tag+'no page errors',errors.length===0,errors.slice(0,2).join(' ; '));
  }catch(e){ok(tag+'run completed',false,String(e).slice(0,300));}
  await context.close();
 }
 await browser.close();
 const failed=results.filter(r=>!r.pass);console.log(JSON.stringify({base,version,release,checked:results.length,failed:failed.length,at:new Date().toISOString()}));
 process.exit(failed.length?1:0);
})();
