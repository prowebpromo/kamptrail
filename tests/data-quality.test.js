const {test}=require('node:test');
const assert=require('node:assert/strict');
const quality=require('../data-quality.js');
const point=(properties={},coordinates=[-73,43])=>({type:'Feature',geometry:{type:'Point',coordinates},properties:{name:'Pine Campground',...properties}});
const normalize=p=>quality.normalizeFeature(point(p));

test('legacy RIDB estimates remain unknown rather than free or paved',()=>{
  const site=normalize({id:'NY-001',source:'recreation.gov',facility_id:42,cost:0,amenities:['water'],rig_friendly:['RV'],road_difficulty:'paved'});
  assert.equal(site.properties.id,'ridb:42');
  assert.equal(site.properties.cost,null);assert.equal(site.properties.fee_status,'unknown');
  assert.deepEqual(site.properties.amenities,[]);assert.deepEqual(site.properties.rig_friendly,[]);assert.equal(site.properties.road_difficulty,null);
  assert.ok(site.properties.legacy_ids.includes('NY-001'));
});
test('legacy invented $15 is also unknown; schema 3 fee facts survive',()=>{
  assert.equal(normalize({facility_id:42,cost:15}).properties.cost,null);
  const current=normalize({facility_id:42,schema_version:3,cost:24.5,fee_status:'paid'});
  assert.equal(current.properties.cost,24.5);assert.equal(current.properties.fee_status,'paid');
});
test('OSM free, paid amount unknown, and missing fee are distinct',()=>{
  const free=normalize({osm_id:1,tourism:'camp_site',fee:'no'});
  const paid=normalize({osm_id:2,tourism:'camp_site',fee:'yes'});
  const unknown=normalize({osm_id:3,tourism:'camp_site'});
  assert.equal(free.properties.cost,0);assert.equal(paid.properties.cost,null);assert.equal(paid.properties.fee_status,'paid');assert.equal(unknown.properties.fee_status,'unknown');
  assert.deepEqual(quality.applyFilters([free,paid,unknown],{cost:'free'}),[free]);
  assert.deepEqual(quality.applyFilters([free,paid,unknown],{cost:'paid'}),[paid]);
});
test('OSM structural types and positive amenity tags normalize',()=>{
  const site=normalize({osm_id:7,osm_type:'relation',tourism:'caravan_site',type:'multipolygon',toilets:'yes',drinking_water:'no',caravans:'yes'});
  assert.equal(site.properties.id,'osm:relation:7');assert.equal(site.properties.type,'established');
  assert.deepEqual(site.properties.amenities,['toilet']);assert.deepEqual(site.properties.rig_friendly,['trailer']);
  assert.equal(quality.applyFilters([site],{amenities:['water']}).length,0);
});
test('shared identity across states deduplicates and keeps legacy lookup aliases',()=>{
  const a=point({id:'CA-001',facility_id:123,cost:0,state:'CA'});
  const b=point({id:'NV-099',facility_id:123,cost:0,state:'NV'});
  const result=quality.cleanAndDedupeGeoJSON({features:[a,b]});
  assert.equal(result.features.length,1);assert.ok(result.features[0].properties.legacy_ids.includes('NV-099'));
});
test('snapshot state never supplies a missing source state or overrides an explicit value',()=>{
  for (const state of ['OK','TX']) {
    const missing=quality.normalizeFeature(point({id:'unreported'}),{state});
    assert.equal(missing.properties.state,null);
    assert.notEqual(missing.properties.state,state);
    assert.equal(quality.normalizeFeature(missing,{state}).properties.state,null);
    assert.equal(quality.normalizeFeature(point({'addr:state':'TX'}),{state}).properties.state,'TX');
    assert.equal(quality.normalizeFeature(point({state:'NM','addr:state':'TX'}),{state}).properties.state,'NM');
  }
});
test('only an exact identity duplicate fills an unreported state from an explicit source value',()=>{
  const missing=point({osm_id:71,osm_type:'node',tourism:'camp_site'});
  const reported=point({osm_id:71,osm_type:'node',tourism:'camp_site','addr:state':'TX'});
  for (const inputs of [[missing,reported],[reported,missing]]) {
    const result=quality.cleanAndDedupeGeoJSON({features:inputs},{state:'OK'});
    assert.equal(result.features.length,1);
    assert.equal(result.features[0].properties.state,'TX');
    assert.equal(result.features[0].properties.id,'osm:node:71');
    assert.deepEqual(result.features[0].geometry.coordinates,missing.geometry.coordinates);
  }
  const nearby=point({osm_id:72,osm_type:'node',tourism:'camp_site','addr:state':'TX'});
  assert.equal(quality.cleanAndDedupeGeoJSON({features:[missing,nearby]},{state:'OK'}).features[0].properties.state,null);
});
test('normalization is idempotent and withholds nearby OSM fees from legacy RIDB',()=>{
  const result=quality.cleanAndDedupeGeoJSON({features:[point({facility_id:1,cost:0}),point({osm_id:7,tourism:'camp_site',fee:'no',toilets:'yes'})]});
  const twice=quality.cleanAndDedupeGeoJSON(result);
  assert.equal(twice.features[0].properties.fee_status,'unknown');
  // R8: the nearby OSM element's toilets tag stays attributed to that element and is not the RIDB listing's.
  const p=twice.features[0].properties;assert.deepEqual(p.amenities,[]);assert.equal(p.osm_amenity_tags,null);
  assert.deepEqual(p.amenity_members.map(m=>[m.source_record_id,m.fields.toilets]),[[result.features[0].properties.legacy_ids.find(id=>id.startsWith('osm:')),'yes']]);
  assert.equal(quality.applyFilters(twice.features,{amenities:['toilet']}).length,0);assert.equal(quality.amenityEvidence(p).state,'no_source');
});
test('placeholder matching keeps real Demotte and Greatest campground names',()=>{
  assert.ok(normalize({name:'Demotte Campground'}));assert.ok(normalize({name:'Greatest Lake'}));
  assert.equal(normalize({name:'Sample Campsite'}),null);
});
test('invalid coordinates do not reach Leaflet; anonymous valid records get stable IDs',()=>{
  assert.equal(quality.normalizeFeature(point({},[null,43])),null);assert.equal(quality.normalizeFeature(point({},[0,0])),null);
  assert.equal(normalize({}).properties.id,normalize({}).properties.id);
});
test('aliases agree with filter vocabulary without promoting unknown rigs',()=>{
  const site=normalize({schema_version:3,amenities:['toilets','fire_rings','picnic_tables'],rig_friendly:['RV'],road_difficulty:'paved'});
  assert.deepEqual([...site.properties.amenities].sort(),['fire_ring','picnic_table','toilet']);
  assert.equal(quality.applyFilters([site],{amenities:['toilet'],rigSize:'rv',roadDifficulty:'paved'}).length,1);
  assert.equal(site.properties.amenity_record.source_record_id,site.properties.id,'own list keeps its own record attribution');
  assert.equal(quality.applyFilters([site],{rigSize:'big_rig'}).length,0);
});

