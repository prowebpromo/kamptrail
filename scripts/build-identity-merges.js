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
// One recid parser for the link builder and this validator (WO-08 M9): only an fs.usda.gov recarea link counts.
const {recidInWebsite} = require('./build-identity-links.js');

const ROOT = path.resolve(__dirname, '..');
const LEDGER = path.join(ROOT, 'data', 'campsites', 'identity-merges.json');
const LINKS = path.join(ROOT, 'docs', 'identity', 'tier1-links.json');
const HOLDS = path.join(ROOT, 'data', 'campsites', 'identity-review-holds.json');
const DECISIONS = path.join(ROOT, 'docs', 'identity', 'tier2-decisions.json');
const ID = id => typeof id === 'string' && id.length > 0 && id.length <= 200 && !/[\x00-\x20\x7f]/.test(id);
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// A real calendar date, YYYY-MM-DD, in the years 2000 to 2999. February 30 is not a date.
const realDate = value => typeof value === 'string' && /^2\d{3}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value + 'T00:00:00Z')) && new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value;
// A name a person could be asked about: at least three letters, not only spaces or punctuation.
const meaningful = value => typeof value === 'string' && value.trim() === value && (value.match(/\p{L}/gu) || []).length >= 3;
const RELEASE = /^\d+\.\d+\.\d+$/;

// Tier 1 evidence is the agency key, bound to the two listings the entry names.
function tier1Evidence(row) {
  const e = row.evidence;
  if (!e || typeof e !== 'object' || Array.isArray(e)) return 'no evidence';
  if (row.basis !== 'infra_cn') return 'unknown basis';
  if (!/^usfs:[1-9][0-9]{0,9}$/.test(row.absorbed) || !/^ridb:[1-9][0-9]{0,11}$/.test(row.host)) return 'a Tier 1 merge joins a Forest Service listing to a Recreation.gov listing';
  if (e.usfs_record !== row.absorbed || e.ridb_record !== row.host) return 'the evidence names other records than the entry';
  if (typeof e.rec1stop_id !== 'string' || 'ridb:' + e.rec1stop_id !== row.host) return 'the evidence facility is not the host';
  if (typeof e.infra_cn !== 'string' || !/^[0-9A-Za-z][0-9A-Za-z._-]{0,39}$/.test(e.infra_cn)) return 'no INFRA key';
  if (!Number.isFinite(e.distance_m) || e.distance_m < 0 || e.distance_m > 500) return 'no distance inside the 500 m automatic limit';
  if (!realDate(e.infra_keys_retrieved) || !realDate(e.infra_sites_retrieved)) return 'no retrieval date for the agency records';
  return null;
}

// Tier 2 evidence (2.60.5): a decided pair of an OpenStreetMap listing and an agency listing. The element's own
// fs.usda.gov link names the recreation area, and that recreation area is the host or the host's Tier 1 member.
function tier2Evidence(row, tier1Members) {
  const e = row.evidence;
  if (!e || typeof e !== 'object' || Array.isArray(e)) return 'no evidence';
  if (row.basis !== 'osm_website_names_recreation_area') return 'unknown basis';
  if (!/^osm:(node|way|relation):[1-9][0-9]{0,18}$/.test(row.absorbed) || !/^(ridb|usfs):[1-9][0-9]{0,11}$/.test(row.host)) return 'a Tier 2 merge joins an OpenStreetMap listing to a Recreation.gov or Forest Service listing';
  if (e.osm_record !== row.absorbed || e.absorbed !== row.absorbed || e.host !== row.host) return 'the evidence names other records than the entry';
  if (typeof e.recreation_area !== 'string' || !/^usfs:[1-9][0-9]{0,9}$/.test(e.recreation_area)) return 'no recreation area';
  if (e.recreation_area !== row.host && tier1Members.get(e.recreation_area) !== row.host) return 'the recreation area is neither the host nor its Tier 1 ledger member';
  // The link must name exactly this recreation area and no other. A number elsewhere in the URL (actid=) proves nothing.
  if (typeof e.website !== 'string' || !e.website) return 'no readable website';
  const named = recidInWebsite({website: e.website});
  if (named.length !== 1 || 'usfs:' + named[0] !== e.recreation_area) return 'the website is not the Forest Service page for that recreation area';
  if (e.five_tests !== PASSED) return 'the pair did not pass the five review tests';
  if (!Number.isFinite(e.distance_m) || e.distance_m < 0 || e.distance_m > 500) return 'no distance inside the 500 m limit';
  if (!Array.isArray(row.reasons) || !row.reasons.length) return 'no decision reasons';
  return null;
}

