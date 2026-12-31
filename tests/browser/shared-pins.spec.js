const {test,expect}=require('@playwright/test');
test.use({serviceWorkers:'block'});
for(const width of [390,1440])test('reviewed pin preserves both records at '+width,async({page})=>{
  test.setTimeout(90000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width,height:844});
  await page.route(/^https:\/\//,r=>r.abort());
  const primary='ridb:10000330', other='ridb:2046';
  await page.goto('/?source=pwa#site='+other);
  const popup=page.locator('.leaflet-popup-content .kt-site-popup').last();
  await expect(popup).toHaveAttribute('data-kt-place-id',other);
  await expect(popup.locator('.kt-shared-pin')).toContainText('Two records');
  await expect.poll(()=>page.evaluate(()=>KampTrailData.getVisibleCampsites().map(s=>s.properties.id).filter(id=>['ridb:10000330','ridb:2046'].includes(id)))).toEqual([primary]);
  await popup.locator('[data-kt-action=other-record]').click();
  await expect(popup).toHaveAttribute('data-kt-place-id',primary);
  await popup.locator('[data-kt-action=other-record]').click();
  await expect(popup).toHaveAttribute('data-kt-place-id',other);
  await popup.locator('[data-kt-action=trip]').click();
  const trip=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('kt_trip')||'[]').map(s=>s.id));
  await expect.poll(trip).toEqual([other]);
  expect(await trip()).toEqual([other]);
  expect(errors).toEqual([]);
});
test('reviewed areas and separate records on the live catalogue',async({page})=>{
  test.setTimeout(150000);
  await page.route(/^https:\/\//,r=>r.abort());
  const rows=require('../../data/campsites/search-index.json').sites.filter(require('../../data-quality').reviewedPin);
  for(const row of rows.filter(s=>[4,10,12,15,16,17,18,30,53].includes(require('../../data-quality').reviewedPin(s).group)&&require('../../data-quality').reviewedPin(s).records[0][0]===s.id)){
    await page.goto('about:blank');
    await page.goto('/?source=pwa#site='+row.id);
    const popup=page.locator('.kt-site-popup').last();
    await expect(popup).toHaveAttribute('data-kt-place-id',row.id,{timeout:25000});
    await expect(popup.locator('.kt-shared-pin')).toHaveCount(1);
    const pin=require('../../data-quality').reviewedPin(row);
    if(pin.together){
      await popup.locator('[data-kt-action=other-record]').click({timeout:10000});
      await expect(popup).toHaveAttribute('data-kt-place-id',pin.records[1][0]);
    }else await expect(popup.locator('[data-kt-action=other-record]')).toHaveCount(0);
  }
});
