// 2.60.4 and 2.60.5: a link or saved stop for a listing the merge ledger absorbed opens its host. Real catalogue files.
const {test,expect}=require('@playwright/test');
test.setTimeout(90000);
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
const USFS='usfs:33452',RIDB='ridb:232156',OSM='osm:way:335221812';
// The page shows the current Forest Service record. Its import date, status and season change with the weekly refresh.
const member=JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'../../data/campsites/agency/CO.geojson'),'utf8')).features.find(f=>f.properties.id===USFS).properties;
for(const size of [{name:'desktop',width:1280,height:900},{name:'phone',width:390,height:844}]){
  test(`${size.name}: the former Forest Service link for One Mile opens the merged listing`,async({page,context})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.setViewportSize(size);
    await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
    // A stop saved under the old id before the merge.
    await page.addInitScript(id=>{if(sessionStorage.getItem('kt_seeded'))return;sessionStorage.setItem('kt_seeded','1');
      localStorage.setItem('kt_trip',JSON.stringify([{id,feature:{type:'Feature',geometry:{type:'Point',coordinates:[-106.758992,38.728094]},properties:{id,name:'One Mile Campground - Gunnison RD',type:'established',fee_status:'paid'}},note:'',arrive:'',depart:''}]));},USFS);
    await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
    await page.goto('/#site='+USFS,{waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());
    const popup=page.locator('.leaflet-popup .kt-site-popup');
    await popup.waitFor({timeout:60000});
    await expect(popup).toHaveAttribute('data-kt-place-id',RIDB);
    await expect(popup).toContainText('ONE MILE');
    const state=await page.evaluate(async([usfs,ridb,osm])=>{
      await window.KampTrailData.whenIdentityReady?.();
      const all=window.KampTrailData.getAllCampsites(),host=window.KampTrailData.getCampsiteById(usfs);
      return {resolved:host?.properties.id,members:(host?.properties.legacy_ids||[]).filter(id=>id!==host.properties.id).sort(),type:host?.properties.type,
        ownListing:all.some(f=>f.properties.id===usfs),hostCount:all.filter(f=>f.properties.id===ridb).length,published:window.KampTrailData.publishedId(usfs),
        osmStillSeparate:all.some(f=>f.properties.id===osm),stops:window.KampTrailTrip.getStops().length,markers:document.querySelectorAll('.leaflet-popup').length};
    },[USFS,RIDB,OSM]);
    // 2.60.5: the OpenStreetMap element is a member too, by a recorded Tier 2 decision. One card for three ids.
    expect(state).toEqual({resolved:RIDB,members:[OSM,USFS],type:'established',ownListing:false,hostCount:1,published:RIDB,osmStillSeparate:false,stops:1,markers:1});
    expect(await page.evaluate(id=>window.KampTrailData.publishedId(id),OSM)).toBe(RIDB);
    // The element said nothing on status or fee, so only the Forest Service notice shows.
    await expect(popup.locator('.kt-member-notice')).toHaveCount(1);
    // Round 1 review, finding 2: the Forest Service record has its own status, season and import date. That stays the record's
    // statement, with its source and date. It is not this listing's status, and no closure notice is raised from it.
    const notice=popup.locator('.kt-member-notice[data-kt-member="'+USFS+'"]');
    await expect(notice).toHaveCount(1);
    await expect(notice).toContainText('A separate Forest Service record for this campground, imported '+member.retrieved_at+', says:');
    if(member.open_status)await expect(notice).toContainText('status “'+member.open_status+'”');
    if(member.season)await expect(notice).toContainText('season “'+member.season+'”');
    await expect(notice).toContainText('It does not set the status shown for this listing and may be out of date.');
    await expect(notice.locator('a')).toHaveAttribute('href','https://www.fs.usda.gov/recarea/gmug/recarea/?recid=33452');
    await expect(popup.locator('.kt-closure-notice')).toHaveCount(0);
    await expect(popup).not.toContainText('Status (agency):');
    // The fee class came from that record and names it.
    await expect(popup.locator('.kt-fee-evidence')).toContainText('US Forest Service, imported '+member.fee_checked);
    const own=await page.evaluate(async id=>{const p=window.KampTrailData.getCampsiteById(id).properties;const row=(await (await fetch('data/campsites/search-index.json')).json()).sites.find(site=>site.id===id);
      return {status:p.open_status??null,season:p.season??null,restrictions:p.restrictions??null,fee:p.fee_status,feeFrom:p.fee_source_record_id,compactStatus:row.m.o??null,compactFee:row.m.f};},RIDB);
    expect(own).toEqual({status:null,season:null,restrictions:null,fee:'paid',feeFrom:USFS,compactStatus:null,compactFee:'paid'});
    expect(await popup.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(false);
    expect(errors).toEqual([]);
  });
  // Codex's focused review of PR #247 (2026-12-16): two pairs deferred, four group camps and Stevens Creek separate.
  test(`${size.name}: deferred pairs, group camps and Stevens Creek keep their own listings, and a stop saved under the One Mile element opens the merged card`,async({page,context})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.setViewportSize(size);
    await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
    // about:blank between cards has no storage to read.
    await page.addInitScript(id=>{if(!/^https?:$/.test(location.protocol)||sessionStorage.getItem('kt_seeded'))return;sessionStorage.setItem('kt_seeded','1');
      localStorage.setItem('kt_trip',JSON.stringify([{id,feature:{type:'Feature',geometry:{type:'Point',coordinates:[-106.7573112,38.7286671]},properties:{id,name:'One Mile Campground',type:'established',fee_status:'unknown'}},note:'',arrive:'',depart:''}]));},OSM);
    await page.goto('/#site='+OSM,{waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());
    const popup=page.locator('.leaflet-popup .kt-site-popup');
    await popup.waitFor({timeout:60000});
    await expect(popup).toHaveAttribute('data-kt-place-id',RIDB);
    expect(await page.evaluate(()=>window.KampTrailTrip.getStops().length)).toBe(1);
    const own=['osm:node:3430546635','usfs:71304','osm:way:980370706','usfs:31682','usfs:11426','usfs:77527','usfs:5627','usfs:4217','osm:node:6598179957','osm:way:369742932','ridb:234055'];
    const merged={'osm:way:330968086':'ridb:232248','osm:relation:12797522':'ridb:233895','osm:way:1163080802':'usfs:5626','osm:way:702606109':'usfs:4216'};
    const seen=await page.evaluate(async ids=>{await window.KampTrailData.whenIdentityReady?.();return Object.fromEntries(ids.map(id=>[id,window.KampTrailData.publishedId(id)]));},[...own,...Object.keys(merged)]);
    expect(seen).toEqual({...Object.fromEntries(own.map(id=>[id,id])),...merged});
    // Each deferred or pending record opens its own card, not its neighbour's.
    for(const id of ['osm:way:980370706','usfs:31682','osm:way:369742932','ridb:234055']){
      await page.goto('about:blank');
      await page.goto('/#site='+id,{waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());
      await popup.waitFor({timeout:60000});
      await expect(popup).toHaveAttribute('data-kt-place-id',id);
      await expect(popup.locator('.kt-member-notice')).toHaveCount(0);
    }
    expect(errors).toEqual([]);
  });

}
