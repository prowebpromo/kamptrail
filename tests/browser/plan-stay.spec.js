// 2.63.0 MVP acceptance: South Lake Tahoe on a phone and a desktop. The router is intercepted. Every request body
// is recorded so the tests can prove what was sent and what never was.
const {test, expect} = require('@playwright/test');
const fs = require('node:fs'), path = require('node:path');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64');
const hikes = JSON.parse(fs.readFileSync(path.join(__dirname, '../../data/hikes/hikes.json'), 'utf8'));
const FALLEN = 'ridb:232769', NEVADA = 'ridb:232768', KENT = 'ridb:232874';
// Exact counts and the named bases read a frozen inventory. One test below reads the current one and compares it with the engine.
const Tahoe = require('../helpers/lake-tahoe.js');
const {FILES, serveTahoe} = require('./helpers/frozen-tahoe.js');
const point = id => hikes.arrivals[id].point;
// Synthetic, test-only: the Moraine lot set back to pending (its state before Codex's 2026-12-17 verification), to prove
// an unverified arrival is shown and never sent. This is the original acceptance item 3 shape: 8 drive, 1 walk, 1 pending.
const PENDING = 'arrival:usfs:fallen-leaf-moraine-parking';
const withPending = () => { const h = structuredClone(hikes); h.arrivals[PENDING] = {...h.arrivals[PENDING], state: 'pending', point: null}; return h; };
// References that are never arrivals: the Taylor Creek building and the CA-89 junction.
const NEVER = [[38.93563493, -120.0534906], [38.9333381, -120.0513083]];

