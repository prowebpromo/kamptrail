#!/usr/bin/env node
'use strict';

// Build crawlable state pages from the published search index.
// Inputs: data/campsites/search-index.json, data/campsites/index.json, Census state boundaries.
// No network, no geocoding, no inferred facts. A listing appears only with the status its own record carries.
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const {loadRecords, facts, isTemporary} = require('./listing-facts.js');
const {READ, RULES} = require('./state-camping-rules.js');

const root = path.resolve(__dirname, '..');
const SITE = 'https://kamptrail.com';
const MIN_LISTINGS = 8;

const STATES = {AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming'};
const slugOf = name => name.toLowerCase().replace(/ /g, '-');
const AMENITY = {toilet: 'Toilets', water: 'Water', dump: 'Dump station', shower: 'Showers'};
const TYPE = {established: 'Campground', dispersed: 'Dispersed area', lodging: 'Lodging', other: 'Other'};

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = n => n.toLocaleString('en-US');
const readJson = file => JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));

// ---- State assignment by point in polygon (Census BAS 2026 states) ----
function loadBoundaries() {
  const dir = path.join(root, 'data/reference/us-state-boundaries'), out = {};
  for (const code of Object.keys(STATES)) {
    const gz = path.join(dir, code + '.geojson.gz');
    const fc = JSON.parse(zlib.gunzipSync(fs.readFileSync(gz)).toString('utf8'));
    const polys = [];
    for (const f of fc.features) {
      const g = f.geometry;
      const list = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const rings of list) {
        let minX = 180, minY = 90, maxX = -180, maxY = -90;
        for (const [x, y] of rings[0]) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
        polys.push({rings, box: [minX, minY, maxX, maxY]});
      }
    }
    out[code] = polys;
  }
  return out;
}
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function inState(polys, x, y) {
  for (const p of polys) {
    const b = p.box;
    if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
    if (!inRing(x, y, p.rings[0])) continue;
    let hole = false;
    for (let k = 1; k < p.rings.length; k++) if (inRing(x, y, p.rings[k])) { hole = true; break; }
    if (!hole) return true;
  }
  return false;
}
function assignState(site, bounds) {
  const candidates = site.states.filter(s => bounds[s]);
  for (const s of candidates) if (inState(bounds[s], site.lng, site.lat)) return s;
  for (const s of Object.keys(bounds)) if (!candidates.includes(s) && inState(bounds[s], site.lng, site.lat)) return s;
  return null;
}

