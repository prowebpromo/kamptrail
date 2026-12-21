'use strict';
const {test,expect}=require('@playwright/test');
const S=require('../../plan-stay.js'),Z=require('../../scripts/zion-access.js');
const plan=S.clean({region:'zion',rig:{type:'fifth_wheel',lengthFt:35},day:{kind:'pickup',lengthFt:18},
  primary:'ridb:232445',backup:'ridb:272266',hikes:Z.catalog.trails.map(h=>h.id)});
test('Zion routes only the selected passenger leg and rechecks each vehicle and season',async({page,context})=>{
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
  await expect(d.locator('#kt-stay-origin')).toContainText('(zion-20261220-r1)');
  await expect(d.locator('#kt-stay-origin')).not.toContainText(require('../../data/hikes/hikes.json').generation);
  await expect(d.locator('[data-status=drive]')).toContainText('2 min');
  expect(calls).toHaveLength(1);
  expect(calls[0].destinations).toHaveLength(1);
  for(const [i,p] of [calls[0].origin,calls[0].destinations[0]].entries()){
    const [lat,lon]=i?Z.catalog.visitorAisle:Z.catalog.records[0].point;
    expect(p[0]).toBeCloseTo(lon,4);expect(p[1]).toBeCloseTo(lat,4);
  }
  const day=d.locator('#kt-stay-day-length');
  for(const length of ['19','20','','18']){
    await day.fill(length);
    await expect(d.locator('[data-status=drive]')).toHaveCount(['18','19'].includes(length)?1:0);
  }
  await d.locator('#kt-stay-day-towing').check();
  await expect(d.locator('[data-status=drive]')).toHaveCount(0);
  const date=d.locator('#kt-stay-trip-date');
  for(const [value,rule,base] of [
    ['2026-12-25','Shuttle not scheduled','Closed on selected date'],
    ['2026-12-26','8:00 a.m.','Closed on selected date'],
    ['2026-12-31','4:30 p.m.','Closed on selected date'],
    ['2027-01-01','5:45 p.m.','Closed on selected date'],
    ['2027-01-02','Private driving blocked','Closed on selected date'],
    ['2027-01-03','Shuttle not scheduled','Closed on selected date'],
    ['2027-03-14','Spring restart date UNKNOWN','Closed on selected date'],
    ['2027-03-15','Spring restart date UNKNOWN','Season UNKNOWN for selected date']
  ]){
    await date.fill(value);
    await expect(d.locator('[data-hike="zion:grotto"]')).toContainText(rule);
    await expect(d.locator('#kt-stay-camps')).toContainText(base);
    await expect(d.locator('[data-hike="zion:watchman"]')).toContainText('Watchman Trail closed pending repairs');
    await expect(d.locator('[data-status=drive]')).toHaveCount(0);
  }
  await date.fill('2026-12-26');
  await expect(d.locator('[data-hike="zion:grotto"]')).toContainText('Private driving blocked');
  await d.locator('[data-id="ridb:272266"][data-act=primary]').click();
  await d.locator('[data-id="ridb:232445"][data-act=backup]').click();
  await expect(d.locator('#kt-stay-camps')).toContainText('Closed on selected date');
  expect(await page.evaluate(()=>KampTrailStay.plan())).toEqual({...plan,tripDate:'2026-12-26',day:{...plan.day,towing:true},primary:plan.backup,backup:plan.primary});
  const outcomes=await page.evaluate(()=>KampTrailZion.catalog.records.map(c=>{
    const p={id:c.id}, action=DataQuality.routingAction(p,...c.point);
    return [action.kind,DataQuality.drivable(p),DataQuality.destination({id:'x',legacy_ids:[c.id]},[0,0]).routable];
  }));
  expect(outcomes).toEqual([['map_point',false,false],['map_point',false,false]]);
  expect(calls).toHaveLength(1);
});

test('Zion restrictions agree in search, map, detail, comparison, itinerary, directions and routing',async({page,context})=>{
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
      return f && {id:f.properties.id,name:f.properties.name};
    },c.id);
    expect(site,'Published record '+c.id).toBeTruthy();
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
  await expect(d.locator('#kt-stay-origin')).toContainText('(zion-20261220-r1)',{timeout:45000});
  await d.locator('#kt-stay-region').selectOption('moab');
  await expect(d.locator('#kt-stay-origin')).not.toContainText('zion-20261220-r1');
  await expect(d.locator('#kt-stay-origin')).not.toContainText('Opened from a link');
});
