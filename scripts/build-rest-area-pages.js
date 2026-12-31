#!/usr/bin/env node
'use strict';

// Build crawlable state pages for official rest-area locations and each operator's stated overnight rules.
// Inputs: data/rest-areas/<STATE>.json, data/rest-areas/state-policies.json, GeoNames cities5000.
// Rules come only from each state's own policy record. Nothing is inferred. Unknown stays unknown.
const fs = require('node:fs');
const path = require('node:path');
const base = require('./build-state-pages.js');

const {bobGuide, esc, fmt, longDate, head, foot, breadcrumb, nearestPlace, readJson, SITE} = base.helpers;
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

const notReviewed = policy => /^Location source only/.test(policy.interpretation || '');
const findingOf = policy => notReviewed(policy) ? FINDING[policy.scope.state] : undefined;
const INTERNAL = /is recorded as unknown, not prohibited|This policy adds no facility locations|no overnight grant is projected|Only the explicit activity facts|Following the 2026-10-30 convention/;
const INTERPRETATION = {
  'mdt-rest-area-20261030': 'MDT’s 12-hour limit applies. A separate state law exception to the camping ban has a 24-hour ceiling and does not grant a 24-hour stay. Sleeping in a vehicle is not stated.'
};
const CAMPING_LINE = {
  'wsdot-safety_rest_area-20261031r': 'Camping is restricted unless WSDOT authorizes it. The summary below covers RCW 47.38.020.',
  'kdot-rest_area-20261229': 'Kansas allows overnight camping for one night only at the roadside facilities KDOT maintains.'
};
// The limit each reviewed source states, in words, for the summary, the description and the hub table.
// Every number here must appear in that policy's own record (tests/rest-area-pages.test.js checks it).
// A limit is never a grant of overnight parking.
const STATED_LIMIT = {
  'txdot-safety-rest-area-20261030': {short: '24 hours', text: 'Texas law limits a stay to 24 hours.'},
  'mdt-rest-area-20261030': {short: '12 hours', text: ''},
  'itd-safety_rest_area-20261030': {short: '10 hours on interstates, 16 on other state highways', text: 'Idaho limits a stay to 10 consecutive hours at interstate rest areas and 16 on other state highways. Camping is prohibited.'},
  'ndot-rest_area-20261031r': {short: '18 hours in any 2-week period', text: 'Nevada limits parking, camping or occupancy to 18 hours in any 2-week period.'},
  'wsdot-safety_rest_area-20261031r': {short: '8 hours within 24 hours', text: 'Washington limits parking to 8 hours within a 24-hour period unless WSDOT authorizes more.'},
  'caltrans-safety_roadside_rest_area-20261229': {short: '8 hours in any 24-hour period', text: 'California limits a stay to 8 hours in any 24-hour period and prohibits camping.'},
  'kdot-rest_area-20261229': {short: '24 hours', text: 'Kansas allows overnight camping for one night only and prohibits parking for more than 24 hours.'}
};
// Where the location list is the only policy source, what KampTrail read on overnight stays and what it found. No entry
// states a rule as in force or treats silence as permission. `lead` opens the page and the description.
const FINDING = {
  MI: {
    title: 'Michigan rest areas and overnight parking', cell: 'Not stated',
    lead: 'Michigan’s own impact statement says there are no existing rules for its rest areas. A proposed 48-hour limit and camping ban are not in effect.',
    short: 'A state filing says there are no existing rules. A 48-hour limit is proposed, not in effect.',
    items: ['No source KampTrail read says that overnight parking or sleeping in a vehicle is allowed. The lack of a rule is not permission.']
  },
  IA: {
    title: '', cell: 'Not stated',
    lead: 'Iowa DOT’s rest area page gives no stay limit and no rule on overnight parking or camping.',
    short: 'Iowa DOT’s page gives no stay limit and no overnight rule. Check posted signs.',
    items: ['Iowa DOT’s rest area page does not state whether you may park overnight, sleep in a vehicle or camp, or how long you may stay.', 'That is not permission. Follow the posted signs, or ask Iowa DOT before you plan a night there.']
  },
  IN: {
    title: 'Indiana rest areas and overnight parking', cell: 'Not stated',
    lead: 'INDOT’s rest area page gives no statewide rule on overnight parking.',
    short: '',
    items: ['INDOT’s own page for a facility says whether it allows overnight parking. Those pages do not mention sleeping in a vehicle or camping.', 'INDOT’s main rest area page gives no statewide overnight rule and no stay limit.']
  }
};
const REVIEW_NOTE = {
  MI: 'MDOT has proposed statewide rules for roadside facilities, including a 48-hour maximum stay and a ban on camping. On December 29, 2026 MDOT’s page still described them as proposed. On December 31, 2026 the state’s rulemaking record listed the filing and effective dates as pending. KampTrail does not treat them as in effect. Sources: <a href="https://www.michigan.gov/mdot/travel/tourists/new-safety-rules-for-roadside-facilities" rel="noopener">MDOT, new safety rules for roadside facilities</a> and <a href="https://ars.apps.lara.state.mi.us/Transaction/RFRTransaction?TransactionID=1603" rel="noopener">Michigan rulemaking record 2025-30 TP</a>. The state’s own impact statement for the proposal says there are no existing rules, and that MDOT has had internal rules for many years: <a href="https://council.legislature.mi.gov/JCAR/File?path=/JCARFiles/2025+Documents+Received/Regulatory+Impact+Statements/RISForm_2025-30_TP.pdf" rel="noopener">regulatory impact statement 2025-30 TP</a>, read December 31, 2026.',
  IN: 'KampTrail read INDOT’s main rest area page as it stood on December 27, 2026. Source: <a href="https://www.in.gov/indot/resources/maps/welcome-centers-and-rest-areas/" rel="noopener">INDOT welcome centers and rest areas</a>. The facility pages that carry an overnight entry are linked in the table.',
  IA: 'KampTrail read the page again on December 31, 2026. Source: <a href="https://iowadot.gov/modes-travel/roads-highways/maintenance/rest-areas" rel="noopener">Iowa DOT rest areas</a>.'
};
// The day each note above was last checked against its sources.
const NOTE_READ = {MI: '2026-12-31', IA: '2026-12-31', IN: '2026-12-27', FL: '2026-12-29'};
// Florida's list covers Turnpike plazas only. State highway rest areas follow a different rule, so they get their own
// section. FDOT publishes those locations in an app and not as a list KampTrail can compile.
const STATE_SECTION = {
  FL: `<h2 id="interstate">Florida interstate rest areas follow a different rule</h2>
<p>The plazas on this page are on Florida’s Turnpike. Rest areas on interstates and other state highways are run by the Florida Department of Transportation (FDOT).</p>
<ul>
<li><strong>Three-hour limit.</strong> Rule 14-28.002 prohibits parking for more than three hours. FDOT says commercial drivers under hours-of-service rules may stay up to ten hours.</li>
<li><strong>No camping.</strong> The same rule says camping is prohibited.</li>
<li><strong>No RV hookups or dump stations.</strong> FDOT says its rest areas have neither.</li>
</ul>
<p>Sources: <a href="https://www.fdot.gov/docs/default-source/maintenance/cont/ra/Chapter1428002.pdf" rel="noopener">Florida Administrative Code 14-28.002</a>, read December 29, 2026, and <a href="https://www.fdot.gov/maintenance/restareaqa.shtm" rel="noopener">FDOT rest area questions and answers</a>, read December 28, 2026. KampTrail does not list these locations. Find them on <a href="https://www.fdot.gov/maintenance/rest-area-app/rest-facilities-list" rel="noopener">FDOT’s rest area list</a>.</p>
`
};
const LINKS = {CA: '<p>Heading to Lake Tahoe? See <a href="/hikes/south-lake-tahoe.html">South Lake Tahoe trailhead parking and RV limits</a>.</p>\n'};
// The newest of the location list, the rule sources, a facility's own page and the note above.
const modifiedOf = (code, policy, listSource, exceptions) => [listSource.retrieved_at, ...policy.sources.map(s => s.retrieved_at), ...[...exceptions.values()].flatMap(e => (e.sources || []).map(s => s.retrieved_at)), NOTE_READ[code]].filter(Boolean).map(dateOnly).sort().at(-1);
// What the location query leaves out (the `where` filters in scripts/fetch_official_rest_areas.py).
const LIST_SCOPE = {
  IN: 'The list covers sites INDOT marks as open. It leaves out temporarily closed sites, truck-only parking and Indiana Toll Road travel plazas.',
  MI: 'The list covers sites MDOT marks as open. It leaves out sites with any other status.',
  NV: 'The list covers sites Nevada DOT maintains and marks as open to traffic. It leaves out all others.'
};
// Link only to published directories. A neighboring state's rules never classify this state's records.
const BORDERS = {
  CA: ['NV'], NV: ['CA', 'ID'], ID: ['MT', 'NV', 'WA'], WA: ['ID'],
  MT: ['ID', 'SD'], SD: ['IA', 'MT'], IA: ['SD'],
  MI: ['IN', 'OH'], IN: ['MI', 'OH'], OH: ['IN', 'MI']
};
const dateOnly = iso => String(iso).slice(0, 10);

