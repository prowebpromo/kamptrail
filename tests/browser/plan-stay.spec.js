// 2.63.0 MVP acceptance: South Lake Tahoe on a phone and a desktop. The router is intercepted. Every request body
// is recorded so the tests can prove what was sent and what never was.
const {test, expect} = require('@playwright/test');
const fs = require('node:fs'), path = require('node:path');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64');
const hikes = JSON.parse(fs.readFileSync(path.join(__dirname, '../../data/hikes/hikes.json'), 'utf8'));
const FALLEN = 'ridb:232769', NEVADA = 'ridb:232768', KENT = 'ridb:232874';
const point = id => hikes.arrivals[id].point;
// Synthetic, test-only: the Moraine lot set back to pending (its state before Codex's 2026-12-17 verification), to prove
// an unverified arrival is shown and never sent. This is the original acceptance item 3 shape: 8 drive, 1 walk, 1 pending.
const PENDING = 'arrival:usfs:fallen-leaf-moraine-parking';
const withPending = () => { const h = structuredClone(hikes); h.arrivals[PENDING] = {...h.arrivals[PENDING], state: 'pending', point: null}; return h; };
// References that are never arrivals: the Taylor Creek building and the CA-89 junction.
const NEVER = [[38.93563493, -120.0534906], [38.9333381, -120.0513083]];

// Documented open-season fixture: 15 July 2027. Bayview and Fallen Leaf publish mid-May to mid-October.
const SUMMER = new Date('2027-07-15T17:00:00Z'), WINTER = new Date('2027-01-15T17:00:00Z');
async function setup(page, context, {fixture = null, delay = 0, when = SUMMER} = {}) {
  const sent = [];
  await page.clock.setFixedTime(when);
  await context.route(/^https:\/\//, r => r.fulfill({contentType: 'image/png', body: pixel}));
  await page.route('**/api/drive-times.php', async r => {
    const body = JSON.parse(r.request().postData()); sent.push(body);
    if (delay) await new Promise(x => setTimeout(x, delay));
    await r.fulfill({contentType: 'application/json', body: JSON.stringify({ok: true, origin_gap_m: 12, calculated_at: new Date().toISOString(),
      results: body.destinations.map((d, i) => ({duration: 900 + i * 300, distance: 12000 + i * 4000, destination_gap_m: 20}))})});
  });
  if (fixture) await page.route('**/data/hikes/hikes.json', r => r.fulfill({contentType: 'application/json', body: JSON.stringify(fixture)}));
  return sent;
}
const near = (a, b) => Math.abs(a[0] - b[0]) < 2e-5 && Math.abs(a[1] - b[1]) < 2e-5;
async function fill(page, {length = '17', towing = false} = {}) {
  await page.goto('/', {waitUntil: 'domcontentloaded'});
  await page.locator('#kt-stay-open').click();
  const d = page.locator('#kt-stay');
  await expect(d).toBeVisible({timeout: 60000});
  await d.locator('#kt-stay-rig-type').selectOption('fifth_wheel');
  await d.locator('#kt-stay-rig-length').fill('35'); await d.locator('#kt-stay-rig-length').dispatchEvent('change');
  for (const box of await d.locator('[name="kt-stay-hookup"]').all()) if (await box.isChecked()) await box.uncheck();
  await d.locator('#kt-stay-day-kind').selectOption('pickup');
  await d.locator('#kt-stay-day-length').fill(length);
  if (towing) await d.locator('#kt-stay-day-towing').check();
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
      // Swap base and backup twice (Gate 7). William Kent has no published 2027 opening, so it would show closed.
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
        Object.defineProperty(navigator, 'share', {configurable: true, value: async ({url}) => { window.sharedURL = url; }});
      });
      await d.locator('[data-act="share"]').click();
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
