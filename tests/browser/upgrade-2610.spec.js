// 2.61.0: a visitor arriving from 2.60.x keeps their saved rig, filters and trip. Storage written by 2.60.4 is seeded
// before the 2.61.0 page loads. A service worker cannot read or clear localStorage, and the 2.61.0 worker keeps the
// same storage keys, so this is the state an upgraded install starts from.
const {test, expect} = require('@playwright/test');
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=', 'base64');
const profile = {format: 'kamptrail-rig-profile', schemaVersion: 1, id: '50c56c9d-7bbc-4d5e-8d4b-84049e903313', name: 'Tow rig', createdAt: '2026-10-30T12:00:00.000Z', updatedAt: '2026-10-30T12:00:00.000Z',
  displayUnits: {length: 'ft', weight: 'lb'}, rig: {category: 'trailer', travelLengthMm: 16764, campsiteFitLengthMm: 10668, heightMm: null, widthMm: null, weightKg: null},
  campsite: {cost: 'all', type: 'all', amenities: [], hookups: ['electric'], includeUnknownLength: false}};
const filters = {cost: 'all', type: 'all', rigSize: 'trailer', amenities: [], rigLength: 30, rigIncludeUnknown: false, hookups: ['electric'], minRating: 0, minReviews: 1};
const trip = [{id: 'ridb:232156', feature: {type: 'Feature', geometry: {type: 'Point', coordinates: [-106.7591667, 38.7272222]}, properties: {id: 'ridb:232156', name: 'ONE MILE', type: 'established', fee_status: 'paid'}}, note: 'base camp', arrive: '', depart: ''}];
for (const size of [{name: 'desktop', width: 1280, height: 900}, {name: 'phone', width: 390, height: 844}]) {
  test(`${size.name}: saved rig, filters and trip from 2.60.x survive the 2.61.0 upgrade`, async ({page, context}) => {
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize(size);
    await context.route(/^https:\/\//, r => r.fulfill({contentType: 'image/png', body: pixel}));
    await page.addInitScript(([p, f, s]) => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1');
      localStorage.setItem('kt_rig_profile_v1', JSON.stringify(p)); localStorage.setItem('kt_filters_mvp', JSON.stringify(f)); localStorage.setItem('kt_trip', JSON.stringify(s)); }, [profile, filters, trip]);
    await page.goto('/', {waitUntil: 'domcontentloaded'});
    await page.evaluate(() => window.KampTrailMapLoader?.start());
    await page.waitForFunction(() => window.KampTrailFilters?.getFilters?.() && window.KampTrailRigProfile && window.KampTrailTrip?.getStops?.().length > 0 && KampTrailFilters.getFilters().rigLength > 0, null, {timeout: 60000});
    const state = await page.evaluate(() => {
      const p = KampTrailRigProfile.getProfile(), f = KampTrailFilters.getFilters();
      return {schema: p.schemaVersion, category: p.rig.category, fit: p.rig.campsiteFitLengthMm, travel: p.rig.travelLengthMm, hookups: p.campsite.hookups,
        rigSize: f.rigSize, rigLength: f.rigLength, filterHookups: f.hookups, stops: KampTrailTrip.getStops().map(s => [s.id, s.note]),
        stored: JSON.parse(localStorage.getItem('kt_rig_profile_v1')).schemaVersion, criteria: KampTrailFilters.rigCriteria()};
    });
    // A generic trailer stays a generic trailer. The stored profile is not rewritten just by loading the page.
    expect(state).toMatchObject({schema: 2, category: 'trailer', fit: 10668, travel: 16764, hookups: ['electric'], rigSize: 'trailer', rigLength: 30,
      filterHookups: ['electric'], stops: [['ridb:232156', 'base camp']], stored: 1});
    expect([state.criteria.source, state.criteria.type, state.criteria.lengthFt]).toEqual(['filters', 'trailer', 30]);
    // The Filters panel shows the saved type among the new choices.
    await page.locator('#filters').click();
    await expect(page.locator('#f-rig')).toHaveValue('trailer');
    await expect(page.locator('#f-rig option')).toHaveCount(8);
    expect(errors).toEqual([]);
  });
}