function validate(ledger) {
  if (!ledger || ledger.version !== 1 || !Array.isArray(ledger.merges)) throw new Error('Invalid merge ledger');
  const absorbed = new Set(), hosts = new Set();
  const tier1Members = new Map(ledger.merges.filter(row => row?.tier === 1).map(row => [row.absorbed, row.host]));
  for (const row of ledger.merges) {
    if (!ID(row?.absorbed) || !ID(row?.host) || row.absorbed === row.host) throw new Error('Invalid merge ledger entry');
    if (row.absorbed.startsWith('blm-site:') || row.host.startsWith('blm-site:')) throw new Error(`A BLM point is never merged: ${row.absorbed} ${row.host}`);
    if (row.tier !== 1 && row.tier !== 2) throw new Error(`Unknown tier for ${row.absorbed}`);
    if (!meaningful(row.approved_by) || !realDate(row.approved_on)) throw new Error(`No approval recorded for ${row.absorbed}`);
    if (typeof row.applied_in !== 'string' || !RELEASE.test(row.applied_in)) throw new Error(`No release recorded for ${row.absorbed}`);
    if (!row.evidence || typeof row.evidence !== 'object' || Array.isArray(row.evidence) || !Object.keys(row.evidence).length) throw new Error(`No evidence recorded for ${row.absorbed}`);
    const fault = row.tier === 1 ? tier1Evidence(row) : tier2Evidence(row, tier1Members);
    if (fault) throw new Error(`Evidence for ${row.absorbed}: ${fault}`);
    if (absorbed.has(row.absorbed)) throw new Error(`${row.absorbed} is absorbed twice`);
    absorbed.add(row.absorbed); hosts.add(row.host);
  }
  // No chains: a listing that was absorbed cannot host, so every entry resolves in one step.
  for (const id of hosts) if (absorbed.has(id)) throw new Error(`${id} is both absorbed and a host`);
  return ledger;
}

// Review holds: pairs a person has said must not merge automatically, with why. data/campsites/identity-review-holds.json.
// host_retirements: a ledger host a person has approved for archiving while its member is still published.
const pairKey = (a, b) => [a, b].sort(byText).join('|');
const PASSED = 'passes the five tests';
const deferredPairs = holds => new Map((holds?.tier2_deferrals || []).map(row => [pairKey(row.first, row.second), row]));
function validateHolds(file) {
  if (!file || file.version !== 1 || !Array.isArray(file.holds) || (file.host_retirements !== undefined && !Array.isArray(file.host_retirements))) throw new Error('Invalid review holds file');
  const seen = new Set();
  for (const row of file.holds) {
    if (!ID(row?.usfs_record) || !ID(row?.ridb_record) || !meaningful(row.reason) || !meaningful(row.recorded_by) || !realDate(row.recorded_on)) throw new Error('Invalid review hold');
    if (!Array.isArray(row.evidence) || !row.evidence.length || !row.evidence.every(item => typeof item === 'string' && item.trim())) throw new Error(`No evidence for the review hold on ${row.usfs_record}`);
    const key = row.usfs_record + '|' + row.ridb_record;
    if (seen.has(key)) throw new Error(`Review hold recorded twice: ${key}`);
    seen.add(key);
  }
  // Tier 2 pairs a review set aside. A deferral is lifted only by removing it in a reviewed change.
  if (file.tier2_deferrals !== undefined && !Array.isArray(file.tier2_deferrals)) throw new Error('Invalid review holds file');
  const deferred = new Set();
  for (const row of file.tier2_deferrals || []) {
    if (!ID(row?.first) || !ID(row?.second) || row.first === row.second || !meaningful(row.reason) || !meaningful(row.recorded_by) || !realDate(row.recorded_on)) throw new Error('Invalid Tier 2 deferral');
    if (!Array.isArray(row.evidence) || !row.evidence.length || !row.evidence.every(item => typeof item === 'string' && item.trim())) throw new Error(`No evidence for the Tier 2 deferral of ${row.first} and ${row.second}`);
    if (row.follow_up !== undefined && !(Array.isArray(row.follow_up) && row.follow_up.every(item => typeof item === 'string' && item.trim()))) throw new Error('Invalid Tier 2 deferral follow-up');
    const key = pairKey(row.first, row.second);
    if (deferred.has(key)) throw new Error(`Tier 2 deferral recorded twice: ${key}`);
    deferred.add(key);
  }
  for (const row of file.host_retirements || []) {
    if (!ID(row?.host) || !meaningful(row.reason) || !meaningful(row.approved_by) || !realDate(row.approved_on)) throw new Error('Invalid host retirement');
  }
  return file;
}
const heldPairs = holds => new Set((holds?.holds || []).map(row => row.usfs_record + '|' + row.ridb_record));

