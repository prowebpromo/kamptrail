// 2.60.4 and 2.60.5: a link or saved stop for a listing the merge ledger absorbed opens its host. The named listings are
// frozen copies of real records, published by the real build. The last test checks the same rules on the current catalogue.
const {test,expect}=require('@playwright/test');
const fs=require('node:fs'),path=require('node:path');
const {publishFrozen,serveFrozen}=require('./helpers/frozen-catalogue.js');
test.use({serviceWorkers:'block'});
test.setTimeout(90000);
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
const USFS='usfs:33452',RIDB='ridb:232156',OSM='osm:way:335221812';
const source=require('../fixtures/one-mile-catalogue.json');
// The same catalogue after the Forest Service record for One Mile changed.
const withMember=change=>{const data=structuredClone(source);change(data.agency.CO.find(f=>f.properties.id===USFS).properties);return publishFrozen(data);};
const frozen=publishFrozen(source),member=source.agency.CO.find(f=>f.properties.id===USFS).properties;
// The app's rule for what a member may say: "none" and "unreachable" are not operating statuses.
const statusOf=p=>typeof p.open_status==='string'&&p.open_status.trim()&&!['none','unreachable'].includes(p.open_status.trim().toLowerCase())?p.open_status:null;
for(const size of [{name:'desktop',width:1280,height:900},{name:'phone',width:390,height:844}]){
  test(`${size.name}: the former Forest Service link for One Mile opens the merged listing`,async({page,context})=>{
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.setViewportSize(size);
    await serveFrozen(context,frozen);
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
    await expect(notice).toContainText('status “closed”');
    await expect(notice).toContainText('season “May 23 to Oct. 7 (weather dependent)”');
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
    await serveFrozen(context,frozen);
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

// What the notice shows follows the member's record: each part appears only when the record has it, a failed lookup is
// not a status, and a record with nothing to say leaves no notice. None of it ever becomes the listing's own status.
const clear=(p,keys)=>{for(const key of keys)delete p[key];};
const FEE=Object.keys(member).filter(key=>key==='cost'||key.startsWith('fee'));
const VARIANTS=[
  {name:'a closed record with a season',change:()=>{},shows:['status “closed”','season “May 23 to Oct. 7 (weather dependent)”','restrictions “'],hides:[],fee:'paid'},
  {name:'an open record with no season',change:p=>{p.open_status='open';clear(p,['season','restrictions']);},shows:['status “open”'],hides:['season “','restrictions “'],fee:'paid'},
  {name:'status “none” beside a season',change:p=>{p.open_status='none';},shows:['season “May 23'],hides:['status “'],fee:'paid'},
  {name:'a failed status lookup beside a season',change:p=>{p.open_status='unreachable';},shows:['season “May 23'],hides:['status “','unreachable'],fee:'paid'},
  {name:'only a fee, which the listing itself now shows',change:p=>{p.open_status='none';clear(p,['season','restrictions','stay_limit']);},shows:null,fee:'paid'},
  {name:'nothing at all',change:p=>{p.open_status='none';clear(p,['season','restrictions','stay_limit',...FEE]);p.fee_status='unknown';},shows:null,fee:'unknown'},
];
for(const variant of VARIANTS)test('a member record with '+variant.name+' shows exactly that',async({page,context})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await serveFrozen(context,withMember(variant.change));
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  await page.goto('/#site='+USFS,{waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());
  const popup=page.locator('.leaflet-popup .kt-site-popup'),notice=popup.locator('.kt-member-notice');
  await popup.waitFor({timeout:60000});
  await expect(popup).toHaveAttribute('data-kt-place-id',RIDB);
  await expect(notice).toHaveCount(variant.shows?1:0);
  if(variant.shows){
    await expect(notice).toHaveAttribute('data-kt-member',USFS);
    for(const text of variant.shows)await expect(notice).toContainText(text);
    for(const text of variant.hides)await expect(notice).not.toContainText(text);
  }
  await expect(popup.locator('.kt-closure-notice')).toHaveCount(0);
  await expect(popup).not.toContainText('Status (agency):');
  const own=await page.evaluate(id=>{const p=KampTrailData.getCampsiteById(id).properties;return {status:p.open_status??null,season:p.season??null,restrictions:p.restrictions??null,fee:p.fee_status};},RIDB);
  expect(own).toEqual({status:null,season:null,restrictions:null,fee:variant.fee});
  expect(errors).toEqual([]);
});

test('current catalogue: a merged Forest Service record is quoted as it is today and never sets its host\'s status',async({page,context})=>{
  const read=file=>JSON.parse(fs.readFileSync(path.join(__dirname,'../../data/campsites',file),'utf8'));
  const sites=new Map(read('search-index.json').sites.map(s=>[s.id,s]));
  // One Mile while it is published, otherwise the first other pair of the same kind.
  const pairs=read('identity-merges.json').merges.filter(m=>m.absorbed.startsWith('usfs:')&&m.host.startsWith('ridb:')&&sites.get(m.host)?.legacy_ids.includes(m.absorbed)).sort((a,b)=>(b.absorbed===USFS)-(a.absorbed===USFS));
  let host,record;
  for(const pair of pairs){host=sites.get(pair.host);record=read('agency/'+host.states[0]+'.geojson').features.find(f=>f.properties.id===pair.absorbed)?.properties;if(record)break;}
  expect(record,'the catalogue holds a merged Forest Service record').toBeTruthy();
  await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
  await page.goto('/#site='+encodeURIComponent(record.id),{waitUntil:'domcontentloaded'});await page.evaluate(()=>window.KampTrailMapLoader?.start());
  const popup=page.locator('.leaflet-popup .kt-site-popup'),notice=popup.locator('.kt-member-notice[data-kt-member="'+record.id+'"]');
  await popup.waitFor({timeout:60000});
  await expect(popup).toHaveAttribute('data-kt-place-id',host.id);
  const status=statusOf(record),feeFrom=await page.evaluate(id=>KampTrailData.getCampsiteById(id).properties.fee_source_record_id??null,host.id);
  const said=!!(status||record.season||record.restrictions||record.stay_limit||(record.fee_text&&record.fee_status&&record.fee_status!=='unknown'&&feeFrom!==record.id));
  await expect(notice).toHaveCount(said?1:0);
  if(said){
    if(record.retrieved_at)await expect(notice).toContainText('imported '+record.retrieved_at);
    if(status)await expect(notice).toContainText('status “'+status+'”');else await expect(notice).not.toContainText('status “');
    if(record.season)await expect(notice).toContainText('season “'+record.season+'”');else await expect(notice).not.toContainText('season “');
  }
  // The index leaves out a status of "none", so both sides are read as a stated status or nothing.
  expect(statusOf({open_status:await page.evaluate(id=>KampTrailData.getCampsiteById(id).properties.open_status??null,host.id)})).toBe(statusOf({open_status:host.m.o??null}));
});
