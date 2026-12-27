// 2.68.0: reviewed dump station closures and access on the map, in the popup and in the nearby list.
const {test,expect}=require('@playwright/test');
const AxeBuilder=require('@axe-core/playwright').default;
const {createHash}=require('node:crypto');
const {bindCampsiteFixture}=require('./helpers/campsite-fixture');
test.use({serviceWorkers:'block'});
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=','base64');
const stamp='2026-01-01T00:00:00Z',snapshot='e'.repeat(24),kinds=['dump','water','lpg','showers','laundry','groceries','fuel'];
const dump=(id,coordinates,name='')=>({id:`osm:node:${id}`,osm_type:'node',osm_id:String(id),osm_version:1,edited_at:stamp,coordinates,name,categories:['dump'],tags:{amenity:'sanitary_dump_station'},states:['UT'],source_region:'UT'});
const items=[dump(1,[-111.88,40.755]),dump(2,[-111.86,40.76],'Open park'),dump(3,[-111.90,40.76],'Unreviewed')];
const reviews={version:1,source:{name:'Boondock or Bust',url:'https://boondockorbust.com/rv-water-dump-station-finder/',license:'ODbL-1.0',feed_revision:1},retrieved_at:'2026-01-02T00:00:00Z',count:2,records:{
 'osm:node:1':{match:'osm_id',finder_id:'wt-1',status:'closed',access:'public',reviewed:'2026-01-01',name:'Hill <img src=x onerror=alert(1)> Park',notes:'The county closes it for winter.',closure_type:'seasonal',source_url:'https://example.gov/hill'},
 'osm:node:2':{match:'osm_id',finder_id:'wt-2',status:'listed',access:'campers_only',reviewed:'2026-01-01',price:'$5.'}}};
