'use strict';
const {compareHikes} = require('./hike-comparisons.js');
// The release gate rebuilds reviewed hikes. Keep this pilot limited to the five original Tahoe slugs.
const {helpers: {SITE, esc, head, foot, readJson}} = require('./build-state-pages.js');
const {build: compile} = require('./build-hikes.js');
const {encode, citation} = require('../plan-stay.js');
const region = 'south-lake-tahoe';
const paths = {
  'hike:usfs:ltbmu-moraine-trail': 'moraine-trail',
  'hike:usfs:ltbmu-cascade-falls-trail': 'cascade-falls',
  'hike:ca-parks:emerald-bay-vikingsholm-trail': 'vikingsholm',
  'hike:usfs:ltbmu-lake-of-the-sky-trail': 'lake-of-the-sky-trail',
  'hike:usfs:ltbmu-glen-alpine-to-grass-lake': 'glen-alpine-to-grass-lake'
};
const version = readJson('package.json').version;
const intro = args => head({version, ...args}).replace(' aria-current="page"', '');
const planner = ids => `<p><a href="/#${encode({region, hikes: ids})}">Open ${ids.length === 1 ? 'this hike' : 'these hikes'} in Plan a stay</a>. Confirm vehicle settings and choose a campground. No campsite is preselected.</p>`;
function build(ledger = readJson('docs/hikes/ledger.json')) {
  const {problems, published: data} = compile(ledger);
  if (problems.length) throw new Error(problems.join('\n'));
  if (data.generation !== readJson('data/hikes/hikes.json').generation) throw new Error('Stale published hike data');
  const files = new Map(), urls = [SITE + '/hikes/'], rows = [];
  const area = data.regions[region].name;
  const trails = Object.keys(paths).map(id => ({...data.hikes[id], id}));
  const distanceLabel = hike => hike.distance.text + (hike.distance.type === 'unstated' ? ' (one way or round trip not stated)' : '');
  for (const [id, slug] of Object.entries(paths)) {
    const hike = data.hikes[id];
    const drive = hike?.access.filter(x => x.mode !== 'walk_from_camp') || [];
    const key = drive[0]?.arrival, lot = data.arrivals[key];
    const dates = [hike?.review?.date, ledger.arrivals[key]?.review?.date];
    if (hike?.region !== region || drive.length !== 1 || drive[0].mode !== 'drive_unhitched' ||
        lot?.state !== 'verified' || !dates.every(d => /^\d{4}-\d\d-\d\d$/.test(d) && new Date(d).toISOString().startsWith(d)))
      throw new Error('Review hike, parking and dates before publishing ' + id);
    const verified = dates.sort()[0], rel = 'hikes/' + slug + '.html', canonical = SITE + '/' + rel;
    const refs = new Map();
    function cite(record) {
      for (const {url, retrieved} of record.evidence || []) {
        if (!/^https:\/\/(?:www\.fs\.usda\.gov|apps\.fs\.usda\.gov|www\.parks\.ca\.gov|www\.recreation\.gov|www\.openstreetmap\.org)\//.test(url) ||
            !/^\d{4}-\d\d-\d\d$/.test(retrieved)) throw new Error('Check source for ' + id);
        // The USFS object ID can change. Cite the rechecked site ID and exact name without changing the frozen ledger.
        // The same URL and retrieval-date mapping as the printed field sheet (plan-stay.js).
        const cited = citation(url, retrieved);
        refs.set(cited.url, cited.retrieved);
      }
      if (!record.evidence?.length && record.kind !== 'unknown') throw new Error('Missing evidence for ' + id);
    }
    const walks = hike.access.filter(a => a.mode === 'walk_from_camp');
    for (const r of [hike.distance, ...walks, ...hike.permits, ...lot.fees, ...lot.schedule, ...lot.conditions, ...lot.restrictions]) cite(r);
    const distance = distanceLabel(hike);
    const fee = lot.fees.map(f => f.amount || f.text).join(' ') || 'Fee not confirmed';
    const limits = lot.restrictions.map(r => (r.kind === 'unknown' ? 'Not confirmed. ' : r.kind === 'disputed' ? 'Disputed. ' : '') + r.text).join(' ') || 'Vehicle limits not confirmed.';
    const description = `${hike.name} is listed as ${distance}. Parking at ${lot.name} · ${fee}`;
    const faq = [
      ['What parking rules apply at ' + lot.name + '?', limits + ' Confirm vehicle fit before driving.'],
      ['When is parking available?', [...lot.conditions, ...lot.schedule].map(x => x.text).join(' ') || 'Season not confirmed.'],
      ['Is a permit required for ' + hike.name + '?', hike.permits.map(p => p.text).join(' ') || 'Not confirmed. Check with ' + hike.agency + ' before your hike.']
    ];
    // First Tahoe content release (#267, Eastern date). A rebuild alone is not a content change.
    const modified = ['2026-12-18', ...dates, ...refs.values()].sort().pop();
    const jsonld = {'@context':'https://schema.org','@graph':[
      {'@type':'Place','@id':canonical + '#parking',name:lot.name,
        geo:{'@type':'GeoCoordinates',latitude:lot.point[0],longitude:lot.point[1]}},
      {'@type':'TouristTrip',name:hike.name + ' day hike',url:canonical,description,
        itinerary:{'@type':'ItemList',itemListElement:[
          {'@type':'ListItem',position:1,item:{'@id':canonical + '#parking'}},
          {'@type':'ListItem',position:2,item:{'@type':'Place',name:hike.name}}]}},
      {'@type':'FAQPage',url:canonical,lastReviewed:verified,dateModified:modified,mainEntity:faq.map(([name,text]) =>
        ({'@type':'Question',name,acceptedAnswer:{'@type':'Answer',text}}))}
    ]};
    const sources = [...refs].map(([url, date]) => {
      const host = new URL(url).hostname;
      const label = host === 'apps.fs.usda.gov' ? 'USFS Bayview Trailhead fee record' :
        (host === 'www.openstreetmap.org' ? '© OpenStreetMap contributors' : host) + ' · ' + (new URL(url).pathname.split('/').pop() || hike.name);
      return `<li><a href="${esc(url)}">${esc(label)}</a> (retrieved ${date})</li>`;
    }).join('');
    files.set(rel, intro({title:hike.name + ' parking and RV access | ' + area, description, canonical, jsonld}) +
      `<p><a href="/hikes/">Hikes for RV campers</a></p>
<h1>${esc(hike.name)} parking and RV access</h1>
<p>${esc(description)}</p>
${walks.map(w => `<p>${esc(w.text)}</p>`).join('')}
<p>Last verified <time datetime="${verified}">${verified}</time> · ${esc(hike.agency)}</p>
<p id="parking">Parking coordinates (latitude, longitude) · ${lot.point.join(', ')}. Current road status not checked. Check closures before leaving camp.</p>
${faq.map(([q,a]) => `<h2>${esc(q)}</h2><p>${esc(a)}</p>`).join('\n')}
${planner([id])}
${compareHikes('Compare other ' + area + ' hikes', trails, {id}, t => 'hikes/' + paths[t.id] + '.html', distanceLabel)}
<h2>Sources</h2><ul>${sources}</ul>` + foot);
    rows.push(`<article class="resource-card"><h2><a href="/${rel}">${esc(hike.name)}</a></h2>
<p>${esc(distance)} · ${esc(lot.name)}</p><p>${esc(fee)}</p><p>Last verified ${verified}</p></article>`);
    urls.push(canonical);
  }
  // The other regions keep their own reviewed catalogs, guides and planner links.
  const regions = [
    ['/hikes/zion.html', 'Zion hikes for RV campers', 'Five trails, shuttle stops, RV size limits on the Zion-Mt. Carmel Highway and campground closure dates.'],
    ['/hikes/moab.html', 'Moab hikes for RV campers', 'Five Arches trails, which lot to use and how many oversized spaces each lot has.'],
    ['/hikes/gunnison.html', 'Gunnison hikes for RV campers', 'Five Curecanti trails with one-way distances, road limits and winter campground status.']
  ];
  const title = 'Hikes for RV campers: Tahoe, Zion, Moab, Gunnison | KampTrail', heading = 'Hikes for RV campers',
    description = 'Trail distances, trailhead parking and RV limits for hikes near South Lake Tahoe, Zion, Moab and Gunnison. Compare them before choosing a base camp.';
  files.set('hikes/index.html', intro({title, description, canonical:urls[0],
    jsonld:{'@context':'https://schema.org','@type':'CollectionPage',name:title,description,url:urls[0]}}) +
    `<h1>${esc(heading)}</h1><p>${esc(description)}</p>
<h2 id="regions">Zion, Moab and Gunnison</h2>
<ul>${regions.map(([href, name, text]) => `<li><a href="${href}">${esc(name)}</a>. ${esc(text)}</li>`).join('')}</ul>
<h2 id="tahoe">${esc(area)}</h2>
<p>Not confirmed means KampTrail found no source for it. It does not mean unrestricted.</p>
<div class="resource-grid">${rows.join('\n')}</div>${planner(Object.keys(paths))}` + foot);
  return {files, urls};
}
module.exports = {build};
