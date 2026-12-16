'use strict';
// 2.60.3: the identity link builder proposes links and a review queue. It changes no listing.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {buildLinks, buildFromRepository, normalizedName, sameName, nameContains, agencyOf, recidInWebsite, csv, COLUMNS} = require('../scripts/build-identity-links.js');
const snapshot = require('./fixtures/identity-snapshot.json').search_index_sha256;
const root = path.resolve(__dirname, '..');
const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

const site = (id, name, lat, lng, extra = {}) => ({id, legacy_ids: [], name, states: ['CO'], lat, lng, m: {f: 'unknown', t: 'established'}, ...extra});
const record = (id, lat, lng, properties = {}) => [id, {type: 'Feature', geometry: {type: 'Point', coordinates: [lng, lat]}, properties: {id, ...properties}}];
// One Mile, as published on 2026-12-15: three listings for one Forest Service campground.
const oneMile = () => ({
  sites: [site('ridb:232156', 'ONE MILE', 38.7272222, -106.7591667), site('usfs:33452', 'One Mile Campground - Gunnison RD', 38.728094, -106.758992, {m: {f: 'paid', t: 'established'}}),
    site('osm:way:335221812', 'One Mile Campground', 38.7286671, -106.7573112)],
  records: new Map([record('ridb:232156', 38.7272222, -106.7591667, {facility_id: '232156'}), record('usfs:33452', 38.728094, -106.758992),
    record('osm:way:335221812', 38.7286671, -106.7573112, {operator: 'United States Forest Service', website: 'https://www.fs.usda.gov/recarea/gmug/recarea/?recid=33452'})]),
  infra: {keys: {33452: '9391.001191'}, sites: {'9391.001191': {rec1stop_id: '232156', name: 'One Mile Campground', type: 'CAMPGROUND'}}}
});

test('One Mile: the Forest Service key links the recreation area to its Recreation.gov facility', () => {
  const result = buildLinks(oneMile());
  assert.equal(result.tier1.length, 1);
  const link = result.tier1[0];
  assert.deepEqual([link.usfs_record, link.ridb_record, link.host, link.absorbed, link.ids_that_would_move], ['usfs:33452', 'ridb:232156', 'ridb:232156', 'usfs:33452', ['usfs:33452']]);
  assert.deepEqual([link.evidence.infra_cn, link.evidence.rec1stop_id, link.evidence.distance_m], ['9391.001191', '232156', 98]);
  assert.deepEqual(result.held, []);
  // The OpenStreetMap element is a candidate for review, never an automatic link.
  const rows = Object.fromEntries(result.queue.map(row => [row.first + '|' + row.second, row]));
  assert.equal(rows['ridb:232156|usfs:33452'].rule_outcome, 'covered by a Tier 1 link');
  const osm = rows['osm:way:335221812|usfs:33452'];
  assert.equal(osm.basis, 'osm_website_names_recreation_area + same_name_within_1km');
  assert.equal(osm.evidence_beyond_name_and_distance, 'osm:way:335221812 website names recid 33452 ; both name usfs');
  // The Tier 1 partner is not a rival third listing.
  assert.equal(osm.tests_failed, '');
  assert.equal(rows['osm:way:335221812|ridb:232156'].evidence_beyond_name_and_distance, 'none');
  assert.ok(result.queue.every(row => row.decision === '' && row.decided_by === ''));
});

test('a name and a nearby point alone never make a Tier 1 link', () => {
  const data = oneMile();
  data.infra = {keys: {}, sites: {}};
  const result = buildLinks(data);
  assert.deepEqual(result.tier1, []);
  assert.equal(result.queue.length, 3);
  data.infra = {keys: {33452: '9391.001191'}, sites: {}};
  assert.deepEqual(buildLinks(data).tier1, []);
  data.infra = {keys: {33452: '9391.001191'}, sites: {'9391.001192': {rec1stop_id: '232156', name: '', type: ''}}};
  assert.deepEqual(buildLinks(data).tier1, []);
});

