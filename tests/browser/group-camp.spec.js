// 2.70.0: the Scout and group camp warning in the popup and the list.
const {test,expect}=require('@playwright/test');const AxeBuilder=require('@axe-core/playwright').default;const fs=require('node:fs');
test.use({serviceWorkers:'block'});
// Taken from the published index, so the test follows the data.
const site=JSON.parse(fs.readFileSync('data/campsites/search-index.json','utf8')).sites.filter(s=>s.m.h==='scout').sort((a,b)=>a.id<b.id?-1:1)[0];
for(const width of [390,1280])test(`a Scout camp stays on the map and says access is not confirmed at ${width}px`,async({page})=>{
 await page.setViewportSize({width,height:844});await page.route(/^https:\/\//,r=>r.abort());const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/?source=pwa#site='+site.id);
 const popup=page.locator('.kt-site-popup');await expect(popup).toBeVisible({timeout:20000});await expect(popup.locator('.kt-group-camp')).toContainText('Scout or group camp. Public access not confirmed.');await expect(popup.locator('.kt-group-camp')).toContainText('Ask the operator');
 await expect(page.locator('#result-list .kt-group-camp').first()).toHaveText('Scout or group camp. Public access not confirmed.');
 expect((await new AxeBuilder({page}).include('.kt-site-popup .kt-group-camp').analyze()).violations).toEqual([]);expect(errors).toEqual([]);
});
