'use strict';
const assert = require('node:assert/strict');
const {expect} = require('@playwright/test');

const cases = [
  ['all', 'all', 'all'], ['free', 'free', 'all'], ['paid', 'paid', 'all'],
  ['dispersed', 'all', 'dispersed'], ['freeDispersed', 'free', 'dispersed'],
  ['paidDispersed', 'paid', 'dispersed']
];

async function checkFilters(page, {center, panel, phone}) {
  const selected = panel.locator('.kt-trail-area-choice[aria-pressed="true"]');
  await expect(selected).toHaveCount(1);
  const cell = await selected.evaluate(button => [Number(button.dataset.lng), Number(button.dataset.lat)]);
  assert.deepEqual(cell, Array.isArray(center) ? center : [center.lng, center.lat], 'Selected grid cell');

  // Read source rows only. Independently compute great-circle separation using unit-vector
  // cross/dot products. Never call the feature's matcher, distance helper or UI result API.
  const candidates = await page.evaluate(async ([longitude, latitude]) => {
    const catalogue = await window.KampTrailData.loadSearchIndex();
    if (catalogue.version !== 1 || catalogue.filter_version !== 1 || !catalogue.sites.length) {
      throw new Error('The published national filter index could not be verified.');
    }
    const rad = Math.PI / 180;
    const a = latitude * rad;
    const campingTypes = new Set(['established', 'dispersed', 'backcountry']);
    const local = [];
    for (const row of catalogue.sites) {
      if (!campingTypes.has(row.m?.t)) continue;
      const b = row.lat * rad;
      const d = (row.lng - longitude) * rad;
      const east = Math.cos(b) * Math.sin(d);
      const north = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d);
      const dot = Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(d);
      const miles = (6371.0088 / 1.609344) * Math.atan2(Math.hypot(east, north), dot);
      if (miles <= 10) local.push({id: row.id, name: row.name, cost: row.m.f, type: row.m.t, miles});
    }
    return local.sort((x, y) => x.miles - y.miles || x.name.localeCompare(y.name) || x.id.localeCompare(y.id));
  }, cell);
  const radiusSelect = panel.locator('.kt-trail-area-radius');
  const costSelect = panel.locator('.kt-trail-area-cost');
  const typeSelect = panel.locator('.kt-trail-area-type');
  const status = panel.locator('.kt-trail-camp-status');
  const more = panel.locator('.kt-trail-area-more');
  const entries = panel.locator('.kt-trail-area-camps li');
  await expect(radiusSelect).toHaveValue('5');
  await expect(costSelect).toHaveValue('all');
  await expect(typeSelect).toHaveValue('all');
  const report = [];
  for (const radius of [2, 5, 10]) {
    await radiusSelect.selectOption(String(radius));
    const counts = {radius};
    for (const [key, cost, type] of cases) {
      const rows = candidates.filter(row => row.miles <= radius &&
        (cost === 'all' || row.cost === cost) && (type === 'all' || row.type === type));
      await costSelect.selectOption(cost);
      await typeSelect.selectOption(type);
      const statusText = rows.length ? `Campgrounds within ${radius} mi: ${rows.length}` :
        `No matching campgrounds within ${radius} mi.`;
      await expect(status).toHaveText(statusText, {timeout: 30000});
      // The initial page displays up to 20 items. Verify each additional page loads.
      let visible = await entries.count();
      while (visible < rows.length) {
        await expect(more).toBeVisible();
        if (phone) await more.tap(); else await more.click();
        const expanded = await entries.count();
        assert.ok(expanded > visible, 'Show more must append campground rows');
        visible = expanded;
      }
      await expect(more).toBeHidden();
      const actual = await entries.evaluateAll(items => items.map(item => {
        const link = item.querySelector('a');
        return {id: new URLSearchParams(new URL(link.href).hash.slice(1)).get('site'),
          name: link.textContent, distance: item.querySelector('span').textContent};
      }));
      const expected = rows.map(row => ({id: row.id, name: row.name, distance: row.miles.toFixed(1) + ' mi'}));
      assert.deepEqual(actual, expected, `Ordered campground IDs, names and distances for ${radius} mi / ${key}`);
      counts[key] = actual.length;
    }
    report.push(counts);
  }
  await radiusSelect.selectOption('5');
  await costSelect.selectOption('all');
  await typeSelect.selectOption('all');
  await expect(status).toHaveText(report[1].all ? `Campgrounds within 5 mi: ${report[1].all}` : 'No matching campgrounds within 5 mi.');
  return report;
}

module.exports = {checkFilters};
