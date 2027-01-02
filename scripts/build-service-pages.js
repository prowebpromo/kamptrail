#!/usr/bin/env node
'use strict';

// Build crawlable state pages for RV dump stations and water fill points.
// Inputs: data/services/services.json (v1 compatibility projection), data/services/index.json (source dates),
// Census state boundaries, GeoNames cities5000. No network, no geocoding, no inferred facts.
// Keep dated reviews and source restrictions separate from current status.
const fs = require('node:fs');
const path = require('node:path');
const base = require('./build-state-pages.js');

const {bobGuide, esc, fmt, longDate, head, foot, breadcrumb, loadBoundaries, assignState, nearestPlace, readJson, root, SITE} = base.helpers;
const {STATES, slugOf} = base;
const {validateReviews} = require('../services.js');
const FINDER = 'https://boondockorbust.com/rv-water-dump-station-finder/';
const MIN_ITEMS = 15;
const MIN_NAMED = 8;

const KINDS = {
  dump: {
    code: 'd', dir: 'rv-dump-stations',
    plural: 'dump stations', singular: 'dump station', unnamed: 'Unnamed dump station',
    heading: 'RV dump stations', hubName: 'RV dump stations by state',
    tagged: 'tagged as a sanitary dump station',
    other: 'water'
  },
  water: {
    code: 'w', dir: 'rv-water-fill',
    plural: 'water fill points', singular: 'water fill point', unnamed: 'Unnamed water fill point',
    heading: 'RV water fill points', hubName: 'RV water fill points',
    tagged: 'tagged as a water point',
    other: 'dump'
  }
};

// A water list is for filling an RV tank. A stock or wildlife tank, a wetland, water tagged as not for drinking and a private or
// closed point are left out before anything is counted. The map still shows them with their own source tags.
const {STOCK_TANK, WETLANDS} = require('../services.js');
const WETLANDS_READ = '2026-12-29'; // the day the study's coordinates were read
// A name that says creek, river or spring, or a race or bike stop, is not evidence of a tap an RV can reach. Two Michigan
// pins carry the names of ice climbs at Pictured Rocks. All stay on the map with their source tags.
const NATURAL = /\b(?:creek|river|spring)\)?$/i, EVENT = /\b(?:triathlon|for bikes)\b/i;
const ICE_CLIMBS = new Set(['osm:node:8356528518', 'osm:node:8356528717']);
const notFillable = s => WETLANDS.has(s.id) || ICE_CLIMBS.has(s.id) || NATURAL.test(s.name) || EVENT.test(s.name) || STOCK_TANK.test(s.name) || s.drinking === 'no' || ['private', 'no'].includes(s.access);
// `freeSlugs` may map each camping page to its free count. A page with none is a dispersed camping page.
// A one or two character name is a bay or lane number, such as “4F”, so the pin counts as unnamed.
const campingLink = (freeSlugs, slug, name) => `<a href="/free-camping/${slug}.html">${freeSlugs.get?.(slug) === 0 ? 'Dispersed' : 'Free'} camping in ${esc(name)}</a>`;
const usableName = name => { const text = String(name || '').trim(); return text.length < 3 ? '' : text; };
// “Water” or “Dump Station” is a name in the source and tells you nothing about where you are, so the row shows a landmark instead.
const GENERIC = /^(?:(?:potable|drinking) water|water|(?:rv )?(?:sanitary )?(?:dump|sanitary)(?: station)?|sanidump)$/i;

const NOT_VERIFIED = {
  dump: 'open hours, fees, whether RVs fit, or whether the site is open to non-customers',
  water: 'open hours, fees, whether RVs fit, whether the site is open to non-customers, or whether the water is drinkable'
};
const notVerified = kind => NOT_VERIFIED[kind === KINDS.water ? 'water' : 'dump'];

// OpenStreetMap often holds several pins for one campground or plaza. Count pins that sit within 100 meters
// of each other as one place, for the page totals only. No pin is merged, moved or removed.
const PLACE_METERS = 100;
const rad = Math.PI / 180;
function meters(a, b) {
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h));
}
// A chain of nearby points must not group two facilities farther apart than the
// stated threshold. Different names (including road directions) stay distinct.
// Sort before clustering so a shuffled feed cannot change the count.
function placeKeys(items) {
  const keys = [], groups = [];
  const sorted = items.map((s, i) => ({s, i, label: s.name || s.review?.name || ''}))
    .sort((a, b) => a.s.lat - b.s.lat || a.s.lng - b.s.lng || a.label.localeCompare(b.label, 'en'));
  for (const {s, i, label} of sorted) {
    let group = groups.find(g => (!g.label || !label || g.label === label) && s.lat - g.first.lat < 0.002 &&
      g.points.every(p => meters(p, s) <= PLACE_METERS));
    if (!group) {
      group = {label, first: s, key: i, points: []};
      groups.push(group);
    }
    if (label) group.label = label;
    group.points.push(s);
    keys[i] = group.key;
  }
  return keys;
}
const countPlaces = items => new Set(placeKeys(items)).size;

