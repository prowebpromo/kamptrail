const {test,expect}=require('@playwright/test');
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
test('published rating and same-visit conditions filter map results and remain labeled offline',async({page,context})=>{
 let ids=[];const visited=new Date().toISOString().slice(0,10);
 await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
 await page.route('**/api/community-discovery.php*',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,version:1,revision:'1',checked_at:new Date().toISOString(),next_after:null,sites:{[ids[0]]:{rating_count:1,rating_sum:5,latest_visit:visited,observations:[{values:{noise:'quiet',signals:[{carrier:'verizon',signal:'none',environment:'inside_rv'}]},count:1,latest_visit:visited}]},[ids[1]]:{rating_count:3,rating_sum:6,latest_visit:visited,observations:[{values:{noise:'noisy',signals:[{carrier:'verizon',signal:'strong',environment:'outdoors'}]},count:3,latest_visit:visited}]}}})}));
 await page.addInitScript(()=>localStorage.setItem('kt_last_position',JSON.stringify({lat:39.33,lng:-108.7,zoom:11})));
 await page.goto('/');await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.waitForFunction(()=>window.KampTrailData?.getLoadStatus().totalSites>0&&!KampTrailData.getLoadStatus().loading);
 ids=await page.evaluate(()=>KampTrailData.getVisibleCampsites().slice(0,2).map(s=>s.properties.id));expect(ids).toHaveLength(2);
 await page.getByRole('button',{name:'Open filters',exact:true}).click();const panel=page.getByRole('dialog',{name:'Filters',exact:true});
 await panel.getByLabel('Minimum community rating',{exact:true}).selectOption('4');
 await expect(panel).toContainText('Published camper evidence checked');
 await expect.poll(()=>page.evaluate(()=>KampTrailData.getVisibleCampsites().map(s=>s.properties.id))).toEqual([ids[0]]);
 await expect(page.locator('#result-list')).toContainText('1 published review');
 await panel.getByLabel('Minimum published reviews',{exact:true}).selectOption('3');await expect.poll(()=>page.evaluate(()=>KampTrailData.getVisibleCampsites().length)).toBe(0);
 await panel.getByLabel('Minimum community rating',{exact:true}).selectOption('0');await panel.getByLabel('Minimum published reviews',{exact:true}).selectOption('1');
 await panel.getByLabel('Reported noise',{exact:true}).selectOption('quiet');await panel.getByLabel('Reported carrier',{exact:true}).selectOption('verizon');await panel.getByLabel('Reported signal',{exact:true}).selectOption('strong');
 await expect.poll(()=>page.evaluate(()=>KampTrailData.getVisibleCampsites().length)).toBe(0);
 await panel.getByLabel('Reported noise',{exact:true}).selectOption('noisy');await expect.poll(()=>page.evaluate(()=>KampTrailData.getVisibleCampsites().map(s=>s.properties.id))).toEqual([ids[1]]);
 await context.setOffline(true);await panel.getByRole('button',{name:'Refresh camper evidence'}).click();await expect(panel).toContainText('Saved camper evidence');
 await expect.poll(()=>page.evaluate(()=>KampTrailData.getVisibleCampsites().map(s=>s.properties.id))).toEqual([ids[1]]);
 await context.setOffline(false);await page.reload();await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.getByRole('button',{name:'Open filters',exact:true}).click();await expect(page.getByLabel('Reported noise',{exact:true})).toHaveValue('noisy');
});
test('mobile observation fields fit the review dialog and pass a focused accessibility scan',async({page,context})=>{
 await page.setViewportSize({width:390,height:844});
 await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
 await page.route('**/api/community.php*',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,count:0,average:null,reviews:[],next_before:null})}));
 await page.addInitScript(()=>localStorage.setItem('kt_last_position',JSON.stringify({lat:39.33,lng:-108.7,zoom:11})));
 await page.goto('/');await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.waitForFunction(()=>window.KampTrailData?.getLoadStatus().totalSites>0&&!KampTrailData.getLoadStatus().loading);
 await page.evaluate(()=>KampTrailData.focusCampsite(KampTrailData.getVisibleCampsites()[0].properties.id));await expect(async()=>{if(!await page.getByRole('dialog',{name:'Reviews and photos'}).isVisible())await page.getByRole('button',{name:'Reviews and photos',exact:true}).click({timeout:3000});await expect(page.getByRole('dialog',{name:'Reviews and photos'})).toBeVisible({timeout:3000});}).toPass({timeout:30000});await page.getByRole('button',{name:'Write a review',exact:true}).click();const d=page.getByRole('dialog',{name:'Write a review'});
 await expect(d.getByLabel('Verizon signal',{exact:true})).toBeVisible();await expect(d.getByLabel('Approach for your rig',{exact:true})).toBeVisible();
 expect(await d.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBe(true);
 const AxeBuilder=require('@axe-core/playwright').default;expect((await new AxeBuilder({page}).include('#kt-community').analyze()).violations).toEqual([]);
});

