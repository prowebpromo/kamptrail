/* Optional campground context from public motorized-route and OHV-area maps. */
(function (global) {
  'use strict';

  function t(key, values = {}) {
    return global.KampTrailI18n?.t(key, values) ??
      key.replace(/\{(\w+)\}/g, (token, name) => values[name] ?? token);
  }

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function miles(value) {
    if (value === 0) return t('At the campground pin');
    if (value < 0.1) return t('Less than 0.1 mi');
    const amount = global.KampTrailI18n?.number(value, {maximumFractionDigits: 1}) ?? value.toFixed(1);
    return t('{distance} mi', {distance: amount});
  }

  function renderSource(result) {
    const {source, status, count, nearestMiles, checkedAt} = result;
    const item = element('li');
    item.dataset.source = source.id;
    item.dataset.status = status;
    const link = element('a', t(source.name));
    link.href = source.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    item.append(link);

    let detail = t('Unavailable. Coverage is unknown.');
    if (status === 'ok') {
      detail = source.kind === 'area' ? t('Designated area points: {count}', {count}) :
        source.kind === 'staging' ? t('Listed staging areas: {count}', {count}) :
        t('Motorized trail segments: {count}', {count});
      if (nearestMiles !== null) detail += ' · ' + t('Nearest: {distance}', {distance: miles(nearestMiles)});
    }
    item.append(element('p', detail));
    const checkedDate = checkedAt.slice(0, 10);
    const checked = element('time', t('Checked {date} UTC', {date: checkedDate}));
    checked.dateTime = checkedAt;
    const credit = element('small', source.credit + ' · ');
    credit.append(checked);
    item.append(credit);
    return item;
  }

  let map, group, control, view, campground, controller, popupView;
  let radius = 2;
  let results = [];

  function cancel() {
    controller?.abort();
    controller = null;
    results = [];
  }

  function countByKind(rows, kind) {
    const matching = rows.filter(row => row.source.kind === kind);
    const available = matching.filter(row => row.status === 'ok');
    if (!available.length) return t('Unknown');
    const count = available.reduce((sum, row) => sum + row.count, 0);
    if (available.length === matching.length) return String(count);
    return count ? t('at least {count}', {count}) : t('Unknown');
  }

  // Yes only where the Forest Service lists a staging area. Anything else is "not listed", never "no".
  function stagingLine(rows) {
    const row = rows.find(item => item.source.kind === 'staging');
    if (!row || row.status !== 'ok') return t('OHV staging area: unknown, the Forest Service source is unavailable.');
    if (row.count > 0) return t('OHV staging area: yes. The Forest Service lists one {distance} away.', {distance: miles(row.nearestMiles)});
    return t('OHV staging area: none listed by the Forest Service within {radius} miles. BLM and private staging are not covered.', {radius});
  }

  function summarize(rows) {
    const complete = rows.filter(row => row.status === 'ok');
    if (!complete.length) return t('OHV sources are unavailable. Nearby mapped use is unknown.');
    const distances = complete.filter(row => row.nearestMiles !== null).map(row => row.nearestMiles);
    const partial = complete.length !== rows.length;
    const counts = stagingLine(rows) + ' ' + t('Trail segments: {segments} · OHV area points: {areas}', {
      segments: countByKind(rows, 'segment'), areas: countByKind(rows, 'area')
    });
    if (!distances.length) return counts + '. ' + (partial ?
      t('No features returned by the available sources within {radius} miles. Some sources are unavailable.', {radius}) :
      t('No designated routes or OHV area points mapped within {radius} miles by these sources.', {radius}));
    const nearest = miles(Math.min(...distances));
    return t('Within {radius} miles', {radius}) + ' · ' + counts + '. ' + (partial ?
      t('Nearest mapped feature in the available sources: {distance}. Some sources are unavailable.', {distance: nearest}) :
      t('Nearest mapped feature: {distance}', {distance: nearest}));
  }

  function updatePopup() {
    if (!popupView) return;
    popupView.status.textContent = view.status.textContent;
    popupView.details.hidden = results.length === 0;
    popupView.list.replaceChildren(...results.map(renderSource));
  }

  function showStatus(message) {
    view.status.textContent = message;
    updatePopup();
  }

  function removePopup(event) {
    if (!popupView || (event && event.popup !== popupView.popup)) return;
    popupView.box.remove();
    popupView = null;
  }

  function measurementNote() {
    return element('p', t('Distances run straight from the campground pin to a mapped motorized trail or an off-highway vehicle (OHV) area point. Unmapped riding, informal staging and seasonal events may occur.'), 'kt-fine');
  }

  function attachPopup(popup, siteBox) {
    if (popupView?.popup === popup && siteBox.contains(popupView.box)) return;
    removePopup();
    const box = element('section', undefined, 'kt-ohv-popup');
    const heading = element('strong', t('Near OHV use'));
    box.setAttribute('aria-label', heading.textContent);
    const status = element('div', undefined, 'kt-ohv-popup-status');
    status.setAttribute('role', 'status');
    const details = element('details');
    details.hidden = true;
    const list = element('ul');
    details.append(element('summary', t('OHV sources and dates')), list, measurementNote());
    box.append(heading, status, details);
    // Keep the facility's own closure notice ahead of the optional context.
    const anchor = siteBox.querySelector('.kt-closure-notice') || siteBox.querySelector('h2');
    if (anchor) anchor.after(box);
    else siteBox.prepend(box);
    popupView = {popup, box, status, details, list};
  }

  async function refresh() {
    cancel();
    if (!view) return;
    view.results.replaceChildren();
    view.retry.hidden = true;
    view.summary.textContent = campground ? t('Near OHV use · {name}', {name: campground.name}) : t('Near OHV use');
    if (!campground) {
      showStatus(t('Select a campground on the map or campsite list.'));
      return;
    }

    showStatus(t('Checking OHV sources within {radius} miles…', {radius}));
    const current = new AbortController();
    controller = current;
    try {
      const rows = await global.KampTrailOHVData.load(campground.point, radius, {signal: current.signal});
      if (current !== controller) return;
      results = rows;
      view.results.replaceChildren(...rows.map(renderSource));
      showStatus(summarize(rows));
      view.retry.hidden = rows.every(row => row.status === 'ok');
    } catch {
      if (current !== controller) return;
      showStatus(t('OHV sources are unavailable. Nearby mapped use is unknown.'));
      view.retry.hidden = false;
    } finally {
      if (current === controller) controller = null;
    }
  }

  function selectCampground(event) {
    const siteBox = event.popup?.getElement?.()?.querySelector('.kt-site-popup[data-kt-place-id]');
    const id = siteBox?.dataset.ktPlaceId;
    const site = id && global.KampTrailData?.getCampsiteById(id);
    const point = site?.geometry?.coordinates;
    if (site?.geometry?.type !== 'Point' || !Array.isArray(point) ||
        !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return;
    const changed = campground?.id !== id || campground.point[0] !== point[0] || campground.point[1] !== point[1];
    if (changed) campground = {id, name: site.properties?.name || t('Unknown'), point: [point[0], point[1]]};
    if (!view) return;
    attachPopup(event.popup, siteBox);
    if (changed) refresh();
    else updatePopup();
  }

  function panel() {
    const box = element('div', undefined, 'kt-ohv-control');
    const details = element('details');
    details.open = !global.matchMedia('(max-width: 760px)').matches;
    const summary = element('summary', t('Near OHV use'));
    const body = element('div', undefined, 'kt-ohv-body');
    const label = element('label', t('OHV search radius'));
    const select = element('select');
    select.setAttribute('aria-label', t('OHV search radius'));
    for (const value of [2, 5]) {
      const option = element('option', t('{radius} miles', {radius: value}));
      option.value = String(value);
      select.append(option);
    }
    select.value = String(radius);
    select.onchange = () => {
      radius = Number(select.value);
      refresh();
    };
    label.append(select);
    const status = element('p', undefined, 'kt-ohv-status');
    status.setAttribute('role', 'status');
    const resultsList = element('ul', undefined, 'kt-ohv-results');
    const actions = element('div', undefined, 'kt-ohv-actions');
    const retry = element('button', t('Retry OHV sources'));
    retry.type = 'button';
    retry.onclick = refresh;
    const hide = element('button', t('Hide OHV information'));
    hide.type = 'button';
    hide.onclick = () => map.removeLayer(group);
    actions.append(retry, hide);
    body.append(label, status, resultsList, measurementNote(), actions);
    details.append(summary, body);
    box.append(details);
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);
    view = {summary, status, results: resultsList, retry};
    return box;
  }

  function init(activeMap) {
    if (group) return group;
    map = activeMap;
    group = L.layerGroup();
    map.on('popupopen', selectCampground);
    map.on('popupclose', removePopup);
    group.on('add', () => {
      // The map may already be showing a campground when the layer initializes.
      control = L.control({position: 'topright'});
      control.onAdd = panel;
      control.addTo(map);
      selectCampground({popup: map._popup});
      if (!view.status.textContent) refresh();
    });
    group.on('remove', () => {
      cancel();
      removePopup();
      control.remove();
      control = view = null;
    });
    return group;
  }

  function getStatus() {
    return {enabled: Boolean(view), selectedId: campground?.id ?? null, radius, loading: Boolean(controller), results: results.slice()};
  }

  global.KampTrailOHV = {version: '2.55.0', init, getStatus};
})(window);