// An unnamed pin gets the closest named campground in KampTrail's own index, with the distance. It is a
// landmark, not an owner: the row never says the campground runs the station or lets visitors use it.
const LANDMARK_METERS = 250;
let landmarkGrid = null;
function landmark(s) {
  if (!landmarkGrid) {
    landmarkGrid = new Map();
    for (const c of readJson('data/campsites/search-index.json').sites) {
      if (c.m?.t !== 'established' || !c.name || /^(?:unnamed|(?:camp)?sites? #?\d+|campground|campsite|rv park)\b\s*$/i.test(c.name)) continue;
      const key = `${Math.floor(c.lat * 100)},${Math.floor(c.lng * 100)}`;
      if (!landmarkGrid.has(key)) landmarkGrid.set(key, []);
      landmarkGrid.get(key).push(c);
    }
  }
  let best = null;
  const y = Math.floor(s.lat * 100), x = Math.floor(s.lng * 100);
  for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (const c of landmarkGrid.get(`${y + i},${x + j}`) || []) {
    const d = meters(s, c);
    if (d <= LANDMARK_METERS && (!best || d < best.d || d === best.d && c.id < best.c.id)) best = {c, d};
  }
  return best && {name: best.c.name, feet: Math.max(50, Math.round(best.d * 3.28084 / 50) * 50)};
}
const isPlain = s => !s.name && !s.review && !s.beside && !restrictions(s) && Boolean(s.id);
// Plain unnamed pins at one place share a row. Every pin keeps its own map link.
function tableRows(items) {
  const keys = placeKeys(items), groups = new Map(), rows = [];
  items.forEach((s, i) => {
    if (!isPlain(s)) { rows.push([s]); return; }
    const own = groups.get(keys[i]);
    if (own) own.push(s); else { const row = [s]; groups.set(keys[i], row); rows.push(row); }
  });
  return rows;
}
function pinNote(kind, n, places, unnamed) {
  const notes = [];
  if (places < n) notes.push(`These ${fmt(n)} map pins mark about ${fmt(places)} separate places. Pins within 100 meters of each other can count as one place unless their names differ here, because OpenStreetMap often has several pins at one campground or plaza. Unnamed pins with no individual warnings or reviews can share a row, and each keeps its own map link.`);
  if (unnamed) notes.push(`${fmt(unnamed)} of the ${fmt(n)} pins ${unnamed === 1 ? 'has' : 'have'} no name in the source, or only a general one such as “${kind === KINDS.water ? 'Water' : 'Dump Station'}”. Where a campground in KampTrail’s data is within ${fmt(Math.round(LANDMARK_METERS * 3.28084 / 10) * 10)} feet, the row names it as a landmark. That does not mean the campground runs the ${kind.singular} or lets visitors use it.`);
  return notes.length ? `<p>${notes.join(' ')}</p>\n` : '';
}

const dateOnly = iso => String(iso).slice(0, 10);

function stateSource(index, code) {
  const geo = index.coverage.filter(c => c.kind === 'geofabrik' && c.retrieved_at);
  const own = geo.find(c => c.region === code);
  if (own) return {retrieved: dateOnly(own.retrieved_at), extract: own.extract_timestamp ? dateOnly(own.extract_timestamp) : null};
  const latest = geo.map(c => dateOnly(c.retrieved_at)).sort().at(-1);
  return {retrieved: latest, extract: null};
}

function cityText(n) {
  if (!n) return 'n/a';
  return n.miles < 1 ? `In or next to ${n.name}, ${n.state}` : `${n.name}, ${n.state} (${fmt(n.miles)} mi)`;
}

// Reviewed facts for the exact station, in plain words. An unreviewed row says so and claims nothing.
function reviewText(r, beside) {
  if (!r) return beside ? `Not reviewed. Another about ${beside.feet} ft away: ${reviewText(beside.review).replace(/^./, c => c.toLowerCase())}` : 'Not reviewed';
  const closed = {seasonal: 'Closed for the season', temporary: 'Temporarily closed', permanent: 'Permanently closed'};
  const open = {public: 'Public access', campers_only: 'Registered campers only', restricted: 'Permission or restrictions', unknown: 'Access not confirmed'};
  return `${r.status === 'closed' ? closed[r.closure_type] || 'Marked not available' : open[r.access]}, ${longDate(r.reviewed)}`;
}

function caution(kind) {
  return kind === KINDS.water
    ? '<p class="kt-summary"><strong>Water quality and public access are unverified.</strong> Ask the operator before filling your tank or using the water for drinking or cooking.</p>'
    : '';
}

// Preserve restrictive evidence from this exact OSM element, even if the review differs.
function restrictions(s) {
  const limits = [];
  if (s.access && !['yes', 'permissive', 'unknown'].includes(s.access)) {
    limits.push('Access: ' + s.access);
  }
  if (s.drinking === 'no') limits.push('Not for drinking');
  if (s.drinking === 'boil') limits.push('Boil warning');
  return limits.length ? `<br><strong>OpenStreetMap · ${esc(limits.join(' · '))}</strong>` : '';
}

// A nearby closure remains a warning, never a source for this row.
function evidence(review) {
  if (!review) return '';
  const note = review.notes ? `<p>${esc(review.notes)}</p>` : '<br>';
  const source = review.source_url
    ? `<a href="${esc(review.source_url)}" rel="noopener noreferrer">Source checked</a>`
    : 'No source link supplied. Confirm access with the operator.';
  return `<details><summary>Review details</summary>Boondock or Bust · ${esc(longDate(review.reviewed))}${note}${source}</details>`;
}

const linkOf = (kind, s) => `/#spot=${s.lat.toFixed(5)},${s.lng.toFixed(5)}${s.id ? '&amp;facility=' + encodeURIComponent(kind.code + ':' + s.id) : ''}`;
function table(kind, items, caption) {
  const reviewed = kind === KINDS.dump;
  const body = tableRows(items).map(group => {
    const s = group[0], label = s.name || s.review?.name;
    const by = label ? null : group.map(landmark).filter(Boolean).sort((a, b) => a.feet - b.feet || a.name.localeCompare(b.name, 'en'))[0];
    const name = (label ? esc(label) : kind.unnamed) + (group.length > 1 ? `, ${fmt(group.length)} pins` : '') + (by ? `<br><small>About ${fmt(by.feet)} ft from ${esc(by.name)}</small>` : '');
    const link = linkOf(kind, s);
    const more = group.length > 1 ? `<br><small>Nearby pins: ${group.slice(1).map((o, i) => `<a href="${linkOf(kind, o)}">pin ${i + 2}</a>`).join(' · ')}</small>` : '';
    return `<tr><th scope="row">${name}${restrictions(s)}</th><td>${esc(cityText(s.near))}</td><td>${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}</td>${reviewed ? `<td>${esc(reviewText(s.review, s.beside))}</td>` : ''}<td><a href="${link}">Open on map</a>${more}${evidence(s.review)}</td></tr>`;
  }).join('\n');
  return `<div class="kt-table-wrap"><table class="kt-listings"><caption>${esc(caption)}</caption>
<thead><tr><th scope="col">Name</th><th scope="col">Nearest city of 5,000+</th><th scope="col">Coordinates</th>${reviewed ? '<th scope="col">Review</th>' : ''}<th scope="col">${reviewed ? 'Map and evidence' : 'Map'}</th></tr></thead>
<tbody>
${body}
</tbody></table></div>`;
}

function credits() {
  return `<p>“Nearest city” is a straight-line distance to the closest city of 5,000 or more people, not a driving distance. City data: <a href="https://www.geonames.org/">GeoNames</a>, CC BY 4.0. Service data includes OpenStreetMap contributors (ODbL).</p>`;
}

function methodBlock(kind, place, src, count) {
  const dateText = src.extract
    ? `an extract dated ${esc(longDate(src.extract))}, retrieved ${esc(longDate(src.retrieved))}`
    : `an extract retrieved ${esc(longDate(src.retrieved))}`;
  return `<h2 id="method">How KampTrail counts ${kind.plural}</h2>
<p><strong>Method.</strong> KampTrail compiled this list from OpenStreetMap contributors through a Geofabrik extract of ${esc(place)}, using ${dateText}. KampTrail counted every item the source tags as a ${kind.singular}. That gave ${fmt(count)} map pins in ${esc(place)}. Each item was assigned to a state by its coordinates against Census Bureau state boundaries.</p>
<p><strong>Not verified.</strong> KampTrail has not independently verified ${notVerified(kind)}. Nobody from KampTrail visited the sites. The map point may not be the entrance.</p>
${credits()}
`;
}

function reviewBlock(items) {
  const done = items.filter(s => s.review), closed = done.filter(s => s.review.status === 'closed').length;
  if (!done.length) return '';
  return `<h2 id="reviews">Reviewed stations</h2>
<p><a href="${FINDER}">Boondock or Bust</a>, a site by the maker of KampTrail, has reviewed ${fmt(done.length)} of these ${fmt(items.length)} stations using the sources linked in the review details. A withdrawn listing does not establish that the property is closed. ${closed ? `It marks ${fmt(closed)} closed, out of season or withdrawn on the review date shown.` : 'It marks none of them closed.'} A review is not a live status. Check with the operator before you drive.</p>
`;
}

function beforeYouGo(kind) {
  const items = [
    'Confirm hours, fees and RV access with the operator. Dated reports may have changed.',
    'The map point may not be the entrance. Check the site before you drive in.'
  ];
  if (kind === KINDS.water) items.push('Whether the water is drinkable is not verified here. Ask the operator before you drink or cook with it.');
  return `<h2 id="before-you-go">Before you go</h2>
<ul>
${items.map(i => `<li>${i}</li>`).join('\n')}
</ul>
`;
}

function fixNav(html) {
  return html.replace(' aria-current="page"', '');
}

function clip(text, max) {
  return text.length <= max ? text : text.slice(0, max - 1).trimEnd() + '…';
}

function statePage(kind, other, name, items, src, otherExists, freeLink, version, crossBorder, restExists) {
  const slug = slugOf(name), url = `${SITE}/${kind.dir}/${slug}.html`;
  const n = items.length, places = countPlaces(items), unnamed = items.filter(s => !s.name && !s.review?.name).length;
  const {told, bare} = split(items);
  const dateText = longDate(src.retrieved);
  const latestReview = items.map(s => s.review?.reviewed).filter(Boolean).sort().at(-1);
  const modified = latestReview > src.retrieved ? latestReview : src.retrieved;
  let title = `${kind.heading} in ${name}: ${fmt(places)} mapped places | KampTrail`;
  if (title.length > 70) title = `${kind.heading} in ${name}: ${fmt(places)} mapped | KampTrail`;
  const description = clip(`${places < n ? `${fmt(n)} map pins at about ${fmt(places)} places` : `${fmt(n)} ${kind.plural}`} in ${name}, from OpenStreetMap, by nearest city with map links. Compiled ${dateText}. Confirm hours and RV access.`, 160);
  const jsonld = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'CollectionPage', name: title, url, description, dateModified: modified, inLanguage: 'en-US', isPartOf: {'@type': 'WebSite', name: 'KampTrail', url: SITE + '/'}, about: {'@type': 'State', name}},
    breadcrumb([['KampTrail', SITE + '/'], [kind.hubName, `${SITE}/${kind.dir}/`], [name, url]])
  ]};
  let html = head({title, description, canonical: url, version, jsonld});
  html += `<p class="resource-eyebrow"><a href="/${kind.dir}/">${esc(kind.hubName)}</a></p>
<h1>${esc(kind.heading)} in ${esc(name)}</h1>
<p class="kt-summary"><strong>KampTrail’s ${esc(name)} data lists ${places < n ? `${fmt(n)} map pins for ${kind.plural}, at about ${fmt(places)} separate places,` : `${fmt(n)} ${kind.plural}`} from OpenStreetMap, compiled ${esc(dateText)}.</strong> Confirm hours, fees and RV access with the operator.</p>
${caution(kind)}<p class="kt-asof">Data as of ${esc(dateText)}.${latestReview ? ` Latest dump station review: ${esc(longDate(latestReview))}.` : ''} Sorted by nearest city of 5,000 or more people.</p>
<nav aria-label="On this page" class="resource-jump"><a href="#list">List (${fmt(n)})</a>${kind === KINDS.dump && items.some(s => s.review) ? '<a href="#reviews">Reviewed stations</a>' : ''}<a href="#before-you-go">Before you go</a><a href="#method">Method</a></nav>
<h2 id="list">${esc(kind.heading)} in ${esc(name)}</h2>
${pinNote(kind, n, places, unnamed)}${table(kind, told, `${kind.heading} in ${name}${bare.length ? ', stations with a name, a landmark, a review or a restriction' : ''}`)}${bareList(kind, bare)}
${kind === KINDS.dump ? reviewBlock(items) : ''}${beforeYouGo(kind)}${methodBlock(kind, name, src, n)}`;
  const links = [];
  if (otherExists) links.push(`<a href="/${other.dir}/${other === KINDS.water ? '#' + slug : slug + '.html'}">${esc(other.heading)} in ${esc(name)}</a>`);
  if (restExists) links.push(`<a href="/rest-areas/${slug}.html">${name === "Florida" ? "Florida Turnpike service plazas" : "Rest areas in " + esc(name)}</a>`);
  if (freeLink) links.push(freeLink);
  links.push(`<a href="/${kind.dir}/">${esc(kind.hubName)}</a>`);
  html += `<section aria-labelledby="next-steps" class="resource-note"><h2 id="next-steps">Plan the trip</h2>
<p>Save stops on the <a href="/#explore">KampTrail map</a>, then send the route to Google Maps in legs or export GPX. See <a href="/plan.html">how to plan a trip</a>.</p>
${bobGuide(name)}
<p>${links.join(' · ')}</p>
${crossBorder.length ? `<p>Looking near the state line? See ${kind.plural} in ${crossBorder.map(c => `<a href="/${kind.dir}/${slugOf(STATES[c])}.html">${esc(STATES[c])}</a>`).join(' · ')}.</p>` : ''}</section>
` + foot;
  return fixNav(html);
}