test('seasonal numeric filters exclude unknown and sparse scores, count selections, persist and reset',async({page,context})=>{
 let ids=[];const visited=new Date().toISOString().slice(0,10);
 await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
 await page.route('**/api/community-discovery.php*',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,version:1,revision:'1',checked_at:new Date().toISOString(),next_after:null,sites:Object.fromEntries(ids.map((id,i)=>[id,{rating_count:i===1?2:3,rating_sum:i===1?10:12,latest_visit:visited,observations:[{values:i===2?{noise:'quiet'}:{scores:{quietness:i===0?4:5}},count:i===1?2:3,latest_visit:visited}]}]))})}));
 await page.addInitScript(()=>localStorage.setItem('kt_last_position',JSON.stringify({lat:39.33,lng:-108.7,zoom:11})));
 await page.goto('/');await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.waitForFunction(()=>window.KampTrailData?.getLoadStatus().totalSites>0&&!KampTrailData.getLoadStatus().loading);ids=await page.evaluate(()=>KampTrailData.getVisibleCampsites().slice(0,3).map(s=>s.properties.id));expect(ids).toHaveLength(3);
 await page.getByRole('button',{name:'Open filters',exact:true}).click();const panel=page.getByRole('dialog',{name:'Filters',exact:true});
 await panel.getByLabel('Minimum average quietness score',{exact:true}).selectOption('4');await expect.poll(()=>page.evaluate(()=>KampTrailData.getVisibleCampsites().map(s=>s.properties.id))).toEqual([ids[0]]);await expect(page.locator('#filter-badge')).toHaveText('1');
 const season=await page.evaluate(date=>KampTrailDiscovery.season(date),visited);await panel.getByLabel('Numeric rating visit season',{exact:true}).selectOption(season);await expect(page.locator('#filter-badge')).toHaveText('2');await expect(page.locator('#result-list')).toContainText('3 explicit ratings');
 await page.reload();await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.getByRole('button',{name:'Open filters',exact:true}).click();await expect(page.getByLabel('Minimum average quietness score',{exact:true})).toHaveValue('4');await expect(page.getByLabel('Numeric rating visit season',{exact:true})).toHaveValue(season);await expect.poll(()=>page.evaluate(()=>KampTrailData.getVisibleCampsites().map(s=>s.properties.id))).toEqual([ids[0]]);
 await page.getByLabel('Minimum average personal comfort score',{exact:true}).selectOption('4');await expect.poll(()=>page.evaluate(()=>KampTrailData.getVisibleCampsites().length)).toBe(0);await expect(page.locator('#filter-badge')).toHaveText('3');
 await page.locator('#kt-f-reset').click();await expect(page.getByLabel('Minimum average quietness score',{exact:true})).toHaveValue('0');await expect(page.getByLabel('Numeric rating visit season',{exact:true})).toHaveValue('');await expect(page.locator('#filter-badge')).toBeHidden();
});

