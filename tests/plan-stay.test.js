'use strict';
// 2.63.0 MVP: Plan a stay state, share link, and the campground list from the real release data.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
global.DataQuality = require('../data-quality.js');
const S = require('../plan-stay.js');
const DQ = global.DataQuality;
const hikes = require('../data/hikes/hikes.json');
const plan = {region: 'south-lake-tahoe', rig: {type: 'fifth_wheel', lengthFt: 35, hookups: []}, day: {kind: 'pickup', lengthFt: 17, towing: false},
  primary: 'ridb:232769', backup: 'ridb:232768', hikes: Object.keys(hikes.hikes)};

test('the share link round-trips both vehicles, both bases and five hikes, and holds nothing else', () => {
  const link = S.encode(plan);
  assert.match(link, /^stay=[A-Za-z0-9_-]+$/);
  const back = S.decode('#' + link);
  assert.deepEqual(back, S.clean(plan));
  assert.equal(back.hikes.length, 5);
  const raw = Buffer.from(link.slice(5).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();
  assert.doesNotMatch(raw, /savedAt|name|email|token|lat|lng|@/i);
  assert.ok(raw.length < 400, raw.length);
});

test('a damaged or hostile link is refused or cleaned, never trusted', () => {
  assert.equal(S.decode('#stay=%%%'), null);
  assert.equal(S.decode('#site=ridb:1'), null);
  assert.equal(S.decode('#stay=' + 'A'.repeat(4000)), null);
  const evil = 'stay=' + Buffer.from(JSON.stringify([1, '../x', 'tank', 9999, ['electric', 'lava'], 'rocket', -5, 1, '<script>', 'ridb:1', Array(9).fill('hike:a:b')])).toString('base64url');
  // 2.66.1: invalid vehicle fields (kind, length, towing flag) refuse the link instead of loosening the vehicle.
  assert.equal(S.decode(evil), null);
  const cleaned = 'stay=' + Buffer.from(JSON.stringify([1, '../x', 'tank', null, ['electric', 'lava'], 'pickup', null, 1, '<script>', 'ridb:1', Array(9).fill('hike:a:b')])).toString('base64url');
  const p = S.decode(cleaned);
  assert.deepEqual(p, {v: 1, region: '', rig: {type: 'fifth_wheel', lengthFt: null, hookups: ['electric']}, day: {kind: 'pickup', lengthFt: null, towing: true}, primary: '', backup: 'ridb:1', hikes: ['hike:a:b']});
});

test('backup never equals base, at most five hikes, and the day vehicle never changes the campsite criteria', () => {
  assert.equal(S.clean({...plan, backup: plan.primary}).backup, '');
  assert.equal(S.clean({...plan, hikes: [...plan.hikes, 'hike:x:y', 'hike:x:z']}).hikes.length, 5);
  assert.deepEqual(S.criteria(S.clean({...plan, day: {kind: 'car', lengthFt: 15}})), S.criteria(S.clean(plan)));
});

const Routes = {miles: (a, b) => { const R = 3958.8, r = x => x * Math.PI / 180, dLat = r(b[1] - a[1]), dLng = r(b[0] - a[0]);
      return 2 * R * Math.asin(Math.sqrt(Math.sin(dLat / 2) ** 2 + Math.cos(r(a[1])) * Math.cos(r(b[1])) * Math.sin(dLng / 2) ** 2)); },
  indexFeature: (row, table) => DQ.attachSiteDetails({type: 'Feature', geometry: {type: 'Point', coordinates: [row.lng, row.lat]}, properties: {id: row.id, name: row.name, facility_id: row.m?.c || null, type: row.m?.t}}, table)};
const campgrounds = (sites, details) => S.campgroundsIn(hikes.regions['south-lake-tahoe'], {sites}, details, S.clean(plan), {DataQuality: DQ, Routes});

test('South Lake Tahoe from a frozen inventory: 35 ft fifth wheel, no hookups, exact counts', () => {
  const {sites, facilities} = require('./fixtures/south-lake-tahoe-inventory.json');
  const camps = campgrounds(sites, facilities);
  const by = Object.fromEntries(camps.map(c => [c.id, c.result]));
  assert.equal(by['ridb:232769']?.qualifying, 51, 'Fallen Leaf');
  assert.equal(by['ridb:232768']?.qualifying, 6, 'Nevada Beach');
  assert.equal(by['ridb:232874']?.qualifying, 16, 'William Kent');
  assert.equal(camps[0].result.state === 'fits' || camps[0].result.state === 'caveat', true, 'documented matches first');
});

test('South Lake Tahoe from the current data: every count comes from that campground\'s own current site list', () => {
  const {sites} = JSON.parse(fs.readFileSync('data/campsites/search-index.json', 'utf8'));
  const {facilities} = JSON.parse(fs.readFileSync('data/campsites/ridb-sites.json', 'utf8'));
  const camps = campgrounds(sites, facilities), rows = new Map(sites.map(row => [row.id, row]));
  assert.ok(camps.length > 0);
  const documented = camps.filter(c => ['fits', 'caveat'].includes(c.result.state));
  assert.ok(documented.length > 0, 'the area still lists sites for this rig');
  assert.deepEqual(camps.slice(0, documented.length), documented, 'documented matches first');
  for (const c of camps) {
    assert.ok(c.miles <= hikes.regions['south-lake-tahoe'].radius_mi, c.id);
    const listed = facilities[rows.get(c.id).m.c];
    if (!listed) { assert.ok(!documented.includes(c), c.id + ' has no site list to document a match'); continue; }
    // The same campground alone, from its own row and site list, gives the same count.
    const [alone] = campgrounds([rows.get(c.id)], {[rows.get(c.id).m.c]: listed});
    assert.deepEqual([alone.result.state, alone.result.qualifying], [c.result.state, c.result.qualifying], c.id);
    if (documented.includes(c)) { assert.ok(c.result.qualifying > 0, c.id); assert.match(c.text, new RegExp('(^|\\D)' + c.result.qualifying + ' site'), c.id); }
  }
});

test('every Plan a stay and excursion string has Spanish and French text', () => {
  const fs = require('node:fs'), vm = require('node:vm');
  const src = fs.readFileSync('plan-stay.js', 'utf8') + fs.readFileSync('excursions.js', 'utf8');
  const keys = new Set([...src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'/g)].map(m => m[1].replace(/\\'/g, "'")));
  const ctx = {}; ctx.window = ctx; vm.createContext(ctx);
  for (const f of ['locale-es.js', 'locale-fr.js']) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx);
  for (const [name, pack] of [['es', ctx.KampTrailI18nEs], ['fr', ctx.KampTrailI18nFr]]) {
    const missing = [...keys].filter(k => !Object.hasOwn(pack.messages, k));
    assert.deepEqual(missing, [], `${name} is missing planner strings`);
  }
});

