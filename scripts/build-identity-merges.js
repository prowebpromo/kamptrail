#!/usr/bin/env node
'use strict';
// The merge ledger: data/campsites/identity-merges.json. Each entry names two published listings that an
// agency's own records state are one place, the evidence, and who approved it. The index build and the
// browser join exactly these pairs. An entry is never removed or rewritten: ids that moved keep resolving.
//
// This script adds the Tier 1 links that docs/identity/tier1-links.json marks automatic. Tier 1 was
// approved as automatic by the owner on 2026-12-14 (docs/PLAN_2.60.0.md section 6). Links that rest on an
// earlier join, or that carry a conflict, are not automatic and are not added here.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const LEDGER = path.join(ROOT, 'data', 'campsites', 'identity-merges.json');
const LINKS = path.join(ROOT, 'docs', 'identity', 'tier1-links.json');
const ID = id => typeof id === 'string' && id.length > 0 && id.length <= 200 && !/[\x00-\x20\x7f]/.test(id);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function validate(ledger) {
  if (!ledger || ledger.version !== 1 || !Array.isArray(ledger.merges)) throw new Error('Invalid merge ledger');
  const absorbed = new Set(), hosts = new Set();
  for (const row of ledger.merges) {
    if (!ID(row?.absorbed) || !ID(row?.host) || row.absorbed === row.host) throw new Error('Invalid merge ledger entry');
    if (row.absorbed.startsWith('blm-site:') || row.host.startsWith('blm-site:')) throw new Error(`A BLM point is never merged: ${row.absorbed} ${row.host}`);
    if (row.tier !== 1 && row.tier !== 2) throw new Error(`Unknown tier for ${row.absorbed}`);
    if (typeof row.approved_by !== 'string' || !row.approved_by || !/^\d{4}-\d{2}-\d{2}$/.test(row.approved_on || '')) throw new Error(`No approval recorded for ${row.absorbed}`);
    if (!row.evidence || typeof row.evidence !== 'object') throw new Error(`No evidence recorded for ${row.absorbed}`);
    if (absorbed.has(row.absorbed)) throw new Error(`${row.absorbed} is absorbed twice`);
    absorbed.add(row.absorbed); hosts.add(row.host);
  }
  // No chains: a listing that was absorbed cannot host, so every entry resolves in one step.
  for (const id of hosts) if (absorbed.has(id)) throw new Error(`${id} is both absorbed and a host`);
  return ledger;
}

function declaredHosts(ledger) {
  return new Map(validate(ledger).merges.map(row => [row.absorbed, row.host]));
}

// Adds automatic links to the ledger. Existing entries are kept exactly as they are.
function extend(ledger, links, release) {
  const merges = [...validate(ledger).merges], taken = new Set(merges.flatMap(row => [row.absorbed, row.host]));
  const added = [];
  for (const link of [...links.tier1].sort((a, b) => byText(a.absorbed, b.absorbed))) {
    if (link.automatic !== true || taken.has(link.absorbed) || taken.has(link.host)) continue;
    const entry = {absorbed: link.absorbed, host: link.host, tier: 1, basis: link.basis,
      evidence: {usfs_record: link.usfs_record, ridb_record: link.ridb_record, infra_cn: link.evidence.infra_cn, rec1stop_id: link.evidence.rec1stop_id,
        distance_m: link.evidence.distance_m, infra_keys_retrieved: links.inputs.infra_keys_retrieved, infra_sites_retrieved: links.inputs.infra_sites_retrieved},
      approved_by: 'Owner decision, Tier 1 automatic merges (docs/PLAN_2.60.0.md section 6)', approved_on: '2026-12-14', applied_in: release};
    merges.push(entry); added.push(entry); taken.add(link.absorbed); taken.add(link.host);
  }
  merges.sort((a, b) => byText(a.absorbed, b.absorbed));
  return {ledger: validate({version: 1, note: ledger.note, merges}), added};
}

const EMPTY = {version: 1, note: 'Reviewed merges. An entry is never removed or rewritten. A BLM point is never merged.', merges: []};

if (require.main === module) {
  const release = process.argv[2];
  if (!/^\d+\.\d+\.\d+$/.test(release || '')) { console.error('Usage: build-identity-merges.js <release>'); process.exit(2); }
  const current = fs.existsSync(LEDGER) ? JSON.parse(fs.readFileSync(LEDGER, 'utf8')) : EMPTY;
  const {ledger, added} = extend(current, JSON.parse(fs.readFileSync(LINKS, 'utf8')), release);
  fs.writeFileSync(LEDGER + '.tmp', JSON.stringify(ledger, null, 1) + '\n');
  fs.renameSync(LEDGER + '.tmp', LEDGER);
  console.log(`Merge ledger: ${ledger.merges.length} entries, ${added.length} added.`);
}

module.exports = {validate, declaredHosts, extend, EMPTY};