// Documented open-season fixture: 15 July 2027. Bayview and Fallen Leaf publish mid-May to mid-October.
const SUMMER = new Date('2027-07-15T17:00:00Z'), WINTER = new Date('2027-01-15T17:00:00Z');
async function setup(page, context, {fixture = null, delay = 0, when = SUMMER, answer = null, install = false, inventory = 'frozen'} = {}) {
  const sent = [];
  // Both routing endpoints are intercepted. Nothing in these tests reaches a live router.
  sent.routes = [];
  await page.route('**/api/route.php', r => { sent.routes.push(r.request().postData()); return r.fulfill({status: 500, body: '{}'}); });
  // install: a running fake clock whose timers can be fast-forwarded (2.66.3, M6). Otherwise a fixed time.
  if (install) await page.clock.install({time: when}); else await page.clock.setFixedTime(when);
  await context.route(/^https:\/\//, r => r.fulfill({contentType: 'image/png', body: pixel}));
  if (inventory === 'frozen') sent.stopServing = await serveTahoe(context);
  await page.route('**/api/drive-times.php', async r => {
    const body = JSON.parse(r.request().postData()); sent.push(body); (sent.times ||= []).push(Date.now());
    if (delay) await new Promise(x => setTimeout(x, delay));
    if (answer) { const a = answer(sent.length, body); if (a) return r.fulfill(a); }
    await r.fulfill({contentType: 'application/json', body: JSON.stringify({ok: true, origin_gap_m: 12, calculated_at: new Date().toISOString(),
      results: body.destinations.map((d, i) => ({duration: 900 + i * 300, distance: 12000 + i * 4000, destination_gap_m: 20}))})});
  });
  if (fixture) await page.route('**/data/hikes/hikes.json', r => r.fulfill({contentType: 'application/json', body: JSON.stringify(fixture)}));
  return sent;
}
const near = (a, b) => Math.abs(a[0] - b[0]) < 2e-5 && Math.abs(a[1] - b[1]) < 2e-5;
async function describeRig(page, {length = '17', towing = false, url = '/'} = {}) {
  await page.goto(url, {waitUntil: 'domcontentloaded'});
  await page.locator('#kt-stay-open').click();
  const d = page.locator('#kt-stay');
  await expect(d).toBeVisible({timeout: 60000});
  await d.locator('#kt-stay-rig-type').selectOption('fifth_wheel');
  await d.locator('#kt-stay-rig-length').fill('35'); await d.locator('#kt-stay-rig-length').dispatchEvent('change');
  for (const box of await d.locator('[name="kt-stay-hookup"]').all()) if (await box.isChecked()) await box.uncheck();
  await d.locator('#kt-stay-day-kind').selectOption('pickup');
  await d.locator('#kt-stay-day-length').fill(length);
  if (towing) await d.locator('#kt-stay-day-towing').check();
  return d;
}
async function fill(page, options) {
  const d = await describeRig(page, options);
  await expect(d.locator(`[data-camp="${FALLEN}"]`)).toBeVisible({timeout: 60000});
  await d.locator(`[data-camp="${FALLEN}"] [data-act="primary"]`).click();
  await d.locator(`[data-camp="${NEVADA}"] [data-act="backup"]`).click();
  for (const box of await d.locator('#kt-stay-hikes input').all()) await box.check();
  return d;
}
const statuses = (d, campground) => d.locator(`.kt-stay-cell[data-campground="${campground}"]`).evaluateAll(n => n.map(x => [x.closest('[data-hike]').dataset.hike.split(':').pop(), x.dataset.status]));

for (const size of [{name: 'phone', width: 390, height: 844}, {name: 'desktop', width: 1280, height: 900}]) {
  test.describe(size.name, () => {
    test.beforeEach(async ({page}) => { await page.setViewportSize(size); });

    test('published ledger: counts from the engine, one batch per base, nothing sent to a pending arrival', async ({page, context}) => {
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      const sent = await setup(page, context);
      const d = await fill(page);
      await expect(d.locator(`[data-camp="${FALLEN}"]`)).toContainText('51 sites');
      await expect(d.locator(`[data-camp="${NEVADA}"]`)).toContainText('6 sites');
      await expect(d.locator('.kt-stay-hikecard')).toHaveCount(5);
      await expect(d.locator('.kt-stay-cell')).toHaveCount(10);
      await expect(d.locator('.kt-stay-cell[data-status="drive"]').first()).not.toContainText('Getting drive time', {timeout: 20000});
      expect(Object.fromEntries(await statuses(d, FALLEN))).toEqual({'ltbmu-moraine-trail': 'walk', 'ltbmu-cascade-falls-trail': 'drive', 'emerald-bay-vikingsholm-trail': 'drive', 'ltbmu-lake-of-the-sky-trail': 'drive', 'ltbmu-glen-alpine-to-grass-lake': 'drive'});
      expect(Object.fromEntries(await statuses(d, NEVADA))['ltbmu-moraine-trail']).toBe('drive');
      expect(sent.length).toBe(2);
      expect(sent.map(b => b.destinations.length).sort()).toEqual([4, 5]);
      for (const b of sent) for (const p of b.destinations) for (const n of NEVER) expect(near([p[1], p[0]], n)).toBe(false);
      await expect(d.locator('[data-hike$="glen-alpine-to-grass-lake"]')).toContainText('one-lane road');
      await expect(d.locator('.kt-stay-cell[data-status="drive"]').first()).toContainText('min');
      await expect(d.locator('[data-hike$="vikingsholm-trail"] .kt-stay-cell').first()).toContainText('does not guarantee');
      await expect(d.locator('[data-hike$="glen-alpine-to-grass-lake"]')).toContainText(/wilderness permit/i);
      await expect(d.locator('[data-hike$="lake-of-the-sky-trail"]')).toContainText('⅜ mi to the lake');
      await expect(d.locator('#kt-stay-credit')).toBeVisible();
      // No sideways scrolling on a phone.
      expect(await page.evaluate(() => document.querySelector('#kt-stay').scrollWidth <= document.querySelector('#kt-stay').clientWidth + 1)).toBe(true);
      expect(errors).toEqual([]);
    });

    test('current catalogue: each campground shows the count the engine finds in its current site list', async ({page, context}) => {
      await setup(page, context, {inventory: 'current'});
      const d = await describeRig(page), all = d.locator('[data-camp]'), listed = d.locator('[data-camp]:not([data-extra])');
      const now = Tahoe.current(), camps = Tahoe.campgrounds(now.sites, now.facilities), documented = camps.filter(c => ['fits', 'caveat'].includes(c.result.state));
      // Any campground may gain, lose or have no matching site after a refresh. The page must say what the engine says.
      await expect(all).toHaveCount(camps.length, {timeout: 60000});
      await expect(listed).toHaveCount(documented.length);
      await expect(d.locator('#kt-stay-camps')).toContainText(documented.length ? `${documented.length} campground` : 'No campground within');
      for (const c of documented) await expect(d.locator(`[data-camp="${c.id}"]`)).toContainText(c.text);
      for (const c of documented.slice(0, 1)) {
        await d.locator(`[data-camp="${c.id}"] [data-act="primary"]`).click();
        expect(await page.evaluate(() => KampTrailStay.plan().primary)).toBe(c.id);
      }
    });

    test('one arrival set back to pending (test fixture): eight drive pairs, one walk, one pending; 20 ft and towing drop Vikingsholm before sending', async ({page, context}) => {
      const sent = await setup(page, context, {fixture: withPending()});
      const d = await fill(page);
      await expect(d.locator('.kt-stay-cell[data-status="drive"]')).toHaveCount(8);
      await expect(d.locator('.kt-stay-cell[data-status="walk"]')).toHaveCount(1);
      await expect(d.locator('.kt-stay-cell[data-status="pending"]')).toHaveCount(1);
      await expect(d.locator('.kt-stay-cell[data-status="drive"]').last()).toContainText('min', {timeout: 20000});
      expect(sent.map(b => b.destinations.length).sort()).toEqual([4, 4]);
      const lot = hikes.arrivals[PENDING].point;
      for (const b of sent) for (const p of b.destinations) expect(near([p[1], p[0]], lot)).toBe(false);
      const vik = point('arrival:ca-parks:vikingsholm-lot');
      // 20 ft: both Vikingsholm pairs blocked, nothing new sent to Vikingsholm.
      const before = sent.length;
      await d.locator('#kt-stay-day-length').fill('20');
      await expect(d.locator('.kt-stay-cell[data-status="blocked"]')).toHaveCount(2);
      await expect(d.locator('[data-hike$="vikingsholm-trail"]')).toContainText('over the 18 ft length limit');
      await expect(d.locator('[data-hike$="vikingsholm-trail"]')).not.toContainText('min ·');
      for (const b of sent.slice(before)) for (const p of b.destinations) expect(near([p[1], p[0]], vik)).toBe(false);
      // Unknown length: allowed to route, with an advisory.
      await d.locator('#kt-stay-day-length').fill('');
      await expect(d.locator('[data-hike$="vikingsholm-trail"]')).toContainText('Add your day vehicle length');
      await expect(d.locator('.kt-stay-cell[data-status="blocked"]')).toHaveCount(0);
      // Towing: prohibited.
      await d.locator('#kt-stay-day-towing').check();
      await expect(d.locator('[data-hike$="vikingsholm-trail"]')).toContainText('Trailers are not allowed');
      await expect(d.locator('.kt-stay-cell[data-status="blocked"]')).toHaveCount(2);
    });

    test('switching base keeps the hikes, changing the day vehicle keeps the campgrounds, a slow answer for an old choice is dropped', async ({page, context}) => {
      const sent = await setup(page, context, {delay: 1500});
      const d = await fill(page);
      await expect(d.locator('.kt-stay-cell[data-status="drive"]').first()).toContainText('Getting drive time');
      // Switch base before the first answers arrive.
      // Swap base and backup twice (Gate 7).
      await d.locator(`[data-camp="${NEVADA}"] [data-act="primary"]`).click();
      await d.locator(`[data-camp="${FALLEN}"] [data-act="backup"]`).click();
      await d.locator(`[data-camp="${FALLEN}"] [data-act="primary"]`).click();
      await d.locator(`[data-camp="${NEVADA}"] [data-act="backup"]`).click();
      await d.locator(`[data-camp="${NEVADA}"] [data-act="primary"]`).click();
      await d.locator(`[data-camp="${FALLEN}"] [data-act="backup"]`).click();
      await expect(d.locator('#kt-stay-hikes input:checked')).toHaveCount(5);
      expect(await page.evaluate(() => KampTrailStay.plan().hikes)).toEqual(await page.evaluate(() => [...document.querySelectorAll('#kt-stay-hikes input')].map(n => n.value)));
      await expect(d.locator(`.kt-stay-cell[data-campground="${NEVADA}"][data-status="drive"]`).first()).toContainText('min', {timeout: 20000});
      await d.locator('#kt-stay-day-kind').selectOption('car');
      expect(await page.evaluate(() => [KampTrailStay.plan().primary, KampTrailStay.plan().backup, KampTrailStay.plan().rig.lengthFt, KampTrailStay.plan().hikes.length])).toEqual([NEVADA, FALLEN, 35, 5]);
      expect(sent.length).toBeGreaterThan(0);
    });

    test('save, reload, then open the link on a second device with empty storage', async ({page, context, browser}) => {
      await setup(page, context);
      const d = await fill(page, {length: '18'});
      await d.locator('[data-act="save"]').click();
      await expect(d.locator('#kt-stay-status')).toContainText('saved');
      await page.evaluate(() => {
        history.replaceState(null, '', '?source=fixture');
        Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText: async url => { window.sharedURL = url; }}});
      });
      await d.locator('[data-act="copy"]').click();
      await expect(d.locator('#kt-stay-status')).toHaveText('Link copied to the clipboard.');
      const link = await page.evaluate(() => window.sharedURL);
      expect(new URL(link).search).toBe('');
      expect(new URL(link).hash).toMatch(/^#stay=/);
      await page.reload({waitUntil: 'domcontentloaded'});
      await page.locator('#kt-stay-open').click();
      await expect(page.locator('#kt-stay #kt-stay-hikes input:checked')).toHaveCount(5, {timeout: 60000});
      await expect(page.locator('#kt-stay-day-length')).toHaveValue('18');
      // Second device: a new context shares nothing with the first.
      const phone = await browser.newContext({viewport: {width: 390, height: 844}});
      const p2 = await phone.newPage();
      const sent2 = await setup(p2, phone, {delay: 1200});
      expect(await p2.goto('/', {waitUntil: 'domcontentloaded'}).then(() => p2.evaluate(() => localStorage.getItem('kt_stay_v1')))).toBe(null);
      let releaseEvidence;
      const ready = new Promise(resolve => { releaseEvidence = resolve; });
      await p2.route('**/data/hikes/hikes.json', async route => {
        await ready;
        await route.fulfill({json: hikes});
      });
      await p2.goto(link, {waitUntil: 'domcontentloaded'});
      const d2 = p2.locator('#kt-stay');
      await expect(d2).toBeVisible({timeout: 60000});
      await expect(d2.locator('#kt-stay-origin')).toContainText('Checking restrictions and drive times again', {timeout: 10000});
      releaseEvidence();
      await expect(d2.locator('#kt-stay-origin')).toContainText(hikes.generation, {timeout: 30000});
      await expect(d2.locator('#kt-stay-origin')).not.toContainText('Drive times checked');
      await expect(d2.locator('#kt-stay-origin')).toContainText('Drive times checked', {timeout: 30000});
      await expect(d2.locator('#kt-stay-origin')).toContainText('current evidence');
      await expect(d2.locator('#kt-stay-rig-length')).toHaveValue('35');
      await expect(d2.locator('#kt-stay-day-length')).toHaveValue('18');
      await expect(d2.locator(`[data-camp="${FALLEN}"]`)).toHaveClass(/is-primary/, {timeout: 60000});
      await expect(d2.locator(`[data-camp="${NEVADA}"]`)).toHaveClass(/is-backup/);
      await expect(d2.locator('#kt-stay-hikes input:checked')).toHaveCount(5);
      await expect(d2.locator('.kt-stay-cell[data-status="drive"]').first()).toContainText('min', {timeout: 20000});
      expect(sent2.length).toBe(2);
      expect(new URL(p2.url()).hash).toBe('');
      expect(await p2.evaluate(() => localStorage.getItem('kt_stay_v1'))).toBeNull();
      await p2.evaluate(() => {
        localStorage.setItem('kt_stay_v1', '{"existing":true}');
        KampTrailRoutes.driveTimes = async () => { throw new Error('unavailable'); };
      });
      await p2.evaluate(hash => KampTrailStay.open(hash), new URL(link).hash);
      await expect(d2.locator('#kt-stay-origin')).toContainText('unavailable');
      await expect(d2.locator('#kt-stay-origin')).not.toContainText('Drive times checked');
      await p2.evaluate(() => {
        KampTrailRoutes.driveTimes = async (_, destinations) => ({results: destinations.map(d => ({
          id: d.id ?? d.properties.id, from_cache: true, status: 'ok', duration: 900, distance: 12000, calculated_at: '2027-07-14'
        }))});
      });
      await p2.evaluate(hash => KampTrailStay.open(hash), new URL(link).hash);
      await expect(d2.locator('#kt-stay-origin')).toContainText('saved drive times');
      await expect(d2.locator('#kt-stay-origin')).not.toContainText('Drive times checked');
      expect(await p2.evaluate(() => localStorage.getItem('kt_stay_v1'))).toBe('{"existing":true}');
      await phone.close();
    });
  });
}

