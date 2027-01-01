const {test,expect}=require('@playwright/test');
const AxeBuilder=require('@axe-core/playwright').default;
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
test.use({serviceWorkers:'block'});
test.beforeEach(async({context})=>context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel})));
const open=async(page,url)=>{await page.goto(url);await page.waitForFunction(()=>window.map?.getZoom);await expect(page.locator('.kt-finder-list li').first()).toBeVisible({timeout:20000});};
for(const viewport of [{width:1440,height:1000},{width:390,height:844}])for(const mode of ['free-dump-stations','rv-water'])test(mode+' lists the closest places and opens one on the map '+viewport.width,async({page})=>{
 await page.setViewportSize(viewport);await open(page,'/?mode='+mode+'&state=CO');
 const list=page.locator('.kt-finder-list li');await expect(list).toHaveCount(10);
 const miles=(await list.locator('.kt-finder-place').allTextContents()).map(x=>parseFloat(x));expect(miles).toEqual([...miles].sort((a,b)=>a-b));
 await expect(list.first()).toContainText(mode==='rv-water'?'Not tested':/Free, per a source read|Not confirmed with the operator/);
 await page.getByRole('button',{name:'Show more',exact:true}).click();await expect(list).toHaveCount(20);
 expect((await new AxeBuilder({page}).include('.kt-finder').analyze()).violations).toEqual([]);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 const id=await list.first().getAttribute('data-finder-id');await list.first().locator('button').click();
 await expect(page.locator('.leaflet-popup')).toBeVisible();await expect(page.locator('.leaflet-popup')).toBeInViewport();
 await expect(page.locator('.leaflet-popup')).toContainText(mode==='rv-water'?/water/i:/dump/i);
 await expect(list.first()).toHaveAttribute('data-finder-id',id);await expect(list).toHaveCount(20);
 await page.getByRole('button',{name:'Show all campsites',exact:true}).click();await expect(page.locator('.kt-finder')).toHaveCount(0);expect(page.url()).not.toContain('mode=');
});
test('the confirmed-fee choice keeps only places a published source supports',async({page})=>{
 await open(page,'/?mode=free-dump-stations');await page.getByLabel('Only fees confirmed on a published source').check();
 const facts=await page.locator('.kt-finder-facts').allTextContents();expect(facts.length).toBeGreaterThan(0);expect(facts.every(x=>x.startsWith('Free, per a source read'))).toBe(true);
 expect(await page.locator('.kt-finder-list a').count()).toBe(facts.length);
});
for(const viewport of [{width:1440,height:1000},{width:390,height:844}])for(const [name,latitude,longitude] of [['Cedar Pass',43.74484,-101.9475932],['Potwisha',36.5151951,-118.8004582]])test(name+' is not offered as a free dump station from its own location '+viewport.width,async({page})=>{
 await page.setViewportSize(viewport);
 await page.addInitScript(at=>{Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok){ok({coords:{...at,accuracy:20}});}}});},{latitude,longitude});
 await open(page,'/?mode=free-dump-stations');await page.getByRole('button',{name:'Use my location',exact:true}).first().click();
 await expect(page.locator('.kt-finder')).toContainText('closest to your location');
 await expect(page.locator('.kt-finder-list li')).toHaveCount(10);await expect(page.locator('.kt-finder-list')).not.toContainText(name);
 await page.getByLabel('Only fees confirmed on a published source').check();
 await expect(page.locator('.kt-finder-list li')).toHaveCount(4);await expect(page.locator('.kt-finder-list')).not.toContainText(name);
});
test('location sorts the list only after the visitor asks, and a failed load can be retried',async({page})=>{
 await page.addInitScript(()=>{window.asked=0;Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok){window.asked++;ok({coords:{latitude:44.08,longitude:-103.23,accuracy:20}});}}});});
 let fail=true;await page.route('**/data/services/finders.json*',r=>fail?r.abort():r.continue());
 await page.goto('/?mode=free-dump-stations');await expect(page.locator('.kt-finder')).toContainText('could not load',{timeout:20000});
 fail=false;await page.locator('.kt-finder').getByRole('button',{name:'Retry'}).click();await expect(page.locator('.kt-finder-list li')).toHaveCount(10);expect(await page.evaluate(()=>window.asked)).toBe(0);
 await page.getByRole('button',{name:'Use my location',exact:true}).first().click();await expect(page.locator('.kt-finder')).toContainText('closest to your location');expect(await page.evaluate(()=>window.asked)).toBe(1);
});
test('the dump station view links to both lists',async({page})=>{
 await page.goto('/?mode=dump-stations');await expect(page.locator('#kt-entry-state a[href="./?mode=free-dump-stations"]')).toBeVisible({timeout:20000});await expect(page.locator('#kt-entry-state a[href="./?mode=rv-water"]')).toBeVisible();
});