test('guards hold a link for review', () => {
  let data = oneMile();
  data.records.set(...record('ridb:232156', 38.75, -106.7591667));
  let result = buildLinks(data);
  assert.deepEqual(result.tier1, []);
  assert.match(result.held[0].reasons.join(), /apart, over the 2000 m guard/);

  data = oneMile();
  data.sites.push(site('usfs:99999', 'One Mile Group Site', 38.7281, -106.7590));
  data.records.set(...record('usfs:99999', 38.7281, -106.7590));
  data.infra.keys[99999] = '9391.001191';
  result = buildLinks(data);
  assert.deepEqual(result.tier1, []);
  assert.equal(result.held.length, 2);
  assert.match(result.held.find(row => row.usfs_record === 'usfs:33452').reasons.join(), /INFRA site 9391\.001191 is also named by usfs:99999/);

  data = oneMile();
  data.sites[1].legacy_ids = ['ridb:777'];
  result = buildLinks(data);
  assert.deepEqual(result.tier1, []);
  assert.match(result.held[0].reasons.join(), /2 different Recreation\.gov facilities: ridb:232156 ridb:777/);
});

test('records already in one listing are counted, not linked again', () => {
  const data = oneMile();
  data.sites = [site('ridb:232156', 'ONE MILE', 38.7272222, -106.7591667, {legacy_ids: ['usfs:33452']})];
  const result = buildLinks(data);
  assert.deepEqual([result.tier1.length, result.stats.tier1.already_one_listing], [0, 1]);
});

test('a BLM point is never linked and never a candidate', () => {
  const data = oneMile();
  data.sites.push(site('blm-site:fadba210-33dd-4727-a096-85ee809999e2', 'One Mile Campground', 38.7281, -106.7590, {m: {f: 'free', t: 'dispersed'}}),
    site('blm-site:b1e7ffce-ed77-437d-af7d-f2dd2dd1046e', 'One Mile Campground', 38.7282, -106.7590, {m: {f: 'free', t: 'dispersed'}}));
  const result = buildLinks(data);
  assert.ok(!JSON.stringify(result).includes('blm-site:'));
  assert.equal(result.tier1.length, 1);
  // The BLM points are not rival third listings either: the queue is unchanged by them.
  assert.deepEqual(result.queue, buildLinks(oneMile()).queue);
  // A listing that hosts a BLM point is held out of Tier 1.
  const hosted = oneMile();
  hosted.sites[1].legacy_ids = ['blm-site:fadba210-33dd-4727-a096-85ee809999e2'];
  assert.deepEqual(buildLinks(hosted).tier1, []);
  assert.match(buildLinks(hosted).held[0].reasons.join(), /BLM point listing is never linked/);
});

test('the five tests are reported on each candidate', () => {
  const pair = (a, b, recordsA = {}, recordsB = {}) => buildLinks({sites: [a, b], records: new Map([record(a.id, a.lat, a.lng, recordsA), record(b.id, b.lat, b.lng, recordsB)]), infra: {keys: {}, sites: {}}}).queue;
  let [row] = pair(site('osm:node:1', 'Pine Flat Campground', 40, -105), site('osm:node:2', 'Pine Flat', 40.001, -105), {operator: 'USFS'}, {operator: 'Bureau of Land Management'});
  assert.equal(row.tests_failed, '3 the records name different agencies or operators');
  assert.equal(row.rule_outcome, 'not merged');
  [row] = pair(site('osm:node:1', 'Pine Flat', 40, -105, {m: {f: 'free', t: 'dispersed'}}), site('osm:node:2', 'Pine Flat', 40.001, -105, {m: {f: 'paid', t: 'established'}}));
  assert.equal(row.tests_failed, '5 type dispersed against established ; 5 fee free against paid');
  [row] = pair(site('osm:node:1', 'Pine Flat', 40, -105, {m: {f: 'unknown', t: 'established'}}), site('osm:node:2', 'Pine Flat', 40.001, -105, {m: {f: 'paid', t: 'established'}}));
  assert.deepEqual([row.tests_failed, row.rule_outcome, row.evidence_beyond_name_and_distance], ['', 'passes the five tests', 'none']);
  assert.deepEqual(pair(site('osm:node:1', 'Pine Flat', 40, -105), site('osm:node:2', 'Pine Flat', 40.0091, -105)), []);
  const three = buildLinks({sites: [site('osm:node:1', 'Pine Flat', 40, -105), site('osm:node:2', 'Pine Flat', 40.001, -105), site('osm:node:3', 'Pine Flat Campground', 40.03, -105)], records: new Map(), infra: {keys: {}, sites: {}}}).queue;
  assert.equal(three.length, 1);
  assert.equal(three[0].tests_failed, '4 another listing with this name within 5 km: osm:node:3');
  // A website naming the recreation area makes a candidate even when the names differ. It fails test 1.
  const web = buildLinks({sites: [site('osm:node:1', 'Lower Camp', 40, -105), site('usfs:5', 'Pine Flat Campground', 40.001, -105)],
    records: new Map([record('osm:node:1', 40, -105, {website: 'https://www.fs.usda.gov/recarea/x/recarea/?recid=5'})]), infra: {keys: {}, sites: {}}}).queue;
  assert.deepEqual([web.length, web[0].basis, web[0].tests_failed], [1, 'osm_website_names_recreation_area', '1 names differ']);
});

