#!/usr/bin/env node
'use strict';
// Read-only geographic anomaly report (2.62.0, Codex review of Gemini's audit, 2026-12-17).
// It flags candidates for review. It never merges records, replaces coordinates or publishes an access class.
// Inputs are the committed catalogue and sources. Outputs one JSON report and one CSV of candidates.
//   node scripts/geo-anomaly-report.js [outDir=docs/geo-anomalies]
// Five checks:
//   access_language   agency text that says a place is not reached by vehicle (boat, hike, walk, river, closed road)
//   shared_pin        distinct named facilities on one exact published point
//   same_name_far     same name and state, 10 to 60 km apart (beyond the build guard's 10 km), or linked by an
//                     agency id in a website tag and more than 500 m apart
//   area_vs_site      Forest Service recreation-area point against its INFRA physical-site point, over 500 m
//   restricted_twin   an unrestricted listing that names, links to or shares a name with a restricted destination
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
const R = 12742000, rad = Math.PI / 180;
const metres = (a, b) => { const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2; return Math.round(R * Math.asin(Math.sqrt(h))); };
const NOISE = /\b(campgrounds?|camps?|campsites?|camping|group|sites?|boat|in|walk|hike|the|and|other|family|rustic|area|recreation|national|forest|nf)\b/g;
const nameKey = n => String(n || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9 ]+/g, ' ').replace(NOISE, ' ').replace(/\s+/g, ' ').trim();
// Phrases are matched in the listing's own description. Each names a kind for the reviewer, not a classification.
const ACCESS = [
  ['seasonal_road', /\b(road (is )?closed (seasonally|in winter|from)|seasonal(ly)? clos(ed|ures?) of [^.]{0,40}road|gate is closed|hike-in only from)\b/i], // first: a seasonal closure is more specific than hike-in
  ['boat_only', /\b(boat[- ]?(in|access) only|only (be )?(reached|accessible|accessed) by boat|reached only by boat|accessible only by (water|boat)|must boat[- ]?in|boat-in only)\b/i],
  ['boat_or_trail', /\b(by boat or (by )?(trail|walking|hiking|foot)|accessible by boat or)\b/i],
  ['hike_or_walk', /\b(hike[- ]?in only|walk[- ]?in only|hike in only|backpack(ing)?[- ]only|must (hike|walk) in|walk more than|accessible only (on|by) foot|reached by a [\d.]+[- ]mile hike)\b/i],
  ['river', /\b(river access only|accessible only by river|float[- ]in only)\b/i],
  ['no_car', /\b(cannot be access(ed)? by (car|vehicle)|no vehicle access|not accessible by (car|vehicle))\b/i],
];
const NAME_ACCESS = /\b(boat[- ]?in|walk[- ]?in|hike[- ]?in|float[- ]?in|paddle[- ]?in)\b/i;
const strip = t => String(t || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
const snippet = (t, m) => t.slice(Math.max(0, m.index - 60), m.index + m[0].length + 60);

// base is the folder the catalogue and sources are read from. Tests pass a frozen copy.
function main(outDir = path.join(root, 'docs/geo-anomalies'), base = root) {
  const read = p => JSON.parse(fs.readFileSync(path.join(base, p), 'utf8'));
  const index = read('data/campsites/search-index.json').sites;
  const byId = new Map(index.map(s => [s.id, s])), host = new Map();
  for (const s of index) for (const id of [s.id, ...(s.legacy_ids || [])]) host.set(id, s.id);
  const ledger = read('docs/destinations/ledger.json').entries;
  const ledgerState = new Map();
  for (const [id, e] of Object.entries(ledger)) ledgerState.set(host.get(id), {state: e.state, verified: !!(e.verified_by && e.verified_at), key: id});
  const restriction = id => { const r = ledgerState.get(id); return r ? `${r.state}${r.verified ? '' : ' (proposed)'}` : ''; };
  // Own records: descriptions and website tags from the published state files and the Forest Service source.
  const records = new Map();
  for (const f of fs.readdirSync(path.join(base, 'data/campsites')).filter(f => /^[A-Z]{2}_merged\.geojson$/.test(f))) {
    for (const feature of read('data/campsites/' + f).features) {
      const p = feature.properties || {};
      if (p.id && !records.has(p.id)) records.set(p.id, {description: strip(p.description), website: p.website || '', name: p.name || ''});
    }
  }
  const usfs = read('data/sources/usfs.json').features;
  for (const f of usfs) { const p = f.properties; const r = records.get(p.id) || {}; records.set(p.id, {...r, description: r.description || strip(p.description), name: r.name || p.name, usfs_point: f.geometry?.coordinates}); }
  const out = {generated_at: new Date().toISOString(), note: 'Candidates for review only. Nothing here merges records, moves a pin or publishes an access class.', counts: {}, access_language: [], shared_pin: [], same_name_far: [], area_vs_site: [], restricted_twin: []};

  // 1. Non-vehicle access language, from every record that carries a description.
  for (const [id, r] of records) {
    const h = host.get(id); if (!h || !r.description) continue;
    let found = false;
    for (const [kind, re] of ACCESS) { const m = re.exec(r.description); if (m) { out.access_language.push({id, host: h, name: byId.get(h).name, kind, text: snippet(r.description, m), restriction: restriction(h)}); found = true; break; } }
    // A name that says boat-in, walk-in or hike-in, with no supporting sentence, is weaker evidence and labelled so.
    if (!found && NAME_ACCESS.test(r.name || '')) out.access_language.push({id, host: h, name: byId.get(h).name, kind: 'name_only', text: r.name, restriction: restriction(h)});
  }
  for (const s of index) if (!records.get(s.id)?.description && NAME_ACCESS.test(s.name) && !out.access_language.some(x => x.host === s.id))
    out.access_language.push({id: s.id, host: s.id, name: s.name, kind: 'name_only', text: s.name, restriction: restriction(s.id)});
  // 2. Distinct named facilities on one exact point.
  const pins = new Map();
  for (const s of index) { const k = s.lat + ',' + s.lng; if (!pins.has(k)) pins.set(k, []); pins.get(k).push(s); }
  for (const [k, group] of pins) {
    if (group.length < 2 || new Set(group.map(s => nameKey(s.name))).size < 2) continue;
    out.shared_pin.push({point: k, listings: group.map(s => ({id: s.id, name: s.name, restriction: restriction(s.id)}))});
  }
  // 3. Same name and state beyond the guard, and website-linked records that disagree.
  const byName = new Map();
  for (const s of index) { const k = nameKey(s.name); if (k.length < 4) continue; for (const st of s.states || ['?']) { const key = st + '|' + k; if (!byName.has(key)) byName.set(key, []); byName.get(key).push(s); } }
  const seen = new Set();
  for (const [key, group] of byName) {
    if (group.length < 2 || group.length > 6) continue; // very common names (Cottonwood) are not useful candidates
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const a = group[i], b = group[j], d = metres(a, b), pair = [a.id, b.id].sort().join('|');
      if (d > 10000 && d <= 60000 && !seen.has(pair)) { seen.add(pair); out.same_name_far.push({reason: 'same name and state, 10 to 60 km', a: a.id, a_name: a.name, b: b.id, b_name: b.name, metres: d, restriction: [restriction(a.id), restriction(b.id)].filter(Boolean).join(' / ')}); }
    }
  }
  for (const [id, r] of records) {
    const m = /recid=(\d+)/.exec(r.website || ''); if (!m || id.startsWith('usfs:')) continue;
    const a = byId.get(host.get(id)), bId = host.get('usfs:' + m[1]), b = bId && byId.get(bId);
    if (!a || !b || a.id === b.id) continue;
    const d = metres(a, b), pair = [a.id, b.id].sort().join('|');
    if (d > 500 && !seen.has(pair)) { seen.add(pair); out.same_name_far.push({reason: 'website names the Forest Service record', a: a.id, a_name: a.name, b: b.id, b_name: b.name, metres: d, restriction: [restriction(a.id), restriction(b.id)].filter(Boolean).join(' / ')}); }
  }
  // 4. Recreation-area point against the INFRA physical site it is keyed to.
  const infra = read('data/sources/usfs-infra-keys.json');
  for (const f of usfs) {
    const rec = f.properties.id.split(':')[1], cn = infra.keys[rec], site = cn && infra.sites[cn];
    const [lng, lat] = f.geometry?.coordinates || [];
    if (!site || !Number.isFinite(lat) || !Number.isFinite(site.lat)) continue;
    const d = metres({lat, lng}, site);
    if (d <= 500) continue;
    const h = host.get(f.properties.id), pub = h && byId.get(h);
    out.area_vs_site.push({id: f.properties.id, host: h || null, name: f.properties.name, area_point: [lat, lng], site_cn: cn, site_name: site.name, site_point: [site.lat, site.lng],
      rec1stop_id: site.rec1stop_id || null, metres: d, published_to_site_m: pub ? metres(pub, site) : null, restriction: restriction(h)});
  }
  // 5. Unrestricted listings tied to a restricted destination: same name within 60 km, or a website tag naming it.
  const restricted = [...ledgerState.keys()].filter(id => ledgerState.get(id).state !== 'arrival' && byId.has(id));
  for (const rid of restricted) {
    const r = byId.get(rid), k = nameKey(r.name), keys = new Set([rid, ...(r.legacy_ids || [])].map(id => id.startsWith('usfs:') ? id.split(':')[1] : null).filter(Boolean));
    for (const s of index) {
      if (s.id === rid || ledgerState.has(s.id)) continue;
      const d = metres(r, s), own = records.get(s.id), m = /recid=(\d+)/.exec(own?.website || '');
      const linked = m && keys.has(m[1]), sameName = k.length >= 4 && nameKey(s.name) === k && d <= 60000;
      if (linked || sameName) out.restricted_twin.push({restricted: rid, restricted_name: r.name, restriction: restriction(rid), id: s.id, name: s.name, metres: d, why: linked ? 'website names the restricted record' : 'same name within 60 km'});
    }
  }
  for (const k of ['access_language', 'shared_pin', 'same_name_far', 'area_vs_site', 'restricted_twin']) out.counts[k] = out[k].length;
  out.counts.access_language_unrestricted = out.access_language.filter(x => !x.restriction).length;
  out.access_language.sort((a, b) => !!a.restriction - !!b.restriction || a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id));
  out.area_vs_site.sort((a, b) => b.metres - a.metres);
  out.same_name_far.sort((a, b) => b.metres - a.metres);
  fs.mkdirSync(outDir, {recursive: true});
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(out, null, 1) + '\n');
  const csv = [['check', 'id', 'name', 'detail', 'metres', 'restriction']];
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  for (const x of out.access_language) csv.push(['access_language', x.host, x.name, `${x.kind}: ${x.text}`, '', x.restriction]);
  for (const x of out.shared_pin) csv.push(['shared_pin', x.listings.map(l => l.id).join(' '), x.listings.map(l => l.name).join(' | '), x.point, 0, x.listings.map(l => l.restriction).filter(Boolean).join(' / ')]);
  for (const x of out.same_name_far) csv.push(['same_name_far', `${x.a} ${x.b}`, `${x.a_name} | ${x.b_name}`, x.reason, x.metres, x.restriction]);
  for (const x of out.area_vs_site) csv.push(['area_vs_site', x.host || x.id, x.name, `${x.site_name} (site ${x.site_cn}, rec1stop ${x.rec1stop_id})`, x.metres, x.restriction]);
  for (const x of out.restricted_twin) csv.push(['restricted_twin', x.id, x.name, `${x.why}: ${x.restricted} ${x.restricted_name}`, x.metres, x.restriction]);
  fs.writeFileSync(path.join(outDir, 'candidates.csv'), csv.map(r => r.map(q).join(',')).join('\n') + '\n');
  return out;
}

module.exports = {main, nameKey, ACCESS};
if (require.main === module) {
  const out = main(process.argv[2] ? path.resolve(process.argv[2]) : undefined);
  console.log(JSON.stringify(out.counts));
}
