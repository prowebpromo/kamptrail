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
  await d.locator('#kt-stay-trip-date').fill('2026-12-26');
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
