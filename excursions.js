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

  // Seasons and dated closures are calendar dates at the place they describe. A plan date is either a calendar
  // date ('2027-07-15', already local) or an instant, read in the place's own time zone (an IANA name such as
  // America/Los_Angeles, from the published region). Every comparison below uses yyyymmdd day numbers.
  const dayFormats = {};
  function dayOf(date, timeZone) {
    if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) return Number(date.replace(/-/g, ''));
    const d = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(+d)) return null;
    const zone = timeZone || 'UTC';
    let f = dayFormats[zone];
    if (!f) { try { f = dayFormats[zone] = new Intl.DateTimeFormat('en-CA', {timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit'}); } catch { return null; } }
    const p = Object.fromEntries(f.formatToParts(d).map(x => [x.type, x.value]));
    return Number(p.year) * 10000 + Number(p.month) * 100 + Number(p.day);
  }
  const parseMd = s => /^\d{2}-\d{2}$/.test(s || '') ? Number(s.slice(0, 2)) * 100 + Number(s.slice(3)) : null;
  const parseDay = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') ? Number(s.replace(/-/g, '')) : null;
  // A schedule entry with a year applies only in that year and replaces undated (typical) entries for that year.
  // A year-specific entry never becomes a calendar for other years: with no entry for the year, the season is unknown.
  const entriesFor = (schedule, year) => { const all = (schedule || []).filter(s => parseMd(s.from) !== null && parseMd(s.to) !== null);
    const dated = all.filter(s => s.year === year); return dated.length ? dated : all.filter(s => s.year == null); };
  // Seasonal evidence: a dated schedule entry or a dated condition. Records without it are not held back.
  const seasonal = rec => (rec?.schedule || []).some(s => parseMd(s.from) !== null && parseMd(s.to) !== null) || (rec?.conditions || []).some(c => parseDay(c.from) !== null);
  function scheduleState(schedule, day) {
    if (day === null) return {state: 'unknown', approximate: false};
    const today = day % 10000, entries = entriesFor(schedule, Math.floor(day / 10000));
    let open = false, approximate = false;
    for (const s of entries) {
      const from = parseMd(s.from), to = parseMd(s.to);
      approximate = approximate || !!s.approximate;
      if (from <= to ? today >= from && today <= to : today >= from || today <= to) open = true;
    }
    return entries.length ? {state: open ? 'in_season' : 'out_of_season', approximate} : {state: 'unknown', approximate: false};
  }
  // A dated closure without an end date (ends: 'schedule_reopens') lasts until the published schedule next opens.
  // Without a published opening it stays in force. No reopening date is invented.
  function nextOpening(schedule, fromDay) {
    const y = Math.floor(fromDay / 10000);
    const years = new Set([y, y + 1]);
    for (const s of schedule || []) if (Number.isInteger(s.year) && s.year >= y) years.add(s.year);
    let next = Infinity;
    for (const year of years) for (const s of entriesFor(schedule, year)) {
      const at = year * 10000 + parseMd(s.from);
      if (at > fromDay) next = Math.min(next, at);
    }
    return next;
  }
  function conditionsOn(conditions, day, schedule) {
    if (day === null) return [];
    return (conditions || []).filter(c => {
      const a = parseDay(c.from);
      if (a === null || day < a) return false;
      if (c.to) { const b = parseDay(c.to); return b !== null && day <= b; }
      return c.ends === 'schedule_reopens' && day < nextOpening(schedule, a);
    });
  }
  // season_unknown: the record has seasonal evidence but none of it covers this date (for example a schedule
  // published only for an earlier year). It is neither open nor confirmed closed, and nothing is routed to or from it.
  function seasonFor(rec, date, timeZone) {
    const day = dayOf(date, timeZone || rec?.timezone);
    const base = scheduleState(rec?.schedule, day), dated = conditionsOn(rec?.conditions, day, rec?.schedule);
    const closed = dated.find(c => c.status === 'closed'), opened = dated.find(c => c.status === 'open');
    if (closed) return {...base, day, state: 'closed_condition', condition: closed};
    if (opened && base.state !== 'in_season') return {...base, day, state: 'open_condition', condition: opened};
    if (base.state === 'unknown' && seasonal(rec)) return {...base, day, state: 'season_unknown'};
    return {...base, day};
  }
  const notOpen = s => s && (s.state === 'out_of_season' || s.state === 'closed_condition' || s.state === 'season_unknown');

  // Everything on the way to an arrival and at it, in scope order.
  function restrictionsFor(arrival) { return (arrival?.restrictions || []).filter(r => SCOPES.includes(r.scope)); }

  // One campground and one hike: the access mode, whether a drive time may be requested, and why not.
  // status: walk | drive | shuttle | pending | blocked | closed | no_access
  function pairing({campgroundId, hike, arrivals, vehicle: vin, date, timeZone}) {
    const access = Array.isArray(hike?.access) ? hike.access : [];
    const reasons = [];
    const walk = access.find(a => a.mode === 'walk_from_camp' && a.campground === campgroundId);
    if (walk) {
      const linked = walk.schedule_from ? arrivals[walk.schedule_from] : null;
      const season = linked ? seasonFor(linked, date, timeZone) : {state: 'unknown'};
      if (season.state === 'season_unknown') return {mode: 'walk_from_camp', status: 'season_unknown', routable: false, season, reasons: [{code: 'season_unknown'}], access: walk};
      if (notOpen(season)) return {mode: 'walk_from_camp', status: 'closed', routable: false, season, reasons: [{code: 'out_of_season'}], access: walk};
      return {mode: 'walk_from_camp', status: 'walk', routable: false, season, reasons, access: walk};
    }
    const shuttle = access.find(a => a.mode === 'park_and_shuttle');
    const drive = access.find(a => a.mode === 'drive_unhitched');
    const chosen = shuttle && arrivals[shuttle.arrival] && !notOpen(seasonFor(arrivals[shuttle.arrival], date, timeZone)) && shuttle.required !== false ? shuttle : drive;
    if (!chosen) return {mode: null, status: 'no_access', routable: false, reasons: [{code: 'no_access_record'}]};
    const arrival = arrivals[chosen.arrival];
    const mode = chosen.mode;
    if (!arrival) return {mode, status: 'pending', routable: false, reasons: [{code: 'arrival_missing'}], arrivalId: chosen.arrival};
    const check = checkVehicle(restrictionsFor(arrival), vin);
    const season = seasonFor(arrival, date, timeZone);
    const base = {mode, arrivalId: chosen.arrival, arrival, vehicle: check, season, fees: arrival.fees || [], access: chosen};
    if (check.blocked) return {...base, status: 'blocked', routable: false, reasons: check.reasons.filter(r => r.code === 'trailer_prohibited' || r.code === 'exceeds')};
    if (season.state === 'season_unknown') return {...base, status: 'season_unknown', routable: false, reasons: [{code: 'season_unknown'}]};
    if (notOpen(season)) return {...base, status: 'closed', routable: false, reasons: [{code: season.state}]};
    if (arrival.state !== 'verified' || !Array.isArray(arrival.point)) return {...base, status: 'pending', routable: false, reasons: [{code: 'arrival_unverified', text: arrival.pending_reason || ''}]};
    return {...base, status: mode === 'park_and_shuttle' ? 'shuttle' : 'drive', routable: true, reasons};
  }

  // The comparison grid: every chosen campground against every chosen hike, plus one routing batch per
  // campground with each verified arrival once, however many hikes share it.
  // A base campground closed for the season on the plan date is not an origin: its cells say so and nothing is sent.
  function compare({campgrounds, hikes, arrivals, vehicle: vin, date, campgroundSeasons, timeZone}) {
    const cells = [], batches = [];
    for (const c of campgrounds || []) {
      const row = [], arrivalIds = [];
      const rec = campgroundSeasons?.[c.id], season = rec ? seasonFor(rec, date, timeZone) : null;
      if (notOpen(season)) {
        const status = season.state === 'season_unknown' ? 'base_season_unknown' : 'base_closed';
        for (const h of hikes || []) row.push({campground: c.id, hike: h.id, mode: null, status, routable: false, season, reasons: [{code: status, text: season.condition?.text || ''}]});
        cells.push(row); batches.push({campground: c.id, arrivals: []});
        continue;
      }
      for (const h of hikes || []) {
        const p = pairing({campgroundId: c.id, hike: h, arrivals, vehicle: vin, date, timeZone});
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
  const api = {version: '2.63.0', VEHICLE_KINDS, SCOPES, KINDS, vehicle, checkVehicle, scheduleState: (schedule, date, tz) => scheduleState(schedule, dayOf(date, tz)), conditionsOn: (conditions, date, schedule, tz) => conditionsOn(conditions, dayOf(date, tz), schedule), seasonFor, dayOf, pairing, compare, vehicleText};
  global.KampTrailExcursions = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
