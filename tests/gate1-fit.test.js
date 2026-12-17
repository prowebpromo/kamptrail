'use strict';
// Tahoe handoff v2, Gate 1 (with the 36 ft boundary correction): only a single site whose own Fifth Wheel allowance
// is at least the rig length, with every requested hookup on that same site, is a documented match.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const DQ = require('../data-quality.js');
const cls = (n, eq, veh = 0, drv = 0, e = 0) => [n, eq, veh, drv, e, 0, 0, 0];
const fw = l => [-1, -1, l, -1, -1, -1, -1], none = [-1, -1, -1, -1, -1, -1, -1];
const run = (classes, f) => { const r = DQ.suitability({site_classes: classes}, DQ.rigCriteria(f)); return [r.state, r.qualifying]; };
const F = (l, extra = {}) => ({rigSize: 'fifth_wheel', rigLength: l, ...extra});

test('34, 35 and 36 ft boundaries, both ways', () => {
  assert.deepEqual(run([cls(1, fw(34))], F(35)), ['no', 0]);
  assert.deepEqual(run([cls(1, fw(35))], F(35)), ['fits', 1]);
  assert.deepEqual(run([cls(1, fw(36))], F(35)), ['fits', 1]);
  assert.deepEqual(run([cls(1, fw(35))], F(34)), ['fits', 1]);
  assert.deepEqual(run([cls(1, fw(35))], F(36)), ['no', 0]);
  assert.deepEqual(run([cls(1, fw(36))], F(36)), ['fits', 1]);
});

test('generic RV only, driveway only, vehicle only, or a fifth wheel without a length is never a fifth-wheel match', () => {
  assert.deepEqual(run([cls(1, [40, -1, -1, -1, -1, -1, -1])], F(35)), ['alternative', 0]);
  assert.deepEqual(run([cls(1, none, 0, 40)], F(35)), ['no_data', 0]);
  assert.deepEqual(run([cls(1, none, 40, 0)], F(35)), ['no_data', 0]);
  assert.deepEqual(run([cls(1, fw(0))], F(35)), ['unknown', 0]);
});

test('conflicting maxima and two sites that split the requirements are not a match', () => {
  assert.deepEqual(run([cls(1, fw(40), 30)], F(35)), ['conflict', 0]);
  // One site is long enough without electric, the other has electric but is too short.
  assert.deepEqual(run([cls(1, fw(40), 0, 0, 0), cls(1, fw(30), 0, 0, 50)], F(35, {hookups: ['electric']})), ['unknown', 0]);
  // The same site with both: a match.
  assert.deepEqual(run([cls(1, fw(40), 0, 0, 50)], F(35, {hookups: ['electric']})), ['fits', 1]);
});