test('out of season (15 January): both bases are closed, every cell says so, and nothing is sent (Codex)', async ({page, context}) => {
  await page.setViewportSize({width: 390, height: 844});
  const sent = await setup(page, context, {when: WINTER});
  const d = await fill(page);
  await expect(d.locator('.kt-stay-cell[data-status="base_closed"]')).toHaveCount(10);
  await expect(d.locator(`[data-camp="${FALLEN}"]`)).toContainText('Closed now');
  await expect(d.locator('[data-hike$="cascade-falls-trail"]')).toContainText('This campground is closed for the season');
  await page.waitForTimeout(1500);
  expect(sent.length).toBe(0);
});

// ---- PR #259 retest of 4a669e3: cold links, failures and recovery, dates ----
const Stay = require('../../plan-stay.js');
const HIKE_IDS = Object.keys(hikes.hikes);
const linkFor = (extra = {}) => '/#' + Stay.encode({region: 'south-lake-tahoe', rig: {type: 'fifth_wheel', lengthFt: 35, hookups: []}, day: {kind: 'pickup', lengthFt: 17, towing: false}, primary: FALLEN, backup: NEVADA, hikes: HIKE_IDS, ...extra});
const lngLat = p => [p[1], p[0]];
async function coldPage(browser, size, opts) {
  const context = await browser.newContext({viewport: size, ...(opts.context || {})});
  const page = await context.newPage(), errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // Something saved on this device before the link is opened.
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kt_stay_v1', '{"existing":true}'); } });
  const sent = await setup(page, context, opts);
  return {context, page, errors, sent};
}

for (const size of [{name: 'phone', width: 390, height: 844}, {name: 'desktop', width: 1280, height: 900}]) {
  test.describe(`${size.name}, cold link`, () => {
    test('summer link as the first navigation: everything restored, checked again, two batches to verified arrivals only', async ({browser}) => {
      const {context, page, errors, sent} = await coldPage(browser, size, {when: SUMMER});
      const link = linkFor({rig: {type: 'fifth_wheel', lengthFt: 35, hookups: ['electric', 'water']}});
      expect(link.length).toBeLessThan(600);
      expect(decodeURIComponent(link)).not.toMatch(/Fallen Leaf|Nevada|@|lat|lng/i);
      await page.goto(link, {waitUntil: 'domcontentloaded'});
      const d = page.locator('#kt-stay');
      await expect(d.locator('#kt-stay-origin')).toContainText(hikes.generation, {timeout: 60000});
      await expect(d.locator('#kt-stay-rig-type')).toHaveValue('fifth_wheel');
      await expect(d.locator('#kt-stay-rig-length')).toHaveValue('35');
      await expect(d.locator('#kt-stay-day-kind')).toHaveValue('pickup');
      await expect(d.locator('#kt-stay-day-length')).toHaveValue('17');
      expect(await d.locator('[name="kt-stay-hookup"]:checked').evaluateAll(n => n.map(x => x.value))).toEqual(['electric', 'water']);
      await expect(d.locator(`[data-camp="${FALLEN}"]`)).toHaveClass(/is-primary/);
      await expect(d.locator(`[data-camp="${NEVADA}"]`)).toHaveClass(/is-backup/);
      expect(await page.evaluate(() => KampTrailStay.plan().hikes)).toEqual(HIKE_IDS);
      await expect(d.locator('#kt-stay-origin')).toContainText('Drive times checked', {timeout: 30000});
      await expect(d.locator('.kt-stay-cell[data-status="drive"]')).toHaveCount(9);
      await expect(d.locator('.kt-stay-cell[data-status="walk"]')).toHaveCount(1);
      expect(sent.map(b => b.destinations.length).sort()).toEqual([4, 5]);
      // The server allows one provider request a second across all visitors; the page spaces its own batches.
      expect(sent.times[1] - sent.times[0]).toBeGreaterThanOrEqual(1100);
      const verified = Object.values(hikes.arrivals).map(a => a.point);
      for (const b of sent) for (const p of b.destinations) expect(verified.some(v => near(lngLat(p), v))).toBe(true);
      expect(sent.routes.length).toBe(0);
      expect(new URL(page.url()).hash).toBe('');
      expect(await page.evaluate(() => localStorage.getItem('kt_stay_v1'))).toBe('{"existing":true}');
      expect(errors).toEqual([]);
      await context.close();
    });

    test('winter link as the first navigation: ten closed-base cells, nothing sent to either routing endpoint', async ({browser}) => {
      const {context, page, errors, sent} = await coldPage(browser, size, {when: WINTER});
      await page.goto(linkFor(), {waitUntil: 'domcontentloaded'});
      const d = page.locator('#kt-stay');
      await expect(d.locator('.kt-stay-cell[data-status="base_closed"]')).toHaveCount(10, {timeout: 60000});
      await expect(d.locator('.kt-stay-cell[data-status="walk"], .kt-stay-cell[data-status="drive"]')).toHaveCount(0);
      await expect(d.locator('#kt-stay-compare')).not.toContainText('min ·');
      // Save, reload and reopen: still closed, still nothing sent.
      await d.locator('[data-act="save"]').click();
      await expect(d.locator('#kt-stay-status')).toContainText('Plan saved');
      await page.reload({waitUntil: 'domcontentloaded'});
      await page.locator('#kt-stay-open').click();
      await expect(d.locator('.kt-stay-cell[data-status="base_closed"]')).toHaveCount(10, {timeout: 60000});
      await page.waitForTimeout(1500);
      expect([sent.length, sent.routes.length]).toEqual([0, 0]);
      expect(errors).toEqual([]);
      await context.close();
    });
  });
}

test('cold link with slow destination evidence, then with slow hike evidence: the planner waits for both', async ({browser}) => {
  for (const slow of ['**/data/campsites/destinations.json', '**/data/hikes/hikes.json']) {
    const {context, page, errors, sent} = await coldPage(browser, {width: 390, height: 844}, {when: SUMMER});
    await page.route(slow, async r => { await new Promise(x => setTimeout(x, 3000)); await r.continue(); });
    await page.goto(linkFor(), {waitUntil: 'domcontentloaded'});
    await expect(page.locator('#kt-stay-origin')).toContainText('Drive times checked', {timeout: 60000});
    expect(sent.map(b => b.destinations.length).sort()).toEqual([4, 5]);
    expect(errors).toEqual([]);
    await context.close();
  }
});