test('the result does not depend on read order', () => {
  const data = oneMile();
  data.sites.push(site('osm:node:9', 'Pine Flat', 40, -105), site('osm:node:8', 'Pine Flat Campground', 40.001, -105), site('usfs:7', 'Aspen Campground - Paonia RD', 39, -107), site('ridb:70', 'ASPEN', 39.0005, -107));
  data.infra.keys[7] = '1.5'; data.infra.sites['1.5'] = {rec1stop_id: '70', name: 'Aspen', type: 'CAMPGROUND'};
  data.records.set(...record('usfs:7', 39, -107)); data.records.set(...record('ridb:70', 39.0005, -107));
  const forward = JSON.stringify(buildLinks(data));
  const reversed = {sites: [...data.sites].reverse(), records: new Map([...data.records].reverse()), infra: {keys: Object.fromEntries(Object.entries(data.infra.keys).reverse()), sites: Object.fromEntries(Object.entries(data.infra.sites).reverse())}};
  assert.equal(JSON.stringify(buildLinks(reversed)), forward);
  assert.equal(JSON.parse(forward).tier1.length, 2);
});

// Codex round 1, finding 1. San Antonio: usfs:83135 is already a member of ridb:233390, and usfs:75816 names the same INFRA site.
test('a rival claim is counted even when the first claimant is already joined', () => {
  const base = order => {
    const sites = [site('ridb:233390', 'SAN ANTONIO CAMPGROUND', 35.886, -106.647, {legacy_ids: ['usfs:83135']}), site('usfs:75816', 'San Antonio Group Campground', 35.8862, -106.6473)];
    const keys = [['83135', '5022.002531'], ['75816', '5022.002531']];
    return {sites: order ? sites : [...sites].reverse(), records: new Map([record('ridb:233390', 35.886, -106.647), record('usfs:83135', 35.8861, -106.647), record('usfs:75816', 35.8862, -106.6473)]),
      infra: {keys: Object.fromEntries(order ? keys : [...keys].reverse()), sites: {'5022.002531': {rec1stop_id: '233390', name: 'San Antonio', type: 'CAMPGROUND'}}}};
  };
  for (const order of [true, false]) {
    const result = buildLinks(base(order));
    assert.deepEqual(result.tier1, []);
    assert.equal(result.stats.tier1.already_one_listing, 1);
    assert.deepEqual(result.held.map(row => [row.usfs_record, row.absorbed, row.reasons]), [['usfs:75816', 'usfs:75816',
      ['INFRA site 5022.002531 is also named by usfs:83135', 'Recreation.gov facility 233390 is also named by usfs:83135']]]);
    // Two different INFRA sites that name one facility are rivals too.
    const two = base(order);
    two.infra.keys['75816'] = '5022.999';
    two.infra.sites['5022.999'] = {rec1stop_id: '233390', name: 'San Antonio Group', type: 'GROUP CAMPGROUND'};
    const second = buildLinks(two);
    assert.deepEqual(second.tier1, []);
    assert.deepEqual(second.held.map(row => row.reasons), [['Recreation.gov facility 233390 is also named by usfs:83135']]);
    assert.equal(second.stats.tier1.already_one_listing, 1);
  }
  assert.equal(JSON.stringify(buildLinks(base(true))), JSON.stringify(buildLinks(base(false))));
  // The earlier join is untouched, and a single claimant still links.
  assert.equal(buildLinks(oneMile()).tier1.length, 1);
});

