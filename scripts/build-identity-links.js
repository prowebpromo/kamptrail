#!/usr/bin/env node
'use strict';
// Finds listings that are the same place and writes them down for review. It changes no listing.
//
// Tier 1 links rest on the Forest Service's own records: a recreation area's infra_cn equals the
// site_cn of an INFRA site, and that site names a Recreation.gov facility in rec1stop_id.
// Tier 2 candidates are pairs a person must decide: the same name within 1 km, or an OpenStreetMap
// element whose own website names a Forest Service recreation area. A similar name and a nearby
// point prove nothing, so each candidate row states the evidence it has and the tests it fails.
//
// One BLM point is one listing. A blm-site record is never linked and never a candidate.
// docs/PLAN_2.60.0.md sections 3 and 6.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const AUTOMATIC_MAX_METERS = require('../data-quality.js').IDENTITY_AUTOMATIC_MAX_METERS, TIER1_MAX_METERS = 2000, TIER2_MAX_METERS = 1000, THIRD_PARTY_METERS = 5000;
const PRECEDENCE = ['ridb', 'usfs', 'blm-area', 'blm-facility', 'osm'];
const prefix = id => String(id).split(':')[0];
const rank = id => { const at = PRECEDENCE.indexOf(prefix(id)); return at < 0 ? PRECEDENCE.length : at; };
const ownPoint = id => prefix(id) === 'blm-site';
const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

// 2.66.3 (WO-08 L1): the shared identity distance, radius and millimetre comparison from data-quality.js.
const DQ = require('../data-quality.js');
const meters = (a, b) => DQ.identityMeters(a, b);
const within = (d, limit) => DQ.withinMeters(d, limit);