test('missing evidence fails safely with Try again; malformed and stale links are handled', async ({browser}) => {
  const {context, page, errors, sent} = await coldPage(browser, {width: 390, height: 844}, {when: SUMMER});
  let block = true;
  await page.route('**/data/campsites/destinations.json', r => block ? r.fulfill({status: 503, body: ''}) : r.continue());
  await page.goto(linkFor(), {waitUntil: 'domcontentloaded'});
  const d = page.locator('#kt-stay');
  await expect(d.locator('#kt-stay-camps')).toContainText('Could not verify the plan', {timeout: 60000});
  expect(sent.length).toBe(0);
  expect(new URL(page.url()).hash).toMatch(/^#stay=/);
  block = false;
  await d.locator('[data-act="retry-open"]').click();
  await expect(d.locator('#kt-stay-origin')).toContainText('Drive times checked', {timeout: 60000});
  // Malformed: the planner opens with a notice, the link is not used and is removed from the address.
  await d.locator('[data-act="close"]').click();
  await page.goto('/#stay=@@not-a-plan', {waitUntil: 'domcontentloaded'});
  await expect(d.locator('#kt-stay-linknote')).toBeVisible({timeout: 60000});
  await expect(d.locator('#kt-stay-linknote')).toContainText('damaged or incomplete');
  expect(new URL(page.url()).hash).toBe('');
  await d.locator('[data-act="close"]').click();
  // Stale: a campground and a hike that no longer exist.
  await page.goto(linkFor({primary: 'ridb:999999999', hikes: [HIKE_IDS[0], 'hike:ltbmu:retired-trail']}), {waitUntil: 'domcontentloaded'});
  await expect(d.locator('#kt-stay-camps')).toContainText('Your saved base campground is not in this area any more.', {timeout: 60000});
  expect(await page.evaluate(() => KampTrailStay.plan().primary)).toBe('ridb:999999999');
  expect(sent.routes.length).toBe(0);
  expect(errors).toEqual([]);
  await context.close();
});

test('HTTP 429 with Retry-After and HTTP 503: the other base keeps its times, no automatic retry, Try again recovers', async ({page, context}) => {
  await page.setViewportSize({width: 390, height: 844});
  // Calls 1 and 2: Fallen Leaf refused twice (the second is the one waited retry). Call 3: Nevada Beach.
  // Call 4: after Try again, 503 with no Retry-After (no waited retry). Call 5: success.
  const busy = {status: 429, headers: {'Retry-After': '2'}, contentType: 'application/json', body: '{}'};
  const sent = await setup(page, context, {answer: n => n <= 2 ? busy : n === 4 ? {status: 503, contentType: 'application/json', body: '{}'} : null});
  const d = await fill(page);
  await expect(d.locator('#kt-stay-retry')).toBeVisible({timeout: 30000});
  await expect(d.locator('#kt-stay-retry button')).toBeDisabled();
  await expect(d.locator(`.kt-stay-cell[data-campground="${FALLEN}"][data-status="drive"]`).first()).toContainText('slow down');
  await expect(d.locator(`.kt-stay-cell[data-campground="${NEVADA}"][data-status="drive"]`).first()).toContainText('min');
  await expect(d.locator('#kt-stay-retry span')).toContainText('try again in');
  // The page clock is fixed: move it past Retry-After.
  await page.clock.setFixedTime(new Date(SUMMER.getTime() + 3000));
  await expect(d.locator('#kt-stay-retry button')).toBeEnabled({timeout: 5000});
  await page.waitForTimeout(1500);
  expect(sent.length).toBe(3);
  expect(sent.slice(0, 2).map(b => b.destinations.length)).toEqual([4, 4]);
  await d.locator('#kt-stay-retry button').click();
  await expect(d.locator(`.kt-stay-cell[data-campground="${FALLEN}"][data-status="drive"]`).first()).toContainText('busy', {timeout: 20000});
  await expect(d.locator('#kt-stay-retry button')).toBeEnabled();
  await d.locator('#kt-stay-retry button').click();
  await expect(d.locator(`.kt-stay-cell[data-campground="${FALLEN}"][data-status="drive"]`).first()).toContainText('min', {timeout: 20000});
  await expect(d.locator('#kt-stay-retry')).toBeHidden();
  expect(sent.length).toBe(5);
  // Each retry asked only for the base that had failed.
  expect(sent.slice(3).map(b => b.destinations.length)).toEqual([4, 4]);
});

test('a saved drive time shows its date in the planner\'s own zone; ?plan-date checks a summer plan in winter and says so', async ({browser}) => {
  const context = await browser.newContext({viewport: {width: 390, height: 844}, timezoneId: 'America/Los_Angeles'});
  const page = await context.newPage();
  const sent = await setup(page, context, {when: WINTER});
  const d = await fill(page, {url: '/?plan-date=2027-07-15'});
  await expect(d.locator('#kt-stay-date')).toContainText('2027-07-15');
  await expect(d.locator('#kt-stay-trip-date')).toHaveValue('2027-07-15');
  await expect(d.locator('.kt-stay-cell[data-status="drive"]')).toHaveCount(9);
  await expect(d.locator('.kt-stay-cell[data-status="drive"]').first()).toContainText('min', {timeout: 20000});
  await page.evaluate(() => { KampTrailRoutes.driveTimes = async (_, ds) => ({results: ds.map(x => ({id: x.properties.id, from_cache: true, status: 'ok', duration: 900, distance: 12000, calculated_at: '2027-07-15T03:30:00Z'}))}); });
  await d.locator('[data-act="save"]').click();
  await expect(d.locator('#kt-stay-status')).toContainText('Plan saved');
  await page.evaluate(() => KampTrailStay.open(''));
  await expect(d.locator('#kt-stay-compare')).toContainText('(saved Jul 14, 2027)', {timeout: 30000});
  expect(sent.routes.length).toBe(0);
  await context.close();
});

test('phone tap targets and readable fine print (P2-5)', async ({page, context}) => {
  await page.setViewportSize({width: 390, height: 844});
  await setup(page, context);
  const d = await fill(page);
  await expect(d.locator('.kt-stay-cell[data-status="drive"]').first()).toContainText('min', {timeout: 20000});
  const box = async sel => { const b = await d.locator(sel).first().boundingBox(); return [Math.round(b.width), Math.round(b.height)]; };
  const sizes = {
    close: await box('[data-act="close"]'), useMyRig: await box('[data-act="from-profile"]'), moreCampgrounds: await box('[data-act="more-camps"]'),
    towLabel: await box('label:has(#kt-stay-day-towing)'), towBox: await box('#kt-stay-day-towing'), hookupLabel: await box('label:has([name="kt-stay-hookup"])'),
    agencyLink: await box('.kt-stay-hikecard a'), copyLink: await box('[data-act="copy"]'),
  };
  console.log('P2-5 measurements (CSS px, width x height):', JSON.stringify(sizes));
  for (const [name, [w, h]] of Object.entries(sizes)) if (name !== 'towBox') { expect(h, name).toBeGreaterThanOrEqual(44); expect(w, name).toBeGreaterThanOrEqual(44); }
  expect(sizes.towBox[0]).toBeGreaterThanOrEqual(22);
  // Tapping the label text toggles the checkbox.
  await d.locator('label:has(#kt-stay-day-towing)').click({position: {x: 60, y: 20}});
  await expect(d.locator('#kt-stay-day-towing')).toBeChecked();
  const fine = await d.locator('.kt-fine, .kt-stay-small').evaluateAll(n => Math.min(...n.filter(x => x.getClientRects().length).map(x => parseFloat(getComputedStyle(x).fontSize))));
  console.log('P2-5 smallest explanatory text:', fine, 'px');
  expect(fine).toBeGreaterThanOrEqual(14);
  expect(await page.evaluate(() => document.querySelector('#kt-stay').scrollWidth <= document.querySelector('#kt-stay').clientWidth + 1)).toBe(true);
});

test('Share: the status never says the link was sent, and cancellation is reported', async ({page, context}) => {
  await page.setViewportSize({width: 390, height: 844});
  await setup(page, context);
  await page.addInitScript(() => { Object.defineProperty(navigator, 'share', {configurable: true, value: () => new Promise((_, no) => { window.cancelShare = () => no(new DOMException('cancel', 'AbortError')); })}); });
  const d = await fill(page);
  await d.locator('[data-act="share"]').click();
  await expect(d.locator('#kt-stay-status')).toHaveText(/Share sheet opened\. KampTrail cannot tell whether the link is sent/);
  await expect(d.locator('#kt-stay-status')).toBeInViewport({ratio: 1});
  await page.evaluate(() => window.cancelShare());
  await expect(d.locator('#kt-stay-status')).toHaveText('Sharing canceled. The link was not sent.');
  await expect(d.locator('.kt-stay-actions + #kt-stay-status')).toBeInViewport({ratio: 1});
  await expect(d.locator('#kt-stay-status')).toHaveAttribute('data-tone', 'cancel');
  await expect(d.locator('#kt-stay-hikes input:checked')).toHaveCount(5);
  await expect(d.locator('#kt-stay-hookup-hint')).toHaveText('Leave all boxes unchecked if you do not need hookups.');
});

test('Share: Escape while pending keeps the unsaved plan, subsequent Escape closes normally', async ({page, context}) => {
  await page.setViewportSize({width: 1280, height: 900});
  await setup(page, context);
  // Exercise a real modal cancel event with a deferred Share promise, never a native send.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'share', {configurable: true, value: () => new Promise((_, reject) => {
      window.cancelShare = () => reject(new DOMException('cancel', 'AbortError'));
    })});
  });
  const d = await fill(page);
  const state = () => page.evaluate(() => ({plan: window.KampTrailStay.plan(), saved: localStorage.getItem(window.KampTrailStay.KEY)}));
  const before = await state();
  expect(before.plan.hikes).toHaveLength(5);
  expect(before.saved).toBeNull();
  await d.locator('[data-act="share"]').click();
  await page.keyboard.press('Escape');
  await expect(d).toBeVisible();
  await page.evaluate(() => window.cancelShare());
  await expect(d.locator('#kt-stay-status')).toHaveText('Sharing canceled. The link was not sent.');
  await expect(d).toBeVisible();
  expect(await state()).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(d).toBeHidden();
});

