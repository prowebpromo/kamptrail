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
    const distance = hike.distance.text + (hike.distance.type === 'unstated' ? ' (one way or round trip UNKNOWN)' : '');
    assert.equal(trip.description, hike.name + ' is listed as ' + distance + '. Parking at ' + lot.name + ' · ' +
      (lot.fees.map(f => f.amount || f.text).join(' ') || 'UNKNOWN'));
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
  assert.match(files.get('hikes/lake-of-the-sky-trail.html'), /one way or round trip UNKNOWN/);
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
