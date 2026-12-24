'use strict';
const {test, expect} = require('@playwright/test');
const Stay = require('../../plan-stay');
const Profile = require('../../rig-profile');
const Tahoe = require('../helpers/lake-tahoe');
const hikes = require('../../data/hikes/hikes.json');
const ledger = require('../../data/campsites/destinations.json');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64');
const same = (a,b) => a.length === 2 && a.every((n,i) => Math.abs(n-b[i]) < 2e-5);
// Fallen Leaf and Nevada Beach while the current site lists fit this rig, otherwise the next campgrounds that do.
// plan-stay.spec.js holds the exact results for the named pair on a frozen inventory.
const REVIEWED = ['ridb:232769','ridb:232768'];
const now = Tahoe.current(), documented = Tahoe.campgrounds(now.sites, now.facilities).filter(c => ['fits','caveat'].includes(c.result.state));
const bases = [...REVIEWED.map(id => documented.find(c => c.id === id)).filter(Boolean), ...documented.filter(c => !REVIEWED.includes(c.id))].slice(0,2);
const lot = hikes.arrivals['arrival:ca-parks:vikingsholm-lot'].point.slice().reverse();

// Same published IDs and generation throughout. Search and popup render campsite fit.
// The day-vehicle limit belongs to the lot, never the campground or a generic car route.
test('Tahoe: rendered search, map, detail, comparison, itinerary, directions and routing agree by scope', async ({page,context}) => {
  test.setTimeout(150000);
  await page.setViewportSize({width:1440,height:1000});
  await page.clock.setFixedTime(new Date('2027-07-15T17:00:00Z'));
  const profile = Profile.create();
  Object.assign(profile.rig, {category:'fifth_wheel', campsiteFitLengthMm:10668});
  await page.addInitScript(({key,value}) => localStorage.setItem(key, value),
    {key:Profile.KEY, value:JSON.stringify(Profile.validate(profile))});
  const batches = [], roads = [], calculated_at = new Date().toISOString();
  await context.route(/^https:\/\//, r => r.fulfill({contentType:'image/png', body:pixel}));
  await context.route('**/api/drive-times.php', r => {
    const body = r.request().postDataJSON();
    batches.push(body);
    return r.fulfill({json:{ok:true, calculated_at, origin_gap_m:5,
      results:body.destinations.map(() => ({duration:900,distance:12000,destination_gap_m:5}))}});
  });
  await context.route('**/api/route.php', r => {
    const {points} = r.request().postDataJSON();
    roads.push(points);
    return r.fulfill({json:{ok:true,route:{calculated_at,duration:1200,distance:15000,
      geometry:{type:'LineString',coordinates:points},legs:[{duration:1200,distance:15000}],leg_ends:[1],waypoint_gaps_m:[5,5]}}});
  });
  const hash = Stay.encode({region:'south-lake-tahoe', primary:bases[0]?.id, backup:bases[1]?.id,
    rig:{type:'fifth_wheel', lengthFt:35, hookups:[]}, day:{kind:'pickup',lengthFt:20,towing:false},
    hikes:Object.keys(hikes.hikes)});
  await page.goto('/#' + hash,{waitUntil:'domcontentloaded'});
  const d = page.locator('#kt-stay');
  await expect(d.locator('[data-camp]:not([data-extra])')).toHaveCount(documented.length,{timeout:60000});
  // A comparison needs two qualifying campgrounds. With fewer, the page says how many there are.
  if (bases.length < 2) return expect(d.locator('#kt-stay-camps')).toContainText(documented.length ? '1 campground lists' : 'No campground within');
  await expect(d.locator('.kt-stay-cell')).toHaveCount(10,{timeout:60000});
  await expect(d.locator('#kt-stay-origin')).toContainText(hikes.generation);
  const generation = () => page.evaluate(() => DataQuality.destinationGeneration());
  expect(await generation()).toBe(ledger.generation);
  const camps = [];
  for (const {id,text} of bases) {
    const camp = d.locator('[data-camp="'+id+'"]');
    await expect(camp).toBeVisible();
    const fit = await camp.locator('p').nth(1).innerText();
    // The words shown are the shared engine's answer for the inventory being served.
    expect(fit).toBe(text);
    const warnings = await camp.locator('.kt-stay-warn').allInnerTexts();
    const vik = d.locator('[data-hike$="vikingsholm-trail"] [data-campground="'+id+'"]');
    const glen = d.locator('[data-hike$="glen-alpine-to-grass-lake"] [data-campground="'+id+'"]');
    await expect(vik).toHaveAttribute('data-status','blocked');
    await expect(vik).toContainText('over the 18 ft length limit');
    await expect(vik.locator('a[href*="/dir/"]')).toHaveCount(0);
    await expect(glen).toContainText('one-lane road');
    await expect(glen).toContainText('15 min');
    const drives = await d.locator('[data-campground="'+id+'"][data-status="drive"]').count();
    camps.push({id, drives, name:await camp.locator('h4').innerText(), fit, warnings, vik});
  }
  expect(batches.map(b=>b.destinations.length)).toEqual(camps.map(c=>c.drives));
  if (bases.every((c,i)=>c.id===REVIEWED[i])) expect(camps.map(c=>c.drives)).toEqual([3,4]);
  expect(batches.flatMap(b=>b.destinations).some(p=>same(p,lot))).toBe(false);
  await d.locator('#kt-stay-day-length').fill('18');
  for (const {vik} of camps) {
    await expect(vik).toHaveAttribute('data-status','drive');
    await expect(vik).toContainText('does not guarantee');
    await expect(vik).toContainText('15 min');
  }
  expect(batches).toHaveLength(4);
  await d.locator('[data-act="close"]').click();
  await page.evaluate(() => window.KampTrailMapLoader?.start());
  await page.waitForFunction(() => window.KampTrailTrip && window.KampTrailFilters);
  const destinations = [];
  for (const [i,{name,id,fit,warnings}] of camps.entries()) {
    const input = page.locator('#destination');
    await input.fill(name.slice(0,-(name.length>14?name.length-10:1)));
    await input.press('Enter');
    // The index can contain several rows with the same display name. Select by the
    // published ID within that group and verify the popup independently below.
    const matches = await page.evaluate(async name => (await KampTrailData.loadSearchIndex()).sites
      .filter(site=>site.name===name).map(site=>site.id), name);
    console.log('Tahoe exact matches',name,matches);
    expect(matches).toContain(id);
    const choices = page.locator('#search-results').getByRole('button',{name:new RegExp('^'+name.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+' · Campsite(?: · |$)')});
    const detail = page.locator('.kt-site-popup[data-kt-place-id="'+id+'"]');
    // Search lists several matches, and opens the only match directly. A refresh can add or remove a namesake.
    await expect(choices.first().or(detail)).toBeVisible({timeout:35000});
    if (await detail.count()) expect(matches).toEqual([id]);
    else {
      await expect(choices).toHaveCount(matches.length);
      await choices.nth(matches.indexOf(id)).click();
    }
    try { await expect(detail).toBeVisible({timeout:35000}); }
    catch (e) {
      console.log(await page.locator('#toast,#search-results,.kt-site-popup,#result-list h3').allInnerTexts().then(a=>a.slice(0,10)));
      throw e;
    }
    const card = page.locator('#result-list .site-card').filter({has:page.getByRole('heading',{name,exact:true})});
    await expect(card.filter({hasText:fit}).locator('.kt-rig-fit')).toHaveText('Based on My rig: '+fit);
    await expect(detail.locator('.kt-rig-fit')).toContainText('Based on My rig: '+fit);
    const road = await detail.locator('.kt-approach-restriction').allInnerTexts();
    expect(road.join(' ').replace(/\s+/g,' ')).toEqual(warnings.join(' ').replace(/\s+/g,' '));
    await expect(detail).not.toContainText('over the 18 ft length limit');
    const link = detail.locator('a[data-kt-routing="directions"]');
    await expect(link).toBeVisible();
    const href = await link.getAttribute('href');
    const point = new URL(href).searchParams.get('destination').split(',').map(Number).reverse();
    destinations.push(point);
    expect(same(batches[i].origin,point)).toBe(true);
    expect(same(batches[i+2].origin,point)).toBe(true);
    expect(batches[i+2].destinations).toHaveLength(1);
    expect(same(batches[i+2].destinations[0],lot)).toBe(true);
    // Reopen directly from the map marker, independent of the search callback.
    // The previous campground's popup fades out as this one opens.
    await expect(page.locator('.leaflet-popup')).toHaveCount(1);
    await page.locator('.leaflet-popup-close-button').click();
    await expect(detail).toHaveCount(0);
    const marker = page.locator('#map .custom-marker[title="'+name+'"]');
    // Nevada Beach may be clustered with neighboring pins at the search zoom.
    await page.evaluate(([lng,lat]) => { window.map.setView([lat,lng],window.map.getMaxZoom(),{animate:false}); },point);
    if (!await marker.isVisible()) {
      const cluster = page.locator('#map .marker-cluster');
      if (await cluster.count() === 1) await cluster.click();
    }
    await expect(marker).toBeVisible();
    await marker.press('Enter');
    await expect(detail.locator('.kt-rig-fit')).toContainText('Based on My rig: '+fit);
    await expect(link).toHaveAttribute('href',href);
    await detail.locator('[data-kt-action="trip"]').click();
    const saved = page.locator('#kt-trip-list [role="listitem"]').nth(i);
    await expect(saved.getByRole('heading')).toContainText(name);
    await expect(saved.locator('.kt-saved-actions a')).toHaveAttribute('href',href);
    if (!i) await page.locator('#kt-trip-close').click();
  }
  await page.locator('#kt-trip-drive').click();
  await expect(page.locator('#kt-trip-route-status')).toContainText('Calculated road route');
  await expect(page.locator('#kt-trip-car-notice')).toContainText('Not checked for your rig');
  expect(roads).toHaveLength(1);
  expect(roads[0]).toHaveLength(2);
  expect(roads[0].every((p,i)=>same(p,destinations[i]))).toBe(true);
  expect(await generation()).toBe(ledger.generation);
});