// Rule test 1: case, the word "campground" and a ranger-district suffix are ignored. Nothing else is.
function normalizedName(name) {
  return String(name || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/\s+-\s+[^-]*\b(rd|ranger district)\s*$/, '')
    .replace(/\bcamp\s*grounds?\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
}

// Whether two agency names are the same campground name. Ordinary differences are ignored: case, punctuation,
// a ranger-district suffix, a forest or state in parentheses, "campground", "CG", "family" and common
// abbreviations. "Group", a number or any other word is material: Antelope is not Shady Pines, and a family
// campground is not its group campground.
const NAME_WORDS = new Map([['mtn', 'mountain'], ['mt', 'mount'], ['ck', 'creek'], ['crk', 'creek'], ['cr', 'creek'], ['lk', 'lake'], ['pt', 'point'], ['spgs', 'springs'], ['spg', 'spring'],
  ['res', 'reservoir'], ['resv', 'reservoir'], ['fk', 'fork'], ['mdw', 'meadow'], ['mdws', 'meadows'], ['cyn', 'canyon'], ['grp', 'group'], ['st', 'saint'], ['ft', 'fort'], ['jct', 'junction'],
  ['n', 'north'], ['s', 'south'], ['e', 'east'], ['w', 'west'], ['no', 'north'], ['so', 'south'], ['upr', 'upper'], ['lwr', 'lower'], ['&', 'and']]);
const NAME_NOISE = new Set(['campground', 'campgrounds', 'cg', 'cgd', 'camp', 'camping', 'campsite', 'campsites', 'family', 'the', 'and', 'area', 'site', 'sites', 'recreation', 'rec', 'forest', 'national', 'nf', 'only', 'usfs']);
function nameWords(name) {
  const text = String(name || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, match => (/group/.test(match) ? ' group ' : ' '))
    .replace(/\s+-\s+[^-]*\b(rd|ranger district)\s*$/, '').replace(/['\u2019]s\b/g, 's').replace(/['\u2019]/g, '').replace(/&/g, ' and ').replace(/\bday[\s-]*use\b/g, ' ');
  // A plural is the same name: Twin Lake and Twin Lakes, Cold Spring and Cold Springs.
  const singular = word => (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word);
  return text.split(/[^a-z0-9]+/).filter(Boolean).map(word => singular(NAME_WORDS.get(word) || word)).filter(word => !NAME_NOISE.has(word));
}
function nameKey(name) { return [...new Set(nameWords(name))].sort().join(' '); }
// Equal as a set of words, or equal once spaces are ignored (Printer Boy and Printerboy).
const sameName = (a, b) => { const x = nameKey(a), y = nameKey(b); return !!x && (x === y || nameWords(a).join('') === nameWords(b).join('')); };
// One name only adds words to the other (Printerboy and Printerboy Group Campground). Used for a site's two names of its own.
const nameContains = (a, b) => { const x = new Set(nameWords(a)), y = new Set(nameWords(b)); return x.size > 0 && y.size > 0 && ([...x].every(w => y.has(w)) || [...y].every(w => x.has(w)) || nameWords(a).join('').includes(nameWords(b).join('')) || nameWords(b).join('').includes(nameWords(a).join(''))); };

// Rule test 3. A named agency is reduced to a class only when the wording is unmistakable.
const AGENCIES = [
  ['usfs', /\b(u\.?s\.?d\.?a\.?|usfs|forest service|national forests?|national grasslands?)\b/],
  ['nps', /\b(nps|national parks? service|national park|national monument|national recreation area|national seashore|national lakeshore)\b/],
  ['blm', /\b(blm|bureau of land management)\b/],
  ['usace', /\b(usace|army corps|corps of engineers)\b/],
  ['usfws', /\b(usfws|fish (and|&) wildlife service|national wildlife refuge)\b/],
  ['bor', /\b(bureau of reclamation|usbr)\b/]
];
function agencyOf(recordId, properties) {
  const kind = prefix(recordId);
  if (kind === 'usfs') return {agency: 'usfs', stated: 'US Forest Service record'};
  if (kind === 'blm-area' || kind === 'blm-facility' || kind === 'blm-site') return {agency: 'blm', stated: 'Bureau of Land Management record'};
  const operator = String(properties?.operator || '').trim();
  if (!operator) return {agency: null, stated: ''};
  const text = operator.toLowerCase(), found = AGENCIES.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  // An operator naming two agencies, or none of the known ones, is compared as its own text.
  return {agency: found.length === 1 ? found[0] : 'other:' + text.replace(/[^a-z0-9]+/g, ' ').trim(), stated: operator};
}

// Agency evidence only when the link's own host is fs.usda.gov. The same text inside another site's path or query proves nothing.
function recidInWebsite(properties) {
  const found = new Set();
  for (const key of ['website', 'contact:website', 'url']) {
    // OpenStreetMap separates several values with a semicolon. Each is read as its own link.
    for (const value of String(properties?.[key] || '').split(';').map(part => part.trim()).filter(Boolean)) {
    let url;
    try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : 'https://' + value); } catch { continue; }
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    if (!/^https?:$/.test(url.protocol) || url.username || url.password || !(host === 'fs.usda.gov' || host.endsWith('.fs.usda.gov'))) continue;
    if (!/(^|\/)recarea(\/|$)/i.test(url.pathname)) continue;
    for (const [name, id] of url.searchParams) if (name.toLowerCase() === 'recid' && /^[1-9][0-9]{0,9}$/.test(id)) found.add(id);
    const inPath = url.pathname.match(/\/recarea\/(?:[^/]+\/)*?([1-9][0-9]{3,9})\/?$/i);
    if (inPath) found.add(inPath[1]);
    }
  }
  return [...found].sort(byText);
}