// Finding 3. The distance guard reads the two linked records' own points, never the host's.
test('a record without coordinates of its own is held, and a host position never stands in', () => {
  const hosted = (usfsPoint, ridbPoint = [40.001, -105]) => {
    const records = new Map([record('osm:way:10', 40, -105), record('ridb:2', ...ridbPoint)]);
    if (usfsPoint) records.set('usfs:1', usfsPoint);
    return buildLinks({sites: [site('osm:way:10', 'Pine Flat Campground', 40, -105, {legacy_ids: ['usfs:1']}), site('ridb:2', 'PINE FLAT', 40.001, -105)], records,
      infra: {keys: {1: '7.1'}, sites: {'7.1': {rec1stop_id: '2', name: 'Pine Flat', type: 'CAMPGROUND'}}}});
  };
  const point = (lat, lng) => ({type: 'Feature', geometry: {type: 'Point', coordinates: [lng, lat]}, properties: {id: 'usfs:1'}});
  for (const missing of [null, {type: 'Feature', geometry: null, properties: {id: 'usfs:1'}}, {type: 'Feature', geometry: {type: 'Point', coordinates: ['-105', '40']}, properties: {}},
    {type: 'Feature', geometry: {type: 'Point', coordinates: [-105, 140]}, properties: {}}, {type: 'Feature', geometry: {type: 'Point', coordinates: [0, 0]}, properties: {}}, point(NaN, -105)]) {
    const result = hosted(missing);
    assert.deepEqual(result.tier1, []);
    assert.equal(result.held[0].evidence.distance_m, null);
    assert.deepEqual(result.held[0].reasons, ['usfs:1 has no coordinates of its own, so the distance guard cannot be applied']);
  }
  // The member's real point is 3.3 km away under a host that sits 111 m away.
  const far = hosted(point(40.03, -105));
  assert.deepEqual(far.tier1, []);
  assert.match(far.held[0].reasons.join(), /^the two records are 3225 m apart, over the 2000 m guard$/);
  const near = hosted(point(40.0005, -105));
  assert.deepEqual([near.tier1.length, near.tier1[0].evidence.distance_m, near.held.length], [1, 56, 0]);
  assert.match(hosted(point(40.0005, -105), [undefined, undefined]).held[0].reasons.join(), /ridb:2 has no coordinates of its own/);
});

// Finding 4. Quaking Aspen and Peterson Prairie: a held Tier 1 pair that also passes the five tests.
test('the review queue shows a Tier 1 hold on the same pair, in either order', () => {
  const build = (osmId) => buildLinks({
    sites: [site(osmId, 'Quaking Aspen Campground', 36.12, -118.547, {legacy_ids: ['usfs:79812']}), site('ridb:232827', 'QUAKING ASPEN', 36.1205, -118.547), site('usfs:79813', 'Quaking Aspen Cabin', 36.2, -118.547)],
    records: new Map([record('usfs:79812', 36.12, -118.547), record('ridb:232827', 36.1205, -118.547), record('usfs:79813', 36.2, -118.547)]),
    infra: {keys: {79812: '1.1', 79813: '1.2'}, sites: {'1.1': {rec1stop_id: '232827', name: 'Quaking Aspen', type: 'CAMPGROUND'}, '1.2': {rec1stop_id: '232827', name: 'Quaking Aspen Cabin', type: 'LOOKOUT/CABIN'}}}});
  // osm:node sorts before ridb. zzz: sorts after it. The flag follows the pair, not its order.
  for (const id of ['osm:node:6872498677', 'zzz:1']) {
    const result = build(id);
    assert.deepEqual(result.tier1, []);
    assert.equal(result.held.length, 2);
    const row = result.queue.find(candidate => [candidate.first, candidate.second].includes(id) && [candidate.first, candidate.second].includes('ridb:232827'));
    assert.equal(row.tier1_hold, 'yes');
    assert.match(row.tier1_hold_reasons, /Recreation\.gov facility 232827 is also named by usfs:79813/);
    assert.equal(row.tier1_hold_with_another_listing, 'ridb:232827 with usfs:79813');
    // The five-test result is reported as before, and nothing is decided.
    assert.deepEqual([row.rule_outcome, row.tests_failed, row.decision, row.tier1_link], ['passes the five tests', '', '', '']);
    assert.equal(result.stats.tier2.with_tier1_hold_on_the_pair, 1);
  }
  const clean = buildLinks(oneMile()).queue;
  assert.ok(clean.every(row => row.tier1_hold === '' && row.tier1_hold_reasons === '' && row.tier1_hold_with_another_listing === ''));
});