test('conflicting source fees stay unknown after another matching record',()=>{
  const free=point({schema_version:3,cost:0});
  const paid=point({schema_version:3,cost:20});
  const result=quality.cleanAndDedupeGeoJSON({features:[free,paid,point({schema_version:3,cost:0})]});
  assert.equal(result.features.length,1);assert.equal(result.features[0].properties.fee_status,'unknown');assert.equal(result.features[0].properties.cost,null);
});
test('source fee conflicts survive subsequent state loads and RIDB fee enrichment',()=>{
  for (const [fee, agencyStatus, agencyCost] of [['no','paid',20],['yes','free',0]]) {
    const osm=point({osm_id:71,osm_type:'node',tourism:'camp_site',fee});
    const agency=point({facility_id:42,schema_version:3,camping_activity:'Campground Camping',fee_status:agencyStatus,cost:agencyCost});
    let result=quality.cleanAndDedupeGeoJSON({features:[osm,agency]});
    for (let load=0;load<3;load++) {
      // The loader cleans accumulated records each time another state arrives.
      const nextState=point({id:'next-state',name:'Other State Campground'},[-110,30]);
      result=quality.cleanAndDedupeGeoJSON({features:[...result.features,nextState]});
      for (const site of result.features) quality.attachSiteDetails(site,{'42':{f:'free'}});
      assert.equal(result.features.length,2);
      const p=result.features.find(f=>f.properties.name==='Pine Campground').properties;
      assert.equal(p.fee_conflict,true);assert.equal(p.fee_status,'unknown');assert.equal(p.cost,null);
      assert.equal(quality.applyFilters(result.features,{cost:'free'}).length,0);
      assert.equal(quality.applyFilters(result.features,{cost:'paid'}).length,0);
    }
  }
});
test('merged agency conditions survive normalization of retained OSM fee tags',()=>{
  for (const fee of ['yes','no']) {
    const osm=point({osm_id:71,osm_type:'node',tourism:'camp_site',fee});
    const agency=point({id:'usfs:42',schema_version:3,camping_activity:'Campground Camping',fee_status:'conditional',cost:null,fee_text:'No fee during winter.'});
    let result=quality.cleanAndDedupeGeoJSON({features:[osm,agency]});
    for (let load=0;load<3;load++) {
      result=quality.cleanAndDedupeGeoJSON(result);
      assert.equal(result.features[0].properties.fee_status,'conditional');
      assert.equal(result.features[0].properties.cost,null);
      assert.equal(result.features[0].properties.fee_text,'No fee during winter.');
      assert.equal(quality.applyFilters(result.features,{cost:'free'}).length,0);
    }
  }
});
test('a previously conflicting record keeps the fee unknown in either merge order',()=>{
  const free=point({schema_version:3,cost:0});
  const paid=point({schema_version:3,cost:20});
  const conflict=quality.cleanAndDedupeGeoJSON({features:[free,paid]}).features[0];
  for (const features of [[free,conflict],[conflict,free]]) {
    const result=quality.cleanAndDedupeGeoJSON({features});
    assert.equal(result.features.length,1);
    const p=result.features[0].properties;
    assert.equal(p.fee_conflict,true);assert.equal(p.fee_status,'unknown');assert.equal(p.cost,null);
    assert.equal(quality.applyFilters(result.features,{cost:'free'}).length,0);
  }
});
test('conflicting water reports do not advertise a verified water amenity',()=>{
  const result=quality.cleanAndDedupeGeoJSON({features:[point({osm_id:1,tourism:'camp_site',drinking_water:'yes'}),point({osm_id:2,tourism:'camp_site',drinking_water:'no'})]});
  // R8: each element keeps its own report. The kept element says yes. The merged element's "no" stays
  // visible as attributed member evidence and is never assigned to, or used against, the kept element.
  const p=result.features[0].properties;
  assert.deepEqual(p.amenities,['water']);assert.deepEqual(p.amenity_negatives,[]);
  assert.deepEqual(p.amenity_members.map(m=>[m.source_record_id,m.fields.drinking_water]),[[result.features[0].properties.legacy_ids.find(id=>id!==p.id&&id.startsWith('osm:')),'no']]);
  assert.equal(quality.amenityEvidence(p).amenities.water.status,'present');
});

