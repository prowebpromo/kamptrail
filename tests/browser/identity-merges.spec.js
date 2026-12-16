// 2.60.4: a link or saved stop for a listing the merge ledger absorbed opens its host. Real catalogue files.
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
    expect(state).toEqual({resolved:RIDB,members:[USFS],type:'established',ownListing:false,hostCount:1,published:RIDB,osmStillSeparate:true,stops:1,markers:1});
    expect(await popup.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(false);
    expect(errors).toEqual([]);
  });
}