function ruleSentence(label, value, operator) {
  if (value === 'allowed') return `The sources explicitly allow ${label}.`;
  if (value === 'prohibited') return `The sources explicitly prohibit ${label}.`;
  return `The sources do not state whether ${label} is allowed.`;
}

function rulesList(policy, operator, hasEx) {
  const found = findingOf(policy);
  if (found) return found.items;
  if (notReviewed(policy)) return [`KampTrail has not reviewed ${operator}’s ${hasEx ? 'statewide ' : ''}rules on overnight parking, sleeping in a vehicle, camping or stay limits. Treat every one of them as unknown.`];
  const r = policy.rules;
  const items = [
    ruleSentence('overnight parking', r.overnight_parking, operator),
    ruleSentence('sleeping in a vehicle', r.sleeping_in_vehicle, operator),
    ruleSentence('camping', r.camping, operator)
  ];
  if (CAMPING_LINE[policy.id]) items[2] = CAMPING_LINE[policy.id];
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

function summaryRule(policy, operator, hasEx) {
  if (findingOf(policy)) return findingOf(policy).lead;
  if (notReviewed(policy)) return `KampTrail has not reviewed ${operator}’s ${hasEx ? 'statewide ' : ''}overnight rules.`;
  const r = policy.rules;
  if (r.overnight_parking === 'allowed') {
    const limit = policy.id === 'mdt-rest-area-20261030' ? ' MDT limits each vehicle to one parking space and 12 hours.' : '';
    return 'The sources explicitly allow overnight parking.' + limit;
  }
  if (r.overnight_parking === 'prohibited') return 'The sources explicitly prohibit overnight parking.';
  const limit = STATED_LIMIT[policy.id];
  if (limit?.text) return limit.text;
  if (r.camping === 'prohibited') return 'The sources prohibit camping and do not state whether overnight parking is allowed.';
  return 'The sources do not state whether overnight parking is allowed.';
}

function table(items, exceptions, caption, plainCell) {
  const body = items.map(s => {
    const ex = exceptions.get(s.id);
    const rule = ex ? (ex.rules.overnight_parking === 'prohibited' ? 'Prohibited, per its own page' : ex.rules.overnight_parking === 'allowed' ? 'Allowed, per its own page' : 'Not stated') : plainCell;
    const link = `/#spot=${s.lat.toFixed(5)},${s.lng.toFixed(5)}&amp;facility=${encodeURIComponent('rest:' + s.id)}`;
    const link2 = ex && ex.sources && ex.sources[0] ? ex.sources[0].url : s.source_url;
    const official = link2 ? ` · <a href="${esc(link2)}" rel="noopener">Official page</a>` : '';
    return `<tr><th scope="row">${esc(s.name)}</th><td>${esc(s.location || 'n/a')}${s.milepost ? ` (milepost ${esc(s.milepost)})` : ''}</td><td>${esc(cityText(s.near))}</td><td>${esc(rule)}</td><td><a href="${link}">Open on map</a>${official}</td></tr>`;
  }).join('\n');
  return `<div class="kt-table-wrap"><table class="kt-listings"><caption>${esc(caption)}</caption>
<thead><tr><th scope="col">Name</th><th scope="col">Location text from the source</th><th scope="col">Nearest city of 5,000+</th><th scope="col">Overnight parking</th><th scope="col">Links</th></tr></thead>
<tbody>
${body}
</tbody></table></div>`;
}

function statePage(code, name, policy, records, listSource, exceptions, version, freeExists, neighbors) {
  const slug = slugOf(name), url = `${SITE}/${DIR}/${slug}.html`;
  const operator = OPERATOR[policy.scope.operator] || policy.scope.operator.toUpperCase();
  const kind = KIND[policy.scope.facility_kind] || 'rest areas';
  const n = records.length;
  const listDate = longDate(listSource.retrieved_at), policyDate = longDate(policy.sources.map(s => s.retrieved_at).sort().at(-1));
  const exProhibited = records.filter(r => exceptions.has(r.id) && exceptions.get(r.id).rules.overnight_parking === 'prohibited').length;
  const limited = !notReviewed(policy) && policy.rules.overnight_parking === 'unknown' && STATED_LIMIT[policy.id]?.text;
  const exCount = records.filter(r => exceptions.has(r.id)).length;
  const found = findingOf(policy);
  let heading = `${name} rest areas and overnight parking rules`;
  let title = `${name} rest areas: overnight parking rules, ${fmt(n)} locations | KampTrail`;
  if (title.length > 70) title = `${name} rest areas: overnight rules, ${fmt(n)} locations | KampTrail`;
  let description = clip(limited ? `${STATED_LIMIT[policy.id].text} Map ${fmt(n)} ${kind}.` : `Map ${fmt(n)} ${name} ${kind}. ${summaryRule(policy, operator, exCount > 0)}`, 160);
  if (notReviewed(policy)) {
    heading = `${name} ${policy.scope.facility_kind === 'rest_area_or_welcome_center' ? kind : 'rest areas and map links'} (${fmt(n)} locations)`;
    if (found?.title) heading = `${found.title} (${fmt(n)} locations)`;
    title = `${heading} | KampTrail`;
    description = found
      ? clip(`Map ${fmt(n)} ${name} ${kind}. ${exProhibited ? `${operator} lists overnight parking as “No” at ${fmt(exProhibited)} of them. No statewide rule stated.` : found.short}`, 160)
      : exCount
      ? `Map ${fmt(n)} ${name} ${kind}. ${fmt(exCount)} have facility-specific overnight parking information. Statewide rules have not been reviewed.`
      : `Map ${fmt(n)} ${name} ${kind} from ${operator}. KampTrail has not reviewed overnight parking rules. Check posted signs before staying.`;
  } else if (policy.scope.facility_kind === 'turnpike_service_plaza') {
    heading = `${name} Turnpike service plazas and overnight parking`;
    title = `${heading} | KampTrail`;
    description = `Map ${fmt(n)} ${name} Turnpike service plazas. These overnight parking rules apply only to the listed plazas, not all ${name} rest areas.`;
  }
  const jsonld = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'CollectionPage', name: title, url, description, dateModified: modifiedOf(code, policy, listSource, exceptions), inLanguage: 'en-US', isPartOf: {'@type': 'WebSite', name: 'KampTrail', url: SITE + '/'}, about: {'@type': 'State', name}},
    breadcrumb([['KampTrail', SITE + '/'], ['Rest areas by state', `${SITE}/${DIR}/`], [name, url]])
  ]};
  const interpretation = notReviewed(policy) || limited ? '' : (INTERPRETATION[policy.id] || (INTERNAL.test(policy.interpretation) ? '' : policy.interpretation));
  const rules = rulesList(policy, operator, exCount > 0).map(t => `<li>${esc(t)}</li>`).join('\n');
  const conditions = (notReviewed(policy) ? [] : (policy.rules.conditions || []).filter(t => !INTERNAL.test(t))).map(t => `<li>${esc(t)}</li>`).join('\n');
  // An unreviewed state cites only its location list, so the date shown is the date that list was read.
  const sources = policy.sources.map(s => `<li><a href="${esc(s.url)}" rel="noopener">${esc(s.url.replace(/^https?:\/\//, '').split('/')[0])}</a>, retrieved ${esc(notReviewed(policy) ? listDate : longDate(s.retrieved_at))}</li>`).join('\n');
  const exSummary = exProhibited ? ` ${fmt(exProhibited)} of ${fmt(n)} facilities have their own page listing overnight parking as prohibited.` : '';
  const exNote = exCount ? `<p>${fmt(exCount)} of these ${fmt(n)} facilities have their own ${esc(operator)} page with an overnight parking entry. The table shows it for each.</p>` : '';
  let html = head({title, description, canonical: url, version, jsonld});
  html += `<p class="resource-eyebrow"><a href="/${DIR}/">Rest areas by state</a></p>
<h1>${esc(heading)}</h1>
<p class="kt-summary"><strong>${found && exProhibited ? `${esc(operator)} lists overnight parking as “No” at ${fmt(exProhibited)} of the ${fmt(n)} ${esc(name)} ${esc(kind)} here. ${esc(found.lead)}` : found ? `${esc(found.lead)} KampTrail lists ${fmt(n)} official ${esc(name)} ${esc(kind)} from ${esc(operator)}.` : limited ? `${esc(limited)} KampTrail lists ${fmt(n)} official ${esc(kind)} from ${esc(operator)}.` : `KampTrail lists ${fmt(n)} official ${esc(name)} ${esc(kind)} from ${esc(operator)}. ${esc(summaryRule(policy, operator, exCount > 0))}`}${found ? '' : exSummary}</strong>${limited && policy.rules.camping !== 'allowed' ? ' A stay limit is not the same as permission to sleep overnight.' : ''} Posted signs and officer directions override anything on this page.</p>
<p class="kt-asof">Location list compiled ${esc(listDate)}. ${notReviewed(policy) ? '' : `Rules read from the sources below, retrieved ${esc(policyDate)}.`}</p>
<nav aria-label="On this page" class="resource-jump"><a href="#rules">${notReviewed(policy) && !found ? 'Review coverage' : 'Overnight rules'}</a>${STATE_SECTION[code] ? '<a href="#interstate">Interstate rest areas</a>' : ''}<a href="#list">Locations (${fmt(n)})</a><a href="#method">Method</a></nav>
<h2 id="rules">${notReviewed(policy) && !found ? 'Overnight parking review coverage' : 'What the sources say about overnight stays'}</h2>
<ul>
${rules}
</ul>
${notReviewed(policy) && REVIEW_NOTE[code] ? `<p>${REVIEW_NOTE[code]}</p>\n` : ''}${conditions ? `<p>Conditions listed in the source record:</p>\n<ul>\n${conditions}\n</ul>\n` : ''}${interpretation ? `<p>${esc(interpretation)}</p>\n` : ''}<p>${notReviewed(policy) ? 'Location list source:' : 'Sources:'}</p>
<ul>
${sources}
</ul>
${STATE_SECTION[code] || ''}<h2 id="list">${esc(name)} ${esc(kind)}</h2>
${exNote}${table(records, exceptions, `${name} ${kind}, ${fmt(n)} locations`, notReviewed(policy) ? found?.cell || 'Not reviewed' : 'See rules above')}
<h2 id="method">How KampTrail compiled this page</h2>
<p><strong>Method.</strong> KampTrail read ${esc(operator)}’s official location list on ${esc(listDate)} and kept each point with its source label, direction text and coordinates. ${LIST_SCOPE[code] ? LIST_SCOPE[code] + ' ' : ''}${found ? `KampTrail read the pages named above for an overnight rule. Where they are silent, this page says so and does not guess.${exCount ? ' Facility-specific entries apply only to the named locations.' : ''}` : notReviewed(policy) ? `KampTrail did not review statewide overnight rules. ${exCount ? 'Facility-specific entries apply only to the named locations.' : 'Overnight parking remains unverified.'}` : `KampTrail read the rules from the sources listed above on ${esc(policyDate)}. A rule appears here only if a source states it. Where the sources are silent, this page says so and does not guess.`}</p>
<p><strong>Not verified.</strong> KampTrail has not checked current openings, closures, parking capacity, fees, or whether a posted sign differs from the web page. Nobody from KampTrail visited these locations. A stay limit is not permission to sleep overnight.</p>
<p>“Nearest city” is a straight-line distance to the closest city of 5,000 or more people, not a driving distance. City data: <a href="https://www.geonames.org/">GeoNames</a>, CC BY 4.0.</p>
<section aria-labelledby="next-steps" class="resource-note"><h2 id="next-steps">Plan the trip</h2>
<p>Save stops on the <a href="/#explore">KampTrail map</a>, then send the route to Google Maps in legs or export GPX. See <a href="/plan.html">how to plan a trip</a>.</p>
${bobGuide(name)}
${LINKS[code] || ''}${neighbors.length ? `<p>Crossing the state line? Check rest areas in ${neighbors.map(state => `<a href="/${DIR}/${slugOf(state)}.html">${esc(state)}</a>`).join(' · ')}.</p>` : ''}
<p><a href="/${DIR}/">Rest areas by state</a>${freeExists ? ` · <a href="/free-camping/${slug}.html">Free camping in ${esc(name)}</a>` : ''}</p></section>
` + foot;
  return fixNav(html);
}