test('MVP excludes explicit private/prohibited camping access while retaining commercial customer and permit records',()=>{
  for(const access of ['private','no','military'])assert.equal(normalize({osm_id:1,tourism:'camp_site',access}),null);
  const customers=normalize({osm_id:2,tourism:'camp_site',access:'customers',ownership:'private',fee:'yes'});
  assert.equal(customers.properties.access_status,'customers');
  assert.match(customers.properties.access_label,/Customers only/);
  const permit=normalize({osm_id:3,tourism:'camp_site',access:'permit'});
  assert.equal(permit.properties.access_status,'permit');
  assert.match(permit.properties.access_label,/Permit required/);
});
test('MVP excludes clear noncamping facilities without removing named campgrounds sharing those words',()=>{
  for(const name of ['Jackson Ranger District','Forest Supervisor Office','Forest Visitor Center','Cottonwood Picnic Site','Big Lake Day Use Area','Pine Boat Ramp','Baranof Lake Cabin','Heybrook Lookout','Teanaway Guard Station','Green River Lodge','US Naval Air Station','Buford Dam Park Shelters (GA)','Alpine Ranger Station']) {
    assert.equal(normalize({name,facility_id:3,type:'established'}),null,name);
  }
  for(const name of ['Sweetwater Guard Station Campground','Meeks Cabin Campground','Medicine Lodge Lake Campground','Cabin Creek RV Park','Picnic Point Campground']) {
    assert.ok(normalize({name,facility_id:3,type:'established'}),name);
  }
});
test('explicit named OSM campsites survive ambiguous names and missing fees, with access remaining unknown',()=>{
  const site=normalize({name:'Log Cabin Resort',osm_id:4,tourism:'caravan_site',ownership:'private'});
  assert.ok(site);assert.equal(site.properties.fee_status,'unknown');
  assert.equal(site.properties.access_status,'unknown');assert.equal(site.properties.access_label,'Access not verified');
  assert.equal(site.properties.camping_evidence,'osm_campsite_tag');
});
test('explicit closed/disused camping records are omitted and ambiguous RIDB activity records are not called campgrounds',()=>{
  for(const tags of [{disused:'yes'},{abandoned:'yes'},{'disused:tourism':'camp_site'},{camping:'no'}])assert.equal(normalize({osm_id:4,tourism:'camp_site',...tags}),null);
  const site=normalize({name:'Lyons Ferry Marina',facility_id:20,type:'established'});
  assert.ok(site);assert.equal(site.properties.type,'other');
  assert.equal(site.properties.camping_classification,'unverified_camping_record');
  const again=quality.normalizeFeature(site);
  assert.equal(again.properties.type,'other');assert.equal(again.properties.access_status,'unknown');
});


