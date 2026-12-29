'use strict';
// The release gate rebuilds reviewed hikes. One guide covers the five Tahoe trails. Each key is the trail's section
// anchor, and the retired single-trail address redirects to it (hosting.htaccess).
const {modifiedOf, helpers: {SITE, esc, head, foot, readJson}} = require('./build-state-pages.js');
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
const plan = (ids, text) => `<p><a href="/#${encode({region, hikes: ids})}">${esc(text)}</a>. Confirm vehicle settings and choose a campground. No campsite is preselected.</p>`;
function build(ledger = readJson('docs/hikes/ledger.json')) {
  const {problems, published: data} = compile(ledger);
  if (problems.length) throw new Error(problems.join('\n'));
  if (data.generation !== readJson('data/hikes/hikes.json').generation) throw new Error('Stale published hike data');
  const files = new Map(), guide = SITE + '/hikes/south-lake-tahoe.html', urls = [SITE + '/hikes/', guide];
  const sections = [], graph = [], questions = [], allDates = [], allModified = [], overview = [];
  const area = data.regions[region].name;
  const distanceLabel = hike => hike.distance.text + (hike.distance.type === 'unstated' ? ' (one way or round trip not stated)' : '');
  for (const [id, slug] of Object.entries(paths)) {
    const hike = data.hikes[id];
    const drive = hike?.access.filter(x => x.mode !== 'walk_from_camp') || [];
    const key = drive[0]?.arrival, lot = data.arrivals[key];
    const dates = [hike?.review?.date, ledger.arrivals[key]?.review?.date];
    if (hike?.region !== region || drive.length !== 1 || drive[0].mode !== 'drive_unhitched' ||
        lot?.state !== 'verified' || !dates.every(d => /^\d{4}-\d\d-\d\d$/.test(d) && new Date(d).toISOString().startsWith(d)))
      throw new Error('Review hike, parking and dates before publishing ' + id);
    const verified = dates.sort()[0], canonical = guide + '#' + slug;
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
    allDates.push(verified);allModified.push(modified);questions.push(...faq);
    graph.push({'@type':'Place','@id':canonical + '-parking',name:lot.name,
      geo:{'@type':'GeoCoordinates',latitude:lot.point[0],longitude:lot.point[1]}},
    {'@type':'TouristTrip',name:hike.name + ' day hike',url:canonical,description,
      itinerary:{'@type':'ItemList',itemListElement:[
        {'@type':'ListItem',position:1,item:{'@id':canonical + '-parking'}},
        {'@type':'ListItem',position:2,item:{'@type':'Place',name:hike.name}}]}});
    const sources = [...refs].map(([url, date]) => {
      const host = new URL(url).hostname;
      const label = host === 'apps.fs.usda.gov' ? 'USFS Bayview Trailhead fee record' :
        (host === 'www.openstreetmap.org' ? '© OpenStreetMap contributors' : host) + ' · ' + (new URL(url).pathname.split('/').pop() || hike.name);
      return `<li><a href="${esc(url)}">${esc(label)}</a> (retrieved ${date})</li>`;
    }).join('');
    sections.push(`<section id="${slug}"><h2>${esc(hike.name)}</h2>
<p>${esc(description)}</p>
${walks.map(w => `<p>${esc(w.text)}</p>`).join('')}
<p>Last verified <time datetime="${verified}">${verified}</time> · ${esc(hike.agency)}</p>
<p id="${slug}-parking">Parking coordinates (latitude, longitude) · ${lot.point.join(', ')}. Current road status not checked. Check closures before leaving camp.</p>
${faq.map(([q,a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('\n')}
${plan([id], 'Open ' + hike.name + ' in Plan a stay')}
<h3>Sources for ${esc(hike.name)}</h3><ul>${sources}</ul></section>`);
    overview.push({name: hike.name, distance, fee, lot: lot.name, slug});
  }
  const guideName = area + ' hikes: parking and RV access', guideDescription = 'Trailhead parking, vehicle length limits, fees and permits for ' +
    overview.slice(0, -1).map(o => o.name).join(', ') + ' and ' + overview.at(-1).name + '.';
  files.set('hikes/south-lake-tahoe.html', intro({title: guideName + ' | KampTrail', description: guideDescription, canonical: guide, image: SITE + '/media/south-lake-tahoe-parking.png',
    jsonld: {'@context':'https://schema.org','@graph':[...graph,
      {'@type':'FAQPage',url:guide,lastReviewed:allDates.sort()[0],dateModified:allModified.sort().at(-1),mainEntity:questions.map(([name,text]) =>
        ({'@type':'Question',name,acceptedAnswer:{'@type':'Answer',text}}))}]}}) +
    `<p><a href="/hikes/">Hikes for RV campers</a></p>
<h1>${esc(guideName)}</h1>
<p>${esc(guideDescription)}</p>
<p>Not confirmed means KampTrail found no source for it. It does not mean unrestricted.</p>
<div class="kt-table-wrap"><table class="kt-listings"><caption>Compare the five trails</caption>
<thead><tr><th scope="col">Trail</th><th scope="col">Listed distance</th><th scope="col">Parking</th><th scope="col">Parking fee</th></tr></thead>
<tbody>${overview.map(o => `<tr><th scope="row"><a href="#${o.slug}">${esc(o.name)}</a></th><td>${esc(o.distance)}</td><td>${esc(o.lot)}</td><td>${esc(o.fee)}</td></tr>`).join('')}</tbody></table></div>
${plan(Object.keys(paths), 'Open these hikes in Plan a stay')}
${sections.join('\n')}` + foot);
  // The other regions keep their own reviewed catalogs, guides and planner links.
  const regions = [
    ['/hikes/south-lake-tahoe.html', area, 'Five trails with lot rules, vehicle length limits, fees and permits.', overview.map(o => ({key: o.slug, name: o.name, distance: o.distance}))],
    ...[['zion', 'Zion', 'Five trails, shuttle stops, RV size limits on the Zion-Mt. Carmel Highway and campground closure dates.'],
      ['moab', 'Moab', 'Five Arches trails, which lot to use and how many oversized spaces each lot has.'],
      ['gunnison', 'Gunnison', 'Five Curecanti trails with one-way distances, road limits and winter campground status.']
    ].map(([key, name, text]) => ['/hikes/' + key + '.html', name, text,
      require('./build-' + key + '-pages.js').build().trails.map(t => ({key: t.key, name: t.name, distance: t.text[0].replace('Distance: ', '')}))])
  ];
  const title = 'Hikes for RV campers: Tahoe, Zion, Moab, Gunnison | KampTrail', heading = 'Hikes for RV campers',
    description = 'Trail distances, trailhead parking and RV limits for hikes near South Lake Tahoe, Zion, Moab and Gunnison. Compare them before choosing a base camp.';
  const hubModified = [...allModified, ...['zion', 'moab', 'gunnison'].map(key => modifiedOf(require('./build-' + key + '-pages.js').build().files.get('hikes/' + key + '.html')))].map(d => String(d).slice(0, 10)).sort().at(-1);
  files.set('hikes/index.html', intro({title, description, canonical:urls[0],
    jsonld:{'@context':'https://schema.org','@type':'CollectionPage',name:title,description,url:urls[0],dateModified:hubModified}}) +
    `<h1>${esc(heading)}</h1><p>${esc(description)}</p>
<h2 id="regions">Choose a region</h2>
<ul>${regions.map(([href, name, text]) => `<li><a href="${href}">${esc(name)} hikes for RV campers</a>. ${esc(text)}</li>`).join('')}</ul>
<h2 id="trails">All ${regions.reduce((n, r) => n + r[3].length, 0)} trails</h2>
<div class="kt-table-wrap"><table class="kt-listings"><caption>Trails with a reviewed access guide</caption>
<thead><tr><th scope="col">Trail</th><th scope="col">Region</th><th scope="col">Listed distance</th></tr></thead>
<tbody>${regions.map(([href, name, , trails]) => trails.map(t => `<tr><th scope="row"><a href="${href}#${t.key}">${esc(t.name)}</a></th><td>${esc(name)}</td><td>${esc(t.distance)}</td></tr>`).join('')).join('\n')}</tbody></table></div>` + foot);
  return {files, urls};
}
module.exports = {build};