test('weather is opt-in, reports source time and statewide alerts, and fails independently of routing', async ({page, context}) => {
  const sent = await setup(page, context);
  let calls = 0;
  await page.route('**/api/stay-weather.php?*', route => {
    calls++;
    const q = new URL(route.request().url()).searchParams;
    expect(Number(q.get('lat'))).toBeGreaterThan(38);
    expect(Number(q.get('lon'))).toBeLessThan(-119);
    if (calls > 1) return route.abort();
    const fetched_at = '2027-07-15T16:55:00Z';
    return route.fulfill({json: {ok: true, state: 'CA',
      forecast: {fetched_at, periods: [{name: 'Today', temperature: 73, temperatureUnit: 'F', shortForecast: 'Mostly sunny'}]},
      alerts: {fetched_at, items: [{headline: 'Test advisory <em>statewide</em>'}]}}});
  });
  const d = await fill(page);
  await expect.poll(() => sent.length).toBe(2);
  expect(calls).toBe(0);
  const camp = d.locator('[data-camp="' + FALLEN + '"] .kt-stay-weather');
  await camp.locator('button').click();
  for (const label of ['NOAA', 'Last fetched', '73°F', 'CA statewide alerts', 'Test advisory <em>statewide</em>'])
    await expect(camp).toContainText(label);
  await expect(camp.locator('em')).toHaveCount(0);
  const trail = d.locator('.kt-stay-hikecard .kt-stay-weather').first();
  await trail.locator('button').click();
  await expect(trail).toContainText('UNKNOWN');
  await expect(trail.locator('button')).toBeEnabled();
  await expect(d).toBeVisible();
  expect(sent.length).toBe(2);
});

test('fire cards distinguish failed, malformed, empty and populated WFIGS results', async ({page, context}) => {
  const sent = await setup(page, context);
  const fetched_at = '2027-07-15T16:55:00Z', base = {ok:true, radius_mi:25, fetched_at};
  const responses = [{status:503, json:{...base,items:[]}}, {json:base}, {json:{...base,items:[]}},
    {json:{...base,items:[{name:'Fixture fire',type:'WF',distance_mi:4,acres:37,containment_pct:null,source_at:fetched_at}]}}];
  await page.route('**/api/stay-fire.php?*', r => r.fulfill(responses.shift()));
  const d = await fill(page);
  await expect.poll(() => sent.length).toBe(2);
  const panel = d.locator('[data-camp="' + FALLEN + '"] .kt-stay-fire');
  for (const expected of ['perimeters UNKNOWN','perimeters UNKNOWN','No active perimeters returned as of','Fixture fire']) {
    await panel.locator('button').click();
    await expect(panel.locator('button')).toBeEnabled();
    await expect(panel).toContainText(expected);
  }
  await expect(panel).toContainText('Containment: UNKNOWN');
  await expect(panel).toContainText('37 acres');
  await expect(panel).toContainText('4 mi');
  await expect(d.locator('.kt-stay-hikecard .kt-stay-fire').first()).toBeVisible();
  expect(sent.length).toBe(2);
});


test('print packet includes only selected places and preserves unknowns without changing the plan', async ({page, context}) => {
  await setup(page, context, {fixture: withPending()});
  const d = await fill(page, {length: '20'});
  const snapshot = () => page.evaluate(() => window.KampTrailStay.plan());
  const before = await snapshot();
  await page.evaluate(() => { window.print = () => window.dispatchEvent(new Event('beforeprint')); });
  await d.locator('[data-act="print"]').click();
  await page.emulateMedia({media: 'print'});
  const sheet = page.locator('#kt-field-sheet');
  await expect(sheet).toBeVisible();
  await expect(d).toBeHidden();
  await expect(sheet.locator('section')).toHaveCount(7);
  for (const name of ['Fallen Leaf', 'Nevada Beach', 'Parking location UNKNOWN', 'Blocked for this vehicle',
    'Maximum vehicle length is 18 feet.', 'No trailers.', 'Road status UNKNOWN', ...Object.values(hikes.hikes).map(h => h.name)])
    await expect(sheet).toContainText(name);
  await expect(sheet).not.toContainText('William Kent');
  await expect(sheet).not.toContainText(point(PENDING)[0].toFixed(5));
  await expect(sheet).toContainText(point('arrival:ca-parks:vikingsholm-lot')[0].toFixed(5));
  await expect(sheet.locator('a[href^="https://www.fs.usda.gov/"]').first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  await page.emulateMedia({media: 'screen'});
  await expect(sheet).toHaveCount(0);
  await expect(d).toBeVisible();
  expect(await snapshot()).toEqual(before);
});

// Saves a winter plan on a page the service worker controls, then goes offline with nothing standing in for its cache.
async function cachedWinterPlan(page, context) {
  const sent = await setup(page, context, {when: WINTER});
  await page.goto('/', {waitUntil: 'domcontentloaded'});
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, {timeout: 60000});
  // The first visit installs the worker. Warm the evidence on a controlled visit.
  const d = await fill(page);
  await d.locator('#kt-stay-trip-date').fill('2027-01-19');
  await expect(d.locator('.kt-stay-cell[data-status="base_closed"]')).toHaveCount(10);
  await d.locator('[data-act="save"]').click();
  await expect(d.locator('#kt-stay-status')).toContainText('Plan saved');
  // A route still answers while the browser is offline, and the worker would cache its answer.
  await sent.stopServing();
  await context.setOffline(true);
  return d;
}
const cachedCopies = page => page.evaluate(async names => {
  const found = [];
  for (const key of await caches.keys()) for (const request of await (await caches.open(key)).keys()) {
    const name = new URL(request.url).pathname.split('/data/campsites/')[1]; if (names.includes(name)) found.push(name);
  }
  return [...new Set(found)].sort();
}, Object.keys(FILES));

