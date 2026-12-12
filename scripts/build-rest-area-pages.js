#!/usr/bin/env node
'use strict';

// Build crawlable state pages for official rest-area locations and each operator's stated overnight rules.
// Inputs: data/rest-areas/<STATE>.json, data/rest-areas/state-policies.json, GeoNames cities5000.
// Rules come only from each state's own policy record. Nothing is inferred. Unknown stays unknown.
const fs = require('node:fs');
const path = require('node:path');
const base = require('./build-state-pages.js');

const {esc, fmt, longDate, head, foot, breadcrumb, nearestPlace, readJson, SITE} = base.helpers;
const {STATES, slugOf} = base;
const DIR = 'rest-areas';

const OPERATOR = {
  txdot: 'TxDOT', mdt: 'MDT', florida_turnpike: 'Florida’s Turnpike', itd: 'ITD', odot: 'ODOT', vdot: 'VDOT',
  caltrans: 'Caltrans', iowa_dot: 'Iowa DOT', indot: 'INDOT', kdot: 'KDOT', mdot: 'MDOT', ndot: 'NDOT',
  sddot: 'SDDOT', wsdot: 'WSDOT'
};
const KIND = {
  safety_rest_area: 'safety rest areas',
  rest_area: 'rest areas',
  turnpike_service_plaza: 'turnpike service plazas',
  rest_area_or_welcome_center: 'rest areas and welcome centers',
  rest_area_or_roadside_park: 'rest areas and roadside parks',
  safety_roadside_rest_area: 'safety roadside rest areas'
};

const dateOnly = iso => String(iso).slice(0, 10);

function ruleSentence(label, value, operator) {
  if (value === 'allowed') return `The sources explicitly allow ${label}.`;
  if (value === 'prohibited') return `The sources explicitly prohibit ${label}.`;
  return `The sources do not state whether ${label} is allowed.`;
}

function rulesList(policy, operator) {
  const r = policy.rules;
  const items = [
    ruleSentence('overnight parking', r.overnight_parking, operator),
    ruleSentence('sleeping in a vehicle', r.sleeping_in_vehicle, operator),
    ruleSentence('camping', r.camping, operator)
  ];
  if (r.max_stay_hours) items.push(`The source states a stay limit of ${fmt(r.max_stay_hours)} hours.`);
  return items;
}

function cityText(n) {
  if (!n) return 'n/a';
  return n.miles < 1 ? `In or next to ${n.name}, ${n.state}` : `${n.name}, ${n.state} (${fmt(n.miles)} mi)`;
}

function clip(text, max) {
  return text.length <= max ? text : text.slice(0, max - 1).trimEnd() + '…';
}

const fixNav = html => html.replace(' aria-current="page"', '');

function summaryRule(policy) {
  const r = policy.rules;
  if (r.overnight_parking === 'allowed') return 'The sources explicitly allow overnight parking.';
  if (r.overnight_parking === 'prohibited') return 'The sources explicitly prohibit overnight parking.';
  if (r.camping === 'prohibited') return 'The sources prohibit camping and do not state whether overnight parking is allowed.';
  return 'The sources do not state whether overnight parking is allowed.';
}

function table(items, exceptions, caption) {
  const body = items.map(s => {
    const ex = exceptions.get(s.id);
    const rule = ex ? (ex.rules.overnight_parking === 'prohibited' ? 'Prohibited, per its own page' : ex.rules.overnight_parking === 'allowed' ? 'Allowed, per its own page' : 'Not stated') : 'Not stated for this facility';
    const link = `/#spot=${s.lat.toFixed(5)},${s.lng.toFixed(5)}`;
    const official = s.source_url ? ` · <a href="${esc(s.source_url)}" rel="noopener">Official page</a>` : '';
    return `<tr><th scope="row">${esc(s.name)}</th><td>${esc(s.location || 'n/a')}${s.milepost ? ` (milepost ${esc(s.milepost)})` : ''}</td><td>${esc(cityText(s.near))}</td><td>${esc(rule)}</td><td><a href="${link}">Open on map</a>${official}</td></tr>`;
  }).join('\n');
  return `<div class="kt-table-wrap"><table class="kt-listings"><caption>${esc(caption)}</caption>
<thead><tr><th scope="col">Name</th><th scope="col">Location text from the source</th><th scope="col">Nearest city of 5,000+</th><th scope="col">Overnight parking</th><th scope="col">Links</th></tr></thead>
<tbody>
${body}
</tbody></table></div>`;
}

