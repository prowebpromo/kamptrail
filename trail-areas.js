/* Compare mapped hiking segments first, then look for camps around a cell center. */
(function (global) {
  'use strict';

  const sourceURL = 'https://www.usgs.gov/national-digital-trails/how-access-or-view-usgs-trails-dataset';
  const t = (key, params = {}) => global.KampTrailI18n?.t(key, params) ??
    key.replace(/\{(\w+)\}/g, (token, name) => Object.hasOwn(params, name) ? String(params[name]) : token);
  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function button(text, action, className) {
    const node = element('button', className, text);
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  function selectField(text, className, options, initial) {
    const label = element('label', '', text);
    const select = element('select', className);
    for (const [value, title] of options) {
      const option = element('option', '', title);
      option.value = value;
      select.append(option);
    }
    select.value = initial;
    label.append(select);
    return {label, select};
  }
  function statusNode(className) {
    const node = element('p', className);
    node.setAttribute('role', 'status');
    return node;
  }
  function pointLabel([lng, lat]) {
    return t('{lat}°, {lng}°', {lat: lat.toFixed(3), lng: lng.toFixed(3)});
  }

  function mount(map, layerGroup) {
    const box = element('div', 'kt-trail-areas');
    const disclosure = element('details');
    disclosure.open = true;
    const summary = element('summary', '', t('Trail-first discovery'));
    const body = element('div', 'kt-trail-area-body');
    const search = button(t('Search this map area'), refresh, 'kt-trail-area-search');
    const status = statusNode('kt-trail-area-status');
    const places = element('div', 'kt-trail-area-places');
    places.append(
      button(t('Yosemite Valley, CA'), () => searchPlace(37.736, -119.563)),
      button(t('Sand Flats, UT'), () => searchPlace(38.568, -109.527))
    );
    function searchPlace(lat, lng) {
      map.setView([lat, lng], 12, {animate:false});
      refresh();
    }
    const grid = element('div', 'kt-trail-area-grid');
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', t('Choose a grid cell'));
    const date = element('span', 'kt-trail-area-date');
    const source = element('a', 'kt-trail-area-credit', t('Data compiled by the U.S. Geological Survey'));
    source.href = sourceURL;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    const sourceLine = element('p', 'kt-trail-area-source');
    sourceLine.append(source, date);
    const days = selectField(t('Hiking days wanted'), 'kt-trail-days',
      [2, 3, 4, 5, 6, 7].map(value => [String(value), String(value)]), '5');
    const summary2 = statusNode('kt-trail-summary');
    const rating = element('div', 'kt-trail-difficulty');
    rating.append(
      element('p', '', t('Difficulty: Not rated')),
      element('p', 'kt-fine', t('USGS trail data has no easy, moderate or strenuous rating and no elevation gain. Use the Topo map to read contour lines along the trail.')),
      button(t('Show Topo map'), () => global.KampTrailLayers?.setBase?.('Topo'), 'kt-trail-topo')
    );

    const climb = element('section', 'kt-trail-area-climb');
    climb.hidden = true;
    const climbStatus = statusNode('kt-trail-climb-status');
    const climbList = element('ol', 'kt-trail-climb-list');
    let climbRun = 0;
    const FEET = 3.28084;
    const feet = metres => Math.round(metres * FEET).toLocaleString(global.KampTrailI18n?.locale?.() || 'en-US');
    async function estimateClimb() {
      const run = ++climbRun;
      climbList.replaceChildren();
      const index = lastResult.areas.findIndex(item => item.id === selected.id);
      const trails = lastResult.trails.filter(trail => trail.cellMiles[index] > 0)
        .sort((a, b) => b.cellMiles[index] - a.cellMiles[index] || a.name.localeCompare(b.name)).slice(0, 4);
      if (!trails.length) { climbStatus.textContent = t('No named trails in this cell to estimate.'); return; }
      climbButton.disabled = true;
      let finished = 0;
      for (const trail of trails) {
        climbStatus.textContent = t('Estimating climbing: {done} of {total} trails…', {done:finished, total:trails.length});
        const item = element('li');
        item.append(element('strong', '', trail.name));
        try {
          const result = await global.KampTrailTrailElevation.estimate(trail.paths);
          if (run !== climbRun || closed) return;
          const info = result.summary;
          item.append(element('span', 'kt-trail-climb-detail', info
            ? t('Climb about {gain} ft, descent about {loss} ft, high point {high} ft. {points} sample points, about {spacing} ft apart.',
              {gain:feet(info.gainM), loss:feet(info.lossM), high:feet(info.maxM), points:result.samples, spacing:feet(result.spacingMeters)})
              + (result.partsUsed < result.partsTotal ? ' ' + t('Sampled the longest {used} of {total} mapped parts.', {used:result.partsUsed, total:result.partsTotal}) : '')
            : result.unavailable ? t('The terrain service did not answer for part of this trail. Try again in a minute.')
            : t('USGS has no elevation data for part of this trail.')));
        } catch (error) {
          if (run !== climbRun || closed) return;
          item.append(element('span', 'kt-trail-climb-detail', error?.status === 429 || error?.status === 503
            ? t('The terrain service is busy. Try again in a minute.') : t('Terrain data unavailable for this trail.')));
          climbList.append(item);
          break;
        }
        climbList.append(item);
        finished++;
      }
      if (run !== climbRun || closed) return;
      climbButton.disabled = false;
      climbStatus.textContent = t('USGS terrain at sampled points along the mapped path. Sparse samples understate climbing. This is not a difficulty rating.');
    }
    const climbButton = button(t('Estimate climbing for the longest trails'), estimateClimb, 'kt-trail-climb-button');
    climb.append(climbButton, climbStatus, climbList);

    const campSection = element('section', 'kt-trail-area-nearby');
    campSection.hidden = true;
    const campHeading = element('h3');
    const centerNote = element('p', 'kt-trail-area-center');
    const headsNote = element('p', 'kt-trail-area-heads');
    headsNote.setAttribute('role', 'status');
    const radii = [2, 5, 10, 15, 25].map(value => [String(value), t('{radius} miles', {radius:value})]);
    const radius = selectField(t('Radius'), 'kt-trail-area-radius', radii, '5');
    const existing = global.KampTrailFilters?.getFilters?.() || {};
    const cost = selectField(t('Fee'), 'kt-trail-area-cost', [
      ['all', t('All fees')], ['free', t('Free')], ['paid', t('Paid')]
    ], ['free', 'paid'].includes(existing.cost) ? existing.cost : 'all');
    const type = selectField(t('Camping type'), 'kt-trail-area-type', [
      ['all', t('All camping')], ['dispersed', t('Dispersed')]
    ], existing.type === 'dispersed' ? 'dispersed' : 'all');
    const filters = element('div', 'kt-trail-area-filters');
    filters.append(radius.label, cost.label, type.label);
    const campStatus = statusNode('kt-trail-camp-status');
    const camps = element('ol', 'kt-trail-area-camps');
    const more = button(t('Show more campgrounds'), () => appendCamps(), 'kt-trail-area-more');
    const retry = button(t('Retry campground search'), loadCamps);
    more.hidden = retry.hidden = true;
    campSection.append(campHeading, centerNote, headsNote, filters, campStatus, camps, more, retry);
    body.append(search, status, places, days.label, summary2, grid, climb, rating, sourceLine, campSection);
    disclosure.append(summary, body);
    box.append(disclosure);
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);
    const control = L.control({position:'topright'});
    control.onAdd = () => box;
    control.addTo(map);

    const shapes = new Map();
    const choices = new Map();
    let selected = null;
    let areaRequest;
    let campRequest;
    let matches = [];
    let shown = 0;
    let closed = false;
    let lastResult = null;
    const driveTimes = new Map();
    let heads = [];
    let headsReady = Promise.resolve();
    let headRequest = null;

    function clearResults() {
      campRequest?.abort();
      headRequest?.abort();
      heads = [];
      headsReady = Promise.resolve();
      headsNote.textContent = '';
      selected = null;
      matches = [];
      shown = 0;
      campSection.hidden = true;
      grid.replaceChildren();
      camps.replaceChildren();
      choices.clear();
      driveTimes.clear();
      shapes.clear();
      layerGroup.clearLayers();
      date.textContent = '';
      rating.hidden = true;
      summary2.textContent = '';
      climbRun++;
      climb.hidden = true;
      climbList.replaceChildren();
      climbStatus.textContent = '';
      lastResult = null;
    }
    function updateSummary() {
      if (!lastResult) return;
      const wanted = Number(days.select.value);
      const total = lastResult.namedTrails;
      summary2.textContent = total >= wanted
        ? t('Named trails across these cells: {count}. That covers {days} hiking days.', {count:total, days:wanted})
        : t('Named trails across these cells: {count}. That is fewer than {days} hiking days. Unnamed segments may still hold more hikes.', {count:total, days:wanted});
      for (const [id, choice] of choices) {
        const area = lastResult.areas.find(item => item.id === id);
        choice.trails.textContent = area.namedTrails === 1 ? t('1 named trail') : t('{count} named trails', {count:area.namedTrails});
      }
    }
    days.select.onchange = updateSummary;
    function appendCamps() {
      const end = Math.min(matches.length, shown + 20);
      for (; shown < end; shown++) {
        const camp = matches[shown];
        const item = element('li');
        const link = element('a', 'kt-trail-area-camp-name', camp.name);
        link.href = global.KampTrailShare.linkFor({site:camp.id});
        // A second click on an already-open share URL doesn't fire hashchange.
        link.onclick = event => {
          if (event.button === 0 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey &&
              link.href === location.href && global.KampTrailData.focusCampsite(camp.id)) event.preventDefault();
        };
        item.append(link, element('span', '', t('{miles} mi', {miles:camp.miles.toFixed(1)})));
        const drive = element('span', 'kt-trail-area-drive');
        drive.setAttribute('role', 'status');
        const key = selected.id + '|' + camp.id;
        const show = (minutes, head) => {
          drive.dataset.band = minutes <= 30 ? 'near' : minutes <= 45 ? 'ok' : 'far';
          const band = minutes <= 30 ? t('{minutes} min drive. 30 min or less.', {minutes})
            : minutes <= 45 ? t('{minutes} min drive. Within 45 min.', {minutes}) : t('{minutes} min drive. Over 45 min.', {minutes});
          drive.textContent = head ? t('To {name} trailhead: {band}', {name:head, band}) : band;
        };
        const check = button(t('Check drive time'), async () => {
          check.disabled = true;
          drive.textContent = t('Calculating a car route…');
          const area = selected;
          try {
            await headsReady;
            if (closed || selected !== area) return;
            // Route to the trailhead nearest this campground in a straight line. Fall back to the cell center.
            const head = heads.reduce((best, h) => {
              const miles = global.KampTrailRoutes.miles([camp.lng, camp.lat], [h.lng, h.lat]);
              return !best || miles < best.miles ? {...h, miles} : best;
            }, null);
            const target = head ? [head.lng, head.lat] : area.center;
            // A campground at the target needs no route, and the router rejects identical points.
            const same = camp.lng === target[0] && camp.lat === target[1];
            const route = same ? {duration: 0} : await global.KampTrailRoutes.calculate([target, [camp.lng, camp.lat]]);
            const minutes = Math.max(1, Math.round(route.duration / 60));
            driveTimes.set(key, {minutes, head:head?.name || ''});
            if (!closed && selected === area) { show(minutes, head?.name || ''); check.remove(); }
          } catch (error) {
            drive.textContent = error?.message || t('Drive time unavailable.');
            check.disabled = false;
          }
        }, 'kt-trail-area-drive-check');
        if (driveTimes.has(key)) show(driveTimes.get(key).minutes, driveTimes.get(key).head); else item.append(check);
        item.append(drive);
        camps.append(item);
      }
      more.hidden = shown >= matches.length;
    }
    async function loadCamps() {
      campRequest?.abort();
      if (!selected || closed) return;
      const request = new AbortController();
      campRequest = request;
      const miles = Number(radius.select.value);
      matches = [];
      shown = 0;
      camps.replaceChildren();
      retry.hidden = more.hidden = true;
      campStatus.textContent = t('Finding nearby campgrounds…');
      try {
        const result = await global.KampTrailAreaCamps.nearby(selected.center, miles, {
          cost:cost.select.value, type:type.select.value
        }, {signal:request.signal});
        if (request.signal.aborted || closed) return;
        matches = result;
        campStatus.textContent = matches.length
          ? t('Campgrounds within {radius} mi: {count}', {radius:miles, count:matches.length})
          : t('No matching campgrounds within {radius} mi.', {radius:miles});
        appendCamps();
      } catch (error) {
        if (request.signal.aborted || closed) return;
        campStatus.textContent = t('Campground data unavailable. Retry to check this area.');
        retry.hidden = false;
      }
    }
    async function loadHeads(area) {
      headRequest?.abort();
      const request = new AbortController();
      headRequest = request;
      heads = [];
      headsNote.textContent = t('Checking Forest Service trailheads…');
      headsReady = (async () => {
        try {
          const found = await global.KampTrailAreaCamps.trailheads(area.bounds, {signal:request.signal});
          if (request.signal.aborted || closed || selected !== area) return;
          heads = found;
          headsNote.textContent = found.length
            ? t('Forest Service trailheads in this cell: {count}. Drive times go to the one nearest each campground.', {count:found.length})
            : t('No Forest Service trailheads listed in this cell. Drive times go to the cell center.');
        } catch (error) {
          if (request.signal.aborted || closed) return;
          headsNote.textContent = t('Trailhead data unavailable. Drive times go to the cell center.');
        }
      })();
    }
    for (const field of [radius, cost, type]) field.select.onchange = loadCamps;

    function choose(area) {
      if (closed || selected?.id === area.id) return;
      selected = area;
      for (const [id, choice] of choices) {
        const active = id === area.id;
        choice.node.setAttribute('aria-pressed', String(active));
        shapes.get(id).setStyle({
          color:active ? '#13533b' : '#466952', weight:active ? 3 : 2,
          dashArray:active ? null : '5 4', fillOpacity:active ? 0.22 : 0.06
        });
      }
      shapes.get(area.id).bringToFront();
      campHeading.textContent = t('Campgrounds near the {cell} cell', {cell:choices.get(area.id).name});
      centerNote.textContent = t('Straight-line miles from cell center ({point}). Drive times are car routes to a Forest Service trailhead in the cell when one is listed, otherwise to the cell center.', {point:pointLabel(area.center)});
      campSection.hidden = false;
      climbRun++;
      climbList.replaceChildren();
      climbStatus.textContent = '';
      climbButton.disabled = false;
      climb.hidden = !global.KampTrailTrailElevation || !global.KampTrailRouteElevation;
      loadHeads(area);
      loadCamps();
    }
    function render(result) {
      // Match card positions to the geographic grid, so a selection is easy to find on the map.
      const sorted = [...result.areas].sort((a,b) => b.center[1] - a.center[1] || a.center[0] - b.center[0]);
      const names = [t('Northwest'), t('Northeast'), t('Southwest'), t('Southeast')];
      sorted.forEach((area, i) => {
        const name = names[i];
        const node = button('', () => choose(area), 'kt-trail-area-choice');
        node.setAttribute('aria-pressed', 'false');
        node.dataset.areaId = area.id;
        node.dataset.lng = area.center[0];
        node.dataset.lat = area.center[1];
        const agencies = area.agencies.length ? area.agencies.map(agency =>
          agency === 'Publisher unspecified' ? t('Publisher unreported') : agency).join(', ')
          : area.segmentCount ? t('Publisher unreported') : t('None mapped');
        node.append(
          element('strong', 'kt-trail-area-label', name),
          element('span', 'kt-trail-segments', area.segmentCount === 1 ? t('1 mapped segment')
            : t('{count} mapped segments', {count:area.segmentCount})),
          element('span', 'kt-trail-named'),
          element('span', 'kt-trail-miles', t('{miles} mapped mi', {miles:area.miles.toFixed(1)})),
          element('span', 'kt-trail-agencies', t('Publishers: {agencies}', {agencies}))
        );
        const [west, south, east, north] = area.bounds;
        const shape = L.rectangle([[south, west], [north, east]], {
          color:'#466952', weight:2, dashArray:'5 4', fillColor:'#398050', fillOpacity:0.06, bubblingMouseEvents:false
        }).addTo(layerGroup);
        shape.bindTooltip(document.createTextNode(name));
        shape.on('click', () => choose(area));
        shapes.set(area.id, shape);
        choices.set(area.id, {node, name, trails:node.querySelector('.kt-trail-named')});
        grid.append(node);
      });
      lastResult = result;
      updateSummary();
      date.textContent = t(' · Checked {date} UTC', {date:String(result.checkedAt).slice(0, 10)});
      rating.hidden = false;
      status.textContent = sorted.some(a => a.segmentCount)
        ? t('Select a cell to find campgrounds. A segment crossing cells counts in each. Miles include only the part inside.')
        : t('No mapped hiking segments in these cells. USGS coverage varies by area.');
    }
    async function refresh() {
      areaRequest?.abort();
      clearResults();
      places.hidden = map.getZoom() >= 9;
      if (map.getZoom() < 9) {
        status.textContent = t('Choose a starting area below, or zoom in on a park or town and search.');
        search.disabled = false;
        return;
      }
      const center = map.wrapLatLng(map.getCenter());
      const point = [center.lng, center.lat];
      const request = new AbortController();
      areaRequest = request;
      status.textContent = t('Checking USGS hiking segments…');
      search.disabled = true;
      try {
        const result = await global.KampTrailAreaData.loadAreas(point, {signal:request.signal});
        if (!request.signal.aborted && !closed) render(result);
      } catch (error) {
        if (request.signal.aborted || closed) return;
        clearResults();
        status.textContent = error?.code === 'too-dense'
          ? t('This area exceeds the USGS search size limit. Move the map and search a different area.')
          : t('USGS trail data unavailable. Retry or search another map area.');
      } finally {
        if (!request.signal.aborted && !closed) search.disabled = false;
      }
    }
    refresh();
    return () => {
      closed = true;
      areaRequest?.abort();
      clearResults();
      control.remove();
    };
  }
  global.KampTrailTrailAreas = {mount};
})(window);
