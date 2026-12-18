/* 2.63.0 MVP: day trips from a campground. Pure rules, no region data and no network.
   A hike is reached from a campground by one access mode: walk_from_camp (only from the campground the evidence
   names), drive_unhitched (to a reviewed arrival), or park_and_shuttle. Only a verified arrival may be routed.
   Vehicle rules come from restrictions with a scope (campground, campground_approach, road_segment,
   trailhead_parking, hiking_access) and a kind (enforceable, advisory, unknown, disputed). A missing limit is
   unknown: never a fit, never a green confirmation, and on its own never a reason to withhold a drive time.
   Published schedules and dated conditions are kept apart. A dated condition applies only inside its dates. */
(function (global) {
  'use strict';
  const t = (key, params) => (global.KampTrailI18n?.t ? global.KampTrailI18n.t(key, params) : String(key).replace(/\{(\w+)\}/g, (m, k) => params && Object.hasOwn(params, k) ? String(params[k]) : m));
  const VEHICLE_KINDS = ['pickup', 'car', 'camper_van', 'motorhome', 'other'];
  const SCOPES = ['campground', 'campground_approach', 'road_segment', 'trailhead_parking', 'hiking_access'];
  const KINDS = ['enforceable', 'advisory', 'unknown', 'disputed'];
  // Measures a vehicle can be checked against. A missing vehicle value is unknown, never inferred from another.
  const MEASURES = {single_length: 'lengthFt', combined_length: 'combinedFt', kingpin_rear_axle: 'kingpinToRearAxleFt', width: 'widthFt', height: 'heightFt', weight: 'weightLb'};

  // The vehicle that drives to a trailhead: the unhitched day vehicle, or the whole towing combination.
  function vehicle(input) {
    const v = input || {};
    const num = x => Number.isFinite(+x) && +x > 0 && x !== '' && x !== null ? +x : null;
    const towing = v.towing === true;
    const kind = VEHICLE_KINDS.includes(v.kind) ? v.kind : 'other';
    const out = {kind, towing, lengthFt: num(v.lengthFt), combinedFt: num(v.combinedFt), kingpinToRearAxleFt: num(v.kingpinToRearAxleFt),
      widthFt: num(v.widthFt), heightFt: num(v.heightFt), weightLb: num(v.weightLb), label: typeof v.label === 'string' ? v.label.slice(0, 80) : ''};
    return out;
  }

  // One vehicle against the restrictions on the way to and at an arrival.
  // status: prohibited | exceeds | within_limit | unknown | no_published_limit
  // within_limit means only that the published number is met. It is never a guarantee of space or safe access.
  function checkVehicle(restrictions, input) {
    const v = vehicle(input), reasons = [], advisories = [], disputed = [], unknowns = [];
    let status = 'no_published_limit', anyEnforceableLength = false;
    const rank = {no_published_limit: 0, within_limit: 1, unknown: 2, exceeds: 3, prohibited: 4};
    const raise = s => { if (rank[s] > rank[status]) status = s; };
    for (const r of restrictions || []) {
      if (!r || !KINDS.includes(r.kind)) continue;
      if (r.kind === 'advisory') { advisories.push(r); continue; }
      if (r.kind === 'disputed') { disputed.push(r); continue; }
      // A restriction known to be unpublished is kept, so every view can say the limit is unknown.
      if (r.kind === 'unknown') { unknowns.push(r); continue; }
      // Enforceable.
      if (r.measure === 'trailer' && r.prohibited) {
        if (v.towing) { raise('prohibited'); reasons.push({code: 'trailer_prohibited', restriction: r}); }
        continue;
      }
      const field = MEASURES[r.measure];
      if (!field || !Number.isFinite(r.max_ft ?? r.max)) continue;
      const max = r.max_ft ?? r.max;
      anyEnforceableLength = true;
      // A single-vehicle length limit applies to each vehicle on its own (the tow vehicle when towing). The
      // combination is checked only against a combined-length limit. Neither is derived from the other.
      const value = v[field];
      if (value === null) { raise('unknown'); reasons.push({code: 'measure_unknown', measure: r.measure, max, restriction: r}); }
      else if (value > max) { raise('exceeds'); reasons.push({code: 'exceeds', measure: r.measure, max, value, restriction: r}); }
      else { raise('within_limit'); reasons.push({code: 'within', measure: r.measure, max, value, restriction: r}); }
    }
    if (status === 'no_published_limit' && anyEnforceableLength) status = 'within_limit';
    return {status, blocked: status === 'prohibited' || status === 'exceeds', reasons, advisories, disputed, unknowns, vehicle: v};
  }

  // Month-day schedules ('05-15' to '10-15'). Approximate schedules are reported as such.
  function md(date) { const d = date instanceof Date ? date : new Date(date); return Number.isNaN(+d) ? null : (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); }
  const parseMd = s => /^\d{2}-\d{2}$/.test(s || '') ? Number(s.slice(0, 2)) * 100 + Number(s.slice(3)) : null;
  // A schedule entry with a year applies only in that year and replaces undated (typical) entries for that year.
  const dateYear = date => { const d = date instanceof Date ? date : new Date(date); return Number.isNaN(+d) ? null : d.getUTCFullYear(); };
  const entriesFor = (schedule, year) => { const all = (schedule || []).filter(s => parseMd(s.from) !== null && parseMd(s.to) !== null);
    const dated = all.filter(s => s.year === year); return dated.length ? dated : all.filter(s => s.year == null); };
  function scheduleState(schedule, date) {
    const today = md(date), entries = entriesFor(schedule, dateYear(date));
    let known = false, open = false, approximate = false;
    for (const s of entries) {
      const from = parseMd(s.from), to = parseMd(s.to);
      if (today === null) continue;
      known = true; approximate = approximate || !!s.approximate;
      const inside = from <= to ? today >= from && today <= to : today >= from || today <= to;
      if (inside) open = true;
    }
    return known ? {state: open ? 'in_season' : 'out_of_season', approximate} : {state: 'unknown', approximate: false};
  }
  // A dated closure without an end date (ends: 'schedule_reopens') lasts until the published schedule next opens.
  // Without a published opening it stays in force. No reopening date is invented.
  function nextOpening(schedule, fromMs) {
    const f = new Date(fromMs), y = f.getUTCFullYear();
    if (!Number.isFinite(y)) return Infinity;
    const years = new Set([y, y + 1]);
    for (const s of schedule || []) {
      if (Number.isInteger(s.year) && s.year >= y) {
        years.add(s.year);
        years.add(s.year + 1);
      }
    }
    let next = Infinity;
    for (const year of years) {
      for (const s of entriesFor(schedule, year)) {
        const start = parseMd(s.from);
        const at = Date.UTC(year, Math.floor(start / 100) - 1, start % 100);
        if (at > fromMs && md(at) === start) next = Math.min(next, at);
      }
    }
    return next;
  }
  function conditionsOn(conditions, date, schedule) {
    const d = date instanceof Date ? date : new Date(date);
    return (conditions || []).filter(c => {
      const a = Date.parse(c.from);
      if (!Number.isFinite(a) || +d < a) return false;
      if (c.to) { const b = Date.parse(c.to); return Number.isFinite(b) && +d <= b + 86399999; }
      return c.ends === 'schedule_reopens' && +d < nextOpening(schedule, a);
    });
  }
  function seasonFor(arrival, date) {
    const base = scheduleState(arrival?.schedule, date), dated = conditionsOn(arrival?.conditions, date, arrival?.schedule);
    const closed = dated.find(c => c.status === 'closed'), opened = dated.find(c => c.status === 'open');
    if (closed) return {...base, state: 'closed_condition', condition: closed};
    if (opened && base.state === 'out_of_season') return {...base, state: 'open_condition', condition: opened};
    return base;
  }

  // Everything on the way to an arrival and at it, in scope order.
  function restrictionsFor(arrival) { return (arrival?.restrictions || []).filter(r => SCOPES.includes(r.scope)); }

  // One campground and one hike: the access mode, whether a drive time may be requested, and why not.
  // status: walk | drive | shuttle | pending | blocked | closed | no_access
  function pairing({campgroundId, hike, arrivals, vehicle: vin, date}) {
    const access = Array.isArray(hike?.access) ? hike.access : [];
    const reasons = [];
    const walk = access.find(a => a.mode === 'walk_from_camp' && a.campground === campgroundId);
    if (walk) {
      const linked = walk.schedule_from ? arrivals[walk.schedule_from] : null;
      const season = linked ? seasonFor(linked, date) : {state: 'unknown'};
      if (season.state === 'out_of_season' || season.state === 'closed_condition') return {mode: 'walk_from_camp', status: 'closed', routable: false, season, reasons: [{code: 'out_of_season'}], access: walk};
      return {mode: 'walk_from_camp', status: 'walk', routable: false, season, reasons, access: walk};
    }
    const shuttle = access.find(a => a.mode === 'park_and_shuttle');
    const drive = access.find(a => a.mode === 'drive_unhitched');
    const chosen = shuttle && arrivals[shuttle.arrival] && seasonFor(arrivals[shuttle.arrival], date).state !== 'out_of_season' && shuttle.required !== false ? shuttle : drive;
    if (!chosen) return {mode: null, status: 'no_access', routable: false, reasons: [{code: 'no_access_record'}]};
    const arrival = arrivals[chosen.arrival];
    const mode = chosen.mode;
    if (!arrival) return {mode, status: 'pending', routable: false, reasons: [{code: 'arrival_missing'}], arrivalId: chosen.arrival};
    const check = checkVehicle(restrictionsFor(arrival), vin);
    const season = seasonFor(arrival, date);
    const base = {mode, arrivalId: chosen.arrival, arrival, vehicle: check, season, fees: arrival.fees || [], access: chosen};
    if (check.blocked) return {...base, status: 'blocked', routable: false, reasons: check.reasons.filter(r => r.code === 'trailer_prohibited' || r.code === 'exceeds')};
    if (season.state === 'out_of_season' || season.state === 'closed_condition') return {...base, status: 'closed', routable: false, reasons: [{code: season.state}]};
    if (arrival.state !== 'verified' || !Array.isArray(arrival.point)) return {...base, status: 'pending', routable: false, reasons: [{code: 'arrival_unverified', text: arrival.pending_reason || ''}]};
    return {...base, status: mode === 'park_and_shuttle' ? 'shuttle' : 'drive', routable: true, reasons};
  }

  // The comparison grid: every chosen campground against every chosen hike, plus one routing batch per
  // campground with each verified arrival once, however many hikes share it.
  // A base campground closed for the season on the plan date is not an origin: its cells say so and nothing is sent.
  function compare({campgrounds, hikes, arrivals, vehicle: vin, date, campgroundSeasons}) {
    const cells = [], batches = [];
    for (const c of campgrounds || []) {
      const row = [], arrivalIds = [];
      const rec = campgroundSeasons?.[c.id], season = rec ? seasonFor(rec, date) : null;
      if (season && (season.state === 'out_of_season' || season.state === 'closed_condition')) {
        for (const h of hikes || []) row.push({campground: c.id, hike: h.id, mode: null, status: 'base_closed', routable: false, season, reasons: [{code: 'base_closed', text: season.condition?.text || ''}]});
        cells.push(row); batches.push({campground: c.id, arrivals: []});
        continue;
      }
      for (const h of hikes || []) {
        const p = pairing({campgroundId: c.id, hike: h, arrivals, vehicle: vin, date});
        row.push({campground: c.id, hike: h.id, ...p});
        if (p.routable && !arrivalIds.includes(p.arrivalId)) arrivalIds.push(p.arrivalId);
      }
      cells.push(row);
      batches.push({campground: c.id, arrivals: arrivalIds});
    }
    return {cells, batches};
  }

  // Plain wording for a vehicle result. Never a green confirmation.
  const UNIT = {single_length: 'ft', combined_length: 'ft', kingpin_rear_axle: 'ft', width: 'ft', height: 'ft', weight: 'lb'};
  const LABEL = {single_length: 'length', combined_length: 'combined length', kingpin_rear_axle: 'kingpin-to-rear-axle', width: 'width', height: 'height', weight: 'weight'};
  const amount = (x, m) => `${Number(x).toLocaleString('en-US')} ${t(UNIT[m] || 'ft')}`;
  function vehicleText(check) {
    const v = check.vehicle;
    if (check.status === 'prohibited') return t('Trailers are not allowed in this lot. Unhitch and drive the day vehicle.');
    if (check.status === 'exceeds') { const r = check.reasons.find(x => x.code === 'exceeds'); return t(v.towing ? 'Your rig ({value}) is over the {max} {measure} limit here.' : 'Your day vehicle ({value}) is over the {max} {measure} limit here.', {value: amount(r.value, r.measure), max: amount(r.max, r.measure), measure: t(LABEL[r.measure] || 'length')}); }
    if (check.status === 'unknown') { const r = check.reasons.find(x => x.code === 'measure_unknown'); return r.measure === 'single_length'
      ? t('This lot allows vehicles up to {max}. Add your day vehicle length to check it.', {max: amount(r.max, r.measure)})
      : t('A {max} {measure} limit applies here. Add your vehicle {measure} to check it.', {max: amount(r.max, r.measure), measure: t(LABEL[r.measure] || r.measure)}); }
    if (check.status === 'within_limit') { const r = check.reasons.find(x => x.code === 'within'); return t('Within the published {max} {measure} limit. That does not guarantee a space or safe access.', {max: amount(r.max, r.measure), measure: t(LABEL[r.measure] || 'length')}); }
    return t('No published vehicle length limit found. That is not a confirmation that your vehicle fits.');
  }
  const api = {version: '2.63.0', VEHICLE_KINDS, SCOPES, KINDS, vehicle, checkVehicle, scheduleState, conditionsOn, seasonFor, pairing, compare, vehicleText};
  global.KampTrailExcursions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
