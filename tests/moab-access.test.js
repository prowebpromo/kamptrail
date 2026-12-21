'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {review} = require('../scripts/moab-access.js');
const {stage} = require('../scripts/stage-region-candidates.js');
const batch = require('../docs/hikes/candidates/moab.json');
test('Moab candidates are not destinations or equipment matches', () => {
  const {queue} = stage(batch);
  assert.equal(queue.length,13);
  assert.equal(queue.filter(row => row.kind === 'hike').length,5);
  assert.ok(!JSON.stringify(batch).includes('251841'));
  assert.ok(queue.find(row => row.id === 'candidate:moab:campground:goose-island-individual').unreviewed.evidence.some(e=>e.url.endsWith('/poi/202151')));
  for (const {key} of [...batch.candidates,{key:'251841'},{key:'unknown'}]) {
    for (const vehicle of [{},{towing:false,oversized:false},{towing:true,oversized:true}]) {
      const r = review({key, date:'2027-07-15', ...vehicle});
      assert.equal(r.key, ['251841','unknown'].includes(key) ? null : key);
      assert.equal(r.point,null);
      assert.equal(r.routable,false);
      assert.equal(r.fifthWheelFit,'UNKNOWN');
      assert.equal(r.status,'UNKNOWN');
    }
  }
  assert.ok(review({key:'goose-north'}).issues.includes('mapped_exit_no_entry'));
  assert.ok(review({key:'251841'}).issues.includes('unknown_candidate'));
  assert.ok(review({key:'goose-island-individual'}).issues.includes('individual_inventory_conflict'));
});
test('Do not extrapolate the 2026 Arches entry policy', () => {
  for (let i=0;i<365;i++) {
    const date = new Date(Date.UTC(2027,0,1+i)).toISOString().slice(0,10);
    const result = review({key:'devils-garden',date});
    assert.equal(result.shuttle,'UNKNOWN');
    assert.equal(result.timedEntry,'UNKNOWN');
    assert.ok(!result.issues.includes('date_unknown'));
  }
  assert.ok(review({key:'devils-garden',date:'2027-02-29'}).issues.includes('date_unknown'));
});

test('Camp junctions remain distinct from trailhead points and group inventory',()=>{
  const M=require('../scripts/moab-access.js');
  const {records,trails}=M.catalog;
  assert.equal(M.listing({id:'ridb:202151'}),records[1]);
  assert.equal(M.listing({id:'ridb:251841'}),undefined);
  assert.equal(M.listing({id:'osm:node:7157697984'}),undefined);
  for(const [i,key] of ['devils-garden-fork','goose-south'].entries())
    assert.deepEqual(records[i].point,batch.candidates.find(x=>x.key===key).candidate_point);
  for (const h of trails) assert.equal(h.point,null);
  for (const lengthFt of [null,18,19,20]) for(const towing of [true,false]){
    const grid=M.compare(records,trails,{kind:'pickup',lengthFt,towing},'2027-07-15');
    assert.deepEqual(grid.batches.map(b=>b.arrivals),[[],[]]);
    assert.ok(grid.cells.flat().every(c=>c.status==='blocked'&&c.arrivalId===null));
  }
});

test('Goose Island outbound inventory and shuttle planning confer no access',()=>{
  const {catalog,review}=require('../scripts/moab-access.js');
  const north=review({key:'goose-north',date:'2027-04-15',towing:false,oversized:false});
  assert(north.issues.includes('mapped_exit_no_entry'));
  assert.equal(north.point,null);
  assert.equal(north.routable,false);
  assert.match(catalog.records[1].description,/outbound only.*ONE WAY.*STOP.*DO NOT ENTER.*August 2025.*unverified/);
  assert.match(catalog.records[0].description,/51 public/);
  assert.match(catalog.reference,/Grand County.*March–June 2027.*dates, hours, stops and availability UNKNOWN.*2026 timed-entry/);
  assert.equal(north.shuttle,'UNKNOWN');
  assert.equal(north.timedEntry,'UNKNOWN');
});
