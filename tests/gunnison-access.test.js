'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {catalog,review,compare} = require('../scripts/gunnison-access.js');
const batch = require('../docs/hikes/candidates/gunnison.json');
const {stage} = require('../scripts/stage-region-candidates.js');
const {records,trails,verified} = catalog;

test('Curecanti candidate geometry never becomes an arrival',()=>{
  const {queue}=stage(batch);
  assert.equal(queue.length,10);
  assert.deepEqual(queue.filter(r=>r.unreviewed.candidate_point).map(r=>r.unreviewed.candidate_point),
    [[38.4535345,-107.3270322],[38.4700589,-107.1635176],[38.4657533,-107.1666551]]);
  for (const key of [...batch.candidates.map(c=>c.key),'east-elk-creek','__proto__',undefined]){
    const r=review({key,point:[1,2],verified:true,rvMax:55});
    assert.equal(r.point,null);
    assert.equal(r.routable,false);
    assert.equal(r.fifthWheelFit,'UNKNOWN');
    assert.equal(r.trailerClearance,'UNKNOWN');
    assert.equal(r.availableSites,null);
  }
  assert([...trails,...records].every(x=>x.point===null&&!x.routable));
  assert(!JSON.stringify(catalog).includes('candidate_point'));
});
test('Curecanti winter observations cannot populate future trip dates',()=>{
  assert.match(review({key:'lake-fork',date:verified}).snapshot,/closed/);
  assert.match(review({key:'elk-creek',date:verified}).snapshot,/A and D open/);
  for(let i=0;i<365;i++){
    const date=new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10);
    for(const c of records){
      const result=review({key:c.key,date});
      assert.equal(result.snapshot,null);
      assert.equal(result.season,'UNKNOWN');
    }
  }
});
test('Separate inventory measures, one-way distances and no routing batches',()=>{
  assert.deepEqual(records.map(r=>[r.inventory.npsTotal,r.inventory.directoryRows,r.inventory.publicListings]),
    [[155,153,150],[90,83,83]]);
  assert.deepEqual(trails.map(t=>t.distance.text),['0.5','1.3','1.9','2.0','1.5'].map(n=>n+' mi one way'));
  assert.match(trails[1].guidance,/Steep access road and limited parking/);
  assert.match(trails[2].guidance,/Horse-trailer/);
  for(const lengthFt of [18,19,20,null]) for(const towing of [true,false]){
    const grid=compare(records,trails,{kind:'pickup',lengthFt,towing},'2027-07-15');
    assert.equal(grid.cells.flat().length,10);
    assert(grid.cells.flat().every(c=>c.status==='blocked'&&c.arrivalId===null&&c.text.includes('Trip-date status UNKNOWN')));
    assert(grid.batches.every(b=>!b.arrivals.length));
  }
});

test('Offline and rendered reference data match staged evidence without authorizing a drive',()=>{
  const {listing,unknownFit}=require('../scripts/gunnison-access.js');
  for(const x of batch.candidates){
    if(x.kind==='arrival') assert.deepEqual(catalog.junctions[x.key],x.candidate_point);
    if(x.kind==='hike') assert.equal(trails.find(t=>t.key===x.key).distance.text,x.evidence.find(e=>e.field==='distance').quote+' one way');
  }
  for(const c of records){
    assert.equal(listing({legacy_ids:[c.id]}),c);
    assert.equal(unknownFit(c,{type:'fifth_wheel'}),true);
    assert(c.description.includes(c.referencePoint.join(', ')));
  }
  assert.equal(listing({id:'ridb:234057'}),undefined);
  assert.equal(listing({id:'ridb:273348'}),undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(catalog)),catalog);
});

test('East Portal limit does not authorize US 50 or CO 92 trailer approaches',()=>{
  const {catalog,review}=require('../scripts/gunnison-access.js');
  assert.match(catalog.reference,/East Portal Road only.*over 22 ft including trailers.*US 50 or CO 92/);
  for(const camp of catalog.records){
    assert.match(camp.description,/Explicit fifth-wheel listings 0/);
    assert.equal(review({key:camp.key}).trailerClearance,'UNKNOWN');
    assert.equal(review({key:camp.key}).fifthWheelFit,'UNKNOWN');
  }
});