function statePage(code, name, policy, records, listSource, exceptions, version, freeExists) {
  const slug = slugOf(name), url = `${SITE}/${DIR}/${slug}.html`;
  const operator = OPERATOR[policy.scope.operator] || policy.scope.operator.toUpperCase();
  const kind = KIND[policy.scope.facility_kind] || 'rest areas';
  const n = records.length;
  const listDate = longDate(listSource.retrieved_at), policyDate = longDate(policy.sources.map(s => s.retrieved_at).sort().at(-1));
  let title = `${name} rest areas: overnight parking rules, ${fmt(n)} locations | KampTrail`;
  if (title.length > 70) title = `${name} rest areas: overnight rules, ${fmt(n)} locations | KampTrail`;
  const description = clip(`${fmt(n)} official ${name} ${kind} with map links, and what ${operator}’s own pages say about overnight parking. Compiled ${listDate}.`, 160);
  const jsonld = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'CollectionPage', name: title, url, description, dateModified: dateOnly(listSource.retrieved_at), inLanguage: 'en-US', isPartOf: {'@type': 'WebSite', name: 'KampTrail', url: SITE + '/'}, about: {'@type': 'State', name}},
    breadcrumb([['KampTrail', SITE + '/'], ['Rest areas by state', `${SITE}/${DIR}/`], [name, url]])
  ]};
  const rules = rulesList(policy, operator).map(t => `<li>${esc(t)}</li>`).join('\n');
  const conditions = (policy.rules.conditions || []).map(t => `<li>${esc(t)}</li>`).join('\n');
  const sources = policy.sources.map(s => `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.url.replace(/^https?:\/\//, '').split('/')[0])}</a>, retrieved ${esc(longDate(s.retrieved_at))}</li>`).join('\n');
  const exCount = records.filter(r => exceptions.has(r.id)).length;
  const exNote = exCount ? `<p>${fmt(exCount)} of these ${fmt(n)} facilities have their own ${esc(operator)} page with an overnight parking entry. The table shows it for each.</p>` : '';
  let html = head({title, description, canonical: url, version, jsonld});
  html += `<p class="resource-eyebrow"><a href="/${DIR}/">Rest areas by state</a></p>
<h1>${esc(name)} rest areas and overnight parking rules</h1>
<p class="kt-summary"><strong>KampTrail lists ${fmt(n)} official ${esc(name)} ${esc(kind)} from ${esc(operator)}. ${esc(summaryRule(policy))}</strong> Posted signs and officer directions override anything on this page.</p>
<p class="kt-asof">Location list compiled ${esc(listDate)}. Rules read from ${esc(operator)} pages retrieved ${esc(policyDate)}.</p>
<nav aria-label="On this page" class="resource-jump"><a href="#rules">Overnight rules</a><a href="#list">Locations (${fmt(n)})</a><a href="#method">Method</a></nav>
<h2 id="rules">What ${esc(operator)} says about overnight stays</h2>
<ul>
${rules}
</ul>
${conditions ? `<p>Conditions listed in the source record:</p>\n<ul>\n${conditions}\n</ul>\n` : ''}<p>${esc(policy.interpretation)}</p>
<p>Sources:</p>
<ul>
${sources}
</ul>
<h2 id="list">${esc(name)} ${esc(kind)}</h2>
${exNote}${table(records, exceptions, `${name} ${kind}, ${fmt(n)} locations`)}
<h2 id="method">How KampTrail compiled this page</h2>
<p><strong>Method.</strong> KampTrail read ${esc(operator)}’s official location list on ${esc(listDate)} and kept each point with its source label, direction text and coordinates. KampTrail read the rules from ${esc(operator)} pages and statutes cited above on ${esc(policyDate)}. A rule appears here only if the source states it. Where the source is silent, this page says so and does not guess.</p>
<p><strong>Not verified.</strong> KampTrail has not checked current openings, closures, parking capacity, fees, or whether a posted sign differs from the web page. Nobody from KampTrail visited each location. A stay limit is not permission to sleep overnight.</p>
<p>“Nearest city” is a straight-line distance to the closest city of 5,000 or more people, not a driving distance. City data: <a href="https://www.geonames.org/">GeoNames</a>, CC BY 4.0.</p>
<section aria-labelledby="next-steps" class="resource-note"><h2 id="next-steps">Plan the trip</h2>
<p>Save stops on the <a href="/#explore">KampTrail map</a>, then send the route to Google Maps in legs or export GPX. See <a href="/plan.html">how to plan a trip</a>.</p>
<p><a href="/${DIR}/">Rest areas by state</a>${freeExists ? ` · <a href="/free-camping/${slug}.html">Free camping in ${esc(name)}</a>` : ''}</p></section>
` + foot;
  return fixNav(html);
}