function buildLinks({sites, records, infra, reviewHolds = []}) {
  const listings = [...sites].sort((a, b) => byText(a.id, b.id));
  const listingOf = new Map();
  for (const site of listings) for (const id of [site.id, ...(site.legacy_ids || [])]) listingOf.set(id, site);
  const members = site => [site.id, ...(site.legacy_ids || [])];
  // The exact record's own point, or nothing. Another listing's position is never used in its place.
  const pointOf = recordId => {
    const c = records.get(recordId)?.geometry?.coordinates;
    return Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number' && Number.isFinite(c[0]) && Number.isFinite(c[1])
      && Math.abs(c[1]) <= 90 && Math.abs(c[0]) <= 180 && !(c[0] === 0 && c[1] === 0) ? {lat: c[1], lng: c[0]} : null;
  };
  const eligible = site => !members(site).some(ownPoint);
  const elect = (a, b) => (rank(a.id) - rank(b.id) || byText(a.id, b.id)) <= 0 ? [a, b] : [b, a];

  // ---- Tier 1
  const atPoint = new Map();
  for (const site of listings) { const key = site.lat + ',' + site.lng; if (!atPoint.has(key)) atPoint.set(key, []); atPoint.get(key).push(site.id); }
  const stats = {recreation_areas_with_key: 0, key_names_no_facility: 0, recreation_area_not_listed: 0, facility_not_listed: 0, already_one_listing: 0, linked: 0, linked_automatic: 0, linked_waiting_for_review: 0, held: 0};
  // Every listed recreation area whose key reaches a listed facility is a claim, including the ones an earlier release already joined.
  const claims = [];
  for (const rid of Object.keys(infra.keys).sort(byText)) {
    stats.recreation_areas_with_key++;
    const cn = infra.keys[rid], infraSite = infra.sites[cn];
    if (!infraSite) { stats.key_names_no_facility++; continue; }
    const usfsRecord = 'usfs:' + rid, ridbRecord = 'ridb:' + infraSite.rec1stop_id;
    const a = listingOf.get(usfsRecord), b = listingOf.get(ridbRecord);
    if (!a) { stats.recreation_area_not_listed++; continue; }
    if (!b) { stats.facility_not_listed++; continue; }
    claims.push({usfsRecord, ridbRecord, cn, infraSite, a, b});
  }
  // Rival claims are counted over all claims, before the joined ones are set aside. A facility that already
  // hosts one recreation area cannot take a second one automatically.
  const claimants = key => { const seen = new Map(); for (const c of claims) { if (!seen.has(key(c))) seen.set(key(c), new Set()); seen.get(key(c)).add(c.usfsRecord); } return seen; };
  const perCn = claimants(c => c.cn), perFacility = claimants(c => c.ridbRecord);
  const proposals = claims.filter(c => c.a !== c.b);
  stats.already_one_listing = claims.length - proposals.length;
  const perListing = new Map();
  for (const p of proposals) for (const id of [p.a.id, p.b.id]) perListing.set(id, (perListing.get(id) || 0) + 1);
  const tier1 = [], held = [], tier1Partner = new Map(), holdsByPair = new Map(), holdsByListing = new Map();
  for (const p of proposals) {
    const reasons = [], others = set => [...set].filter(id => id !== p.usfsRecord).sort(byText).join(' ');
    const from = pointOf(p.usfsRecord), to = pointOf(p.ridbRecord), distance = from && to ? meters(from, to) : null;
    // The names the agencies give the two records and the INFRA site between them.
    const usfsName = records.get(p.usfsRecord)?.properties?.name ?? (p.a.id === p.usfsRecord ? p.a.name : ''), ridbName = records.get(p.ridbRecord)?.properties?.name ?? (p.b.id === p.ridbRecord ? p.b.name : '');
    const siteName = p.infraSite.site_name ?? '', publicName = p.infraSite.public_site_name ?? p.infraSite.name ?? '';
    // A durable review hold: a person recorded why this pair must not merge automatically. It survives every rebuild.
    for (const hold of reviewHolds) if (hold.usfs_record === p.usfsRecord && hold.ridb_record === p.ridbRecord) reasons.push(`review hold recorded ${hold.recorded_on}: ${hold.reason}`);
    // The agency maps another camping site, with this recreation area's name, beside the linked one.
    for (const other of infra.nearby_camping_sites?.[p.cn] || []) {
      if ((sameName(other.site_name, usfsName) || sameName(other.public_site_name, usfsName)) && !sameName(siteName, usfsName) && !sameName(publicName, usfsName)) {
        reasons.push(`the Forest Service maps a separate site named for this recreation area: INFRA ${other.site_cn} "${other.public_site_name || other.site_name}", ${other.distance_m} m from the linked site, ${other.rec1stop_id ? 'facility ' + other.rec1stop_id : 'no Recreation.gov facility'}`);
      }
    }
    if (!eligible(p.a) || !eligible(p.b)) reasons.push('a BLM point listing is never linked');
    if (perCn.get(p.cn).size > 1) reasons.push(`INFRA site ${p.cn} is also named by ${others(perCn.get(p.cn))}`);
    if (perFacility.get(p.ridbRecord).size > 1) reasons.push(`Recreation.gov facility ${p.infraSite.rec1stop_id} is also named by ${others(perFacility.get(p.ridbRecord))}`);
    if (perListing.get(p.a.id) > 1 || perListing.get(p.b.id) > 1) reasons.push('one of the listings is in more than one proposed link');
    const facilities = new Set([...members(p.a), ...members(p.b)].filter(id => prefix(id) === 'ridb'));
    if (facilities.size > 1) reasons.push(`the two listings carry ${facilities.size} different Recreation.gov facilities: ${[...facilities].sort(byText).join(' ')}`);
    for (const [id, point] of [[p.usfsRecord, from], [p.ridbRecord, to]]) if (!point) reasons.push(`${id} has no coordinates of its own, so the distance guard cannot be applied`);
    if (distance !== null && !within(distance, TIER1_MAX_METERS)) reasons.push(`the two records are ${DQ.overLimitText(distance, TIER1_MAX_METERS, 0)} m apart, over the ${TIER1_MAX_METERS} m guard`);
    const [host, absorbed] = elect(p.a, p.b);
    const row = {tier: 1, basis: 'infra_cn', usfs_record: p.usfsRecord, ridb_record: p.ridbRecord,
      evidence: {infra_cn: p.cn, infra_site_name: p.infraSite.name, infra_site_type: p.infraSite.type, rec1stop_id: p.infraSite.rec1stop_id,
        distance_m: distance === null ? null : Math.round(distance), names: [p.a.name, p.b.name], usfs_name: usfsName, ridb_name: ridbName, infra_site_name_internal: siteName, infra_public_site_name: publicName},
      host: host.id, absorbed: absorbed.id, ids_that_would_move: members(absorbed).sort(byText)};
    if (reasons.length) {
      held.push({...row, tier: 'held', reasons}); stats.held++;
      const pair = [p.a.id, p.b.id].sort(byText).join('|');
      holdsByPair.set(pair, [...(holdsByPair.get(pair) || []), ...reasons]);
      for (const [id, partner] of [[p.a.id, p.b.id], [p.b.id, p.a.id]]) { if (!holdsByListing.has(id)) holdsByListing.set(id, new Set()); holdsByListing.get(id).add(partner); }
      continue;
    }
    // Automatic only when the key is the whole case: the two records head their own listings, the Forest
    // Service listing carries nothing from an earlier join, and no source disagrees on agency, type or fee.
    const waits = [];
    if (p.a.id !== p.usfsRecord) waits.push(`rests on an earlier join: ${p.usfsRecord} is a member of ${p.a.id}`);
    if (p.b.id !== p.ridbRecord) waits.push(`rests on an earlier join: ${p.ridbRecord} is a member of ${p.b.id}`);
    if (p.a.id === p.usfsRecord && (p.a.legacy_ids || []).length) waits.push(`${p.a.id} carries members from an earlier join: ${[...p.a.legacy_ids].sort(byText).join(' ')}`);
    const other = [...new Set([p.a, p.b].flatMap(site => members(site).map(id => ({id, ...agencyOf(id, records.get(id)?.properties)}))).filter(r => r.agency && r.agency !== 'usfs').map(r => `${r.id}: ${r.stated}`))];
    if (other.length) waits.push(`a member names another agency or operator: ${other.sort(byText).join(' ; ')}`);
    if (!sameName(usfsName, ridbName)) waits.push(`names differ: Forest Service "${usfsName}" against Recreation.gov "${ridbName}"`);
    if (!sameName(usfsName, siteName) && !sameName(usfsName, publicName)) waits.push(`the linked INFRA site is named "${siteName}"${publicName && publicName !== siteName ? ` and "${publicName}"` : ''}, not "${usfsName}"`);
    else if (siteName && publicName && !nameContains(siteName, publicName)) waits.push(`the linked INFRA site has two names: "${siteName}" and "${publicName}"`);
    // The merged listing keeps the host's point and drops the member's. Beyond 500 m a person checks which point
    // serves visitors first: at Rattin and Crags the Forest Service point sat by the campsites and the
    // Recreation.gov point more than a kilometre away.
    if (distance !== null && !within(distance, AUTOMATIC_MAX_METERS)) waits.push(`the Forest Service point is ${DQ.overLimitText(distance, AUTOMATIC_MAX_METERS)} m from the Recreation.gov point, over the ${AUTOMATIC_MAX_METERS} m limit, and merging would drop it`);
    // The merged listing keeps the host's point. When another listing sits on exactly that point (two group
    // campgrounds published at one Recreation.gov coordinate), merging would send both to the same place and
    // drop the Forest Service's distinct points. A person decides those.
    for (const site of [p.b, p.a]) {
      const sharing = (atPoint.get(site.lat + ',' + site.lng) || []).filter(id => id !== p.a.id && id !== p.b.id);
      if (sharing.length) waits.push(`${site.id} shares its exact point with ${sharing.sort(byText).join(' ')}`);
    }
    const [ta, tb, fa, fb] = [p.a.m?.t, p.b.m?.t, p.a.m?.f, p.b.m?.f];
    if (ta && tb && ta !== 'unknown' && tb !== 'unknown' && ta !== tb) waits.push(`type ${ta} against ${tb}`);
    if (['free', 'paid'].includes(fa) && ['free', 'paid'].includes(fb) && fa !== fb) waits.push(`fee ${fa} against ${fb}`);
    row.automatic = waits.length === 0;
    if (waits.length) row.not_automatic_reasons = waits;
    stats[waits.length ? 'linked_waiting_for_review' : 'linked_automatic']++;
    tier1.push(row); stats.linked++;
    tier1Partner.set(p.a.id, p.b.id); tier1Partner.set(p.b.id, p.a.id);
  }

  // ---- Tier 2 candidates
  const candidates = new Map();
  const propose = (x, y, basis, detail) => {
    if (x === y || !eligible(x) || !eligible(y)) return;
    const [first, second] = byText(x.id, y.id) <= 0 ? [x, y] : [y, x], key = first.id + '|' + second.id;
    const row = candidates.get(key) || {first, second, bases: new Set(), details: []};
    row.bases.add(basis); if (detail) row.details.push(detail);
    candidates.set(key, row);
  };
  const named = new Map();
  for (const site of listings) {
    if (!eligible(site)) continue;
    const name = normalizedName(site.name);
    if (!name) continue;
    if (!named.has(name)) named.set(name, []);
    named.get(name).push(site);
  }
  for (const group of named.values()) for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
    if (within(meters(group[i], group[j]), TIER2_MAX_METERS)) propose(group[i], group[j], 'same_name_within_1km');
  }
  for (const site of listings) for (const id of members(site)) {
    if (prefix(id) !== 'osm') continue;
    for (const recid of recidInWebsite(records.get(id)?.properties)) {
      const target = listingOf.get('usfs:' + recid);
      if (target && target !== site) propose(site, target, 'osm_website_names_recreation_area', `${id} website names recid ${recid}`);
    }
  }
  const agencies = site => members(site).map(id => ({id, ...agencyOf(id, records.get(id)?.properties)})).filter(row => row.agency);
  const queue = [];
  for (const key of [...candidates.keys()].sort(byText)) {
    const {first, second, bases, details} = candidates.get(key);
    const distance = meters(first, second), name = normalizedName(first.name), sameName = !!name && name === normalizedName(second.name);
    const agencyA = agencies(first), agencyB = agencies(second);
    const classesA = new Set(agencyA.map(r => r.agency)), classesB = new Set(agencyB.map(r => r.agency));
    const conflict = classesA.size > 1 || classesB.size > 1 || (classesA.size && classesB.size && ![...classesA].some(c => classesB.has(c)));
    const partnerIds = new Set([first.id, second.id, tier1Partner.get(first.id), tier1Partner.get(second.id)].filter(Boolean));
    const third = sameName ? named.get(name).filter(site => !partnerIds.has(site.id) && (within(meters(site, first), THIRD_PARTY_METERS) || within(meters(site, second), THIRD_PARTY_METERS))).map(site => site.id).sort(byText) : [];
    const typeA = first.m?.t, typeB = second.m?.t, feeA = first.m?.f, feeB = second.m?.f;
    const typeConflict = !!typeA && !!typeB && typeA !== 'unknown' && typeB !== 'unknown' && typeA !== typeB;
    const feeConflict = ['free', 'paid'].includes(feeA) && ['free', 'paid'].includes(feeB) && feeA !== feeB;
    const failed = [];
    if (!sameName) failed.push('1 names differ');
    if (!within(distance, TIER2_MAX_METERS)) failed.push(`2 ${DQ.overLimitText(distance, TIER2_MAX_METERS, 0)} m apart`);
    if (conflict) failed.push('3 the records name different agencies or operators');
    if (third.length) failed.push(`4 another listing with this name within 5 km: ${third.join(' ')}`);
    if (typeConflict) failed.push(`5 type ${typeA} against ${typeB}`);
    if (feeConflict) failed.push(`5 fee ${feeA} against ${feeB}`);
    const independent = [];
    if (bases.has('osm_website_names_recreation_area')) independent.push(...details);
    const shared = [...classesA].filter(c => classesB.has(c) && !c.startsWith('other:'));
    if (shared.length && !conflict) independent.push('both name ' + shared.join(' and '));
    const linkedByTier1 = tier1Partner.get(first.id) === second.id;
    // A Tier 1 hold on this same pair, in either order, is shown beside the five-test result and never changes it.
    const holdReasons = [...new Set(holdsByPair.get(first.id + '|' + second.id) || [])];
    queue.push({first: first.id, second: second.id, name_first: first.name, name_second: second.name, state: [...new Set([...(first.states || []), ...(second.states || [])])].sort(byText).join(' '),
      basis: [...bases].sort(byText).join(' + '), distance_m: Math.round(distance),
      agency_first: agencyA.map(r => `${r.id}: ${r.stated}`).join(' ; '), agency_second: agencyB.map(r => `${r.id}: ${r.stated}`).join(' ; '),
      type_first: typeA || '', type_second: typeB || '', fee_first: feeA || '', fee_second: feeB || '',
      tests_failed: failed.join(' ; '),
      evidence_beyond_name_and_distance: independent.length ? independent.join(' ; ') : 'none',
      tier1_hold: holdReasons.length ? 'yes' : '', tier1_hold_reasons: holdReasons.join(' ; '),
      tier1_hold_with_another_listing: [first, second].flatMap(site => [...(holdsByListing.get(site.id) || [])].filter(id => id !== first.id && id !== second.id).map(id => `${site.id} with ${id}`)).sort(byText).join(' ; '),
      tier1_link: linkedByTier1 ? 'yes' : '', tier1_partner_of_either: [tier1Partner.get(first.id), tier1Partner.get(second.id)].filter(id => id && id !== first.id && id !== second.id).sort(byText).join(' '),
      rule_outcome: linkedByTier1 ? 'covered by a Tier 1 link' : failed.length ? 'not merged' : 'passes the five tests',
      decision: '', decided_by: '', decided_on: ''});
  }
  const outcomes = {};
  for (const row of queue) outcomes[row.rule_outcome] = (outcomes[row.rule_outcome] || 0) + 1;
  return {tier1, held, queue, stats: {tier1: stats, tier2: {candidates: queue.length, outcomes,
    with_evidence_beyond_name_and_distance: queue.filter(row => row.evidence_beyond_name_and_distance !== 'none').length,
    with_tier1_hold_on_the_pair: queue.filter(row => row.tier1_hold).length}}};
}

