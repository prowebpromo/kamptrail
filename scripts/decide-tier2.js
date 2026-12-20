#!/usr/bin/env node
'use strict';
// Tier 2 decisions (2.60.5). The owner delegated each Tier 2 pair to Claude on 2026-12-14, to be decided with
// the five tests and logged (docs/PLAN_2.60.0.md section 6). This script applies one written rule to every row
// of the review queue and records the outcome, its reasons and its evidence. A decision is never rewritten,
// with one exception: a pair that a review defers (tier2_deferrals in identity-review-holds.json) becomes pending,
// and the decision it replaces is kept under "superseded". A deferral cannot undo a merge already in a release.
//
// merge: the pair passes the five tests AND an OpenStreetMap element's own website on fs.usda.gov names the
//   Forest Service recreation area that is the agency listing, or a member the Tier 1 ledger gave it, AND every
//   safeguard below holds. A name and a nearby point alone never merge.
// keep_separate: the pair fails one of the five tests.
// pending: everything else. The reasons say what evidence or review is missing.
const fs = require('node:fs');
const path = require('node:path');
const Links = require('./build-identity-links.js');
const Merges = require('./build-identity-merges.js');

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'docs', 'identity', 'tier2-decisions.json');
const DQ = require('../data-quality.js');
// 2.66.3 (WO-08 L1): the shared identity radius, compared to the millimetre on the two listings' own points.
const MAX_METERS = DQ.IDENTITY_AUTOMATIC_MAX_METERS;
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const DECIDER = 'Claude, under the owner decision of 2026-12-14 on Tier 2 pairs (docs/PLAN_2.60.0.md section 6)';
const RULE = 'merge only when the pair passes the five tests, an OpenStreetMap element\'s own fs.usda.gov website names the recreation area that heads the agency listing or is its Tier 1 ledger member, '
  + 'the OpenStreetMap listing is a single record, the agency listing is headed by a Recreation.gov or Forest Service record, the two points are within 500 m, neither listing shares its exact point with a third listing, '
  + 'neither listing is in a waiting or held Tier 1 link or under a review hold, and no BLM point is involved. A failed test keeps the pair separate. Anything else is pending. '
  + 'A pair that a review has deferred is pending whatever the rule says.';

function websiteFor(record, recid) {
  for (const key of ['website', 'contact:website', 'url']) {
    for (const value of String(record?.properties?.[key] || '').split(';').map(part => part.trim()).filter(Boolean)) {
      if (Links.recidInWebsite({website: value}).includes(recid)) return value;
    }
  }
  return null;
}