function hubPage(rows, version, dateText) {
  const url = `${SITE}/${DIR}/`;
  const total = rows.reduce((n, r) => n + r.count, 0);
  const title = `Rest areas by state: ${fmt(total)} locations | KampTrail`;
  const description = clip(`${fmt(total)} official rest-area locations in ${rows.length} states, with stay limits and overnight parking rules where reviewed. Compiled ${dateText}.`, 160);
  const jsonld = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'CollectionPage', name: title, url, description, dateModified: rows.map(r => r.modified).sort().at(-1), inLanguage: 'en-US', isPartOf: {'@type': 'WebSite', name: 'KampTrail', url: SITE + '/'},
      mainEntity: {'@type': 'ItemList', numberOfItems: rows.length, itemListElement: rows.map((r, i) => ({'@type': 'ListItem', position: i + 1, name: r.operator === 'florida_turnpike' ? 'Florida Turnpike service plazas' : `${r.name} rest areas`, url: r.url}))}},
    breadcrumb([['KampTrail', SITE + '/'], ['Rest areas by state', url]])
  ]};
  const limits = rows.filter(r => ['CA', 'ID', 'NV', 'WA'].includes(r.code)).map(r => `<a href="/${DIR}/${r.slug}.html#rules">${esc(r.name)}</a>`);
  const word = (v, r) => r.reviewed === false ? 'Not reviewed' : v === 'allowed' ? 'Allowed' : v === 'prohibited' ? 'Prohibited' : 'Not stated';
  const body = rows.map(r => `<tr><th scope="row"><a href="/${DIR}/${r.slug}.html">${r.operator === 'florida_turnpike' ? 'Florida Turnpike service plazas' : esc(r.name)}</a></th><td>${fmt(r.count)}</td><td>${esc(OPERATOR[r.operator] || r.operator.toUpperCase())}</td><td>${r.mixed ? esc(r.mixed) : word(r.overnight, r)}</td><td>${r.policyId === 'wsdot-safety_rest_area-20261031r' ? 'Restricted unless WSDOT authorizes' : r.policyId === 'kdot-rest_area-20261229' ? 'One night only' : word(r.camping, r)}</td><td>${esc(r.reviewed === false ? 'Not reviewed' : STATED_LIMIT[r.policyId]?.short || 'Not stated')}</td></tr>`).join('\n');
  return fixNav(head({title, description, canonical: url, version, jsonld}) + `<p class="resource-eyebrow">KampTrail public beta</p>
<h1>Rest areas by state and overnight parking information</h1>
<p class="kt-summary"><strong>KampTrail lists ${fmt(total)} official rest-area locations in ${rows.length} states, with what each operator’s own pages say about overnight parking.</strong> Where a source is silent the table says “Not stated”.${rows.some(r => r.reviewed === false) ? ' Where KampTrail has not read the operator’s rules it says “Not reviewed”.' : ''}</p>
<p class="kt-asof">Location lists compiled ${esc(dateText)}.</p>
<div class="kt-table-wrap"><table class="kt-listings"><caption>Rest areas by state</caption>
<thead><tr><th scope="col">State</th><th scope="col">Locations</th><th scope="col">Operator</th><th scope="col">Overnight parking</th><th scope="col">Camping</th><th scope="col">Stay limit in the source</th></tr></thead>
<tbody>
${body}
</tbody></table></div>
<p>A time limit alone does not grant permission to park overnight or camp.${limits.length ? ` Check the limits and exceptions for ${limits.join(', ').replace(/, ([^,]*)$/, ' and $1')}.` : ''}</p>
<h2 id="method">How KampTrail compiled this list</h2>
<p><strong>Method.</strong> KampTrail compiled official location lists for ${rows.length} states. A rule appears only if the source states it. “Not stated” means the sources are silent. It does not mean allowed.</p>
<p><strong>Not verified.</strong> KampTrail has not checked current openings, closures, capacity or posted signs. KampTrail did not visit these locations. States without official location data are not listed.</p>
<section aria-labelledby="next-steps" class="resource-note"><h2 id="next-steps">Related lists</h2>
<p><a href="/free-camping/">Free camping by state</a> · <a href="/rv-dump-stations/">RV dump stations by state</a> · <a href="/#explore">KampTrail map</a></p></section>
` + foot);
}