// A held pair must not be in the ledger. A hold is lifted only by removing it in a reviewed change.
function refuseHeld(ledger, holds) {
  const held = heldPairs(holds);
  for (const row of ledger.merges) if (held.has(row.evidence?.usfs_record + '|' + row.evidence?.ridb_record) || held.has(row.absorbed + '|' + row.host)) throw new Error(`${row.absorbed} and ${row.host} are under a review hold`);
  const deferred = deferredPairs(holds);
  for (const row of ledger.merges) if (deferred.has(pairKey(row.absorbed, row.host))) throw new Error(`${row.absorbed} and ${row.host} are deferred by review`);
  return ledger;
}

// Released entries are immutable: every entry of the earlier ledger must be in the later one, byte for byte.
function immutable(released, next) {
  const now = new Map(validate(next).merges.map(row => [row.absorbed, JSON.stringify(row)]));
  for (const row of validate(released).merges) if (now.get(row.absorbed) !== JSON.stringify(row)) throw new Error(`A released ledger entry was changed or removed: ${row.absorbed}`);
  return next;
}

function declaredHosts(ledger) {
  return new Map(validate(ledger).merges.map(row => [row.absorbed, row.host]));
}

// Adds automatic links to the ledger. Existing entries are kept exactly as they are.
function extend(ledger, links, release, holds = null) {
  if (!RELEASE.test(release || '')) throw new Error('No release named');
  const merges = [...validate(ledger).merges], taken = new Set(merges.flatMap(row => [row.absorbed, row.host])), held = heldPairs(holds);
  const added = [];
  for (const link of [...links.tier1].sort((a, b) => byText(a.absorbed, b.absorbed))) {
    if (link.automatic !== true || taken.has(link.absorbed) || taken.has(link.host) || held.has(link.usfs_record + '|' + link.ridb_record)) continue;
    const entry = {absorbed: link.absorbed, host: link.host, tier: 1, basis: link.basis,
      evidence: {usfs_record: link.usfs_record, ridb_record: link.ridb_record, infra_cn: link.evidence.infra_cn, rec1stop_id: link.evidence.rec1stop_id,
        distance_m: link.evidence.distance_m, infra_keys_retrieved: links.inputs.infra_keys_retrieved, infra_sites_retrieved: links.inputs.infra_sites_retrieved},
      approved_by: 'Owner decision, Tier 1 automatic merges (docs/PLAN_2.60.0.md section 6)', approved_on: '2026-12-14', applied_in: release};
    merges.push(entry); added.push(entry); taken.add(link.absorbed); taken.add(link.host);
  }
  merges.sort((a, b) => byText(a.absorbed, b.absorbed));
  return {ledger: refuseHeld(validate({version: 1, note: ledger.note, merges}), holds), added};
}