test('a Forest Service link is agency evidence only on the agency host', () => {
  const ids = website => recidInWebsite({website});
  assert.deepEqual(ids('https://example.com/www.fs.usda.gov/recarea/x/recarea/?recid=33452'), []);
  assert.deepEqual(ids('https://example.com/?next=https://www.fs.usda.gov/recarea/x/recarea/?recid=33452'), []);
  assert.deepEqual(ids('https://www.fs.usda.gov.example.com/recarea/x/recarea/?recid=33452'), []);
  assert.deepEqual(ids('https://www.fs.usda.gov@example.com/recarea/?recid=33452'), []);
  assert.deepEqual(ids('ftp://www.fs.usda.gov/recarea/?recid=33452'), []);
  assert.deepEqual(ids('https://www.fs.usda.gov/recarea/hmnf/recreation/recarea/?recid=18840='), []);
  assert.deepEqual(ids('https://www.fs.usda.gov/activity/arp/recreation/camping-cabins/?recid=28024&actid=29'), []);
  assert.deepEqual(ids('https://www.fs.usda.gov/recarea/x/recarea/?recid=033452'), []);
  assert.deepEqual(ids('not a url'), []);
  assert.deepEqual(ids('www.fs.usda.gov/recarea/gmug/recarea/?recid=33452'), ['33452']);
  assert.deepEqual(ids('http://fs.usda.gov/recarea/gmug/recarea/?RecID=33452'), ['33452']);
  assert.deepEqual(ids('https://www.fs.usda.gov/recarea/gmfl/recarea/?recid=64911;https://usfs-public.app.box.com/s/abc'), ['64911']);
  assert.deepEqual(ids('https://www.fs.usda.gov/recarea/gmug/recarea/33452'), ['33452']);
});