test('direct source intro preserves legitimate short RIDB campground names without trusting later nearby mentions',()=>{
  const site=normalize({name:'FRENCHMAN',facility_id:232137,type:'established',description:'<h2>Overview</h2><p>Frenchman Campground sits along its namesake lake. Nearby boating is popular.</p>'});
  assert.equal(site.properties.type,'established');assert.equal(site.properties.camping_evidence,'source_intro_camping');
  const ambiguous=normalize({name:'Lake Recreation Area',facility_id:99,type:'established',description:'A recreation area on Lake X. A campground is located several miles away.'});
  assert.equal(ambiguous.properties.type,'other');
  assert.equal(normalize({name:'Lake Recreation Area',facility_id:99,description:'No overnight camping is permitted here.'}),null);
});
test('nearby distinct OSM records do not lend permit access to the canonical element',()=>{
  const result=quality.cleanAndDedupeGeoJSON({features:[point({osm_id:1,osm_type:'node',tourism:'camp_site'}),point({osm_id:2,osm_type:'node',tourism:'camp_site',access:'permit'})]});
  assert.equal(result.features.length,1);assert.equal(result.features[0].properties.access_status,'unknown');
  assert.equal(result.features[0].properties.unverified_osm_matches[0].access_status,'permit');
});

test('index OSM fee ownership survives repeated cleaning and state loads',()=>{
  for (const fee of ['no','yes']) {
    const a=point({osm_id:1,osm_type:'node',tourism:'camp_site'});
    const b=point({osm_id:2,osm_type:'node',tourism:'camp_site',fee});
    let result=quality.cleanAndDedupeGeoJSON({features:[a,b]});
    for(let i=0;i<3;i++) {
      result=quality.cleanAndDedupeGeoJSON({features:[...result.features,b]});
      const p=result.features[0].properties;
      assert.equal(result.features.length,1);assert.equal(p.id,'osm:node:1');
      assert.equal(p.fee_status,'unknown');assert.equal(p.cost,null);
      assert.equal(quality.applyFilters(result.features,{cost:'free'}).length,0);
      assert.equal(quality.applyFilters(result.features,{cost:'paid'}).length,0);
      assert.ok(p.fee_evidence_records.some(r=>r.source_record_id==='osm:node:2'));
      assert.equal(p.unverified_osm_matches.length,1);
    }
  }
});

test('exact OSM identity duplicates can still fill explicit fee and access evidence',()=>{
  const a=point({osm_id:1,osm_type:'node',tourism:'camp_site'});
  const b=point({osm_id:1,osm_type:'node',tourism:'camp_site',fee:'no',access:'permit'});
  const result=quality.cleanAndDedupeGeoJSON({features:[a,b]});
  assert.equal(result.features.length,1);assert.equal(result.features[0].properties.fee_status,'free');
  assert.equal(result.features[0].properties.access_status,'permit');
});

test('legacy OSM identities with unknown element types cannot borrow nearby fees',()=>{
  const result=quality.cleanAndDedupeGeoJSON({features:[point({osm_id:1,tourism:'camp_site'}),point({osm_id:2,tourism:'camp_site',fee:'no',access:'permit'})]});
  assert.equal(result.features[0].properties.fee_status,'unknown');
  assert.equal(result.features[0].properties.access_status,'unknown');
});


test('public MVP cleaner excludes unverified activity listings by default while diagnostic callers can retain them',()=>{
  const campground=point({name:'Pine Campground',facility_id:1});
  const unverified=point({name:'Lake Recreation Area',facility_id:2,description:'A general recreation area near the lake.'},[-74,44]);
  assert.ok(quality.normalizeFeature(unverified));
  const publicSites=quality.cleanAndDedupeGeoJSON({features:[campground,unverified]});
  assert.equal(publicSites.features.length,1);assert.equal(publicSites.features[0].properties.name,'Pine Campground');
  const diagnostic=quality.cleanAndDedupeGeoJSON({features:[campground,unverified]},{includeUnverified:true});
  assert.equal(diagnostic.features.length,2);
  assert.equal(diagnostic.features[1].properties.camping_classification,'unverified_camping_record');
});

