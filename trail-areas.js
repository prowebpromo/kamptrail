/* Compare mapped trails, then find camps near a listed trailhead or cell center. */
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
    const summary = element('summary');
    summary.append(element('span', 'kt-trail-title', t('Trail-first discovery')), element('span', 'kt-trail-short', t('Trails')));
    // Closing turns the layer off, so no bar is left on the map. It comes back from the map layers button.
    const closePanel = button(t('Close'), () => { map.removeLayer(layerGroup); document.querySelector('#map .leaflet-control-layers-toggle')?.focus({preventScroll:true}); }, 'kt-trail-area-close');
    closePanel.setAttribute('aria-label', t('Close trail-first discovery'));
    const body = element('div', 'kt-trail-area-body');
    const intro = element('p', 'kt-fine kt-trail-area-intro', t('Shows mapped hiking trails, listed trailheads and campgrounds for the area in the middle of the map. To check another area, move the map and search again.'));
    const search = button(t('Search this map area'), refresh, 'kt-trail-area-search');
    const status = statusNode('kt-trail-area-status');
    const places = element('div', 'kt-trail-area-places');
    places.append(
      button(t('Yosemite Valley, CA'), () => searchPlace(37.736, -119.563)),
      button(t('Sand Flats, UT'), () => searchPlace(38.568, -109.527))
    );
    function searchPlace(lat, lng) {
      map.setView([lat, lng], 13, {animate:false});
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

    // Named trails as a list. Selecting one shows it on the map.
    const trailSection = element('section', 'kt-trail-area-trails');
    trailSection.hidden = true;
    const trailHeading = element('h3');
    const trailNote = element('p', 'kt-fine', t('Select a name to see that trail on the map. Miles are the mapped part inside the area, not a hike length.'));
    const trailList = element('ol', 'kt-trail-area-trail-list');
    const blockHeads = element('p', 'kt-trail-area-block-heads');
    blockHeads.setAttribute('role', 'status');
    trailSection.append(trailHeading, trailNote, trailList);
    const headPicker = selectField(t('Find camps near a trailhead'), 'kt-trailhead-select', [], '');
    headPicker.label.hidden = true;
    // Scroll this control alone. Scrolling the whole document would move the map out of view.
    function reveal(section) {
      disclosure.open = true;
      const heading = section.querySelector('h3');
      heading.tabIndex = -1;
      heading.focus({preventScroll:true});
      box.scrollTop += section.getBoundingClientRect().top - summary.getBoundingClientRect().bottom - 6;
    }
    const jumpCamps = button(t('Nearby campgrounds'), () => reveal(campSection));
    const changeOrigin = button(t('Change search point'), () => {
      box.scrollTop += grid.getBoundingClientRect().top - summary.getBoundingClientRect().bottom - 6;
      const target = headPicker.label.hidden ? grid.querySelector('[aria-pressed=true]') : headPicker.select;
      target?.focus({preventScroll:true});
      if (!headPicker.label.hidden) box.scrollTop += headPicker.label.getBoundingClientRect().top - summary.getBoundingClientRect().bottom - 6;
    });
    const jumpTrails = button(t('Named trails'), () => reveal(trailSection));
    const reset = button(t('All four cells'), () => choose(null));
    const shortcuts = element('div', 'kt-trail-jumps');
    shortcuts.append(jumpTrails, jumpCamps, reset);
    shortcuts.hidden = true;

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
    // Rig fit uses the length in the Filters panel, or the saved rig profile when no filter length is set.
    const rigBox = element('div', 'kt-trail-area-rig-box');
    const check = (text, className) => {
      const label = element('label', 'kt-trail-area-check'), input = element('input', className), words = element('span', '', text);
      input.type = 'checkbox';
      label.append(input, words);
      return {label, input, words};
    };
    const rigFit = check('', 'kt-trail-area-rig');
    const rigUnknown = check(t('Include listings with no documented RV length'), 'kt-trail-area-rig-unknown');
    const rigAlso = element('p', 'kt-trail-area-rig-also');
    // Shown when the rig comes from the saved profile and not from Filters (2.61.0).
    const rigSourceNote = element('p', 'kt-trail-area-rig-source');
    rigSourceNote.append(element('span', '', t('Based on My rig. The map is not filtered by it.')), ' ', global.KampTrailFilters?.applyMyRigButton?.() || '');
    rigBox.append(rigFit.label, rigUnknown.label, rigAlso, rigSourceNote);
    rigBox.hidden = true;
    let rig = null;
    // 2.61.0: the one resolved rig every surface reads (KampTrailFilters.rigCriteria): the active filters when they
    // hold a length or hookups, otherwise the saved My rig profile.
    function rigSource() {
      const F = global.KampTrailFilters, criteria = F?.rigCriteria?.();
      if (!criteria?.lengthFt) return null;
      const feet = criteria.lengthFt;
      return {...criteria, rigLength:feet, rigSize:criteria.type, travelLength:criteria.travelFt, rigIncludeUnknown:criteria.includeUnknown, text:F.rigLengthText(feet)};
    }
    // Returns 'criteria' when the length, hookups or rig type changed, 'label' when only the display
    // unit changed, and '' otherwise. Rig fit is on by default once a length exists.
    function syncRig() {
      const next = rigSource(), key = value => value ? JSON.stringify([value.rigLength, value.rigSize, value.hookups, value.travelLength]) : '';
      const change = key(next) !== key(rig) ? 'criteria' : (next?.text || '') !== (rig?.text || '') ? 'label' : '';
      if (change === 'criteria' && next) { rigFit.input.checked = true; rigUnknown.input.checked = next.rigIncludeUnknown; }
      rig = next;
      rigBox.hidden = !rig;
      if (!rig) return change;
      const typed = rig.rigSize !== 'all' && rig.rigSize !== 'tent';
      rigFit.words.textContent = typed
        ? t('Fit my rig ({type}, {length} site length)', {type:global.DataQuality.rigTypeLabel(rig.rigSize), length:rig.text})
        : t('Fit my rig ({length} site length)', {length:rig.text});
      const on = rigFit.input.checked;
      rigUnknown.label.hidden = !on;
      const also = rig.hookups.map(name => t({electric:'Electric', water:'Water', sewer:'Sewer'}[name] || name));
      rigAlso.textContent = on && also.length ? t('Also required from your rig settings: {list}.', {list:also.join(', ')}) : '';
      rigAlso.hidden = !rigAlso.textContent;
      rigSourceNote.hidden = rig.source !== 'profile';
      return change;
    }
    const rigTip = element('div', 'kt-trail-area-rig-tip');
    const rigTipText = element('p');
    rigTip.append(rigTipText, button(t('Include them, labeled'), () => { rigUnknown.input.checked = true; loadCamps(); }));
    rigTip.hidden = true;
    const campStatus = statusNode('kt-trail-camp-status');
    const camps = element('ol', 'kt-trail-area-camps');
    const more = button(t('Show more campgrounds'), () => appendCamps(), 'kt-trail-area-more');
    const shownNote = element('p', 'kt-trail-area-shown');
    // 2.62.0 Trail-first drive times: one destination, named once, and one calculation for the campgrounds shown.
    const driveBox = element('div', 'kt-trail-area-drive-box');
    const driveTarget = element('p', 'kt-trail-area-drive-target');
    const driveNote = element('p', 'kt-trail-area-drive-note', t('Passenger-car estimates to each campground’s listed location, which is not a verified entrance. RV access and road conditions are not checked.'));
    const driveAll = button(t('Check drive times'), () => checkDrives(null), 'kt-trail-area-drive-all');
    const driveStatus = statusNode('kt-trail-area-drive-status');
    const driveCredit = element('p', 'kt-trail-area-drive-credit');
    driveBox.append(driveTarget, driveNote, driveAll, driveStatus, driveCredit);
    driveBox.hidden = true;
    const retry = button(t('Retry campground search'), loadCamps);
    more.hidden = retry.hidden = true;
    campSection.append(campHeading, centerNote, headsNote, changeOrigin, filters, rigBox, campStatus, driveBox, camps, rigTip, shownNote, more, retry);
    body.append(intro, search, status, places, days.label, summary2, grid, shortcuts, blockHeads, headPicker.label, trailSection, climb, rating, sourceLine, campSection);
    disclosure.append(summary, body);
    box.append(closePanel, disclosure);
    L.DomEvent.disableClickPropagation(box);
    L.DomEvent.disableScrollPropagation(box);
    const control = L.control({position:'topright'});
    control.onAdd = () => box;
    control.addTo(map);

    const shapes = new Map();
    const choices = new Map();
    const lines = new Map();
    const halos = [];
    let unnamedLine = null;
    let activeLine = null;
    let selected = null;
    let selectedHead = null;
    let fittedSearch = null;
    const headMarkers = new Map();
    let areaRequest;
    let campRequest;
    let matches = [];
    let shown = 0;
    let closed = false;
    let lastResult = null;
    // Results for the current drive-time destination only, by campground id. Cleared when the destination changes.
    const driveResults = new Map();
    const driveRows = new Map();
    let driveKey = '';
    let driveCalc = null;
    let driveFallback = false;
    let heads = [];
    let headsState = 'none';
    let headsCut = false;
    let headsReady = Promise.resolve();
    let headRequest = null;
    const inside = (bounds, item) => item.lng >= bounds[0] && item.lng < bounds[2] && item.lat >= bounds[1] && item.lat < bounds[3];
    const cellHeads = area => heads.filter(item => inside(area.bounds, item));
    const number = value => value.toLocaleString(global.KampTrailI18n?.locale?.() || 'en-US', {minimumFractionDigits:1, maximumFractionDigits:1});
    const lineStyle = active => ({color:active ? '#b3261e' : '#6a2fa0', weight:active ? 6 : 4, opacity:.95});

    function clearResults() {
      campRequest?.abort();
      headRequest?.abort();
      heads = [];
      headsCut = false;
      headsState = 'none';
      headsReady = Promise.resolve();
      headsNote.textContent = '';
      blockHeads.textContent = '';
      selected = selectedHead = null;
      headMarkers.clear();
      headPicker.label.hidden = shortcuts.hidden = true;
      headPicker.select.replaceChildren();
      matches = [];
      shown = 0;
      campSection.hidden = true;
      trailSection.hidden = true;
      trailList.replaceChildren();
      grid.replaceChildren();
      camps.replaceChildren();
      choices.clear();
      resetDrives();
      driveBox.hidden = true;
      shownNote.textContent = '';
      shapes.clear();
      lines.clear();
      halos.length = 0;
      unnamedLine = null;
      activeLine = null;
      map.closePopup();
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
      summary2.textContent = t('Different named trails in this search: {count}.', {count:total})
        + ' ' + t('Each cell counts the trail names that cross it. The total counts each name once. A trail can cross a cell without a trailhead there.')
        + ' ' + (total < wanted
          ? t('At one name per day, this is fewer than {days} hiking days. Check access and route length.', {days:wanted})
          : t('Planning {days} days? Check access and route length before counting a name as a hike.', {days:wanted}));
      for (const [id, choice] of choices) {
        const area = lastResult.areas.find(item => item.id === id);
        choice.trails.textContent = area.namedTrails === 1 ? t('1 named trail') : t('{count} named trails', {count:area.namedTrails});
      }
    }
    days.select.onchange = updateSummary;

    function trailPopup(trail) {
      const node = element('div', 'kt-trail-area-popup');
      const miles = trail.cellMiles.reduce((sum, value) => sum + value, 0);
      node.append(
        element('h2', '', trail.name),
        element('p', '', t('{miles} mapped mi inside the searched area', {miles:number(miles)})),
        element('p', '', t('Publishers: {agencies}', {agencies:trail.publishers.map(agency =>
          agency === 'Publisher unspecified' ? t('Publisher unreported') : agency).join(', ')})),
        element('p', '', t('Difficulty: Not rated')),
        element('p', 'kt-fine', t('A mapped line is not a trailhead, a walking route or proof of access. Confirm access and closures with the trail manager.'))
      );
      return node;
    }
    function showTrail(trail, move) {
      const line = lines.get(trail);
      if (!line || closed) return;
      if (activeLine && activeLine !== line) activeLine.setStyle(lineStyle(false));
      activeLine = line;
      line.setStyle(lineStyle(true));
      line.bringToFront();
      const bounds = line.getBounds();
      // Leave room for this panel on wide maps, so the trail is not drawn underneath it.
      const wide = map.getSize().x > 760;
      if (move && bounds.isValid()) map.fitBounds(bounds, {animate:false, maxZoom:15, paddingTopLeft:[30, 30], paddingBottomRight:[wide ? box.offsetWidth + 30 : 30, 30]});
      const first = trail.paths.reduce((a, b) => b.length > a.length ? b : a, trail.paths[0]);
      const middle = first[Math.floor(first.length / 2)];
      line.openPopup([middle[1], middle[0]]);
    }
    function renderTrails() {
      if (!lastResult) return;
      const index = selected ? lastResult.areas.findIndex(item => item.id === selected.id) : -1;
      const milesIn = trail => index < 0 ? trail.cellMiles.reduce((sum, value) => sum + value, 0) : trail.cellMiles[index];
      const list = lastResult.trails.filter(trail => milesIn(trail) > 0)
        .sort((a, b) => milesIn(b) - milesIn(a) || a.name.localeCompare(b.name));
      trailHeading.textContent = selected
        ? t('Named trails in the {cell} cell: {count}', {cell:choices.get(selected.id).name, count:list.length})
        : t('Named trails in the searched area: {count}', {count:list.length});
      trailList.replaceChildren(...list.map(trail => {
        const item = element('li');
        const open = button(trail.name, () => showTrail(trail, true), 'kt-trail-area-trail');
        open.setAttribute('aria-label', t('Show {name} on the map', {name:trail.name}));
        item.append(open, element('span', '', t('{miles} mi', {miles:number(milesIn(trail))})));
        return item;
      }));
      if (!list.length) trailList.append(element('li', 'kt-fine', t('No named trails here. Unnamed mapped segments are drawn as thin dashed lines.')));
      trailSection.hidden = false;
    }
    function updateHeadNotes() {
      if (selected) syncDriveTarget();
      const count = heads.length;
      const available = headsState === 'ready' || headsState === 'partial';
      for (const area of lastResult.areas) {
        const label = choices.get(area.id).node.querySelector('.kt-trail-head-count');
        label.textContent = available ? t('Listed trailheads: {count}', {count:cellHeads(area).length}) : '';
      }
      // List the points actually inside the selected cell, independent of crossing trail lines.
      const options = selected ? cellHeads(selected) : heads;
      headPicker.label.hidden = !available || !options.length;
      headPicker.select.replaceChildren(new Option(selected ? t('Use cell center') : t('Choose a trailhead'), ''));
      for (const item of options) {
        const opt = new Option(item.name + ' · ' + item.agency, String(heads.indexOf(item)));
        opt.selected = item === selectedHead;
        headPicker.select.append(opt);
      }
      blockHeads.textContent = headsState === 'loading' ? t('Checking Forest Service and BLM trailheads…')
        : headsState === 'failed' ? t('Trailhead data unavailable right now.')
        : count ? t('Trailheads listed in the searched area: {count}. They are the TH markers on the map. Sources: Forest Service and BLM. Other trailheads may exist.', {count})
          + (headsState === 'partial' ? ' ' + t('One of the two trailhead sources did not answer.') : '')
          + (headsCut ? ' ' + t('A source returned only its first 50, so this list is incomplete. Zoom in and search a smaller area for the rest.') : '')
        : headsState === 'partial' ? t('No trailheads returned. One of the two trailhead sources did not answer.')
        : headsState === 'ready' ? t('No trailheads listed here by the Forest Service or BLM. Trailheads can still exist. Check the Topo map and the land manager.') : '';
      if (!selected) { headsNote.textContent = ''; return; }
      if (selectedHead) {
        headsNote.textContent = t('Listed by {agency}. Confirm which trails you can reach here with the land manager.', {agency:selectedHead.agency});
        return;
      }
      const inCell = cellHeads(selected).length;
      const incomplete = headsState === 'partial' || headsCut;
      headsNote.textContent = headsState === 'loading' ? t('Checking Forest Service and BLM trailheads…')
        : headsState === 'failed' ? t('Trailhead data unavailable. Drive times go to the cell center.')
        : inCell ? t('Trailheads listed in this cell: {count}. Drive times go to the one nearest the cell center.', {count:inCell})
        : incomplete ? t('No trailheads returned for this cell. The list may be incomplete. Drive times go to the cell center.')
        : t('No trailheads listed in this cell by the Forest Service or BLM. Drive times go to the cell center.');
    }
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
        if (camp.fitText) {
          // The engine's own answer and wording, the same as on the map list, the card and route discovery.
          const fit = element('span', 'kt-trail-area-fit', camp.fitText);
          fit.dataset.ktFit = camp.fit;
          item.append(fit);
        }
        const drive = element('span', 'kt-trail-area-drive');
        drive.setAttribute('role', 'status');
        const check = button(t('Check drive time'), () => checkDrives([camp]), 'kt-trail-area-drive-check');
        check.hidden = true;
        driveRows.set(camp.id, {camp, drive, check});
        if (Array.isArray(camp.access) && global.DataQuality.drivable(campFeature(camp).properties,campFeature(camp).geometry.coordinates)) item.append(element('span', 'kt-trail-area-fit', t('BLM names four-wheel drive for this site. Open the listing for BLM’s wording.')));
        item.append(check, drive);
        camps.append(item);
      }
      more.hidden = shown >= matches.length;
      shownNote.textContent = matches.length ? t('Showing {shown} of {total}', {shown, total:matches.length}) : '';
      paintDrives();
    }
    const campFeature = camp => ({properties:{id:camp.id, name:camp.name, access_kinds:camp.access}, geometry:{coordinates:[camp.lng, camp.lat]}});
    function driveOrigin() {
      if (!selected) return null;
      const head = selectedHead || cellHeads(selected).reduce((best, h) => {
        const miles = global.KampTrailRoutes.miles(selected.center, [h.lng, h.lat]);
        return !best || miles < best.miles ? {...h, miles} : best;
      }, null);
      const point = head ? [head.lng, head.lat] : selected.center;
      return {head, point, key:JSON.stringify([selected.id, point]),
        feature:{properties:{id:head?.id || null, name:head?.name || ''}, geometry:{coordinates:point}}};
    }
    function resetDrives() {
      driveResults.clear();
      driveRows.clear();
      driveCalc = null;
      driveFallback = false;
      driveStatus.textContent = '';
      driveCredit.replaceChildren();
    }
    // Called whenever the trailhead list or the choice changes. A different destination discards every time shown.
    function syncDriveTarget() {
      const origin = driveOrigin();
      if (!origin) return;
      if (origin.key !== driveKey) { driveKey = origin.key; driveResults.clear(); driveCalc = null; driveStatus.textContent = ''; driveCredit.replaceChildren(); }
      driveTarget.textContent = origin.head
        ? t('Drive times go to {name} trailhead.', {name:origin.head.name})
        : t('Drive times go to the center of this cell. No listed trailhead is used.');
      paintDrives();
    }
    function showCredit() {
      const p = global.KampTrailRoutes?.provider?.() || {};
      const link = (text, href) => { const a = element('a', '', text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; return a; };
      driveCredit.replaceChildren(global.document.createTextNode(t('Car routes: {credit}.', {credit:p.attribution || 'OpenStreetMap contributors'}) + ' '),
        link(t('Fix the map'), p.fix_map || 'https://www.openstreetmap.org/fixthemap'));
    }
    function driveText(r) {
      if (r.status === 'ok') {
        const minutes = Math.max(1, Math.round(r.duration / 60));
        const band = minutes <= 30 ? t('30 min or less.') : minutes <= 45 ? t('Within 45 min.') : t('Over 45 min.');
        const gap = r.warn ? ' ' + t('The listed location is {gap} mi from the nearest road the router knows.', {gap:number(r.gap_m / 1609.344)}) : '';
        return {band:minutes <= 30 ? 'near' : minutes <= 45 ? 'ok' : 'far',
          text:t('{minutes} min, {road} road mi ({straight} mi straight line).', {minutes, road:number(r.distance / 1609.344), straight:number(r.straight_miles)}) + ' ' + band + gap};
      }
      if (r.status === 'withheld') return {text:r.state === 'map_point'
        ? (r.reason === 'access' ? t('BLM describes arrival by river or on foot. No drive time is offered. Open the listing for BLM’s wording.') : (r.reason ? r.reason + ' ' : '') + t('No drive time is offered.'))
        : t('Location under review. No drive time is shown.') + (r.reason ? ' ' + r.reason : '')};
      if (r.status === 'withheld_gap') return {text:t('The listed location is more than a mile from the nearest road the router knows. No drive time is shown until it is reviewed.')};
      if (r.status === 'withheld_gap_unknown') return {text:t('The router did not report how far the listed location is from a road. No drive time is shown.')};
      if (r.status === 'no_route') return {text:t('No road route found to the listed location.')};
      if (r.status === 'offline') return {text:t('Offline. No saved drive time for this campground.')};
      return {text:''};
    }
    // A place the destination rule refuses is answered at once, with no request.
    function refused(camp) {
      const d = global.DataQuality.destination(campFeature(camp).properties, [camp.lng, camp.lat]);
      return d.routable ? null : {id:camp.id, status:'withheld', state:d.state, reason:d.reason};
    }
    function pendingCamps() {
      return matches.slice(0, shown).filter(camp => !driveResults.has(camp.id) && !refused(camp));
    }
    function paintDrives() {
      if (!selected) return;
      driveBox.hidden = !shown;
      for (const {camp, drive, check} of driveRows.values()) {
        const r = driveResults.get(camp.id) || refused(camp);
        if (r) { const {text, band} = driveText(r); drive.textContent = text; if (band) drive.dataset.band = band; else delete drive.dataset.band; }
        else if (!drive.dataset.busy) { drive.textContent = ''; delete drive.dataset.band; }
        check.hidden = !driveFallback || !!r;
      }
      const max = Math.min(25, global.KampTrailRoutes?.driveSettings?.().tableMax || 25);
      const count = Math.min(pendingCamps().length, max);
      driveAll.hidden = driveFallback || !count;
      driveAll.textContent = count === 1 ? t('Check drive time for 1 campground') : t('Check drive times for {count} campgrounds', {count});
    }
    async function checkDrives(only) {
      await headsReady;
      if (closed || !selected) return;
      syncDriveTarget();
      const origin = driveOrigin(), area = selected, head = selectedHead;
      const max = Math.min(25, global.KampTrailRoutes?.driveSettings?.().tableMax || 25);
      const targets = (only || pendingCamps()).filter(camp => !driveResults.has(camp.id) && !refused(camp)).slice(0, max);
      if (!targets.length) return;
      const calc = driveCalc = {};
      const valid = () => !closed && driveCalc === calc && selected === area && selectedHead === head && driveOrigin()?.key === origin.key;
      driveAll.disabled = true;
      driveStatus.textContent = t('Calculating car routes…');
      for (const camp of targets) { const row = driveRows.get(camp.id); if (row) { row.drive.dataset.busy = '1'; row.drive.textContent = t('Calculating a car route…'); row.check.disabled = true; } }
      try {
        // Campgrounds at the destination need no route.
        const here = targets.filter(camp => camp.lng === origin.point[0] && camp.lat === origin.point[1]);
        const away = targets.filter(camp => !here.includes(camp));
        const answer = away.length ? await global.KampTrailRoutes.driveTimes(origin.feature, away.map(campFeature), {direction:'to', valid}) : {results:[]};
        if (!valid()) return;
        for (const camp of here) driveResults.set(camp.id, {id:camp.id, status:'ok', duration:0, distance:0, straight_miles:0, warn:false});
        for (const r of answer.results) driveResults.set(r.id, r);
        driveStatus.textContent = '';
        if (answer.results.some(r => r.status === 'ok' || r.status === 'no_route')) showCredit();
      } catch (error) {
        if (!valid()) return;
        // Without the table service only a few places, each chosen by the camper, are routed one at a time.
        if (error?.code === 'choose_fewer') driveFallback = true;
        driveStatus.textContent = error?.code === 'choose_fewer'
          ? t('Drive times for many campgrounds at once are unavailable right now. Check up to five, one at a time.')
          : error?.message || t('Drive time unavailable.');
      } finally {
        for (const camp of targets) { const row = driveRows.get(camp.id); if (row) { delete row.drive.dataset.busy; row.check.disabled = false; } }
        if (driveCalc === calc) driveAll.disabled = false;
        paintDrives();
      }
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
      driveRows.clear();
      shownNote.textContent = '';
      retry.hidden = more.hidden = rigTip.hidden = true;
      syncDriveTarget();
      syncRig();
      const fit = rig && rigFit.input.checked ? {rigLength:rig.rigLength, travelLength:rig.travelLength, rigIncludeUnknown:rigUnknown.input.checked, rigSize:rig.rigSize, hookups:rig.hookups} : {};
      campStatus.textContent = t('Finding nearby campgrounds…');
      try {
        const center = selectedHead ? [selectedHead.lng, selectedHead.lat] : selected.center;
        const result = await global.KampTrailAreaCamps.nearby(center, miles, {
          cost:cost.select.value, type:type.select.value, ...fit
        }, {signal:request.signal});
        if (request.signal.aborted || closed) return;
        matches = result;
        campStatus.textContent = matches.length
          ? t('Campgrounds within {radius} mi: {count}', {radius:miles, count:matches.length})
          : t('No matching campgrounds within {radius} mi.', {radius:miles});
        const others = result.alternatives?.length || 0;
        if (result.undocumented > 0 || others) {
          rigTipText.textContent = [
            result.undocumented ? t(result.undocumented === 1 ? '{count} more here has unknown or disputed evidence for this rig.' : '{count} more here have unknown or disputed evidence for this rig.', {count:result.undocumented}) : '',
            others ? t(others === 1 ? '{n} other campground lists {length} for other equipment. {type} limits unknown.' : '{n} other campgrounds list {length} for other equipment. {type} limits unknown.',
              {n:others, length:rig.text, type:global.DataQuality.rigTypeLabel(rig.rigSize)}) : ''
          ].filter(Boolean).join(' ');
          rigTip.hidden = false;
        }
        appendCamps();
      } catch (error) {
        if (request.signal.aborted || closed) return;
        campStatus.textContent = t('Campground data unavailable. Retry to check this area.');
        retry.hidden = false;
      }
    }
    function loadHeads(result) {
      headRequest?.abort();
      const request = new AbortController();
      headRequest = request;
      heads = [];
      headsState = 'loading';
      updateHeadNotes();
      const api = global.KampTrailAreaCamps;
      headsReady = (async () => {
        const answers = await Promise.allSettled([
          api.trailheads(result.bounds, {signal:request.signal}).then(list => Object.assign(list.map(item => ({...item, agency:t('Forest Service')})), {truncated:!!list.truncated})),
          api.blmTrailheads(result.bounds, {signal:request.signal}).then(list => Object.assign(list.map(item => ({...item, agency:'BLM'})), {truncated:!!list.truncated}))
        ]);
        if (request.signal.aborted || closed || lastResult !== result) return;
        const good = answers.filter(answer => answer.status === 'fulfilled');
        heads = good.flatMap(answer => answer.value).sort((a,b) => a.name.localeCompare(b.name));
        headsCut = good.some(answer => answer.value.truncated);
        headsState = !good.length ? 'failed' : good.length < answers.length ? 'partial' : 'ready';
        for (const item of heads) {
          const marker = L.marker([item.lat, item.lng], {
            icon:L.divIcon({className:'kt-trailhead-icon', html:'<span>TH</span>', iconSize:[30, 22], iconAnchor:[15, 11]}),
            title:t('Trailhead: {name}', {name:item.name}), alt:t('Trailhead: {name}', {name:item.name}), zIndexOffset:500
          }).addTo(layerGroup);
          const node = element('div', 'kt-trail-area-popup');
          node.append(
            element('h2', '', item.name),
            element('p', '', t('Trailhead listed by: {agency}', {agency:item.agency})),
            element('p', '', pointLabel([item.lng, item.lat])),
            element('p', 'kt-fine', t('Names are shown as the agency entered them. Confirm parking, access and closures with the land manager.'))
          );
          node.append(button(t('Find camps here'), () => {
            map.closePopup();
            selectHead(item);
          }, 'kt-head-camps'));
          // 2.67.0: a trailhead can be saved as a stop, to keep it beside the campgrounds being compared.
          // It is saved as a map point with the agency's name for it. Nothing about parking or access is added.
          node.append(button(t('Save trailhead'), () => {
            const id = `spot:${item.lat.toFixed(5)},${item.lng.toFixed(5)}`;
            map.closePopup();
            global.KampTrailTrip?.addStop(id, {type:'Feature', geometry:{type:'Point', coordinates:[item.lng, item.lat]}, properties:{id, name:t('Trailhead: {name}', {name:item.name}), type:'spot', fee_status:'unknown', amenities:[], rig_friendly:[], trailhead:true, trailhead_name:String(item.name), trailhead_agency:String(item.agency)}});
          }, 'kt-head-save'));
          marker.bindPopup(node, {maxWidth:260});
          headMarkers.set(item, marker);
        }
        updateHeadNotes();
      })().catch(() => {
        if (request.signal.aborted || closed || lastResult !== result) return;
        headsState = 'failed';
        updateHeadNotes();
      });
    }
    for (const field of [radius, cost, type]) field.select.onchange = loadCamps;
    rigFit.input.onchange = rigUnknown.input.onchange = loadCamps;
    // A new rig length in Filters or My rig shows up here without reopening the panel.
    // A display-unit change alone also redraws the rows, so no label keeps the old unit.
    const rigChanged = () => { if (!closed && syncRig() && selected) loadCamps(); };
    for (const name of ['kamptrail:rigprofilechanged', 'kamptrail:filterschanged']) global.addEventListener(name, rigChanged);
    syncRig();

    function selectHead(item) {
      const area = item ? lastResult.areas.find(a => inside(a.bounds, item)) : selected;
      if (!area) return;
      choose(area, item);
      reveal(campSection);
    }
    headPicker.select.onchange = () => {
      const head = headPicker.select.value === '' ? null : heads[Number(headPicker.select.value)];
      selectHead(head);
      if (!head) return;
      // A previously selected trail may have zoomed well away from this point.
      const right = map.getSize().x - box.offsetWidth > 200 ? box.offsetWidth + 36 : 30;
      map.panInside([head.lat, head.lng], {paddingTopLeft:[36,48], paddingBottomRight:[right,60], animate:false});
    };

    function choose(area, head = null) {
      if (closed) return;
      selected = area;
      selectedHead = head;
      for (const [item, marker] of headMarkers) {
        marker.getElement()?.classList.toggle('kt-chosen-head', item === head);
        marker.setZIndexOffset(item === head ? 1000 : 500);
      }
      shortcuts.hidden = !area;
      for (const [id, choice] of choices) {
        const active = id === area?.id;
        choice.node.setAttribute('aria-pressed', String(active));
        shapes.get(id).setStyle({
          color:active ? '#13533b' : '#466952', weight:active ? 4 : 2, dashArray:active ? null : '5 4'
        });
      }
      if (!area) {
        campRequest?.abort();
        campSection.hidden = climb.hidden = true;
        climbRun++;
        renderTrails();
        updateHeadNotes();
        box.scrollTop = 0;
        return;
      }
      shapes.get(area.id).bringToFront();
      for (const halo of halos) halo.bringToFront();
      unnamedLine?.bringToFront();
      for (const line of lines.values()) line.bringToFront();
      campHeading.textContent = head ? t('Campgrounds near {name}', {name:head.name}) : t('Campgrounds near the {cell} cell', {cell:choices.get(area.id).name});
      centerNote.textContent = head
        ? t('Distances are straight-line miles from this trailhead ({point}). Drive times go from each campground to this trailhead.', {point:pointLabel([head.lng, head.lat])})
        : t('Straight-line miles from cell center ({point}). Drive times are car routes to the listed trailhead nearest the cell center when there is one, otherwise to the cell center.', {point:pointLabel(area.center)});
      campSection.hidden = false;
      climbRun++;
      climbList.replaceChildren();
      climbStatus.textContent = '';
      climbButton.disabled = false;
      climb.hidden = !global.KampTrailTrailElevation || !global.KampTrailRouteElevation;
      renderTrails();
      updateHeadNotes();
      loadCamps();
      if (!head) {
        disclosure.open = true;
        jumpTrails.focus({preventScroll:true});
        box.scrollTop += shortcuts.getBoundingClientRect().top - summary.getBoundingClientRect().bottom - 6;
      }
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
          element('span', 'kt-trail-head-count'),
          element('span', 'kt-trail-miles', t('{miles} mapped mi', {miles:area.miles.toFixed(1)})),
          element('span', 'kt-trail-agencies', t('Publishers: {agencies}', {agencies}))
        );
        const [west, south, east, north] = area.bounds;
        // Outline only. A tinted cell hid the trails and the map underneath.
        const shape = L.rectangle([[south, west], [north, east]], {
          color:'#466952', weight:2, dashArray:'5 4', fillColor:'#398050', fillOpacity:0, bubblingMouseEvents:false
        }).addTo(layerGroup);
        shape.bindTooltip(document.createTextNode(name));
        shape.on('click', () => choose(area));
        shapes.set(area.id, shape);
        choices.set(area.id, {node, name, trails:node.querySelector('.kt-trail-named')});
        grid.append(node);
      });
      const flip = path => path.map(([lng, lat]) => [lat, lng]);
      // A 4 px line is a hard target, more so by touch. Each named trail gets an invisible, wider
      // twin underneath every drawn line, so a near miss still selects the trail it was aimed at.
      const reach = global.matchMedia?.('(pointer: coarse)').matches ? 26 : 18;
      const drawn = result.trails.map(trail => {
        const latlngs = trail.paths.map(flip);
        const halo = L.polyline(latlngs, {color:'#6a2fa0', opacity:0, weight:reach, bubblingMouseEvents:false}).addTo(layerGroup);
        halos.push(halo);
        return {trail, latlngs, halo};
      });
      // Draw order sets click priority: cell outlines, then the invisible hit areas, then every
      // visible line. A visible line, named or not, always wins over a hit area or a cell.
      if (result.unnamedPaths.length) {
        unnamedLine = L.polyline(result.unnamedPaths.map(flip), {color:'#6a2fa0', weight:2, opacity:.8, dashArray:'4 5', bubblingMouseEvents:false}).addTo(layerGroup);
        const note = element('div', 'kt-trail-area-popup');
        note.append(element('h2', '', t('Unnamed trail segment')), element('p', 'kt-fine', t('USGS lists no name for this mapped hiking segment. A mapped line is not proof of access.')));
        unnamedLine.bindPopup(note, {maxWidth:240});
      }
      for (const {trail, latlngs, halo} of drawn) {
        const line = L.polyline(latlngs, {...lineStyle(false), bubblingMouseEvents:false}).addTo(layerGroup);
        const mark = () => {
          if (activeLine && activeLine !== line) activeLine.setStyle(lineStyle(false));
          activeLine = line;
          line.setStyle(lineStyle(true));
        };
        line.bindTooltip(document.createTextNode(trail.name), {sticky:true});
        halo.bindTooltip(document.createTextNode(trail.name), {sticky:true});
        line.bindPopup(() => trailPopup(trail), {maxWidth:260});
        line.on('click', mark);
        halo.on('click', event => { mark(); line.openPopup(event.latlng); });
        lines.set(trail, line);
      }
      lastResult = result;
      updateSummary();
      renderTrails();
      date.textContent = t(' · Checked {date} UTC', {date:String(result.checkedAt).slice(0, 10)});
      rating.hidden = false;
      const [west, south, east, north] = result.bounds;
      const block = L.latLngBounds([[south, west], [north, east]]);
      // Bring the searched cells into view: zoom in when they are a small part of the map, out when they do not fit.
      const view = map.getBounds();
      if (!view.contains(block) || (east - west) < (view.getEast() - view.getWest()) * 0.4) {
        const wide = map.getSize().x > 760;
        map.fitBounds(block, {animate:false, paddingTopLeft:[20, 20], paddingBottomRight:[wide ? box.offsetWidth + 30 : 20, 20]});
      }
      const milesWide = global.KampTrailRoutes?.miles ? Math.round(global.KampTrailRoutes.miles([west, south], [east, south])) : null;
      const milesTall = global.KampTrailRoutes?.miles ? Math.round(global.KampTrailRoutes.miles([west, south], [west, north])) : null;
      status.textContent = (sorted.some(a => a.segmentCount)
        ? t('Select a purple trail for details. Choose a TH marker to find camps near that trailhead, or select a cell to browse the area.')
        : t('No mapped hiking segments in these cells. USGS coverage varies by area.'))
        + (milesWide ? ' ' + t('Searched area: the four outlined cells, about {wide} by {tall} miles.', {wide:milesWide, tall:milesTall}) : '');
      loadHeads(result);
    }
    async function refresh() {
      areaRequest?.abort();
      clearResults();
      places.hidden = map.getZoom() >= 7;
      if (map.getZoom() < 7) {
        status.textContent = t('Choose a starting area below, or zoom in on a park or town and search.');
        search.disabled = false;
        return;
      }
      // A town search lands zoomed out. Move in far enough to draw trails before searching.
      if (map.getZoom() < 10) map.setView(map.getCenter(), 11, {animate:false});
      const center = map.wrapLatLng(map.getCenter());
      // fitBounds offsets the center to leave space for the panel. Repeating a search
      // on that exact view must not shift the grid or change the original search size.
      const repeat = fittedSearch && map.getZoom() === fittedSearch.zoom &&
        map.project(center).distanceTo(map.project(fittedSearch.center)) < 2;
      const point = repeat ? fittedSearch.point : [center.lng, center.lat];
      const view = map.getBounds();
      const span = Math.min(view.getEast() - view.getWest(), (view.getNorth() - view.getSouth()) * 1.3);
      // Cover the map view: the smallest block that roughly fills it, up to 0.4 degrees a side.
      let size = repeat ? fittedSearch.size : span <= 0.25 ? 1 : span <= 0.5 ? 2 : 4;
      const request = new AbortController();
      areaRequest = request;
      status.textContent = t('Checking USGS hiking segments…');
      search.disabled = true;
      try {
        let result;
        for (;;) {
          try {
            result = await global.KampTrailAreaData.loadAreas(point, {signal:request.signal, size});
            break;
          } catch (error) {
            if (error?.code !== 'too-dense' || size === 1 || request.signal.aborted || closed) throw error;
            size /= 2;
            status.textContent = t('Many trails here. Searching a smaller area…');
          }
        }
        if (!request.signal.aborted && !closed) {
          render(result);
          fittedSearch = {point, size, zoom:map.getZoom(), center:map.wrapLatLng(map.getCenter())};
        }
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
      for (const name of ['kamptrail:rigprofilechanged', 'kamptrail:filterschanged']) global.removeEventListener(name, rigChanged);
      areaRequest?.abort();
      clearResults();
      control.remove();
    };
  }
  global.KampTrailTrailAreas = {mount};
})(window);
