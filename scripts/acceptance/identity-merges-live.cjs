/* Read-only acceptance for the merge ledger on the deployed site (2.60.4, Tier 2 in 2.60.5). It changes nothing and asks the
   routing service for nothing. */
'use strict';
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {chromium} = require('playwright');
const {version} = require('../../package.json');

const root = path.resolve(__dirname, '../..');
const origin = process.env.KT_ORIGIN || 'https://kamptrail.com';
const expectSha = process.env.KT_EXPECT_SHA || '';
const out = path.resolve(root, process.env.KT_OUT || `docs/acceptance/identity-merges-${version}-live.json`);
const sizes = [{name: 'desktop', width: 1728, height: 1000, touch: false}, {name: 'phone', width: 390, height: 844, touch: true}];
const USFS = 'usfs:33452', RIDB = 'ridb:232156', OSM = 'osm:way:335221812';
const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');
const live = async file => (await fetch(`${origin}/${file}?t=${Date.now()}`)).text();
const local = file => fs.readFile(path.join(root, file), 'utf8');

async function catalogue() {
  const result = {files: {}};
  for (const file of ['data/campsites/search-index.json', 'data/campsites/identity-hosts.json', 'data/campsites/coordinate-index.json']) {
    const [served, saved] = [await live(file), await local(file)];
    result.files[file] = {sha256: sha256(served), matches_repository: sha256(served) === sha256(saved)};
    assert.ok(result.files[file].matches_repository, file + ' differs from the repository');
  }
  const index = JSON.parse(await live('data/campsites/search-index.json')), hosts = JSON.parse(await live('data/campsites/identity-hosts.json'));
  const ledger = JSON.parse(await local('data/campsites/identity-merges.json')).merges, holds = JSON.parse(await local('data/campsites/identity-review-holds.json')).holds;
  const rows = new Map(index.sites.map(site => [site.id, site]));
  let applied = 0, withStatus = 0;
  for (const row of ledger) {
    const host = rows.get(row.host);
    assert.ok(host && host.legacy_ids.includes(row.absorbed) && !rows.has(row.absorbed), `${row.absorbed} is not a member of ${row.host}`);
    assert.equal(hosts.merges[row.absorbed], row.host);
    // Tier 1 joins a USFS record to its RIDB facility. Tier 2 can join USFS and OSM records with no RIDB
    // facility. No merged listing may ever hold two RIDB facilities.
    const ridb = [host.id, ...host.legacy_ids].filter(id => id.startsWith('ridb:')).length;
    assert.ok(row.tier === 1 ? ridb === 1 : ridb <= 1, `${row.host} holds ${ridb} RIDB facilities`);
    applied++;
    if (host.m.o) withStatus++;
  }
  const points = index.sites.filter(site => site.id.startsWith('blm-site:'));
  assert.ok(points.every(site => site.legacy_ids.length === 0) && !index.sites.some(site => site.legacy_ids.some(id => id.startsWith('blm-site:'))));
  for (const hold of holds) assert.ok(rows.has(hold.usfs_record) && rows.has(hold.ridb_record), `${hold.usfs_record} and ${hold.ridb_record} are not separate listings`);
  // 2.60.5 merged One Mile's OpenStreetMap outline into the host: three ids, one listing. Stevens Creek stays pending.
  assert.ok(!rows.has(OSM) && rows.get(RIDB)?.legacy_ids.includes(OSM) && rows.get(RIDB)?.legacy_ids.includes(USFS));
  assert.ok(rows.has('ridb:234055') && rows.has('osm:way:369742932'));
  // 2.60.5: two deferred Tier 2 pairs stay apart, and each group camp keeps its own listing beside its merged parent.
  const apart = [['osm:node:3430546635', 'usfs:71304'], ['osm:way:980370706', 'usfs:31682']];
  for (const pair of apart) assert.ok(pair.every(id => rows.has(id)), `${pair.join(' and ')} are not separate listings`);
  const parents = [['ridb:232248', 'osm:way:330968086', ['usfs:11426']], ['ridb:233895', 'osm:relation:12797522', ['usfs:77527']],
    ['usfs:5626', 'osm:way:1163080802', ['usfs:5627']], ['usfs:4216', 'osm:way:702606109', ['usfs:4217', 'osm:node:6598179957']]];
  for (const [host, member, separate] of parents) {
    assert.ok(rows.get(host)?.legacy_ids.includes(member) && !rows.has(member), `${member} is not merged into ${host}`);
    for (const id of separate) assert.ok(rows.has(id), `${id} lost its own listing`);
  }
  result.deferred_pairs_separate = apart.length; result.group_camps_separate = parents.reduce((n, p) => n + p[2].length, 0);
  Object.assign(result, {listings: index.sites.length, ledger_merges: ledger.length, applied, host_map_merges: Object.keys(hosts.merges).length, blm_points: points.length,
    review_holds_separate: holds.length, merged_hosts_with_a_status_of_their_own: withStatus});
  assert.equal(result.host_map_merges, ledger.length);
  // The ledger, the holds and the working files are not served.
  result.not_served = {};
  for (const file of ['data/campsites/identity-merges.json', 'data/campsites/identity-review-holds.json', 'data/sources/usfs-infra-keys.json', 'docs/identity/tier1-links.json']) {
    result.not_served[file] = (await fetch(`${origin}/${file}`)).status;
  }
  return result;
}