// Split a list into the rows that say something and the pins with nothing but a position.
function split(items) {
  const isBare = group => isPlain(group[0]) && !group.some(landmark), groups = tableRows(items);
  return {told: groups.filter(g => !isBare(g)).flat(), bare: groups.filter(isBare).flat()};
}
// Points the source gives no name, landmark or restriction for. A table row each would repeat the same words, so
// they are map links grouped by nearest city. Every pin stays.
function bareList(kind, bare) {
  if (!bare.length) return '';
  const cities = new Map();
  for (const s of bare) { const c = s.near ? `${s.near.name}, ${s.near.state}` : 'No city nearby'; if (!cities.has(c)) cities.set(c, []); cities.get(c).push(s); }
  return `\n<p>${fmt(bare.length)} more ${bare.length === 1 ? 'pin has' : 'pins have'} no useful name, landmark or access note in the source. Check each on the map before you count on it.</p>
<ul>${[...cities].map(([city, list]) => `<li>${esc(city)}: ${list.map(s => `<a href="${linkOf(kind, s)}">${s.lat.toFixed(4)}, ${s.lng.toFixed(4)}</a>`).join(' · ')}</li>`).join('')}</ul>`;
}

// Water fill has few qualifying states, so one page holds every state list. A single-state page carried the same
// warnings and method text four times. The old addresses redirect to the sections (hosting.htaccess).
function waterPage(sections, dumpSlugs, freeSlugs, dates, version, left, arizona, maryland) {
  const kind = KINDS.water, url = `${SITE}/${kind.dir}/`, rows = sections.map(s => s.row);
  const total = rows.reduce((n, r) => n + r.count, 0), places = rows.reduce((n, r) => n + r.places, 0);
  const lo = dates[0], hi = dates.at(-1), dateText = lo === hi ? longDate(hi) : `${longDate(lo)} to ${longDate(hi)}`;
  const names = rows.map(r => r.name), listed = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names.at(-1) : names[0];
  const title = `${kind.heading}: ${fmt(places)} mapped places in ${rows.length} states | KampTrail`;
  const description = clip(`${fmt(total)} OpenStreetMap water points in ${listed}, by nearest city with map links. Compiled ${dateText}. Water quality is not verified.`, 160);
  const jsonld = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'CollectionPage', name: title, url, description, dateModified: hi > WETLANDS_READ ? hi : WETLANDS_READ, inLanguage: 'en-US', isPartOf: {'@type': 'WebSite', name: 'KampTrail', url: SITE + '/'},
      mainEntity: {'@type': 'ItemList', numberOfItems: rows.length, itemListElement: rows.map((r, i) => ({'@type': 'ListItem', position: i + 1, name: `${kind.heading} in ${r.name}`, url: r.url}))}},
    breadcrumb([['KampTrail', SITE + '/'], [kind.heading, url]])
  ]};
  const body = sections.map(({row, items, src}) => {
    const unnamed = items.filter(s => !s.name).length, links = [];
    const {told, bare} = split(items);
    if (dumpSlugs.has(row.slug)) links.push(`<a href="/${KINDS.dump.dir}/${row.slug}.html">${KINDS.dump.heading} in ${esc(row.name)}</a>`);
    if (freeSlugs.has(row.slug)) links.push(campingLink(freeSlugs, row.slug, row.name));
    return `<h2 id="${row.slug}">${esc(kind.heading)} in ${esc(row.name)}</h2>
${pinNote(kind, row.count, row.places, unnamed)}<p>OpenStreetMap extract retrieved ${esc(longDate(src.retrieved))}.${links.length ? ' Also see ' + links.join(' · ') + '.' : ''}</p>
${table(kind, told, `${kind.heading} in ${row.name}${bare.length ? ', points with a name, a landmark or a restriction' : ''}`)}${bare.length ? `\n<p>${fmt(bare.length)} more ${bare.length === 1 ? 'pin has' : 'pins have'} no useful name, landmark or access note in the source, so ${bare.length === 1 ? 'it is' : 'they are'} only on the <a href="/#explore">map</a>.</p>` : ''}`;
  }).join('\n');
  return fixNav(head({title, description, canonical: url, version, jsonld}) + `<p class="resource-eyebrow">KampTrail public beta</p>
<h1>${esc(kind.heading)}</h1>
<p class="kt-summary"><strong>KampTrail’s data lists ${fmt(total)} map pins for ${kind.plural}, at about ${fmt(places)} separate places in ${esc(listed)}, from OpenStreetMap, compiled ${esc(dateText)}.</strong> Confirm hours, fees and RV access with the operator.</p>
${caution(kind)}<p>Filling an RV tank? <a href="/?mode=rv-water">See only the tank-fill points reported as drinkable on the map</a>, in every state. Nobody tested the water.</p>
<p class="kt-asof">Data as of ${esc(dateText)}. Each list is sorted by nearest city of 5,000 or more people.</p>
<nav aria-label="On this page" class="resource-jump">${rows.map(r => `<a href="#${r.slug}">${esc(r.name)} (${fmt(r.count)})</a>`).join('')}<a href="#before-you-go">Before you go</a><a href="#method">Method</a></nav>
${body}
${arizona === null ? '' : `<h2 id="arizona">Why there is no Arizona list</h2>
<p>KampTrail used to list Arizona. Several of its named points turned out to be stock or wildlife tanks. Without them, too few points have a name or a campground landmark to make a useful list. The ${fmt(arizona)} points that remain are on the <a href="/#explore">map</a>.</p>
`}${maryland === null ? '' : `<h2 id="maryland">Why there is no Maryland list</h2>
<p>KampTrail used to list Maryland. Its ${fmt(WETLANDS.size)} named points appear to be natural wetlands, not water supplies. Four sit within 65 feet of wetlands listed in <a href="https://doi.org/10.3389/fenvs.2020.593942">a 2020 wetland study</a>, read ${esc(longDate(WETLANDS_READ))}. The rest have similar names and are nearby. None of the ${fmt(maryland)} points that remain has a name in OpenStreetMap. They are on the <a href="/#explore">map</a>.</p>
`}<p>A state list requires at least ${MIN_ITEMS} pins and ${MIN_NAMED} different places with a name in OpenStreetMap or a campground landmark. This page leaves out ${fmt(left)} points: stock or wildlife tanks, likely wetlands, points named for a creek, river, spring, ice climb or race stop, water tagged as not for drinking, and private or closed points. Those and the water points in other states are on the <a href="/#explore">map</a> with their source tags.</p>
${beforeYouGo(kind)}<h2 id="method">How KampTrail counts ${kind.plural}</h2>
<p><strong>Method.</strong> KampTrail compiled this list from OpenStreetMap contributors through Geofabrik state extracts. KampTrail counted every item the source tags as a ${kind.singular}, except the points it leaves out as described above. Each item was assigned to a state by its coordinates against Census Bureau state boundaries.</p>
<p><strong>Not verified.</strong> KampTrail has not independently verified ${notVerified(kind)}. Nobody from KampTrail visited the sites. The map point may not be the entrance.</p>
${credits()}
<section aria-labelledby="next-steps" class="resource-note"><h2 id="next-steps">Related lists</h2>
<p><a href="/${KINDS.dump.dir}/">${esc(KINDS.dump.hubName)}</a> · <a href="/free-camping/">Free camping by state</a> · <a href="/#explore">KampTrail map</a></p></section>
` + foot);
}