function exMixed(exceptions, records) {
  const k = records.filter(r => exceptions.has(r.id) && exceptions.get(r.id).rules.overnight_parking === 'prohibited').length;
  return k ? `Prohibited at ${fmt(k)} of ${fmt(records.length)}, per each facility’s page` : '';
}

function build(options = {}) {
  const freeSlugs = options.freeSlugs || new Set();
  const version = readJson('package.json').version;
  const index = readJson('data/rest-areas/index.json');
  const policies = readJson('data/rest-areas/state-policies.json');
  const files = new Map(), rows = [];
  const byState = new Map(policies.policies.map(p => [p.scope.state, p]));
  const published = new Set(index.regions.map(r => r.region).filter(code => STATES[code] && byState.has(code)));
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
    files.set(`${DIR}/${slug}.html`, statePage(code, name, policy, records, data.source, exceptions, version, freeSlugs.has(slug), (BORDERS[code] || []).filter(c => published.has(c)).map(c => STATES[c])));
    rows.push({kind: 'rest', code, name, slug, count: records.length, url: `${SITE}/${DIR}/${slug}.html`, operator: policy.scope.operator, policyId: policy.id,
      overnight: policy.rules.overnight_parking, camping: policy.rules.camping, reviewed: !notReviewed(policy) || Boolean(findingOf(policy)), mixed: exMixed(exceptions, records), modified: modifiedOf(code, policy, data.source, exceptions), retrieved: dateOnly(data.source.retrieved_at)});
  }
  rows.sort((a, b) => a.name.localeCompare(b.name, 'en'));
  const dates = rows.map(r => r.retrieved).sort();
  const dateText = dates[0] === dates.at(-1) ? longDate(dates[0]) : `${longDate(dates[0])} to ${longDate(dates.at(-1))}`;
  files.set(`${DIR}/index.html`, hubPage(rows, version, dateText));
  return {files, rows};
}

if (require.main === module) {
  const out = process.argv[2];
  if (!out) { console.error('usage: build-rest-area-pages.js <outDir>'); process.exit(2); }
  const r = build();
  for (const [rel, html] of r.files) { fs.mkdirSync(path.dirname(path.join(out, rel)), {recursive: true}); fs.writeFileSync(path.join(out, rel), html); }
  console.log(`rest-area pages: ${r.rows.length} states, ${r.rows.reduce((n, x) => n + x.count, 0)} locations`);
}

module.exports = {build, DIR, STATED_LIMIT, FINDING};