function hubPage(rows, version, dateText) {
  const url = `${SITE}/${DIR}/`;
  const total = rows.reduce((n, r) => n + r.count, 0);
  let title = `Rest areas by state: ${fmt(total)} official locations, overnight rules | KampTrail`;
  if (title.length > 70) title = `Rest areas by state: ${fmt(total)} locations | KampTrail`;
  const description = clip(`${fmt(total)} official rest-area locations in ${rows.length} states, with what each operator’s own pages say about overnight parking. Compiled ${dateText}.`, 160);
  const jsonld = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'CollectionPage', name: title, url, description, dateModified: rows.map(r => r.retrieved).sort().at(-1), inLanguage: 'en-US', isPartOf: {'@type': 'WebSite', name: 'KampTrail', url: SITE + '/'},
      mainEntity: {'@type': 'ItemList', numberOfItems: rows.length, itemListElement: rows.map((r, i) => ({'@type': 'ListItem', position: i + 1, name: `${r.name} rest areas`, url: r.url}))}},
    breadcrumb([['KampTrail', SITE + '/'], ['Rest areas by state', url]])
  ]};
  const word = v => v === 'allowed' ? 'Allowed' : v === 'prohibited' ? 'Prohibited' : 'Not stated';
  const body = rows.map(r => `<tr><th scope="row"><a href="/${DIR}/${r.slug}.html">${esc(r.name)}</a></th><td>${fmt(r.count)}</td><td>${esc(OPERATOR[r.operator] || r.operator.toUpperCase())}</td><td>${word(r.overnight)}</td><td>${word(r.camping)}</td></tr>`).join('\n');
  return fixNav(head({title, description, canonical: url, version, jsonld}) + `<p class="resource-eyebrow">KampTrail public beta</p>
<h1>Rest areas by state and their overnight parking rules</h1>
<p class="kt-summary"><strong>KampTrail lists ${fmt(total)} official rest-area locations in ${rows.length} states, with what each operator’s own pages say about overnight parking.</strong> Most operators do not state a rule, and this page shows “Not stated” in that case.</p>
<p class="kt-asof">Location lists compiled ${esc(dateText)}.</p>
<div class="kt-table-wrap"><table class="kt-listings"><caption>Rest areas by state</caption>
<thead><tr><th scope="col">State</th><th scope="col">Locations</th><th scope="col">Operator</th><th scope="col">Overnight parking</th><th scope="col">Camping</th></tr></thead>
<tbody>
${body}
</tbody></table></div>
<h2 id="method">How KampTrail compiled this list</h2>
<p><strong>Method.</strong> KampTrail read each state operator’s official location list and the operator’s pages on overnight stays. A rule appears only if the source states it. “Not stated” means the source is silent, which is not the same as allowed.</p>
<p><strong>Not verified.</strong> KampTrail has not checked current openings, closures, capacity or posted signs. Nobody from KampTrail visited each location. States without official location data are not listed.</p>
<section aria-labelledby="next-steps" class="resource-note"><h2 id="next-steps">Related lists</h2>
<p><a href="/free-camping/">Free camping by state</a> · <a href="/rv-dump-stations/">RV dump stations by state</a> · <a href="/#explore">KampTrail map</a></p></section>
` + foot);
}

function build(options = {}) {
  const freeSlugs = options.freeSlugs || new Set();
  const version = readJson('package.json').version;
  const index = readJson('data/rest-areas/index.json');
  const policies = readJson('data/rest-areas/state-policies.json');
  const files = new Map(), rows = [];
  const byState = new Map(policies.policies.map(p => [p.scope.state, p]));
  for (const region of index.regions) {
    const code = region.region, name = STATES[code], policy = byState.get(code);
    if (!name || !policy) continue;
    const data = readJson(`data/rest-areas/${region.file}`);
    const exceptions = new Map(policies.exceptions.filter(e => e.state === code).map(e => [e.facility_id, e]));
    const records = data.records.map(r => ({id: r.id, name: String(r.name).trim(), lng: r.coordinates[0], lat: r.coordinates[1], location: r.location, milepost: r.milepost, source_url: r.source_url}));
    for (const r of records) r.near = nearestPlace(r);
    const cityKey = s => s.near ? s.near.name : '￿';
    records.sort((a, b) => cityKey(a).localeCompare(cityKey(b), 'en') || a.name.localeCompare(b.name, 'en') || a.lat - b.lat);
    const slug = slugOf(name);
    files.set(`${DIR}/${slug}.html`, statePage(code, name, policy, records, data.source, exceptions, version, freeSlugs.has(slugOf(name))));
    rows.push({kind: 'rest', code, name, slug, count: records.length, url: `${SITE}/${DIR}/${slug}.html`, operator: policy.scope.operator,
      overnight: policy.rules.overnight_parking, camping: policy.rules.camping, retrieved: dateOnly(data.source.retrieved_at)});
  }
  rows.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const dates = rows.map(r => r.retrieved).sort();
  const dateText = dates[0] === dates.at(-1) ? longDate(dates[0]) : `${longDate(dates[0])} to ${longDate(dates.at(-1))}`;
  files.set(`${DIR}/index.html`, hubPage(rows, version, dateText));
  return {files, rows};
}

function sitemapUrls(result) {
  const r = result || build();
  return [`${SITE}/${DIR}/`, ...r.rows.map(x => x.url)];
}

if (require.main === module) {
  const out = process.argv[2];
  if (!out) { console.error('usage: build-rest-area-pages.js <outDir>'); process.exit(2); }
  const r = build();
  for (const [rel, html] of r.files) { fs.mkdirSync(path.dirname(path.join(out, rel)), {recursive: true}); fs.writeFileSync(path.join(out, rel), html); }
  console.log(`rest-area pages: ${r.rows.length} states, ${r.rows.reduce((n, x) => n + x.count, 0)} locations`);
}

module.exports = {build, sitemapUrls, DIR};