// Adds Tier 2 decisions marked merge. Existing entries are kept exactly as they are. A listing already in the
// ledger as absorbed, or a host that would be absorbed, is skipped: no chain is ever written.
function extendTier2(ledger, decisions, release, holds = null) {
  if (!RELEASE.test(release || '')) throw new Error('No release named');
  const merges = [...validate(ledger).merges], absorbed = new Set(merges.map(row => row.absorbed)), hosts = new Set(merges.map(row => row.host)), held = new Set((holds?.holds || []).flatMap(row => [row.usfs_record, row.ridb_record]));
  const added = [], deferred = deferredPairs(holds);
  for (const decision of [...decisions].sort((a, b) => byText(a.first + '|' + a.second, b.first + '|' + b.second))) {
    if (decision.decision !== 'merge' || !decision.evidence) continue;
    const e = decision.evidence;
    // The decided pair and its evidence must be the same two listings, and the decision must have passed review.
    if (typeof decision.first !== 'string' || typeof decision.second !== 'string' || pairKey(decision.first, decision.second) !== pairKey(e.absorbed, e.host))
      throw new Error(`Tier 2 decision ${decision.first} ${decision.second} has evidence for another pair: ${e.absorbed} ${e.host}`);
    if (decision.five_tests !== PASSED || (decision.tests_failed !== undefined && decision.tests_failed !== ''))
      throw new Error(`Tier 2 decision ${decision.first} ${decision.second} did not pass the five review tests`);
    if (deferred.has(pairKey(e.absorbed, e.host))) continue;
    if (absorbed.has(e.absorbed) || hosts.has(e.absorbed) || absorbed.has(e.host) || held.has(e.host) || held.has(e.recreation_area)) continue;
    const entry = {absorbed: e.absorbed, host: e.host, tier: 2, basis: 'osm_website_names_recreation_area',
      evidence: {osm_record: e.osm_record, website: e.website, recreation_area: e.recreation_area, recreation_area_is: e.recreation_area_is, host: e.host, absorbed: e.absorbed, distance_m: e.distance_m, names: decision.names, five_tests: decision.five_tests},
      reasons: decision.reasons, approved_by: decision.decided_by, approved_on: decision.decided_on, applied_in: release};
    merges.push(entry); added.push(entry); absorbed.add(e.absorbed); hosts.add(e.host);
  }
  merges.sort((a, b) => byText(a.absorbed, b.absorbed));
  return {ledger: refuseHeld(validate({version: 1, note: ledger.note, merges}), holds), added};
}

const EMPTY = {version: 1, note: 'Reviewed merges. An entry is never removed or rewritten. A BLM point is never merged.', merges: []};

if (require.main === module) {
  // build-identity-merges.js <release> tier1|tier2 [released-ledger.json]
  const [release, tier, releasedPath] = process.argv.slice(2);
  if (!RELEASE.test(release || '') || !['tier1', 'tier2'].includes(tier)) { console.error('Usage: build-identity-merges.js <release> tier1|tier2 [released-ledger.json]'); process.exit(2); }
  const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
  const current = fs.existsSync(LEDGER) ? read(LEDGER) : EMPTY;
  const holds = fs.existsSync(HOLDS) ? validateHolds(read(HOLDS)) : null;
  const {ledger, added} = tier === 'tier1' ? extend(current, read(LINKS), release, holds) : extendTier2(current, read(DECISIONS).decisions, release, holds);
  // With the ledger of the last release given, no released entry may differ.
  if (releasedPath) immutable(read(releasedPath), ledger);
  fs.writeFileSync(LEDGER + '.tmp', JSON.stringify(ledger, null, 1) + '\n');
  fs.renameSync(LEDGER + '.tmp', LEDGER);
  console.log(`Merge ledger: ${ledger.merges.length} entries, ${added.length} added.`);
}

module.exports = {pairKey, deferredPairs, validate, validateHolds, refuseHeld, immutable, declaredHosts, extend, extendTier2, realDate, EMPTY};
