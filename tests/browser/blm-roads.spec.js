// 2.74.1: a BLM scenic road that stays listed says its pin is not a campsite, and a removed one opens a notice.
const {test,expect}=require('@playwright/test');const AxeBuilder=require('@axe-core/playwright').default;const fs=require('node:fs');
test.use({serviceWorkers:'block'});
const read=file=>JSON.parse(fs.readFileSync('data/campsites/'+file,'utf8'));
// Taken from the published files, so the test follows the data.
const road=read('search-index.json').sites.filter(s=>s.m.b===1).sort((a,b)=>a.id<b.id?-1:1)[0];
const removed=read('withdrawn.json').listings.filter(row=>/^blm-area:/.test(row.id)&&/Back Country Byway/.test(row.name)).sort((a,b)=>a.id<b.id?-1:1)[0];
for(const width of [390,1280]){
 test(`a scenic road says its pin is not a campsite at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:844});await page.route(/^https:\/\//,r=>r.abort());const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('/?source=pwa#site='+road.id);
  const popup=page.locator('.kt-site-popup');await expect(popup).toBeVisible({timeout:20000});await expect(popup.locator('h2')).toHaveText(road.name);
  await expect(popup.locator('.kt-scenic-road')).toContainText('The pin marks the road, not a campsite.');
  await expect(popup).toContainText('Fee not verified');await expect(popup).not.toContainText('Free (source reported)');
  await expect(page.locator('#result-list .kt-scenic-road').first()).toHaveText('Scenic road. The pin marks the road, not a campsite.');
  expect((await new AxeBuilder({page}).include('.kt-site-popup .kt-scenic-road').analyze()).violations).toEqual([]);expect(errors).toEqual([]);
 });
 test(`a shared link to a removed road opens the historical notice at ${width}px`,async({page})=>{
  await page.setViewportSize({width,height:844});await page.route(/^https:\/\//,r=>r.abort());
  await page.goto('/?source=pwa#site='+removed.id);
  await expect(page.getByRole('heading',{name:removed.name})).toBeVisible({timeout:20000});await expect(page.getByText(/Historical/).first()).toBeVisible();
 });
}