test('review sub-ratings stay optional and explicit, and detail summaries show limited evidence',async({page,context})=>{
 let payload='';const visited='2026-01-01';
 await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
 await page.route('**/api/community.php*',async r=>{if(r.request().method()==='POST'){payload=r.request().postData();await r.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,id:1,token:'a'.repeat(64),status:'pending'})});return;}await r.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,count:0,average:null,reviews:[],next_before:null,score_minimum:3,seasonal_scores:{winter:{quietness:{count:2,sum:10,first_visit:'2025-12-01',latest_visit:visited}}}})});});
 await page.addInitScript(()=>localStorage.setItem('kt_last_position',JSON.stringify({lat:39.33,lng:-108.7,zoom:11})));
 await page.goto('/');await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.waitForFunction(()=>window.KampTrailData?.getLoadStatus().totalSites>0&&!KampTrailData.getLoadStatus().loading);await page.evaluate(()=>KampTrailData.focusCampsite(KampTrailData.getVisibleCampsites()[0].properties.id));
 // The popup renders before its button handler is bound on a slow runner. Retry the click until the dialog opens.
 const opener=page.getByRole('button',{name:'Reviews and photos',exact:true}),reviews=page.getByRole('dialog',{name:'Reviews and photos'});
 await expect(async()=>{if(!await reviews.isVisible())await opener.click({timeout:3000});await expect(reviews).toBeVisible({timeout:3000});}).toPass({timeout:30000});
 await expect(page.getByRole('region',{name:'Seasonal visit sub-ratings'})).toContainText('insufficient evidence · 2 explicit ratings');await expect(page.getByRole('region',{name:'Seasonal visit sub-ratings'})).toContainText('2025-12-01 to 2026-01-01');
 await page.getByRole('button',{name:'Write a review',exact:true}).click();const d=page.getByRole('dialog',{name:'Write a review'});await expect(d.getByLabel('Quietness',{exact:true})).toHaveValue('');await d.getByLabel('Noise',{exact:true}).selectOption('quiet');await expect(d.getByLabel('Quietness',{exact:true})).toHaveValue('');
 await d.getByLabel('Public name',{exact:true}).fill('Numeric fixture camper');await d.getByLabel('Overall rating',{exact:true}).selectOption('4');await d.getByLabel('Date visited',{exact:true}).fill(visited);await d.getByLabel('Quietness',{exact:true}).selectOption('5');await d.getByLabel('Your experience',{exact:true}).fill('My own visit was quiet and the optional score reflects that experience.');await d.locator('[name=firsthand]').check();await d.getByRole('button',{name:'Send for review',exact:true}).click();await expect(page.getByRole('dialog',{name:'Review received'})).toBeVisible();expect(payload).toContain('{"noise":"quiet","scores":{"quietness":5}}');expect(payload).not.toContain('"comfort":');expect(payload).not.toContain('"shade":');
});
test('campsite popup shows dated camper signal reports beside the FCC map link and copies coordinates',async({page,context})=>{
 let ids=[];const visited='2026-09-12';
 await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
 await page.route('**/api/community-discovery.php*',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({ok:true,version:1,revision:'1',checked_at:new Date().toISOString(),next_after:null,sites:{[ids[0]]:{rating_count:2,rating_sum:8,latest_visit:visited,observations:[{values:{signals:[{carrier:'att',signal:'usable',environment:'inside_rv'},{carrier:'verizon',signal:'none',environment:'outdoors'}]},count:2,latest_visit:visited}]}}})}));
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 await page.addInitScript(()=>localStorage.setItem('kt_last_position',JSON.stringify({lat:39.33,lng:-108.7,zoom:11})));
 await page.goto('/');await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.waitForFunction(()=>window.KampTrailData?.getLoadStatus().totalSites>0&&!KampTrailData.getLoadStatus().loading);
 ids=await page.evaluate(()=>KampTrailData.getVisibleCampsites().slice(0,2).map(s=>s.properties.id));
 await page.evaluate(()=>KampTrailDiscovery.load(true));
 await page.waitForFunction(id=>!!KampTrailDiscovery.summary(KampTrailData.getCampsiteById(id).properties),ids[0]);
 await page.evaluate(id=>KampTrailData.focusCampsite(id),ids[0]);
 const popup=page.locator('.leaflet-popup').last();const box=popup.locator('.kt-coverage');
 await expect(box).toContainText('AT&T: Usable');await expect(box).toContainText('visit 2026-09-12');await expect(box).toContainText('2 reports');await expect(box).toContainText('Verizon: No service');
 const link=box.getByRole('link',{name:'Check carrier coverage (FCC map)'});
 await expect(link).toHaveAttribute('href','https://broadbandmap.fcc.gov/home');await expect(link).toHaveAttribute('target','_blank');await expect(link).toHaveAttribute('rel',/noopener/);
 const coords=await page.evaluate(id=>{const [lng,lat]=KampTrailData.getCampsiteById(id).geometry.coordinates;return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;},ids[0]);
 await expect(box).toContainText(coords);
 await box.getByRole('button',{name:'Copy coordinates'}).click();
 await expect(box.locator('.kt-copy-status')).toHaveText('Coordinates copied.');
 expect(await page.evaluate(()=>navigator.clipboard.readText())).toBe(coords);
 await page.evaluate(id=>KampTrailData.focusCampsite(id),ids[1]);
 await expect(page.locator('.leaflet-popup').last().locator('.kt-coverage')).toContainText('No camper signal reports yet.');
});