test('cached winter plan prints offline with dated sources, full advisories and no API or font requests', async ({page, context}) => {
  test.setTimeout(150000);
  const d = await cachedWinterPlan(page, context);
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('#kt-stay-open').click();
  await expect(d.locator('.kt-stay-cell[data-status="base_closed"]')).toHaveCount(10, {timeout: 60000});
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  await expect(d.locator('#kt-stay-trip-date')).toHaveValue('2027-01-19');
  const requests = [];
  context.on('request', req => {
    if (req.resourceType() === 'font' || new URL(req.url()).pathname.includes('/api/')) requests.push(req.url());
  });
  await page.evaluate(() => { window.print = () => window.dispatchEvent(new Event('beforeprint')); });
  await d.locator('[data-act="print"]').click();
  await page.emulateMedia({media: 'print'});
  await page.setViewportSize({width: 720, height: 960}); // Letter with half-inch margins.
  const sheet = page.locator('#kt-field-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('section')).toHaveCount(7);
  await expect(sheet).toContainText('2027-01-19');
  for (const section of await sheet.locator('section').all())
    await expect(section).toContainText('Retrieved 2026-12-17');
  await expect(sheet).toContainText('Road status UNKNOWN');
  await expect(sheet).toContainText('Parking fee applies. Amount unknown.');
  await expect(sheet).toContainText('Road and gate dates unknown.');
  await expect(sheet.locator('h2').filter({hasText: 'one way or round trip UNKNOWN'})).toHaveCount(2);
  for (const lot of Object.values(hikes.arrivals)) {
    const section = sheet.locator('section').filter({hasText: lot.name});
    for (const rule of lot.restrictions.filter(r => r.kind === 'unknown'))
      await expect(section).toContainText('UNKNOWN · ' + rule.text);
  }
  await page.evaluate(() => document.fonts.ready.then(() => true));
  expect(await sheet.evaluate(el => [el, ...el.querySelectorAll('section, h2, p, a, table')].filter(n =>
    n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 1 ||
    n.getBoundingClientRect().right > innerWidth + 1 || n.getBoundingClientRect().left < -1
  ).map(n => n.tagName))).toEqual([]);
  const pdf = await page.pdf({format: 'Letter', margin: {top:'0.5in', right:'0.5in', bottom:'0.5in', left:'0.5in'}});
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  expect(requests).toEqual([]);
});

test('offline, a plan whose cached campground evidence is missing says so and shows no closed-base cells', async ({page, context}) => {
  test.setTimeout(240000);
  const d = await cachedWinterPlan(page, context);
  expect(await cachedCopies(page)).toEqual(expect.arrayContaining(['ridb-sites.json', 'search-index.json', 'withdrawn.json']));
  for (const name of ['ridb-sites.json', 'search-index.json', 'withdrawn.json']) {
    // Set this one file aside, wherever it is cached. The others stay.
    await page.evaluate(async name => {
      const aside = await caches.open('test-aside');
      for (const key of await caches.keys()) { if (key === 'test-aside') continue; const cache = await caches.open(key);
        for (const request of await cache.keys()) if (new URL(request.url).pathname.endsWith('/data/campsites/' + name)) {
          await aside.put(location.origin + '/aside?' + new URLSearchParams({key, url: request.url}), await cache.match(request)); await cache.delete(request); } }
    }, name);
    await page.reload({waitUntil: 'domcontentloaded'});
    await page.locator('#kt-stay-open').click();
    await expect(d.locator('#kt-stay-camps'), name).toContainText('Could not verify the plan. Reconnect and try again.', {timeout: 60000});
    await expect(d.locator('.kt-stay-cell'), name).toHaveCount(0);
    expect(await cachedCopies(page), name + ' was not refilled').not.toContain(name);
    await page.evaluate(async () => {
      const aside = await caches.open('test-aside');
      for (const request of await aside.keys()) { const at = new URL(request.url).searchParams; await (await caches.open(at.get('key'))).put(at.get('url'), await aside.match(request)); await aside.delete(request); }
    });
  }
  // With every file back in the cache the same plan opens, so the missing file was the reason.
  await page.reload({waitUntil: 'domcontentloaded'});
  await page.locator('#kt-stay-open').click();
  await expect(d.locator('.kt-stay-cell[data-status="base_closed"]')).toHaveCount(10, {timeout: 60000});
});

test('USGS camp and arrival elevations preserve zero and fail closed', async ({page, context}) => {
  const sent = await setup(page, context);
  let fail = false, origin;
  await page.route('**/api/stay-elevation.php?*', route => {
    const q = new URL(route.request().url()).searchParams;
    const atCamp = Math.abs(Number(q.get('lat')) - origin[1]) < 0.00001 && Math.abs(Number(q.get('lon')) - origin[0]) < 0.00001;
    return route.fulfill({json: {ok: true, feet: fail ? null : atCamp ? 0 : 100}});
  });
  const d = await fill(page);
  await expect.poll(() => sent.length).toBe(2);
  origin = sent[0].origin;
  const panel = d.locator('[data-hike$="vikingsholm-trail"] .kt-stay-elevation').first();
  await panel.locator('button').click();
  await expect(panel).toContainText('Difference: +100 ft');
  fail = true;
  await panel.locator('button').click();
  await expect(panel).toContainText('UNKNOWN');
  expect(sent.length).toBe(2);
});

test('failed or expired stay lookups never supply an all-clear or fabricated elevation', async ({page, context}) => {
  const sent = await setup(page, context);
  const fetched_at = SUMMER.toISOString(), old = new Date(+SUMMER - 3600000).toISOString();
  let mode = 'timeout', npsCalls = 0;
  await page.route('**/api/stay-nps.php*', r => { npsCalls++; return r.abort(); });
  await page.route(/\/api\/stay-(weather|fire|elevation)\.php\?/, r => {
    if (mode === 'timeout') return r.abort('timedout');
    if (mode === '500') return r.fulfill({status: 500, json: {ok: true, feet: 0, items: [], radius_mi: 25, fetched_at}});
    if (mode === 'blank') return r.fulfill({status: 200, body: ''});
    const expired = mode === 'expired';
    const stamp = expired ? old : fetched_at;
    if (r.request().url().includes('stay-fire')) return r.fulfill({json: {ok:true, fetched_at:stamp, radius_mi:25, items:[]}});
    return r.fulfill({json: {ok:true, state:'CA', alerts:{fetched_at:stamp, items:expired ? [{headline:'Expired notice'}] : []},
      forecast:{fetched_at:stamp, periods:expired ? [{name:'Yesterday', temperature:70, temperatureUnit:'F', shortForecast:'Sunny'}] : []}}});
  });
  const d = await fill(page);
  await expect.poll(() => sent.length).toBe(2);
  const weather = d.locator('[data-camp="' + FALLEN + '"] .kt-stay-weather');
  const fire = d.locator('[data-camp="' + FALLEN + '"] .kt-stay-fire');
  const elevation = d.locator('[data-hike$="vikingsholm-trail"] .kt-stay-elevation').first();
  for (mode of ['timeout', '500', 'blank', 'expired', 'empty']) {
    for (const panel of [weather, fire, ...(['expired', 'empty'].includes(mode) ? [] : [elevation])]) {
      await panel.locator('button').click();
      await expect(panel.locator('button')).toBeEnabled();
      await expect(panel).toContainText(/UNKNOWN/i);
      await expect(panel).not.toContainText(/No active alerts|0 ft|free|no permit required|Expired notice|Yesterday/i);
      if (mode !== 'empty') await expect(panel).not.toContainText('No active perimeters');
      if (mode === 'expired') await expect(panel).toContainText('Last fetched');
    }
  }
  expect(npsCalls).toBe(0);
  expect(sent.length).toBe(2);
});

test('Tahoe calendar uses destination today, updates both camps, shares the date and withholds unknown years', async ({page, context}) => {
  test.setTimeout(120000);
  await page.setViewportSize({width:390, height:844});
  const sent = await setup(page, context, {when:new Date('2027-01-16T03:00:00Z')});
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{writeText: async url => { window.copiedStay = url; }}});
    Object.defineProperty(navigator, 'share', {configurable:true, value:async ({url}) => {window.sharedStay = url;}});
  });
  const d = await fill(page), picker = d.locator('#kt-stay-trip-date');
  await expect(picker).toHaveValue('2027-01-15');
  await expect(d.locator('[data-status="base_closed"]')).toHaveCount(10);
  await picker.fill('2027-07-15');
  await expect(d.locator('[data-status="drive"]')).toHaveCount(9);
  await expect(d.locator('[data-status="walk"]')).toHaveCount(1);
  await expect(d.locator('.is-primary')).toContainText('use current reports');
  await expect(d.locator('.kt-stay-hikecard').filter({hasText:'use current reports'}).first()).toBeVisible();
  await expect.poll(() => sent.length, {timeout:30000}).toBe(2);
  await d.locator('[data-act="copy"]').click();
  await d.locator('[data-act="share"]').click();
  const [copied, shared] = await page.evaluate(() => [window.copiedStay, window.sharedStay]);
  expect(copied).toBe(shared);
  expect(Stay.decode(new URL(shared).hash).tripDate).toBe('2027-07-15');
  await picker.fill('2028-07-15');
  await expect(d.locator('[data-status="base_season_unknown"]')).toHaveCount(10);
  await expect(d.locator('#kt-stay-compare')).not.toContainText('Getting drive time');
  await page.waitForTimeout(1100);
  expect(sent.length).toBe(2);
  await picker.fill('');
  await expect(d.locator('[data-act="save"]')).toBeDisabled();
  await expect(d.locator('.kt-stay-cell')).toHaveCount(0);
  await d.locator('[data-act="today"]').click();
  await expect(picker).toHaveValue('2027-01-15');
  await expect(d.locator('[data-status="base_closed"]')).toHaveCount(10);
  await expect(d.locator('#kt-stay-hikes input:checked')).toHaveCount(5);
  await page.goto(shared, {waitUntil:'domcontentloaded'});
  await expect(picker).toHaveValue('2027-07-15', {timeout:60000});
  await expect(d.locator('[data-status="drive"]')).toHaveCount(9);
});