async function run(browser, size) {
  const ctx = await browser.newContext({viewport: {width: size.width, height: size.height}, hasTouch: size.touch, isMobile: size.touch, serviceWorkers: 'block'});
  const page = await ctx.newPage(), errors = [], routed = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (request.url().includes('/api/route.php')) routed.push(request.url()); });
  // A stop saved under the Forest Service id before the merge.
  await page.addInitScript(id => { if (sessionStorage.getItem('kt_seeded')) return; sessionStorage.setItem('kt_seeded', '1');
    localStorage.setItem('kt_trip', JSON.stringify([{id, feature: {type: 'Feature', geometry: {type: 'Point', coordinates: [-106.758992, 38.728094]}, properties: {id, name: 'One Mile Campground - Gunnison RD', type: 'established', fee_status: 'paid'}}, note: '', arrive: '', depart: ''}])); }, USFS);
  await page.goto(origin + '/#site=' + USFS, {waitUntil: 'load'});
  const popup = page.locator('.leaflet-popup .kt-site-popup');
  await popup.waitFor({timeout: 90000});
  await page.waitForFunction(() => !map._panAnim?._inProgress);
  const row = {size: size.name, viewport: [size.width, size.height]};
  row.version = await page.locator('meta[name="kamptrail-version"]').getAttribute('content');
  assert.equal(row.version, version);
  row.popup = {place: await popup.getAttribute('data-kt-place-id'), lines: (await popup.innerText()).split('\n').map(line => line.trim()).filter(Boolean).slice(0, 3),
    overflow: await popup.evaluate(el => el.scrollWidth > el.clientWidth), closure_notices: await popup.locator('.kt-closure-notice').count()};
  assert.deepEqual([row.popup.place, row.popup.lines[0], row.popup.overflow, row.popup.closure_notices], [RIDB, 'ONE MILE', false, 0]);
  const notice = popup.locator(`.kt-member-notice[data-kt-member="${USFS}"]`);
  assert.equal(await notice.count(), 1);
  row.member_notice = (await notice.innerText()).replace(/\s+/g, ' ').trim();
  assert.match(row.member_notice, /^A separate Forest Service record for this campground, imported \d{4}-\d{2}-\d{2}, says: /);
  assert.match(row.member_notice, /It does not set the status shown for this listing and may be out of date\. Confirm with the operator\./);
  row.member_notice_link = await notice.locator('a').getAttribute('href');
  assert.equal(row.member_notice_link, 'https://www.fs.usda.gov/recarea/gmug/recarea/?recid=33452');
  assert.ok(!(await popup.innerText()).includes('Status (agency):'));
  row.state = await page.evaluate(async ([usfs, ridb, osm]) => {
    await window.KampTrailData.whenIdentityReady?.();
    const all = window.KampTrailData.getAllCampsites(), host = window.KampTrailData.getCampsiteById(usfs), p = host?.properties || {};
    return {resolved: p.id, members: (p.legacy_ids || []).filter(id => id !== p.id).sort(), own_listing_for_old_id: all.some(f => f.properties.id === usfs), host_count: all.filter(f => f.properties.id === ridb).length,
      published: window.KampTrailData.publishedId(usfs), osm_still_separate: all.some(f => f.properties.id === osm), saved_stops: window.KampTrailTrip.getStops().length,
      own_status: p.open_status ?? null, own_season: p.season ?? null, fee: p.fee_status, fee_from: p.fee_source_record_id ?? null, review: p.declared_review ?? null};
  }, [USFS, RIDB, OSM]);
  assert.deepEqual(row.state, {resolved: RIDB, members: [OSM, USFS].sort(), own_listing_for_old_id: false, host_count: 1, published: RIDB, osm_still_separate: false, saved_stops: 1,
    own_status: null, own_season: null, fee: 'paid', fee_from: USFS, review: null});
  row.router_requests = routed.length;
  assert.equal(routed.length, 0);
  assert.deepEqual(errors, []);
  row.pageErrors = errors;
  await ctx.close();
  return row;
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox']});
  const result = {origin, checkedAt: new Date().toISOString(), runs: []};
  try {
    try { result.release = JSON.parse(await live('release.json')); } catch { result.release = null; }
    if (expectSha) assert.equal(result.release?.source_commit, expectSha);
    result.catalogue = await catalogue();
    for (const size of sizes) result.runs.push(await run(browser, size));
  } finally {
    await browser.close();
    await fs.mkdir(path.dirname(out), {recursive: true});
    await fs.writeFile(out, JSON.stringify(result, null, 2) + '\n');
  }
  console.log(JSON.stringify(result, null, 2));
})().catch(error => { console.error(error); process.exit(1); });