const COLUMNS = ['first', 'second', 'name_first', 'name_second', 'state', 'basis', 'distance_m', 'agency_first', 'agency_second', 'type_first', 'type_second',
  'fee_first', 'fee_second', 'tests_failed', 'evidence_beyond_name_and_distance', 'tier1_hold', 'tier1_hold_reasons', 'tier1_hold_with_another_listing', 'tier1_link', 'tier1_partner_of_either', 'rule_outcome', 'decision', 'decided_by', 'decided_on'];
function csv(rows) {
  // A leading =, +, - or @ is prefixed so a spreadsheet does not read a source name as a formula.
  const cell = value => { let text = String(value ?? ''); if (/^[=+\-@\t\r]/.test(text)) text = "'" + text; return /[",\n\r]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text; };
  return [COLUMNS.join(','), ...rows.map(row => COLUMNS.map(column => cell(row[column])).join(','))].join('\n') + '\n';
}

function readRecords(directory) {
  const records = new Map();
  const files = fs.readdirSync(directory).filter(name => /^[A-Z]{2}_merged\.geojson$/.test(name)).sort().map(name => path.join(directory, name));
  const agency = path.join(directory, 'agency');
  if (fs.existsSync(agency)) files.push(...fs.readdirSync(agency).filter(name => /^[A-Z]{2}\.geojson$/.test(name)).sort().map(name => path.join(agency, name)));
  for (const file of files) for (const feature of JSON.parse(fs.readFileSync(file, 'utf8')).features || []) {
    const id = feature?.properties?.id;
    if (typeof id === 'string' && !records.has(id)) records.set(id, feature);
  }
  return records;
}

function buildFromRepository(root = ROOT) {
  const directory = path.join(root, 'data', 'campsites');
  const indexText = fs.readFileSync(path.join(directory, 'search-index.json'), 'utf8'), infraText = fs.readFileSync(path.join(root, 'data', 'sources', 'usfs-infra-keys.json'), 'utf8');
  const holdsFile = path.join(directory, 'identity-review-holds.json'), holdsText = fs.existsSync(holdsFile) ? fs.readFileSync(holdsFile, 'utf8') : null;
  const reviewHolds = holdsText ? require('./build-identity-merges.js').validateHolds(JSON.parse(holdsText)).holds : [];
  const infra = JSON.parse(infraText), result = buildLinks({sites: JSON.parse(indexText).sites, records: readRecords(directory), infra, reviewHolds});
  // Recorded Tier 2 decisions fill the decision columns. The queue itself never decides anything.
  const decisionsFile = path.join(root, 'docs', 'identity', 'tier2-decisions.json');
  if (fs.existsSync(decisionsFile)) {
    const recorded = new Map(JSON.parse(fs.readFileSync(decisionsFile, 'utf8')).decisions.map(row => [row.first + '|' + row.second, row]));
    for (const row of result.queue) { const made = recorded.get(row.first + '|' + row.second); if (made) Object.assign(row, {decision: made.decision + ': ' + made.reasons.join(' ; '), decided_by: made.decided_by, decided_on: made.decided_on}); }
  }
  const links = {version: 1,
    note: 'Proposed links only. Nothing reads this file to build the catalogue. Tier 1 links are applied in a later release through data/campsites/identity-merges.json.',
    inputs: {search_index_sha256: sha256(indexText), usfs_infra_keys_sha256: sha256(infraText), review_holds_sha256: holdsText ? sha256(holdsText) : null, infra_keys_retrieved: infra.source.retrieved, infra_sites_retrieved: infra.site_source.retrieved},
    rule: {tier1: 'usfs recreation area infra_cn equals INFRA site_cn whose rec1stop_id is the Recreation.gov facility; records within 2000 m; one recreation area, one INFRA site, one facility, counted over every listed claim including earlier joins; the two records have coordinates of their own; the two listings carry one Recreation.gov facility between them; no BLM point. automatic: no review hold, no separately mapped site with the name of the recreation area, the Forest Service, Recreation.gov and INFRA names agree, neither listing shares its exact point with a third listing, the two points are within 500 m, the two records head their own listings, the Forest Service listing has no earlier members, and no member disagrees on agency, type or fee',
      host_precedence: PRECEDENCE},
    stats: result.stats, tier1: result.tier1, held: result.held};
  return {links: JSON.stringify(links, null, 1) + '\n', queue: csv(result.queue), result};
}

if (require.main === module) {
  const out = path.join(ROOT, 'docs', 'identity');
  const {links, queue, result} = buildFromRepository();
  fs.mkdirSync(out, {recursive: true});
  fs.writeFileSync(path.join(out, 'tier1-links.json'), links);
  fs.writeFileSync(path.join(out, 'review-queue-2.60.0.csv'), queue);
  console.log(JSON.stringify(result.stats, null, 1));
}

module.exports = {buildLinks, buildFromRepository, readRecords, normalizedName, nameKey, sameName, nameContains, agencyOf, recidInWebsite, csv, meters, COLUMNS};