// ---- Nearest city of 5,000+ people (GeoNames cities5000, CC BY 4.0), straight-line ----
function loadPlaces() { return readJson('data/places-us.json').places.map(p => ({name: p.name, state: p.state, lat: p.lat, lng: p.lng})); }
function haversineMiles(lat1, lng1, lat2, lng2) {
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(a));
}
let PLACES = null;
function nearestPlace(site) {
  PLACES ||= loadPlaces();
  let best = null, bestD = Infinity;
  for (const p of PLACES) {
    if (Math.abs(p.lat - site.lat) > 3) continue;
    const d = haversineMiles(site.lat, site.lng, p.lat, p.lng);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best ? {name: best.name, state: best.state, miles: Math.round(bestD)} : null;
}
const usableName = name => (String(name).match(/[A-Za-z\u00C0-\u024F]/g) || []).length >= 3 && !/^(?:camp)?sites?\s*#?\s*\d+[a-z]?$/i.test(String(name).trim());

// ---- Page chrome ----
function longDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', {year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC'});
}
function head({title, description, canonical, version, jsonld, image = SITE + "/og.png"}) {
  for (const page of jsonld['@graph'] || [jsonld]) {
    if (page.isPartOf?.['@type'] === 'WebSite' && page.isPartOf.url === SITE + '/') page.isPartOf['@id'] = SITE + '/#website';
  }
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta content="width=device-width, initial-scale=1" name="viewport"/>
<title>${esc(title)}</title>
<meta content="${esc(description)}" name="description"/>
<link href="${canonical}" rel="canonical"/>
<link href="/favicon-32.png" rel="icon"/>
<link href="/legal.css" rel="stylesheet"/>
<link href="/resources.css?v=${version}" rel="stylesheet"/>
<link href="/state-pages.css?v=${version}" rel="stylesheet"/>
<meta name="robots" content="max-image-preview:large"/>
<meta content="website" property="og:type"/><meta content="KampTrail" property="og:site_name"/><meta content="${esc(title)}" property="og:title"/><meta content="${esc(description)}" property="og:description"/><meta content="${canonical}" property="og:url"/><meta content="${esc(image)}" property="og:image"/><meta content="summary_large_image" name="twitter:card"/><meta content="${esc(title)}" name="twitter:title"/><meta content="${esc(description)}" name="twitter:description"/><meta content="${esc(image)}" name="twitter:image"/>
<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>
</head>
<body>
<header><a href="/"><img alt="" src="/brand-mark.svg"/>KampTrail</a></header>
<nav aria-label="KampTrail pages" class="kt-site-nav"><a href="/#explore">Map</a><a href="/plan.html">Plan a trip</a><a href="/free-camping/" aria-current="page">Free camping</a><a href="/tools.html">Free tools</a><a href="/guides.html">Guides</a><a href="/about.html">About</a></nav>
<main>
`;
}
const foot = `</main>
<footer><a href="/#explore">Back to the map</a> · <a href="/free-camping/">Free camping by state</a> · <a href="/updates.html">What’s new</a> · <a href="/privacy.html">About &amp; Privacy</a> · <a href="/#feedback-panel">Report a correction</a> · <a href="/#kt-analytics-settings">Analytics choices</a></footer>
</body>
</html>
`;

function breadcrumb(items) {
  return {'@type': 'BreadcrumbList', itemListElement: items.map(([name, url], i) => ({'@type': 'ListItem', position: i + 1, name, item: url}))};
}

// Boondock or Bust publishes one overnight RV parking guide per state, all 50, at a fixed slug pattern.
const bobGuide = name => `<p>Stopping for the night on the way? Read the <a href="https://boondockorbust.com/resources/overnight-rv-parking-${slugOf(name)}/">${esc(name)} overnight RV parking guide</a> on Boondock or Bust, a separate website by the maker of KampTrail.</p>`;

function amenityText(m) {
  const list = (m.a || []).map(a => AMENITY[a]).filter(Boolean);
  return list.join(', ');
}
function elevationText(m) {
  const meters = m.e && typeof m.e.m === 'number' ? m.e.m : null;
  return meters === null ? 'n/a' : fmt(Math.round(meters * 3.28084)) + ' ft';
}
function nearText(site) {
  const n = nearestPlace(site);
  return n ? (n.miles < 1 ? `In or next to ${n.name}, ${n.state}` : `${fmt(n.miles)} mi from ${n.name}, ${n.state}`) : 'n/a';
}
// Caution labels read only the listing's own name. They never change its type, fee status or place in the list.
function nameCaution(name) {
  if (/\bscout (?:ranch|reservation)\b/i.test(name)) return '<br><small>Scout or group camp. Public access not confirmed.</small>';
  const dayUse = /\b(?:picnic (?:area|site)|day[ -]use|day camp)\b/i.test(name) && !/\bcamp(?:ground|site|ing)\b/i.test(name);
  if (/\bKOA\b|\bRV (?:park|resort)\b|\bmobile (?:home|estates)\b/i.test(name)) return '<br><small>The name suggests a commercial park. Call to confirm the fee.</small>';
  return dayUse ? '<br><small>The name suggests day use. Overnight camping not confirmed.</small>' : '';
}
function table(rows, caption) {
  const body = rows.map(s => `<tr><th scope="row">${esc(s.name)}${s.m.h ? '<br><small>Scout or group camp. Public access not confirmed.</small>' : nameCaution(s.name)}</th><td>${esc(TYPE[s.m.t] || 'Other')}</td><td>${esc(nearText(s))}</td><td>${esc(s.facts.manager?.name || 'Not stated')}</td><td>${[amenityText(s.m), ...s.facts.notes].filter(Boolean).map(esc).join('<br>') || 'None listed'}</td><td>${esc(elevationText(s.m))}</td><td><a href="/#site=${encodeURIComponent(s.id)}">Open on map</a></td></tr>`).join('\n');
  return `<div class="kt-table-wrap"><table class="kt-listings"><caption>${esc(caption)}</caption>
<thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Nearest city of 5,000+</th><th scope="col">Managed by</th><th scope="col">Details in the source record</th><th scope="col">Elevation</th><th scope="col">Map</th></tr></thead>
<tbody>
${body}
</tbody></table></div>`;
}

// The general BLM and Forest Service lines appear only where the page lists land they manage.
function rulesBlock(name, rules, groups) {
  const own = rules.length ? `<p>${esc(name)} rules below were read on the agency’s own page on ${esc(longDate(READ))}. They can change, and a local closure or fire order comes first.</p>
<ul>
${rules.map(r => `<li><strong>${esc(r.land)}.</strong> ${esc(r.text)} Source: <a href="${esc(r.url)}">${esc(r.source)}</a>.</li>`).join('\n')}
</ul>
` : '';
  const general = [];
  if (groups.has('BLM')) general.push('<li>BLM says dispersed camping is generally limited to 14 days within any 28-day period, and limits vary by state and field office. Source: <a href="https://www.blm.gov/camping">BLM camping</a>.</li>');
  if (groups.has('Forest Service')) general.push('<li>Each national forest sets its own stay limits. Check that forest’s current orders and its Motor Vehicle Use Map. Source: <a href="https://www.fs.usda.gov/visit/know-before-you-go">Forest Service know before you go</a>.</li>');
  return `<h2 id="stay-limits">${rules.length ? `Camping rules in ${esc(name)}` : 'Stay limits and who manages the land'}</h2>
${own}${general.length ? `<ul>\n${general.join('\n')}\n</ul>\n` : ''}<p>A public-land boundary on a map does not establish permission to camp. On the <a href="/#explore">KampTrail map</a>, long-press or right-click a point to look up who manages the land there.</p>
`;
}

// Who manages the listed places, what the records say about RVs, permits and stay limits. Counts only what a record states.
function recordSummary(name, sites) {
  const n = sites.length, by = new Map(), named = new Map();
  for (const s of sites) {
    const m = s.facts.manager;
    if (!m) continue;
    const key = m.group === 'other' ? m.name : m.group;
    by.set(key, (by.get(key) || 0) + 1);
    if (m.group !== 'other' && m.name !== m.group) { if (!named.has(key)) named.set(key, new Map()); named.get(key).set(m.name, (named.get(key).get(m.name) || 0) + 1); }
  }
  const order = map => [...map].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en'));
  const known = [...by.values()].reduce((a, b) => a + b, 0), top = order(by), shown = top.slice(0, 8), rest = top.slice(8).reduce((a, r) => a + r[1], 0);
  const items = shown.map(([key, count]) => {
    const parts = order(named.get(key) || new Map());
    return `<li>${esc(key)}: ${fmt(count)}${parts.length ? `. Named units: ${parts.slice(0, 6).map(([unit, c]) => `${esc(unit)} (${fmt(c)})`).join(', ')}${parts.length > 6 ? ` and ${fmt(parts.length - 6)} more` : ''}` : ''}</li>`;
  });
  if (rest) items.push(`<li>Other named managers: ${fmt(rest)}</li>`);
  if (n > known) items.push(`<li>No manager in the record: ${fmt(n - known)}</li>`);
  const count = test => sites.filter(test).length, list = (test, max = 6) => { const hit = sites.filter(test).map(s => s.name); return hit.slice(0, max).map(esc).join(', ') + (hit.length > max ? ` and ${fmt(hit.length - max)} more` : ''); };
  const no = count(s => s.facts.rv === 'no'), yes = count(s => s.facts.rv === 'yes'), permit = count(s => s.facts.permit), day = count(s => s.facts.dayUse), limits = count(s => s.facts.limit);
  const lines = [];
  if (no || yes) lines.push(`RVs: ${no ? fmt(no) : 'none of the'} ${no === 1 ? 'record says' : 'records say'} no and ${yes ? fmt(yes) : 'none'} ${yes === 1 ? 'says' : 'say'} yes. The other ${fmt(n - no - yes)} do not say.${yes ? ` The records that say yes: ${list(s => s.facts.rv === 'yes')}.` : ''}`);
  if (permit) lines.push(`Permit: ${fmt(permit)} ${permit === 1 ? 'record says it needs one' : 'records say they need one'}: ${list(s => s.facts.permit)}.`);
  if (limits) lines.push(`Stay limit: ${fmt(limits)} ${limits === 1 ? 'record gives' : 'records give'} one. Short ones are shown in the list.`);
  if (day) lines.push(`Day use: ${fmt(day)} ${day === 1 ? 'record is' : 'records are'} listed as day use by the source: ${list(s => s.facts.dayUse)}.`);
  return `<h2 id="who-manages">Who manages these ${fmt(n)} places</h2>
<ul>
${items.join('\n')}
</ul>
${lines.length ? `<h2 id="rv-access">RVs, permits and limits in the records</h2>
<ul>
${lines.map(l => `<li>${l}</li>`).join('\n')}
</ul>
` : ''}`;
}

function methodBlock(state, dataDate, counts) {
  return `<h2 id="how-we-count">How KampTrail counts free campsites</h2>
<p><strong>Method.</strong> KampTrail sorted the ${fmt(counts.all)} ${esc(state)} listings in its index, published ${esc(dataDate)}, by the fee status each listing’s own record carries. Records come from Recreation.gov, the Forest Service, BLM and OpenStreetMap. Fee wording from a different map element never classifies a listing. A record that says nothing about a fee is not counted as free. <a href="/free-camping/#how-we-count">Read the full method</a>.</p>
${counts.temporary ? `<p>This page leaves out ${fmt(counts.temporary)} ${counts.temporary === 1 ? 'record that carries' : 'records that carry'} an end date in OpenStreetMap, such as temporary event camps.</p>
` : ''}<p>Nobody from KampTrail visited each site. “Nearest city” is a straight-line distance to a city of 5,000 or more people. City data: <a href="https://www.geonames.org/">GeoNames</a>, CC BY 4.0. Campsite data includes OpenStreetMap contributors (ODbL).</p>
`;
}

function statePage(code, name, groups, counts, version, dataDate, isoDate, services = []) {
  const all = [...groups.free, ...groups.conditional, ...groups.dispersedOther];
  const agencies = new Set(all.map(s => s.facts.manager?.group));
  const slug = slugOf(name), url = `${SITE}/free-camping/${slug}.html`;
  const total = groups.free.length;
  const none = total === 0, areas = groups.dispersedOther.length;
  const heading = none ? `Dispersed camping in ${name}` : `Free camping in ${name}`;
  const title = none ? `${heading}: ${fmt(areas)} areas, fee not stated | KampTrail` : `Free camping in ${name}: ${fmt(total)} no-fee sites | KampTrail`;
  const description = none ? `${fmt(areas)} dispersed camping areas in ${name} with no fee stated in their source records. KampTrail has no ${name} campsite confirmed as free. Compiled ${dataDate}.` : `${fmt(total)} ${name} campsites show no fee in their source records${groups.dispersedOther.length ? `, plus ${fmt(groups.dispersedOther.length)} dispersed ${groups.dispersedOther.length === 1 ? 'area' : 'areas'} with no fee stated` : ''}. Compiled ${dataDate}.`;
  const freeDispersed = groups.free.filter(s => s.m.t === 'dispersed').length;
  const withToilet = groups.free.filter(s => (s.m.a || []).includes('toilet')).length;
  const withWater = groups.free.filter(s => (s.m.a || []).includes('water')).length;
  const jsonld = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'CollectionPage', name: title, url, description, dateModified: isoDate, inLanguage: 'en-US', isPartOf: {'@type': 'WebSite', name: 'KampTrail', url: SITE + '/'}, about: {'@type': 'State', name}},
    breadcrumb([['KampTrail', SITE + '/'], ['Free camping by state', SITE + '/free-camping/'], [name, url]])
  ]};
  let html = head({title, description, canonical: url, version, jsonld});
  html += `<p class="resource-eyebrow"><a href="/free-camping/">Free camping by state</a></p>
<h1>${esc(heading)}</h1>
<p class="kt-summary"><strong>${none ? `No ${esc(name)} campsite in KampTrail’s data has a source record that shows no fee.` : `KampTrail’s ${esc(name)} data lists ${fmt(total)} campsites whose own source record shows no fee, ${freeDispersed ? fmt(freeDispersed) : 'none'} of them dispersed areas.`}</strong>${groups.conditional.length || groups.dispersedOther.length ? (none ? ' It lists ' : ' It also lists ') + [groups.conditional.length ? fmt(groups.conditional.length) + ' with a conditional fee' : '', groups.dispersedOther.length ? fmt(groups.dispersedOther.length) + (groups.dispersedOther.length === 1 ? ' dispersed area' : ' dispersed areas') + ' with no fee stated' : ''].filter(Boolean).join(' and ') + '.' : ''} Data compiled ${esc(dataDate)}. Confirm fees, closures and rules with the managing agency before you go.</p>
<p class="kt-asof">Data as of ${esc(dataDate)}. Free status comes from each listing’s source record.</p>
<nav aria-label="On this page" class="resource-jump">${none ? '' : `<a href="#free">Free (${fmt(total)})</a>`}${groups.conditional.length ? `<a href="#conditional">Conditional (${fmt(groups.conditional.length)})</a>` : ''}${groups.dispersedOther.length ? `<a href="#dispersed">Dispersed, fee not stated (${fmt(groups.dispersedOther.length)})</a>` : ''}<a href="#who-manages">Who manages them</a><a href="#stay-limits">Rules</a><a href="#how-we-count">Method</a></nav>
${recordSummary(name, all)}`;
  if (!none) html += `<h2 id="free">Campsites and areas with no fee in the source record</h2>
<p>Of these ${fmt(total)} listings, ${withToilet ? fmt(withToilet) : 'none'} ${withToilet === 1 ? 'lists' : 'list'} a toilet and ${withWater ? fmt(withWater) : 'none'} ${withWater === 1 ? 'lists' : 'list'} water in their source records. An amenity missing from a record is not proof the site lacks it.</p>
${table(groups.free, `Free camping in ${name}, ${fmt(total)} listings`)}
`;
  if (groups.conditional.length) html += `<h2 id="conditional">Fee depends on conditions</h2>
<p>These records show no fee in some cases and a fee in others. Read the source details on the map before you plan around them.</p>
${table(groups.conditional, `Conditional fee listings in ${name}`)}
`;
  if (groups.dispersedOther.length) html += `<h2 id="dispersed">Dispersed areas where the fee is not stated</h2>
<p>These dispersed camping records do not state a fee either way. KampTrail does not count them as free. Check the managing agency before you go.</p>
${table(groups.dispersedOther, `Dispersed areas in ${name} with no fee stated`)}
`;
  html += rulesBlock(name, RULES[code] || [], agencies) + methodBlock(name, dataDate, counts);
  html += `<section aria-labelledby="next-steps" class="resource-note"><h2 id="next-steps">Plan the trip</h2>
<p>Save stops on the <a href="/#explore">KampTrail map</a>, then send the route to Google Maps in legs or export GPX. See <a href="/plan.html">how to plan a trip</a> or read the <a href="/guides.html">camping guides</a>.</p>
${services.length ? '<p>Also in ' + esc(name) + ': ' + services.map(r => `<a href="${r.url}">${r.kind === 'dump' ? 'RV dump stations' : r.kind === 'rest' ? 'Rest area locations' : 'RV water fill points'} (${fmt(r.places ?? r.count)})</a>`).join(' · ') + '</p>' : ''}
${bobGuide(name)}
<p><a href="/free-camping/">Free camping in other states</a></p></section>
`;
  html += foot;
  return html;
}

function hubPage(rows, version, dataDate, isoDate, totals) {
  const url = SITE + '/free-camping/';
  const title = `Free camping by state: ${fmt(totals.free)} mapped free campsites | KampTrail`;
  const description = `Browse ${fmt(totals.free)} campsites that show no fee in their source records across ${rows.length} states. Free status comes from agency and map records. Compiled ${dataDate}.`;
  const jsonld = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'CollectionPage', name: title, url, description, dateModified: isoDate, inLanguage: 'en-US', isPartOf: {'@type': 'WebSite', name: 'KampTrail', url: SITE + '/'},
      mainEntity: {'@type': 'ItemList', numberOfItems: rows.length, itemListElement: rows.map((r, i) => ({'@type': 'ListItem', position: i + 1, name: `${r.free ? 'Free' : 'Dispersed'} camping in ${r.name}`, url: `${SITE}/free-camping/${slugOf(r.name)}.html`}))}},
    breadcrumb([['KampTrail', SITE + '/'], ['Free camping by state', url]])
  ]};
  const body = rows.map(r => `<tr><th scope="row"><a href="/free-camping/${slugOf(r.name)}.html">${esc(r.name)}</a></th><td>${fmt(r.free)}</td><td>${fmt(r.dispersedFree)}</td><td>${fmt(r.conditional)}</td><td>${fmt(r.dispersedOther)}</td></tr>`).join('\n');
  return head({title, description, canonical: url, version, jsonld}) + `<p class="resource-eyebrow">KampTrail public beta</p>
<h1>Free camping by state</h1>
<p class="kt-summary"><strong>KampTrail’s published data lists ${fmt(totals.free)} campsites whose own source record shows no fee, across ${rows.length} states.</strong> Pick a state to see each listing with its listed amenities and elevation. Data compiled ${esc(dataDate)}.</p>
<p class="kt-asof">Data as of ${esc(dataDate)}. A listing counts as free only when its own record says so.</p>
<div class="kt-table-wrap"><table class="kt-listings"><caption>Free camping listings by state</caption>
<thead><tr><th scope="col">State</th><th scope="col">Free listings</th><th scope="col">Of those, dispersed</th><th scope="col">Conditional fee</th><th scope="col">Dispersed, fee not stated</th></tr></thead>
<tbody>
${body}
</tbody></table></div>
<p>States with fewer than ${MIN_LISTINGS} qualifying listings have no page yet. Their listings are still on the <a href="/#explore">map</a>.</p>
${rulesBlock('', [], new Set(['BLM', 'Forest Service']))}
<h2 id="how-we-count">How KampTrail counts free campsites</h2>
<p><strong>Method.</strong> KampTrail compiled these records from Recreation.gov facility data, Forest Service and BLM recreation data, and OpenStreetMap, then published the combined list on ${esc(dataDate)}. Each listing was assigned to one state by its coordinates against Census Bureau state boundaries, then sorted by the fee status its own record carries: free, conditional, or not stated. A record with no fee statement is never counted as free. A record that carries an end date in OpenStreetMap, such as a temporary event camp, is left off these pages. Records whose names have fewer than three letters, such as “#1”, stay on the map only. The managing agency, stay limit, season and RV details come from each listing’s own record. Nobody from KampTrail visited each site.</p>
` + foot;
}

function build(options = {}) {
  const services = options.services || [];
  const version = readJson('package.json').version;
  const index = readJson('data/campsites/search-index.json');
  const meta = readJson('data/campsites/index.json');
  const isoDate = String(meta.generated).slice(0, 10), dataDate = longDate(isoDate);
  const bounds = loadBoundaries();
  const records = loadRecords(), per = {}, temporary = {};
  let unassigned = 0;
  for (const entry of index.sites) {
    const site = {...entry, facts: facts(records.get(entry.id))};
    const code = assignState(site, bounds);
    if (!code) { unassigned++; continue; }
    if (isTemporary(records.get(site.id))) { if (usableName(site.name) && ['free', 'conditional'].includes(site.m.f)) temporary[code] = (temporary[code] || 0) + 1; continue; }
    (per[code] ||= []).push(site);
  }
  const byName = (a, b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en');
  const out = new Map(), rows = [];
  for (const code of Object.keys(STATES).sort((a, b) => STATES[a].localeCompare(STATES[b]))) {
    const allSites = per[code] || [];
    const sites = allSites.filter(s => usableName(s.name));
    const groups = {
      free: sites.filter(s => s.m.f === 'free').sort(byName),
      conditional: sites.filter(s => s.m.f === 'conditional').sort(byName),
      dispersedOther: sites.filter(s => s.m.t === 'dispersed' && s.m.f === 'unknown').sort(byName)
    };
    const qualifying = groups.free.length + groups.conditional.length + groups.dispersedOther.length;
    if (qualifying < MIN_LISTINGS) continue;
    const name = STATES[code];
    rows.push({code, name, free: groups.free.length, dispersedFree: groups.free.filter(s => s.m.t === 'dispersed').length, conditional: groups.conditional.length, dispersedOther: groups.dispersedOther.length});
    out.set(`free-camping/${slugOf(name)}.html`, statePage(code, name, groups, {all: allSites.length, temporary: temporary[code] || 0}, version, dataDate, isoDate, services.filter(r => r.code === code)));
  }
  // Published neighbors only. Keep fee classifications and state ownership separate.
  const borders = 'AZ-CA AZ-NV AZ-UT AZ-NM AR-LA AR-MO AR-TN AR-OK AR-TX CA-OR CA-NV CO-WY CO-UT CO-NM CO-OK FL-GA GA-SC GA-NC GA-TN ID-WA ID-OR ID-MT ID-WY ID-UT ID-NV IA-MN IA-WI IA-IL IA-MO IA-SD IL-MO IL-WI LA-TX ME-NH MA-NH MA-NY MD-PA MD-VA MD-WV MI-OH MI-WI MN-ND MN-SD MN-WI MO-TN MO-OK MT-ND MT-SD MT-WY NC-SC NC-TN NC-VA ND-SD NM-OK NM-TX NV-OR NV-UT NY-PA OH-PA OH-WV OK-TX OR-WA PA-WV SD-WY TN-VA UT-WY VA-WV'.split(' ').map(pair => pair.split('-'));
  for (const row of rows) {
    const related = rows.filter(other => other !== row && borders.some(pair => pair.includes(row.code) && pair.includes(other.code)));
    if (!related.length) continue;
    const file = 'free-camping/' + slugOf(row.name) + '.html';
    const links = related.map(other => '<a href="/free-camping/' + slugOf(other.name) + '.html">' + esc(other.name) + '</a>');
    out.set(file, out.get(file).replace('<p><a href="/free-camping/">Free camping in other states', '<p>Compare free camping in neighboring states: ' + links.join(' · ') + '</p>\n<p><a href="/free-camping/">Free camping in other states'));
  }
  const totals = {free: rows.reduce((n, r) => n + r.free, 0)};
  out.set('free-camping/index.html', hubPage(rows, version, dataDate, isoDate, totals));
  return {files: out, rows, unassigned, isoDate, totals};
}

function sitemap(rows, extraUrls = []) {
  const base = ['', 'how-to.html', 'guides.html', 'tools.html', 'updates.html', 'safety.html', 'privacy.html', 'terms.html', 'plan.html', 'about.html'];
  const urls = base.map(p => SITE + '/' + p);
  urls.push(SITE + '/free-camping/');
  for (const r of rows) urls.push(`${SITE}/free-camping/${slugOf(r.name)}.html`);
  urls.push(...extraUrls);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` + urls.map(u => `<url><loc>${u}</loc></url>`).join('\n') + `\n</urlset>\n`;
}

if (require.main === module) {
  // Preview: node scripts/build-state-pages.js <outDir>. The release build calls build() and sitemap() directly.
  const outDir = process.argv[2];
  if (!outDir) { console.error('Usage: node scripts/build-state-pages.js <outDir>'); process.exit(2); }
  const {files, rows, unassigned, totals} = build();
  for (const [rel, html] of files) { fs.mkdirSync(path.dirname(path.join(outDir, rel)), {recursive: true}); fs.writeFileSync(path.join(outDir, rel), html); }
  fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemap(rows));
  console.log(`state pages: ${rows.length}, free listings: ${totals.free}, unassigned listings: ${unassigned}`);
}
module.exports = {build, sitemap, STATES, slugOf, MIN_LISTINGS, helpers: {bobGuide, esc, fmt, longDate, head, foot, breadcrumb, loadBoundaries, assignState, nearestPlace, usableName, readJson, root, SITE}};
