'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const {build} = require('../scripts/build-hike-pages.js');
const {sitemap} = require('../scripts/build-state-pages.js');
const {decode} = require('../plan-stay.js');
const data = require('../data/hikes/hikes.json');
const {files, urls} = build();
const schema = html => JSON.parse(html.match(/<script type="application\/ld\+json">([^]*?)<\/script>/)[1]);

test('Tahoe pages have self-canonicals, visible sourced answers and only reviewed parking points', () => {
  const hub = files.get('hikes/index.html');
  assert.equal(files.size, 6);
  const xml = sitemap([], urls);
  for (const [rel, html] of files) {
    const url = 'https://kamptrail.com/' + rel.replace('index.html','');
    assert.ok(xml.includes('<loc>' + url + '</loc>'));
    assert.ok(html.includes('<link href="' + url + '" rel="canonical"/>'));
    assert.doesNotMatch(html, /noindex|undefined|synthetic_test_fixture|Codex/);
    assert.equal(html.match(/<h1>/g).length, 1);
    assert.match(html, /Last verified /);
    const plan = decode(html.match(/href="\/(#stay=[^"]+)"/)[1]);
    assert.equal(plan.region, 'south-lake-tahoe');
    assert.deepEqual([plan.primary, plan.backup, plan.rig.lengthFt, plan.day.lengthFt], ['', '', null, null]);
    if (html === hub) {
      assert.equal(schema(html)['@type'], 'CollectionPage');
      assert.equal(new Set(plan.hikes).size, 5);
      continue;
    }
    assert.ok(hub.includes('href="/' + rel + '"'));
    assert.equal(plan.hikes.length, 1);
    const hike = data.hikes[plan.hikes[0]];
    assert.ok(html.includes(hike.name));
    assert.ok(html.includes(hike.distance.evidence[0].url.replaceAll('&','&amp;')));
    const lot = data.arrivals[hike.access.find(a => a.arrival).arrival];
    const [place, trip, faq] = schema(html)['@graph'];
    assert.deepEqual([place,trip,faq].map(x => x['@type']), ['Place','TouristTrip','FAQPage']);
    assert.doesNotMatch(JSON.stringify(schema(html)), /"(?:aggregateRating|ratingValue|reviewRating|rating|distance)"\s*:/i);
    const distance = hike.distance.text + (hike.distance.type === 'unstated' ? ' (one way or round trip not stated)' : '');
    assert.equal(trip.description, hike.name + ' is listed as ' + distance + '. Parking at ' + lot.name + ' · ' +
      (lot.fees.map(f => f.amount || f.text).join(' ') || 'Fee not confirmed'));
    assert.equal(faq.lastReviewed, html.match(/Last verified <time datetime="([^"]+)"/)[1]);
    assert.equal(new Date(faq.dateModified).toISOString().slice(0, 10), faq.dateModified);
    assert.ok(faq.dateModified >= faq.lastReviewed);
    assert.deepEqual([place.geo.latitude, place.geo.longitude], lot.point);
    assert.equal(trip.itinerary.itemListElement[0].item['@id'], place['@id']);
    for (const q of faq.mainEntity) {
      assert.ok(html.includes(q.name));
      assert.ok(html.includes(q.acceptedAnswer.text));
    }
  }
  const bayview = files.get('hikes/cascade-falls.html');
  assert.match(bayview, /site_id%3D%279310%27%20AND%20site_name%3D%27BAYVIEW%20TRAILHEAD%27/);
  assert.match(bayview, /retrieved 2026-12-18/);
  assert.doesNotMatch(bayview, /objectid%3D5070918/);
  assert.match(files.get('hikes/vikingsholm.html'), /No trailers\. Disputed\./);
  assert.match(files.get('hikes/lake-of-the-sky-trail.html'), /one way or round trip not stated/);
  assert.match(files.get('hikes/moraine-trail.html'), /Parking fee applies. Amount unknown/);
});

test('a stale or unreviewed ledger blocks publication without updating the evidence', () => {
  const ledger = structuredClone(require('../docs/hikes/ledger.json'));
  const hike = Object.values(ledger.hikes)[0];
  hike.name = 'Changed without regeneration';
  assert.throws(() => build(ledger), /Stale published hike data/);
  delete hike.review;
  assert.throws(() => build(ledger), /verified without a review/);
});

test('each hike compares sibling guides without changing its selected trail or losing caveats', () => {
  const descriptions = new Set();
  for (const region of ['hike','moab','zion','gunnison']) {
    const {files} = require('../scripts/build-' + region + '-pages.js').build();
    const details = [...files].filter(([,html]) => decode(html.match(/href="\/(#stay=[^"]+)"/)[1]).hikes.length === 1);
    assert.equal(details.length, 5);
    for (const [rel, html] of details) {
      const links = [...html.matchAll(/<a href="\/(hikes\/[^"]+)"/g)].map(m => m[1]).filter(p => details.some(([file]) => file === p));
      assert.deepEqual(links.sort(), details.map(([p]) => p).filter(p => p !== rel).sort());
      const graph = schema(html)['@graph'];
      const trip = graph.find(node => node['@type'] === 'TouristTrip');
      const desc = require('../scripts/build-state-pages.js').helpers.esc(trip.description);
      descriptions.add(desc);
      for (const attr of ['name="description"', 'property="og:description"', 'name="twitter:description"'])
        assert.ok(html.includes('content="' + desc + '" ' + attr), rel + ' ' + attr);
      if (region === 'moab') {
        assert.ok(desc.startsWith(trip.itinerary.name));
        assert.ok(html.includes(graph[0].mainEntity[0].acceptedAnswer.text));
        assert.equal(graph.find(n => n['@type'] === 'WebPage').about.name, 'Arches National Park');
      }
    }
    if (region === 'moab') {
      const html = files.get('hikes/moab-double-arch.html');
      assert.equal(html.match(/Same parking area/g).length, 2);
      assert.match(html, /Separate distance not confirmed/);
    }
    if (region === 'zion') assert.match(files.get('hikes/zion-parus.html'), /Watchman Trail<\/a> · Watchman Trail closed pending repairs/);
    if (region === 'hike') assert.match(files.get('hikes/moraine-trail.html'), /one way or round trip not stated/);
    if (region === 'gunnison') assert.match(files.get('hikes/gunnison-neversink.html'), /map lists 1.0 mi/);
  }
  assert.equal(descriptions.size, 20);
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
  const all=new Map();
  for(const f of ['zion','moab','gunnison'])for(const [k,v] of require(`../scripts/build-${f}-pages.js`).build().files)all.set(k,v);
  assert.equal(all.size,18);
  for(const [rel,html] of all)assert.doesNotMatch(html.replace(/<details[\s\S]*?<\/details>/g,''),/UNKNOWN/,rel);
});