// Codex round 1 on PR #245, finding 1. Shady Pines: the recreation area's key points at the Antelope site, and the
// agency maps a separate Shady Pines site with no facility id 143 m away.
const shadyPines = () => ({
  sites: [site('usfs:5032', 'Shady Pines Campground', 44.336436, -116.188793), site('ridb:232016', 'Antelope (Boise National Forest, ID)', 44.3352778, -116.185)],
  records: new Map([record('usfs:5032', 44.336436, -116.188793, {name: 'Shady Pines Campground'}), record('ridb:232016', 44.3352778, -116.185, {name: 'Antelope (Boise National Forest, ID)'})]),
  infra: {keys: {5032: '5271.002731'}, sites: {'5271.002731': {rec1stop_id: '232016', site_name: 'ANTELOPE CAMPGROUND', public_site_name: 'Antelope (Boise National Forest, ID)', type: 'CAMPGROUND', lat: 44.33622, lng: -116.18847}},
    nearby_camping_sites: {'5271.002731': [{site_cn: '45262010602', rec1stop_id: '', site_name: 'SHADY PINES CAMPGROUND', public_site_name: 'Shady Pines Campground', type: 'CAMPGROUND', lat: 44.3375, lng: -116.18857, distance_m: 143},
      {site_cn: '5581.002731', rec1stop_id: '', site_name: 'CARTWRIGHT RIDGE CAMPGROUND', public_site_name: 'Cartwright Ridge Campground', type: 'CAMPGROUND', lat: 44.33397, lng: -116.19156, distance_m: 351}]}}
});
test('Shady Pines: a separately mapped site with the recreation area name holds the link, in either order', () => {
  for (const reverse of [false, true]) {
    const data = shadyPines();
    if (reverse) { data.sites.reverse(); data.records = new Map([...data.records].reverse()); data.infra.nearby_camping_sites['5271.002731'].reverse(); }
    const result = buildLinks(data);
    assert.deepEqual(result.tier1, []);
    assert.deepEqual(result.held.map(row => [row.usfs_record, row.ridb_record, row.reasons]), [['usfs:5032', 'ridb:232016',
      ['the Forest Service maps a separate site named for this recreation area: INFRA 45262010602 "Shady Pines Campground", 143 m from the linked site, no Recreation.gov facility']]]);
    assert.deepEqual(result.held[0].evidence.infra_site_name_internal, 'ANTELOPE CAMPGROUND');
  }
  // Without the neighbouring site the link is still not automatic: the names do not agree.
  const alone = shadyPines();
  delete alone.infra.nearby_camping_sites;
  const [link] = buildLinks(alone).tier1;
  assert.equal(link.automatic, false);
  assert.deepEqual(link.not_automatic_reasons, ['names differ: Forest Service "Shady Pines Campground" against Recreation.gov "Antelope (Boise National Forest, ID)"',
    'the linked INFRA site is named "ANTELOPE CAMPGROUND" and "Antelope (Boise National Forest, ID)", not "Shady Pines Campground"']);
  // A recorded review hold keeps the pair held whatever the agency rows say later.
  const cleared = shadyPines();
  delete cleared.infra.nearby_camping_sites;
  for (const key of ['site_name', 'public_site_name']) cleared.infra.sites['5271.002731'][key] = 'Shady Pines Campground';
  cleared.sites[1].name = 'SHADY PINES'; cleared.records.get('ridb:232016').properties.name = 'SHADY PINES';
  assert.equal(buildLinks(cleared).tier1[0].automatic, true, 'fixture: without the hold this pair would be automatic');
  const held = buildLinks({...cleared, reviewHolds: [{usfs_record: 'usfs:5032', ridb_record: 'ridb:232016', reason: 'Two sites share the key.', recorded_on: '2026-12-16'}]});
  assert.deepEqual([held.tier1, held.held[0].reasons], [[], ['review hold recorded 2026-12-16: Two sites share the key.']]);
});