function hubPage(kind, other, rows, otherHubExists, dates, version) {
  const url = `${SITE}/${kind.dir}/`;
  const total = rows.reduce((n, r) => n + r.count, 0), places = rows.reduce((n, r) => n + r.places, 0);
  const lo = dates[0], hi = dates.at(-1);
  const dateText = lo === hi ? longDate(hi) : `${longDate(lo)} to ${longDate(hi)}`;
  let title = `${kind.heading} by state: ${fmt(places)} mapped places | KampTrail`;
  if (title.length > 70) title = `${kind.heading} by state: ${fmt(places)} mapped | KampTrail`;
  const description = clip(`${fmt(total)} map pins at about ${fmt(places)} places in ${rows.length} states, from OpenStreetMap, with map links. Compiled ${dateText}. Confirm hours and RV access.`, 160);
  const jsonld = {'@context': 'https://schema.org', '@graph': [
    {'@type': 'CollectionPage', name: title, url, description, dateModified: hi, inLanguage: 'en-US', isPartOf: {'@type': 'WebSite', name: 'KampTrail', url: SITE + '/'},
      mainEntity: {'@type': 'ItemList', numberOfItems: rows.length, itemListElement: rows.map((r, i) => ({'@type': 'ListItem', position: i + 1, name: `${kind.heading} in ${r.name}`, url: `${SITE}/${kind.dir}/${slugOf(r.name)}.html`}))}},
    breadcrumb([['KampTrail', SITE + '/'], [kind.hubName, url]])
  ]};
  const body = rows.map(r => `<tr><th scope="row"><a href="/${kind.dir}/${slugOf(r.name)}.html">${esc(r.name)}</a></th><td>${fmt(r.places)}</td><td>${fmt(r.count)}</td></tr>`).join('\n');
  let html = head({title, description, canonical: url, version, jsonld}) + `<p class="resource-eyebrow">KampTrail public beta</p>
<h1>${esc(kind.hubName)}</h1>
<p class="kt-summary"><strong>KampTrail’s data lists ${fmt(total)} map pins for ${kind.plural}, at about ${fmt(places)} separate places across ${rows.length} states, from OpenStreetMap, compiled ${esc(dateText)}.</strong> Confirm hours, fees and RV access with the operator.</p>
${caution(kind)}${kind === KINDS.dump ? '<p>Looking for one that costs nothing? <a href="/?mode=free-dump-stations">See the dump stations reported free on the map</a>. A station with an unknown fee is never shown as free.</p>\n' : ''}<p class="kt-asof">Data as of ${esc(dateText)}.</p>
<div class="kt-table-wrap"><table class="kt-listings"><caption>${esc(kind.heading)} by state</caption>
<thead><tr><th scope="col">State</th><th scope="col">Separate places, about</th><th scope="col">Map pins</th></tr></thead>
<tbody>
${body}
</tbody></table></div>
<p>Pins within 100 meters of each other can count as one place unless their names differ, because OpenStreetMap often has several pins at one campground or plaza. A state list requires at least ${MIN_ITEMS} pins, including ${MIN_NAMED} named in OpenStreetMap. Explore other locations on the <a href="/#explore">map</a>.</p>
${beforeYouGo(kind)}<h2 id="method">How KampTrail counts ${kind.plural}</h2>
<p><strong>Method.</strong> KampTrail compiled this list from OpenStreetMap contributors through Geofabrik state extracts retrieved ${esc(dateText)}. KampTrail counted every item the source tags as a ${kind.singular}. Each item was assigned to a state by its coordinates against Census Bureau state boundaries.</p>
<p><strong>Not verified.</strong> KampTrail has not independently verified ${notVerified(kind)}. Nobody from KampTrail visited the sites.</p>
${credits()}
<section aria-labelledby="next-steps" class="resource-note"><h2 id="next-steps">Related lists</h2>
<p>${otherHubExists ? `<a href="/${other.dir}/">${esc(other.hubName)}</a> · ` : ''}<a href="/free-camping/">Free camping by state</a> · <a href="/#explore">KampTrail map</a></p></section>
` + foot;
  return fixNav(html);
}

