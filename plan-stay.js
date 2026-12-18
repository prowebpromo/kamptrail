/* 2.63.0 MVP: Plan a stay. One phone-first screen. Camping rig, a separate day vehicle, a base and a backup
   campground from the shared suitability engine, up to five reviewed hikes, and a comparison of every pairing.
   Drive times: one batched request per campground, each verified arrival once. Pending, blocked and closed pairs
   are never sent. Results for a superseded selection are discarded. The plan saves on this device and travels
   to another device as a link that holds only choices and measurements, never names, places visited or tokens. */
(function (global) {
  'use strict';
  const VERSION = '2.63.0', KEY = 'kt_stay_v1', MAX_HIKES = 5, SHARE_PREFIX = 'stay=';
  const doc = global.document;
  const t = (key, params) => (global.KampTrailI18n?.t ? global.KampTrailI18n.t(key, params) : String(key).replace(/\{(\w+)\}/g, (m, k) => params && Object.hasOwn(params, k) ? String(params[k]) : m));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const RIG_TYPES = ['fifth_wheel', 'trailer', 'motorhome', 'truck_camper', 'pop_up', 'camper_van', 'rv'];
  const RIG_LABEL = {fifth_wheel: 'Fifth wheel', trailer: 'Travel trailer', motorhome: 'Motorhome', truck_camper: 'Truck camper', pop_up: 'Pop-up', camper_van: 'Camper van', rv: 'RV (any)'};
  const DAY_LABEL = {pickup: 'Pickup', car: 'Car or SUV', camper_van: 'Camper van', motorhome: 'Motorhome', other: 'Other'};
  const HOOKUPS = ['electric', 'water', 'sewer'];

  // ---- Plan state, validation and the share link (pure; tested in Node) ----
  const blank = () => ({v: 1, region: '', rig: {type: 'fifth_wheel', lengthFt: null, hookups: []}, day: {kind: 'pickup', lengthFt: null, towing: false}, primary: '', backup: '', hikes: []});
  const num = (x, max) => { const n = Number(x); return x !== '' && x !== null && Number.isFinite(n) && n > 0 && n <= max ? Math.round(n * 100) / 100 : null; };
  const id = x => typeof x === 'string' && /^[a-z0-9-]+:[A-Za-z0-9:._-]{1,120}$/.test(x) ? x : '';
  function clean(input) {
    const p = input && typeof input === 'object' ? input : {}, out = blank();
    out.region = typeof p.region === 'string' && /^[a-z0-9-]{1,60}$/.test(p.region) ? p.region : '';
    const r = p.rig || {};
    out.rig = {type: RIG_TYPES.includes(r.type) ? r.type : 'fifth_wheel', lengthFt: num(r.lengthFt, 80), hookups: Array.isArray(r.hookups) ? HOOKUPS.filter(h => r.hookups.includes(h)) : []};
    const d = p.day || {};
    out.day = {kind: Object.hasOwn(DAY_LABEL, d.kind) ? d.kind : 'pickup', lengthFt: num(d.lengthFt, 80), towing: d.towing === true};
    out.primary = id(p.primary); out.backup = id(p.backup) && p.backup !== out.primary ? id(p.backup) : '';
    out.hikes = Array.isArray(p.hikes) ? [...new Set(p.hikes.map(id).filter(Boolean))].slice(0, MAX_HIKES) : [];
    return out;
  }
  const b64 = s => (typeof Buffer !== 'undefined' ? Buffer.from(s, 'utf8').toString('base64') : global.btoa(unescape(encodeURIComponent(s)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const unb64 = s => { const x = s.replace(/-/g, '+').replace(/_/g, '/'); return typeof Buffer !== 'undefined' ? Buffer.from(x, 'base64').toString('utf8') : decodeURIComponent(escape(global.atob(x))); };
  function encode(plan) { const p = clean(plan); return SHARE_PREFIX + b64(JSON.stringify([p.v, p.region, p.rig.type, p.rig.lengthFt, p.rig.hookups, p.day.kind, p.day.lengthFt, p.day.towing ? 1 : 0, p.primary, p.backup, p.hikes])); }
  function decode(hash) {
    const h = String(hash || '').replace(/^#/, '');
    if (!h.startsWith(SHARE_PREFIX) || h.length > 3000) return null;
    try {
      const a = JSON.parse(unb64(h.slice(SHARE_PREFIX.length)));
      if (!Array.isArray(a) || a[0] !== 1) return null;
      return clean({region: a[1], rig: {type: a[2], lengthFt: a[3], hookups: a[4]}, day: {kind: a[5], lengthFt: a[6], towing: a[7] === 1}, primary: a[8], backup: a[9], hikes: a[10]});
    } catch { return null; }
  }
  const criteria = plan => ({rigSize: plan.rig.type, rigLength: plan.rig.lengthFt || 0, hookups: plan.rig.hookups});
  const dayVehicle = plan => ({kind: plan.day.kind, lengthFt: plan.day.lengthFt, towing: plan.day.towing, combinedFt: null});

  // Campgrounds in a region from the catalogue, judged by the shared engine. Documented matches first.
  function campgroundsIn(region, index, siteDetails, plan, {DataQuality, Routes}) {
    const out = [], c = DataQuality.rigCriteria(criteria(plan)), center = [region.center[1], region.center[0]];
    for (const row of index?.sites || []) {
      if (!row?.m || !['established'].includes(row.m.t) || !Number.isFinite(row.lat) || !Number.isFinite(row.lng)) continue;
      if (Math.abs(row.lat - region.center[0]) > region.radius_mi / 68) continue;
      const miles = Routes.miles(center, [row.lng, row.lat]);
      if (miles > region.radius_mi) continue;
      const feature = Routes.indexFeature(row, siteDetails);
      const r = DataQuality.suitability(feature.properties, c);
      out.push({id: row.id, name: row.name, feature, miles: Math.round(miles * 10) / 10, result: r, text: DataQuality.suitabilityText(r, c), approach: feature.properties.approach_restrictions || []});
    }
    const rank = s => ({fits: 0, caveat: 1, confirm: 2}[s] ?? 3);
    return out.sort((a, b) => rank(a.result.state) - rank(b.result.state) || b.result.qualifying - a.result.qualifying || a.miles - b.miles);
  }

  // ---- UI ----
  let checkedNote = '', dialog = null, plan = null, data = null, index = null, details = null, camps = [], times = {}, generation = 0, opening = 0, requests = 0;
  const $ = s => dialog.querySelector(s);
  const store = {get() { try { return JSON.parse(global.localStorage.getItem(KEY) || 'null'); } catch { return null; } },
    set(p) { try { global.localStorage.setItem(KEY, JSON.stringify({...clean(p), savedAt: new Date().toISOString()})); return true; } catch { return false; } }};

  async function loadHikes() {
    const r = await fetch('data/hikes/hikes.json', {cache: 'reload'});
    if (!r.ok) throw new Error('hikes unavailable');
    const j = await r.json();
    if (j?.version !== 1 || !j.hikes || !j.arrivals || !j.regions) throw new Error('bad hikes file');
    return j;
  }
  const hikeList = () => Object.entries(data?.hikes || {}).filter(([, h]) => h.region === plan.region).map(([hid, h]) => ({id: hid, ...h}));
  const chosenHikes = () => plan.hikes.map(hid => data.hikes[hid] ? {id: hid, ...data.hikes[hid]} : null).filter(Boolean);
  const camp = cid => camps.find(c => c.id === cid);

  function build() {
    dialog = doc.createElement('dialog');
    dialog.id = 'kt-stay'; dialog.className = 'kt-stay'; dialog.setAttribute('aria-labelledby', 'kt-stay-title');
    dialog.innerHTML = `<div class="kt-stay-head"><h2 id="kt-stay-title">${esc(t('Plan a stay'))}</h2><button type="button" class="btn" data-act="close">${esc(t('Close'))}</button></div>
      <p class="kt-stay-note" id="kt-stay-origin" role="status" aria-live="polite"></p>
      <section class="kt-stay-step"><h3>1. ${esc(t('Camping rig'))}</h3>
        <div class="kt-stay-row"><label>${esc(t('Type'))} <select id="kt-stay-rig-type">${RIG_TYPES.map(k => `<option value="${k}">${esc(t(RIG_LABEL[k]))}</option>`).join('')}</select></label>
        <label>${esc(t('Length (ft)'))} <input id="kt-stay-rig-length" type="number" inputmode="decimal" min="1" max="80" step="any"></label></div>
        <fieldset class="kt-stay-row"><legend>${esc(t('Hookups you need'))}</legend>${HOOKUPS.map(h => `<label class="kt-inline"><input type="checkbox" name="kt-stay-hookup" value="${h}"> ${esc(t(h[0].toUpperCase() + h.slice(1)))}</label>`).join('')}</fieldset>
        <button type="button" class="kt-linkbtn" data-act="from-profile">${esc(t('Use My rig'))}</button></section>
      <section class="kt-stay-step"><h3>2. ${esc(t('Day vehicle for trailheads'))}</h3>
        <div class="kt-stay-row"><label>${esc(t('Vehicle'))} <select id="kt-stay-day-kind">${Object.keys(DAY_LABEL).map(k => `<option value="${k}">${esc(t(DAY_LABEL[k]))}</option>`).join('')}</select></label>
        <label>${esc(t('Length (ft)'))} <input id="kt-stay-day-length" type="number" inputmode="decimal" min="1" max="80" step="any" placeholder="${esc(t('Unknown'))}"></label></div>
        <label class="kt-inline"><input type="checkbox" id="kt-stay-day-towing"> ${esc(t('I will tow the rig to trailheads'))}</label>
        <p class="kt-fine">${esc(t('Kept apart from your camping rig. Changing it keeps your campgrounds and hikes.'))}</p></section>
      <section class="kt-stay-step"><h3>3. ${esc(t('Area'))}</h3><select id="kt-stay-region"></select></section>
      <section class="kt-stay-step"><h3>4. ${esc(t('Base and backup campground'))}</h3><div id="kt-stay-camps" aria-live="polite"></div></section>
      <section class="kt-stay-step"><h3>5. ${esc(t('Hikes (up to five)'))}</h3><div id="kt-stay-hikes"></div></section>
      <section class="kt-stay-step"><h3>6. ${esc(t('Compare'))}</h3><div id="kt-stay-compare" aria-live="polite"></div>
        <p class="kt-fine" id="kt-stay-credit" hidden>${t('Drive times: passenger-car routing by <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener noreferrer">OSRM (FOSSGIS)</a>, map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>, <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener noreferrer">fix the map</a>. Not checked for RV height, weight or length.')}</p></section>
      <div class="kt-stay-actions"><button type="button" class="btn" data-act="save">${esc(t('Save plan'))}</button><button type="button" class="btn" data-act="share">${esc(t('Send to my phone'))}</button></div>
      <p class="kt-fine" id="kt-stay-status" role="status" aria-live="polite"></p>`;
    doc.body.append(dialog);
    dialog.addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act;
      if (act === 'close') dialog.close();
      else if (act === 'save') save();
      else if (act === 'share') share();
      else if (act === 'from-profile') { fromProfile(); syncInputs(); refreshCamps(); }
      else if (act === 'primary' || act === 'backup') choose(act, b.dataset.id);
      else if (act === 'more-camps') { b.closest('#kt-stay-camps').classList.add('kt-show-all'); b.remove(); }
    });
    $('#kt-stay-rig-type').onchange = $('#kt-stay-rig-length').onchange = () => { readRig(); refreshCamps(); };
    dialog.querySelectorAll('[name="kt-stay-hookup"]').forEach(n => { n.onchange = () => { readRig(); refreshCamps(); }; });
    // The day vehicle never touches the campground choice or the hikes.
    $('#kt-stay-day-kind').onchange = $('#kt-stay-day-length').oninput = $('#kt-stay-day-towing').onchange = () => { readDay(); compare(); };
    $('#kt-stay-region').onchange = () => { plan.region = $('#kt-stay-region').value; plan.primary = plan.backup = ''; plan.hikes = []; refreshCamps(); renderHikes(); compare(); };
  }
  function fromProfile() {
    const f = global.KampTrailFilters?.getFilters?.() || {}, c = global.DataQuality.rigCriteria(f);
    if (c.type !== 'all') plan.rig.type = c.type;
    if (c.lengthFt) plan.rig.lengthFt = Math.round(c.lengthFt * 100) / 100;
    plan.rig.hookups = [...c.hookups];
  }
  function syncInputs() {
    $('#kt-stay-rig-type').value = plan.rig.type; $('#kt-stay-rig-length').value = plan.rig.lengthFt ?? '';
    dialog.querySelectorAll('[name="kt-stay-hookup"]').forEach(n => { n.checked = plan.rig.hookups.includes(n.value); });
    $('#kt-stay-day-kind').value = plan.day.kind; $('#kt-stay-day-length').value = plan.day.lengthFt ?? ''; $('#kt-stay-day-towing').checked = plan.day.towing;
    const regions = Object.entries(data.regions);
    $('#kt-stay-region').innerHTML = regions.map(([rid, r]) => `<option value="${esc(rid)}">${esc(r.name)}</option>`).join('');
    if (!data.regions[plan.region]) plan.region = regions[0]?.[0] || '';
    $('#kt-stay-region').value = plan.region;
  }
  function readRig() { plan.rig = clean({...plan, rig: {type: $('#kt-stay-rig-type').value, lengthFt: $('#kt-stay-rig-length').value, hookups: [...dialog.querySelectorAll('[name="kt-stay-hookup"]:checked')].map(n => n.value)}}).rig; }
  function readDay() { plan.day = clean({...plan, day: {kind: $('#kt-stay-day-kind').value, lengthFt: $('#kt-stay-day-length').value, towing: $('#kt-stay-day-towing').checked}}).day; }

  function refreshCamps() {
    const box = $('#kt-stay-camps'), region = data.regions[plan.region];
    if (!region || !index) { box.textContent = t('Loading campgrounds…'); return; }
    camps = campgroundsIn(region, index, details, plan, {DataQuality: global.DataQuality, Routes: global.KampTrailRoutes});
    const documented = camps.filter(c => ['fits', 'caveat'].includes(c.result.state));
    const rest = camps.length - documented.length;
    const card = c => `<article class="kt-stay-camp${c.id === plan.primary ? ' is-primary' : ''}${c.id === plan.backup ? ' is-backup' : ''}" data-camp="${esc(c.id)}"${['fits', 'caveat'].includes(c.result.state) ? '' : ' data-extra'}>
        <h4>${esc(c.name)}</h4><p class="kt-fine">${esc(t('{n} mi from the area center', {n: c.miles}))}</p><p>${esc(c.text)}</p>${seasonNote(c.id)}
        ${c.approach.map(a => `<p class="kt-stay-warn"><strong>${esc(t('Road access limits:'))}</strong> ${esc(t('“{text}”', {text: a.text}))} <span class="kt-fine">(${esc(t(a.source))})</span></p>`).join('')}
        <div class="kt-stay-row"><button type="button" class="btn" data-act="primary" data-id="${esc(c.id)}" aria-pressed="${c.id === plan.primary}">${esc(c.id === plan.primary ? t('Base ✓') : t('Make base'))}</button>
        <button type="button" class="btn" data-act="backup" data-id="${esc(c.id)}" aria-pressed="${c.id === plan.backup}">${esc(c.id === plan.backup ? t('Backup ✓') : t('Make backup'))}</button></div></article>`;
    box.innerHTML = `<p>${esc(documented.length ? t(documented.length === 1 ? '{n} campground lists sites for your rig within {r} mi.' : '{n} campgrounds list sites for your rig within {r} mi.', {n: documented.length, r: region.radius_mi}) : t('No campground within {r} mi lists sites for your rig. The area is not widened.', {r: region.radius_mi}))}</p>`
      + camps.map(card).join('') + (rest ? `<button type="button" class="kt-linkbtn" data-act="more-camps">${esc(t('Show {n} more without a documented match', {n: rest}))}</button>` : '');
    // A saved choice that no longer has a documented match stays chosen and says so.
    for (const role of ['primary', 'backup']) if (plan[role] && !camp(plan[role])) $('#kt-stay-camps').insertAdjacentHTML('afterbegin', `<p class="kt-stay-warn">${esc(t(role === 'primary' ? 'Your saved base campground is not in this area any more.' : 'Your saved backup campground is not in this area any more.'))}</p>`);
    compare();
  }
  // A campground's own published season and dated closures, kept apart from campsite fit.
  function seasonNote(cid) {
    const rec = data.campgrounds?.[cid]; if (!rec) return '';
    const s = global.KampTrailExcursions.seasonFor(rec, new Date());
    if (s.state === 'closed_condition') return `<p class="kt-stay-warn">${esc(t('Closed now: {text}', {text: s.condition.text}))}</p>`;
    if (s.state === 'out_of_season') return `<p class="kt-stay-warn">${esc(t('Out of season now. {text}', {text: rec.schedule.map(x => x.text).join(' ')}))}</p>`;
    return rec.schedule?.length ? `<p class="kt-fine">${esc(rec.schedule.map(x => x.text).join(' '))}</p>` : '';
  }
  function choose(role, cid) {
    const other = role === 'primary' ? 'backup' : 'primary';
    plan[role] = plan[role] === cid ? '' : cid;
    if (plan[other] === plan[role]) plan[other] = '';
    refreshCamps();
  }
  function renderHikes() {
    const box = $('#kt-stay-hikes'), list = hikeList();
    box.innerHTML = list.length ? list.map(h => `<label class="kt-stay-hike"><input type="checkbox" value="${esc(h.id)}"${plan.hikes.includes(h.id) ? ' checked' : ''}> <span><strong>${esc(h.name)}</strong> · ${esc(h.distance.text)}</span></label>`).join('')
      + `<p class="kt-fine">${esc(t(list.length === 1 ? '{n} reviewed hike in this area.' : '{n} reviewed hikes in this area.', {n: list.length}))}</p>` : `<p>${esc(t('No reviewed hikes in this area yet.'))}</p>`;
    box.querySelectorAll('input').forEach(n => { n.onchange = () => {
      const on = [...box.querySelectorAll('input:checked')].map(x => x.value);
      if (on.length > MAX_HIKES) { n.checked = false; status(t('Choose up to five hikes.')); return; }
      plan.hikes = on; compare();
    }; });
  }

  // ---- Comparison and drive times ----
  const minutes = s => { const m = Math.round(s / 60); return m < 60 ? t('{m} min', {m}) : t('{h} h {m} min', {h: Math.floor(m / 60), m: m % 60}); };
  const miles = m => t('{n} mi by road', {n: Math.round(m / 160.934) / 10});
  function arrivalFeature(aid) { const a = data.arrivals[aid]; return {type: 'Feature', properties: {id: aid, name: a.name}, geometry: {type: 'Point', coordinates: [a.point[1], a.point[0]]}}; }
  // Results are kept per campground and arrival. A batch asks only for pairs not already known, and only once the
  // selection has been still for SETTLE_MS, so picks made on the way to a choice send nothing.
  const SETTLE_MS = 700;
  let settle = null;
  function compare() {
    const box = $('#kt-stay-compare'), my = ++generation;
    clearTimeout(settle);
    if (checkedNote) $('#kt-stay-origin').textContent = checkedNote;
    const bases = [plan.primary, plan.backup].filter(Boolean).map(camp).filter(Boolean), hikes = chosenHikes();
    if (!bases.length || !hikes.length) { box.innerHTML = `<p>${esc(t('Choose a base campground and at least one hike.'))}</p>`; return; }
    const grid = global.KampTrailExcursions.compare({campgrounds: bases, hikes, arrivals: data.arrivals, vehicle: dayVehicle(plan), date: new Date(), campgroundSeasons: data.campgrounds});
    render(grid, bases, hikes);
    settle = setTimeout(() => fetchTimes(my, grid, bases, hikes), SETTLE_MS);
  }
  async function fetchTimes(my, grid, bases, hikes) {
    let fresh = 0;
    await Promise.all(grid.batches.map(async (batch, i) => {
      const known = times[batch.campground] || (times[batch.campground] = {results: {}, error: ''});
      const todo = batch.arrivals.filter(a => !known.results[a] || known.results[a].status === 'offline');
      if (!todo.length) return;
      try {
        requests++;
        const res = await global.KampTrailRoutes.driveTimes(bases[i].feature, todo.map(arrivalFeature), {direction: 'from', refresh: !!checkedNote, valid: () => my === generation});
        if (my !== generation) return;
        for (const r of res.results) known.results[r.id] = r;
        fresh += todo.filter(id => known.results[id]?.status === 'ok' && !known.results[id].from_cache).length;
        known.error = '';
      } catch (e) {
        if (my !== generation) return;
        known.error = e?.message || t('Road routing is unavailable. Try again later.');
      }
    }));
    if (my === generation) {
      render(grid, bases, hikes);
      const rows = grid.batches.flatMap(b => b.arrivals.map(id => times[b.campground]?.results[id]));
      if (checkedNote && rows.length) {
        const note = rows.some(r => r?.status !== 'ok') ? t('Some drive times are unavailable.')
          : fresh !== rows.length ? t('Includes saved drive times. Check again before leaving.')
          : t('Drive times checked {time}.', {time: new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})});
        $('#kt-stay-origin').textContent = checkedNote + ' ' + note;
      }
    }
  }
  function timeFor(grid, cell, baseIndex) {
    const entry = times[grid.batches[baseIndex].campground], r = entry?.results[cell.arrivalId];
    if (!r) return entry?.error ? {kind: 'error', text: entry.error} : {kind: 'waiting'};
    if (r.status === 'ok') return {kind: 'ok', text: `${minutes(r.duration)} · ${miles(r.distance)}${r.warn ? ' · ' + t('the road ends a little short of the lot') : ''}`, cached: r.from_cache, at: r.calculated_at};
    if (r.status === 'offline') return {kind: 'error', text: t('Offline. No saved drive time for this pair.')};
    if (r.status === 'no_route') return {kind: 'error', text: t('No road route found.')};
    return {kind: 'error', text: t('Drive time withheld: the road could not be matched to the lot.')};
  }
  function cellHtml(grid, cell, baseIndex) {
    const v = cell.vehicle ? `<p class="kt-stay-vehicle kt-stay-${esc(cell.vehicle.status)}">${esc(global.KampTrailExcursions.vehicleText(cell.vehicle))}</p>` : '';
    const adv = (cell.vehicle?.advisories || []).concat((cell.arrival?.restrictions || []).filter(r => r.kind === 'advisory' && r.scope === 'road_segment' && !(cell.vehicle?.advisories || []).includes(r))).map(r => `<p class="kt-stay-warn">${esc(r.text)}</p>`).join('');
    const disputed = (cell.vehicle?.disputed || []).map(r => `<p class="kt-fine">${esc(t('Disputed: {text}', {text: r.text}))}</p>`).join('');
    // Unknown limits are said in every view, restored plans included, and never shown as a pass.
    const unknown = cell.vehicle && cell.vehicle.status !== 'no_published_limit' ? (cell.vehicle.unknowns || []).map(r => `<p class="kt-fine kt-stay-unknown">${esc(t('Unknown: {text}', {text: r.text}))}</p>`).join('') : '';
    const fee = (cell.fees || []).map(f => `<p>${esc(f.amount ? t('Parking: {amount}', {amount: f.amount}) : f.text)}</p>`).join('');
    let head;
    if (cell.status === 'walk') head = `<strong>${esc(t('Walk from camp'))}</strong>`;
    else if (cell.status === 'drive' || cell.status === 'shuttle') { const x = timeFor(grid, cell, baseIndex); head = `<strong>${esc(cell.status === 'shuttle' ? t('Drive to the shuttle') : t('Drive'))}:</strong> ${esc(x.kind === 'waiting' ? t('Getting drive time…') : x.text)}${x.cached ? ` <span class="kt-fine">${esc(t('(saved {date})', {date: String(x.at).slice(0, 10)}))}</span>` : ''}`; }
    else if (cell.status === 'blocked') head = `<strong>${esc(t('Not with this vehicle'))}</strong>`;
    else if (cell.status === 'base_closed') head = `<strong>${esc(t('This campground is closed for the season'))}</strong> <span class="kt-fine">${esc(cell.season?.condition && !cell.season.condition.to && !(data.campgrounds?.[cell.campground]?.schedule || []).length ? t('Its reopening date is not published yet. No drive time from a closed campground.') : t('No drive time from a closed campground.'))}</span>`;
    else if (cell.status === 'closed') head = `<strong>${esc(t('Closed for the season'))}</strong>`;
    else if (cell.status === 'pending') head = `<strong>${esc(t('Parking location not verified yet'))}</strong> <span class="kt-fine">${esc(t('No drive time until it is.'))}</span>`;
    else head = `<strong>${esc(t('No access record'))}</strong>`;
    return `<div class="kt-stay-cell" data-status="${esc(cell.status)}" data-campground="${esc(cell.campground)}"><p class="kt-stay-base">${esc(baseIndex === 0 ? t('From base') : t('From backup'))}</p><p>${head}</p>${v}${unknown}${adv}${fee}${disputed}</div>`;
  }
  function render(grid, bases, hikes) {
    const box = $('#kt-stay-compare');
    box.innerHTML = hikes.map((h, j) => {
      const ev = (h.distance.evidence || [])[0];
      const permits = (h.permits || []).filter(p => p.kind !== 'none').map(p => `<p class="kt-stay-warn">${esc(p.text)}</p>`).join('');
      const nopermit = (h.permits || []).filter(p => p.kind === 'none').map(p => `<p class="kt-fine">${esc(p.text)}</p>`).join('');
      return `<article class="kt-stay-hikecard" data-hike="${esc(h.id)}"><h4>${esc(h.name)}</h4><p>${esc(h.distance.text)}${h.distance.type === 'unstated' ? ` <span class="kt-fine">${esc(t('(the agency does not say one way or round trip)'))}</span>` : ''}${h.elevation_gain?.text ? ' · ' + esc(t('{g} gain', {g: h.elevation_gain.text})) : ''}</p>
        ${permits}${nopermit}${bases.map((b, i) => cellHtml(grid, grid.cells[i][j], i)).join('')}
        ${ev ? `<p class="kt-fine">${esc(t('Source: {agency}, retrieved {date}.', {agency: h.agency, date: ev.retrieved}))} <a href="${esc(ev.url)}" target="_blank" rel="noopener noreferrer">${esc(t('Agency page'))}</a></p>` : ''}</article>`;
    }).join('');
    $('#kt-stay-credit').hidden = !grid.batches.some(b => b.arrivals.length);
  }

  function status(text) { $('#kt-stay-status').textContent = text; }
  function save() { status(store.set(plan) ? t('Plan saved on this device.') : t('This browser would not save the plan. Use Send to my phone to keep it.')); }
  async function share() {
    const url = location.origin + location.pathname + '#' + encode(plan);
    try { if (navigator.share) { await navigator.share({title: t('My KampTrail stay'), url}); status(t('Link shared. Anyone with it can see the campgrounds, hikes and vehicle sizes in this plan.')); return url; } } catch (e) { if (e?.name === 'AbortError') return url; }
    try { await navigator.clipboard.writeText(url); status(t('Link copied. Anyone with this link can see the campgrounds, hikes and vehicle sizes in this plan. It holds nothing else: no name, location history or account.')); }
    catch { global.prompt?.(t('Copy this link:'), url); }
    return url;
  }

  async function open(fromHash) {
    const turn = ++opening;
    ++generation;
    clearTimeout(settle);
    await global.KampTrailMapLoader?.start?.();
    if (turn !== opening) return;
    if (!dialog) build();
    const linked = decode(fromHash ?? location.hash);
    checkedNote = '';
    times = {};
    camps = [];
    index = details = data = null;
    status('');
    for (const id of ['hikes', 'compare']) $('#kt-stay-' + id).replaceChildren();
    $('#kt-stay-credit').hidden = true;
    const controls = dialog.querySelectorAll('select, input, button:not([data-act="close"])');
    controls.forEach(el => { el.disabled = true; });
    plan = linked || clean(store.get() || {});
    if (!linked && !store.get()) fromProfile();
    // Said only after the checks have run: restrictions when the plan is rebuilt, drive times when they return.
    $('#kt-stay-origin').textContent = linked ? t('Opened from a link. Checking restrictions and drive times again…') : '';
    if (!dialog.open) dialog.showModal();
    $('#kt-stay-camps').textContent = t('Loading campgrounds…');
    try {
      const evidence = await loadHikes();
      if (turn !== opening) return;
      if (!global.DataQuality.destinationGeneration?.()) await global.KampTrailData?.ensureDestinations?.();
      const catalogue = await global.KampTrailData.loadSearchIndex();
      for (let i = 0; i < 100 && turn === opening && !global.KampTrailData.getSiteDetails?.(); i++) await new Promise(r => setTimeout(r, 100));
      if (turn !== opening) return;
      details = global.KampTrailData.getSiteDetails?.();
      if (!details || !catalogue || !evidence.generation) throw new Error('Incomplete evidence');
      data = evidence;
      index = catalogue;
    } catch {
      if (turn !== opening) return;
      $('#kt-stay-origin').textContent = '';
      $('#kt-stay-camps').textContent = t('Could not verify the plan. Reconnect and try again.');
      return;
    }
    controls.forEach(el => { el.disabled = false; });
    syncInputs();
    renderHikes();
    if (linked) { history.replaceState(null, '', location.pathname + location.search);
      checkedNote = t('Opened from a link. Restrictions were checked again against the current evidence ({generation}).', {generation: data.generation});
      $('#kt-stay-origin').textContent = checkedNote;
    }
    refreshCamps();
  }

  const api = {version: VERSION, open, clean, encode, decode, campgroundsIn, criteria, dayVehicle, requests: () => requests, plan: () => plan && clean(plan), KEY};
  global.KampTrailStay = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (doc) {
    doc.addEventListener('click', e => { const a = e.target.closest('[data-kt-stay]'); if (!a) return; e.preventDefault(); open(''); });
    if (decode(location.hash)) open(location.hash);
    // A link opened in a tab that already shows KampTrail changes only the hash.
    global.addEventListener('hashchange', () => { if (decode(location.hash)) open(location.hash); });
  }
})(typeof window !== 'undefined' ? window : globalThis);