test('an impossible query date never enables seasonal routing before a valid day is chosen', async ({page, context}) => {
  const sent = await setup(page, context);
  await page.goto('/?plan-date=2027-02-30' + linkFor().slice(1), {waitUntil:'domcontentloaded'});
  const d = page.locator('#kt-stay');
  await expect(d.locator('#kt-stay-camps')).toContainText('Choose a valid trip date', {timeout:60000});
  await expect(d.locator('[data-act="save"]')).toBeDisabled();
  await expect(d.locator('.kt-stay-cell')).toHaveCount(0);
  expect(sent.length).toBe(0);
  await d.locator('#kt-stay-trip-date').fill('2027-07-15');
  await expect(d.locator('[data-status="drive"]')).toHaveCount(9);
  expect(new URL(page.url()).searchParams.has('plan-date')).toBe(false);
});

// 2.66.2 (WO-08 M3): Use My rig and an area change never resolve a cleared or invalid date on their own.
test('a cleared or impossible trip date stays unresolved through Use My rig and an area change', async ({page, context}) => {
  test.setTimeout(120000);
  const sent = await setup(page, context);
  await page.goto('/?plan-date=2027-02-30' + linkFor().slice(1), {waitUntil:'domcontentloaded'});
  const d = page.locator('#kt-stay'), picker = d.locator('#kt-stay-trip-date');
  await expect(d.locator('#kt-stay-camps')).toContainText('Choose a valid trip date', {timeout:60000});
  const unresolved = async () => {
    await expect(picker).toHaveValue('');
    await expect(d.locator('#kt-stay-camps')).toContainText('Choose a valid trip date');
    await expect(d.locator('[data-act="save"]')).toBeDisabled();
    await expect(d.locator('.kt-stay-cell')).toHaveCount(0);
  };
  await d.locator('[data-act="from-profile"]').click();
  await unresolved();
  await d.locator('#kt-stay-region').selectOption('zion');
  await unresolved();
  await d.locator('#kt-stay-region').selectOption('south-lake-tahoe');
  await unresolved();
  await page.waitForTimeout(1000);
  expect(sent.length).toBe(0);
  // The cleared path: a valid date, then cleared by the planner, then Use My rig.
  await picker.fill('2027-07-15');
  await expect(d.locator('#kt-stay-camps')).not.toContainText('Choose a valid trip date');
  await picker.fill('');
  await d.locator('[data-act="from-profile"]').click();
  await unresolved();
  await d.locator('#kt-stay-region').selectOption('zion');
  await unresolved();
  expect(await page.evaluate(() => KampTrailStay.plan().tripDate)).toBeUndefined();
  // Only a deliberate choice resolves it.
  await d.locator('[data-act="today"]').click();
  await expect(picker).not.toHaveValue('');
  await expect(d.locator('[data-act="save"]')).toBeEnabled();
  expect(sent.length).toBe(0);
});

// 2.66.2 (WO-08 M4): a campground that lists the length only for other equipment is never a base or backup.
test('other-equipment matches cannot be chosen, and restored or shared ones stay warnings outside the comparison', async ({page, context}) => {
  test.setTimeout(150000);
  const sent = await setup(page, context);
  const d = await fill(page);
  await expect(d.locator('[data-status="drive"]').first()).toBeVisible();
  await expect.poll(() => sent.length, {timeout:30000}).toBe(2);
  // A 35 ft truck camper: Fallen Leaf and Nevada Beach list 35 ft only for other equipment.
  await d.locator('#kt-stay-rig-type').selectOption('truck_camper');
  const inactive = async () => {
    await expect(d.locator('[data-inactive="primary"]')).toBeVisible({timeout:60000});
    await expect(d.locator('[data-inactive="backup"]')).toBeVisible();
    await expect(d.locator('.kt-stay-cell')).toHaveCount(0);
    await expect(d.locator('#kt-stay-compare')).toContainText('Choose a base campground');
  };
  await inactive();
  // Expanded: other alternative cards have both actions disabled, and a forced click changes nothing.
  const more = d.locator('[data-act="more-camps"]');
  if (await more.count()) await more.click();
  const hope = d.locator('[data-camp="ridb:232185"]');
  await expect(hope.locator('[data-act="primary"]')).toBeDisabled();
  await expect(hope.locator('[data-act="backup"]')).toBeDisabled();
  await page.evaluate(() => { for (const b of document.querySelectorAll('[data-camp="ridb:232185"] button[data-act]')) { b.disabled = false; b.click(); } });
  expect(await page.evaluate(() => [KampTrailStay.plan().primary, KampTrailStay.plan().backup])).toEqual([FALLEN, NEVADA]);
  await inactive();
  // Reload of the saved plan, then a shared link on a fresh page: still warnings, still nothing sent.
  const before = sent.length;
  await page.evaluate(() => localStorage.setItem('kt_stay_v1', JSON.stringify({...KampTrailStay.plan(), tripDate: '2027-07-15'})));
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#kt-stay-open').click();
  await inactive();
  await page.goto(linkFor({rig: {type: 'truck_camper', lengthFt: 35, hookups: []}, tripDate: '2027-07-15'}), {waitUntil:'domcontentloaded'});
  await inactive();
  await page.evaluate(() => { window.print = () => window.dispatchEvent(new Event('beforeprint')); });
  await d.locator('[data-act="print"]').click();
  await expect(page.locator('#kt-field-sheet')).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect(sent.length).toBe(before);
});

// 2.66.2 (WO-08 M5): a batch still in flight when the comparison is rebuilt is joined, not left pending or sent twice.
test('a superseded comparison never leaves drive times pending and never sends the same batch twice at once', async ({page, context}) => {
  test.setTimeout(120000);
  const sent = await setup(page, context, {delay: 3000});
  const d = await fill(page);
  await expect.poll(() => sent.length, {timeout:30000}).toBe(1);
  // Past the 700 ms debounce while the first batch is held, change only the vehicle kind. The lots stay eligible.
  await page.waitForTimeout(1000);
  await d.locator('#kt-stay-day-kind').selectOption('car');
  await expect(d.locator('[data-status="drive"]')).toHaveCount(9);
  await expect(d.locator('#kt-stay-compare')).not.toContainText('Getting drive time', {timeout:30000});
  await expect(d.locator('[data-status="drive"]').first()).toContainText('min');
  await page.waitForTimeout(1500);
  expect(sent.length).toBe(2);
  const keys = sent.map(b => JSON.stringify(b.origin));
  expect(new Set(keys).size).toBe(2);
  const overlap = sent.times[1] - sent.times[0];
  expect(overlap).toBeGreaterThanOrEqual(2900);
});

