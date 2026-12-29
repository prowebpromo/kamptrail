'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {build} = require('../scripts/build-hike-pages.js');
const {sitemap} = require('../scripts/build-state-pages.js');
const {decode} = require('../plan-stay.js');
const data = require('../data/hikes/hikes.json');
const {files, urls} = build();
const schema = html => JSON.parse(html.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1]);

const REGIONS = ['zion', 'moab', 'gunnison'];
const guides = new Map([...files].filter(([f]) => f !== 'hikes/index.html'));
for (const r of REGIONS) for (const [f, html] of require(`../scripts/build-${r}-pages.js`).build().files) guides.set(f, html);
const section = (html, key) => html.match(new RegExp('<section id="' + key + '">[^]*?</section>'))[0];

test('the Tahoe guide has a self-canonical, visible sourced answers and only reviewed parking points', () => {
  assert.deepEqual([...files.keys()].sort(), ['hikes/index.html', 'hikes/south-lake-tahoe.html']);
  const xml = sitemap(files);
  for (const [rel, html] of files) {
    const url = 'https://kamptrail.com/' + rel.replace('index.html','');
    assert.ok(xml.includes('<loc>' + url + '</loc>'));
    assert.ok(html.includes('<link href="' + url + '" rel="canonical"/>'));
    assert.doesNotMatch(html, /noindex|undefined|synthetic_test_fixture|Codex/);
    assert.equal(html.match(/<h1>/g).length, 1);
    if (rel !== 'hikes/index.html') assert.match(html, /Last verified /);
  }
  assert.equal(schema(files.get('hikes/index.html'))['@type'], 'CollectionPage');
  const html = files.get('hikes/south-lake-tahoe.html'), graph = schema(html)['@graph'];
  const all = decode(html.match(/href="\/(#stay=[^"]+)"/)[1]);
  assert.deepEqual([all.region, all.primary, all.backup, all.rig.lengthFt, all.day.lengthFt], ['south-lake-tahoe', '', '', null, null]);
  assert.equal(new Set(all.hikes).size, 5);
  assert.deepEqual([...all.hikes].sort(), Object.keys(data.hikes).sort());
  assert.doesNotMatch(JSON.stringify(graph), /"(?:aggregateRating|ratingValue|reviewRating|rating|distance)"\s*:/i);
  const faq = graph.find(n => n['@type'] === 'FAQPage');
  assert.equal(new Date(faq.dateModified).toISOString().slice(0, 10), faq.dateModified);
  assert.ok(faq.dateModified >= faq.lastReviewed);
  for (const q of faq.mainEntity) {
    assert.ok(html.includes(q.name));
    assert.ok(html.includes(q.acceptedAnswer.text));
  }
  for (const id of all.hikes) {
    const hike = data.hikes[id];
    const part = [...html.matchAll(/<section id="[^"]+">[^]*?<\/section>/g)].map(m => m[0]).find(s => new RegExp('<h[23]>' + hike.name + '<').test(s));
    assert.ok(part, hike.name);
    assert.deepEqual(decode(part.match(/href="\/(#stay=[^"]+)"/)[1]).hikes, [id]);
    assert.ok(part.includes(hike.distance.text));
    assert.ok(html.includes(hike.distance.evidence[0].url.replaceAll('&','&amp;')));
    const lot = data.arrivals[hike.access.find(a => a.arrival).arrival];
    assert.ok(part.includes(lot.name));
    for (const f of lot.fees) assert.ok(part.includes(f.amount || f.text), hike.name + ' fee');
    const trip = graph.find(n => n['@type'] === 'TouristTrip' && n.name.includes(hike.name));
    const place = graph.find(n => n['@id'] === trip.itinerary.itemListElement[0].item['@id']);
    assert.deepEqual([place.geo.latitude, place.geo.longitude], lot.point);
  }
  const bayview = section(html, 'cascade-falls');
  assert.match(html, /site_id%3D%279310%27%20AND%20site_name%3D%27BAYVIEW%20TRAILHEAD%27/);
  assert.match(html, /retrieved 2026-12-18/);
  assert.doesNotMatch(html, /objectid%3D5070918/);
  assert.ok(bayview);
  assert.match(section(html, 'vikingsholm'), /No trailers\. Disputed\./);
  assert.match(section(html, 'lake-of-the-sky-trail'), /one way or round trip not stated/);
  assert.match(section(html, 'moraine-trail'), /Parking fee applies. Amount unknown/);
});

test('a stale or unreviewed ledger blocks publication without updating the evidence', () => {
  const ledger = structuredClone(require('../docs/hikes/ledger.json'));
  const hike = Object.values(ledger.hikes)[0];
  hike.name = 'Changed without regeneration';
  assert.throws(() => build(ledger), /Stale published hike data/);
  delete hike.review;
  assert.throws(() => build(ledger), /verified without a review/);
});

test('every trail has one section in one region guide, and the hub links to each', () => {
  const hub = files.get('hikes/index.html');
  assert.equal(guides.size, 4);
  let trails = 0;
  const descriptions = new Set();
  for (const [rel, html] of guides) {
    assert.ok(hub.includes('href="/' + rel + '"'), rel);
    const ids = [...html.matchAll(/<section id="([^"]+)"><h[23]>/g)].map(m => m[1]);
    assert.equal(ids.length, 5, rel);
    for (const id of ids) {
      assert.equal(html.split(' id="' + id + '"').length, 2, rel + '#' + id);
      assert.ok(hub.includes('href="/' + rel + '#' + id + '"'), rel + '#' + id);
      trails++;
    }
    const [, desc] = html.match(/<meta content="([^"]+)" name="description"/);
    for (const attr of ['property="og:description"', 'name="twitter:description"']) assert.ok(html.includes('content="' + desc + '" ' + attr), rel + ' ' + attr);
    descriptions.add(desc);
  }
  assert.equal(trails, 20);
  assert.equal(descriptions.size, 4);
  assert.match(section(guides.get('hikes/zion.html'), 'watchman'), /closed pending repairs/);
  assert.match(section(guides.get('hikes/gunnison.html'), 'pine-creek'), /map lists 1.0 mi/);
});

test('every retired trail and water page redirects to a section that exists, and no kept page redirects', () => {
  const rules = [...require('node:fs').readFileSync('hosting.htaccess', 'utf8').matchAll(/^RewriteRule (\S+) (\/\S+) \[R=301,(?:NE,)?QSD,L\]$/gm)]
    .map(([, from, to]) => [new RegExp(from), to]);
  assert.equal(rules.length, 5);
  const go = path => { for (const [re, to] of rules) { const m = path.match(re); if (m) return to.replace(/\$(\d)/g, (_, n) => m[n]); } return null; };
  const pages = new Map([...guides, ...files, ...require('../scripts/build-service-pages.js').build().files, ...require('../scripts/build-state-pages.js').build().files]);
  // The pages published in release 2.72.2 that this change retired.
  const old = [
    ...['parus', 'watchman', 'grotto', 'riverside', 'canyon-overlook'].map(k => 'hikes/zion-' + k),
    ...['landscape-arch', 'delicate-arch', 'windows', 'double-arch', 'turret-arch'].map(k => 'hikes/moab-' + k),
    ...['neversink', 'pine-creek', 'dillon-pinnacles', 'curecanti-creek', 'crystal-creek'].map(k => 'hikes/gunnison-' + k),
    ...['moraine-trail', 'cascade-falls', 'vikingsholm', 'lake-of-the-sky-trail', 'glen-alpine-to-grass-lake'].map(k => 'hikes/' + k),
    ...['arizona', 'maryland', 'minnesota', 'tennessee'].map(k => 'rv-water-fill/' + k), 'free-camping/louisiana'
  ].map(p => p + '.html');
  for (const path of old) {
    assert.ok(!pages.has(path), path);
    const to = go(path);
    assert.ok(to, path);
    const [page, anchor] = to.slice(1).split('#'), html = pages.get(page.endsWith('/') ? page + 'index.html' : page);
    assert.ok(html, to);
    // Arizona and Louisiana have no section left, so they land on the hub.
    if (/arizona|louisiana/.test(path)) assert.equal(anchor, undefined, to);
    else assert.ok(html.includes(' id="' + anchor + '"'), to);
  }
  for (const path of [...pages.keys(), 'hikes/', 'rv-water-fill/', 'free-camping/arizona.html', 'rest-areas/tennessee.html']) assert.equal(go(path), null, path);
});

test('the Moab hub preview matches the five trail parking assignments',()=>{
  const trails=require('../scripts/moab-access.js').catalog.trails;
  assert.deepEqual(Object.fromEntries(trails.map(t=>[t.name,t.lot])),{
    'Landscape Arch':'devils-garden-parking','Delicate Arch':'wolfe-ranch-parking',
    'North and South Windows':'windows-parking','Double Arch':'windows-parking','Turret Arch':'windows-parking'
  });
  const png=require('node:fs').readFileSync('media/moab-parking.png');
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1200,630]);
  const html=require('../scripts/build-moab-pages.js').build().files.get('hikes/moab.html');
  assert.equal(html.split('https://kamptrail.com/media/moab-parking.png').length-1,3);
});

