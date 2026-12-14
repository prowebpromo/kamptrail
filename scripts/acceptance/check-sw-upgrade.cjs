'use strict';
const { chromium }=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
async function main(){
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 const context=await browser.newContext({viewport:{width:1366,height:800}});
 const page=await context.newPage();
 const origin='http://127.0.0.1:8892/';
 const result={prior:process.env.PRIOR_ARTIFACT,head:process.env.KT_EXPECT_SHA,errors:[],navigations:0};
 page.on('pageerror',e=>result.errors.push(e.message));
 page.on('framenavigated',f=>{if(f===page.mainFrame())result.navigations++;});
 const status=()=>page.evaluate(async()=>({version:document.querySelector('meta[name="kamptrail-version"]')?.content,shell:window.KampTrailShell?.version,worker:!!navigator.serviceWorker.controller,caches:(await caches.keys()).filter(k=>/kt-v[0-9]+$/.test(k))}));
 const waitForVersion=async (v,cache)=>page.waitForFunction(async ([version,suffix])=>window.KampTrailShell?.version===version && navigator.serviceWorker.controller && (await caches.keys()).some(k=>k.endsWith(suffix)),[v,cache],{timeout:95000});
 try{
   await page.goto(origin,{waitUntil:'domcontentloaded'});
   await waitForVersion('2.58.0','kt-v108');
   await page.reload({waitUntil:'domcontentloaded'});
   await waitForVersion('2.58.0','kt-v108');
   result.old=await status();
   assert.equal(result.old.version,'2.58.0');
   console.log('BEFORE '+JSON.stringify(result.old));
   fs.symlinkSync(path.resolve('preview/dist/kamptrail'),'incoming','dir');
   fs.renameSync('incoming','active-site');
   await page.reload({waitUntil:'domcontentloaded'});
   await waitForVersion('2.59.1','kt-v110');
   await page.waitForTimeout(1600);
   result.current=await status();
   assert.ok(!result.current.caches.some(k=>k.endsWith('kt-v108')));
   await page.locator('#explore').scrollIntoViewIfNeeded();
   await page.waitForFunction(()=>window.KampTrailLayers && window.map);
   await page.locator('#destination').fill('gunni');
   await page.getByRole('button',{name:'Gunnison, CO · City'}).click();
   await page.waitForFunction(()=>map.getZoom()===10 && document.querySelector('.kt-search-pin-label')?.textContent==='Gunnison, CO');
   result.pin=await page.locator('.kt-search-pin-label').innerText();
   assert.deepEqual(result.errors,[]);
   assert.ok(result.navigations<7);
   result.completed=true;
 }finally{
   console.log('CACHE_UPGRADE '+JSON.stringify(result));
   await browser.close();
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});