test('an ordinary abbreviation, plural, spacing or district suffix is the same name; another word is not', () => {
  for (const [a, b] of [['One Mile Campground - Gunnison RD', 'ONE MILE'], ['FRENCHMAN FAMILY CG.', 'Frenchman Campground'], ['Antelope (Boise National Forest, ID)', 'ANTELOPE CAMPGROUND'],
    ['Printer Boy', 'PRINTERBOY'], ['Lower Twin Lakes', 'LOWER TWIN LAKE CAMPGROUND'], ['Big Mtn Cg', 'Big Mountain Campground'], ["Miner's Camp", 'MINERS CAMPGROUND'],
    ['Lake Harriet Campground/Day Use', 'Lake Harriet Campground'], ['Cold Springs Campground (Group ONLY)', 'COLD SPRINGS GROUP CAMPGROUND']]) assert.ok(sameName(a, b), a + ' | ' + b);
  for (const [a, b] of [['Shady Pines Campground', 'ANTELOPE CAMPGROUND'], ['Hard Rock Group Campground', 'HARD ROCK CAMPGROUND'], ['Big Cove Campground', 'FRENCHMAN FAMILY CG.'],
    ['Silver Creek Campground', 'PEACE VALLEY GROUP CAMPGROUND'], ['Cedar Flat Group Camps', 'FERGUSON GROUP CG'], ['Camp 3', 'Camp 4'], ['', 'Campground'], ['Upper Pines', 'Lower Pines']]) assert.ok(!sameName(a, b), a + ' | ' + b);
  assert.ok(nameContains('PRINTERBOY', 'Printerboy Group Campground') && !nameContains('FRENCHMAN FAMILY CG.', 'Big Cove Campground'));
  // One Mile stays automatic with the agency's real spellings.
  const data = oneMile();
  data.infra.sites['9391.001191'] = {rec1stop_id: '232156', site_name: 'ONE MILE', public_site_name: 'One Mile Campground', type: 'CAMPGROUND', lat: 38.7272, lng: -106.7592};
  assert.equal(buildLinks(data).tier1[0].automatic, true);
  // Two campgrounds published at one Recreation.gov coordinate (Spruce and Ponderosa at Lake Isabel): merging would
  // send both to the same point and drop the Forest Service's distinct points, so the link waits for a person.
  const twins = oneMile();
  twins.sites.push(site('ridb:999', 'OTHER GROUP', 38.7272222, -106.7591667));
  for (const order of [twins.sites, [...twins.sites].reverse()]) {
    const [waiting] = buildLinks({...twins, sites: order}).tier1;
    assert.deepEqual([waiting.automatic, waiting.not_automatic_reasons], [false, ['ridb:232156 shares its exact point with ridb:999']]);
  }
  // Beyond 500 m the merge would drop a point that may be the better one (Rattin, Crags), so the link waits.
  const apart = oneMile();
  apart.records.set(...record('usfs:33452', 38.7320, -106.7591667));
  assert.deepEqual(buildLinks(apart).tier1.map(row => [row.automatic, row.not_automatic_reasons.map(text => text.replace(/\d+\.\d m/, 'N m'))]), [[false, ['the Forest Service point is N m from the Recreation.gov point, over the 500 m limit, and merging would drop it']]]);
  apart.records.set(...record('usfs:33452', 38.7316, -106.7591667));
  assert.deepEqual(buildLinks(apart).tier1.map(row => [row.automatic, row.evidence.distance_m]), [[true, 487]]);
  // A site whose public name is a different place waits for a person, even when the internal name agrees (Frenchman).
  data.infra.sites['9391.001191'].public_site_name = 'Big Cove Campground';
  const [link] = buildLinks(data).tier1;
  assert.deepEqual([link.automatic, link.not_automatic_reasons], [false, ['the linked INFRA site has two names: "ONE MILE" and "Big Cove Campground"']]);
});

test('names, agencies, websites and spreadsheet cells', () => {
  assert.equal(normalizedName('One Mile Campground - Gunnison RD'), 'one mile');
  assert.equal(normalizedName('ONE MILE'), 'one mile');
  assert.equal(normalizedName('Twin Lakes - East Campground'), 'twin lakes east');
  assert.equal(normalizedName('Campground'), '');
  assert.notEqual(normalizedName('One Mile Group Campground'), normalizedName('One Mile Campground'));
  assert.equal(agencyOf('osm:node:1', {operator: 'National Parks Service'}).agency, 'nps');
  assert.equal(agencyOf('osm:node:1', {operator: 'KOA'}).agency, 'other:koa');
  assert.equal(agencyOf('osm:node:1', {}).agency, null);
  assert.equal(agencyOf('ridb:1', {}).agency, null);
  assert.equal(agencyOf('usfs:1', {operator: 'Grand Mesa'}).agency, 'usfs');
  assert.deepEqual(recidInWebsite({website: 'https://www.fs.usda.gov/recarea/gmug/recarea/?recid=33452'}), ['33452']);
  assert.deepEqual(recidInWebsite({website: 'https://example.com/?recid=33452'}), []);
  assert.deepEqual(recidInWebsite({website: 'https://notfs.usda.gov.example.com/?recid=33452'}), []);
  const text = csv([{first: '=1+1', second: 'a,b', name_first: 'say "hi"', name_second: '@x'}]);
  assert.equal(text.split('\n')[0], COLUMNS.join(','));
  assert.ok(text.split('\n')[1].startsWith('\'=1+1,"a,b","say ""hi""",\'@x,'));
});

