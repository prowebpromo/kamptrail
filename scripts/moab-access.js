'use strict';
// Staging only. No release imports. Revisit eligibility with dated primary evidence.
const {stage} = require('./stage-region-candidates.js');
const batch = require('../docs/hikes/candidates/moab.json');
const queue = new Map();
for (const row of stage(batch).queue) {
  const key = row.id.split(':').at(-1);
  if (queue.has(key)) throw new Error('Ambiguous Moab key');
  queue.set(key, row);
};
function review({key, date, towing, oversized} = {}) {
  const row = queue.get(key);
  const issues = ['arrival_unverified', 'vehicle_fit_unknown', 'road_status_unknown'];
  if (!row) issues.push('unknown_candidate');
  if (key === 'goose-north') issues.push('mapped_exit_no_entry');
  if (key === 'goose-island-individual') issues.push('individual_inventory_conflict');
  if (towing !== false || oversized !== false) issues.push('oversize_eligibility_unknown');
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) || !new Date(date).toISOString().startsWith(date)) issues.push('date_unknown');
  return {key:row ? key : null, status:'UNKNOWN', routable:false, point:null,
    fifthWheelFit:'UNKNOWN', shuttle:'UNKNOWN', timedEntry:'UNKNOWN', issues};
}
module.exports = {review};