test('no hike page shows the UNKNOWN label outside its folded review record',()=>{
  for(const [rel,html] of guides)assert.doesNotMatch(html.replace(/<details[\s\S]*?<\/details>/g,''),/UNKNOWN/,rel);
});

test('each region guide has its own share image and at least three pages that link to it',()=>{
  const fs=require('node:fs'),sp=require('../scripts/build-state-pages.js');
  const images={'south-lake-tahoe':'south-lake-tahoe-parking',zion:'zion-shuttle-stops',moab:'moab-parking',gunnison:'gunnison-hikes'};
  const sources=[...sp.build().files,...require('../scripts/build-rest-area-pages.js').build().files,...files,['plan.html',fs.readFileSync('plan.html','utf8')],['guides.html',fs.readFileSync('scripts/build-release.js','utf8')]];
  for(const [key,image] of Object.entries(images)){
    const png=fs.readFileSync(`media/${image}.png`);assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1200,630]);
    assert.ok(guides.get(`hikes/${key}.html`).includes(`content="https://kamptrail.com/media/${image}.png" property="og:image"`),key);
    assert.ok(fs.readFileSync('scripts/build-release.js','utf8').includes(`'media/${image}.png'`),key);
    const linking=sources.filter(([rel,html])=>rel!==`hikes/${key}.html`&&new RegExp(`href="/?hikes/${key}\\.html`).test(html)).map(([rel])=>rel);
    assert.ok(linking.length>=3,key+': '+linking);
  }
});
