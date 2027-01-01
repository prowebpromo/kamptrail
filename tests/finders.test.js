const {test}=require('node:test');
const assert=require('node:assert/strict');
const {load,freeDump,drinkableFill}=require('../scripts/build-finders.js');
const Services=require('../services.js');
const Finders=require('../finders.js');
const dump=(tags={},name='')=>({id:'osm:node:1',name,categories:['dump'],tags:{amenity:'sanitary_dump_station',...tags}});
const water=(tags={},name='')=>({id:'osm:node:2',name,categories:['water'],tags:{amenity:'water_point',drinking_water:'yes',...tags}});
const review=extra=>({access:'public',status:'open',...extra});
test('an unknown, paid or conditional fee is never free',()=>{
  for(const tags of [{},{fee:'yes'},{fee:'unknown'},{fee:'donation'},{fee:'no',charge:'$5'},{fee:'no',access:'private'},{fee:'no',access:'customers'},{fee:'no','access:conditional':'yes @ (May-Sep)'}])assert.equal(freeDump(dump(tags)),null,JSON.stringify(tags));
  assert.equal(freeDump(dump({fee:'no',tourism:'camp_site'})),null,'a campground fee is not a dump fee');
  assert.equal(freeDump(dump({fee:'no'},'Bay Marina')),null);
  assert.deepEqual(freeDump(dump({fee:'no'})),{basis:'osm',access:'not_stated'});
});
test('a reviewed record decides over the map tag',()=>{
  const tagged=dump({fee:'no'});
  for(const r of [{price:'$10'},{price:'Free for registered campers. $10 for others.'},{price:'Free with park entry'},{access:'campers_only',price:'Free'},{access:'restricted'},{access:'unknown'},{status:'closed'},{notes:'Day use is $5.'}])assert.equal(freeDump(tagged,review(r)),null,JSON.stringify(r));
  assert.deepEqual(freeDump(dump({fee:'yes'}),review({price:'Free.'})),{basis:'review',access:'public'});
  assert.equal(freeDump(tagged,review({})).basis,'osm','a review with no price confirms nothing about the fee');
  assert.ok(freeDump(tagged,review({status:'closed',closure_type:'seasonal'})));
});
test('a reviewed free price never stands in for public access',()=>{
  const reviews=Services.validateReviews(JSON.parse(require('node:fs').readFileSync('data/services/dump-reviews.json','utf8'))).records;
  // The exact records as read on 2026-12-25: the price is free, and the source does not say a visitor may use the station.
  const cedar={status:'listed',access:'unknown',price:'Complimentary per Recreation.gov.'},potwisha={status:'listed',access:'unknown',price:'Free per Recreation.gov.'};
  const listed=new Set(load().items.filter(r=>r.kind==='dump').map(r=>r.id));
  for(const [id,name,exact] of [['osm:node:12945157901',/^Cedar Pass/,cedar],['osm:node:11777688764',/^Potwisha/,potwisha]]){
    assert.match(reviews[id].name,name);
    for(const tags of [{},{fee:'no'},{fee:'no',access:'yes'}]){
      assert.equal(freeDump(dump(tags),exact),null,id);
      assert.equal(freeDump(dump(tags),{...exact,access:undefined}),null,id);
      assert.deepEqual(freeDump(dump(tags),{...exact,access:'public'}),{basis:'review',access:'public'},id+' returns once public access is stated');
    }
    if(reviews[id].access!=='public')assert.equal(listed.has(id),false,id);
  }
  for(const r of load().items)if(r.kind==='dump'&&reviews[r.id])assert.equal(reviews[r.id].access,'public',r.id);
  assert.deepEqual(freeDump(dump({fee:'no'})),{basis:'osm',access:'not_stated'},'an unreviewed map label is unchanged');
});
test('only public RV tank fills tagged as drinking water qualify',()=>{
  for(const tags of [{drinking_water:undefined},{drinking_water:'no'},{amenity:'drinking_water'},{amenity:undefined,waterway:'water_point'},{access:'private'},{access:'customers'}])assert.equal(drinkableFill(water(tags)),null,JSON.stringify(tags));
  assert.equal(drinkableFill(dump({fee:'no',drinking_water:'yes'})),null,'a dump station rinse tap is not a fill');
  assert.equal(drinkableFill(water({},'Harbor Landing')),null);
  assert.deepEqual(drinkableFill(water({access:'yes'})),{basis:'osm',access:'public'});
});
test('the shipped lists validate, fit the limit and hold every rule',()=>{
  const data=load(),items=new Map();
  assert.ok(Buffer.byteLength(JSON.stringify(data))<Services.FINDER_LIMIT);
  for(const kind of ['dump','water'])assert.ok(data.items.filter(r=>r.kind===kind).length>50,kind);
  for(const r of data.items){assert.ok(!items.has(r.kind+r.id));items.set(r.kind+r.id,r);if(r.basis==='review')assert.equal(r.kind,'dump');}
  assert.ok(!items.has('dumposm:node:3743629133'),'Big Basin: the source does not say a visitor may use it');
  for(const bad of [{...data,version:2},{...data,items:[{...data.items[0],extra:1}]},{...data,items:[data.items[0],data.items[0]]}])assert.throws(()=>Services.validateFinders(bad));
});
test('rows are closest first and say what supports them',()=>{
  const near={kind:'dump',id:'a',coordinates:[-100,40],access:'public',basis:'osm',checked:'2026-12-01'},far={...near,id:'b',coordinates:[-110,40],basis:'review'};
  assert.deepEqual(Finders.nearest([far,near],[-100.1,40]).map(x=>x.row.id),['a','b']);
  assert.deepEqual(Finders.nearest([far,near],[-100.1,40],true).map(x=>x.row.id),['b']);
  assert.match(Finders.fee(near),/Not confirmed/);assert.match(Finders.fee(far),/source read 2026-12-01/);
  const tap={...near,kind:'water'};assert.equal(Finders.fee(tap),'Fee not stated');assert.match(Finders.facts(tap).join(),/Not tested/);
});