test('an optional real calendar date round-trips in the stay hash without changing legacy links', () => {
  const raw = [1, plan.region, plan.rig.type, 35, [], 'pickup', 17, 0, plan.primary, plan.backup, plan.hikes];
  const hash = a => 'stay=' + Buffer.from(JSON.stringify(a)).toString('base64url');
  assert.equal(S.encode(plan), hash(raw));
  const dated = {...plan, tripDate:'2028-02-29'};
  assert.deepEqual(S.decode('#' + S.encode(dated)), S.clean(dated));
  assert.equal(S.decode(S.encode(dated)).tripDate, dated.tripDate);
  for (const bad of ['2027-02-29', '2027-13-05', '2027-04-31', 'tomorrow', [], null]) {
    assert.equal(S.clean({...plan, tripDate: bad}).tripDate, undefined);
    assert.equal(S.decode(hash([...raw, bad])), null);
  }
});

test('Zion passenger estimates never use the trailer, a centroid or an unreviewed parking lot',()=>{
  const Z=require('../scripts/zion-access.js'), {records,trails}=Z.catalog;
  const rounded=S.decode(S.encode({region:'zion',day:{kind:'pickup',lengthFt:19.001}}));
  assert.ok(rounded.day.lengthFt>19);
  assert.equal(Z.compare(records,trails,rounded.day,'2027-07-15').batches[0].arrivals.length,0);
  for(const date of ['2026-12-20','2026-12-26','2027-07-15']) for(const lengthFt of [null,18,19,19.01,20])
    for(const kind of ['car','pickup','motorhome','camper_van','other']) for(const towing of [true,false]){
      const ok=['pickup','car'].includes(kind)&&!towing&&lengthFt>0&&lengthFt<=19;
      const g=Z.compare(records,trails,{kind,lengthFt,towing},date);
      assert.deepEqual(g.batches.map(b=>b.arrivals),[ok?['zion:visitor']:[],[]]);
      assert.equal(g.cells.flat().filter(c=>c.status==='drive').length,Number(ok));
      assert.match(g.cells[0][1].text,/closed pending repairs/);
      assert.match(g.cells[0][4].text,/North entrance UNKNOWN/);
      assert.match(g.cells[1][3].text,/19 ft beyond Zion Lodge/);
    }
  const day={kind:'pickup',lengthFt:18,towing:false};
  for(const point of [null,[37,-112],[37.1986111,-112.9863889]])
    assert.deepEqual(Z.compare([{...records[0],point}],trails,day,'2027-07-15').batches[0].arrivals,[]);
});