test('RV length and hookup filters use Recreation.gov site summaries and never match unknowns', () => {
  const DQ = require('../data-quality.js');
  const mk = (fid) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [-110, 40]}, properties: {id: `ridb:${fid}`, facility_id: fid, amenities: [], rig_friendly: [], rating: null}});
  const eq = o => ['rv','trailer','fifth_wheel','motorhome','truck_camper','pop_up','camper_van'].map(k => o[k] ?? -1);
  // 2.61.0 evidence: site classes. Campground 2 lists sites but none take RV-type equipment.
  const table = {'1': {t: 10, r: 6, L: 40, g: [[25, 3, 2], [40, 3, 4]], e: 6, w: 6, v: [[2, eq({rv: 25}), 0, 0, 30, 1, -1, 0], [4, eq({rv: 40}), 0, 0, 30, 1, -1, 0]]}, '2': {t: 5, r: 0, L: 0, v: []}};
  const a = DQ.attachSiteDetails(mk(1), table), b = DQ.attachSiteDetails(mk(2), table), c = DQ.attachSiteDetails(mk(3), table);
  assert.strictEqual(a.properties.rv_max_length, 40);
  assert.strictEqual(b.properties.rv_max_length, null);
  assert.strictEqual(c.properties.rv_max_length, undefined);
  assert.strictEqual(DQ.suitability(a.properties, DQ.rigCriteria({rigLength: 30})).qualifying, 4);
  assert.deepStrictEqual(DQ.applyFilters([a, b, c], {rigLength: 35}).map(s => s.properties.id), ['ridb:1']);
  assert.deepStrictEqual(DQ.applyFilters([a, b, c], {rigLength: 45}), []);
  assert.deepStrictEqual(DQ.applyFilters([a, b, c], {hookups: ['electric', 'water']}).map(s => s.properties.id), ['ridb:1']);
  assert.deepStrictEqual(DQ.applyFilters([a, b, c], {hookups: ['sewer']}), []);
});

test('Recreation.gov fee evidence fills only unknown fees', () => {
  const DQ = require('../data-quality.js');
  const mk = (fid, extra = {}) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [-110, 40]}, properties: {id: `ridb:${fid}`, facility_id: fid, fee_status: 'unknown', cost: null, amenities: [], rig_friendly: [], ...extra}});
  const t = {'1': {t: 0, r: 0, L: 0, f: 'free', fe: 'fee_text', sl: '14 days'}, '2': {t: 0, r: 0, L: 0, rs: 1}, '3': {t: 0, r: 0, L: 0, f: 'free', fe: 'fee_text'}, '4': {t: 0, r: 0, L: 0, f: 'paid', fe: 'fee_text', c: 22}};
  const a = DQ.attachSiteDetails(mk(1), t).properties;
  assert.deepStrictEqual([a.fee_status, a.cost, a.stay_limit], ['free', 0, '14 days']);
  const b = DQ.attachSiteDetails(mk(2), t).properties;
  // Reservable alone stays unknown.
  assert.deepStrictEqual([b.fee_status, b.cost, b.fee_evidence, b.reservable], ['unknown', null, undefined, true]);
  const c = DQ.attachSiteDetails(mk(3, {fee_status: 'paid', cost: 15}), t).properties;
  assert.deepStrictEqual([c.fee_status, c.cost], ['paid', 15]);
  const d = DQ.attachSiteDetails(mk(4), t).properties;
  assert.deepStrictEqual([d.fee_status, d.cost], ['paid', 22]);
});

