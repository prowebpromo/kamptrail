'use strict';
const {test,expect}=require('@playwright/test');
const S=require('../../plan-stay.js'),Z=require('../../scripts/moab-access.js');
const plan=S.clean({region:'moab',rig:{type:'fifth_wheel',lengthFt:35},day:{kind:'pickup',lengthFt:18},
  primary:'ridb:234059',backup:'osm:way:489316432',hikes:Z.catalog.trails.map(h=>h.id)});
test('Moab keeps trailheads blocked through date, vehicle and base changes',async({page,context})=>{
  test.setTimeout(100000);
  const calls=[];
  await context.route(/\/api\/(drive-times|route)\.php/,r=>{
    calls.push(r.request().postDataJSON());
    return r.fulfill({json:{ok:true,calculated_at:new Date().toISOString(),origin_gap_m:1,
      results:[{duration:120,distance:100,destination_gap_m:1}]}});
  });
  await page.goto('/?plan-date=2027-07-15#'+S.encode(plan),{waitUntil:'domcontentloaded'});
  const d=page.locator('#kt-stay'),cells=d.locator('.kt-stay-cell');
  await expect(cells).toHaveCount(10,{timeout:45000});
  // 2.66.2 (WO-08 L4): a restored regional link names that area's catalog revision, never the Tahoe generation.
  await expect(d.locator('#kt-stay-origin')).toContainText('(moab-20261220-r3)');
  await expect(d.locator('#kt-stay-origin')).not.toContainText(require('../../data/hikes/hikes.json').generation);
  await expect(d.locator('[data-status=blocked]')).toHaveCount(10);
  await expect(d).toContainText('current reports');
  await expect(d).toContainText(Z.catalog.reference);
  await expect(cells.filter({hasText:/\d+ min/})).toHaveCount(0);
  const day=d.locator('#kt-stay-day-length');
  for(const length of ['18','19','20','','18']){
    await day.fill(length);
    await expect(cells.first()).toContainText(length?'Day vehicle '+length+' ft':'Day vehicle length UNKNOWN');
    await expect(d.locator('[data-status=drive]')).toHaveCount(0);
  }
  await d.locator('#kt-stay-day-towing').check();
  await expect(d.locator('[data-status=drive]')).toHaveCount(0);
  await d.locator('#kt-stay-trip-date').fill('2027-12-26');
  await expect(cells.first()).toContainText('Towing');
  await d.locator('[data-id="osm:way:489316432"][data-act=primary]').click();
  await d.locator('[data-id="ridb:234059"][data-act=backup]').click();
  await expect(d.locator('#kt-stay-camps')).toContainText(Z.catalog.warning);
  expect(await page.evaluate(()=>KampTrailStay.plan())).toEqual({...plan,tripDate:'2027-12-26',day:{...plan.day,towing:true},primary:plan.backup,backup:plan.primary});
  const outcomes=await page.evaluate(()=>KampTrailMoab.catalog.records.map(c=>{
    const p={id:c.id}, action=DataQuality.routingAction(p,...c.point);
    return [action.kind,DataQuality.drivable(p),DataQuality.destination({id:'x',legacy_ids:[c.id]},[0,0]).routable];
  }));
  expect(outcomes).toEqual([['map_point',false,false],['map_point',false,false]]);
  expect(calls).toHaveLength(0);
});

test('Moab restrictions agree in search, map, detail, comparison, itinerary, directions and routing',async({page,context})=>{
  test.setTimeout(120000);
  const requests=[];
  await context.route(/\/api\/(route|drive-times)\.php/,r=>{requests.push(r.request().url());return r.abort();});
  await page.goto('/#'+S.encode({...plan,day:{...plan.day,lengthFt:20},tripDate:'2027-07-15'}),{waitUntil:'domcontentloaded'});
  const warning=Z.catalog.warning;
  await expect(page.locator('#kt-stay-compare')).toContainText(warning,{timeout:40000});
  await page.locator('#kt-stay [data-act=close]').click();
  await page.evaluate(async()=>{await KampTrailMapDataReady;await KampTrailData.loadStates(['UT']);});
  for(const c of Z.catalog.records){
    const site=await page.evaluate(id=>{
      const f=KampTrailData.getCampsiteById(id);
      return f && {id:f.properties.id,name:f.properties.name,
        fit:DataQuality.suitability(f.properties,DataQuality.rigCriteria({rigSize:'fifth_wheel',rigLength:35})).state};
    },c.id);
    expect(site,'Published record '+c.id).toBeTruthy();
    expect(['fits','caveat']).not.toContain(site.fit);
    await page.locator('#destination').fill(site.name);
    await expect(page.locator('#search-results')).toContainText(warning);
    await page.locator('#destination').press('Escape');
    expect(await page.evaluate(id=>KampTrailData.focusCampsite(id),c.id)).toBe(true);
    const popup=page.locator('.leaflet-popup').filter({has:page.locator('[data-kt-place-id="'+site.id+'"]')});
    const detail=popup.locator('.kt-site-popup');
    await expect(detail).toBeVisible();
    await expect(detail).toContainText(c.description);
    await expect(detail).toContainText(warning);
    await expect(detail.locator('[data-kt-routing]')).toHaveAttribute('data-kt-routing','map_point');
    await expect(page.locator('.site-card').filter({hasText:c.description}).first()).toContainText(warning);
    await popup.locator('.leaflet-popup-close-button').click();
    await expect(popup).toHaveCount(0);
  }
  await page.evaluate(ids=>ids.forEach(id=>KampTrailTrip.addStop(id)),[plan.primary,plan.backup]);
  for(const c of Z.catalog.records) await expect(page.locator('#kt-trip-drawer .kt-saved-stop').filter({hasText:c.description}).first()).toContainText(warning);
  await page.locator('#kt-trip-directions').click();
  await page.evaluate(()=>window.dispatchEvent(new Event('kamptrail:destinations')));
  await expect(page.locator('#kt-trip-legs')).toBeVisible();
  await expect(page.locator('#kt-trip-legs')).toContainText(warning);
  await expect(page.locator('#kt-trip-legs a')).toHaveCount(0);
  await page.locator('#kt-trip-drive').click();
  await expect(page.locator('#kt-trip-route-status')).toContainText(warning);
  expect(requests).toEqual([]);
});

test('2.66.2: the restored link\'s evidence note ends when the area changes',async({page,context})=>{
  test.setTimeout(100000);
  await context.route(/\/api\/(drive-times|route)\.php/,r=>r.abort());
  await page.goto('/?plan-date=2027-07-15#'+S.encode(plan),{waitUntil:'domcontentloaded'});
  const d=page.locator('#kt-stay');
  await expect(d.locator('#kt-stay-origin')).toContainText('(moab-20261220-r3)',{timeout:45000});
  await d.locator('#kt-stay-region').selectOption('zion');
  await expect(d.locator('#kt-stay-origin')).not.toContainText('moab-20261220-r3');
  await expect(d.locator('#kt-stay-origin')).not.toContainText('Opened from a link');
});
