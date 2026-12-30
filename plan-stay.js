/* 2.63.0 MVP: Plan a stay. One phone-first screen. Camping rig, a separate day vehicle, a base and a backup
   campground from the shared suitability engine, up to five reviewed hikes, and a comparison of every pairing.
   Drive times: one batched request per campground, each verified arrival once. Pending, blocked and closed pairs
   are never sent. Results for a superseded selection are discarded. The plan saves on this device and travels
   to another device as a link that holds only choices and measurements, never names, places visited or tokens. */
(function (global) {
  'use strict';
  const VERSION = '2.74.0', KEY = 'kt_stay_v1', MAX_HIKES = 5, SHARE_PREFIX = 'stay=';
  const doc = global.document;
  // Resolves once every script in the page has run (DOMContentLoaded), or at once if the page has fully loaded.
  const domReady = doc ? new Promise(r => { if (doc.readyState === 'complete') return r(); doc.addEventListener('DOMContentLoaded', r, {once: true}); global.addEventListener?.('load', r, {once: true}); }) : Promise.resolve();
  const t = (key, params) => (global.KampTrailI18n?.t ? global.KampTrailI18n.t(key, params) : String(key).replace(/\{(\w+)\}/g, (m, k) => params && Object.hasOwn(params, k) ? String(params[k]) : m));
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const RIG_TYPES = ['fifth_wheel', 'trailer', 'motorhome', 'truck_camper', 'pop_up', 'camper_van', 'rv'];
  const RIG_LABEL = {fifth_wheel: 'Fifth wheel', trailer: 'Travel trailer', motorhome: 'Motorhome', truck_camper: 'Truck camper', pop_up: 'Pop-up', camper_van: 'Camper van', rv: 'RV (any)'};
  const DAY_LABEL = {pickup: 'Pickup', car: 'Car or SUV', camper_van: 'Camper van', motorhome: 'Motorhome', other: 'Other'};
  const HOOKUPS = ['electric', 'water', 'sewer'];

  // ---- Plan state, validation and the share link (pure; tested in Node) ----
  const blank = () => ({v: 1, region: '', rig: {type: 'fifth_wheel', lengthFt: null, hookups: []}, day: {kind: 'pickup', lengthFt: null, towing: false}, primary: '', backup: '', hikes: []});
  // Lengths keep two decimals and round up, so a fraction over a posted limit stays over it in every region and after
  // a share link round trip (18.001 ft is 18.01 ft, never 18.00). The small offset keeps 17.3 at 17.3.
  const up = n => Math.ceil(n * 100 - 1e-7) / 100;
  const num = (x, max) => { if (typeof x === 'boolean') return null; const n = Number(x); return x !== '' && x !== null && Number.isFinite(n) && n > 0 && n <= max ? up(n) : null; };
  const id = x => typeof x === 'string' && /^[a-z0-9-]+:[A-Za-z0-9:._-]{1,120}$/.test(x) ? x : '';
  // Keep a local calendar date, never a UTC instant. Date.parse alone normalizes February 30.
  function validDate(value) {
    if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
    const d = new Date(value + 'T12:00:00Z');
    return Number.isFinite(+d) && d.toISOString().slice(0, 10) === value;
  }
  function clean(input) {
    const p = input && typeof input === 'object' ? input : {}, out = blank();
    out.region = typeof p.region === 'string' && /^[a-z0-9-]{1,60}$/.test(p.region) ? p.region : '';
    if (validDate(p.tripDate)) out.tripDate = p.tripDate;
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
  function encode(plan) {
    const p = clean(plan);
    const fields = [p.v, p.region, p.rig.type, p.rig.lengthFt, p.rig.hookups, p.day.kind, p.day.lengthFt, p.day.towing ? 1 : 0, p.primary, p.backup, p.hikes];
    if (p.tripDate) fields.push(p.tripDate); // Old links keep their exact encoding.
    return SHARE_PREFIX + b64(JSON.stringify(fields));
  }
  function decode(hash) {
    const h = String(hash || '').replace(/^#/, '');
    if (!h.startsWith(SHARE_PREFIX) || h.length > 3000) return null;
    try {
      const a = JSON.parse(unb64(h.slice(SHARE_PREFIX.length)));
      if (!Array.isArray(a) || a[0] !== 1 || (a.length !== 11 && a.length !== 12) || (a.length > 11 && !validDate(a[11]))) return null;
      // Vehicle fields that could loosen a restriction must be exactly what encode writes.
      const len = v => v === null || (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 80);
      if (!Object.hasOwn(DAY_LABEL, a[5]) || (a[7] !== 0 && a[7] !== 1) || !len(a[3]) || !len(a[6])) return null;
      return clean({region: a[1], rig: {type: a[2], lengthFt: a[3], hookups: a[4]}, day: {kind: a[5], lengthFt: a[6], towing: a[7] === 1}, primary: a[8], backup: a[9], hikes: a[10], tripDate: a[11]});
    } catch { return null; }
  }
  // One rechecked citation per superseded agency URL, used by the field sheet and the published hike guides alike.
  // The USFS object ID can change: cite the rechecked site ID and exact name, with the date it was rechecked.
  const CITATION_SWAPS = [{from: 'where=objectid%3D5070918&', to: 'where=site_id%3D%279310%27%20AND%20site_name%3D%27BAYVIEW%20TRAILHEAD%27&', retrieved: '2026-12-18'}];
  function citation(url, retrieved) {
    const swap = typeof url === 'string' && CITATION_SWAPS.find(x => url.includes(x.from));
    return swap ? {url: url.replace(swap.from, swap.to), retrieved: swap.retrieved} : {url, retrieved};
  }
  // Only a match for the rig's own equipment can be a base or backup. "Lists the length for other equipment" never can.
  const selectable = c => !!c && c.result?.state !== 'alternative';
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
  let rawEvidence = null, checkedNote = '', linkedHash = '', inflight = new Map(), retryAt = 0, retryTimer = null, dialog = null, plan = null, data = null, index = null, details = null, camps = [], times = {}, generation = 0, opening = 0, requests = 0;
  const $ = s => dialog.querySelector(s);
  const store = {get() { try { return JSON.parse(global.localStorage.getItem(KEY) || 'null'); } catch { return null; } },
    set(p) { try { global.localStorage.setItem(KEY, JSON.stringify({...clean(p), savedAt: new Date().toISOString()})); return true; } catch { return false; } }};

  const Z = global.KampTrailZion, M = global.KampTrailMoab, G = global.KampTrailGunnison;
  const regional = () => plan?.region==='gunnison' ? G : plan?.region==='moab' ? M : plan?.region==='zion' ? Z : null;
  const link = (name,url) => '<a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(name)+'</a>';
  function regionalCamps() {
    // Explicitly limit the choice set. No radius fallback or facility centroids.
    return regional().catalog.records.map(c=>({...c,feature:{type:'Feature',properties:{id:plan.region+':fork-'+c.key,name:c.name},
      geometry:{type:'Point',coordinates:(c.referencePoint||c.point).slice().reverse()}}}));
  }
  function regionalCard(c,print) {
    const season=regional().seasonal?.(planDate());
    const closed=c.key==='south' && season?.south==='closed';
    const role=c.id===plan.primary?'Base':c.id===plan.backup?'Backup':'';
    const buttons=['primary','backup'].map(key=>'<button type="button" class="btn" data-act="'+key+'" data-id="'+c.id+
      '" aria-pressed="'+(plan[key]===c.id)+'">'+(key==='primary'?'Base':'Backup')+(plan[key]===c.id?' ✓':'')+'</button>').join('');
    return '<article class="kt-stay-camp" data-camp="'+c.id+'"><h4>'+(role?role+' · ':'')+esc(c.name)+'</h4>'+
      '<p>'+esc(c.description)+'</p><p class="kt-stay-warn">'+(closed?'Closed on selected date. ':c.key==='south'?'Season UNKNOWN for selected date. ':'')+
      'Confirm site, driveway, hookups and availability with the operator.</p><p>'+(c.referencePoint?'':'Entrance '+c.point.join(', ')+' ')+link('Recreation.gov',c.url)+'</p>'+
      (print?'':weatherButton(c.referencePoint||c.point)+'<div class="kt-stay-row">'+buttons+'</div>')+'</article>';
  }
  function regionalRules() {
    const c=regional().catalog;
    return '<p class="kt-stay-warn">'+esc(c.warning)+'</p><p>Parking fees and permit requirements UNKNOWN unless separately verified. '+
      'Inventory reviewed '+c.inventoryReviewed+' · Access checked '+c.verified+'.</p><p>'+
      c.sources.map(([n,u])=>link(n,u)).join(' · ')+'</p>'+(c.reference?'<p>'+esc(c.reference)+'</p>':'');
  }
  function regionalRows(grid,bases,hikes,print=false) {
    return hikes.map((h,j)=>{
      const rows=bases.map((b,i)=>{
        const cell=grid.cells[i][j];
        const timing=cell.arrivalId ? timeFor(grid,cell,i) : null;
        const estimate=timing ? 'Passenger estimate to regular parking only: '+(timing.text || 'Time unavailable')+
          (timing.cached?' (saved '+savedDate(timing.at)+')':'') : 'No private drive estimate.';
        return '<div class="kt-stay-cell" data-status="'+cell.status+'" data-campground="'+b.id+'"><strong>'+esc(b.name)+'</strong>'+
          '<p>'+esc(cell.text)+'</p><p>'+esc(estimate)+'</p></div>';
      }).join('');
      const vc=grid.cells.some(row=>row[j]?.arrivalId) ? '<p>Visitor Center regular parking '+regional().catalog.visitorAisle.join(', ')+'</p>'+
        (print?'':weatherButton(regional().catalog.visitorAisle)) : '';
      return '<section class="kt-stay-hikecard" data-hike="'+h.id+'"><h4>'+esc(h.name)+'</h4><p>'+esc(h.distance.text)+
        ' · '+link('NPS',h.url)+' · '+regional().catalog.verified+'</p>'+vc+rows+'</section>';
    }).join('');
  }
  function regionalSheet(bases,hikes) {
    const grid=regional().compare(bases,hikes,plan.day,planDate());
    return '<h1>'+(regional()===G?'Gunnison':regional()===M?'Moab':'Zion')+' · Offline field sheet</h1><p>'+esc(planDate())+' · America/Denver</p><p>'+
      esc(RIG_LABEL[plan.rig.type])+' '+(plan.rig.lengthFt||'UNKNOWN')+' ft · '+esc(DAY_LABEL[plan.day.kind])+' '+
      (plan.day.lengthFt||'UNKNOWN')+' ft · '+(plan.day.towing?'towing':'unhitched')+'</p>'+regionalRules()+
      bases.map(c=>regionalCard(c,true)).join('')+(bases.length===1?'<p>Backup not selected.</p>':'')+regionalRows(grid,bases,hikes,true);
  }

  async function loadHikes() {
    const r = await fetch('data/hikes/hikes.json', {cache: 'reload'});
    if (!r.ok) throw new Error('hikes unavailable');
    const j = await r.json();
    if (j?.version !== 1 || !j.hikes || !j.arrivals || !j.regions) throw new Error('bad hikes file');
    return j;
  }
  const hikeList = () => Object.entries(data?.hikes || {}).filter(([, h]) => h.region === plan.region).map(([hid, h]) => ({id: hid, ...h}));
  const chosenHikes = () => plan.hikes.map(hid => data.hikes[hid]?.region === plan.region ? {id: hid, ...data.hikes[hid]} : null).filter(Boolean);
  const camp = cid => camps.find(c => c.id === cid);
  // A restored or shared choice is checked again: one that is not selectable stays in the plan as a warning only.
  const active = cid => { const c = camp(cid); return selectable(c) ? c : null; };
  const bases = () => [plan.primary, plan.backup].filter(Boolean).map(active).filter(Boolean);
  // The plan date. Seasons are read on the area's own calendar (its published IANA zone), wherever the planner is.
  const zone = () => data?.regions?.[plan?.region]?.timezone;
  const today = () => String(global.KampTrailExcursions.dayOf(new Date(), zone())).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  // Keep the displayed day stable through a midnight rollover while the dialog is open.
  const planDate = () => $('#kt-stay-trip-date').value;
  // Date initialization is separate from the rig and vehicle controls. A chosen date is kept. Without one the picker
  // shows the area's today, but a cleared or invalid date stays unresolved through profile and area changes until a
  // valid date or Today is chosen.
  function syncDate(initial = false) {
    const picker = $('#kt-stay-trip-date');
    picker.value = plan.tripDate || (initial || validDate(picker.value) ? today() : '');
    $('#kt-stay-date-hint').textContent = t('Calendar for {zone}. Check availability and road conditions before traveling.', {zone: zone()});
  }
  function changeDate() {
    const picker = $('#kt-stay-trip-date');
    const date = picker.value;
    status('');
    $('.kt-stay-copybox').hidden = true;
    retryControl(null);
    times = {};
    inflight = new Map();
    if (validDate(date)) plan.tripDate = date;
    else delete plan.tripDate;
    // A URL override seeds the picker. Never let an old override supersede a subsequent edit on reload.
    const url = new URL(location.href);
    if (url.searchParams.has('plan-date')) {
      url.searchParams.delete('plan-date');
      history.replaceState(history.state, '', url.pathname + url.search + url.hash);
    }
    refreshCamps();
  }
  function hasDate() { return validDate($('#kt-stay-trip-date').value); }

  function build() {
    dialog = doc.createElement('dialog');
    dialog.id = 'kt-stay'; dialog.className = 'kt-stay'; dialog.setAttribute('aria-labelledby', 'kt-stay-title');
    dialog.innerHTML = `<div class="kt-stay-head"><h2 id="kt-stay-title">${esc(t('Plan a stay'))}</h2><button type="button" class="btn" data-act="close">${esc(t('Close'))}</button></div>
      <p class="kt-stay-note" id="kt-stay-origin" role="status" aria-live="polite"></p>
      <p class="kt-stay-warn" id="kt-stay-linknote" role="status" hidden>${esc(t('This plan link is damaged or incomplete, so it was not opened. Ask for the link again, or plan here.'))}</p>
      <section class="kt-stay-step"><h3>1. ${esc(t('Camping rig'))}</h3>
        <div class="kt-stay-row"><label>${esc(t('Type'))} <select id="kt-stay-rig-type" name="kt-stay-rig-type">${RIG_TYPES.map(k => `<option value="${k}">${esc(t(RIG_LABEL[k]))}</option>`).join('')}</select></label>
        <label>${esc(t('Length (ft)'))} <input id="kt-stay-rig-length" name="kt-stay-rig-length" type="number" inputmode="decimal" min="1" max="80" step="any"></label></div>
        <fieldset class="kt-stay-row" aria-describedby="kt-stay-hookup-hint"><legend>${esc(t('Hookups you need'))}</legend>${HOOKUPS.map(h => `<label class="kt-inline"><input type="checkbox" name="kt-stay-hookup" value="${h}"> ${esc(t(h[0].toUpperCase() + h.slice(1)))}</label>`).join('')}</fieldset>
        <p class="kt-fine" id="kt-stay-hookup-hint">${esc(t('Leave all boxes unchecked if you do not need hookups.'))}</p>
        <button type="button" class="kt-linkbtn" data-act="from-profile">${esc(t('Use My rig'))}</button></section>
      <section class="kt-stay-step"><h3>2. ${esc(t('Day vehicle for trailheads'))}</h3>
        <div class="kt-stay-row"><label>${esc(t('Vehicle'))} <select id="kt-stay-day-kind" name="kt-stay-day-kind">${Object.keys(DAY_LABEL).map(k => `<option value="${k}">${esc(t(DAY_LABEL[k]))}</option>`).join('')}</select></label>
        <label>${esc(t('Length (ft)'))} <input id="kt-stay-day-length" name="kt-stay-day-length" type="number" inputmode="decimal" min="1" max="80" step="any" placeholder="${esc(t('Unknown'))}"></label></div>
        <label class="kt-inline"><input type="checkbox" id="kt-stay-day-towing" name="kt-stay-day-towing"> ${esc(t('I will tow the rig to trailheads'))}</label>
        <p class="kt-fine">${esc(t('Kept apart from your camping rig. Changing it keeps your campgrounds and hikes.'))}</p></section>
      <section class="kt-stay-step"><h3>3. ${esc(t('Area'))}</h3><select id="kt-stay-region" name="kt-stay-region"></select>
        <div class="kt-stay-row"><label>${esc(t('Trip date'))}<input type="date" required id="kt-stay-trip-date" name="kt-stay-trip-date" aria-describedby="kt-stay-date-hint"></label>
        <button type="button" class="btn" data-act="today">${esc(t('Today'))}</button></div>
        <p class="kt-fine" id="kt-stay-date-hint"></p></section>
      <section class="kt-stay-step"><h3>4. ${esc(t('Base and backup campground'))}</h3><div id="kt-stay-camps" aria-live="polite"></div></section>
      <section class="kt-stay-step"><h3>5. ${esc(t('Hikes (up to five)'))}</h3><div id="kt-stay-hikes"></div></section>
      <section class="kt-stay-step"><h3>6. ${esc(t('Compare'))}</h3><p class="kt-stay-warn" id="kt-stay-date" hidden></p><div id="kt-stay-compare" aria-live="polite"></div>
        <p id="kt-stay-retry" hidden><button type="button" class="btn" data-act="retry-times">${esc(t('Try drive times again'))}</button> <span class="kt-stay-small" role="status" aria-live="polite"></span></p>
        <p class="kt-fine" id="kt-stay-credit" hidden>${t('Drive times: passenger-car routing by <a href="https://routing.openstreetmap.de/about.html" target="_blank" rel="noopener noreferrer">OSRM (FOSSGIS)</a>, map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>, <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noopener noreferrer">fix the map</a>. Not checked for RV height, weight or length.')}</p></section>
      <div class="kt-stay-actions">
<button type="button" class="btn" data-act="print">${esc(t('Print field sheet'))}</button><button type="button" class="btn" data-act="save">${esc(t('Save plan'))}</button><button type="button" class="btn" data-act="copy">${esc(t('Copy link'))}</button><button type="button" class="btn" data-act="share"${global.navigator?.share ? '' : ' hidden'}>${esc(t('Share…'))}</button></div>
      <p class="kt-stay-small" id="kt-stay-status" role="status" aria-live="polite"></p>
      <p class="kt-stay-small">${esc(t('Links include campgrounds, hikes, vehicle details and any selected trip date. No name, location history or account.'))}</p>
      <label class="kt-stay-copybox" hidden>${esc(t('Copy this link:'))} <input type="text" id="kt-stay-link" name="kt-stay-link" readonly></label>`;
    doc.body.append(dialog);
    global.addEventListener('beforeprint', prepareSheet);
    global.addEventListener('afterprint', clearSheet);
    dialog.addEventListener('close', clearSheet);
    dialog.addEventListener('click', e => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      const act = b.dataset.act;
      if (act === 'close') dialog.close();
      else if (act === 'today') { $('#kt-stay-trip-date').value = today(); changeDate(); }
      else if (act === 'fire') loadFire(b);
      else if (act === 'elevation') compareElevation(b);
      else if (act === 'weather') loadWeather(b);
      else if (act === 'save') save();
      else if (act === 'print') {
        if (!active(plan.primary) || !chosenHikes().length) status(t('Choose a base campground and at least one hike.'));
        else global.print();
      }
      else if (act === 'share') share();
      else if (act === 'copy') copyLink();
      else if (act === 'retry-times') retryTimes();
      else if (act === 'retry-open') open(linkedHash);
      else if (act === 'from-profile') { fromProfile(); syncInputs(); refreshCamps(); }
      else if (act === 'primary' || act === 'backup') choose(act, b.dataset.id);
      else if (act === 'more-camps') { b.closest('#kt-stay-camps').classList.add('kt-show-all'); b.remove(); }
    });
    $('#kt-stay-rig-type').onchange = $('#kt-stay-rig-length').onchange = () => { readRig(); refreshCamps(); };
    dialog.querySelectorAll('[name="kt-stay-hookup"]').forEach(n => { n.onchange = () => { readRig(); refreshCamps(); }; });
    // The day vehicle never touches the campground choice or the hikes.
    $('#kt-stay-day-kind').onchange = $('#kt-stay-day-length').oninput = $('#kt-stay-day-towing').onchange = () => { readDay(); compare(); };
    $('#kt-stay-trip-date').oninput = changeDate;
    // The link's evidence note names one area's revision, so it ends when the area changes.
    $('#kt-stay-region').onchange = () => { plan.region = $('#kt-stay-region').value; checkedNote = ''; $('#kt-stay-origin').textContent = ''; if (regional()) readDay(); plan.primary = plan.backup = ''; plan.hikes = []; syncDate(); refreshCamps(); renderHikes(); };
  }
  function fromProfile() {
    const f = global.KampTrailFilters?.getFilters?.() || {}, c = global.DataQuality.rigCriteria(f);
    if (c.type !== 'all') plan.rig.type = c.type;
    if (c.lengthFt) plan.rig.lengthFt = num(c.lengthFt, 80);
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
    dialog.toggleAttribute('data-regional',regional());
    const ready = hasDate();
    dialog.querySelectorAll('.kt-stay-actions button').forEach(b => { b.disabled = !ready; });
    if (!ready) {
      camps = [];
      box.textContent = t('Choose a valid trip date to check seasons and drive times.');
      compare();
      return;
    }
    if (regional()) {
      camps = regionalCamps();
      for(const key of ['primary','backup']) if (!camp(plan[key])) plan[key]='';
      plan.hikes=chosenHikes().map(h=>h.id);
      box.innerHTML=regionalRules()+camps.map(c=>regionalCard(c,false)).join('');
      compare();
      return;
    }
    camps = campgroundsIn(region, index, details, plan, {DataQuality: global.DataQuality, Routes: global.KampTrailRoutes});
    const documented = camps.filter(c => ['fits', 'caveat'].includes(c.result.state));
    const rest = camps.length - documented.length;
    const card = c => `<article class="kt-stay-camp${c.id === plan.primary ? ' is-primary' : ''}${c.id === plan.backup ? ' is-backup' : ''}" data-camp="${esc(c.id)}"${['fits', 'caveat'].includes(c.result.state) ? '' : ' data-extra'}>
        <h4>${esc(c.name)}</h4><p class="kt-fine">${esc(t('{n} mi from the area center', {n: c.miles}))}</p><p>${esc(c.text)}</p>${seasonNote(c.id)}${weatherButton(c.feature.geometry?.coordinates?.slice().reverse())}
        ${c.approach.map(a => `<p class="kt-stay-warn"><strong>${esc(t('Road access limits:'))}</strong> ${esc(t('“{text}”', {text: a.text}))} <span class="kt-fine">(${esc(t(a.source))})</span></p>`).join('')}
        <div class="kt-stay-row"><button type="button" class="btn" data-act="primary" data-id="${esc(c.id)}" aria-pressed="${c.id === plan.primary}"${selectable(c) || c.id === plan.primary ? '' : ' disabled'}>${esc(c.id === plan.primary ? t('Base ✓') : t('Make base'))}</button>
        <button type="button" class="btn" data-act="backup" data-id="${esc(c.id)}" aria-pressed="${c.id === plan.backup}"${selectable(c) || c.id === plan.backup ? '' : ' disabled'}>${esc(c.id === plan.backup ? t('Backup ✓') : t('Make backup'))}</button></div></article>`;
    box.innerHTML = `<p>${esc(documented.length ? t(documented.length === 1 ? '{n} campground lists sites for your rig within {r} mi.' : '{n} campgrounds list sites for your rig within {r} mi.', {n: documented.length, r: region.radius_mi}) : t('No campground within {r} mi lists sites for your rig. The area is not widened.', {r: region.radius_mi}))}</p>`
      + camps.map(card).join('') + (rest ? `<button type="button" class="kt-linkbtn" data-act="more-camps">${esc(t('Show {n} more without a documented match', {n: rest}))}</button>` : '');
    // A saved choice that no longer has a documented match stays chosen and says so.
    for (const role of ['primary', 'backup']) if (plan[role] && !camp(plan[role])) $('#kt-stay-camps').insertAdjacentHTML('afterbegin', `<p class="kt-stay-warn">${esc(t(role === 'primary' ? 'Your saved base campground is not in this area any more.' : 'Your saved backup campground is not in this area any more.'))}</p>`);
    // A choice that lists your length only for other equipment stays chosen as a warning and is left out of every comparison.
    for (const role of ['primary', 'backup']) if (plan[role] && camp(plan[role]) && !active(plan[role])) $('#kt-stay-camps').insertAdjacentHTML('afterbegin', `<p class="kt-stay-warn" data-inactive="${role}">${esc(t(role === 'primary' ? 'Your base campground lists your length only for other equipment. It is not compared until you choose a campground that lists your rig.' : 'Your backup campground lists your length only for other equipment. It is not compared until you choose a campground that lists your rig.'))}</p>`);
    compare();
  }
  // A campground's own published season and dated closures, kept apart from campsite fit.
  // Snapshot choices only at print time. Never persist the packet or request fresh routes.
  function fieldSheet() {
    if (!dialog?.open || !data || !hasDate() || !active(plan.primary) || !chosenHikes().length) return '';
    const hikes = chosenHikes(), bases = [active(plan.primary), active(plan.backup)].filter(Boolean);
    if (regional()) return regionalSheet(bases,hikes);
    const engine = global.KampTrailExcursions, date = planDate(), timeZone = zone();
    const grid = engine.compare({campgrounds: bases, hikes, arrivals: data.arrivals,
      vehicle: dayVehicle(plan), date, timeZone, campgroundSeasons: data.campgrounds});
    const day = String(engine.dayOf(date, timeZone)).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    // Dated conditions print whatever the campground's status, so a closed base never hides a lot closure or its exception.
    const dated = list => (list || []).map(x => `<p>${esc(x.from ? 'From ' + x.from + ': ' : '')}${esc(x.text)}</p>`).join('');
    const coords = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
      ? p.map(n => n.toFixed(5)).join(', ') : 'UNKNOWN';
    const sources = records => {
      const citations = new Map();
      for (const e of records.flatMap(r => r?.evidence || [])) {
        const {url, retrieved} = citation(e.url, e.retrieved);
        if (!/^https:\/\/[a-z0-9.-]+\.gov\//i.test(url)) continue;
        if (!citations.has(url)) citations.set(url, new Set());
        citations.get(url).add(retrieved || 'UNKNOWN');
      }
      return [...citations].map(([url, dates]) =>
        `<a href="${esc(url)}">Retrieved ${esc([...dates].sort().join(', '))} · ${esc(url)}</a>`).join('');
    };
    const campRows = bases.map((c, i) => {
      const rec = data.campgrounds?.[c.id], point = c.feature.geometry?.coordinates;
      return `<section><h2>${esc(t(i ? 'Backup' : 'Base'))} · ${esc(c.name)}</h2>
        <p>${coords(point && [point[1], point[0]])} · ${esc(c.text)}</p>
        ${seasonNote(c.id) || '<p>Season UNKNOWN</p>'}
        ${dated(rec?.conditions)}
        ${c.approach.map(a => `<p>${esc(a.text)}</p>`).join('')}
        ${sources([...(rec?.schedule || []), ...(rec?.conditions || [])])}</section>`;
    }).join('');
    const labels = {walk:'Walk from camp', drive:'Drive', shuttle:'Drive to shuttle', blocked:'Blocked for this vehicle',
      closed:'Closed', base_closed:'Camp closed', base_season_unknown:'Camp season UNKNOWN',
      season_unknown:'Parking season UNKNOWN', pending:'Parking location UNKNOWN'};
    const trails = hikes.map((h, j) => {
      const cells = grid.cells.map(row => row[j]);
      const access = cells.map((cell, i) => esc(bases[i].name) + ' · ' + esc(t(labels[cell.status] || 'Access UNKNOWN'))).join(' / ');
      // Even with both camps closed, print the published lot rules without suggesting a route.
      const parking = [...new Set((h.access || []).map(x => data.arrivals[x.arrival]).filter(Boolean))].map(a => {
        const fees = a.fees || [], rules = a.restrictions || [];
        const vehicle = engine.checkVehicle(rules.filter(r => engine.SCOPES.includes(r.scope)), dayVehicle(plan));
        return `<p><b>${esc(a.name)}</b> · ${coords(a.state === 'verified' ? a.point : null)}</p>
          <p>${esc(t('Parking'))} · ${fees.map(f => esc(f.amount || f.text)).join(' ') || 'UNKNOWN'}</p>
          <p>${esc(engine.vehicleText(vehicle))}</p>
          ${rules.map(r => `<p>${r.kind === 'unknown' ? 'UNKNOWN · ' : r.kind === 'disputed' ? 'Disputed · ' : ''}${esc(r.text)}</p>`).join('')}
          ${(a.schedule || []).map(s => `<p>${esc(s.text)}</p>`).join('')}
          ${dated(a.conditions)}
          ${sources([...fees, ...rules, ...(a.schedule || []), ...(a.conditions || [])])}`;
      }).join('');
      return `<section><h2>${j + 1}. ${esc(h.name)} · ${esc(h.distance.text)}${h.distance.type === 'unstated' ? ' (one way or round trip UNKNOWN)' : ''}</h2>
        <p>${access}</p>${(h.permits || []).map(p => `<p>${esc(p.text)}</p>`).join('')}
        ${parking || (cells.every(c => c.status === 'walk') ? '' : '<p>Parking UNKNOWN</p>')}
        ${sources([h.distance, ...(h.permits || [])])}</section>`;
    }).join('');
    return `<h1>KampTrail · ${esc(t('Offline field sheet'))}</h1><p>${esc(day)} · ${esc(timeZone)} · Latitude, longitude</p>
      <p><b>UNKNOWN</b> means unverified. Road status UNKNOWN. Check current restrictions with the agency before travel.</p>
      ${campRows}${bases.length < 2 ? '<p>Backup not selected or unavailable.</p>' : ''}${trails}`;
  }
  const clearSheet = () => doc.getElementById('kt-field-sheet')?.remove();
  function prepareSheet() {
    clearSheet();
    const html = fieldSheet();
    if (!html) return;
    const sheet = doc.createElement('article');
    sheet.id = 'kt-field-sheet';
    sheet.innerHTML = html;
    doc.body.append(sheet);
  }
  function seasonNote(cid) {
    const rec = data.campgrounds?.[cid]; if (!rec) return '';
    const s = global.KampTrailExcursions.seasonFor(rec, planDate(), zone());
    if (s.state === 'closed_condition') return `<p class="kt-stay-warn">${esc(t(plan.tripDate ? 'Closed on the selected date. {text}' : 'Closed now: {text}', {text: s.condition.text}))}</p>`;
    if (s.state === 'out_of_season') return `<p class="kt-stay-warn">${esc(t(plan.tripDate ? 'Out of season on the selected date. {text}' : 'Out of season now. {text}', {text: rec.schedule.map(x => x.text).join(' ')}))}</p>`;
    if (s.state === 'season_unknown') return `<p class="kt-stay-warn">${esc(t('Season not published for this date. The last published season: {text}', {text: rec.schedule.map(x => x.text).join(' ')}))}</p>`;
    return rec.schedule?.length ? `<p class="kt-fine">${esc(rec.schedule.map(x => x.text).join(' '))}</p>` : '';
  }
  function choose(role, cid) {
    // Only clearing is allowed for a campground that lists the length for other equipment.
    if (plan[role] !== cid && !active(cid)) return;
    const other = role === 'primary' ? 'backup' : 'primary';
    plan[role] = plan[role] === cid ? '' : cid;
    if (plan[other] === plan[role]) plan[other] = '';
    refreshCamps();
  }
  function renderHikes() {
    const box = $('#kt-stay-hikes'), list = hikeList();
    box.innerHTML = list.length ? list.map(h => `<label class="kt-stay-hike"><input type="checkbox" name="kt-stay-hike" value="${esc(h.id)}"${plan.hikes.includes(h.id) ? ' checked' : ''}> <span><strong>${esc(h.name)}</strong> · ${esc(h.distance.text)}</span></label>`).join('')
      + `<p class="kt-fine">${esc(t(list.length === 1 ? '{n} reviewed hike in this area.' : '{n} reviewed hikes in this area.', {n: list.length}))}</p>` : `<p>${esc(t('No reviewed hikes in this area yet.'))}</p>`;
    box.querySelectorAll('input').forEach(n => { n.onchange = () => {
      const on = [...box.querySelectorAll('input:checked')].map(x => x.value);
      if (on.length > MAX_HIKES) { n.checked = false; status(t('Choose up to five hikes.'), 'limit'); return; }
      plan.hikes = on; compare();
    }; });
  }

  // ---- Comparison and drive times ----
  const minutes = s => { if (s > 0 && s < 60) return t('Under 1 min'); const m = Math.round(s / 60); return m < 60 ? t('{m} min', {m}) : t('{h} h {m} min', {h: Math.floor(m / 60), m: m % 60}); };
  const miles = m => m > 0 && m < 160.9344 ? t('Under 0.1 mi by road') : t('{n} mi by road', {n: Math.round(m / 160.9344) / 10});
  function arrivalFeature(aid) { const a = data.arrivals[aid]; return {type: 'Feature', properties: {id: aid, name: a.name}, geometry: {type: 'Point', coordinates: [a.point[1], a.point[0]]}}; }
  // Results are kept per campground and arrival. A batch asks only for pairs not already known, and only once the
  // selection has been still for SETTLE_MS, so picks made on the way to a choice send nothing.
  const SETTLE_MS = 700;
  let settle = null;
  function compare() {
    const box = $('#kt-stay-compare'), my = ++generation;
    clearTimeout(settle);
    if (regional()) { $('#kt-stay-credit').hidden=true; retryControl(null); }
    $('#kt-stay-date').hidden = !hasDate();
    if (hasDate()) $('#kt-stay-date').textContent = t('Checking seasons for {date}. Drive times are estimates, not road forecasts.', {date: planDate()});
    else { box.replaceChildren(); $('#kt-stay-credit').hidden = true; return; }
    if (checkedNote) $('#kt-stay-origin').textContent = checkedNote;
    const chosen = bases(), hikes = chosenHikes();
    if (!chosen.length || !hikes.length) { box.innerHTML = `<p>${esc(t('Choose a base campground and at least one hike.'))}</p>`; return; }
    const grid = regional() ? regional().compare(chosen,hikes,plan.day,planDate()) : global.KampTrailExcursions.compare({campgrounds: chosen, hikes, arrivals: data.arrivals, vehicle: dayVehicle(plan), date: planDate(), campgroundSeasons: data.campgrounds, timeZone: zone()});
    render(grid, chosen, hikes);
    settle = setTimeout(() => fetchTimes(my, grid, chosen, hikes), SETTLE_MS);
  }
  // One batch per campground, sent one after another (never in parallel) so a plan never bursts the shared routing
  // service. A batch already in flight is not sent again. A failed batch keeps the other campground's results. After
  // HTTP 429 or 503 nothing retries on its own: a Try again button appears, held until any Retry-After has passed,
  // and a retry rebuilds the comparison first so eligibility is checked again before anything is sent.
  async function fetchTimes(my, grid, bases, hikes) {
    const pending = inflight;
    let fresh = 0, failed = null;
    for (let i = 0; i < grid.batches.length; i++) {
      const batch = grid.batches[i];
      if (my !== generation) return;
      const known = times[batch.campground] || (times[batch.campground] = {results: {}, error: ''});
      const todo = batch.arrivals.filter(a => !known.results[a] || known.results[a].status === 'offline');
      const key = batch.campground + '>' + todo.join(',');
      if (!todo.length) continue;
      try {
        // A batch already in flight is joined, never sent again. The newest comparison adopts it, so its answer is
        // kept for that comparison. If it was dropped before being adopted, the newest comparison asks once more.
        let res = null;
        for (let attempt = 0; !res && attempt < 2; attempt++) {
          let job = pending.get(key);
          if (job) job.owner = my;
          else {
            job = {owner: my};
            const valid = () => job.owner === generation;
            job.promise = (async () => {
              requests++;
              const ask = () => global.KampTrailRoutes.driveTimes(bases[i].feature, todo.map(arrivalFeature), {direction: 'from', refresh: !!checkedNote, valid});
              try { return await ask(); }
              catch (e) {
                // The server's shared one-request-a-second gap (busy, with a short Retry-After) gets one waited retry.
                // Anything else, or a second refusal, goes to the Try again button.
                if (e?.code !== 'rate_limited' || !(e.retryAfter > 0 && e.retryAfter <= 5)) throw e;
                await new Promise(r => setTimeout(r, e.retryAfter * 1000));
                if (!valid()) throw Object.assign(new Error('superseded'), {invalidated: true});
                requests++;
                return ask();
              }
            })();
            pending.set(key, job);
            job.promise.then(() => {}, () => {}).then(() => { if (pending.get(key) === job) pending.delete(key); });
          }
          try { res = await job.promise; }
          catch (e) {
            if (my !== generation) return;
            // Dropped for an older comparison before this one adopted it: settle, then re-evaluate once.
            if (!(e?.invalidated || e?.name === 'RouteInvalidated') || attempt) throw e;
            if (pending.get(key) === job) pending.delete(key);
          }
        }
        if (my !== generation) return;
        for (const r of res.results) known.results[r.id] = r;
        fresh += todo.filter(id => known.results[id]?.status === 'ok' && !known.results[id].from_cache).length;
        known.error = '';
      } catch (e) {
        if (my !== generation) return;
        known.error = e?.code === 'rate_limited' ? t('The routing service asked KampTrail to slow down. No drive time yet.') : e?.code === 'unavailable' ? t('The routing service is busy. No drive time yet.') : e?.message || t('Road routing is unavailable. Try again later.');
        failed = failed || e || {};
      }
    }
    if (my !== generation) return;
    render(grid, bases, hikes);
    retryControl(failed);
    const rows = grid.batches.flatMap(b => b.arrivals.map(id => times[b.campground]?.results[id]));
    if (checkedNote && rows.length) {
      const note = failed || rows.some(r => r?.status !== 'ok') ? t('Some drive times are unavailable.')
        : fresh !== rows.length ? t('Includes saved drive times. Check again before leaving.')
        : t('Drive times checked {time}.', {time: new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})});
      $('#kt-stay-origin').textContent = checkedNote + ' ' + note;
    }
  }
  function retryControl(failed) {
    const box = $('#kt-stay-retry');
    clearInterval(retryTimer);
    if (!failed) { box.hidden = true; return; }
    const wait = Number.isFinite(failed.retryAfter) ? Math.min(300, Math.max(0, failed.retryAfter)) : 0;
    retryAt = Date.now() + wait * 1000;
    const button = box.querySelector('button'), note = box.querySelector('span');
    const tick = () => { const left = Math.ceil((retryAt - Date.now()) / 1000); button.disabled = left > 0; note.textContent = left > 0 ? t('You can try again in {n} s.', {n: left}) : ''; if (left <= 0) clearInterval(retryTimer); };
    box.hidden = false; tick(); if (wait) retryTimer = setInterval(tick, 1000);
  }
  function retryTimes() {
    if (Date.now() < retryAt) return;
    for (const entry of Object.values(times)) entry.error = '';
    $('#kt-stay-retry').hidden = true;
    compare();
  }
  function timeFor(grid, cell, baseIndex) {
    const entry = times[grid.batches[baseIndex].campground], r = entry?.results[cell.arrivalId];
    if (!r) return entry?.error ? {kind: 'error', text: entry.error} : {kind: 'waiting'};
    if (r.status === 'ok') return {kind: 'ok', text: `${minutes(r.duration)} · ${miles(r.distance)}${r.warn ? ' · ' + t('the road ends a little short of the lot') : ''}`, cached: r.from_cache, at: r.calculated_at};
    if (r.status === 'offline') return {kind: 'error', text: t('Offline. No saved drive time for this pair.')};
    if (r.status === 'no_route') return {kind: 'error', text: t('No road route found.')};
    return {kind: 'error', text: t('Drive time withheld: the road could not be matched to the lot.')};
  }
  // A saved time's date in the planner's own calendar. The stored UTC timestamp is kept as it is.
  function savedDate(at) { const d = new Date(at); if (Number.isNaN(+d)) return ''; try { return d.toLocaleDateString(doc.documentElement.lang || undefined, {year: 'numeric', month: 'short', day: 'numeric'}); } catch { return d.toDateString(); } }
  // Optional, user-initiated lookups never participate in route or restoration promises.
  function weatherButton(point) {
    if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) return '';
    return `<p class="kt-fine">${esc(t('Weather, alerts and fires use current reports. Check their dates separately from your trip date.'))}</p><div class="kt-stay-weather"><button type="button" class="kt-linkbtn" data-act="weather" data-point="${point.map(n => n.toFixed(4)).join(',')}">${esc(t('7-day weather and state alerts'))}</button><div aria-live="polite"></div></div>
      <div class="kt-stay-fire"><button type="button" class="kt-linkbtn" data-act="fire" data-point="${point.map(n => n.toFixed(4)).join(',')}">${esc(t('Fire perimeters within 25 miles'))}</button><div aria-live="polite"></div></div>`;
  }
  async function compareElevation(button) {
    const box = button.nextElementSibling, base = active(plan.primary);
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 12000);
    button.disabled = true;
    box.textContent = 'USGS…';
    async function sample([lat, lon]) {
      if (![lat, lon].every(Number.isFinite)) throw new Error('unknown point');
      const response = await fetch('api/stay-elevation.php?lat=' + lat.toFixed(7) + '&lon=' + lon.toFixed(7),
        {signal: controller.signal, cache: 'no-store'});
      if (response.status !== 200) throw new Error('unavailable');
      const value = await response.json();
      if (value.ok !== true || !Number.isFinite(value.feet)) throw new Error('missing elevation');
      return value.feet;
    }
    try {
      if (!base || global.navigator.onLine === false) throw new Error('unavailable');
      const [start, end] = await Promise.all([sample(base.feature.geometry.coordinates.slice().reverse()),
        sample(button.dataset.point.split(',').map(Number))]);
      const delta = end - start;
      box.textContent = t('USGS estimated elevations · {camp}: {start} ft · Trailhead: {end} ft · Difference: {delta} ft. Trail elevation gain is separate.',
        {camp: base.name, start, end, delta: (delta > 0 ? '+' : '') + delta});
    } catch { box.textContent = t('Elevation difference UNKNOWN.'); }
    finally { clearTimeout(timer); button.disabled = false; }
  }
  function freshStayResult(section, minutes) {
    const stamp = section?.fetched_at;
    const age = Date.now() - Date.parse(stamp);
    return typeof stamp === 'string' && section.stale !== true && age >= -10000 && age < minutes * 60000;
  }
  // 2.66.3 (WO-08 M6): a rendered fire or weather result is checked again at its earliest expiry, period end or
  // freshness deadline, and again whenever the page is shown or becomes visible. Expired items are removed and a
  // stale result reads UNKNOWN until the camper asks again. Each render returns its next deadline, or null when
  // nothing is left to expire.
  const watches = new Map();
  let watchTimer = 0;
  const freshUntil = (section, minutes) => Date.parse(section?.fetched_at) + minutes * 60000;
  const nextDeadline = list => { const now = Date.now(), due = list.filter(n => Number.isFinite(n) && n > now); return due.length ? Math.min(...due) : null; };
  function reevaluateLookups() {
    clearTimeout(watchTimer); watchTimer = 0;
    let next = Infinity;
    for (const [box, {render, fail}] of [...watches]) {
      if (!box.isConnected) { watches.delete(box); continue; }
      let due = null;
      try { due = render(); } catch { fail(); due = null; }
      if (Number.isFinite(due)) next = Math.min(next, due); else watches.delete(box);
    }
    if (next < Infinity) watchTimer = setTimeout(reevaluateLookups, Math.min(2147483000, Math.max(0, next - Date.now()) + 25));
  }
  // The first render runs here, so its errors reach the caller. Later renders that fail show the caller's UNKNOWN text.
  function watchLookup(box, render, fail) { const due = render(); if (Number.isFinite(due)) { watches.set(box, {render, fail}); reevaluateLookups(); } }
  function unwatchLookup(box) { watches.delete(box); }
  if (doc && global.addEventListener) {
    global.addEventListener('pageshow', reevaluateLookups);
    doc.addEventListener('visibilitychange', () => { if (doc.visibilityState !== 'hidden') reevaluateLookups(); });
  }
  async function loadFire(button) {
    const [lat, lon] = button.dataset.point.split(','), box = button.nextElementSibling;
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
    const date = value => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString() : 'UNKNOWN';
    const amount = (n, unit) => Number.isFinite(n) ? n.toLocaleString() + unit : 'UNKNOWN';
    const unmapped = () => box.append(' ' + t('Some fires are unmapped. Check local alerts and evacuation orders.'));
    unwatchLookup(box);
    button.disabled = true;
    box.textContent = 'NIFC WFIGS…';
    try {
      const res = await fetch('api/stay-fire.php?lat=' + lat + '&lon=' + lon, {signal: controller.signal, cache: 'no-store'});
      if (res.status !== 200) throw new Error('unavailable');
      const result = await res.json();
      const {ok, items, radius_mi, fetched_at} = result, time = date(fetched_at);
      if (ok !== true || !Array.isArray(items) || radius_mi !== 25 || time === 'UNKNOWN') throw new Error('invalid');
      const render = () => {
        if (!freshStayResult(result, 15)) {
          box.textContent = [t('Fire perimeters UNKNOWN.'), t('Stale.'), t('Last fetched {time}', {time})].join(' ');
          unmapped();
          return null;
        }
        box.textContent = 'NIFC WFIGS · 25 mi · ' + (items.length ? t('Last fetched {time}', {time}) : t('No active perimeters returned as of {time}', {time}) + '. ' + t('Unmapped hazards are unknown.'));
        for (const r of items) {
          const line = doc.createElement('p');
          line.textContent = [r.name || 'UNKNOWN', r.type === 'RX' ? t('Prescribed fire') : r.type === 'WF' ? t('Wildfire') : 'UNKNOWN',
            r.inside ? t('Inside perimeter') : amount(r.distance_mi, ' mi'), amount(r.acres, ' acres'),
            t('Containment') + ': ' + amount(r.containment_pct, '%'), t('Source updated') + ' ' + date(r.source_at)].join(' · ');
          box.append(line);
        }
        unmapped();
        return nextDeadline([freshUntil(result, 15)]);
      };
      watchLookup(box, render, () => { box.textContent = t('Fire perimeters UNKNOWN.'); unmapped(); });
    } catch { box.textContent = t('Fire perimeters UNKNOWN.'); unmapped(); }
    finally { clearTimeout(timer); button.disabled = false; }
  }
  async function loadWeather(button) {
    const [lat, lon] = button.dataset.point.split(',');
    const box = button.nextElementSibling;
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
    unwatchLookup(box);
    button.disabled = true;
    box.textContent = t('Checking NOAA / National Weather Service…');
    const stamp = section => {
      const time = Date.parse(section?.fetched_at);
      if (!Number.isFinite(time)) throw new Error('missing fetch time');
      return esc(t('Last fetched {time}', {time: new Date(time).toLocaleString()}));
    };
    const failed = () => { box.textContent = t('Forecast and alerts UNKNOWN. Check your connection and try again.'); };
    try {
      if (global.navigator.onLine === false) throw new Error('offline');
      const res = await fetch('api/stay-weather.php?lat=' + lat + '&lon=' + lon, {signal: controller.signal, cache: 'no-store'});
      if (res.status !== 200) throw new Error('weather unavailable');
      const result = await res.json();
      const {ok, forecast, alerts, state} = result;
      if (ok !== true || result.stale === true) throw new Error('invalid response');
      // A period or alert stays only until its own end. One without a readable end is bounded by the freshness deadline.
      const ends = value => Date.parse(value);
      const current = (list, key) => (Array.isArray(list) ? list : []).filter(x => !Number.isFinite(ends(x?.[key])) || ends(x[key]) > Date.now());
      const render = () => {
        const periods = current(forecast?.periods, 'endTime'), items = current(alerts?.items, 'expires');
        const forecastFresh = Array.isArray(forecast?.periods) && freshStayResult(forecast, 60), alertsFresh = Array.isArray(alerts?.items) && freshStayResult(alerts, 15);
        // A result that was fresh once and has aged says so, with its fetch time, until the camper asks again.
        const wasStale = section => Number.isFinite(Date.parse(section?.fetched_at));
        const outlook = periods.length && forecastFresh ? `<p>${stamp(forecast)}</p><ul>${periods.map(p =>
          `<li><strong>${esc(p.name)}</strong> ${esc(p.temperature)}°${esc(p.temperatureUnit)} · ${esc(p.shortForecast)}</li>`).join('')}</ul>`
          : `<p>${esc(t('Forecast UNKNOWN.'))}${!forecastFresh && wasStale(forecast) ? ' ' + esc(t('Stale.')) + ' ' + stamp(forecast) : ''}</p>`;
        const warnings = Array.isArray(alerts?.items) && /^[A-Z]{2}$/.test(state) ?
          `<p><strong>${esc(t('{state} statewide alerts', {state}))}</strong> · ${stamp(alerts)}</p>` +
          (items.length && alertsFresh ? `<ul>${items.map(a => `<li>${esc(a.headline || a.event)}</li>`).join('')}</ul>`
            : `<p>${esc(t('State alerts UNKNOWN.'))}${!alertsFresh && wasStale(alerts) ? ' ' + esc(t('Stale.')) : ''}</p>`) :
          `<p>${esc(t('State alerts UNKNOWN.'))}</p>`;
        box.innerHTML = `<p><a href="https://www.weather.gov/" target="_blank" rel="noopener noreferrer">NOAA / National Weather Service</a></p>${warnings}${outlook}`;
        return nextDeadline([
          ...(forecastFresh && periods.length ? [freshUntil(forecast, 60), ...periods.map(p => ends(p.endTime))] : []),
          ...(alertsFresh && items.length ? [freshUntil(alerts, 15), ...items.map(a => ends(a.expires))] : [])]);
      };
      watchLookup(box, render, failed);
    } catch {
      failed();
    } finally { clearTimeout(timer); button.disabled = false; }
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
    else if (cell.status === 'drive' || cell.status === 'shuttle') { const x = timeFor(grid, cell, baseIndex); head = `<strong>${esc(cell.status === 'shuttle' ? t('Drive to the shuttle') : t('Drive'))}:</strong> ${esc(x.kind === 'waiting' ? t('Getting drive time…') : x.text)}${x.cached ? ` <span class="kt-stay-small">${esc(t('(saved {date})', {date: savedDate(x.at)}))}</span>` : ''}`; }
    else if (cell.status === 'blocked') head = `<strong>${esc(t('Not with this vehicle'))}</strong>`;
    else if (cell.status === 'base_closed') head = `<strong>${esc(t('This campground is closed for the season'))}</strong> <span class="kt-fine">${esc(cell.season?.condition && !cell.season.condition.to && !(data.campgrounds?.[cell.campground]?.schedule || []).length ? t('Its reopening date is not published yet. No drive time from a closed campground.') : t('No drive time from a closed campground.'))}</span>`;
    else if (cell.status === 'base_season_unknown') head = `<strong>${esc(t('Season not published for this date'))}</strong> <span class="kt-stay-small">${esc(t('The campground has not published its season for this date, so it may be closed. No drive time until it does.'))}</span>`;
    else if (cell.status === 'season_unknown') head = `<strong>${esc(t('Season not published for this date'))}</strong> <span class="kt-stay-small">${esc(t('This parking area has not published its season for this date. No drive time until it does.'))}</span>`;
    else if (cell.status === 'closed') head = `<strong>${esc(t('Closed for the season'))}</strong>`;
    else if (cell.status === 'pending') head = `<strong>${esc(t('Parking location not verified yet'))}</strong> <span class="kt-fine">${esc(t('No drive time until it is.'))}</span>`;
    else head = `<strong>${esc(t('No access record'))}</strong>`;
    return `<div class="kt-stay-cell" data-status="${esc(cell.status)}" data-campground="${esc(cell.campground)}"><p class="kt-stay-base">${esc(baseIndex === 0 ? t('From base') : t('From backup'))}</p><p>${head}</p>${v}${unknown}${adv}${fee}${disputed}</div>`;
  }
  function render(grid, bases, hikes) {
    const box = $('#kt-stay-compare');
    if (regional()) {
      box.innerHTML='<p class="kt-stay-warn">'+esc(regional().catalog.warning)+'</p>'+regionalRows(grid,bases,hikes);
      $('#kt-stay-credit').hidden=!grid.batches.some(b=>b.arrivals.length);
      return;
    }
    box.innerHTML = hikes.map((h, j) => {
      const ev = (h.distance.evidence || [])[0];
      const permits = (h.permits || []).filter(p => p.kind !== 'none').map(p => `<p class="kt-stay-warn">${esc(p.text)}</p>`).join('');
      const nopermit = (h.permits || []).filter(p => p.kind === 'none').map(p => `<p class="kt-fine">${esc(p.text)}</p>`).join('');
      return `<article class="kt-stay-hikecard" data-hike="${esc(h.id)}"><h4>${esc(h.name)}</h4><p>${esc(h.distance.text)}${h.distance.type === 'unstated' ? ` <span class="kt-fine">${esc(t('(the agency does not say one way or round trip)'))}</span>` : ''}${h.elevation_gain?.text ? ' · ' + esc(t('{g} gain', {g: h.elevation_gain.text})) : ''}</p>
        ${permits}${nopermit}${[...new Set(grid.cells.map(row => row[j]?.arrivalId))].map(id => {
          const a = data.arrivals[id];
          return a?.state === 'verified' && a.point ? `<div class="kt-fine">${esc(a.name)}${weatherButton(a.point)}
          <div class="kt-stay-elevation"><button type="button" class="kt-linkbtn" data-act="elevation" data-point="${a.point.map(n => n.toFixed(7)).join(',')}">${esc(t('Compare base and trailhead elevations'))}</button><div aria-live="polite"></div></div></div>` : '';
        }).join('')}${bases.map((b, i) => cellHtml(grid, grid.cells[i][j], i)).join('')}
        ${ev ? `<p class="kt-fine">${esc(t('Source: {agency}, retrieved {date}.', {agency: h.agency, date: ev.retrieved}))} <a href="${esc(ev.url)}" target="_blank" rel="noopener noreferrer">${esc(t('Agency page'))}</a></p>` : ''}</article>`;
    }).join('');
    $('#kt-stay-credit').hidden = !grid.batches.some(b => b.arrivals.length);
  }

  function status(text, tone = 'info') {
    const el = $('#kt-stay-status');
    el.dataset.tone = tone;
    el.textContent = text;
    if (text && dialog.open && tone !== 'limit') el.scrollIntoView({block: 'nearest', behavior: 'instant'});
  }
  async function save() {
    const snapshot = clean(plan), turn = opening, button = dialog.querySelector('[data-act="save"]');
    button.disabled = true;
    status('');
    try {
      await global.KampTrailData.cacheStayEvidence(rawEvidence, regional() ? regional().catalog : null);
      if (turn !== opening) return;
      if (!hasDate() || encode(snapshot) !== encode(plan) || !store.set(snapshot)) throw Error('Not saved');
      status(t('Plan saved on this device.'));
    } catch {
      if (turn === opening) status(t('This browser would not save the plan. Use Copy link to keep it.'), 'error');
    } finally { if (turn === opening) button.disabled = false; }
  }
  const shareUrl = () => location.origin + location.pathname + '#' + encode(plan);
  // The browser reports only that its share sheet opened or was dismissed, never that a link reached anyone.
  async function share() {
    const url = shareUrl();
    if (!navigator.share) { status(t('Sharing is not available in this browser. Use Copy link.')); return url; }
    // Some systems (Windows) report success when the sheet takes the link, before anyone picks a recipient.
    status(t('Share sheet opened. KampTrail cannot tell whether the link is sent. Use Copy link to keep a copy.'));
    // One Escape meant for the share sheet can also reach the modal. Only guard this
    // pending request, never a later planner session or the explicit Close button.
    const turn = opening;
    const guard = event => { if (turn === opening) event.preventDefault(); };
    dialog.addEventListener('cancel', guard, {once: true});
    try { await navigator.share({title: t('My KampTrail stay'), url}); }
    catch (e) { if (turn === opening && dialog.open) status(e?.name === 'AbortError' ? t('Sharing canceled. The link was not sent.') : t('Sharing failed. Use Copy link.'), e?.name === 'AbortError' ? 'cancel' : 'error'); }
    finally { dialog.removeEventListener('cancel', guard); }
    return url;
  }
  async function copyLink() {
    const url = shareUrl(), box = dialog.querySelector('.kt-stay-copybox'), input = $('#kt-stay-link');
    try { await navigator.clipboard.writeText(url); box.hidden = true; status(t('Link copied to the clipboard.')); }
    catch { input.value = url; box.hidden = false; input.focus(); input.select(); status(t('Copying was blocked. The link is selected below: copy it yourself.')); }
    return url;
  }

  async function open(fromHash) {
    const turn = ++opening;
    ++generation;
    clearTimeout(settle);
    // A link can be the first page ever opened: this script runs before the map loader has even been parsed.
    // Wait for the document's scripts, then for the map modules, and check each dependency by name.
    // Deferred scripts run while readyState is already 'interactive', so the event itself is awaited.
    await domReady;
    if (turn !== opening) return;
    if (!dialog) build();
    dialog.querySelector('[data-act="share"]').hidden = !global.navigator?.share;
    dialog.querySelector('.kt-stay-copybox').hidden = true;
    linkedHash = fromHash ?? location.hash;
    const linked = decode(linkedHash);
    const damaged = !linked && /^#stay=/.test(linkedHash || '');
    $('#kt-stay-linknote').hidden = !damaged;
    if (damaged) history.replaceState(null, '', location.pathname + location.search);
    checkedNote = '';
    inflight = new Map();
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
    const queryDate = new URLSearchParams(location.search).get('plan-date');
    if (!linked?.tripDate && validDate(queryDate)) plan.tripDate = queryDate;
    // Said only after the checks have run: restrictions when the plan is rebuilt, drive times when they return.
    $('#kt-stay-origin').textContent = linked ? t('Opened from a link. Checking restrictions and drive times again…') : '';
    if (!dialog.open) dialog.showModal();
    $('#kt-stay-camps').textContent = t('Loading campgrounds…');
    try {
      if (!global.KampTrailMapLoader?.start) throw new Error('map loader');
      // Hike evidence and the map modules load side by side; either may finish first.
      const [evidence] = await Promise.all([loadHikes(), global.KampTrailMapLoader.start()]);
      if (turn !== opening) return;
      const missing = ['DataQuality', 'KampTrailData', 'KampTrailRoutes', 'KampTrailExcursions'].filter(n => !global[n]);
      if (missing.length) throw new Error('missing ' + missing.join(', '));
      // Nothing is routed or judged without the reviewed destination ledger.
      if (!global.DataQuality.destinationGeneration()) await global.KampTrailData.ensureDestinations();
      if (!global.DataQuality.destinationGeneration()) throw new Error('destination evidence');
      const [catalogue, siteDetails] = await Promise.all([global.KampTrailData.loadSearchIndex(), global.KampTrailData.ensureSiteDetails()]);
      if (turn !== opening) return;
      if (!siteDetails || !catalogue || !evidence.generation) throw new Error('Incomplete evidence');
      details = siteDetails;
      rawEvidence = evidence;
      if ((!G && plan.region==='gunnison') || (!Z && plan.region==='zion') || (!M && plan.region==='moab')) throw Error('Missing regional access rules');
      data = {...evidence,regions:{...evidence.regions},hikes:{...evidence.hikes},arrivals:{...evidence.arrivals}};
      for (const [region,engine] of [['zion',Z],['moab',M],['gunnison',G]]) {
        if (!engine) continue;
        data.regions[region]=engine.catalog.area;
        for(const hike of engine.catalog.trails) data.hikes[hike.id]=hike;
      }
      if (Z) data.arrivals['zion:visitor']={name:'Zion Canyon Visitor Center regular parking',point:Z.catalog.visitorAisle};
      index = catalogue;
    } catch (e) {
      if (turn !== opening) return;
      if (global.console) console.warn('Plan a stay: evidence unavailable', e?.message);
      $('#kt-stay-origin').textContent = '';
      $('#kt-stay-camps').innerHTML = `<p>${esc(t('Could not verify the plan. Reconnect and try again.'))}</p><button type="button" class="btn" data-act="retry-open">${esc(t('Try again'))}</button>`;
      $('#kt-stay-camps').querySelector('button').disabled = false;
      return;
    }
    controls.forEach(el => { el.disabled = false; });
    syncInputs();
    syncDate(true);
    if (!linked?.tripDate && queryDate !== null && !validDate(queryDate)) $('#kt-stay-trip-date').value = '';
    renderHikes();
    if (linked) { history.replaceState(null, '', location.pathname + location.search);
      checkedNote = t('Opened from a link. Restrictions were checked again against the current evidence ({generation}).', {generation: regional()?.catalog.revision ?? data.generation});
      $('#kt-stay-origin').textContent = checkedNote;
    }
    refreshCamps();
  }

  const api = {version: VERSION, open, clean, encode, decode, citation, selectable, campgroundsIn, criteria, dayVehicle, requests: () => requests, plan: () => plan && clean(plan), KEY};
  global.KampTrailStay = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (doc) {
    doc.addEventListener('click', e => { const a = e.target.closest('[data-kt-stay]'); if (!a) return; e.preventDefault(); open(''); });
    // A damaged #stay= link still opens the planner, with a notice, instead of failing silently.
    if (/^#stay=/.test(location.hash)) open(location.hash);
    // A link opened in a tab that already shows KampTrail changes only the hash.
    global.addEventListener('hashchange', () => { if (/^#stay=/.test(location.hash)) open(location.hash); });
  }
})(typeof window !== 'undefined' ? window : globalThis);
