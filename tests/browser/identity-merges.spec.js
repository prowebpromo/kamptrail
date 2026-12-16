// 2.60.4 and 2.60.5: a link or saved stop for a listing the merge ledger absorbed opens its host. Real catalogue files.
const {test,expect}=require('@playwright/test');
test.setTimeout(90000);
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
const USFS='usfs:33452',RIDB='ridb:232156',OSM='osm:way:335221812';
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
    // Round 1 review, finding 2: the Forest Service record says closed (imported 2026-11-29). That stays the record's
    // statement, with its source and date. It is not this listing's status, and no closure notice is raised from it.
    const notice=popup.locator('.kt-member-notice[data-kt-member="'+USFS+'"]');
    await expect(notice).toHaveCount(1);
    await expect(notice).toContainText('A separate Forest Service record for this campground, imported 2026-11-29, says:');
    await expect(notice).toContainText('status “closed”');
    await expect(notice).toContainText('season “May 23 to Oct. 7 (weather dependent)”');
    await expect(notice).toContainText('It does not set the status shown for this listing and may be out of date.');
    await expect(notice.locator('a')).toHaveAttribute('href','https://www.fs.usda.gov/recarea/gmug/recarea/?recid=33452');
    await expect(popup.locator('.kt-closure-notice')).toHaveCount(0);
    await expect(popup).not.toContainText('Status (agency):');
    // The fee class came from that record and names it.
    await expect(popup.locator('.kt-fee-evidence')).toContainText('US Forest Service, imported 2026-11-29');
    const own=await page.evaluate(async id=>{const p=window.KampTrailData.getCampsiteById(id).properties;const row=(await (await fetch('data/campsites/search-index.json')).json()).sites.find(site=>site.id===id);
      return {status:p.open_status??null,season:p.season??null,restrictions:p.restrictions??null,fee:p.fee_status,feeFrom:p.fee_source_record_id,compactStatus:row.m.o??null,compactFee:row.m.f};},RIDB);
    expect(own).toEqual({status:null,season:null,restrictions:null,fee:'paid',feeFrom:USFS,compactStatus:null,compactFee:'paid'});
    expect(await popup.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(false);
    expect(errors).toEqual([]);
  });
}