// 2.66.2 (WO-08 M7, L5): dated arrival conditions and their citations print even with both camps closed.
test('the printed sheet keeps dated lot closures, the pedestrian exception and one Bayview citation with both camps closed', async ({page, context}) => {
  test.setTimeout(120000);
  await setup(page, context, {when: WINTER});
  const d = await fill(page);
  await d.locator('#kt-stay-trip-date').fill('2027-01-19');
  await expect(d.locator('.kt-stay-cell[data-status="base_closed"]')).toHaveCount(10);
  await page.evaluate(() => { window.print = () => window.dispatchEvent(new Event('beforeprint')); });
  await d.locator('[data-act="print"]').click();
  const sheet = page.locator('#kt-field-sheet');
  await expect(sheet).toBeAttached();
  const taylor = sheet.locator('section').filter({hasText: 'Lake of the Sky Trail'});
  await expect(taylor).toContainText('From 2026-10-25: Taylor Creek Visitor Center and parking closed for winter on October 25, 2026. Pedestrian access is separate.');
  await expect(taylor.locator('a[href*="national-forest-facilities-lake-tahoe-closing-winter-0"]')).toContainText('Retrieved 2026-12-17');
  const bayview = sheet.locator('section').filter({hasText: 'Cascade Falls'});
  await expect(bayview).toContainText('From 2026-10-12: Bayview Day Use Area and Trailhead closed for winter on October 12, 2026.');
  const fee = bayview.locator('a[href*="EDW_RecInfraRecreationSites_02"]');
  await expect(fee).toHaveCount(1);
  await expect(fee).toContainText('Retrieved 2026-12-18');
  await expect(fee).toHaveAttribute('href', /site_id%3D%279310%27%20AND%20site_name%3D%27BAYVIEW%20TRAILHEAD%27/);
  await expect(sheet).not.toContainText('objectid%3D5070918');
  // Unrelated citations keep their own dates.
  await expect(bayview.locator('a[href*="bayview-trailhead-and-day-use-area"]')).toContainText('Retrieved 2026-12-17');
  for (const camp of ['Fallen Leaf Campground closed for winter on October 12, 2026.', 'Nevada Beach Campground closed for winter on October 12, 2026.'])
    await expect(sheet).toContainText('From 2026-10-12: ' + camp);
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
});

// 2.66.3 (WO-08 M6): a shown fire or weather result is checked again at each expiry, period end and freshness deadline,
// and on pageshow and visibilitychange. Expired items leave the card and stale results read UNKNOWN.
test('2.66.3: fire and weather cards drop expired items and turn UNKNOWN at their deadlines on a fake clock', async ({page, context}) => {
  test.setTimeout(120000);
  const sent = await setup(page, context, {install: true});
  let base = +SUMMER;
  const at = min => new Date(base + min * 60000).toISOString();
  const weather = () => ({ok: true, state: 'CA',
    forecast: {fetched_at: at(0), periods: [
      {name: 'This afternoon', startTime: at(-60), endTime: at(30), temperature: 81, temperatureUnit: 'F', shortForecast: 'Sunny'},
      {name: 'Tonight', startTime: at(30), endTime: at(720), temperature: 52, temperatureUnit: 'F', shortForecast: 'Clear'}]},
    alerts: {fetched_at: at(0), items: [{headline: 'Short advisory', expires: at(10)}, {headline: 'Long advisory', expires: at(300)}]}});
  const fire = () => ({ok: true, radius_mi: 25, fetched_at: at(0), items: [{name: 'Fixture fire', type: 'WF', distance_mi: 4, acres: 37, containment_pct: 10, source_at: at(0)}]});
  await page.route('**/api/stay-weather.php?*', r => r.fulfill({json: weather()}));
  await page.route('**/api/stay-fire.php?*', r => r.fulfill({json: fire()}));
  const d = await fill(page);
  await expect.poll(() => sent.length).toBe(2);
  // Hold time still from here so each step lands exactly where the test puts it.
  base = await page.evaluate(() => Date.now()) + 1000;
  await page.clock.pauseAt(base);
  const w = d.locator('[data-camp="' + FALLEN + '"] .kt-stay-weather'), f = d.locator('[data-camp="' + FALLEN + '"] .kt-stay-fire');
  await w.locator('button').click(); await f.locator('button').click();
  for (const text of ['Short advisory', 'Long advisory', 'This afternoon', 'Tonight']) await expect(w).toContainText(text);
  await expect(f).toContainText('Fixture fire');
  // 11 minutes: the first alert has expired. Nothing else has.
  await page.clock.runFor(11 * 60000);
  await expect(w).not.toContainText('Short advisory');
  await expect(w).toContainText('Long advisory');
  await expect(f).toContainText('Fixture fire');
  // 16 minutes: fire perimeters and statewide alerts are past their 15-minute freshness.
  await page.clock.runFor(5 * 60000);
  await expect(f).toContainText('Fire perimeters UNKNOWN. Stale.');
  await expect(f).not.toContainText('Fixture fire');
  await expect(w).toContainText('State alerts UNKNOWN. Stale.');
  await expect(w).not.toContainText('Long advisory');
  await expect(w).toContainText('This afternoon');
  // 31 minutes: the first forecast period has ended.
  await page.clock.runFor(15 * 60000);
  await expect(w).not.toContainText('This afternoon');
  await expect(w).toContainText('Tonight');
  // 61 minutes: the forecast is past its hour of freshness.
  await page.clock.runFor(30 * 60000);
  await expect(w).toContainText('Forecast UNKNOWN. Stale.');
  await expect(w).not.toContainText('Tonight');
  expect(sent.length).toBe(2);
});

test('2.66.3: returning to the page re-checks a shown result even when its timer never ran', async ({page, context}) => {
  test.setTimeout(120000);
  const sent = await setup(page, context, {install: true});
  let base = +SUMMER;
  const at = min => new Date(base + min * 60000).toISOString();
  await page.route('**/api/stay-weather.php?*', r => r.fulfill({json: {ok: true, state: 'CA',
    forecast: {fetched_at: at(0), periods: [{name: 'Tonight', startTime: at(0), endTime: at(720), temperature: 52, temperatureUnit: 'F', shortForecast: 'Clear'}]},
    alerts: {fetched_at: at(0), items: [{headline: 'Long advisory', expires: at(300)}]}}}));
  await page.route('**/api/stay-fire.php?*', r => r.fulfill({json: {ok: true, radius_mi: 25, fetched_at: at(0), items: [{name: 'Fixture fire', type: 'WF', distance_mi: 4, acres: 37, containment_pct: 10, source_at: at(0)}]}}));
  const d = await fill(page);
  await expect.poll(() => sent.length).toBe(2);
  base = await page.evaluate(() => Date.now()) + 1000;
  await page.clock.pauseAt(base);
  const w = d.locator('[data-camp="' + FALLEN + '"] .kt-stay-weather'), f = d.locator('[data-camp="' + FALLEN + '"] .kt-stay-fire');
  await w.locator('button').click(); await f.locator('button').click();
  await expect(f).toContainText('Fixture fire');
  await expect(w).toContainText('Long advisory');
  // A suspended tab: the clock is paused, so no timer runs, but the wall clock moves on 20 minutes (setSystemTime fires no timers).
  await page.clock.setSystemTime(new Date(base + 20 * 60000));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(f).toContainText('Fire perimeters UNKNOWN. Stale.');
  await expect(w).toContainText('State alerts UNKNOWN. Stale.');
  await expect(w).toContainText('Tonight');
  // A page restored from the back-forward cache an hour later.
  await page.clock.setSystemTime(new Date(base + 70 * 60000));
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')));
  await expect(w).toContainText('Forecast UNKNOWN. Stale.');
  await expect(w).not.toContainText('Tonight');
});