test('agency records count as camping, keep fee wording, and fill an unknown Recreation.gov fee on merge', () => {
  const DQ = require('../data-quality.js');
  const ridb = {type:'Feature',geometry:{type:'Point',coordinates:[-120.0,48.7]},properties:{name:'TIFFANY SPRINGS CAMPGROUND',facility_id:'500',source:'recreation.gov',type:'established'}};
  const usfs = {type:'Feature',geometry:{type:'Point',coordinates:[-120.002,48.7012]},properties:{id:'usfs:77',name:'Tiffany Springs Campground',camping_activity:'Campground Camping',schema_version:3,field_provenance:{cost:'x'},fee_status:'free',cost:0,fee_text:'No fee.',fee_source:'US Forest Service',fee_checked:'2026-10-28',amenities:[],rig_friendly:[]}};
  const out = DQ.cleanAndDedupeGeoJSON({type:'FeatureCollection',features:[ridb,usfs]}).features;
  assert.strictEqual(out.length, 1);
  assert.deepStrictEqual([out[0].properties.fee_status, out[0].properties.fee_text, out[0].properties.fee_source], ['free', 'No fee.', 'US Forest Service']);
  const lone = DQ.cleanAndDedupeGeoJSON({type:'FeatureCollection',features:[{...usfs,properties:{...usfs.properties,name:'Geisinger',fee_status:'conditional',cost:null}}]}).features[0];
  assert.strictEqual(lone.properties.fee_status, 'conditional');
  assert.strictEqual(DQ.applyFilters([lone], {rigLength: 30}).length, 0);
  assert.strictEqual(DQ.applyFilters([lone], {rigLength: 30, rigIncludeUnknown: true}).length, 1);
});

test('rig length and hookups must be met by one campsite, not different sites in a campground', () => {
  const DQ = require('../data-quality.js');
  const mk = (fid) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [-110, 40]}, properties: {id: `ridb:${fid}`, facility_id: fid, amenities: [], rig_friendly: [], rating: null}});
  // Campground 1: a 50 ft unpowered site and a 20 ft powered site. Campground 2: one 45 ft powered site. Campground 3: lengths not documented, one powered site.
  const eq = o => ['rv','trailer','fifth_wheel','motorhome','truck_camper','pop_up','camper_van'].map(k => o[k] ?? -1);
  const table = {'1': {t: 2, r: 2, L: 50, v: [[1, eq({rv: 20}), 0, 0, 30, 0, 0, 0], [1, eq({rv: 50}), 0, 0, -1, 0, 0, 0]]}, '2': {t: 1, r: 1, L: 45, v: [[1, eq({rv: 45}), 0, 0, 30, 0, 0, 0]]},
    '3': {t: 1, r: 1, L: 0, v: [[1, eq({rv: 0}), 0, 0, 30, 0, 0, 0]]}};
  const sites = ['1', '2', '3'].map(id => DQ.attachSiteDetails(mk(id), table));
  const ids = f => DQ.applyFilters(sites, f).map(s => s.properties.id);
  assert.deepStrictEqual(ids({rigLength: 40, hookups: ['electric']}), ['ridb:2']);
  assert.deepStrictEqual(ids({rigLength: 40}), ['ridb:1', 'ridb:2']);
  assert.deepStrictEqual(ids({hookups: ['electric']}), ['ridb:1', 'ridb:2', 'ridb:3']);
  assert.deepStrictEqual(ids({rigLength: 40, hookups: ['electric'], rigIncludeUnknown: true}), ['ridb:2', 'ridb:3']);
  const fit = (site, f) => DQ.suitability(site.properties, DQ.rigCriteria(f)).qualifying;
  assert.strictEqual(fit(sites[0], {rigLength: 40, hookups: ['electric']}), 0);
  assert.strictEqual(fit(sites[1], {rigLength: 40, hookups: ['electric']}), 1);
});

test('full fee evidence survives reconciliation, conditional refinement and both conflict merge orders',()=>{
 const phrase='No camping fee. '+('Source context. '.repeat(45))+'An Adventure Pass is required.';
 const record={source:'US Forest Service',source_field:'feedescription',source_record_id:'123',source_url:'https://www.fs.usda.gov/visit/a',retrieved_at:'2026-10-29',source_updated_at:null,text:phrase,sha256:'a'.repeat(64)};
 const agency=point({id:'usfs:123',name:'Evidence Campground',camping_activity:'Campground Camping',schema_version:3,fee_status:'conditional',cost:null,fee_text:phrase,fee_evidence_records:[record]});
 const osm=point({osm_id:123,osm_type:'node',tourism:'camp_site',name:'Evidence Campground',fee:'no'});
 for(const inputs of [[agency,osm],[osm,agency]]){
  let f=quality.cleanAndDedupeGeoJSON({features:inputs}).features[0];
  for(let i=0;i<3;i++)f=quality.cleanAndDedupeGeoJSON({features:[f]}).features[0];
  assert.equal(f.properties.fee_status,'conditional');assert.equal(f.properties.fee_evidence_records.length,2);assert.equal(f.properties.fee_evidence_records.find(r=>r.source==='US Forest Service').text,phrase);assert.equal(f.properties.fee_evidence_records.find(r=>r.source==='OpenStreetMap contributors').source_record_id,'osm:node:123');
 }
 const paid=point({id:'usfs:123',name:'Evidence Campground',camping_activity:'Campground Camping',schema_version:3,fee_status:'paid',cost:15,fee_text:'Camping $15 per night',fee_evidence_records:[{...record,text:'Camping $15 per night',sha256:'b'.repeat(64)}]});
 for(const inputs of [[osm,paid],[paid,osm]]){const f=quality.cleanAndDedupeGeoJSON({features:inputs}).features[0];assert.equal(f.properties.fee_status,'unknown');assert.equal(f.properties.fee_evidence_records.length,2);}
});