async function open(page,context,{mobile=false,missing=false,stations=items,file=reviews}={}){
 if(mobile)await page.setViewportSize({width:390,height:844});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await context.route(/^https:\/\//,r=>r.fulfill({contentType:'image/png',body:pixel}));
 const raw=JSON.stringify({version:2,snapshot_id:snapshot,shard_id:'utah',items:stations});
 const index={version:2,snapshot_id:snapshot,generated_at:stamp,source:{name:'OpenStreetMap contributors',license:'ODbL-1.0',copyright_url:'https://www.openstreetmap.org/copyright'},total:stations.length,coverage:[{region:'UT',kind:'geofabrik',url:'https://download.geofabrik.de/north-america/us/utah-latest.osm.pbf',extract_timestamp:stamp,retrieved_at:stamp,sha256:'b'.repeat(64),license:'ODbL-1.0',categories:kinds,count:stations.length}],shards:[{id:'utah',url:`snapshots/${snapshot}/utah.json`,bbox:[-112,40,-111,41],sha256:createHash('sha256').update(raw).digest('hex'),bytes:Buffer.byteLength(raw),count:stations.length,counts:Object.fromEntries(kinds.map(k=>[k,k==='dump'?stations.length:0]))}]};
 await page.route('**/data/services/**',r=>{const u=r.request().url();if(u.endsWith('dump-reviews.json'))return missing?r.fulfill({status:404,body:''}):r.fulfill({contentType:'application/json',body:JSON.stringify(file)});return r.fulfill({contentType:'application/json',body:u.endsWith('index.json')?JSON.stringify(index):raw});});
 const camp={type:'Feature',geometry:{type:'Point',coordinates:[-111.88,40.75]},properties:{id:'camp:pilot',name:'Pilot campground',schema_version:3,type:'established',source:'US Forest Service',camping_activity:'Campground Camping',amenities:[],rig_friendly:[]}};
 const json=(r,d)=>r.fulfill({contentType:'application/json',body:JSON.stringify(d)});
 await page.route('**/data/campsites/index.json',r=>json(r,{states:[{state:'UT',count:1}],total_sites:1}));
 await page.route('**/data/campsites/agency/index.json',r=>json(r,{version:1,states:[]}));
 await page.route('**/data/campsites/ridb-sites.json',r=>json(r,{version:1,facilities:{}}));
 await page.route('**/data/campsites/*_merged.geojson',r=>json(r,{type:'FeatureCollection',features:[camp]}));
 await bindCampsiteFixture(page,{states:['UT'],features:[camp]});
 await page.addInitScript(()=>localStorage.setItem('kt_last_position',JSON.stringify({lat:40.757,lng:-111.88,zoom:13})));
 await page.goto('/');await page.evaluate(()=>window.KampTrailMapLoader?.start());await page.waitForFunction(()=>window.KampTrailLayers&&window.KampTrailServices&&window.map);
 await page.evaluate(()=>KampTrailLayers.showServices());await expect.poll(()=>page.evaluate(()=>KampTrailLayers.serviceIds().length)).toBe(stations.length);
 return errors;
}
const popupFor=async(page,id,center=true)=>{if(center){await page.evaluate(()=>{map.closePopup();map.setView([40.757,-111.88],13,{animate:false});});await expect.poll(()=>page.evaluate(id=>{let on=false;map.eachLayer(l=>{if(l.ktServiceId===id)on=true;});return on;},id)).toBe(true);await page.waitForTimeout(500);}
 await page.evaluate(id=>map.eachLayer(l=>{if(l.ktServiceId===id)l.openPopup();}),id);const popup=page.locator(`.kt-svc-popup[data-service-id="${id}"]`);await expect(popup).toBeVisible();return popup;};
for(const mobile of [false,true])test('a closed dump station stays on the map, marked, and its popup leads with the closure, '+(mobile?'mobile':'desktop'),async({page,context})=>{
 const errors=await open(page,context,{mobile});
 await expect(page.locator('.kt-svc-icon-closed')).toHaveCount(1);await expect(page.locator('.kt-svc-icon-closed')).toHaveAttribute('title',/closed for the season/);
 const closed=await popupFor(page,'osm:node:1');await expect(closed.locator('.kt-svc-review-closed strong')).toHaveText('Dump station closed for the season');
 await expect(closed).toContainText('Boondock or Bust review, 2026-01-01');await expect(closed).toContainText('The county closes it for winter.');await expect(closed.locator('img')).toHaveCount(0);
 await expect(closed.getByRole('link',{name:'Source checked'})).toHaveAttribute('href','https://example.gov/hill');await expect(closed.getByRole('link',{name:'Boondock or Bust dump station finder'})).toBeVisible();
 expect((await new AxeBuilder({page}).include('.kt-svc-popup').analyze()).violations).toEqual([]);
 const box=await closed.boundingBox();expect(box.x>=0&&box.x+box.width<=(mobile?390:1440)).toBe(true);
 await closed.getByRole('button',{name:'Save service stop'}).click();expect(await page.evaluate(()=>KampTrailTrip.getStops().find(s=>s.id==='osm:node:1').feature.properties.service_evidence)).toContain('closed for the season');
 const campers=await popupFor(page,'osm:node:2');await expect(campers.locator('.kt-svc-review strong')).toHaveText('Dump station for registered campers only');expect((await new AxeBuilder({page}).include('.kt-svc-popup').analyze()).violations).toEqual([]);
 const none=await popupFor(page,'osm:node:3');await expect(none).toBeVisible();await expect(none.locator('.kt-svc-review')).toHaveCount(0);expect(errors).toEqual([]);
});
test('the nearby list picks an open dump station over a nearer closed one and shows its review',async({page,context})=>{
 await open(page,context);const text=await page.evaluate(async()=>{const box=document.createElement('div');document.body.append(box);KampTrailServices.setCategories(['dump']);await KampTrailData.renderNearbyServices(box,40.7551,-111.88);return box.innerText;});
 expect(text).toMatch(/Dump station: (Open park|Unreviewed)/);expect(text).not.toContain('Hill');
});
test('without the review file every station still shows and the panel says closures may be missing',async({page,context})=>{
 const errors=await open(page,context,{missing:true});await expect(page.locator('.kt-svc-icon-closed')).toHaveCount(0);await expect(page.locator('.kt-services-status')).toContainText('closures could not load');expect(errors).toEqual([]);
});
test('a popup stays open when fitting it into view pans the map and the stations around it reload',async({page,context})=>{
 await open(page,context,{mobile:true});
 // Put the station at the top edge, so opening its popup must pan the map.
 await page.evaluate(()=>{window.moves=0;map.on('moveend',()=>window.moves++);const p=map.latLngToContainerPoint([40.755,-111.88]);map.panBy([0,p.y-20],{animate:false});});await expect.poll(()=>page.evaluate(()=>KampTrailLayers.serviceIds().includes('osm:node:1'))).toBe(true);await page.waitForTimeout(600);
 const before=await page.evaluate(()=>window.moves),popup=await popupFor(page,'osm:node:1',false);await expect.poll(()=>page.evaluate(()=>window.moves)).toBeGreaterThan(before);
 await page.waitForTimeout(1200);await expect(popup).toBeVisible();expect(await page.evaluate(()=>KampTrailLayers.serviceIds().filter(id=>id==='osm:node:1').length)).toBe(1);
});
// Fold two stations 5 m apart, unfold them, and read the upper one at the top edge, so its popup must pan the map.
test('a popup on an unfolded cluster survives its own pan, and the map catches up when it closes',async({page,context})=>{
 const pair=[dump(1,[-111.88,40.755]),dump(2,[-111.88,40.75504]),dump(4,[-111.88,40.7655])];await open(page,context,{mobile:true,stations:pair});
 await page.evaluate(()=>{map.setView([40.755,-111.88],16,{animate:false});});await expect.poll(()=>page.evaluate(()=>KampTrailLayers.serviceIds().includes('osm:node:1'))).toBe(true);await page.waitForTimeout(500);
 await page.evaluate(()=>{const p=map.latLngToContainerPoint([40.755,-111.88]);map.panBy([0,p.y-60],{animate:false});});await page.waitForTimeout(700);
 await page.locator('.kt-svc-cluster').click();await page.waitForTimeout(900);
 if(!await page.evaluate(()=>{let on=false;map.eachLayer(l=>{if(l.ktServiceId==='osm:node:1')on=true;});return on;})){await page.locator('.kt-svc-cluster').first().click();await page.waitForTimeout(900);}
 await page.evaluate(()=>{window.moves=0;map.on('moveend',()=>window.moves++);});const popup=await popupFor(page,'osm:node:1',false);
 await page.evaluate(()=>map.panBy([15,15],{animate:false}));await expect.poll(()=>page.evaluate(()=>window.moves)).toBeGreaterThan(0);await page.waitForTimeout(1200);await expect(popup).toBeVisible();
 await page.evaluate(()=>{map.closePopup();map.setView([40.76,-111.88],13,{animate:false});});await expect.poll(()=>page.evaluate(()=>KampTrailLayers.serviceIds().sort().join())).toBe('osm:node:1,osm:node:2,osm:node:4');
});
test('a popup survives a pan that brings a close neighbour into view, then the neighbour appears once it closes',async({page,context})=>{
 // The neighbour sits just past the right edge, close enough to cluster with the station being read.
 const lone=[dump(1,[-111.88,40.755]),dump(5,[-111.8795,40.755])];await open(page,context,{mobile:true,stations:lone.concat(dump(3,[-111.90,40.76]))});
 await page.evaluate(()=>{map.setView([40.755,-111.88],16,{animate:false});const p=map.latLngToContainerPoint([40.755,-111.88]),s=map.getSize();map.panBy([p.x-s.x+6,0],{animate:false});});
 await expect.poll(()=>page.evaluate(()=>KampTrailLayers.serviceIds().join())).toBe('osm:node:1');await page.waitForTimeout(400);
 await page.evaluate(()=>{map.eachLayer(l=>{if(l.ktServiceId==='osm:node:1'){l.getPopup().options.autoPan=false;l.openPopup();}});});await page.waitForTimeout(700);
 await page.evaluate(()=>map.panBy([80,0],{animate:false}));await page.waitForTimeout(1200);
 expect(await page.evaluate(()=>[map.getBounds().contains([40.755,-111.8795]),map.getBounds().contains([40.755,-111.88])])).toEqual([true,true]);
 await expect(page.locator('.kt-svc-popup[data-service-id="osm:node:1"]')).toHaveCount(1);
 await page.evaluate(()=>map.closePopup());await expect.poll(()=>page.evaluate(()=>KampTrailLayers.serviceIds().sort().join())).toBe('osm:node:1,osm:node:5');
});
test('panning the station being read out of view reloads the services there',async({page,context})=>{
 await open(page,context);await popupFor(page,'osm:node:2');await page.evaluate(()=>map.setView([40.76,-111.905],15,{animate:false}));
 await expect.poll(()=>page.evaluate(()=>KampTrailLayers.serviceIds().join())).toBe('osm:node:3');await expect(page.locator('.kt-svc-popup')).toHaveCount(0);
});
for(const mobile of [false,true])test('an unreviewed pin next to a closed station keeps its normal marker and says what is beside it, '+(mobile?'mobile':'desktop'),async({page,context})=>{
 const file={...reviews,beside:{'osm:node:3':{id:'osm:node:1',meters:25}}},errors=await open(page,context,{mobile,file});
 await expect(page.locator('.kt-svc-icon-closed')).toHaveCount(1);const popup=await popupFor(page,'osm:node:3');
 await expect(popup.locator('.kt-svc-review-beside strong')).toHaveText('This pin is not reviewed');await expect(popup).toContainText('Another dump station about 80 ft away was marked closed for the season. Boondock or Bust review, 2026-01-01.');
 await expect(popup.locator('.kt-svc-review-closed')).toHaveCount(0);await expect(popup.getByRole('link',{name:'Source checked'})).toHaveCount(0);await expect(popup.getByText('Unreviewed',{exact:true})).toBeVisible();
 expect((await new AxeBuilder({page}).include('.kt-svc-popup').analyze()).violations).toEqual([]);expect(errors).toEqual([]);
});