// One exact OSM element can provide different services. Only collapse identical
// repeats of one service, never nearby markers or records with no stable ID.
function* uniquePins(items) {
  const seen = new Map();
  for (const row of items) {
    const [, , kind, , meta] = row;
    if ((kind === 'd' || kind === 'w') && meta?.t && meta.o) {
      const key = kind + ':osm:' + meta.t + ':' + meta.o;
      const signature = JSON.stringify([...row.slice(0, 4), Object.entries(meta).sort(([a], [b]) => a.localeCompare(b))]);
      if (seen.has(key)) {
        if (seen.get(key) !== signature) throw new Error('Conflicting service records: ' + key);
        continue;
      }
      seen.set(key, signature);
    }
    yield row;
  }
}

let last = null;

function build(options = {}) {
  const freeSlugs = options.freeSlugs || new Set();
  const version = readJson('package.json').version;
  const services = readJson('data/services/services.json');
  const index = readJson('data/services/index.json');
  const reviewFile = validateReviews(options.reviews || readJson('data/services/dump-reviews.json')), reviews = reviewFile.records;
  const besideOf = id => { const b = reviewFile.beside?.[id]; return b ? {feet: Math.max(5, Math.round(b.meters * 3.28084 / 5) * 5), review: reviews[b.id]} : null; };
  const bounds = loadBoundaries();
  const per = {dump: {}, water: {}};
  const dropped = {dump: 0, water: 0};
  let ignored = 0, leftOut = 0;
  for (const [lng, lat, code, name, extra] of uniquePins(services.items)) {
    const key = code === 'd' ? 'dump' : code === 'w' ? 'water' : null;
    if (!key) { ignored++; continue; }
    const st = assignState({lat, lng, states: []}, bounds);
    if (!st) { dropped[key]++; continue; }
    const id = extra?.t && extra.o ? `osm:${extra.t}:${extra.o}` : null;
    const dump = key === 'dump' && id;
    const item = {lat, lng, id, access: extra?.a, drinking: extra?.dw, name: usableName(name)};
    if (GENERIC.test(item.name)) item.name = '';
    if (key === 'water' && notFillable(item)) { leftOut++; continue; }
    (per[key][st] ||= []).push({...item, review: dump ? reviews[id] || null : null, beside: dump ? besideOf(id) : null});
  }
  const stateCodes = Object.keys(STATES).sort((a, b) => STATES[a].localeCompare(STATES[b]));
  const qualifying = {dump: new Set(), water: new Set()}, skipped = {dump: [], water: []};
  for (const k of Object.keys(per)) for (const c of stateCodes) {
    // Water points rarely carry a name, so a state counts the different places a reader can recognize: a name, or the
    // campground a pin sits beside. Dump stations count names alone.
    const pins = per[k][c] || [], n = pins.length;
    const named = k === 'dump' ? pins.filter(x => x.name).length : new Set(pins.map(x => x.name || landmark(x)?.name).filter(Boolean)).size;
    if (n >= MIN_ITEMS && named >= MIN_NAMED) qualifying[k].add(c); else if (n > 0) skipped[k].push(`${c}:${n}`);
  }
  const files = new Map(), rows = [], hubDates = {dump: [], water: []}, waterSections = [];
  for (const kk of ['dump', 'water']) {
    const kind = KINDS[kk], other = KINDS[kk === 'dump' ? 'water' : 'dump'], otherKey = kk === 'dump' ? 'water' : 'dump';
    // If the nearest city for a pin is across a state line, link both published lists.
    const related = new Map([...qualifying[kk]].map(c => [c, new Set()]));
    for (const [code, neighbors] of related) {
      for (const s of per[kk][code]) {
        s.near = nearestPlace(s);
        const across = s.near?.state;
        if (across !== code && related.has(across)) {
          neighbors.add(across);
          related.get(across).add(code);
        }
      }
    }
    const kindRows = [];
    for (const code of stateCodes) {
      if (!qualifying[kk].has(code)) continue;
      const name = STATES[code], slug = slugOf(name), src = stateSource(index, code);
      const items = per[kk][code];
      const cityKey = s => s.near ? s.near.name : '￿';
      items.sort((a, b) => cityKey(a).localeCompare(cityKey(b), 'en') || (a.name || '￿').localeCompare(b.name || '￿', 'en') || a.lat - b.lat || a.lng - b.lng);
      const freeLink = freeSlugs.has(slug) ? campingLink(freeSlugs, slug, name) : '';
      if (kk === 'dump') files.set(`${kind.dir}/${slug}.html`, statePage(kind, other, name, items, src, qualifying[otherKey].has(code), freeLink, version, [...related.get(code)].sort(), options.restSlugs?.has(slug)));
      const row = {kind: kk, code, name, slug, count: items.length, places: countPlaces(items), url: kk === 'water' ? `${SITE}/${kind.dir}/#${slug}` : `${SITE}/${kind.dir}/${slug}.html`, retrieved: src.retrieved,
        coords: items.map(s => [s.lat, s.lng])};
      if (kk === 'water') waterSections.push({row, items, src});
      kindRows.push(row); rows.push(row); hubDates[kk].push(src.retrieved);
    }
    hubDates[kk].sort();
  }
  files.set(`${KINDS.dump.dir}/index.html`, hubPage(KINDS.dump, KINDS.water, rows.filter(r => r.kind === 'dump'), waterSections.length > 0, hubDates.dump, version));
  if (waterSections.length) files.set(`${KINDS.water.dir}/index.html`, waterPage(waterSections, new Set([...qualifying.dump].map(c => slugOf(STATES[c]))), freeSlugs, hubDates.water, version, leftOut, qualifying.water.has('AZ') ? null : (per.water.AZ || []).length, qualifying.water.has('MD') ? null : (per.water.MD || []).length));
  const dataDate = longDate(hubDates.dump.concat(hubDates.water).sort().at(-1));
  last = {files, rows, dataDate, dropped, ignored, skipped};
  return last;
}

if (require.main === module) {
  const result = build();
  for (const k of Object.values(KINDS)) {
    fs.rmSync(path.join(root, k.dir), {recursive: true, force: true});
    fs.mkdirSync(path.join(root, k.dir), {recursive: true});
  }
  for (const [rel, html] of result.files) fs.writeFileSync(path.join(root, rel), html);
  for (const kk of ['dump', 'water']) {
    const rs = result.rows.filter(r => r.kind === kk);
    console.log(`${kk}: ${rs.length} state pages, ${rs.reduce((n, r) => n + r.count, 0)} items`);
  }
  console.log(`files written: ${result.files.size}, dropped outside US: dump ${result.dropped.dump}, water ${result.dropped.water}, propane ignored: ${result.ignored}`);
  console.log(`skipped under ${MIN_ITEMS}: dump [${result.skipped.dump.join(' ')}], water [${result.skipped.water.join(' ')}]`);
  console.log(`data date: ${result.dataDate}`);
}
module.exports = {build, notFillable, KINDS, MIN_ITEMS, countPlaces, tableRows, landmark, LANDMARK_METERS};