test('fee evidence strips private fields, rejects unsafe links and deduplicates identical newer snapshots',()=>{
 const a={source:'Source',source_field:'fee',source_record_id:'1',text:'No fee.',source_url:'javascript:alert(1)',retrieved_at:'2026-10-28',source_updated_at:'not a date',sha256:'invalid',password:'must never copy'};
 const r=quality.mergeFeeEvidence([a],[{...a,retrieved_at:'2026-10-29',source_url:'https://user:pass@example.com/'}]);assert.equal(r.length,1);assert.equal(r[0].retrieved_at,'2026-10-29');assert.equal(r[0].source_url,null);assert.equal(r[0].source_updated_at,null);assert.equal(r[0].sha256,null);assert.equal(Object.hasOwn(r[0],'password'),false);assert.equal(quality.mergeFeeEvidence([{...a,text:'x'.repeat(65537)}]).length,0);
});

// 2.60.2: BLM primitive campsite points.
test('a BLM primitive campsite is dispersed and free or paid only on its own complete subtype text',()=>{
  const NO_FEE='Campsite - Primitive - Non Reservable - No Fee',id='blm-site:fadba210-33dd-4727-a096-85ee809999e2';
  const record=(changes={})=>({id,name:'Hartman Dispersed Campsite 8',type:'dispersed',type_evidence:{kind:'structured_classification',field:'FET_SUBTYPE',value:NO_FEE},
    source:'Bureau of Land Management',sources:['Bureau of Land Management'],source_url:'https://www.blm.gov/camping',camping_activity:'BLM primitive campsite',
    fee_status:'free',cost:0,fee_text:NO_FEE,fee_source:'Bureau of Land Management',fee_source_field:'FET_SUBTYPE',fee_checked:'2026-12-15',
    fee_evidence_records:[{source:'Bureau of Land Management',source_field:'FET_SUBTYPE',source_record_id:id.slice(9),source_url:'https://www.blm.gov/camping',retrieved_at:'2026-12-15',source_updated_at:null,text:NO_FEE,sha256:'79a932f87dcc7448ad109b9a6293bcc0f0af8cbcd07f5d46978d0d0baca36a55'}],
    schema_version:3,field_provenance:{cost:'BLM FET_SUBTYPE',type:'BLM FET_SUBTYPE'},amenities:[],rig_friendly:[],...changes});
  const site=quality.normalizeFeature(point(record(),[-106.981828,38.493033])).properties;
  assert.equal(site.id,id);assert.deepEqual(site.legacy_ids,[id]);
  assert.equal(site.type,'dispersed');assert.equal(site.camping_classification,'campsite');
  assert.deepEqual(site.type_evidence,{kind:'structured_classification',source:'Bureau of Land Management',source_record_id:id,field:'FET_SUBTYPE',value:NO_FEE,retrieved_at:'2026-12-15'});
  assert.equal(site.fee_status,'free');assert.equal(site.cost,0);assert.equal(site.fee_text,NO_FEE);
  // The layer has no amenity, rig or site-length field, so none is set from it.
  assert.deepEqual(site.amenities,[]);assert.deepEqual(site.rig_friendly,[]);assert.equal(quality.suitability(site,quality.rigCriteria({rigLength:25})).state,'no_data');
  const paid=quality.normalizeFeature(point(record({fee_status:'paid',cost:null,fee_text:'Campsite - Primitive - Non Reservable - Fee',
    type_evidence:{kind:'structured_classification',field:'FET_SUBTYPE',value:'Campsite - Primitive - Non Reservable - Fee'}}))).properties;
  assert.equal(paid.type,'dispersed');assert.equal(paid.fee_status,'paid');assert.equal(paid.cost,null);
  // Without its own matching subtype text the point is not labeled dispersed.
  for(const changes of [{type_evidence:null},{type_evidence:{kind:'structured_classification',field:'FET_SUBTYPE',value:'Campground'}},
    {type_evidence:{kind:'structured_classification',field:'FET_NAME',value:NO_FEE}},{fee_text:'Campsite - Primitive - Non Reservable - Fee'},{source:'openstreetmap'}]){
    const other=quality.normalizeFeature(point(record(changes)));
    assert.ok(!other||other.properties.type==='other',JSON.stringify(changes));
    assert.ok(!other||other.properties.type_evidence===null||other.properties.type_evidence.field!=='FET_SUBTYPE',JSON.stringify(changes));
  }
});