test('the saved links and queue match the saved catalogue', () => {
  const linksText = fs.readFileSync(path.join(root, 'docs/identity/tier1-links.json'), 'utf8'), links = JSON.parse(linksText);
  const queueText = fs.readFileSync(path.join(root, 'docs/identity/review-queue-2.60.0.csv'), 'utf8');
  const indexText = fs.readFileSync(path.join(root, 'data/campsites/search-index.json'), 'utf8'), index = JSON.parse(indexText);
  assert.ok(!linksText.includes('blm-site:') && !queueText.includes('blm-site:'));
  // Expectations that name particular listings hold for the recorded catalogue snapshot only.
  if (sha256(indexText) === snapshot) {
    // One Mile was a Tier 1 link in 2.60.3. The ledger applied it in 2.60.4, so the link is no longer proposed.
    assert.equal(links.tier1.find(row => row.usfs_record === 'usfs:33452'), undefined);
    // The OpenStreetMap element and Stevens Creek still wait for a person.
    // 2.60.5 merged the One Mile OpenStreetMap element by a recorded Tier 2 decision. Stevens Creek still waits.
    assert.ok(!queueText.includes('\nosm:way:335221812,'));
    assert.deepEqual(index.sites.find(row => row.id === 'ridb:232156').legacy_ids, ['osm:way:335221812', 'usfs:33452']);
    assert.ok(queueText.includes('\nosm:way:369742932,ridb:234055,'));
    // Shady Pines and Steel Bridge stay held through regeneration, with their reasons.
    const shady = links.held.find(row => row.usfs_record === 'usfs:5032'), steel = links.held.find(row => row.usfs_record === 'usfs:73971');
    assert.equal(shady.ridb_record, 'ridb:232016');
    assert.ok(shady.reasons.some(text => /^review hold recorded 2026-12-16/.test(text)) && shady.reasons.some(text => /INFRA 45262010602 "Shady Pines Campground", 143 m from the linked site, no Recreation\.gov facility/.test(text)));
    assert.ok(steel.reasons.some(text => /^review hold recorded 2026-12-16: Individual fee review/.test(text)));
    // The four pairs the owner named on 2026-12-16, and Rattin and Crags from Codex's addendum, are held by recorded review holds.
    for (const [usfsId, ridbId] of [['usfs:12795', 'ridb:233805'], ['usfs:12776', 'ridb:233804'], ['usfs:6773', 'ridb:233263'], ['usfs:20274', 'ridb:273816'], ['usfs:60831', 'ridb:232774'], ['usfs:65218', 'ridb:232367']]) {
      const row = links.held.find(held => held.usfs_record === usfsId);
      assert.equal(row.ridb_record, ridbId);
      assert.ok(row.reasons.some(text => /^review hold recorded 2026-12-16/.test(text)), usfsId);
      assert.ok(index.sites.some(site => site.id === usfsId) && index.sites.some(site => site.id === ridbId), usfsId + ' and ' + ridbId + ' stay separate listings');
    }
    // The two review leads wait for a person and are not merged.
    for (const id of ['usfs:11192', 'usfs:5046']) { const lead = links.tier1.find(row => row.usfs_record === id); assert.equal(lead.automatic, false); assert.ok(lead.not_automatic_reasons.some(text => /^the linked INFRA site has two names/.test(text))); }
  }
  // Nothing left to propose is automatic: every automatic link is in the ledger.
  assert.ok(links.tier1.every(row => row.automatic === false && row.not_automatic_reasons.length));
  // Each link names two different listings, once.
  const used = links.tier1.flatMap(row => [row.host, row.absorbed]);
  assert.equal(new Set(used).size, used.length);
  // A refresh of the catalogue or of the keys makes the saved files a dated snapshot. Until then they must be exactly what the builder writes.
  const infraText = fs.readFileSync(path.join(root, 'data/sources/usfs-infra-keys.json'), 'utf8');
  if (links.inputs.search_index_sha256 === sha256(indexText) && links.inputs.usfs_infra_keys_sha256 === sha256(infraText)) {
    const fresh = buildFromRepository(root);
    assert.equal(fresh.links, linksText);
    assert.equal(fresh.queue, queueText);
    const listed = new Set(index.sites.map(row => row.id));
    for (const id of used) assert.ok(listed.has(id), id);
  }
});