function decide({queue, sites, records, tier1, ledger, holds, existing = [], today, release}) {
  const rows = new Map(sites.map(site => [site.id, site]));
  const atPoint = new Map();
  for (const site of sites) { const key = site.lat + ',' + site.lng; atPoint.set(key, [...(atPoint.get(key) || []), site.id]); }
  const unresolved = new Map();
  for (const link of [...tier1.tier1, ...tier1.held]) for (const id of [link.host, link.absorbed]) unresolved.set(id, link.tier === 'held' ? 'held' : 'waiting');
  const heldIds = new Set((holds?.holds || []).flatMap(row => [row.usfs_record, row.ridb_record]));
  const ledgerMember = new Map(ledger.merges.filter(row => row.tier === 1).map(row => [row.absorbed, row.host]));
  const kept = new Map(existing.map(row => [row.first + '|' + row.second, row]));
  const deferred = Merges.deferredPairs(holds), released = new Set(ledger.merges.map(row => Merges.pairKey(row.absorbed, row.host)));
  // A deferral must name a pair the queue holds. A mistyped id would otherwise defer nothing and say nothing.
  const queued = new Set(queue.map(row => Merges.pairKey(row.first, row.second)));
  for (const [key, row] of deferred) {
    if (released.has(key)) throw new Error(`${row.first} and ${row.second} are merged in the ledger; a deferral cannot undo that`);
    if (!queued.has(key)) throw new Error(`Tier 2 deferral names a pair that is not in the review queue: ${row.first} and ${row.second}`);
  }
  const decisions = [];
  for (const row of [...queue].sort((a, b) => byText(a.first + '|' + a.second, b.first + '|' + b.second))) {
    const key = row.first + '|' + row.second;
    const deferral = deferred.get(Merges.pairKey(row.first, row.second));
    if (kept.has(key) && !(deferral && !kept.get(key).deferral)) { decisions.push(kept.get(key)); kept.delete(key); continue; }
    const before = kept.get(key); kept.delete(key);
    const base = {first: row.first, second: row.second, names: [row.name_first, row.name_second], state: row.state, basis: row.basis, distance_m: row.distance_m,
      five_tests: row.rule_outcome, tests_failed: row.tests_failed, evidence_beyond_name_and_distance: row.evidence_beyond_name_and_distance};
    const done = (decision, reasons, extra = {}) => decisions.push({...base, decision, reasons, ...extra, decided_by: DECIDER, decided_on: today, release});
    if (deferral) {
      const superseded = before ? [...(before.superseded || []), {decision: before.decision, reasons: before.reasons, evidence: before.evidence, decided_by: before.decided_by, decided_on: before.decided_on, release: before.release}] : undefined;
      done('pending', [`deferred by review on ${deferral.recorded_on}: ${deferral.reason}`], {deferral: {recorded_by: deferral.recorded_by, recorded_on: deferral.recorded_on, evidence: deferral.evidence, follow_up: deferral.follow_up || []}, ...(superseded ? {superseded} : {})});
      continue;
    }
    if (row.rule_outcome === 'not merged') { done('keep_separate', row.tests_failed.split(' ; ').map(text => 'fails test ' + text)); continue; }
    if (row.rule_outcome !== 'passes the five tests') { done('pending', ['the two listings are in a Tier 1 link that waits for review; they are decided with that link']); continue; }
    const a = rows.get(row.first), b = rows.get(row.second), reasons = [];
    const osm = [a, b].filter(site => site.id.startsWith('osm:')), agency = [a, b].filter(site => /^(ridb|usfs):/.test(site.id));
    const named = [...row.evidence_beyond_name_and_distance.matchAll(/(osm:(?:node|way|relation):\d+) website names recid (\d+)/g)].map(match => ({record: match[1], recid: match[2]}));
    if (!named.length) reasons.push('no evidence beyond name and distance; an agency source is needed first');
    if (osm.length !== 1 || agency.length !== 1) reasons.push('not one OpenStreetMap listing against one listing headed by a Recreation.gov or Forest Service record');
    let evidence = null;
    if (named.length && osm.length === 1 && agency.length === 1) {
      const [element] = osm, [host] = agency;
      const usable = named.filter(item => item.record === element.id && (host.id === 'usfs:' + item.recid || ledgerMember.get('usfs:' + item.recid) === host.id));
      if (!usable.length) reasons.push('the website names a recreation area that is neither the head of the agency listing nor its Tier 1 ledger member');
      if (element.legacy_ids.length) reasons.push(`${element.id} carries members from an earlier join`);
      // The queue's distance_m is rounded for display. The decision reads the two points themselves.
      const exact = DQ.identityMeters(host, element);
      if (!DQ.withinMeters(exact, MAX_METERS)) reasons.push(`the two points are ${DQ.overLimitText(exact, MAX_METERS)} m apart, over ${MAX_METERS} m; merging would drop the OpenStreetMap point`);
      for (const site of [host, element]) {
        const sharing = (atPoint.get(site.lat + ',' + site.lng) || []).filter(id => id !== host.id && id !== element.id);
        if (sharing.length) reasons.push(`${site.id} shares its exact point with ${sharing.sort(byText).join(' ')}`);
        if (unresolved.has(site.id)) reasons.push(`${site.id} is in a ${unresolved.get(site.id)} Tier 1 link`);
        if (heldIds.has(site.id) || [site.id, ...site.legacy_ids].some(id => heldIds.has(id))) reasons.push(`${site.id} is under a review hold`);
        if ([site.id, ...site.legacy_ids].some(id => id.startsWith('blm-site:'))) reasons.push('a BLM point is never merged');
      }
      if (row.tier1_hold || row.tier1_hold_with_another_listing) reasons.push('a Tier 1 hold involves one of the listings');
      if (usable.length) {
        const [{recid}] = usable, website = websiteFor(records.get(element.id), recid);
        if (!website) reasons.push('the website value could not be read back from the OpenStreetMap record');
        evidence = {osm_record: element.id, website, recreation_area: 'usfs:' + recid, recreation_area_is: host.id === 'usfs:' + recid ? 'the head of the host listing' : 'a Tier 1 ledger member of the host listing',
          host: host.id, absorbed: element.id, distance_m: row.distance_m, agencies: [row.agency_first, row.agency_second].filter(Boolean), types: [row.type_first, row.type_second], fees: [row.fee_first, row.fee_second]};
      }
    }
    if (reasons.length) done('pending', reasons);
    else done('merge', ['passes the five tests', `${evidence.osm_record} links to the Forest Service page for recreation area ${evidence.recreation_area.slice(5)}, which is ${evidence.recreation_area_is}`, `the two points are ${row.distance_m} m apart`], {evidence});
  }
  // A pair decided earlier that has left the queue (it merged, or a record left its source) keeps its record.
  for (const row of kept.values()) decisions.push(row);
  decisions.sort((x, y) => byText(x.first + '|' + x.second, y.first + '|' + y.second));
  return decisions;
}

function summary(decisions) {
  const counts = {};
  for (const row of decisions) counts[row.decision] = (counts[row.decision] || 0) + 1;
  return counts;
}

if (require.main === module) {
  const release = process.argv[2], today = process.argv[3];
  if (!/^\d+\.\d+\.\d+$/.test(release || '') || !Merges.realDate(today)) { console.error('Usage: decide-tier2.js <release> <YYYY-MM-DD>'); process.exit(2); }
  const read = file => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));
  const {result} = Links.buildFromRepository(ROOT);
  const existing = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')).decisions : [];
  const decisions = decide({queue: result.queue, sites: read('data/campsites/search-index.json').sites, records: Links.readRecords(path.join(ROOT, 'data', 'campsites')),
    tier1: {tier1: result.tier1, held: result.held}, ledger: Merges.validate(read('data/campsites/identity-merges.json')), holds: Merges.validateHolds(read('data/campsites/identity-review-holds.json')), existing, today, release});
  fs.writeFileSync(FILE + '.tmp', JSON.stringify({version: 1, rule: RULE, counts: summary(decisions), decisions}, null, 1) + '\n');
  fs.renameSync(FILE + '.tmp', FILE);
  console.log(JSON.stringify(summary(decisions)));
}

module.exports = {decide, summary, websiteFor, RULE, DECIDER, MAX_METERS};