test('the outbound map link is a driving route only when the listing\'s own record does not describe arrival another way',()=>{
  // 2.62.0: the app loads the reviewed destination ledger before routing. An empty one leaves every listed point routable.
  quality.setDestinationLedger({version:1,generation:'test',entries:{}});
  const action=(...args)=>{const {destination,...rest}=quality.routingAction(...args);return rest;};
  const river={access_restriction:{kinds:['river'],vehicle:'not_by_vehicle',text:'River access only'}};
  const rough={access_restriction:{kinds:['four_wheel_drive'],vehicle:'four_wheel_drive',text:'Primitive Campsite accessible only by 4WD High Clearance Vehicle'}};
  assert.deepEqual(action({},38.5,-107),{kind:'directions',href:'https://www.google.com/maps/dir/?api=1&destination=38.5,-107',access:null});
  assert.deepEqual(action(river,38.5,-107),{kind:'map_point',href:'https://www.google.com/maps/search/?api=1&query=38.5,-107',access:river.access_restriction});
  assert.deepEqual(action(rough,38.5,-107),{kind:'directions_four_wheel_drive',href:'https://www.google.com/maps/dir/?api=1&destination=38.5,-107',access:rough.access_restriction});
  // An empty or malformed value is not a restriction.
  for(const p of [{access_restriction:null},{access_restriction:{kinds:[]}},{access_restriction:{kinds:'river'}},null])assert.equal(quality.routingAction(p,1,2).kind,'directions');
  // Kinds come only from a BLM point's own description, and mixed wording is treated as not by vehicle.
  const point=(text,extra={})=>quality.normalizeFeature({type:'Feature',geometry:{type:'Point',coordinates:[-107,38.5]},properties:{id:'blm-site:fadba210-33dd-4727-a096-85ee809999e2',name:'Camp',
    source:'Bureau of Land Management',camping_activity:'BLM primitive campsite',fee_status:'free',fee_text:'Campsite - Primitive - Non Reservable - No Fee',fee_checked:'2026-12-15',
    type_evidence:{field:'FET_SUBTYPE',value:'Campsite - Primitive - Non Reservable - No Fee'},source_description:text,...extra}}).properties;
  const kinds=text=>quality.accessRestriction(point(text))?.kinds||null;
  assert.deepEqual(kinds('Designated River Access Only Campsite, Max Participants 25'),['river']);
  assert.deepEqual(kinds('River Accessible Only'),['river']);assert.deepEqual(kinds('Designated River Only Access Campsite, Max Participants 15'),['river']);
  assert.deepEqual(kinds('Campsite designated for boating visitors only.'),['boat']);assert.deepEqual(kinds('Campsite designated for hiking visitors only.'),['hike']);
  assert.deepEqual(kinds('Campsite designated for hiking or boating visitors.'),['hike_or_boat']);assert.deepEqual(kinds('Walk in, tent only'),['walk_in']);
  assert.deepEqual(kinds('Primitive Campsite accessible only by 4WD High Clearance Vehicle'),['four_wheel_drive']);
  assert.deepEqual(kinds('Indiviudal site 21. Includes fire ring and picnic table. $15 per night. 4X4 is highly recommended for this site.'),['four_wheel_drive']);
  assert.equal(quality.accessRestriction(point('Walk in. 4WD road to the trailhead.')).vehicle,'not_by_vehicle');
  for(const text of ['Dispersed camping','RV back in','RV pull through','Large camp on river left with shade.','Designated River Access Campsite, Max Participants 15','',null])assert.equal(kinds(text),null,String(text));
  assert.equal(quality.accessRestriction(point('Walk in, tent only',{source:'openstreetmap'})),null);
});
