#!/usr/bin/env node
'use strict';
// Every listing id ever published (canonical or legacy) must keep resolving to the same listing.
// Compares a previous search index with a new one. Fails on any id that no longer resolves, or that
// now resolves to a different canonical listing, unless data/campsites/withdrawn.json lists it with
// that same host, or the reviewed merge ledger names the move: the id's old listing was absorbed by its new one.
// Usage: node scripts/check-id-continuity.js <previous-index.json> <new-index.json> [withdrawn.json] [previous-withdrawn.json] [identity-merges.json]
const fs = require('fs');
const History = require('../listing-history');

function hostMap(index) {
  // Collect every host claiming each id first, so a conflict is found whatever the row order.
  const hosts = new Map();
  for (const site of index.sites || []) for (const id of new Set([site.id, ...(site.legacy_ids || [])])) {
    if (!hosts.has(id)) hosts.set(id, new Set());
    hosts.get(id).add(site.id);
  }
  const canonicalIds = new Set((index.sites || []).map(site => site.id));
  const map = new Map(), conflicts = [];
  for (const [id, host] of Object.entries(index.redirects || {})) {
    if (!canonicalIds.has(host) || hosts.has(id)) {
      conflicts.push({id, hosts: [...new Set([...(hosts.get(id) || []), host])]});
    } else {
      hosts.set(id, new Set([host]));
    }
  }
  for (const [id, set] of hosts) {
    if (set.size > 1) conflicts.push({id, hosts: [...set].sort()});
    else map.set(id, [...set][0]);
  }
  map.conflicts = conflicts;
  return map;
}

function withdrawnMap(withdrawn) {
  // withdrawn.json lists retired facilities with their aliases. An id listed there keeps resolving to a notice.
  return new Map([...History.historyMap(withdrawn)].map(([id,row])=>[id,row.id]));
}

function check(previous, next, withdrawn, previousWithdrawn = null, merges = null) {
  const before = hostMap(previous), after = hostMap(next), retired = withdrawnMap(withdrawn);
  const lost = [], moved = [], merged = [];
  // A whole listing absorbed by the listing the ledger names. Every id it held must arrive at that host.
  const declared = merges ? require('./build-identity-merges.js').declaredHosts(merges) : new Map();
  for (const [id, host] of before) {
    if (after.has(id)) { if (after.get(id) !== host) (declared.get(host) === after.get(id) ? merged : moved).push({id, from: host, to: after.get(id)}); }
    else if (retired.get(id) !== host) lost.push({id, host});
  }
  // An id claimed by two listings cannot resolve to one place. Fail in either index.
  const conflicts = [...before.conflicts.map(c => ({index: 'previous', ...c})), ...after.conflicts.map(c => ({index: 'new', ...c}))];
  for(const [id,host] of retired)if(after.has(id))conflicts.push({index:'history/new',id,hosts:[host,after.get(id)]});
  if(previousWithdrawn){
    const prior=History.historyMap(previousWithdrawn),current=History.historyMap(withdrawn);
    for(const [id,row] of prior){
      if(current.get(id)?.id!==row.id)lost.push({id,host:row.id});
      else if(JSON.stringify(current.get(id))!==JSON.stringify(row))conflicts.push({index:'history/previous',id,hosts:[row.id]});
    }
  }
  return {previous_ids: before.size, next_ids: after.size, lost, moved, merged, conflicts};
}

if (require.main === module) {
  const [prevPath, nextPath, withdrawnPath, previousWithdrawnPath, mergesPath] = process.argv.slice(2);
  if (!prevPath || !nextPath) { console.error('Usage: check-id-continuity.js <previous-index> <new-index> [withdrawn.json]'); process.exit(2); }
  const read = p => JSON.parse(fs.readFileSync(p, 'utf8'));
  const withdrawn = withdrawnPath && fs.existsSync(withdrawnPath) ? read(withdrawnPath) : null;
  const previousWithdrawn=previousWithdrawnPath&&fs.existsSync(previousWithdrawnPath)?read(previousWithdrawnPath):null;
  const merges=mergesPath&&fs.existsSync(mergesPath)?read(mergesPath):null;
  const result = check(read(prevPath), read(nextPath), withdrawn, previousWithdrawn, merges);
  console.log(`Previous published ids: ${result.previous_ids}. New: ${result.next_ids}. No longer resolving: ${result.lost.length}. Moved to another listing: ${result.moved.length}. Moved by a ledger merge: ${result.merged.length}. Claimed by more than one listing: ${result.conflicts.length}.`);
  for (const x of result.conflicts.slice(0, 50)) console.log(`  conflict (${x.index}) ${x.id} claimed by ${x.hosts.join(', ')}`);
  for (const x of result.lost.slice(0, 50)) console.log(`  lost  ${x.id} (was ${x.host})`);
  for (const x of result.moved.slice(0, 50)) console.log(`  moved ${x.id} ${x.from} -> ${x.to}`);
  process.exit(result.lost.length || result.moved.length || result.conflicts.length ? 1 : 0);
}

module.exports = {check, hostMap, withdrawnMap};