test('Zion hub and all five articles have dated schema, canonical sitemap URLs and exact planner choices',()=>{
  const {files,urls}=require('../scripts/build-zion-pages.js').build();
  const xml=require('../scripts/build-state-pages.js').sitemap([],urls);
  assert.equal(files.size,6);
  const {catalog}=require('../scripts/zion-access.js');
  for(const [path,html] of files){
    const url='https://kamptrail.com/'+path;
    assert.ok(xml.includes('<loc>'+url+'</loc>') && html.includes('href="'+url+'" rel="canonical"'));
    const graph=JSON.parse(html.match(/application\/ld\+json">([^]*?)<\/script>/)[1])['@graph'];
    assert.equal(graph[0].dateModified,catalog.verified);
    assert.ok(html.includes('Last verified '+catalog.verified));
    assert.match(html,/https:\/\/www\.nps\.gov/);
    assert.doesNotMatch(html,/aggregateRating|undefined/);
    const p=S.decode(html.match(/href="\/(#stay=[^"]+)"/)[1]);
    assert.equal(p.region,'zion');
    assert.deepEqual(p.hikes,catalog.trails.filter(t=>path==='hikes/zion.html'||path==='hikes/zion-'+t.key+'.html').map(t=>t.id));
  }
});

test('Moab hub and all five articles have dated schema, canonical sitemap URLs and exact planner choices',()=>{
  const {files,urls}=require('../scripts/build-moab-pages.js').build();
  const xml=require('../scripts/build-state-pages.js').sitemap([],urls);
  assert.equal(files.size,6);
  const {catalog}=require('../scripts/moab-access.js');
  for(const [path,html] of files){
    const url='https://kamptrail.com/'+path;
    assert.ok(xml.includes('<loc>'+url+'</loc>') && html.includes('href="'+url+'" rel="canonical"'));
    const graph=JSON.parse(html.match(/application\/ld\+json">([^]*?)<\/script>/)[1])['@graph'];
    assert.equal(graph[0].dateModified,catalog.verified);
    assert.ok(html.includes('Last verified '+catalog.verified));
    assert.match(html,/https:\/\/www\.nps\.gov/);
    assert.doesNotMatch(html,/aggregateRating|undefined/);
    const p=S.decode(html.match(/href="\/(#stay=[^"]+)"/)[1]);
    assert.equal(p.region,'moab');
    assert.ok(html.includes(catalog.reference));
    assert.ok(graph.every(item=>item.dateModified===catalog.verified));
    assert.deepEqual(p.hikes,catalog.trails.filter(t=>path==='hikes/moab.html'||path==='hikes/moab-'+t.key+'.html').map(t=>t.id));
  }
});

test('Gunnison hub and all five articles have dated schema, canonical sitemap URLs and exact planner choices',()=>{
  const {files,urls}=require('../scripts/build-gunnison-pages.js').build();
  const xml=require('../scripts/build-state-pages.js').sitemap([],urls);
  assert.equal(files.size,6);
  const {catalog}=require('../scripts/gunnison-access.js');
  for(const [path,html] of files){
    const url='https://kamptrail.com/'+path;
    assert.ok(xml.includes('<loc>'+url+'</loc>') && html.includes('href="'+url+'" rel="canonical"'));
    const graph=JSON.parse(html.match(/application\/ld\+json">([^]*?)<\/script>/)[1])['@graph'];
    assert.equal(graph[0].dateModified,catalog.verified);
    assert.ok(html.includes('Last verified '+catalog.verified));
    assert.match(html,/https:\/\/www\.nps\.gov/);
    assert.doesNotMatch(html,/aggregateRating|undefined/);
    const p=S.decode(html.match(/href="\/(#stay=[^"]+)"/)[1]);
    assert.equal(p.region,'gunnison');
    assert.ok(html.includes(catalog.reference));
    assert.ok(graph.every(item=>item.dateModified===catalog.verified));
    assert.deepEqual(p.hikes,catalog.trails.filter(t=>path==='hikes/gunnison.html'||path==='hikes/gunnison-'+t.key+'.html').map(t=>t.id));
  }
});

test('2.66.1: a length a fraction over a limit stays over it in every region and after sharing', () => {
  for (const region of ['south-lake-tahoe', 'zion', 'moab', '']) {
    const p = S.decode(S.encode({region, rig: {type: 'trailer', lengthFt: 35.001}, day: {kind: 'pickup', lengthFt: 18.001}}));
    assert.ok(p.day.lengthFt > 18, region + ' day');
    assert.ok(p.rig.lengthFt > 35, region + ' rig');
  }
  assert.equal(S.clean({day: {lengthFt: 17.3}}).day.lengthFt, 17.3);
  assert.equal(S.clean({day: {lengthFt: 18}}).day.lengthFt, 18);
  assert.equal(S.clean({day: {lengthFt: true}}).day.lengthFt, null);
});

test('2.66.1: a damaged share link is rejected, never relaxed to a looser vehicle', () => {
  const raw = JSON.parse(Buffer.from(S.encode(plan).slice(S.encode(plan).indexOf('=') + 1).replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'));
  const enc = a => S.encode(plan).slice(0, S.encode(plan).indexOf('=') + 1) + Buffer.from(JSON.stringify(a), 'utf8').toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  assert.ok(S.decode(enc(raw)), 'the untouched link decodes');
  const bad = [[5, 'tank'], [7, 2], [7, true], [6, true], [6, '18'], [6, 81], [3, -1]];
  for (const [i, v] of bad) { const a = [...raw]; a[i] = v; assert.equal(S.decode(enc(a)), null, `field ${i} = ${JSON.stringify(v)}`); }
  assert.equal(S.decode(enc(raw.slice(0, 10))), null, 'too short');
});

test('2.66.2: one Bayview citation mapping, with its recheck date, feeds the field sheet and the published guide', () => {
  const {build} = require('../scripts/build-hike-pages.js');
  const old = 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RecInfraRecreationSites_02/MapServer/0/query?where=objectid%3D5070918&outFields=objectid&f=json';
  const cited = S.citation(old, '2026-12-17');
  assert.equal(cited.retrieved, '2026-12-18');
  assert.match(cited.url, /where=site_id%3D%279310%27%20AND%20site_name%3D%27BAYVIEW%20TRAILHEAD%27&/);
  assert.doesNotMatch(cited.url, /objectid%3D5070918/);
  // Unrelated citations keep their own URL and date.
  for (const url of ['https://www.fs.usda.gov/r05/laketahoebasin/recreation/bayview-trailhead-and-day-use-area', 'https://www.parks.ca.gov/?page_id=506'])
    assert.deepEqual(S.citation(url, '2026-12-17'), {url, retrieved: '2026-12-17'});
  // The guide cites the same URL with the same date.
  const page = build().files.get('hikes/cascade-falls.html');
  const fee = hikes.arrivals['arrival:usfs:bayview-trailhead'].fees[0].evidence[0];
  const mapped = S.citation(fee.url, fee.retrieved);
  assert.ok(page.includes(mapped.url.replace(/&/g, '&amp;')) || page.includes(mapped.url), 'guide cites the mapped URL');
  assert.match(page, /retrieved 2026-12-18/);
});

test('2.66.2: only a match for the rig\'s own equipment can be a base or backup', () => {
  assert.equal(S.selectable({result: {state: 'alternative'}}), false);
  for (const state of ['fits', 'caveat', 'confirm', 'unknown', 'conflict', 'no']) assert.equal(S.selectable({result: {state}}), true, state);
  assert.equal(S.selectable({id: 'zion:fork-south'}), true, 'regional catalog records carry no engine result');
  assert.equal(S.selectable(undefined), false);
});
