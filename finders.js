/* Free dump stations and drinkable RV water, closest first. Every row states what its own record says and where that came from. */
(function (root) {
  'use strict';
  const VERSION = '2.77.0';
  const t = (key, params) => root.KampTrailI18n?.t(key, params) ?? String(key).replace(/\{([a-zA-Z0-9_]+)\}/g, (token, name) => Object.hasOwn(params || {}, name) ? String(params[name]) : token);
  const KINDS = {'free-dump-stations': 'dump', 'rv-water': 'water'};
  const PAGE = 10;
  let session = null;

  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function button(label, action) {
    const node = element('button', label, 'btn');
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  function title(row) {
    if (row.name) return row.name;
    const kind = row.kind === 'water' ? t('Unnamed water fill point') : t('Unnamed dump station');
    return row.beside ? t('{kind}, about {feet} ft from {name}', {kind, feet: row.beside.feet, name: row.beside.name}) : kind;
  }
  function place(row) {
    if (!row.near) return row.state;
    const city = `${row.near.name}, ${row.near.state}`;
    return row.near.miles < 1 ? t('In or next to {city}', {city}) : t('{miles} mi from {city}', {miles: row.near.miles, city});
  }
  function fee(row) {
    if (row.kind === 'dump') return row.basis === 'review' ? t('Free, per a source read {date}', {date: row.checked}) : t('Reported free on OpenStreetMap. Not confirmed with the operator');
    if (row.charge) return t('Price reported: {0}', {0: row.charge});
    return row.fee === 'no' ? t('Reported free') : row.fee === 'yes' ? t('Fee charged, amount not stated') : t('Fee not stated');
  }
  function facts(row) {
    const list = [fee(row)];
    if (row.kind === 'water') list.push(t('Tagged as drinking water. Not tested'));
    list.push(row.access === 'public' ? t('Open to the public, per the record') : t('Public access not stated'));
    if (row.closed) list.push(t('Closed for the season'));
    if (row.hours) list.push(t('Season and hours: {0}', {0: row.hours}));
    if (row.pins) list.push(t('{count} map pins here', {count: row.pins}));
    if (row.basis === 'osm') list.push(t('Map data read {date}', {date: row.checked}));
    return list;
  }
  // Nearest first. The distance is a straight line, never a drive.
  function nearest(rows, origin, confirmed = false) {
    const distance = root.KampTrailServices?.distance || require('./services.js').distance;
    return rows.filter(row => !confirmed || row.basis === 'review').map(row => ({row, miles: distance(origin, row.coordinates)}))
      .sort((a, b) => a.miles - b.miles || (a.row.id < b.row.id ? -1 : 1));
  }
  function show(s, row) {
    const [lng, lat] = row.coordinates, spot = [+lat.toFixed(5), +lng.toFixed(5)];
    s.hold = true;
    s.map.setView(spot, Math.max(s.map.getZoom(), 12), {animate: false});
    const box = s.map.getContainer(), rect = box.getBoundingClientRect();
    if (rect.top < 0 || rect.bottom > innerHeight) box.scrollIntoView({block: rect.height <= innerHeight ? 'nearest' : 'start', behavior: 'instant'});
    root.KampTrailLayers.openFacility({spot, facility: (row.kind === 'water' ? 'w:' : 'd:') + row.id});
  }
  function icon(row) {
    const meta = root.KampTrailServices.categories[row.kind];
    return root.L.divIcon({className: 'kt-svc-icon' + (row.closed ? ' kt-svc-icon-closed' : ''), html: `<span style="background:${row.closed ? '#5c5c5c' : meta.color}">${meta.letter}</span>`, iconSize: [24, 24], iconAnchor: [12, 12]});
  }
  function markers(s) {
    s.layer.clearLayers();
    for (const row of s.rows) {
      if (s.confirmed && row.basis !== 'review') continue;
      const marker = root.L.marker([row.coordinates[1], row.coordinates[0]], {icon: icon(row), title: title(row), keyboard: true});
      marker.ktFinderId = row.id;
      marker.on('click', () => show(s, row));
      s.layer.addLayer(marker);
    }
  }
  function render(s) {
    if (s !== session || !s.rows) return;
    const center = s.map.getCenter(), origin = s.origin || [center.lng, center.lat];
    const found = nearest(s.rows, origin, s.confirmed), shown = found.slice(0, s.limit);
    s.status.textContent = t(s.origin ? '{total} places on this list nationwide. The {count} closest to your location:' : '{total} places on this list nationwide. The {count} closest to the center of the map:', {total: found.length, count: shown.length}) +
      (s.offline ? ' ' + t('Showing the copy saved on this device.') : '');
    s.list.replaceChildren(...shown.map(({row, miles}) => {
      const li = element('li');
      li.dataset.finderId = row.id;
      const open = button(title(row), () => show(s, row));
      open.setAttribute('aria-label', t('Show {name} on the map', {name: title(row)}));
      li.append(open, element('span', t('{miles} mi away', {miles: miles < 10 ? miles.toFixed(1) : Math.round(miles)}) + ' · ' + place(row), 'kt-finder-place'), element('span', facts(row).join(' · '), 'kt-finder-facts'));
      if (row.source_url) {
        const link = element('a', t('Source checked'));
        link.href = row.source_url; link.target = '_blank'; link.rel = 'noopener noreferrer';
        li.append(link);
      }
      return li;
    }));
    s.more.hidden = found.length <= s.limit;
  }
  async function load(s) {
    s.status.textContent = t('Loading the list…');
    s.retry.hidden = true;
    try {
      const {data, offline} = await root.KampTrailServices.loadFinders();
      if (s !== session) return;
      s.rows = data.items.filter(row => row.kind === s.kind);
      s.offline = offline;
      markers(s); render(s);
    } catch {
      if (s !== session) return;
      s.status.textContent = t('This list could not load. Reconnect and retry.');
      s.retry.hidden = false;
    }
  }
  function open(container, map, mode) {
    close();
    const s = session = {map, mode, kind: KINDS[mode], origin: null, confirmed: false, limit: PAGE, rows: null, layer: root.L.layerGroup().addTo(map)};
    const box = s.box = element('section', '', 'kt-finder');
    box.setAttribute('aria-label', t(root.KampTrailBeta.modes[mode].label));
    const controls = element('div', '', 'kt-finder-controls');
    s.near = button(t('Use my location'), () => document.getElementById('near').click());
    controls.append(s.near);
    if (s.kind === 'dump') {
      const label = element('label'), input = element('input');
      input.type = 'checkbox'; input.name = 'finder-confirmed';
      input.onchange = () => { s.confirmed = input.checked; s.limit = PAGE; if (s.rows) { markers(s); render(s); } };
      label.append(input, ' ' + t('Only fees confirmed on a published source'));
      controls.append(label);
    }
    s.status = element('p'); s.status.setAttribute('role', 'status');
    s.list = element('ol', '', 'kt-finder-list');
    s.more = button(t('Show more'), () => { s.limit += PAGE; render(s); }); s.more.hidden = true;
    s.retry = button(t('Retry'), () => load(s)); s.retry.hidden = true;
    const scope = element('p', t('Distances are straight lines, not drives. RV size limits are not verified. Many places are missing, so an empty area does not mean there is none.') + ' ', 'kt-fine');
    const credit = element('a', '© OpenStreetMap contributors');
    credit.href = 'https://www.openstreetmap.org/copyright'; credit.target = '_blank'; credit.rel = 'noopener noreferrer';
    scope.append(credit);
    box.append(controls, s.status, s.list, s.more, s.retry, scope);
    container.append(box);
    // Opening a place moves the map. Keep the list in place then, so the reader does not lose their spot in it.
    s.moved = () => { if (s.hold) { s.hold = false; return; } if (!s.origin && !map._popup?.isOpen?.()) render(s); };
    map.on('moveend', s.moved);
    load(s);
  }
  function near(coordinates) {
    if (!session) return;
    session.origin = coordinates; session.limit = PAGE;
    session.near.textContent = coordinates ? t('Use the map center') : t('Use my location');
    render(session);
  }
  function close() {
    if (!session) return;
    const s = session; session = null;
    s.map.off('moveend', s.moved);
    s.map.closePopup();
    s.layer.remove(); s.box.remove();
  }
  const api = {version: VERSION, open, close, near, nearest, fee: row => fee(row), facts: row => facts(row), active: () => !!session};
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root.document) root.KampTrailFinders = api;
})(typeof window === 'object' ? window : globalThis);
