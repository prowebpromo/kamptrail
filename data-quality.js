/* Normalize source records without turning missing information into camping advice. */
(function (global) {
  'use strict';
  const t=(key,params={})=>global.KampTrailI18n?.t(key,params)??String(key).replace(/\{([a-zA-Z0-9_]+)\}/g,(token,name)=>Object.hasOwn(params,name)?String(params[name]):token);
  const validNumber = n => typeof n === 'number' && Number.isFinite(n);
  // BLM publishes each primitive campsite as its own point with its own GlobalID, and many share a name
  // ("River Camp", "Hartman Dispersed Campsite 8" beside "9"). Joining them by equal name within 300 m
  // merged separate campsites, and which one survived depended on load order. Each such point is one
  // listing: it never joins another record and no record joins it. A verified duplicate is linked only
  // by an explicit identity ledger, never by name and distance.
  const ownPointIdentity = p => typeof p?.id === 'string' && p.id.startsWith('blm-site:');
  const BLM_PRIMITIVE_SUBTYPE = /^Campsite - Primitive - (?:Non Reservable|Reservable) - (?:No Fee|Fee)$/;
  // Access wording BLM wrote in a primitive campsite point's own DESCRIPTION. The words are matched only to
  // decide how the wording is presented and whether a driving route is offered. The text itself is shown as written.
  const BLM_ACCESS_WORDING = [
    ['river', /\briver[ -]+(?:access(?:ible)?[ -]+only|only[ -]+access|accessible[ -]+only)\b/i],
    ['boat', /\bboating visitors only\b/i],
    ['hike', /\bhiking visitors only\b/i],
    ['hike_or_boat', /\bhiking or boating visitors\b/i],
    ['walk_in', /\bwalk[ -]?in\b/i],
    ['four_wheel_drive', /\b(?:4WD|4x4|four[ -]wheel[ -]drive)\b/i]
  ];
  function ownAccessWording(raw, retrieved) {
    if (!ownPointIdentity(raw) || raw.source !== 'Bureau of Land Management' || typeof raw.source_description !== 'string') return null;
    const text = raw.source_description.replace(/\s+/g, ' ').trim().slice(0, 255);
    const kinds = BLM_ACCESS_WORDING.filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind);
    if (!kinds.length) return null;
    // Any wording other than four-wheel drive describes arrival without a vehicle.
    return {kinds, vehicle: kinds.every(kind => kind === 'four_wheel_drive') ? 'four_wheel_drive' : 'not_by_vehicle', text,
      source: 'Bureau of Land Management', field: 'DESCRIPTION', source_record_id: raw.id, retrieved_at: retrieved};
  }
  const ACCESS_KINDS = new Set(BLM_ACCESS_WORDING.map(([kind]) => kind));
  const vehicleFor = kinds => kinds.every(kind => kind === 'four_wheel_drive') ? 'four_wheel_drive' : 'not_by_vehicle';
  // One reading of a listing's access wording for every routing action. A full record carries the wording
  // itself (access_restriction). A compact index record and a stop saved from one carry only the kinds
  // (access_kinds). Both give the same answer. An unrecognized kind is treated as not reached by vehicle.
  function accessRestriction(p) {
    const full = p?.access_restriction;
    if (full && Array.isArray(full.kinds) && full.kinds.length) return {...full, vehicle: vehicleFor(full.kinds)};
    const kinds = Array.isArray(p?.access_kinds) ? p.access_kinds.filter(kind => typeof kind === 'string' && kind) : [];
    if (!kinds.length) return null;
    return {kinds, vehicle: kinds.every(kind => ACCESS_KINDS.has(kind)) ? vehicleFor(kinds) : 'not_by_vehicle', text: null, source: 'Bureau of Land Management', field: 'DESCRIPTION'};
  }
  // 2.70.0: Scout, church, YMCA, 4-H and retreat camps (docs/RELEASE_2.70.0.md). Many serve only their own groups, and
  // most OpenStreetMap records say nothing about public use. The listing stays, with a warning. Only the element's own
  // name, operator and tags are read, and a name alone never hides a camp. Private access is handled by the access rule.
  const SCOUT_ORG = /\b(?:boys?|girls?|cub)\s*scouts?\b|\bscouts? bsa\b|\bscouting (?:america|bsa)\b|\bbsa\b|\bgsusa\b|\bscout (?:council|ranch|reservation|reserve)\b/i;
  // A place can be named after Scouts: Scout Lake, Boy Scout Point.
  const SCOUT_NAME = /\b(?:boy|girl|cub) ?scout['’]?s?\b(?! (?:point|park|trail|lake|road|hill|creek|spring|island|rock|tree|mountain|canyon)\b)|\bbsa\b|\bscouts?['’]? (?:camp|reservation|reserve|ranch|council|camporee|camping area|campsite|grounds|area|cabins)\b|\bscout and youth\b/i;
  const FAITH = '(?:bible|christian|church|baptist|methodist|lutheran|presbyterian|catholic|jewish|pentecostal|adventist|nazarene|episcopal|mennonite|moravian|lds)';
  // Church Creek, Moravian Falls and Old Church are places, not owners.
  const FAITH_PLACE = new RegExp('\\bold church\\b|\\b' + FAITH + ' (?:creek|hill|grove|falls|cove|point|lake|canyon|mountain|springs?|road|trail)\\b', 'i');
  const RETREAT_NAME = new RegExp('\\b' + FAITH + '\\b.*\\b(?:camps?|camp ?grounds?|retreat|conference|assembly|encampment|ministries)\\b|\\bretreat (?:center|centre|ministries)\\b|\\bcamps?\\b.*\\b(?:conference (?:center|centre)|retreat)\\b|\\b(?:ymca|ywca|4-?h|salvation army)\\b|\\bcamping ministries\\b', 'i');
  const RETREAT_OPERATOR = new RegExp('\\b(?:ymca|ywca|4-?h|salvation army|diocese|archdiocese|ministr(?:y|ies)|' + FAITH + '|assembl(?:y|ies) of god|latter-day saints|retreat (?:center|centre)|conference (?:center|centre))\\b', 'i');
  const COMMERCIAL_OR_PUBLIC_NAME = /\brv (?:park|retreat|resort|campground)\b|\bfairgrounds?\b|\b(?:state|national|county|city|regional) (?:park|forest)\b|\bresort\b/i;
  // A public campground can carry a Scout or church operator in OpenStreetMap: Philmont is named on a state park and on a
  // Forest Service campground its crews use. The public name comes first.
  const PUBLIC_NAME = /\b(?:state|national|county|city|regional) (?:park|forest)\b|\b(?:nfs|usfs|forest service)\b/i;
  // Exact records whose operator says it takes individual campers. The sources are in docs/audit/2.70.0-group-camps.csv.
  // The name must still match, so a record that is reused for another place gets its warning back.
  const PUBLIC_REVIEWED = new Map([
    ['osm:way:150788633', 'Somerset Beach Campground'], ['osm:node:2934996704', 'Covenant Hills Campground'],
    ['osm:way:263299361', 'Anderson Cabins & Camping'], ['osm:way:263299354', 'Tower View Circle']
  ]);
  const PUBLIC_OPERATOR = /\b(?:forest service|park service|bureau of land|blm|usfs|nps|army corps|usace|state (?:parks?|forests?)|department|dept|county|parks (?:and|&) rec\w*|city of|town of|tva|fish and wildlife)\b/i;
  const OPEN_ACCESS = new Set(['yes', 'public', 'permissive', 'destination']);
  function groupCamp(raw) {
    if (!/^openstreetmap$/i.test(String(raw?.source || '')) || !/^osm:/.test(String(raw.id || ''))) return null;
    const lower = value => String(value ?? '').trim().toLowerCase(), name = String(raw.name || ''), operator = String(raw.operator || '');
    if (PUBLIC_NAME.test(name) || PUBLIC_REVIEWED.get(String(raw.id)) === name) return null;
    if (OPEN_ACCESS.has(lower(raw.access)) || ['government', 'public'].includes(lower(raw['operator:type']))) return null;
    const found = (kind, basis) => ({kind, basis, public_access: 'unconfirmed'});
    if (SCOUT_ORG.test(operator)) return found('scout', 'operator');
    if (PUBLIC_OPERATOR.test(operator) && !RETREAT_OPERATOR.test(operator)) return null;
    if (['yes', 'only', 'boy', 'girl'].includes(lower(raw.scout))) return found('scout', 'tag');
    if (COMMERCIAL_OR_PUBLIC_NAME.test(name) || /\bfairgrounds?\b/i.test(operator)) return null;
    if (SCOUT_NAME.test(name)) return found('scout', 'name');
    if (RETREAT_OPERATOR.test(operator)) return found('retreat', 'operator');
    if (!FAITH_PLACE.test(name) && RETREAT_NAME.test(name)) return found('retreat', 'name');
    return null;
  }
  // 2.62.0: one destination rule for every place the app can route to (docs/DESIGN_2.62.0_DESTINATIONS.md).
  //   arrival       a reviewed vehicle arrival point, kept apart from the listing pin. Routed there.
  //   listed_point  no review: the listing's own coordinates. Routed, labelled unverified.
  //   map_point     arrival by boat, on foot or by river. No route, drive time or detour.
  //   disputed      the location or arrival is under review. No route and no drive time.
  //   unchecked     the reviewed ledger is not loaded yet. Nothing is routed until it is.
  // Ledger entries come only from data/campsites/destinations.json, built from Codex-verified entries.
  const DESTINATION_STATES = new Set(['arrival', 'map_point', 'disputed']);
  let destinationLedger = null;
  const validPoint = pt => Array.isArray(pt) && pt.length === 2 && pt.every(Number.isFinite) && Math.abs(pt[0]) <= 180 && Math.abs(pt[1]) <= 90;
  function setDestinationLedger(d) {
    destinationLedger = null;
    if (!d || typeof d !== 'object' || d.version !== 1 || typeof d.generation !== 'string' || !d.generation || !d.entries || typeof d.entries !== 'object' || Array.isArray(d.entries)) return false;
    const entries = new Map();
    for (const [id, e] of Object.entries(d.entries)) {
      if (!id || !e || typeof e !== 'object' || !DESTINATION_STATES.has(e.state) || typeof e.reason !== 'string' || !e.reason
        || typeof e.verified_by !== 'string' || !e.verified_by.trim() || typeof e.verified_at !== 'string' || !e.verified_at) return false;
      if (e.state === 'arrival' ? !validPoint(e.point) : e.point != null) return false;
      entries.set(id, Object.freeze({state: e.state, reason: e.reason, source: typeof e.source === 'string' ? e.source : null, point: e.point ? [...e.point] : null}));
    }
    // 2.62.1: legacy ids of restricted listings, and Codex-directed shared pins blocked by position.
    const aliases = new Map();
    if (d.aliases != null) {
      if (typeof d.aliases !== 'object' || Array.isArray(d.aliases)) return false;
      for (const [a, host] of Object.entries(d.aliases)) { if (!entries.has(host)) return false; aliases.set(a, host); }
    }
    const pins = [];
    if (d.pins != null) {
      if (!Array.isArray(d.pins)) return false;
      for (const pin of d.pins) { if (!pin || !entries.has(pin.id) || !validPoint(pin.point)) return false; pins.push({id: pin.id, point: [pin.point[0], pin.point[1]]}); }
    }
    destinationLedger = {generation: d.generation, entries, aliases, pins};
    return true;
  }
  const destinationGeneration = () => destinationLedger?.generation || null;
  function destination(p, coordinates) {
    const own = validPoint(coordinates) ? [coordinates[0], coordinates[1]] : null;
    const access = accessRestriction(p);
    const out = (state, extra = {}) => ({state, routable: state === 'arrival' || state === 'listed_point', verified: state === 'arrival', point: own, reason: null, source: null, access, ...extra});
    // Catalog pins are facility references. Only the stay engine constructs local passenger legs.
    if (global.KampTrailGunnison?.listing(p)) return out('map_point',{reason:'gunnison_access'});
    if (global.KampTrailMoab?.listing(p)) return out('map_point',{reason:'moab_access'});
    if (global.KampTrailZion?.listing(p)) return out('map_point',{reason:'zion_access'});
    if (!destinationLedger) return out('unchecked');
    for (const id of [p?.id, ...(Array.isArray(p?.legacy_ids) ? p.legacy_ids : [])]) {
      if (typeof id !== 'string') continue;
      const e = destinationLedger.entries.get(id) || destinationLedger.entries.get(destinationLedger.aliases.get(id));
      if (e) return out(e.state, {reason: e.reason, source: e.source, point: e.point || own});
    }
    // About 2 m: a stop at a blocked shared pin, whatever id it carries, is withheld like the pin's entry.
    if (own) for (const pin of destinationLedger.pins) if (Math.abs(pin.point[0] - own[0]) < 2e-5 && Math.abs(pin.point[1] - own[1]) < 2e-5) {
      const e = destinationLedger.entries.get(pin.id);
      return out(e.state, {reason: e.reason, source: e.source, point: own});
    }
    if (access?.vehicle === 'not_by_vehicle') return out('map_point', {reason: 'access'});
    return out(own ? 'listed_point' : 'unchecked');
  }
  // False when no route, drive time or detour may be requested for the place. Pass the place's own coordinates
  // whenever the caller has them: a stop at a blocked shared pin under a new id (a GPX waypoint, say) is held only
  // by the pin check, which needs the real point. Without coordinates the listed-record rules still apply.
  const drivable = (p, coordinates) => { const pt = Array.isArray(coordinates) ? coordinates.slice(0, 2) : null; return destination(p, validPoint(pt) ? pt : [0, 0]).routable; };
  // Every place on a route must be routable: origin, destination and every stop between.
  function routeEligibility(features) {
    const blocked = [];
    for (const f of features || []) {
      const d = destination(f?.properties, f?.geometry?.coordinates);
      if (!d.routable) blocked.push({id: f?.properties?.id || null, state: d.state, reason: d.reason});
    }
    return {ok: blocked.length === 0 && (features || []).length > 0, blocked};
  }
  // The outbound map link for a listing. Only a routable place gets driving directions.
  function routingAction(p, lat, lng) {
    const d = destination(p, [lng, lat]), access = d.access, point = lat + ',' + lng;
    const map = kind => ({kind, href: 'https://www.google.com/maps/search/?api=1&query=' + point, access, destination: d});
    if (d.state === 'map_point') return map('map_point');
    if (d.state === 'disputed') return map('location_under_review');
    if (d.state === 'unchecked') return map('map_point_unchecked');
    const target = d.point[1] + ',' + d.point[0];
    return {kind: access ? 'directions_four_wheel_drive' : 'directions', href: 'https://www.google.com/maps/dir/?api=1&destination=' + target, access, destination: d};
  }
  const normalizeName = value => String(value || '').trim().toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const recordOverrides=global.KampTrailRecordOverrides || (typeof module!=='undefined'&&module.exports?require('./record-overrides.js'):{records:{}});
  function getLatLng(feature) {
    if (feature?.geometry?.type !== 'Point' || !Array.isArray(feature.geometry.coordinates)) return null;
    const [lon, lat] = feature.geometry.coordinates;
    return validNumber(lat) && validNumber(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0) ? {lat, lon} : null;
  }
  function isPlaceholder(name) {
    return !String(name || '').trim() || /^(?:sample|test|demo|fake|dummy|placeholder)(?:\s+(?:campsite|campground|site|data|meadow))?\s*\d*$/i.test(String(name).trim()) || /^(?:unknown campsite|unnamed site(?: \(osm\))?|tbd|coming soon|lorem ipsum)$/i.test(String(name).trim());
  }
  // Accommodation named by the record's own name (fire lookouts, cabins, houses). Not a campground.
  // Candidate decisions are keyed to prior published facilities. Evidence and source dates are in
  // docs/tourism/decision-ledger-2026-11-01.json and decision-ledger-2026-11-15.json. These sets never admit a new listing.
  const REVIEWED_CAMPING = new Set(['ridb:10068990', 'ridb:237148', 'ridb:243218', 'ridb:243702', 'ridb:245164', 'ridb:245165', 'ridb:249627', 'ridb:249642', 'ridb:249674', 'ridb:249741', 'ridb:249752', 'ridb:249902', 'ridb:255188', 'ridb:255232', 'ridb:255239']);
  const PENDING_ADMISSION = new Set(['ridb:10049041', 'ridb:240871', 'ridb:240903', 'ridb:241301', 'ridb:243195', 'ridb:244320', 'ridb:244321']);
  // Pin the reviewed retrievals. A subsequent source refresh is evaluated afresh.
  const REVIEWED_RECORDS = new Set([
    "ridb:10049041|Morrow Bridge and Midway Seasonal Camps|2026-10-29T03:32:57Z",
    "ridb:10068990|Willow Creek Transfer Camp|2026-10-29T02:57:25Z",
    "ridb:10068990|Willow Creek Transfer Camp|2026-10-29T03:36:53Z",
    "ridb:237148|Gateway Boat Camp|2026-10-29T02:57:25Z",
    "ridb:237148|Gateway Boat Camp|2026-10-29T03:10:59Z",
    "ridb:240871|Enduro Camp|2026-10-29T03:03:23Z",
    "ridb:240903|Sugar Creek Hunter Camp|2026-10-29T03:03:23Z",
    "ridb:241301|Bear Creek Lake Recreation Area|2026-10-29T02:48:25Z",
    "ridb:243195|McDougle Camp|2026-10-29T02:45:26Z",
    "ridb:243218|Coleman Lake Recreation Area|2026-10-29T02:45:26Z",
    "ridb:243702|Head O' Boulder Forest Camp|2026-10-29T03:28:33Z",
    "ridb:244320|Bowman Lake Area|2026-10-29T03:06:41Z",
    "ridb:244321|Condon Lakes West|2026-10-29T03:06:41Z",
    "ridb:245164|Hunter Creek Transfer Camp|2026-10-29T02:57:25Z",
    "ridb:245164|Hunter Creek Transfer Camp|2026-10-29T03:36:53Z",
    "ridb:245165|Bear Creek Transfer Camp|2026-10-29T02:57:25Z",
    "ridb:249627|Joe Elliot Yellow Post Sites|2026-10-29T02:50:45Z",
    "ridb:249642|Coon Creek Yellow Post Sites|2026-10-29T02:50:45Z",
    "ridb:249674|Stockton Flats Yellow Post Sites|2026-10-29T02:50:45Z",
    "ridb:249741|Thomas Hunting Grounds Yellow Post Sites|2026-10-29T02:50:45Z",
    "ridb:249752|Clark's Ranch Yellow Post Site|2026-10-29T02:50:45Z",
    "ridb:249902|Wolf Gap Recreation Area|2026-10-29T03:01:56Z",
    "ridb:249902|Wolf Gap Recreation Area|2026-10-29T03:38:40Z",
    "ridb:249902|Wolf Gap Recreation Area|2026-10-29T03:40:29Z",
    "ridb:255188|Spring Recreation Site|2026-10-29T03:28:33Z",
    "ridb:255232|Mica Bay Boater Park|2026-10-29T02:57:25Z",
    "ridb:255239|McKay's Bend Recreation Site|2026-10-29T02:57:25Z"
  ]);
  // Owner decision 2026-11-01 (docs/tourism/owner-decisions-2026-11-01.json): the nine proposed withdrawals stay
  // discoverable with a pending-review notice. None is withdrawn in this build.
  const PENDING_WITHDRAWAL_REVIEW = new Set(['ridb:237765', 'ridb:244404', 'ridb:245273', 'ridb:246536', 'ridb:247835', 'ridb:247915', 'ridb:247922', 'ridb:248072', 'ridb:248261']);
  // Owner decisions 2026-11-01 08:16 and 20:24 ET (docs/tourism/decision-ledger-2026-11-01.json). Held labels: the
  // nine pending withdrawals and the two decision-4 exceptions keep the label published on main while under review.
  // A held label is a review hold, not own-record evidence of the type.
  const HELD_PUBLISHED_LABELS = new Map([
    ['ridb:237765', 'established'],
    ['ridb:243702', 'established'],
    ['ridb:244404', 'dispersed'],
    ['ridb:245273', 'established'],
    ['ridb:246536', 'established'],
    ['ridb:247835', 'established'],
    ['ridb:247915', 'established'],
    ['ridb:247922', 'established'],
    ['ridb:248072', 'established'],
    ['ridb:248261', 'established'],
    ['ridb:249902', 'established'],
    // Three review holds remain after the owner-approved November 15 classifications.
    ['ridb:10076131', 'established'],
    ['ridb:236715', 'established'],
    ['ridb:252786', 'established'],
  ]);
  // Labels the owner accepted from the facility's own Recreation.gov record. Each is bound to the quoted wording in
  // the named field. Changed or missing wording returns the listing to pending review (see normalizeFeature).
  // These are the only facilities whose name or description sets a type. An unseen facility keeps its prior label.
  const OWNER_REVIEWED_LABELS = new Map([
    ["ridb:10007101", {label:"established", field:"FacilityName", quote:"Large Vehicle Campground"}],
    ["ridb:10048852", {label:"established", field:"FacilityName", quote:"Miller Flat Reservoir Campground"}],
    ["ridb:10060062", {label:"established", field:"FacilityName", quote:"Campo Alto Group Campground"}],
    ["ridb:10068183", {label:"other", field:"FacilityDescription", quote:"This campsite is located approximately 50 yards from Lake Superior and Trout Bay Beach."}],
    ["ridb:10068990", {label:"established", field:"FacilityDescription", quote:"Campground amenities include picnic tables, fire rings, a restroom"}],
    ["ridb:10070265", {label:"established", field:"FacilityName", quote:"Wildcat Creek Campground #2 Upper"}],
    ["ridb:10072074", {label:"established", field:"FacilityName", quote:"Home Gulch Campground"}],
    ["ridb:10072265", {label:"established", field:"FacilityName", quote:"Smith Lake Campground"}],
    ["ridb:10078445", {label:"established", field:"FacilityName", quote:"Fulford Cave Campground"}],
    ["ridb:10078676", {label:"established", field:"FacilityName", quote:"Godman Campground/Trailhead"}],
    ["ridb:10078697", {label:"established", field:"FacilityName", quote:"Conrad Crossing Campground"}],
    ["ridb:10134443", {label:"dispersed", field:"FacilityName", quote:"Muchwater Dispersed Campground and Recreation Area"}],
    ["ridb:10134448", {label:"established", field:"FacilityName", quote:"Deer Creek Campground"}],
    ["ridb:10134449", {label:"dispersed", field:"FacilityName", quote:"Peninsula Dispersed Campground and Recreation Area"}],
    ["ridb:10278932", {label:"established", field:"FacilityName", quote:"Muleshoe Campground"}],
    ["ridb:237148", {label:"established", field:"FacilityDescription", quote:"The campground has 5 sites with tables and fire rings."}],
    ["ridb:237191", {label:"established", field:"FacilityDescription", quote:"The Camp 32 campground is located 15 miles southwest of Eureka"}],
    ["ridb:240676", {label:"established", field:"FacilityName", quote:"Table Meadows Campground"}],
    ["ridb:243218", {label:"established", field:"FacilityDescription", quote:"There are 39 campsites with water and electrical hookups"}],
    ["ridb:243219", {label:"established", field:"FacilityDescription", quote:"Pine Glen Recreation Area offers camping sites for 21 campsites, cooking grills, sanitary facilities"}],
    ["ridb:245164", {label:"established", field:"FacilityDescription", quote:"the campground offers 3 single camping units, and 1 multi-family unit"}],
    ["ridb:245165", {label:"established", field:"FacilityDescription", quote:"The transfer camp offers 6 campsites with picnic tables and fire rings"}],
    ["ridb:247937", {label:"other", field:"FacilityDescription", quote:"This recreation area is part of Dworshak Reservoir"}],
    ["ridb:248513", {label:"established", field:"FacilityName", quote:"Granite Lake Rv Park"}],
    ["ridb:249627", {label:"dispersed", field:"FacilityDescription", quote:"These two remote yellow post sites are located near the end of Forest Road 1N34"}],
    ["ridb:249642", {label:"dispersed", field:"FacilityDescription", quote:"These 19 yellow post sites are individual camping sites."}],
    ["ridb:249674", {label:"dispersed", field:"FacilityDescription", quote:"these sites do NOT contain the amenities found at developed campgrounds"}],
    ["ridb:249741", {label:"dispersed", field:"FacilityDescription", quote:"these sites do NOT contain the amenities found at developed campgrounds"}],
    ["ridb:249752", {label:"dispersed", field:"FacilityDescription", quote:"this site does NOT contain the amenities found at developed campgrounds"}],
    ["ridb:255188", {label:"established", field:"FacilityDescription", quote:"The RV and tent camping sites, boat launch, boarding dock, and fish cleaning station"}],
    ["ridb:255232", {label:"established", field:"FacilityDescription", quote:"This unique boat-in campground offers 16 tent camping units"}],
    ["ridb:255239", {label:"established", field:"FacilityDescription", quote:"This recreation site offers developed camping for RVs and tents"}],
    ["ridb:255262", {label:"dispersed", field:"FacilityDescription", quote:"Wolf Flats is a dispersed, undeveloped camping area with 25 locations to camp."}],
    ["ridb:256895", {label:"other", field:"FacilityDescription", quote:"Campsite along Kokopelli Trail."}],
    ["ridb:257133", {label:"established", field:"FacilityDescription", quote:"Small campground along the Castle Valley Road"}],
    ["ridb:260547", {label:"established", field:"FacilityDescription", quote:"Priest Hole contains 14 drive-in campsites with fire rings and picnic tables"}],
    ["ridb:261695", {label:"established", field:"FacilityDescription", quote:"27 campsites with picnic tables and fire rings"}],
    ["ridb:262649", {label:"other", field:"FacilityDescription", quote:"no facilities are offered at this location"}],
    ["ridb:262654", {label:"other", field:"FacilityDescription", quote:"This is a small primitive camping area within the Pine Creek Exclosure."}],
    ["ridb:262772", {label:"other", field:"FacilityDescription", quote:"Alkali Creek Horsecamp (11 acres) contains six fee camping units"}],
    ["ridb:262796", {label:"other", field:"FacilityDescription", quote:"Primitive camping area. No toilets, water, and hookups."}],
    ["ridb:265204", {label:"established", field:"FacilityDescription", quote:"this 13-site camp provides access to many miles of equestrian trails"}],
    ["ridb:272101", {label:"established", field:"FacilityName", quote:"Jericho Campground and Picnic Area"}],
    ["ridb:273835", {label:"other", field:"FacilityDescription", quote:"it makes a great short or introductory backpacking adventure"}]
  ]);
  // Owner decision 2026-11-15: 24 classifications accepted from each exact facility's own official record.
  // The public-page consultation date is kept in the ledger and never substituted for an API retrieval date.
  const NOVEMBER_REVIEWED_LABELS = new Map([
    ["ridb:10023205", {label:"established", field:"FacilityDescription", quote:"This campground is located southwest of"}],
    ["ridb:10039245", {label:"established", field:"FacilityDescription", quote:"Campground facilities include seven campsites"}],
    ["ridb:10069432", {label:"dispersed", field:"FacilityDescription", quote:"This is a one-unit dispersed camping area"}],
    ["ridb:10069654", {label:"established", field:"FacilityDescription", quote:"Pittsburg Campground overlooks"}],
    ["ridb:10072072", {label:"established", field:"FacilityDescription", quote:"Thain Creek Campground is the only campground in the Highwood Mountains."}],
    ["ridb:10072073", {label:"established", field:"FacilityDescription", quote:"Located only 4 miles from Highway 12, Spring Creek Campground is easily accessible."}],
    ["ridb:10072881", {label:"established", field:"FacilityDescription", quote:"this small campground is approximately 5 miles north of Marietta"}],
    ["ridb:10072883", {label:"established", field:"FacilityDescription", quote:"this campground offers trailhead access."}],
    ["ridb:10074140", {label:"established", field:"FacilityDescription", quote:"The campground has 26 sites"}],
    ["ridb:10074570", {label:"established", field:"FacilityDescription", quote:"Campground. This is a favorite for campers."}],
    ["ridb:10074574", {label:"established", field:"FacilityDescription", quote:"Tin Can Flat Campground features 11 camp units"}],
    ["ridb:10076130", {label:"established", field:"FacilityDescription", quote:"this campground is situated adjacent to the South Fork Cache la Poudre River"}],
    ["ridb:10076892", {label:"established", field:"FacilityName", quote:"Ring Mill Campground"}],
    ["ridb:10078442", {label:"established", field:"FacilityDescription", quote:"This is a nice quiet undeveloped campground"}],
    ["ridb:10134446", {label:"established", field:"FacilityDescription", quote:"Hidden Lake Campground is a 5-site campground"}],
    ["ridb:10150488", {label:"established", field:"FacilityDescription", quote:"This campground has firewood available to purchase."}],
    ["ridb:10155245", {label:"established", field:"FacilityDescription", quote:"Several campsites in the campground offer direct river access"}],
    ["ridb:10278188", {label:"established", field:"FacilityDescription", quote:"Chosa Campground consists of a 3.5-acre, pipe-rail fenced pad"}],
    ["ridb:10321880", {label:"established", field:"FacilityDescription", quote:"Twin Springs Campground offers six individual campsites"}],
    ["ridb:10322469", {label:"established", field:"FacilityDescription", quote:"This small and off-the-beaten-track campground features three walk-in campsites"}],
    ["ridb:262731", {label:"established", field:"FacilityName", quote:"Green Mountain Campground"}],
    ["ridb:262776", {label:"established", field:"FacilityDescription", quote:"Fish Lake Campground is located on the flanks of Steens Mountain"}],
    ["ridb:272170", {label:"established", field:"FacilityDescription", quote:"Elderberry Flat Campground provides 11 campsites"}],
    ["ridb:274051", {label:"established", field:"FacilityDescription", quote:"this campground is approximately 15 miles up the Chiwawa River Road #6200."}],
  ]);
  // A dated closure in this exact facility's own record. A later retrieval cannot imply reopening.
  const REVIEWED_CLOSURES = new Map([
    ['ridb:233178', {retrieved_at:'2026-10-29T02:47:24Z', excerpt:'Shaw House is temporarily closed.', status:'temporarily closed', notice_date:'2026-09-10'}]
  ]);
  // These two canonical hosts began qualifying on their own higher-precision point in this
  // candidate. Preserve the published point used by saved links and exact-key elevation.
  const PUBLISHED_HOST_POINTS = new Map([
    ['ridb:251354',[-111.871389,45.240556]],
    ['ridb:252494',[-147.243361,65.427497]]
  ]);
  const DON_CARTER_ELEMENT = 'osm:way:456269017'; // independently published listing in NC
  const discoverable = p => p.camping_classification === 'campsite' || p.camping_classification === 'published_pending_review';
  const ACCOMMODATION_NAME = /\b(?:cabins?|lodges?|lookouts?|guard\s+stations?|hotels?|motels?|chalets?|yurts?|huts?|houses?|bunkhouses?)\s*$/i;
  // Event camps, such as the theme camps mapped in Black Rock City. An OpenStreetMap end_date is the day a place stops
  // existing. The record leaves when that day had passed at its own source read, so every build and browser agrees and
  // no clock is involved. A record with a later end date leaves too when it says no tents, no RVs and no cabins.
  // Two camps in the same event city carry no date. They are named exactly, by id and name (docs/RELEASE_2.72.3.md).
  const EVENT_CAMP_REVIEWED = new Set(['osm:node:14025117429|Palinka Lounge','osm:node:13991802795|VICE: Vietnamese Iced Coffee Experience']);
  // The last day a YYYY, YYYY-MM or YYYY-MM-DD value covers. Any other wording gives no date.
  function lastDay(value) {
    const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(String(value ?? '').trim());
    if (!m) return null;
    const month = m[2] ? Number(m[2]) : 12, end = new Date(Date.UTC(Number(m[1]), month, 0)).getUTCDate(), day = m[3] ? Number(m[3]) : end;
    if (month < 1 || month > 12 || day < 1 || day > end) return null;
    return `${m[1]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  function temporaryPlace(raw, name) {
    if (raw?.osm_id == null) return null;
    if (EVENT_CAMP_REVIEWED.has(`osm:${raw.osm_type}:${raw.osm_id}|${name}`)) return 'reviewed_event_camp';
    const ends = lastDay(raw.end_date), read = /^\d{4}-\d{2}-\d{2}/.exec(String(raw.source_retrieved_at || ''))?.[0];
    if (!ends) return null;
    if (read && ends < read) return 'temporary_place_ended';
    return ['tents', 'caravans', 'cabins'].every(k => String(raw[k]).toLowerCase() === 'no') ? 'temporary_place_no_camping' : null;
  }
  // BLM recreation areas that are not places to camp (2.74.1, issue #297, owner decision 2026-12-30). BLM's camping layer
  // holds scenic roads and day-use areas too. A byway stays only when BLM's own text says camping is along the road
  // itself. The review follows BLM's record id, so a renamed road keeps its warning and unknown fee (2.74.3, Codex
  // review 2026-12-31). A byway that is not on the reviewed list is left out until it is reviewed.
  const BLM_BYWAY = /\bback[\s\p{Pd}]*country[\s\p{Pd}]+by[\s\p{Pd}]*way\b/iu;
  const BLM_BYWAY_CAMPING = new Set([
    'blm-area:624', // Big Sheep Creek Back Country Byway
    'blm-area:15183', // Bradshaw Trail Back Country Byway
    'blm-area:16856', // Black Hills Back Country Byway
    'blm-area:10390884', // Parker Dam Road Back Country Byway
    'blm-area:621' // Route 66 Oatman Road Back Country Byway
  ]);
  // BLM's description prohibits camping here, though its stay limit field is blank: South Fork Walla Walla River ACEC.
  const BLM_NO_CAMPING = new Set(['blm-area:15155']);
  // Forest Service records filed under camping whose own text says the site is for day use or bars overnight stays (2.76.1).
  // Reviewed by record id. Most "no camping" wording in this feed is about one trail or parking lot, so text alone decides nothing.
  const USFS_NO_CAMPING = new Set([
    'usfs:5780', // Harrington Fork Picnic Area, ID
    'usfs:5990', // Big Hole, ID
    'usfs:11303', // Elam Creek Picnic Area, CA
    'usfs:12130', // Bowery Creek Group Rec Site, UT
    'usfs:44713', // Scott Reservoir, AZ
    'usfs:55000', // Kinnikinick Lake Picnic Area, AZ
    'usfs:65312', // Galena Creek Visitor Center, NV
    'usfs:66083', // Triangle Pond, MT
    'usfs:84207' // Wolf Junction (GTT Stop 7), MO
  ]);
  const BLM_DAY_USE = /^day[ -]use(?: only)?\.?$/i;
  const blmAreaId = raw => {const id = String(raw?.id || ''); return /^blm-area:/.test(id) ? id : null;};
  const scenicRoad = (raw, name) => {const id = blmAreaId(raw); return !!id && (BLM_BYWAY_CAMPING.has(id) || BLM_BYWAY.test(name));};
  function notCampingArea(raw, name) {
    if (USFS_NO_CAMPING.has(String(raw?.id || ''))) return 'usfs_day_use_only';
    const id = blmAreaId(raw);
    if (!id) return null;
    if (BLM_DAY_USE.test(String(raw.stay_limit || '').trim())) return 'blm_day_use_only';
    if (BLM_NO_CAMPING.has(id)) return 'blm_camping_prohibited';
    return scenicRoad(raw, name) && !BLM_BYWAY_CAMPING.has(id) ? 'blm_scenic_road' : null;
  }
  function classifyCampingRecord(raw, name, {osm = false, ridb = false, overnightSites = 0} = {}) {
    const access = String(raw.access || '').trim().toLowerCase();
    const accessInfo = {
      yes: ['allowed', 'Access allowed (source reported)'],
      public: ['allowed', 'Public access (source reported)'],
      permissive: ['permissive', 'Permissive access; permission may change'],
      customers: ['customers', 'Customers only; confirm booking and fees'],
      permit: ['permit', 'Permit required (source reported)'],
      destination: ['destination', 'Destination access only (source reported)'],
      private: ['private', 'Private access; not a public campsite'],
      no: ['prohibited', 'Public access prohibited (source reported)'],
      military: ['military', 'Military access only (source reported)']
    };
    const [access_status, access_label] = accessInfo[access] || ['unknown', access ? `Access reported: ${access}` : 'Access not verified'];
    const agencyCamping = typeof raw.camping_activity === 'string' && /camp/i.test(raw.camping_activity);
    const explicitlyCamping = agencyCamping || /^(camp_site|caravan_site)$/.test(String(raw.tourism || '').toLowerCase());
    const intro = String(raw.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().replace(/^overview\s*/i, '').split(/(?<=[.!?])\s+/)[0].slice(0, 600);
    const campingIntro = /\b(?:campgrounds?|campsites?|(?:tent|rv|recreational vehicle)\s+camping|camping\s+(?:area|site|facility|grounds))\b/i.test(intro);
    const campingName = /\b(?:campgrounds?|campsites?|camping|(?:rv|recreational vehicle|trailer)\s+(?:parks?|sites?|camp)|(?:group|horse|equestrian|primitive|tent|backcountry)\s+camp(?:s|\s+sites?)?)\b/i.test(name);
    // A Recreation.gov record's own facility type (derived from FacilityTypeDescription at import) counts
    // only when the same facility also lists its own overnight campsite records (ridb-sites.json).
    const ownRIDB = /^recreation\.gov$/i.test(raw.source || '');
    const ownType = ownRIDB ? (raw._kt_normalized ? raw.ridb_facility_type : raw.type) : null;
    const ridbOvernight = ridb && raw.facility_id != null && ['established', 'dispersed', 'backcountry'].includes(ownType) && Number.isInteger(overnightSites) && overnightSites > 0;
    const accommodation = (ridbOvernight || (agencyCamping && raw.facility_id != null && overnightSites > 0)) && !campingName && !campingIntro && !/\bscreen\s+cabins?\b/i.test(name) && ACCOMMODATION_NAME.test(name) ? name.match(ACCOMMODATION_NAME)[0].toLowerCase() : null;
    let exclusion_reason = null;
    const temporary = temporaryPlace(raw, name), notCamping = notCampingArea(raw, name);
    if (['private', 'no', 'military'].includes(access)) exclusion_reason = `access_${access}`;
    else if (temporary) exclusion_reason = temporary;
    else if (notCamping) exclusion_reason = notCamping;
    else if (/^(yes|true|1)$/i.test(String(raw.disused || raw.abandoned || '')) || raw['disused:tourism'] || raw['abandoned:tourism'] || String(raw.camping).toLowerCase() === 'no' || /\b(?:camping (?:is )?(?:not (?:allowed|permitted)|prohibited)|no overnight camping)\b/i.test(intro)) exclusion_reason = 'camping_not_operating_or_prohibited';
    // An explicit campsite tag is stronger evidence than a facility's ambiguous name.
    // Do not infer public access from private ownership, a business name, or a fee.
    else if (!explicitlyCamping && !campingName && !ridbOvernight) {
      if (/\b(?:ranger\s+(?:district|station)|(?:naval|air\s*force|military)\s+(?:air\s+)?(?:base|station)|(?:district|administrative|forest|ranger|supervisor(?:s)?)\s+office|visitor\s+(?:center|centre)|information\s+(?:center|centre)|contact\s+station|headquarters)\b/i.test(name)) exclusion_reason = 'administrative_facility';
      else if (/\b(?:day[ -]?use|picnic|pavilions?|shelters?|boat\s+(?:launch|ramp)|launch\s+ramp)\b/i.test(name)) exclusion_reason = 'day_use_facility';
      else if (/\b(?:cabins?|lodges?|lookouts?|guard\s+stations?|hotels?|motels?|chalets?|yurts?|huts?)\b/i.test(name)) exclusion_reason = 'lodging_or_lookout';
    }
    return {
      access: access || null, access_status, access_label, exclusion_reason,
      camping_evidence: agencyCamping ? 'agency_camping_activity' : explicitlyCamping ? 'osm_campsite_tag' : campingName ? 'camping_facility_name' : campingIntro ? 'source_intro_camping' : ridbOvernight ? 'ridb_facility_type_overnight_sites' : ridb ? 'ridb_activity_listing' : 'source_listing',
      camping_classification: explicitlyCamping || campingName || campingIntro || ridbOvernight ? 'campsite' : 'unverified_camping_record',
      ...(accommodation ? {kt_accommodation:accommodation} : {}),
      ...(campingName ? {camping_name_text:name} : campingIntro ? {camping_intro_text:intro.slice(0, 300)} : {})
    };
  }
  // Keep full, attributable source wording when records are reconciled.
  function evidenceURL(value) {
    try {const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null;}catch{return null;}
  }
  function evidenceDate(value) {
    if(typeof value==='number'&&Number.isFinite(value)&&value>0&&value<4102444800000)return new Date(value).toISOString();
    return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}(?:T[^\s]+)?$/.test(value)&&Number.isFinite(Date.parse(value))?value:null;
  }
  function mergeFeeEvidence(...lists) {
    const records=new Map();
    for(const list of lists)for(const raw of Array.isArray(list)?list:[]){
      if(!raw||typeof raw.source!=='string'||!raw.source.trim()||typeof raw.text!=='string'||!raw.text.trim()||raw.text.length>65536)continue;
      const clean=(value,max)=>typeof value==='string'?value.slice(0,max):null;
      const r={source:clean(raw.source,160),source_field:clean(raw.source_field,160),source_record_id:clean(raw.source_record_id,240),source_url:evidenceURL(raw.source_url),query_url:evidenceURL(raw.query_url),retrieved_at:evidenceDate(raw.retrieved_at),source_updated_at:evidenceDate(raw.source_updated_at),text:raw.text,sha256:typeof raw.sha256==='string'&&/^[a-f0-9]{64}$/i.test(raw.sha256)?raw.sha256.toLowerCase():null};
      if(raw.classification_use==='not_used')r.classification_use='not_used';
      if(typeof raw.classification_text==='string'&&raw.classification_text.length<=65536)r.classification_text=raw.classification_text;
      if(typeof raw.qualification_text==='string'&&raw.qualification_text.length<=65536)r.qualification_text=raw.qualification_text;
      const key=JSON.stringify([r.source,r.source_field,r.source_record_id,r.text]),old=records.get(key);
      if(!old||Date.parse(r.retrieved_at)>Date.parse(old.retrieved_at)||(!old.retrieved_at&&r.retrieved_at))records.set(key,r);
    }
    return [...records.values()].sort((a,b)=>(Date.parse(b.retrieved_at)||0)-(Date.parse(a.retrieved_at)||0)).slice(0,24);
  }
  // Amenity ownership (R8, 2.31.0). The same key set guards snapshot merging in scripts/merge_campsite_data.js.
  const OSM_ELEMENT = /^osm:(?:node|way|relation|unknown):/;
  const OSM_AMENITY_TAG = /^(?:toilets?|drinking_water|water|water_point|water_tap|water_hookup|water_supply|water_source|hot_water|shower|showers|sanitary_dump_station|waste|waste_disposal|waste_basket|bin|power|power_supply|socket|electric_hookup|electricity|sewer|sewer_hookup|hookups?|internet_access|wifi|washing_machine|dryer|laundry|laundry_service|kitchen|bbq|grill|fireplace|firepit|fire_pit|fire|openfire|campfire|firewood|wood_available|picnic_table|picnic_site|shelter|swimming_pool|sauna|playground|amenity(?:_[0-9]+)?|camp_site:fire|camp_site:water|check_date)(?::|$)/;
  const OSM_AMENITY_FIELDS = {toilet:['toilets'], water:['drinking_water'], dump:['sanitary_dump_station'], fire_ring:['fireplace'], picnic_table:['picnic_table'], shower:['shower']};
  const MAX_AMENITY_MEMBERS = 128;
  // Attributed observations from merged member elements: element id, source, dates and the element's own tags.
  function amenityMembers(previous, memberEvidence, ownId) {
    const records = new Map(), list = v => Array.isArray(v) ? v : [];
    const add = r => {
      if (!r || typeof r.source_record_id !== 'string' || r.source_record_id === ownId || r.source_record_id.length > 240 || !r.fields || typeof r.fields !== 'object') return;
      const fields = {};
      for (const key of Object.keys(r.fields).sort()) if ((OSM_AMENITY_TAG.test(key) || key === 'amenities') && r.fields[key] != null && r.fields[key] !== '') fields[key] = String(r.fields[key]).slice(0, 200);
      if (!Object.keys(fields).length || records.has(r.source_record_id)) return;
      records.set(r.source_record_id, {source_record_id:r.source_record_id, source:typeof r.source === 'string' ? r.source.slice(0, 160) : null, source_url:evidenceURL(r.source_url), retrieved_at:evidenceDate(r.retrieved_at), source_updated_at:evidenceDate(r.source_updated_at), observed_at:evidenceDate(fields.check_date) ? fields.check_date : null, fields});
    };
    list(previous).forEach(add);
    for (const e of list(memberEvidence)) if (e && OSM_ELEMENT.test(e.source_record_id || '')) add(e);
    return [...records.values()].sort((a, b) => a.source_record_id < b.source_record_id ? -1 : a.source_record_id > b.source_record_id ? 1 : 0).slice(0, MAX_AMENITY_MEMBERS);
  }
  // Rig suitability ownership (2.34.0). The same key set guards snapshot merging in scripts/merge_campsite_data.js.
  // tents, caravans and motorhome are read only from the listing's own OSM element. Other elements' rig tags,
  // and other records' rig lists, are kept as attributed member evidence and never used.
  const OSM_RIG_TAG = /^(?:tents|caravans|motorhome|capacity|backcountry|group_only|static_caravans|horse|maxlength|maxtents)(?::|$)/;
  const RIG_CATEGORIES = {tent:'tents', trailer:'caravans', rv:'motorhome'};
  function rigMembers(previous, memberEvidence, ownId) {
    const records = new Map(), list = v => Array.isArray(v) ? v : [];
    const add = r => {
      if (!r || typeof r.source_record_id !== 'string' || r.source_record_id === ownId || r.source_record_id.length > 240 || !r.fields || typeof r.fields !== 'object') return;
      const fields = {};
      for (const key of Object.keys(r.fields).sort()) if ((OSM_RIG_TAG.test(key) || key === 'rig_friendly') && r.fields[key] != null && r.fields[key] !== '') fields[key] = String(r.fields[key]).slice(0, 200);
      if (!Object.keys(fields).length || records.has(r.source_record_id)) return;
      records.set(r.source_record_id, {source_record_id:r.source_record_id, source:typeof r.source === 'string' ? r.source.slice(0, 160) : null, source_url:evidenceURL(r.source_url), retrieved_at:evidenceDate(r.retrieved_at), source_updated_at:evidenceDate(r.source_updated_at), fields});
    };
    list(previous).forEach(add);
    for (const e of list(memberEvidence)) if (e && OSM_ELEMENT.test(e.source_record_id || '')) add(e);
    return [...records.values()].sort((a, b) => a.source_record_id < b.source_record_id ? -1 : a.source_record_id > b.source_record_id ? 1 : 0).slice(0, MAX_AMENITY_MEMBERS);
  }
  // A merged record's own rig observation, kept as member evidence on the retained listing.
  function ownRigObservation(q) {
    if (q.osm_rig_tags) return {source_record_id:q.id, source:'OpenStreetMap contributors', source_url:q.source_url, retrieved_at:q.source_retrieved_at, fields:q.osm_rig_tags};
    if (q.rig_record && q.rig_friendly?.length) return {source_record_id:q.id, source:q.rig_record.source, retrieved_at:q.rig_record.retrieved_at, fields:{rig_friendly:q.rig_friendly.join(';')}};
    return null;
  }
  // Rig evidence for one listing: its own OSM element, its own record's list and, as a check only, its own
  // Recreation.gov campsite records. Recreation.gov never adds a category. It can only contradict an own tag.
  function rigEvidence(p) {
    const categories = Object.fromEntries(Object.keys(RIG_CATEGORIES).map(c => [c, {positive:[], negative:[], other:[], conflict:[], status:'unknown'}]));
    const members = Array.isArray(p?.rig_members) ? p.rig_members : [];
    if (!p) return {state:'no_source', categories, members};
    const own = p.osm_rig_tags && OSM_ELEMENT.test(p.id) ? p.osm_rig_tags : null;
    const fromTags = !!p.osm_rig_tags || Object.hasOwn(p, 'rig_record');
    let any = false;
    if (own) for (const [c, key] of Object.entries(RIG_CATEGORIES)) {
      if (own[key] == null) continue;
      any = true;
      const v = String(own[key]).trim().toLowerCase(), ref = {source:'osm', record:p.id, key, value:String(own[key]), retrieved:evidenceDate(p.source_retrieved_at)};
      categories[c][v === 'yes' ? 'positive' : v === 'no' ? 'negative' : 'other'].push(ref);
    }
    const listed = Array.isArray(p.rig_friendly) ? p.rig_friendly : [];
    if (p.rig_record) for (const c of listed) if (categories[c]) {any = true; categories[c].positive.push({source:'record', label:p.rig_record.source, record:p.id, retrieved:p.rig_record.retrieved_at || null});}
    // An index row carries only its published categories (no evidence fields). They stand as given.
    if (!fromTags) for (const c of listed) if (categories[c] && !categories[c].positive.length) {any = true; categories[c].positive.push({source:'index', record:p.id});}
    // Recreation.gov campsite records with RV-type equipment counts. Zero RV-type sites of a non-zero total
    // contradicts an own trailer or motorhome yes. It is shown as a conflict and neither value is picked.
    const check = p.facility_id != null ? {fid:String(p.facility_id), t:p.site_count, r:p.rv_sites} : p.ridb_rig_check;
    const total = Number.isInteger(check?.t) ? check.t : 0, rv = Number.isInteger(check?.r) ? check.r : 0;
    if (own && total > 0) for (const c of ['trailer', 'rv']) {
      if (categories[c].positive.some(r => r.source === 'osm') && rv === 0) categories[c].conflict.push({source:'ridb', record:'ridb:' + check.fid, count:rv, total});
    }
    for (const x of Object.values(categories)) {
      x.status = x.conflict.length || (x.positive.length && x.negative.length) ? 'conflict' : x.positive.length ? 'present' : x.negative.length ? 'absent' : x.other.length ? 'unrecognized' : 'unknown';
    }
    return {state:any ? 'evidence' : 'no_source', categories, members};
  }
  // Rig categories a listing matches in filters: present evidence only. A conflict never matches.
  function rigFilterSet(p) {
    const e = rigEvidence(p);
    return Object.keys(RIG_CATEGORIES).filter(c => e.categories[c].status === 'present');
  }
  const rigMatches = (p, category) => rigFilterSet(p).includes(category);
  // Plain-text rig line, as the popup states it. Used by the published fixture.
  function rigLine(p) {
    const e = rigEvidence(p), labels = {tent:'Tents', trailer:'Trailers and caravans', rv:'RV'}, status = {present:'reported', absent:'source says no', conflict:'sources disagree', unrecognized:'value not recognized'};
    return Object.keys(RIG_CATEGORIES).filter(c => e.categories[c].status !== 'unknown').map(c => labels[c] + ': ' + status[e.categories[c].status]).join('; ');
  }
  // A merged record's own amenity observation, kept as member evidence on the retained listing.
  function ownAmenityObservation(q) {
    if (q.osm_amenity_tags) return {source_record_id:q.id, source:'OpenStreetMap contributors', source_url:q.source_url, retrieved_at:q.source_retrieved_at, fields:q.osm_amenity_tags};
    if (q.amenity_record && q.amenities?.length) return {source_record_id:q.id, source:q.amenity_record.source, retrieved_at:q.amenity_record.retrieved_at, fields:{amenities:q.amenities.join(';')}};
    return null;
  }
  function normalizeFeature(feature, options = {}) {
    const ll = getLatLng(feature);
    if (!ll) return null;
    const given = feature.properties || {};
    // Classification ownership (tourism-type-admission candidate). tourism=* classifies only the OSM element that
    // carries it. A record without its own osm_id holds it only because a snapshot merge copied it from an
    // absorbed element (older snapshots, cached offline copies). It is ignored here, at index and browser level.
    const raw = given.tourism != null && given.osm_id == null ? (({tourism, ...rest}) => rest)(given) : given;
    // Wording copied from a different record in a snapshot merge never classifies this one.
    const borrowedWording = typeof raw.description_source_record_id === 'string' && raw.description_source_record_id !== raw.id;
    const name = String(raw.name || raw.Name || raw.title || raw.site_name || raw.location_name || '').trim();
    if (isPlaceholder(name)) return null;
    const sources = [...new Set([...(Array.isArray(raw.sources) ? raw.sources : []), raw.source, raw.provider].filter(Boolean).map(String))];
    const ridb = raw.facility_id != null || sources.some(s => /recreation\.gov|\bridb\b/i.test(s));
    const osm = raw.osm_id != null || raw.tourism === 'camp_site' || raw.tourism === 'caravan_site';
    // Own overnight campsite records (ridb-sites.json). An in-memory re-normalization reuses the attached count.
    // Both Recreation.gov sidecars count the facility's own TypeOfUse=Overnight campsite records.
    const fid = raw.facility_id != null ? String(raw.facility_id) : null;
    const overnightSites = ridb && fid ? Math.max(options.siteDetails?.[fid]?.t || 0, options.amenityDetails?.facilities?.[fid]?.sites || 0, raw._kt_normalized && Number.isInteger(raw.ridb_overnight_sites) ? raw.ridb_overnight_sites : 0) : 0;
    const classification = classifyCampingRecord(borrowedWording ? {...raw, description:''} : raw, name, {osm, ridb, overnightSites});
    if (raw.source === 'recreation.gov' && raw.id === 'ridb:' + fid && !classification.exclusion_reason) {
      if (REVIEWED_CAMPING.has(raw.id) && REVIEWED_RECORDS.has(raw.id+'|'+name+'|'+raw.source_retrieved_at)) {
        classification.camping_classification = 'campsite';
        classification.camping_evidence = 'reviewed_own_facility_record';
        classification.camping_evidence_record_id = raw.id;
      } else if (PENDING_ADMISSION.has(raw.id) || REVIEWED_CAMPING.has(raw.id)) {
        classification.camping_classification = 'published_pending_review';
        classification.camping_evidence = 'previously_published_pending_adjudication';
      } else if (PENDING_WITHDRAWAL_REVIEW.has(raw.id) && classification.camping_classification !== 'campsite') {
        classification.camping_classification = 'published_pending_review';
        classification.camping_evidence = 'proposed_withdrawal_pending_review';
      }
    }
    // A held inherited restriction blocks admission until identity review. It
    // is not a statement about the kept element's own public-access tags.
    if (classification.exclusion_reason || (raw.access_hold && /^(private|no|military)$/.test(raw.access_hold.value))) return null;
    const legacyRIDB = ridb && !(Number(raw.schema_version) >= 3) && !raw._kt_normalized;
    // Snapshot membership is a loading hint, not evidence of a site's state.
    const p = {...raw, ...classification, name, sources, state: raw.state || raw['addr:state'] || null};
    const group = groupCamp(raw);
    if (group) p.group_camp = group; else delete p.group_camp;
    // Kept so re-normalization (index dedupe, browser state merges) reaches the same classification.
    if (overnightSites > 0) p.ridb_overnight_sites = overnightSites; else delete p.ridb_overnight_sites;
    // The Recreation.gov record's own import type, kept apart from the listing type shown.
    if (ridb && raw.facility_id != null) p.ridb_facility_type = /^recreation\.gov$/i.test(raw.source || '') ? (raw._kt_normalized ? raw.ridb_facility_type : raw.type) : null;
    p.legacy_ids = [...new Set([...(Array.isArray(raw.legacy_ids) ? raw.legacy_ids : []), raw.id].filter(v => v != null && v !== '').map(String))];
    const coordKey = `${ll.lon.toFixed(6)},${ll.lat.toFixed(6)}`;
    if (ridb && raw.facility_id != null) p.id = `ridb:${raw.facility_id}`;
    else if (osm && raw.osm_id != null) {
      const elementType = raw.osm_type || (['node', 'way', 'relation'].includes(raw.type) ? raw.type : 'unknown');
      p.id = `osm:${elementType}:${raw.osm_id}${elementType === 'unknown' ? ':' + coordKey : ''}`;
    } else p.id = raw.id != null && raw.id !== '' ? String(raw.id) : `site:${normalizeName(name)}:${coordKey}`;
    // Corrections attach only to this exact retained ID, name and coordinates.
    // They cannot change identity, fees, access or campsite classification.
    const correction=recordOverrides.records[p.id];
    if(correction&&correction.coordinate_key===coordKey&&normalizeName(correction.name)===normalizeName(name)){
      const stateApplied=!p.state&&!!correction.state;
      if(stateApplied)p.state=correction.state;
      p.record_override={...correction,state_applied:stateApplied||!!raw.record_override?.state_applied};
    }else delete p.record_override;
    p.fee_evidence_records=mergeFeeEvidence(raw.fee_evidence_records);
    const ownOsmFee = osm && !ridb && !raw._kt_normalized;
    if(ownOsmFee && raw.fee != null){
      const kind=raw.osm_type||(['node','way','relation'].includes(raw.type)?raw.type:null),id=String(raw.osm_id??'');
      const tagText='fee='+String(raw.fee)+(raw['fee:conditional']?'; fee:conditional='+String(raw['fee:conditional']):'');
      p.fee_evidence_records=mergeFeeEvidence(p.fee_evidence_records,[{source:'OpenStreetMap contributors',source_field:'fee'+(raw['fee:conditional']?' / fee:conditional':''),source_record_id:id?'osm:'+(kind||'unknown')+':'+id:null,source_url:kind&&/^\d+$/.test(id)?'https://www.openstreetmap.org/'+kind+'/'+id:null,retrieved_at:raw.fee_checked||raw.source_retrieved_at||null,source_updated_at:raw.osm_timestamp||null,text:tagText}]);
    }
    for (const e of Array.isArray(raw.member_evidence) ? raw.member_evidence : []) {
      if (!e || typeof e.source_record_id !== 'string' || !/^osm:(node|way|relation|unknown):/.test(e.source_record_id) || !e.fields || typeof e.fields !== 'object') continue;
      const text = Object.keys(e.fields).filter(k => /(^|:)(fee|charge)(:|$)/.test(k) || /^access(:|$)/.test(k)).sort().map(k => k + '=' + String(e.fields[k]).slice(0, 2048)).join('; ');
      if (text) p.fee_evidence_records = mergeFeeEvidence(p.fee_evidence_records, [{source:'OpenStreetMap contributors', source_field:'member element tags', classification_use:'not_used', source_record_id:e.source_record_id, source_url:e.source_url, retrieved_at:e.retrieved_at, source_updated_at:e.source_updated_at, text, qualification_text:'Recorded on a merged member element. Not used to classify this record.'}]);
    }
    if (legacyRIDB) p.legacy_inferred = {cost:raw.cost, amenities:raw.amenities, rig_friendly:raw.rig_friendly, road_difficulty:raw.road_difficulty};
    const feeEvidence = raw._kt_normalized || Number(raw.schema_version) >= 3 || !!raw.field_provenance?.cost;
    p.cost = feeEvidence && !legacyRIDB && validNumber(raw.cost) && raw.cost >= 0 ? raw.cost : null;
    p.fee_status = feeEvidence && !legacyRIDB && ['free', 'paid', 'conditional', 'unknown'].includes(raw.fee_status) ? raw.fee_status : 'unknown';
    if (feeEvidence && !legacyRIDB && p.cost !== null && p.fee_status !== 'conditional') p.fee_status = p.cost === 0 ? 'free' : 'paid';
    if (ownOsmFee && /^(no|0|false)$/i.test(String(raw.fee)) && /(?:^|;)\s*(?:yes|true)\s*@/i.test(String(raw['fee:conditional'] || ''))) {p.fee_status = 'conditional'; p.cost = null; p.fee_text = `OSM fee=no; fee:conditional=${String(raw['fee:conditional']).slice(0, 200)}`; p.fee_source = 'OpenStreetMap contributors';}
    else if (ownOsmFee && /^(no|0|false)$/i.test(String(raw.fee))) {p.fee_status = 'free'; p.cost = 0; p.fee_text = p.fee_text || 'OSM tag fee=no'; p.fee_source = p.fee_source || 'OpenStreetMap contributors (community reported)';}
    else if (ownOsmFee && /^(yes|true)$/i.test(String(raw.fee))) {p.fee_status = 'paid'; if (p.cost === 0) p.cost = null;}
    if (ownOsmFee && p.fee_status !== 'unknown') {
      p.fee_source = p.fee_source || 'OpenStreetMap contributors';
      p.fee_source_record_id = p.id;
    } else if (!raw._kt_normalized && p.fee_status !== 'unknown') {
      p.fee_source_record_id = raw.fee_source_record_id || p.id;
      p.fee_source = raw.fee_source || (ridb ? 'Recreation.gov' : sources[0] || p.id.split(':')[0]);
    }
    if (p.access_status !== 'unknown') p.access_source_record_id = raw.access_source_record_id || p.id;
    // State loading normalizes merged records again. A retained source tag cannot
    // resolve an existing disagreement with another source.
    if (p.fee_conflict) {p.fee_status = 'unknown'; p.cost = null; p.fee_text = null;}
    // BLM's fee wording for a byway is about driving the road, not camping. It stays in the fee evidence records only.
    if (scenicRoad(raw, name)) {p.scenic_road = true; p.fee_status = 'unknown'; p.cost = null; p.fee_text = null;}
    else delete p.scenic_road;
    // The Campground default needs the record's own campsite tag (osm is now own-tag only, see raw above).
    p.type = ['established', 'dispersed', 'parking', 'backcountry', 'other', 'lodging'].includes(raw.type) ? raw.type : (osm ? 'established' : 'other');
    if (ridb && !osm && p.camping_classification === 'unverified_camping_record') p.type = 'other';
    // Reservable accommodation keeps its own kind. A fire lookout or cabin is never shown as a campground.
    if (classification.kt_accommodation) p.type = 'lodging';
    else delete p.kt_accommodation;
    // Names and descriptions set a type only through the owner-reviewed, evidence-bound labels below. A description
    // or name can support existing admission, but never upgrades the type of an unreviewed facility.
    p.type_evidence = null;
    if (ridb && raw.facility_id != null && ['established', 'dispersed', 'backcountry'].includes(p.ridb_facility_type)) {
      p.type_evidence = {kind:'structured_classification', source:'Recreation.gov', source_record_id:p.id, field:'FacilityTypeDescription (mapped at import)', value:p.ridb_facility_type, retrieved_at:evidenceDate(raw.source_retrieved_at)};
    }
    if (classification.kt_accommodation) {
      const agency = raw.source === 'Bureau of Land Management';
      p.type_evidence = {kind:'lodging_name_with_overnight_records',source:agency?raw.source:'Recreation.gov',
        source_record_id:agency?'blm-facility:'+fid:p.id,field:agency?'name':'FacilityName',value:name,
        overnight_facility_id:fid,overnight_sites:overnightSites,retrieved_at:evidenceDate(raw.source_retrieved_at)};
    } else if (raw.source === 'Bureau of Land Management' && raw.camping_activity && fid) {
      p.type_evidence = {kind:'agency_layer_membership',source:raw.source,source_record_id:'blm-facility:'+fid,
        field:'BLM layer 8 camping_activity',value:raw.camping_activity,retrieved_at:null};
    }
    // A BLM primitive campsite point is dispersed only on its own complete FET_SUBTYPE text. Any other text is not a type.
    if (ownPointIdentity(raw)) {
      const subtype = raw.type_evidence?.field === 'FET_SUBTYPE' ? raw.type_evidence.value : null;
      if (raw.source === 'Bureau of Land Management' && BLM_PRIMITIVE_SUBTYPE.test(subtype || '') && raw.fee_text === subtype) {
        p.type = 'dispersed';
        p.type_evidence = {kind:'structured_classification', source:raw.source, source_record_id:p.id, field:'FET_SUBTYPE', value:subtype, retrieved_at:evidenceDate(raw.fee_checked)};
      } else p.type = 'other';
      const wording = ownAccessWording(raw, evidenceDate(raw.fee_checked));
      if (wording) p.access_restriction = wording; else delete p.access_restriction;
    } else delete p.access_restriction;
    // Existing admission and own confirmed overnight camping do not determine the campsite type.
    const held = HELD_PUBLISHED_LABELS.get(p.id), novemberReview = NOVEMBER_REVIEWED_LABELS.get(p.id);
    const reviewed = raw.source === 'recreation.gov' && raw.id === p.id ? (novemberReview || OWNER_REVIEWED_LABELS.get(p.id)) : null;
    if (reviewed) {
      const ownText = reviewed.field === 'FacilityName' ? name : (borrowedWording ? '' : String(raw.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' '));
      const supported = reviewed.field === 'FacilityName' ? ownText === reviewed.quote : ownText.includes(reviewed.quote);
      const binding = {source:'Recreation.gov', source_record_id:p.id, field:reviewed.field, quote:reviewed.quote, retrieved_at:evidenceDate(raw.source_retrieved_at), ledger:novemberReview?'docs/tourism/decision-ledger-2026-11-15.json':'docs/tourism/decision-ledger-2026-11-01.json'};
      if (supported) {
        // The November 15 owner approval accepts these exact own-record camping classifications.
        // This cannot bypass own negative/access gates above or the external historical reservation filter.
        if(novemberReview){p.camping_classification='campsite';p.camping_evidence='reviewed_own_facility_record';p.camping_evidence_record_id=p.id;}
        p.type = reviewed.label;
        p.type_evidence = {kind:'owner_reviewed_own_record', value:reviewed.label, decision:novemberReview?'owner 2026-11-15':'owner 2026-11-01', ...binding};
      } else {
        // The reviewed wording changed or is gone: the listing returns to pending review, shown as Other.
        p.type = 'other';
        delete p.kt_accommodation;
        p.camping_classification = 'published_pending_review';
        p.camping_evidence = 'owner_review_evidence_changed';
        p.type_evidence = {kind:'owner_review_evidence_changed', reviewed_label:reviewed.label, review:'pending', ...binding};
      }
    } else if (held && !classification.kt_accommodation) {
      p.type = held;
      p.type_evidence = {kind:'held_published_label', value:held, published_on:'f84a5b4b', decision:PENDING_WITHDRAWAL_REVIEW.has(p.id)||['ridb:243702','ridb:249902'].includes(p.id)?'owner 2026-11-01: keep the published label pending review':'review hold: preserve the published label; no new owner decision', review:'pending'};
    } else if (['reviewed_own_facility_record','previously_published_pending_adjudication','proposed_withdrawal_pending_review'].includes(p.camping_evidence)) {
      p.type = 'other';
      p.type_evidence = null;
    }
    const closure = raw.source === 'recreation.gov' ? REVIEWED_CLOSURES.get(raw.id) : null;
    if (closure && raw.id === 'ridb:' + fid) {
      const currentSupport = !borrowedWording && String(raw.description || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').includes(closure.excerpt);
      p.own_closure_notice = {status:closure.status, notice_date:closure.notice_date, excerpt:closure.excerpt,
        source_record_id:raw.id, reviewed_retrieved_at:closure.retrieved_at,
        retrieved_at:currentSupport?evidenceDate(raw.source_retrieved_at):closure.retrieved_at,
        current_record_retrieved_at:evidenceDate(raw.source_retrieved_at), current_record_supports_notice:currentSupport};
    } else if (raw.source === 'recreation.gov') delete p.own_closure_notice;
    delete p.camping_name_text; delete p.camping_intro_text;
    const aliases = {toilets:'toilet', restrooms:'toilet', drinking_water:'water', potable_water:'water', fire_rings:'fire_ring', picnic_tables:'picnic_table', sanitary_dump_station:'dump', waste_disposal:'dump'};
    // Amenity ownership (R8). Tags count only on the listing's own OSM element.
    // A host that merely inherited tourism=* from an absorbed element is not that element.
    const ownOsm = osm && OSM_ELEMENT.test(p.id) && raw.osm_id != null;
    p.amenity_negatives = raw._kt_normalized && Array.isArray(raw.amenity_negatives) ? [...new Set(raw.amenity_negatives.filter(a => typeof a === 'string'))] : [];
    p.amenities = !legacyRIDB && Array.isArray(raw.amenities) ? [...new Set(raw.amenities.filter(a => typeof a === 'string').map(a => aliases[a] || a))] : [];
    // A record's own amenity list, outside OSM tags, keeps its own source attribution.
    p.amenity_record = !ownOsm && !legacyRIDB && p.amenities.length ? {source:(raw._kt_normalized && raw.amenity_record?.source) || sources[0] || p.id.split(':')[0], source_record_id:p.id, retrieved_at:evidenceDate(raw.source_retrieved_at)} : null;
    p.osm_amenity_tags = null;
    // OSM tags retain explicit yes/no values. Missing tags are unknown.
    if (ownOsm) {
      const own = {};
      for (const key of Object.keys(raw).sort()) if (OSM_AMENITY_TAG.test(key) && raw[key] != null && raw[key] !== '') own[key] = String(raw[key]).slice(0, 200);
      if (Object.keys(own).length) p.osm_amenity_tags = own;
      for (const [amenity, names] of Object.entries(OSM_AMENITY_FIELDS)) {
        if (names.some(tag => String(raw[tag]).toLowerCase() === 'yes')) p.amenities.push(amenity);
        if (names.some(tag => String(raw[tag]).toLowerCase() === 'no')) {p.amenity_negatives.push(amenity);p.amenities = p.amenities.filter(a => a !== amenity);}
      }
      p.amenities = [...new Set(p.amenities)];
      p.amenity_negatives = [...new Set(p.amenity_negatives)];
    } else if (!p.amenity_record) {p.amenities = []; p.amenity_negatives = [];}
    // Observations from other merged elements stay attributed to those elements and are never used here.
    p.amenity_members = amenityMembers(raw._kt_normalized ? raw.amenity_members : null, raw.member_evidence, p.id);
    // Rig ownership (2.34.0). tents, caravans and motorhome count only on the listing's own OSM element.
    // A host that inherited tourism=* or a rig tag from an absorbed element is not that element.
    p.osm_rig_tags = null;
    if (ownOsm) {
      const tags = {};
      for (const key of Object.keys(raw).sort()) if (Object.values(RIG_CATEGORIES).includes(key) && raw[key] != null && raw[key] !== '') tags[key] = String(raw[key]).slice(0, 200);
      if (Object.keys(tags).length) p.osm_rig_tags = tags;
      p.rig_friendly = Object.entries(RIG_CATEGORIES).filter(([, key]) => String(raw[key]).toLowerCase() === 'yes').map(([c]) => c);
      p.rig_negatives = Object.entries(RIG_CATEGORIES).filter(([, key]) => String(raw[key]).toLowerCase() === 'no').map(([c]) => c);
      delete p.rig_record;
    } else {
      // A non-OSM record's own rig list (an agency record) keeps its own source attribution.
      p.rig_friendly = !legacyRIDB && Array.isArray(raw.rig_friendly) ? [...new Set(raw.rig_friendly.filter(v => typeof v === 'string').map(v => v === 'RV' ? 'rv' : v))] : [];
      p.rig_negatives = [];
      p.rig_record = p.rig_friendly.length ? {source:(raw._kt_normalized && raw.rig_record?.source) || sources[0] || p.id.split(':')[0], source_record_id:p.id, retrieved_at:evidenceDate(raw.source_retrieved_at)} : null;
    }
    p.rig_members = rigMembers(raw._kt_normalized ? raw.rig_members : null, raw.member_evidence, p.id);
    p.road_difficulty = !legacyRIDB && typeof raw.road_difficulty === 'string' ? raw.road_difficulty : null;
    p.rating = !legacyRIDB && validNumber(raw.rating) && raw.rating >= 0 && raw.rating <= 5 ? raw.rating : null;
    p.reviews_count = p.rating !== null && Number.isInteger(raw.reviews_count) && raw.reviews_count >= 0 ? raw.reviews_count : 0;
    if (ridb && raw.facility_id != null) p.source_url = `https://www.recreation.gov/camping/campgrounds/${encodeURIComponent(raw.facility_id)}`;
    else if (osm && raw.osm_id != null && /^(node|way|relation)$/.test(raw.osm_type || '')) p.source_url = `https://www.openstreetmap.org/${raw.osm_type}/${raw.osm_id}`;
    else p.source_url = raw.source_url || raw.website || raw.url || null;
    // Provenance debt (2.34.0): raw.website and raw.operator can be inherited from an absorbed element in a snapshot.
    // They are kept as-is pending an owner decision. Only a record without its own source link falls back to website.
    p.attributes_unverified = legacyRIDB || !!raw.attributes_unverified;
    // Only validated sidecar metadata survives normalization; source elevation tags are not equivalent.
    p.elevation = raw._kt_normalized ? elevationInfo({...feature,properties:raw}) : null;
    // A serialized normalization flag is not proof that evidence came from the sidecar.
    const amenityEvidence = trustedAmenityAttachments.has(raw.ridb_amenity_evidence) ? raw.ridb_amenity_evidence : null;
    delete p.ridb_amenity_evidence;
    if(amenityEvidence)attachRIDBAmenities({properties:p},amenityEvidence);
    // Forest Service site-record evidence is kept apart from the Recreation.gov amenity evidence above.
    const usfsEvidence = trustedUSFSAttachments.has(raw.usfs_site_evidence) ? raw.usfs_site_evidence : null;
    delete p.usfs_site_evidence;
    if(usfsEvidence)attachUSFSSiteAmenities({properties:p},usfsEvidence);
    p._kt_normalized = true;
    if (osm && !p.sources.includes('OpenStreetMap')) p.sources.push('OpenStreetMap');
    if (ridb && !p.sources.includes('Recreation.gov')) p.sources.push('Recreation.gov');
    return {...feature, type:'Feature', geometry:{type:'Point',coordinates:[ll.lon,ll.lat]}, properties:p};
  }
  function distanceMeters(a, b) {
    const rad = v => v * Math.PI / 180, dLat = rad(b.lat-a.lat), dLon = rad(b.lon-a.lon);
    const h = Math.sin(dLat/2)**2 + Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h)));
  }
  // 2.66.3 (WO-08 L1): one distance and one radius for identity work, shared by the link builder, the Tier 2
  // decisions and the declared-merge check at build time. Limits are compared to the millimetre. Rounding is for display only.
  const IDENTITY_EARTH_RADIUS_M = 6371008.8, IDENTITY_AUTOMATIC_MAX_METERS = 500;
  function identityMeters(a, b) {
    const r = Math.PI / 180, lng = p => p.lng !== undefined ? p.lng : p.lon;
    const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((lng(b) - lng(a)) * r / 2) ** 2;
    return 2 * IDENTITY_EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
  }
  const toMillimetre = d => Math.round(d * 1000) / 1000;
  const withinMeters = (d, limit) => typeof d === 'number' && Number.isFinite(d) && toMillimetre(d) <= limit;
  // A distance over a limit, written so it never reads as the limit itself: 500.2 m stays 500.2, 500.04 m reads 500.040.
  function overLimitText(d, limit, digits = 1) {
    const shown = digits === 0 ? String(Math.round(d)) : d.toFixed(digits);
    return Number(shown) > limit ? shown : toMillimetre(d).toFixed(3);
  }
  function mergeFeatures(primary, secondary) {
    const p=primary.properties, q=secondary.properties;
    const distinctOsm = /^osm:(?:node|way|relation|unknown):/.test(q.id) && p.id !== q.id;
    const feeDonor = q.fee_source_record_id || q.id, accessDonor = q.access_source_record_id || q.id;
    const blockedFee = /^osm:(?:node|way|relation|unknown):/.test(feeDonor) && p.id !== feeDonor;
    const blockedAccess = /^osm:(?:node|way|relation|unknown):/.test(accessDonor) && p.id !== accessDonor;
    // Keep tourism attributed to every separate element, including members of the absorbed row.
    const tourismMembers = [...(p.tourism_members || []),...(q.tourism_members || [])];
    for(const e of [...(p.member_evidence || []),...(q.member_evidence || [])]){
      if(e.fields?.tourism && e.source_record_id !== p.id)tourismMembers.push({source_record_id:e.source_record_id,source_url:e.source_url,retrieved_at:e.retrieved_at,tourism:e.fields.tourism});
    }
    if(distinctOsm && q.tourism)tourismMembers.push({source_record_id:q.id,source_url:q.source_url,retrieved_at:q.source_retrieved_at||null,tourism:q.tourism});
    if(tourismMembers.length)p.tourism_members=[...new Map(tourismMembers.map(e=>[e.source_record_id+'|'+e.tourism,e])).values()];
    if (distinctOsm) {
      // Retain the secondary report for review without granting its fee/access
      // to the canonical element merely because names and coordinates matched.
      const records = new Map();
      const list = value => Array.isArray(value) ? value : [];
      for (const r of [...list(p.unverified_osm_matches), ...list(q.unverified_osm_matches), {source_record_id:q.id, fee_status:q.fee_status, cost:q.cost, access:q.access, access_status:q.access_status}]) records.set(JSON.stringify(r),r);
      p.unverified_osm_matches = [...records.values()].slice(0,128);
    }
    if (p.state == null && p.id === q.id && q.state != null) p.state=q.state;
    if(p.forecastStates||q.forecastStates)p.forecastStates=[...new Set([...(p.forecastStates||[]),...(q.forecastStates||[])])];
    p.legacy_ids = [...new Set([...(p.legacy_ids || []), ...(q.legacy_ids || []), q.id])];
    p.sources = [...new Set([...(p.sources || []), ...(q.sources || [])])];
    p.fee_evidence_records=mergeFeeEvidence(p.fee_evidence_records, blockedFee ? (q.fee_evidence_records||[]).map(r=>({...r,classification_use:'not_used',qualification_text:r.qualification_text || 'Recorded on an unverified merged OSM element. Not used to classify this record.'})) : q.fee_evidence_records);
    if (!blockedAccess && p.access_status === 'unknown' && q.access_status !== 'unknown') {p.access=q.access;p.access_status=q.access_status;p.access_label=q.access_label;p.access_source_record_id=q.access_source_record_id||q.id;}
    // Camping classification moves only between exact identities: the same record, or the same Recreation.gov
    // facility id published by an agency (blm-facility:N for ridb:N). A name and distance match is candidate
    // matching only and never classifies or publishes another record. Type never moves with it.
    const exactIdentity = p.id === q.id || (p.facility_id != null && q.facility_id != null && String(p.facility_id) === String(q.facility_id));
    if (exactIdentity && p.camping_classification === 'unverified_camping_record' && q.camping_classification === 'campsite') {p.camping_classification=q.camping_classification;p.camping_evidence=q.camping_evidence;p.camping_evidence_record_id=(q.legacy_ids||[]).find(x=>x!==q.id&&!/^ridb:/.test(x))||q.id;
      // With camping confirmed through an exact identity, the listing shows its own Recreation.gov facility type.
      if(p.type==='other'&&['established','dispersed','backcountry'].includes(p.ridb_facility_type)){p.type=p.ridb_facility_type;p.type_evidence={kind:'structured_classification',source:'Recreation.gov',source_record_id:p.id,field:'FacilityTypeDescription (mapped at import)',value:p.ridb_facility_type,retrieved_at:p.type_evidence?.retrieved_at??null,confirmed_by:p.camping_evidence_record_id};}}
    // Preserve known facts, but do not hide conflicts between sources.
    if (p.fee_conflict || q.fee_conflict) {p.fee_conflict=true; p.fee_status='unknown'; p.cost=null; p.fee_text=null;}
    const adopt = () => {p.fee_status=q.fee_status; p.cost=q.cost; p.fee_source_record_id=q.fee_source_record_id||q.id; for (const k of ['fee_text','fee_source','fee_checked','fee_evidence']) p[k]=q[k] ?? null; p.fee_source=p.fee_source || (q.sources||[])[0] || q.id.split(':')[0];};
    const charged = v => v === 'paid' || v === 'conditional';
    if (!blockedFee && p.fee_status === 'unknown' && q.fee_status !== 'unknown' && !p.fee_conflict) adopt();
    // Agency wording that names conditions refines a bare free or paid record. Free versus paid is a real conflict.
    else if (!blockedFee && q.fee_status === 'conditional' && p.fee_status !== 'conditional' && !p.fee_conflict) adopt();
    else if (p.fee_status !== 'unknown' && q.fee_status !== 'unknown' && p.fee_status !== q.fee_status && !(charged(p.fee_status) && charged(q.fee_status)) && !(p.fee_status === 'conditional' || q.fee_status === 'conditional')) {p.fee_status='unknown'; p.cost=null; p.fee_conflict=true; p.fee_text=null;}
    if (!blockedFee && p.cost === null && q.cost !== null && !p.fee_conflict && p.fee_status === q.fee_status) p.cost=q.cost;
    // Amenity ownership (R8): another record's amenities never become this listing's own.
    // They are kept as attributed member evidence. The same record seen twice (two state files) is identical.
    if (p.id === q.id) {
      p.amenity_negatives = [...new Set([...(p.amenity_negatives || []), ...(q.amenity_negatives || [])])];
      p.amenities = [...new Set([...p.amenities,...q.amenities])].filter(a => !p.amenity_negatives.includes(a));
    } else p.amenity_members = amenityMembers([...(p.amenity_members || []), ...[ownAmenityObservation(q)].filter(Boolean), ...(q.amenity_members || [])], null, p.id);
    // Rig ownership (2.34.0): another record's rig values never become this listing's own.
    if (p.id === q.id) p.rig_friendly = [...new Set([...p.rig_friendly,...q.rig_friendly])];
    else p.rig_members = rigMembers([...(p.rig_members || []), ...[ownRigObservation(q)].filter(Boolean), ...(q.rig_members || [])], null, p.id);
    // Repeated state/source rows never add counts to exact facility summaries.
    if(checkedRIDBAmenities(q.ridb_amenity_evidence)){
      const a=p.ridb_amenity_evidence,b=q.ridb_amenity_evidence;
      if(!checkedRIDBAmenities(a))attachRIDBAmenities(primary,b);
      else if(a.source.sha256===b.source.sha256)attachRIDBAmenities(primary,{version:1,source:a.source,facilities:{...b.facilities,...a.facilities}});
    }
    if(checkedUSFSSiteAmenities(q.usfs_site_evidence)){
      const a=p.usfs_site_evidence,b=q.usfs_site_evidence;
      if(!checkedUSFSSiteAmenities(a))attachUSFSSiteAmenities(primary,b);
      else if(a.source.rows_sha256===b.source.rows_sha256)attachUSFSSiteAmenities(primary,{version:1,source:a.source,facilities:{...b.facilities,...a.facilities}});
    }
    // Provenance debt (2.34.0): website is still filled from another record here. No campsite UI reads it (see data-loader.js).
    if (!p.description && q.description && p.id !== q.id) p.description_source_record_id = q.description_source_record_id || q.id;
    for (const key of ['description','website','source_url','road_difficulty','rating','stay_limit','open_status','season','restrictions']) if (p[key] == null || p[key] === '') p[key]=q[key] ?? p[key];
    return primary;
  }
  // A state's complete snapshot must support camping before another state's
  // previously loaded listings can enrich it. Keep original rows/order here:
  // returning locally merged rows would change cross-state dedupe geometry.
  // Members of snapshot rows whose own record is not a classified campsite. Used across states, since one
  // element can be a member in one state file and a row of its own in another.
  function withheldMembers(features, options = {}) {
    const out=new Set();
    for (const raw of Array.isArray(features)?features:[]) {
      const p=raw?.properties;if(!p||!Array.isArray(p.source_ids)||p.source_ids.length<2)continue;
      const n=normalizeFeature(raw,options);
      if(!n||n.properties.camping_classification!=='campsite')for(const id of p.source_ids)if(id!==p.id&&/^osm:/.test(id))out.add(id);
    }
    return out;
  }
  function publicationCandidates(features, options = {}) {
    const candidates=(Array.isArray(features)?features:[]).map(raw=>({raw,feature:normalizeFeature(raw,options)})).filter(x=>x.feature);
    const published=cleanAndDedupeGeoJSON({features:candidates.map(x=>x.feature)},options).features;
    const admitted=new Set(published.flatMap(f=>[f.properties.id,...(f.properties.legacy_ids||[])]));
    return candidates.filter(x=>admitted.has(x.feature.properties.id)).map(x=>x.raw);
  }
  // Published canonical hosts (data/campsites/identity-hosts.json, derived from search-index.json).
  // hosts maps each canonical id of a multi-record listing to its legacy ids. Listings with one
  // record never merge, so only these ids decide an election. See docs/DETERMINISTIC_IDENTITY.md.
  const ID_TEXT = id => typeof id === 'string' && id.length > 0 && id.length <= 200 && !/[\x00-\x20\x7f]/.test(id);
  function validIdentityHosts(data) {
    if (!data || typeof data !== 'object' || data.version !== 1 || !data.hosts || typeof data.hosts !== 'object' || Array.isArray(data.hosts)) return false;
    if (!Number.isSafeInteger(data.index_sites) || data.index_sites < 1 || typeof data.index_sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(data.index_sha256)) return false;
    const entries = Object.entries(data.hosts), seen = new Set();
    if (entries.length > 200000) return false;
    for (const [id, aliases] of entries) {
      if (!ID_TEXT(id) || !Array.isArray(aliases) || !aliases.length || aliases.length > 128) return false;
      for (const alias of aliases) { if (!ID_TEXT(alias) || alias === id || seen.has(alias) || Object.hasOwn(data.hosts, alias)) return false; seen.add(alias); }
    }
    if (data.redirects !== undefined) {
      if (!data.redirects || typeof data.redirects !== 'object' || Array.isArray(data.redirects)) return false;
      const links = Object.entries(data.redirects);
      if (links.length > 200000) return false;
      for (const [id, host] of links) {
        if (!ID_TEXT(id) || !ID_TEXT(host) || seen.has(id) || Object.hasOwn(data.hosts, id)
            || seen.has(host) || Object.hasOwn(data.redirects, host)) return false;
      }
    }
    // merges: absorbed listing id to its host, from the reviewed ledger. Each must already be an alias of that host.
    if (data.merges !== undefined) {
      if (!data.merges || typeof data.merges !== 'object' || Array.isArray(data.merges)) return false;
      const merges = Object.entries(data.merges);
      if (merges.length > 200000) return false;
      for (const [absorbed, host] of merges) {
        if (!ID_TEXT(absorbed) || !ID_TEXT(host) || absorbed.startsWith('blm-site:') || host.startsWith('blm-site:')) return false;
        if (!Object.hasOwn(data.hosts, host) || !data.hosts[host].includes(absorbed)) return false;
      }
    }
    return true;
  }
  function identityOptions(data) {
    if (!validIdentityHosts(data)) return null;
    const preferredIds = new Set(), previousHosts = new Map();
    for (const [id, aliases] of Object.entries(data.hosts)) { preferredIds.add(id); for (const alias of aliases) previousHosts.set(alias, id); }
    const declaredHosts = new Map(Object.entries(data.merges || {}));
    return {preferredIds, previousHosts, ...(declaredHosts.size ? {declaredHosts} : {})};
  }
  // A declared merge (2.60.5) joins two listings the reviewed ledger names. The ledger settles identity: the ids
  // stay together and the old id keeps resolving. Whether the member may lend the host a fact is decided here,
  // from the records as they are now, every time.
  // The same limits the link builder applies before a pair may enter the ledger. They are applied again on every
  // rebuild, because a source refresh can move a record after the pair was approved.
  const DECLARED_MAX_METERS = IDENTITY_AUTOMATIC_MAX_METERS;
  const ownPoint = f => { const c = f?.geometry?.coordinates; return Array.isArray(c) && typeof c[0] === 'number' && typeof c[1] === 'number' && Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[1]) <= 90 && Math.abs(c[0]) <= 180 && !(c[0] === 0 && c[1] === 0) ? {lat: c[1], lon: c[0]} : null; };
  const knownType = t => typeof t === 'string' && t && t !== 'other' && t !== 'unknown';
  // Why the member's facts cannot be used now. Empty when they can.
  // sharing: ids of independent listings that sit on exactly the host's or the member's point, found by the caller.
  function declaredFaults(host, member, sharing = []) {
    const p = host.properties, q = member.properties, faults = [], a = ownPoint(host), b = ownPoint(member);
    if (!a || !b) faults.push('a record has no valid point');
    // The limit is inclusive and read to the millimetre, so floating-point dust on an exact 500 m is not a fault.
    // The message keeps one decimal: 500.1 m is reported as 500.1 m, never as 500 m.
    else { const d = identityMeters(a, b); if (!withinMeters(d, DECLARED_MAX_METERS)) faults.push('the records are ' + overLimitText(d, DECLARED_MAX_METERS) + ' m apart, over the ' + DECLARED_MAX_METERS + ' m limit'); }
    if (knownType(p.type) && knownType(q.type) && p.type !== q.type) faults.push('type ' + p.type + ' against ' + q.type);
    const charged = v => v === 'paid';
    if ((p.fee_status === 'free' && charged(q.fee_status)) || (charged(p.fee_status) && q.fee_status === 'free')) faults.push('fee ' + p.fee_status + ' against ' + q.fee_status);
    if (p.fee_conflict || q.fee_conflict) faults.push('a record already carries a fee conflict');
    for (const text of sharing) faults.push(text);
    return faults;
  }
  const STATUS_FIELDS = ['open_status', 'season', 'restrictions', 'stay_limit'];
  const FEE_FIELDS = ['fee_status', 'cost', 'fee_text', 'fee_source', 'fee_checked', 'fee_evidence', 'fee_source_record_id', 'fee_source_field', 'fee_conflict'];
  function mergeDeclared(host, member, sharing = []) {
    const p = host.properties, q = member.properties, faults = declaredFaults(host, member, sharing);
    // What the member says about opening, season and restrictions stays the member's, with its source and date.
    const notice = {source_record_id: q.id, source: (q.sources || [])[0] || q.source || null, source_url: q.source_url || null, retrieved_at: q.retrieved_at || q.source_retrieved_at || null, source_updated_at: q.source_updated_at || null};
    // "unreachable" records a failed lookup. It is not an operating status.
    for (const key of STATUS_FIELDS) if (typeof q[key] === 'string' && q[key].trim() && !(key === 'open_status' && ['none', 'unreachable'].includes(q[key].trim().toLowerCase()))) notice[key] = q[key];
    if (q.fee_status && q.fee_status !== 'unknown') { notice.fee_status = q.fee_status; if (q.fee_text) notice.fee_text = q.fee_text; if (q.fee_checked) notice.fee_checked = q.fee_checked; }
    const previousNotices = p.member_notices || [];
    if (faults.length) {
      // Unsafe to take facts from. The ids still travel together, the member's wording is kept as a notice, and
      // the index build stops on declared_review so a person looks before anything is published.
      p.legacy_ids = [...new Set([...(p.legacy_ids || []), ...(q.legacy_ids || []), q.id])];
      p.sources = [...new Set([...(p.sources || []), ...(q.sources || [])])];
      if (p.forecastStates || q.forecastStates) p.forecastStates = [...new Set([...(p.forecastStates || []), ...(q.forecastStates || [])])];
      (p.declared_review ||= []).push({source_record_id: q.id, reasons: faults});
    } else {
      const own = Object.fromEntries([...STATUS_FIELDS, ...FEE_FIELDS].map(key => [key, p[key]])), hadFee = p.fee_status !== 'unknown';
      mergeFeatures(host, member);
      // The host's own status, season and restrictions stand, including when it has none.
      for (const key of STATUS_FIELDS) { if (own[key] === undefined) delete p[key]; else p[key] = own[key]; }
      // A fee class the host already had is never replaced, not by a conditional wording either. A host with no
      // fee class takes the member's, named as the member's.
      if (hadFee) for (const key of FEE_FIELDS) { if (own[key] === undefined) delete p[key]; else p[key] = own[key]; }
    }
    // A member with nothing to say on status, season, restrictions or fee leaves no notice.
    const said = ['open_status', 'season', 'restrictions', 'stay_limit', 'fee_status', 'fee_text'].some(key => notice[key] !== undefined);
    p.member_notices = [...previousNotices, ...(said ? [notice] : [])].sort((x, y) => x.source_record_id < y.source_record_id ? -1 : x.source_record_id > y.source_record_id ? 1 : 0);
    p.declared_members = [...new Set([...(p.declared_members || []), q.id])].sort();
    return host;
  }
  function agencyAndUnverified(agency, other) {
    return agency.camping_evidence === 'agency_camping_activity'
      && other.camping_classification === 'unverified_camping_record';
  }
  function cleanAndDedupeGeoJSON(input, options = {}) {
    if (!input || !Array.isArray(input.features)) return {type:'FeatureCollection',features:[]};
    const features=[], ids=new Map(), grid=new Map();
    // Same-name records within 300 m are one place. Agency and Recreation.gov points often sit a few hundred meters apart.
    const cellSize=.003, radius=options.radiusMeters ?? 300;
    // Owner-only joins (the browser with the published hosts, 2.35.0): a record joins a listing only when
    // both have the same index owner (its published host, else its own id). A record whose host has not
    // loaded yet stays its own marker. It never borrows another owner. The index build does not set this.
    const ownerOnly=!!(options.ownerOnly && options.previousHosts), ownerOf=id=>options.previousHosts.get(id)||id;
    const declared=options.declaredHosts?.size?options.declaredHosts:null;
    for (const raw of input.features) {
      const f=normalizeFeature(raw,options); if (!f) continue;
      const p=f.properties, ll=getLatLng(f), cx=Math.floor(ll.lon/cellSize), cy=Math.floor(ll.lat/cellSize);
      let found=ids.get(p.id);
      // A record that was an alias of a published listing rejoins that listing when it still matches.
      const previousHost=options.previousHosts?.get(p.id);
      // A source point with its own identity is one listing. It is never joined by name and distance.
      // A record the ledger sends to a named host goes only there. It neither joins nor is joined by name,
      // so a later source record with a similar name cannot pull it away from its declared host.
      if (!found && !ownPointIdentity(p) && !declared?.has(p.id)) {
        let first=null;
        for (let x=cx-3; x<=cx+3 && !found; x++) for(let y=cy-1; y<=cy+1 && !found; y++) {
          for (const other of grid.get(`${x},${y}`) || []) {
            const op=other.properties;
            if (ownPointIdentity(op) || declared?.has(op.id)) continue;
            if (p.facility_id && op.facility_id && String(p.facility_id)!==String(op.facility_id)) continue;
            if (ownerOnly && ownerOf(op.id)!==ownerOf(p.id)) continue;
            if (normalizeName(op.name) === normalizeName(p.name) && distanceMeters(ll,getLatLng(other))<=radius) {
              // A known, separately published agency campground keeps its own camping evidence.
              // An unverified new facility cannot take its place because of name and distance.
              const agency = agencyAndUnverified(p, op) ? p : agencyAndUnverified(op, p) ? op : null;
              if (agency && options.independentAgencyIds?.has(agency.id)
                  && !(p.facility_id != null && op.facility_id != null && String(p.facility_id) === String(op.facility_id))) {
                options.separateAgencies?.add(agency.id);
                continue;
              }
              if (!previousHost || op.id===previousHost) {found=other;break;}
              if (!first) first=other;
            }
          }
        }
        if (!found) found=first;
      }
      if (found) {
        // A listing ID that is already published stays canonical, with its own point, when a newly
        // separated record merges into the same place. Reviews and saved stops are keyed by that ID.
        const preferred=options.preferredIds;
        if (preferred && preferred.has(p.id) && !preferred.has(found.properties.id)) {
          mergeFeatures(f,found);found.properties=f.properties;found.geometry=f.geometry;
        } else mergeFeatures(found,f);
        ids.set(p.id,found);continue;
      }
      features.push(f);ids.set(p.id,f);
      const key=`${cx},${cy}`;if(!grid.has(key))grid.set(key,[]);grid.get(key).push(f);
    }
    // Declared merges (2.60.5): the reviewed ledger names two listings that an agency's own records state are
    // one place. They are joined here, after name and distance matching, so the result does not depend on read
    // order. Both must be present as the head of their own listing. A listing that has not loaded, or a record
    // that sits inside another listing, is left as it is. A source point with its own identity is never joined.
    if (options.declaredHosts?.size) {
      const gone = new Set(), pairs = [];
      for (const [absorbedId, hostId] of [...options.declaredHosts].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) {
        const absorbed = ids.get(absorbedId), host = ids.get(hostId);
        if (!absorbed || !host || absorbed === host) continue;
        if (absorbed.properties.id !== absorbedId || host.properties.id !== hostId) continue;
        if (ownPointIdentity(absorbed.properties) || ownPointIdentity(host.properties)) continue;
        if ((absorbed.properties.legacy_ids || []).some(id => typeof id === 'string' && id.startsWith('blm-site:'))) continue;
        pairs.push({absorbed, host, absorbedId, hostId});
      }
      // An independent listing on exactly the host's or the member's point is a reason for a person to look: the
      // merged listing would sit on another campground. Every pair is judged against the listings as they stand
      // before any pair is joined, so the outcome does not depend on order. The other record of the same pair
      // is not independent, and neither is a record that is already a member of either listing.
      const at = new Map(), key = f => { const c = f.geometry?.coordinates; return Array.isArray(c) ? c[1] + ',' + c[0] : null; };
      for (const f of features) { const k = key(f); if (k === null) continue; if (!at.has(k)) at.set(k, []); at.get(k).push(f); }
      for (const pair of pairs) {
        pair.sharing = [];
        for (const f of [pair.host, pair.absorbed]) {
          const others = (at.get(key(f)) || []).filter(o => o !== pair.host && o !== pair.absorbed).map(o => o.properties.id).sort();
          if (others.length) pair.sharing.push(f.properties.id + ' shares its exact point with ' + others.join(' '));
        }
      }
      for (const {absorbed, host, absorbedId, sharing} of pairs) {
        if (gone.has(absorbed) || gone.has(host)) continue;
        const moving = [absorbedId, ...(absorbed.properties.legacy_ids || [])];
        mergeDeclared(host, absorbed, sharing);
        for (const id of moving) ids.set(id, host);
        gone.add(absorbed);
      }
      if (gone.size) { const kept = features.filter(f => !gone.has(f)); features.length = 0; features.push(...kept); }
    }
    // The public MVP lists evidence-supported camping locations only. Retain
    // unverified source records solely when an explicit diagnostic caller asks.
    // One coordinate policy for the index build and the browser: only the individually reviewed listings in
    // PUBLISHED_HOST_POINTS keep a pinned point. Every other listing takes its source point in both paths.
    for (const f of features) {const pt=PUBLISHED_HOST_POINTS.get(f.properties.id);if(pt&&(pt[0]!==f.geometry.coordinates[0]||pt[1]!==f.geometry.coordinates[1]))f.geometry={type:'Point',coordinates:[pt[0],pt[1]]};}
    if (options.includeUnverified) return {type:'FeatureCollection',features};
    // An element absorbed into an unclassified host stays withheld with that host (tourism-type-admission
    // candidate). It never publishes on its own because its host lost a borrowed classification. It needs its
    // own admission and identity review. Elements with their own separate listing are unaffected.
    const withheld=new Set();
    for (const f of features) if (f.properties.camping_classification !== 'campsite') for (const id of f.properties.legacy_ids || []) if (id !== f.properties.id) withheld.add(id);
    // Snapshot membership crosses state files: a host's own row (source_ids) withholds its members everywhere.
    for (const id of options.withheldMembers || []) withheld.add(id);
    // An element that is already its own published listing keeps it (saved links and reviews are keyed by it).
    for (const id of options.preferredIds || []) withheld.delete(id);
    withheld.delete(DON_CARTER_ELEMENT);
    return {type:'FeatureCollection',features:features.filter(f => discoverable(f.properties) && !withheld.has(f.properties.id))};
  }
  const RIDB_AMENITY_URL='https://ridb.recreation.gov/downloads/RIDBFullExport_V1_CSV.zip';
  const RIDB_AMENITY_KEYS=['toilet','drinking_water','shower','dump','picnic_table','fire_fixture','grill','trash_collection','food_locker','tent_pad','grill_or_fire_ring'];
  const RIDB_AMENITY_QUALIFIERS={toilet:['seasonal','accessible'],drinking_water:['peak_season','hand_pump','accessible'],shower:['seasonal','coin','accessible','outdoor'],dump:[],picnic_table:[],fire_fixture:[],grill:['accessible'],trash_collection:[],food_locker:[],tent_pad:[],grill_or_fire_ring:[]};
  const object=value=>!!value&&typeof value==='object'&&!Array.isArray(value);
  const checkedAmenityPayloads=new WeakSet();
  const trustedAmenityAttachments=new WeakSet();
  function checkedRIDBAmenities(data){
    if(object(data)&&checkedAmenityPayloads.has(data))return true;
    if(!validRIDBAmenities(data))return false;
    // Only immutable validated objects can skip repeated catalogue-sized validation.
    for(const r of Object.values(data.facilities)){
      for(const g of Object.values(r.amenities)){Object.freeze(g.qualifiers);Object.freeze(g);}
      Object.freeze(r.amenities);Object.freeze(r);
    }
    Object.freeze(data.source);Object.freeze(data.facilities);Object.freeze(data);
    checkedAmenityPayloads.add(data);return true;
  }
  function ridbFacilityIds(p){
    const ids=new Set();
    for(const id of [p.id,...(Array.isArray(p.legacy_ids)?p.legacy_ids:[])])if(typeof id==='string'&&/^ridb:[1-9][0-9]*$/.test(id))ids.add(id.slice(5));
    return [...ids];
  }
  function validRIDBAmenities(data){
    if(!object(data)||data.version!==1||!object(data.source)||!object(data.facilities))return false;
    const s=data.source,utc=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,19)===d.slice(0,19);
    const retrieved=s.basis==='canonical_download'&&utc(s.original_retrieved_at)&&(s.http_last_modified===null||utc(s.http_last_modified));
    const frozen=s.basis==='frozen_public_export_cache'&&s.original_retrieved_at===null&&s.http_last_modified===null;
    if(s.name!=='Recreation.gov RIDB full export'||s.url!==RIDB_AMENITY_URL||typeof s.sha256!=='string'||!/^[a-f0-9]{64}$/.test(s.sha256)||!utc(s.inspected_at)||!(retrieved||frozen)||s.attribute_updated_at!==null||s.archive_entry_timezone!==null||typeof s.archive_entry_time!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/.test(s.archive_entry_time)||!utc(s.archive_entry_time+'Z'))return false;
    if(retrieved&&(Date.parse(s.original_retrieved_at)>Date.parse(s.inspected_at)||(s.http_last_modified!==null&&Date.parse(s.http_last_modified)>Date.parse(s.original_retrieved_at))))return false;
    const entries=Object.entries(data.facilities),count=n=>Number.isSafeInteger(n)&&n>=0&&n<=1000000;
    if(entries.length>3000)return false;
    for(const [fid,r] of entries){
      if(!/^[1-9][0-9]*$/.test(fid)||!object(r)||!count(r.sites)||!object(r.amenities)||Object.keys(r.amenities).length>RIDB_AMENITY_KEYS.length)return false;
      for(const [key,g] of Object.entries(r.amenities)){
        if(!RIDB_AMENITY_KEYS.includes(key)||!object(g)||!object(g.qualifiers))return false;
        const ns=['reported','negative','unknown','conflict'].map(k=>g[k]);
        if(!ns.every(count)||ns.reduce((a,b)=>a+b,0)>r.sites)return false;
        for(const [qualifier,n] of Object.entries(g.qualifiers))if(!RIDB_AMENITY_QUALIFIERS[key].includes(qualifier)||!count(n)||n>g.reported)return false;
      }
    }
    return true;
  }
  function attachRIDBAmenities(feature,data){
    const p=feature?.properties;if(!p||!checkedRIDBAmenities(data))return feature;
    const facilities={};
    for(const fid of ridbFacilityIds(p))if(Object.hasOwn(data.facilities,fid))facilities[fid]=data.facilities[fid];
    if(Object.keys(facilities).length){
      const evidence={version:1,source:data.source,facilities};
      checkedRIDBAmenities(evidence);
      trustedAmenityAttachments.add(evidence);
      p.ridb_amenity_evidence=evidence;
    }
    return feature;
  }
  // Forest Service Recreation Site records joined only by an exact Recreation.gov facility ID.
  // The agency's own water and restroom text is kept verbatim. A class exists only when the text is explicit.
  const USFS_SITE_URL='https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_RecInfraRecreationSites_02/MapServer/0';
  const USFS_SITE_NAME='USDA Forest Service Recreation Site record';
  const USFS_CLASSES={water:['drinking_water','no_drinking_water','no_water','unknown'],toilet:['flush','vault_or_pit','no_toilet','nearby_only','unknown']};
  const USFS_QUALIFIERS={drinking_water:['hand_pump','seasonal'],flush:['accessible'],vault_or_pit:['accessible']};
  const checkedUSFSPayloads=new WeakSet();
  const trustedUSFSAttachments=new WeakSet();
  function deepFreeze(value){
    if(value&&typeof value==='object'&&!Object.isFrozen(value)){Object.freeze(value);Object.values(value).forEach(deepFreeze);}
    return value;
  }
  function checkedUSFSSiteAmenities(data){
    if(object(data)&&checkedUSFSPayloads.has(data))return true;
    if(!validUSFSSiteAmenities(data))return false;
    deepFreeze(data);checkedUSFSPayloads.add(data);return true;
  }
  function validUSFSSiteAmenities(data){
    if(!object(data)||data.version!==1||!object(data.source)||!object(data.facilities))return false;
    const s=data.source,day=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
    if(s.name!==USFS_SITE_NAME||s.layer_url!==USFS_SITE_URL||s.license!=='CC BY 4.0'||!['saved_download','layer_query'].includes(s.basis)||!day(s.retrieved)||typeof s.rows_sha256!=='string'||!/^[a-f0-9]{64}$/.test(s.rows_sha256))return false;
    const text=(v,max)=>typeof v==='string'&&v.length>0&&v.length<=max&&v===v.trim()&&v.toLowerCase()!=='null';
    const entries=Object.entries(data.facilities);
    if(entries.length>3000)return false;
    for(const [fid,f] of entries){
      if(!/^[1-9][0-9]*$/.test(fid)||!object(f)||!Array.isArray(f.records)||f.records.length<1||f.records.length>25||!Array.isArray(f.conflicts))return false;
      const classes={water:new Set(),toilet:new Set()};
      for(const r of f.records){
        if(!object(r)||!text(r.cn,40)||!(r.name===null||text(r.name,160))||!(r.type===null||text(r.type,80)))return false;
        if(!(r.updated===null||day(r.updated))||!(r.edw_modified===null||day(r.edw_modified)))return false;
        if(!r.water&&!r.toilet)return false;
        for(const field of ['water','toilet']){
          const item=r[field];if(item===undefined)continue;
          if(!object(item)||!text(item.text,600)||!USFS_CLASSES[field].includes(item.class))return false;
          const allowed=USFS_QUALIFIERS[item.class]||[],q=item.qualifiers;
          if(q!==undefined&&(!Array.isArray(q)||!q.length||new Set(q).size!==q.length||q.some(x=>!allowed.includes(x))))return false;
          if(item.class!=='unknown')classes[field].add(item.class);
        }
        if(r.season!==undefined&&(!object(r.season)||!Object.keys(r.season).length||Object.keys(r.season).some(k=>!['open_season','description'].includes(k)||!text(r.season[k],600))))return false;
      }
      // A disagreement between records must be flagged, so no label is ever shown under it.
      const flagged=new Set(f.conflicts);
      if(flagged.size!==f.conflicts.length||[...flagged].some(x=>!Object.hasOwn(classes,x)))return false;
      for(const field of ['water','toilet'])if((classes[field].size>1)!==flagged.has(field))return false;
    }
    return true;
  }
  function attachUSFSSiteAmenities(feature,data){
    const p=feature?.properties;if(!p||!checkedUSFSSiteAmenities(data))return feature;
    const facilities={};
    for(const fid of ridbFacilityIds(p))if(Object.hasOwn(data.facilities,fid))facilities[fid]=data.facilities[fid];
    if(Object.keys(facilities).length){
      const evidence={version:1,source:data.source,facilities};
      checkedUSFSSiteAmenities(evidence);
      trustedUSFSAttachments.add(evidence);
      p.usfs_site_evidence=evidence;
    }
    return feature;
  }
  // One evidence model drives both the popup and the amenity filters (R8, 2.31.0).
  // Scopes: element (the listing's own OSM element), listing_record (the listing's own source record),
  // site_record (a Forest Service Recreation Site record for this facility) and campsite_records
  // (individual Recreation.gov campsite records; some sites, never every site). Dates are observation
  // dates when the source has one, otherwise null ("date unknown"). A build or rebuild date is never used.
  const FILTER_AMENITIES = ['toilet','water','dump','shower'];
  const RIDB_FILTER_KEYS = {toilet:'toilet', water:'drinking_water', dump:'dump', shower:'shower'};
  const USFS_FILTER = {toilet:{field:'toilet', yes:['flush','vault_or_pit'], no:['no_toilet']}, water:{field:'water', yes:['drinking_water'], no:['no_drinking_water','no_water']}};
  const CAMPGROUND_SCOPES = new Set(['element','listing_record','site_record']);
  // Only a Forest Service record for a campground describes the campground. A swimming site, picnic area,
  // entrance station or cabin under the same Recreation.gov ID is a different site: shown, never filter evidence.
  const USFS_CAMPGROUND_TYPES = new Set(['CAMPGROUND','GROUP CAMPGROUND','HORSE CAMP']);
  const usfsScope = r => USFS_CAMPGROUND_TYPES.has(String(r.type || '').trim().toUpperCase()) ? 'site_record' : 'other_site_record';
  function amenityEvidence(p) {
    const amenities = Object.fromEntries(FILTER_AMENITIES.map(a => [a, {positive:[], negative:[], conflict:[], other:[], elsewhere:[]}]));
    const sources = [];
    if (!p) return {state:'no_source', sources, amenities, members:[]};
    if (p.osm_amenity_tags && OSM_ELEMENT.test(p.id)) {
      const tags = p.osm_amenity_tags, date = evidenceDate(tags.check_date) ? tags.check_date : null;
      const base = {source:'osm', record:p.id, scope:'element', date, retrieved:evidenceDate(p.source_retrieved_at)};
      sources.push({...base, tags});
      for (const a of FILTER_AMENITIES) {
        const value = tags[OSM_AMENITY_FIELDS[a][0]];
        if (value == null) continue;
        const v = String(value).trim().toLowerCase();
        amenities[a][v === 'yes' ? 'positive' : v === 'no' ? 'negative' : 'other'].push({...base, value:String(value)});
      }
    }
    if (p.amenity_record && Array.isArray(p.amenities) && p.amenities.length) {
      const base = {source:'record', label:p.amenity_record.source, record:p.id, scope:'listing_record', date:null, retrieved:p.amenity_record.retrieved_at || null};
      sources.push({...base, values:[...p.amenities]});
      for (const a of p.amenities) if (amenities[a]) amenities[a].positive.push(base);
      for (const a of p.amenity_negatives || []) if (amenities[a]) amenities[a].negative.push(base);
    }
    const ridb = checkedRIDBAmenities(p.ridb_amenity_evidence) ? p.ridb_amenity_evidence : null;
    if (ridb) for (const [fid, rec] of Object.entries(ridb.facilities)) {
      if (!rec.sites) continue;
      const base = {source:'ridb', record:'ridb:'+fid, scope:'campsite_records', date:null, retrieved:ridb.source.original_retrieved_at || null, total:rec.sites};
      sources.push(base);
      for (const a of FILTER_AMENITIES) {
        const g = rec.amenities[RIDB_FILTER_KEYS[a]];
        if (!g) continue;
        if (g.reported) amenities[a].positive.push({...base, count:g.reported});
        if (g.negative) amenities[a].negative.push({...base, count:g.negative});
        if (g.conflict) amenities[a].conflict.push({...base, count:g.conflict});
        if (g.unknown) amenities[a].other.push({...base, count:g.unknown});
      }
    }
    const usfs = checkedUSFSSiteAmenities(p.usfs_site_evidence) ? p.usfs_site_evidence : null;
    if (usfs) for (const [fid, facility] of Object.entries(usfs.facilities)) {
      for (const r of facility.records) sources.push({source:'usfs', record:'ridb:'+fid, scope:usfsScope(r), name:r.name, type:r.type, date:r.updated || null, retrieved:usfs.source.retrieved});
      for (const [a, rule] of Object.entries(USFS_FILTER)) {
        for (const r of facility.records) {
          const item = r[rule.field];
          if (!item) continue;
          const ref = {source:'usfs', record:'ridb:'+fid, scope:usfsScope(r), name:r.name, type:r.type, date:r.updated || null, retrieved:usfs.source.retrieved, value:item.text};
          if (ref.scope === 'other_site_record') { amenities[a].elsewhere.push(ref); continue; }
          // Records for one ID that disagree give no label, so they give no filter evidence either.
          if (facility.conflicts.includes(rule.field)) amenities[a].conflict.push(ref);
          else amenities[a][rule.yes.includes(item.class) ? 'positive' : rule.no.includes(item.class) ? 'negative' : 'other'].push(ref);
        }
      }
    }
    for (const a of FILTER_AMENITIES) {
      const x = amenities[a], wide = list => list.some(e => CAMPGROUND_SCOPES.has(e.scope));
      // A campground-wide statement that disagrees with any other statement is a contradiction.
      // Different Recreation.gov campsite records may differ without contradicting each other.
      const contradicted = x.positive.length && x.negative.length && (wide(x.positive) || wide(x.negative));
      x.status = contradicted || (x.conflict.length && x.conflict.some(e => e.source === 'usfs')) ? 'conflict'
        : x.positive.length ? 'present' : x.negative.length ? 'absent' : x.conflict.length ? 'conflict' : x.other.length ? 'unrecognized' : 'unknown';
    }
    return {state:sources.length ? 'evidence' : 'no_source', sources, amenities, members:Array.isArray(p.amenity_members) ? p.amenity_members : []};
  }
  // Filterable amenities: g at campground scope, s only on individual campsite records.
  function amenityFilterSets(p) {
    const f = p?.amenity_filter;
    if (f && Array.isArray(f.g) && Array.isArray(f.s)) return f;
    const e = amenityEvidence(p), g = [], s = [];
    for (const a of FILTER_AMENITIES) {
      const x = e.amenities[a];
      if (x.status !== 'present') continue;
      if (x.positive.some(r => CAMPGROUND_SCOPES.has(r.scope))) g.push(a);
      if (x.positive.some(r => r.scope === 'campsite_records')) s.push(a);
    }
    return {g, s};
  }
  // A length or hookup filter is matched on one Recreation.gov campsite. Amenity counts are not joined
  // to particular campsites, so campsite-record amenities cannot satisfy an amenity filter alongside it.
  const campsiteRigActive = filters => +filters?.rigLength > 0 || (Array.isArray(filters?.hookups) && filters.hookups.length > 0);
  function amenityMatches(p, wanted, filters = {}) {
    if (!Array.isArray(wanted) || !wanted.length) return true;
    const f = amenityFilterSets(p), rig = campsiteRigActive(filters);
    return wanted.every(a => f.g.includes(a) || (!rig && f.s.includes(a)));
  }
  // Why a listing is or is not included for one amenity filter. Used by the published fixture and tests.
  function amenityFilterReason(p, amenity, filters = {}) {
    const e = amenityEvidence(p), x = e.amenities[amenity];
    if (!x) return {included:false, reason:'not_a_filter_amenity'};
    if (amenityMatches(p, [amenity], filters)) return {included:true, reason:'evidence', sources:[...new Set(x.positive.map(r => r.source + ':' + r.scope))].sort()};
    if (e.state === 'no_source') return {included:false, reason:'no_amenity_source'};
    if (x.status === 'present') return {included:false, reason:'campsite_records_with_rig_filter'};
    return {included:false, reason:{unknown:'no_statement_for_this_amenity', absent:'explicit_negative', conflict:'sources_disagree', unrecognized:'unrecognized_value'}[x.status]};
  }
  // Attach Recreation.gov site-level summaries (RV lengths, hookups) to a campground.
  // An OSM-hosted listing joined to a Recreation.gov facility by an exact ridb: alias keeps that facility's
  // RV-type site count beside its own rig tags, so a disagreement shows as a conflict (2.34.0). It adds no category.
  function attachRigCheck(feature, table) {
    const p = feature && feature.properties;
    if (!p || p.facility_id != null || !table || !p.osm_rig_tags || !OSM_ELEMENT.test(p.id)) return feature;
    for (const fid of ridbFacilityIds(p).sort()) {
      const rec = table[fid];
      if (rec && typeof rec === 'object' && Number.isInteger(rec.t) && rec.t > 0 && Number.isInteger(rec.r)) {p.ridb_rig_check = {fid, t:rec.t, r:rec.r}; break;}
    }
    return feature;
  }
  function attachSiteDetails(feature, table) {
    const p = feature && feature.properties;
    if (p && p.facility_id == null) return attachRigCheck(feature, table);
    if (!p || p.facility_id == null || !table) return feature;
    const rec = table[String(p.facility_id)];
    if (!rec || typeof rec !== 'object') return feature;
    const int = v => Number.isInteger(v) && v >= 0 ? v : 0;
    p.site_count = int(rec.t);
    p.rv_sites = int(rec.r);
    p.rv_max_length = int(rec.L) > 0 ? int(rec.L) : null;
    // 2.61.0 evidence: one class per kind of visitor RV site, read by suitability(). Data from before 2.61.0
    // has only the old length signature, which cannot answer a typed query. It is kept so the engine can say
    // "unavailable" instead of judging from it.
    const classes = validSiteClasses(rec.v);
    if (classes) { p.site_classes = classes; delete p.rv_sigs; }
    else { delete p.site_classes; p.rv_sigs = Array.isArray(rec.g) ? rec.g.filter(g => Array.isArray(g) && g.length === 3 && g.every(v => Number.isInteger(v) && v >= 0) && g[1] < 8 && g[2] > 0).map(g => [...g]) : []; }
    const limits = validSiteLimits(rec.lim);
    if (limits) p.site_limits = limits; else delete p.site_limits;
    // 2.62.1: size limits on roads to or beyond the campground, quoted. Shown apart from campsite fit and never
    // read by the suitability engine.
    const road = Array.isArray(rec.ar) ? rec.ar.filter(r => Array.isArray(r) && r.length === 2 && typeof r[0] === 'string' && r[0].trim() && r[0].length <= 300 && typeof r[1] === 'string')
      .slice(0, 2).map(r => ({text: r[0].trim(), source: r[1]})) : [];
    if (road.length) p.approach_restrictions = road; else delete p.approach_restrictions;
    if (classes && typeof rec._gen === 'string') p.site_evidence_gen = rec._gen; else delete p.site_evidence_gen;
    p.hookups = {electric: int(rec.e), water: int(rec.w), sewer: int(rec.s)};
    if (rec.rs === 1) p.reservable = true;
    // Recreation.gov fee wording fills an unknown fee. It never overrides a known or conflicting fee. Reservability is not fee evidence.
    if (p.fee_status === 'unknown' && !p.fee_conflict && (rec.f === 'free' || rec.f === 'paid' || rec.f === 'conditional')) {
      p.fee_status = rec.f;
      p.cost = rec.f === 'free' ? 0 : (validNumber(rec.c) && rec.c > 0 ? rec.c : null);
      p.fee_evidence = 'Recreation.gov fee description';
      p.fee_source = 'Recreation.gov';
      p.fee_source_record_id = `ridb:${p.facility_id}`;
    }
    if (typeof rec.sl === 'string' && rec.sl.trim()) p.stay_limit = rec.sl.trim().slice(0, 160);
    return feature;
  }
  // Lengths compare in whole millimetres, the unit a saved rig profile stores. A profile entered as
  // 22 ft is stored as 6,706 mm (22 ft is 6,705.6 mm). Compared in feet, that is 22.0013 ft and
  // would miss a site listed at exactly 22 ft. A metric 10,669 mm rig still fails a 35 ft (10,668 mm) site.
  // Any positive length is at least 1 mm. Filters accepts 0.001 ft, which must not round to "no length asked".
  const lengthMmExact = feet => feet > 0 ? Math.max(1, Math.round(feet * 304.8)) : 0;
  // Site classes carry whole feet below 256, read many times per filter pass. Same values from a table.
  const LENGTH_MM = Array.from({length: 256}, (_, ft) => lengthMmExact(ft));
  const lengthMm = feet => (feet >= 0 && feet < 256 && (feet | 0) === feet) ? LENGTH_MM[feet] : lengthMmExact(feet);
  // Feet for display. A profile length that is a tenth of a foot to the millimetre shows as that, not 22.0013.
  function lengthFeetLabel(feet) {
    const tenth = Math.round(feet * 10) / 10;
    return lengthMm(tenth) === lengthMm(feet) ? tenth : Number((+feet).toFixed(3));
  }

  // ---- 2.61.0: one suitability engine for every surface (docs/DESIGN_2.61.0_SUITABILITY.md) ----
  // Site class: [count, [rv, trailer, fifth_wheel, motorhome, truck_camper, pop_up, camper_van], vehicle_ft,
  // driveway_ft, electric, water, sewer, flags]. Equipment -1 not named, 0 named with no length, >0 feet.
  // Electric -2 conflict, -1 explicit no, 0 not stated, 1 yes with unknown amperage, >1 amperage.
  // Water and sewer -2, -1, 0, 1. Flags 1 walk-in, 2 boat-in, 4 hike-in, 8 tent-only, 16 group, 32 role unknown.
  const RIG_TYPES = ['all', 'tent', 'trailer', 'fifth_wheel', 'motorhome', 'truck_camper', 'pop_up', 'camper_van'];
  const SITE_EQUIPMENT = ['rv', 'trailer', 'fifth_wheel', 'motorhome', 'truck_camper', 'pop_up', 'camper_van'];
  // 2.62.1: 'confirm' sites name the rig's own equipment at its length, but their driveway is shorter than the rig.
  // They are a possible physical-access conflict, counted apart and never in the documented-match count.
  const SUITABILITY_ORDER = ['fits', 'caveat', 'confirm', 'alternative', 'conflict', 'unknown', 'no'];
  const HOOKUP_NAMES = ['electric', 'water', 'sewer'];
  const ACCESS_FLAGS = 1 | 2 | 4 | 8, GROUP_FLAG = 16, ROLE_UNKNOWN_FLAG = 32;
  const int = v => Number.isInteger(v);
  function validSiteClasses(v) {
    if (!Array.isArray(v)) return null;
    const ok = c => Array.isArray(c) && c.length === 8 && int(c[0]) && c[0] > 0 && Array.isArray(c[1]) && c[1].length === 7 && c[1].every(x => int(x) && x >= -1 && x < 200)
      && int(c[2]) && c[2] >= 0 && int(c[3]) && c[3] >= 0 && int(c[4]) && c[4] >= -2 && c[4] <= 200 && [c[5], c[6]].every(x => int(x) && x >= -2 && x <= 1) && int(c[7]) && c[7] >= 0 && c[7] < 64;
    return v.every(ok) ? v.map(c => [c[0], [...c[1]], ...c.slice(2)]) : null;
  }
  function validSiteLimits(l) {
    if (!l || typeof l !== 'object' || Array.isArray(l)) return null;
    const out = {};
    if (int(l.cap) && l.cap > 0 && l.cap < 200) out.cap = l.cap;
    if (l.combined === 1 || l.combined === true) out.combined = true;
    if (l.warn === 1 || l.warn === true) out.warn = true;
    return Object.keys(out).length ? out : null;
  }
  let siteEvidenceGeneration = null;
  function setSiteEvidenceGeneration(g) { siteEvidenceGeneration = typeof g === 'string' && g ? g : null; }
  // The single criteria object every surface uses. Built only from the active filters.
  function rigCriteria(f = {}) {
    const type = RIG_TYPES.includes(f?.rigSize) ? f.rigSize : 'all';
    const len = Number(f?.rigLength), travel = Number(f?.travelLength);
    const lengthFt = Number.isFinite(len) && len > 0 && len <= 80 ? len : 0;
    const travelFt = Number.isFinite(travel) && travel > 0 && travel <= 200 ? travel : 0;
    const hookups = Array.isArray(f?.hookups) ? HOOKUP_NAMES.filter(h => f.hookups.includes(h)) : [];
    const out = {type, lengthFt, travelFt, hookups, includeUnknown: f?.rigIncludeUnknown === true, siteActive: lengthFt > 0 || hookups.length > 0};
    // Cached for the per-site loop. Not enumerable, so the criteria still compare as plain data. A copy of this
    // object loses them and is judged afresh, never from another rig's cached answer.
    const needMm = lengthMm(lengthFt);
    Object.defineProperty(out, 'needMm', {value: needMm});
    Object.defineProperty(out, 'cacheKey', {value: `${type}|${needMm}|${lengthMm(travelFt)}|${hookups.join(',')}`});
    return out;
  }
  // The limit for the rig's own equipment: -1 not named, 0 named with no length, >0 feet. "Any" and tent read
  // the longest RV-type entry. A motorhome reads its own entry and then generic RV. Every other type reads only its own.
  function ownLimit(eq, type) {
    if (type === 'all' || type === 'tent') { let named = false, max = 0; for (const x of eq) { if (x >= 0) named = true; if (x > max) max = x; } return named ? max : -1; }
    if (type === 'motorhome') return eq[3] >= 0 ? eq[3] : eq[0];
    return eq[SITE_EQUIPMENT.indexOf(type)];
  }
  // Notes are bits while a listing is judged, then one sorted list. NOTE_KEYS is alphabetical, so the list is sorted.
  const NOTE_KEYS = ['access', 'amperage_mixed', 'amperage_unknown', 'cap_excludes', 'driveway_below_vehicle', 'driveway_short', 'restriction_text', 'site_exceeds_cap', 'vehicle_shorter', 'verify_combined'];
  const NOTE = Object.fromEntries(NOTE_KEYS.map((k, i) => [k, 1 << i]));
  // Which notes an answer carries (Codex review, 2026-12-17). Campground-wide: they come from the campground's
  // reviewed limit or restriction wording and always stay. Exclusion: they explain why sites do not count and
  // stay when nothing matches. Everything else describes particular sites and, when sites match, is taken only
  // from those sites. Amperage is decided over the qualifying sites alone.
  const NOTES_CAMPGROUND = NOTE.site_exceeds_cap | NOTE.cap_excludes | NOTE.verify_combined | NOTE.restriction_text;
  const NOTES_EXCLUSION = NOTE.access | NOTE.vehicle_shorter | NOTE.cap_excludes | NOTE.site_exceeds_cap;
  const V_NONE = -1, V_FITS = 0, V_CAVEAT = 1, V_CONFIRM = 2, V_ALTERNATIVE = 3, V_CONFLICT = 4, V_UNKNOWN = 5, V_NO = 6;
  // One class of sites against one rig. Returns the verdict index; notes go into state.notes. No allocation.
  function classVerdict(cls, c, limits, state) {
    const eq = cls[1], veh = cls[2], drv = cls[3], e = cls[4], w = cls[5], s = cls[6], flags = cls[7];
    let named = false, maxPos = 0;
    for (const x of eq) { if (x >= 0) named = true; if (x > maxPos) maxPos = x; }
    if (!named) return V_NONE;
    if (flags & ACCESS_FLAGS) { state.notes |= NOTE.access; return V_NO; }
    const need = c.needMm ?? lengthMm(c.lengthFt), own = ownLimit(eq, c.type);
    let no = false, conflict = false, unknown = false, alternative = false, caveats = 0;
    if (need) {
      if (own > 0) { if (lengthMm(own) < need) no = true; }
      else if (own === 0) unknown = true;
      else if (maxPos > 0 && lengthMm(maxPos) >= need) alternative = true; else unknown = true;
    } else if (own < 0) unknown = true;
    if (limits.cap) {
      const siteMax = own > 0 ? own : maxPos;
      if (siteMax > limits.cap) state.notes |= NOTE.site_exceeds_cap;
      // With a combined rule the cap covers rig and tow vehicle together. The rig alone over the cap is excluded
      // even when the travel length is missing; otherwise a missing travel length needs verification.
      const compared = limits.combined ? (c.travelFt || 0) : c.lengthFt;
      if (need && lengthMm(c.lengthFt) > lengthMm(limits.cap)) { no = true; state.notes |= NOTE.cap_excludes; }
      else if (compared && lengthMm(compared) > lengthMm(limits.cap)) { no = true; state.notes |= NOTE.cap_excludes; }
      else if (need && limits.combined && !c.travelFt) caveats |= NOTE.verify_combined;
    }
    if (need && veh > 0) {
      if (limits.combined) {
        // The vehicle maximum includes the tow vehicle. The rig alone over it is excluded, travel length or not.
        if (need > lengthMm(veh)) no = true;
        else if (c.travelFt) { if (lengthMm(c.travelFt) > lengthMm(veh)) no = true; }
        else caveats |= NOTE.verify_combined;
      }
      else if (lengthMm(veh) < need) { conflict = true; state.notes |= NOTE.vehicle_shorter; }
    }
    if (need && drv > 0) {
      if (lengthMm(drv) < need) caveats |= NOTE.driveway_short;
      else if (veh > 0 && drv < veh) caveats |= NOTE.driveway_below_vehicle;
    }
    if (need && limits.warn && !limits.cap) caveats |= NOTE.restriction_text;
    for (const h of c.hookups) {
      const v = h === 'electric' ? e : h === 'water' ? w : s;
      if (v === -1) no = true; else if (v === -2) conflict = true; else if (v === 0) unknown = true;
      else if (h === 'electric') { if (v === 1) state.ampUnknown = true; else if (v > 1) state.ampKnown = true; }
    }
    const verdict = no ? V_NO : conflict ? V_CONFLICT : alternative && !unknown ? V_ALTERNATIVE : unknown ? V_UNKNOWN
      : caveats & NOTE.driveway_short ? V_CONFIRM : caveats ? V_CAVEAT : V_FITS;
    if (verdict === V_CAVEAT || verdict === V_CONFIRM) state.notes |= caveats;
    return verdict;
  }
  const EMPTY_NOTES = Object.freeze([]);
  function suitabilityResult(state, counts, notes, extra) {
    const list = notes ? Object.freeze(NOTE_KEYS.filter(k => notes & NOTE[k])) : EMPTY_NOTES;
    return Object.freeze({state, counts: Object.freeze(counts), qualifying: counts.fits + counts.caveat, notes: list, group: extra ? extra.group : 0, roleUnknown: extra ? extra.roleUnknown : 0});
  }
  // The last answer per listing, for the criteria, evidence and generation it was computed from. Results are frozen,
  // so one surface cannot change another's answer.
  const suitabilityCache = typeof WeakMap === 'function' ? new WeakMap() : null;
  function judge(p, c) {
    const counts = {fits: 0, caveat: 0, confirm: 0, alternative: 0, conflict: 0, unknown: 0, no: 0};
    if (global.KampTrailGunnison?.unknownFit(p,c)) return suitabilityResult('unknown',counts,0);
    if (!p || !Array.isArray(p.site_classes)) return suitabilityResult((Array.isArray(p?.rv_sigs) && p.rv_sigs.length) || p?.site_evidence_legacy ? 'unavailable' : 'no_data', counts, 0);
    if (siteEvidenceGeneration && p.site_evidence_gen && p.site_evidence_gen !== siteEvidenceGeneration) return suitabilityResult('unavailable', counts, 0);
    const limits = p.site_limits || {}, state = {notes: 0, ampKnown: false, ampUnknown: false}, tally = [0, 0, 0, 0, 0, 0, 0];
    let group = 0, roleUnknown = 0, allNotes = 0, qualifyingNotes = 0, confirmNotes = 0, qualifyingAmpKnown = false, qualifyingAmpUnknown = false;
    for (const cls of p.site_classes) {
      if (cls[7] & ROLE_UNKNOWN_FLAG) { roleUnknown += cls[0]; continue; }
      if (cls[7] & GROUP_FLAG) { group += cls[0]; continue; }
      state.notes = 0; state.ampKnown = false; state.ampUnknown = false;
      const v = classVerdict(cls, c, limits, state);
      if (v === V_NONE) continue;
      tally[v] += cls[0];
      allNotes |= state.notes;
      if (v === V_CONFIRM) confirmNotes |= state.notes;
      if (v === V_FITS || v === V_CAVEAT) {
        qualifyingNotes |= state.notes;
        if (state.ampKnown) qualifyingAmpKnown = true;
        if (state.ampUnknown) qualifyingAmpUnknown = true;
      }
    }
    SUITABILITY_ORDER.forEach((k, i) => { counts[k] = tally[i]; });
    const first = tally.findIndex(n => n > 0);
    let notes;
    if (tally[V_FITS] + tally[V_CAVEAT] > 0) {
      notes = qualifyingNotes | (allNotes & NOTES_CAMPGROUND);
      if (qualifyingAmpUnknown) notes |= qualifyingAmpKnown ? NOTE.amperage_mixed : NOTE.amperage_unknown;
    } else if (tally[V_CONFIRM] > 0) notes = (confirmNotes | (allNotes & NOTES_CAMPGROUND)) & ~NOTE.driveway_short;
    else notes = allNotes & (NOTES_EXCLUSION | NOTES_CAMPGROUND);
    return suitabilityResult(first < 0 ? 'no_data' : SUITABILITY_ORDER[first], counts, notes, {group, roleUnknown});
  }
  // One answer for one listing and one rig. Missing or contradictory evidence is never "fits".
  function suitability(p, c = rigCriteria()) {
    if (!suitabilityCache || !c?.cacheKey || !p || typeof p !== 'object') return judge(p, c);
    const hit = suitabilityCache.get(p);
    if (hit && hit.key === c.cacheKey && hit.classes === p.site_classes && hit.limits === p.site_limits && hit.gen === siteEvidenceGeneration
      && hit.own === p.site_evidence_gen && hit.legacy === p.site_evidence_legacy && hit.sigs === p.rv_sigs) return hit.result;
    const result = judge(p, c);
    suitabilityCache.set(p, {key: c.cacheKey, classes: p.site_classes, limits: p.site_limits, gen: siteEvidenceGeneration, own: p.site_evidence_gen,
      legacy: p.site_evidence_legacy, sigs: p.rv_sigs, result});
    return result;
  }
  function suitabilityIncluded(r, c) {
    if (!c?.siteActive) return true;
    if (r.state === 'fits' || r.state === 'caveat') return true;
    return !!c.includeUnknown && ['confirm', 'unknown', 'conflict', 'no_data', 'unavailable'].includes(r.state);
  }
  // A type chosen without a length or hookups: the equipment is named on a visitor site, or the listing's own
  // OpenStreetMap element names the category. Tent searches keep their OpenStreetMap meaning.
  const OSM_RIG_FOR_TYPE = {tent: 'tent', trailer: 'trailer', motorhome: 'rv'};
  function typeNamed(p, type) {
    if (OSM_RIG_FOR_TYPE[type] && rigMatches(p, OSM_RIG_FOR_TYPE[type])) return true;
    if (type === 'tent' || !Array.isArray(p?.site_classes)) return false;
    return p.site_classes.some(cls => !(cls[7] & (ACCESS_FLAGS | GROUP_FLAG | ROLE_UNKNOWN_FLAG)) && ownLimit(cls[1], type) >= 0);
  }
  const RIG_TYPE_NAMES = {all: 'rig', tent: 'tent', trailer: 'travel trailer', fifth_wheel: 'fifth wheel', motorhome: 'motorhome', truck_camper: 'truck camper', pop_up: 'pop-up camper', camper_van: 'camper van'};
  const SUITABILITY_NOTES = {
    amperage_unknown: 'Electric amperage is not listed.',
    amperage_mixed: 'Some of these sites list electric amperage and some do not.',
    driveway_below_vehicle: 'Some driveways are shorter than the listed vehicle length.',
    driveway_short: 'Some driveways are shorter than your rig.',
    verify_combined: 'This campground limits combined length with the tow vehicle. Add your travel length in My rig to check.',
    restriction_text: 'The campground publishes a vehicle restriction. Read it before you go.',
    site_exceeds_cap: 'A site lists more than the campground limit. The campground limit applies.',
    cap_excludes: 'The campground limit is shorter than your rig.',
    vehicle_shorter: 'A site lists a shorter vehicle length than its equipment length.',
    access: 'Some sites are walk-in, boat-in, hike-in or tent-only.'
  };
  function rigTypeLabel(type) { const name = t(RIG_TYPE_NAMES[RIG_TYPES.includes(type) ? type : 'all']); return name[0].toUpperCase() + name.slice(1); }
  // One wording for every surface.
  // opts.lengthText shows the rig length in the visitor's display unit ("35 ft", "10.668 m"). Default: feet.
  function suitabilityText(r, c, opts = {}) {
    const length = c.lengthFt ? (opts.lengthText || t('{length} ft', {length: lengthFeetLabel(c.lengthFt)})) : '', n = r.qualifying;
    const hookups = c.hookups.map(h => t({electric: 'electric', water: 'water', sewer: 'sewer'}[h])).join(' + ');
    const typeName = c.type === 'all' || c.type === 'tent' ? '' : t(RIG_TYPE_NAMES[c.type]);
    let text;
    if (r.state === 'fits' || r.state === 'caveat') {
      text = length
        ? (typeName ? t(n === 1 ? '{n} site lists {length} or more for a {type}' : '{n} sites list {length} or more for a {type}', {n, length, type: typeName})
          : t(n === 1 ? '{n} site lists {length} or more' : '{n} sites list {length} or more', {n, length}))
        : hookups ? t(n === 1 ? '{n} site lists {hookups}' : '{n} sites list {hookups}', {n, hookups})
          : t(n === 1 ? '{n} site listed' : '{n} sites listed', {n});
      if (length && hookups) text += ' ' + t('with {hookups}, on the same site', {hookups});
      text += '.';
      // Sites whose driveway is shorter than the rig are counted apart, never in the documented count.
      if (r.counts.confirm) text += ' ' + t(r.counts.confirm === 1 ? '{n} more site needs confirmation: its driveway is shorter than your rig.' : '{n} more sites need confirmation: their driveways are shorter than your rig.', {n: r.counts.confirm});
    } else if (r.state === 'confirm') {
      const m = r.counts.confirm;
      text = typeName ? t(m === 1 ? '{n} site lists {length} or more for a {type}, but its driveway is shorter than your rig. Confirm with the campground.' : '{n} sites list {length} or more for a {type}, but their driveways are shorter than your rig. Confirm with the campground.', {n: m, length, type: typeName})
        : t(m === 1 ? '{n} site lists {length} or more, but its driveway is shorter than your rig. Confirm with the campground.' : '{n} sites list {length} or more, but their driveways are shorter than your rig. Confirm with the campground.', {n: m, length});
    } else if (r.state === 'alternative') text = t('Lists {length} for other equipment. {type} limits unknown.', {length, type: typeName ? typeName[0].toUpperCase() + typeName.slice(1) : t('Rig')});
    else if (r.state === 'conflict') text = t('Sources disagree for this rig. Confirm with the campground.');
    else if (r.state === 'unknown') text = typeName ? t('No documented {type} length or hookups for this search.', {type: typeName}) : t('No documented length or hookups for this search.');
    else if (r.state === 'no') text = length ? (typeName ? t('No site lists {length} or more for a {type}.', {length, type: typeName}) : t('No site lists {length} or more.', {length})) : hookups ? t('No site lists {hookups}.', {hookups}) : t('No matching sites listed.');
    else if (r.state === 'unavailable') text = t('Campsite details are unavailable. Reconnect to update.');
    else text = t('No campsite details from Recreation.gov.');
    const notes = r.notes.filter(k => SUITABILITY_NOTES[k]).map(k => t(SUITABILITY_NOTES[k]));
    return [text, ...notes].join(' ');
  }
  // What the card says about a campground's sites, with no rig chosen. Visitor drive-in RV sites only.
  function siteSummary(p) {
    if (!Array.isArray(p?.site_classes)) return null;
    let rv = 0, longest = 0, roleUnknown = 0, group = 0, access = 0;
    for (const cls of p.site_classes) {
      if (cls[7] & ROLE_UNKNOWN_FLAG) { roleUnknown += cls[0]; continue; }
      if (cls[7] & GROUP_FLAG) { group += cls[0]; continue; }
      if (cls[7] & ACCESS_FLAGS) { access += cls[0]; continue; }
      rv += cls[0]; longest = Math.max(longest, ...cls[1]);
    }
    return {rv, longest, roleUnknown, group, access, total: p.site_count || 0};
  }
  const ELEVATION_SOURCE='https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer';
  const elevationNumber=n=>typeof n==='number'&&Number.isFinite(n)&&n>=-500&&n<=9000;
  const ELEVATION_STATES=new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));
  function elevationDate(d){
    // Retrieval is an actual UTC instant, not a local date or a normalized impossible date.
    if(typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|\+00:00)$/.test(d))return false;
    const parsed=new Date(d);
    return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,19)===d.slice(0,19);
  }
  const elevationObject=o=>!!o&&typeof o==='object'&&!Array.isArray(o);
  function coordinateKey(coordinates){
    if(!Array.isArray(coordinates)||coordinates.length<2||!coordinates.slice(0,2).every(Number.isFinite)||Math.abs(coordinates[0])>180||Math.abs(coordinates[1])>90)return null;
    const fixed=n=>{const s=n.toFixed(7);return s==='-0.0000000'?'0.0000000':s;};
    return fixed(coordinates[1])+','+fixed(coordinates[0]);
  }
  function validElevationManifest(d){
    return elevationObject(d)&&d.version===1&&/^[a-f0-9]{24}$/.test(d.snapshot_id)&&elevationDate(d.generated_at)&&d.source?.url===ELEVATION_SOURCE&&d.source?.units==='metres'&&d.source?.interpolation==='RSP_BilinearInterpolation'&&elevationObject(d.states)&&Object.keys(d.states).length<=50&&Object.entries(d.states).every(([code,s])=>ELEVATION_STATES.has(code)&&elevationObject(s)&&s.url===`snapshots/${d.snapshot_id}/${code}.json`&&/^[a-f0-9]{64}$/.test(s.sha256)&&Number.isInteger(s.count)&&s.count>=0&&s.count<=100000);
  }
  function validElevationState(d,code,snapshot){
    if(!elevationObject(d)||d.version!==1||d.state!==code||!ELEVATION_STATES.has(code)||!/^[a-f0-9]{24}$/.test(d.snapshot_id)||(snapshot&&d.snapshot_id!==snapshot)||!elevationObject(d.records)||Object.keys(d.records).length>100000)return false;
    return Object.entries(d.records).every(([id,r])=>{
      if(!id||id.length>200||!elevationObject(r)||typeof r.coordinate_key!=='string'||!elevationDate(r.retrieved_at)||r.source?.url!==ELEVATION_SOURCE||r.source?.sample_url!==ELEVATION_SOURCE+'/getSamples'||r.source?.units!=='metres'||r.source?.interpolation!=='RSP_BilinearInterpolation'||r.source?.horizontal_crs!=='EPSG:4326')return false;
      const parts=r.coordinate_key.split(',').map(Number);
      if(parts.length!==2||coordinateKey([parts[1],parts[0]])!==r.coordinate_key)return false;
      if(r.status==='unknown')return r.elevation_m===null;
      return r.status==='known'&&elevationNumber(r.elevation_m)&&coordinateKey([r.sample_coordinates?.lng,r.sample_coordinates?.lat])===r.coordinate_key;
    });
  }
  function elevationInfo(feature){
    const e=feature?.properties?.elevation;
    return elevationObject(e)&&elevationNumber(e.m)&&elevationDate(e.d)&&typeof e.k==='string'&&e.k===coordinateKey(feature.geometry?.coordinates)?{m:e.m,k:e.k,d:e.d}:null;
  }
  function attachElevation(feature,sidecars){
    feature.properties.elevation=null;
    const p=feature.properties,key=coordinateKey(feature.geometry?.coordinates);
    for(const id of [p.id,...(p.legacy_ids||[])])for(const d of sidecars){
      const r=d?.records?.[id];
      if(!r||r.coordinate_key!==key)continue;
      if(r.status==='known'&&elevationNumber(r.elevation_m))p.elevation={m:r.elevation_m,k:key,d:r.retrieved_at};
      return;
    }
  }
  function elevationRange(f={}){
    const present=v=>v!==null&&v!==undefined&&v!=='';
    const min=present(f.elevationMin)?f.elevationMin:null,max=present(f.elevationMax)?f.elevationMax:null;
    return{min,max,active:min!==null||max!==null,valid:(min===null||elevationNumber(min))&&(max===null||elevationNumber(max))&&(min===null||max===null||min<=max)};
  }
  function elevationToMetres(value,unit='ft'){return typeof value==='number'&&Number.isFinite(value)?Math.round((unit==='m'?value:value*.3048)*1e6)/1e6:null;}
  function elevationFromMetres(value,unit='ft'){return typeof value==='number'&&Number.isFinite(value)?Math.round((unit==='m'?value:value/.3048)*1e6)/1e6:null;}
  function elevationText(feature,unit='ft'){
    const e=elevationInfo(feature), i18n=global.KampTrailI18n;
    if(!e)return i18n?.t('Elevation unknown') || 'Elevation unknown';
    const params={height:Math.round(elevationFromMetres(e.m,unit)).toLocaleString(i18n?.locale() || 'en-US'),unit:unit==='m'?'m':'ft',date:e.d.slice(0,10)};
    return i18n?.t('Approx. elevation {height} {unit} · USGS 3DEP · retrieved {date}',params) || `Approx. elevation ${params.height} ${params.unit} · USGS 3DEP · retrieved ${params.date}`;
  }
  // One pass over the listings for one set of filters (2.61.0, Codex review 2026-12-17). Every listing that passes
  // the filters other than the rig is judged once, then lands in at most one of three lists:
  //   matches       listed now
  //   unknown       left out only because its evidence is unknown or conflicting (listed with "include unknown")
  //   alternatives  lists the length only for other equipment: the collapsed group, never counted as a match
  // options.matchesOnly skips the other two lists. A listing is judged on its own, so a subset of these lists (the
  // listings in view, say) is the same as the lists for that subset.
  function filterBuckets(sites, filters = {}, options = {}) {
    const elevation=elevationRange(filters);
    const forecast=global.KampTrailForecast,forecastActive=filters.forecastMinC!=null||filters.forecastMaxC!=null,forecastNow=forecast?.effectiveNow();
    const rig = rigCriteria(filters), matchesOnly = options.matchesOnly === true;
    const legacyRig = filters.rigSize && filters.rigSize !== 'all' && !RIG_TYPES.includes(filters.rigSize) ? filters.rigSize : null;
    const entryOnly = ['overnight-parking','rest-areas','dump-stations','free-dump-stations','rv-water'].includes(filters.entryLayer);
    const discovery = global.KampTrailDiscovery?.active(filters) ? global.KampTrailDiscovery : null;
    const amenities = Array.isArray(filters.amenities) && filters.amenities.length ? filters.amenities : null;
    const matches = [], unknown = [], alternatives = [];
    if (entryOnly) return {matches, unknown, alternatives};
    for (const site of sites) {
      const p=site.properties;
      // Entry intent selects only the retained record's own publisher. Member evidence never promotes a match.
      if (filters.catalogueSource === 'blm' && p.source !== 'Bureau of Land Management') continue;
      if (filters.catalogueSource === 'corps' && !(p.managing_agency === 'US Army Corps of Engineers' && String(p.id).startsWith('ridb:'))) continue;
      if(forecastActive&&(!forecast||!forecast.matches(site,filters,forecastNow)))continue;
      if(elevation.active){const e=elevationInfo(site);if(!elevation.valid||!e||(elevation.min!==null&&e.m<elevation.min)||(elevation.max!==null&&e.m>elevation.max))continue;}
      if (filters.cost && filters.cost !== 'all' && p.fee_status !== filters.cost) continue;
      if (filters.type && filters.type !== 'all' && p.type !== filters.type) continue;
      // A rig value from before 2.61.0 that is not a type (the OSM 'rv' category, or anything unrecognized) keeps its
      // old meaning: the listing's own OpenStreetMap rig tags. It never widens to "any". Tent keeps its OSM meaning.
      if (legacyRig && !rigMatches(p, legacyRig)) continue;
      if (rig.type === 'tent' && !rigMatches(p, 'tent')) continue;
      // No UI sets this. The bundled value is an unattributed surface label (paved, gravel, dirt), never visitor approach difficulty.
      if (filters.roadDifficulty && filters.roadDifficulty !== 'all' && p.road_difficulty !== filters.roadDifficulty) continue;
      if (amenities && !amenityMatches(p, amenities, filters)) continue;
      if (discovery) {if(!discovery.matches(p,filters))continue;} else if(+filters.minRating>0)continue;
      // Rig type, length and hookups: one engine. A type alone needs the equipment named.
      if (!rig.siteActive) {
        if (rig.type === 'all' || rig.type === 'tent' || typeNamed(p, rig.type)) matches.push(site);
        continue;
      }
      // A listing with no site classes is "no_data" or "unavailable": unknown, never an alternative.
      if (!Array.isArray(p.site_classes)) {
        if (rig.includeUnknown) matches.push(site); else if (!matchesOnly) unknown.push(site);
        continue;
      }
      const state = suitability(p, rig).state;
      if (state === 'fits' || state === 'caveat') matches.push(site);
      else if (state === 'confirm' || state === 'unknown' || state === 'conflict' || state === 'no_data' || state === 'unavailable') {
        if (rig.includeUnknown) matches.push(site); else if (!matchesOnly) unknown.push(site);
      }
      else if (state === 'alternative' && !matchesOnly) alternatives.push(site);
    }
    return {matches, unknown, alternatives};
  }
  function applyFilters(sites, filters = {}, options = {}) {
    return options.alternatives ? filterBuckets(sites, filters).alternatives : filterBuckets(sites, filters, {matchesOnly: true}).matches;
  }
  // Campgrounds that list the length only for other equipment: a separate, collapsed group (Codex, 2026-12-16).
  // They pass every other filter, and they are never counted as matches.
  function suitabilityAlternatives(sites, filters = {}) { return filterBuckets(sites, filters).alternatives; }
  // Refresh health: which sources are current, stale, or failing. Pure, so the About dialog and tests share it.
  function summarizeHealth(h, now = Date.now()) {
    if (!h || h.version !== 1 || !h.sources) return null;
    const DAY = 86400000, limit = (+h.stale_after_days || 45) * DAY, issues = [];
    const day = iso => iso ? String(iso).slice(0, 10) : null;
    const rows = Object.entries(h.sources).filter(([, s]) => !s.retired_by).map(([id, s]) => {
      const scopes = Object.values(s.scopes || {}), n = scopes.length;
      const failed = scopes.filter(x => x.outcome === 'failed').length, skipped = scopes.filter(x => x.outcome === 'skipped').length;
      const stale = scopes.filter(x => !x.last_success || now - Date.parse(x.last_success) > limit).length;
      let status = 'current';
      if (n && failed === n) status = 'failing'; else if (stale) status = 'stale'; else if (failed) status = 'partial';
      const where = n > 1 ? (k => `${k} of ${n} states`) : (() => '');
      let note = '';
      if (status === 'failing') note = 'The last refresh failed. Saved data is shown.';
      else if (stale) note = `Older than ${Math.round(limit / DAY)} days${n > 1 ? ' in ' + where(stale) : ''}.`;
      if (failed && status !== 'failing') note += `${note ? ' ' : ''}Last refresh failed${n > 1 ? ' in ' + where(failed) : ''}. Saved data is shown.`;
      if (skipped) note += `${note ? ' ' : ''}Not refreshed in the last run${n > 1 ? ' in ' + where(skipped) : ''}.`;
      if (id === 'services_extracts' && Array.isArray(s.coverage_states)) note += (note ? ' ' : '')+t('Expanded extracts cover {count} of 50 states. Dates describe source extracts.',{count:s.coverage_states.length});
      if (status !== 'current') issues.push(s.label || id);
      return {id, label: s.label || id, oldest: day(s.oldest_success), newest: day(s.newest_success), status, note};
    });
    const c = (h.run && h.run.counts) || {};
    const runFailed = !!h.run && !c.fresh && (c.failed || 0) > 0;
    return {degraded: runFailed || rows.some(r => r.status === 'failing' || r.status === 'stale'), runFailed, lastRun: h.run ? day(h.run.started) : null, runCounts: c, rows, issues};
  }

  // 2.67.0: which state a listing is in, and its nearest listed city, for search results.
  // A listing's state files are download boxes, so a listing near a border sits in two or three of them and
  // the file a record came from is not its state. The build reads the state from Census boundaries and
  // publishes only the listings whose state differs from their nearest city's state (site-states.json).
  // The browser repeats the nearest-city step and applies those exceptions, so the two must choose the same city.
  // Nearest means least great-circle distance. Points are compared as unit vectors on the sphere: the larger
  // dot product is the nearer point, at any distance and latitude. The sines and cosines come from a fixed
  // series that uses only + - * /, which every engine computes identically. Math.sin and Math.cos are not
  // required to. An exact tie keeps the first city in the list.
  function fixedTrig(degrees) {
    // Sine and cosine of half the angle (at most 90 degrees), then the double-angle identities.
    const h = degrees * 0.008726646259971648, h2 = h * h;
    let sin = h, cos = 1, st = h, ct = 1;
    for (let k = 1; k <= 12; k++) { ct = -ct * h2 / ((2 * k - 1) * (2 * k)); cos += ct; st = -st * h2 / ((2 * k) * (2 * k + 1)); sin += st; }
    return [2 * sin * cos, 1 - 2 * sin * sin];
  }
  function unitVector(lat, lng) {
    const [sinLat, cosLat] = fixedTrig(lat), [sinLng, cosLng] = fixedTrig(lng);
    return [cosLat * cosLng, cosLat * sinLng, sinLat];
  }
  const placeVectors = new WeakMap();
  function vectorsOf(places) {
    let table = placeVectors.get(places);
    if (!table || table.length !== places.length * 3) {
      table = new Float64Array(places.length * 3);
      places.forEach((p, i) => { const v = validNumber(p?.lat) && validNumber(p?.lng) ? unitVector(p.lat, p.lng) : [NaN, NaN, NaN]; table[i * 3] = v[0]; table[i * 3 + 1] = v[1]; table[i * 3 + 2] = v[2]; });
      placeVectors.set(places, table);
    }
    return table;
  }
  function nearestPlace(places, lat, lng) {
    if (!Array.isArray(places) || !validNumber(lat) || !validNumber(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
    const table = vectorsOf(places), [x, y, z] = unitVector(lat, lng);
    let best = -1, most = -Infinity;
    for (let i = 0, k = 0; k < table.length; i++, k += 3) {
      const dot = x * table[k] + y * table[k + 1] + z * table[k + 2];
      if (dot > most) { most = dot; best = i; }
    }
    if (best < 0) return null;
    const place = places[best];
    return {place, miles: identityMeters({lat, lng}, {lat: place.lat, lng: place.lng}) / 1609.344};
  }
  const SITE_STATE_CODES = new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));
  // [west, south, east, north] in degrees, on the globe, with a real width and height.
  const validBox = box => Array.isArray(box) && box.length === 4 && box.every(validNumber)
    && box[0] >= -180 && box[2] <= 180 && box[1] >= -90 && box[3] <= 90 && box[0] < box[2] && box[1] < box[3];
  // A state file is used only when every part of it is sound: recognized state codes (or "outside"), ids that are
  // non-blank strings, no id assigned to two states, and a sound bounding box for each of the 50 states.
  // {partial: true} is for test fixtures with a few states only. It drops the "all 50" rule and nothing else.
  // The app and the release build never pass it.
  function validSiteStates(data, {partial = false} = {}) {
    if (!data || data.version !== 1 || typeof data.catalogue !== 'string' || !/^[0-9a-f]{64}$/.test(data.catalogue)) return false;
    const groups = data.exceptions, boxes = data.boxes;
    if (!groups || typeof groups !== 'object' || Array.isArray(groups) || !boxes || typeof boxes !== 'object' || Array.isArray(boxes)) return false;
    if (!Object.entries(boxes).every(([code, box]) => SITE_STATE_CODES.has(code) && validBox(box))) return false;
    if (!partial && [...SITE_STATE_CODES].some(code => !Object.hasOwn(boxes, code))) return false;
    const seen = new Set();
    for (const [key, ids] of Object.entries(groups)) {
      if ((key !== 'outside' && !SITE_STATE_CODES.has(key)) || !Array.isArray(ids)) return false;
      for (const id of ids) { if (typeof id !== 'string' || !id.trim() || id !== id.trim() || seen.has(id)) return false; seen.add(id); }
    }
    return true;
  }
  // Returns a function: (id, lat, lng, near) => {state, near}. state is a two-letter code, '' for a listing outside
  // every state boundary, or null when no sound state file was given. near is nearestPlace's answer, computed here
  // unless the caller passes one it already has. possible(id, lat, lng, state) is a cheap test that never searches
  // the city list: false means the listing is certainly not in that state.
  function siteStateResolver(data, places, options) {
    const known = validSiteStates(data, options), byId = new Map();
    if (known) for (const [key, ids] of Object.entries(data.exceptions)) for (const id of ids) byId.set(id, key === 'outside' ? '' : key);
    const resolve = (id, lat, lng, found) => {
      const near = found === undefined ? nearestPlace(places, lat, lng) : found, key = String(id);
      return {near, state: !known ? null : byId.has(key) ? byId.get(key) : near ? near.place.state : null};
    };
    resolve.known = known;
    resolve.possible = (id, lat, lng, state) => {
      if (!known) return true;
      const key = String(id);
      if (byId.has(key)) return byId.get(key) === state;
      const box = data.boxes[state];
      return !!box && lng >= box[0] && lng <= box[2] && lat >= box[1] && lat <= box[3];
    };
    return resolve;
  }
  // "south fork campground, wy" asks for a name in one state. A comma always marks the state. Without a comma,
  // a full state name at the end counts, and a two-letter code counts only after two or more other words,
  // because "or", "in", "me" and "ok" are also words in campground names. "RV" is the exception: "rv la" is read like
  // "r.v. la", which is three words. Other short first words ("El", "La", "Mt") begin place names, so they keep the rule.
  // "Albany, N.Y." is "Albany, NY". Only two single letters after the last comma that together are a state code (or DC)
  // are joined. Everything else, a name with initials or a city's other name included, stays as typed.
  function plainState(query, stateNames) {
    const text = String(query), hit = text.match(/^(.*\S.*),\s*([a-z])\s*\.?\s*([a-z])[\s.]*$/i);
    if (!hit) return text;
    const code = (hit[2] + hit[3]).toUpperCase();
    return code === 'DC' || Object.hasOwn(stateNames, code) ? hit[1] + ', ' + code : text;
  }
  function stateQualifier(query, stateNames, normalize) {
    query = plainState(query, stateNames);
    const names = Object.entries(stateNames).map(([code, name]) => [code, normalize(name)]);
    const find = (text, codes) => { const key = normalize(text); if (!key) return null; const hit = names.find(([code, name]) => name === key || (codes && code.toLowerCase() === key)); return hit ? hit[0] : null; };
    const comma = String(query).lastIndexOf(',');
    if (comma > 0) { const state = find(String(query).slice(comma + 1), true), name = normalize(String(query).slice(0, comma)); return state && name ? {name, state} : null; }
    // A state's own name is that state, not a name in a shorter one: "West Virginia" is not "west" in Virginia.
    if (find(query, false)) return null;
    const words = normalize(query).split(' ').filter(Boolean);
    for (const take of [3, 2, 1]) {
      if (words.length <= take) continue;
      const state = find(words.slice(-take).join(' '), take === 1 && (words.length >= 3 || words[0] === 'rv'));
      if (state) return {name: words.slice(0, -take).join(' '), state};
    }
    return null;
  }
  // Reviewed shared pins (docs/audit/2.74.2-shared-pins.md). Presentation only.
  // A source update that changes either name or point disables grouping for that pair.
  const sharedPins = [
    {group: 4, together: false, note: "This area and the campground share a pin. The pin does not identify a dispersed campsite.", records: [["ridb:261713", "Penitente Canyon Campground", -106.28002, 37.84181], ["blm-area:1697", "Penitente Canyon", -106.28002, 37.84181]]},
    {group: 10, together: true, note: "This area and the campground share a pin. The pin does not identify a dispersed campsite.", records: [["ridb:10000167", "Tail Race Campground", -110.0609, 42.0244], ["blm-area:14717", "Tailrace Camp Area", -110.0609, 42.0244]]},
    {group: 12, together: false, note: "Three BLM records share this pin. The number of campsites is unverified.", records: [["blm-site:5fa25416-e492-455a-ba1f-80ed716f677c", "BLACK BLUFF RAPIDS", -110.475376, 47.910732], ["blm-site:dbfc0320-99a4-46ea-ab3d-49b63a0dff0e", "BLACK BLUFF RAPIDS", -110.475376, 47.910732], ["blm-site:f98c112c-badb-4c3d-9c55-2bc03823613f", "BLACK BLUFF RAPIDS", -110.475376, 47.910732]]},
    {group: 15, together: true, note: "Two records describe this campground. Check the other record for its own fees and reviews.", records: [["ridb:235138", "LITTLE RESERVOIR CAMPGROUND", -112.489831, 38.26139], ["osm:node:2344691927", "Little Reservoir Rec Site", -112.489831, 38.26139]]},
    {group: 16, together: false, note: "Day use and overnight camping are separate. Check the fee for your activity.", records: [["ridb:10041410", "Painted Rock Petroglyph Campground", -113.04543, 33.02437], ["ridb:202059", "Painted Rock Petroglyph Site and Campground", -113.04543, 33.02437]]},
    {group: 17, together: true, note: "This area and the campground share a pin. The pin does not identify a dispersed campsite.", records: [["ridb:10000305", "Burro Creek Campground", -113.45188, 34.53605], ["blm-area:591", "Burro Creek Recreation Site", -113.45188, 34.53605]]},
    {group: 18, together: true, note: "This area and the campground share a pin. The pin does not identify a dispersed campsite.", records: [["ridb:10086109", "Virgin River Canyon Recreation Area", -113.79346, 36.951117], ["blm-area:587", "Virgin River Canyon Recreation Area (P)", -113.79346, 36.951117]]},
    {group: 19, together: true, note: "Two records describe this campground. Check the other record for its own fees and reviews.", records: [["ridb:10000330", "Wild Cow Springs Campground", -113.86918, 35.0613], ["ridb:2046", "Wild Cow Springs Campground", -113.86918, 35.0613]]},
    {group: 30, together: true, note: "Two records describe this campground. Check the other record for its own fees and reviews.", records: [["ridb:14901", "Crowley Lake Campground", -118.768, 37.569], ["ridb:10007462", "Crowley Lake Campground", -118.768, 37.569]]},
    {group: 53, together: true, note: "Two records describe this campground. Check the other record for its own fees and reviews.", records: [["ridb:274261", "Cripple Creek Campground", -146.647849, 65.27618], ["ridb:10325233", "Cripple Creek Campground", -146.647849, 65.27618]]},
  ];
  const pinById = new Map();
  for(const pin of sharedPins)for(const record of pin.records)pinById.set(record[0],{pin,record});
  function reviewedPin(row){
    const p=row?.properties||row, match=pinById.get(p?.id);
    if(!match||p.name!==match.record[1])return null;
    const [lng,lat]=row.geometry?.coordinates||[row.lng,row.lat];
    if(!Number.isFinite(lng)||!Number.isFinite(lat)||+lng.toFixed(6)!==match.record[2]||+lat.toFixed(6)!==match.record[3])return null;
    return match.pin;
  }
  function savedPinMate(site,stops){
    const pin=reviewedPin(site);
    return !!pin?.together&&stops.some(stop=>stop.id!==site.properties.id&&reviewedPin(stop.feature)===pin);
  }
  // Run after filters. If only one record matches or has loaded, it stays visible.
  function displayPins(rows, get=x=>x, alternatives=null){
    const found=new Set();
    for(const row of rows){
      const item=get(row), pin=reviewedPin(item);
      if(pin?.together)found.add((item.properties||item).id);
    }
    if(found.size<2)return rows;
    const hidden=new Set();
    for(const pin of sharedPins){
      const [[primary],[other]]=pin.records;
      if(pin.together&&found.has(primary)&&found.has(other)){
        hidden.add(other);
        alternatives?.set(other,primary);
      }
    }
    return hidden.size?rows.filter(row=>{const item=get(row);return !hidden.has((item.properties||item).id);}):rows;
  }
  global.DataQuality={savedPinMate,displayPins,reviewedPin,groupCamp,notCampingArea,lastDay,temporaryPlace,nearestPlace,fixedTrig,validSiteStates,siteStateResolver,plainState,stateQualifier,IDENTITY_EARTH_RADIUS_M,IDENTITY_AUTOMATIC_MAX_METERS,identityMeters,withinMeters,overLimitText,filterBuckets,typeNamed,setDestinationLedger,destinationGeneration,destination,routeEligibility,mergeDeclared,declaredFaults,accessRestriction,drivable,routingAction,lengthFeetLabel,RIG_TYPES,rigCriteria,suitability,suitabilityIncluded,suitabilityText,suitabilityAlternatives,siteSummary,rigTypeLabel,setSiteEvidenceGeneration,validSiteClasses,USFS_CAMPGROUND_TYPES,RIDB_AMENITY_URL,USFS_SITE_URL,ridbFacilityIds,validRIDBAmenities,attachRIDBAmenities,validUSFSSiteAmenities,attachUSFSSiteAmenities,ELEVATION_SOURCE,coordinateKey,validElevationManifest,validElevationState,elevationInfo,attachElevation,elevationRange,elevationToMetres,elevationFromMetres,elevationText,version:'2.77.0',FILTER_AMENITIES,OSM_AMENITY_TAG,OSM_RIG_TAG,RIG_CATEGORIES,rigEvidence,rigFilterSet,rigMatches,rigLine,attachRigCheck,amenityEvidence,amenityFilterSets,amenityMatches,amenityFilterReason,campsiteRigActive,mergeFeeEvidence,publicationCandidates,withheldMembers,validIdentityHosts,identityOptions,summarizeHealth,attachSiteDetails,normalizeFeature,cleanAndDedupeGeoJSON,applyFilters,getLatLng,classifyCampingRecord};
  if(typeof module !== 'undefined' && module.exports)module.exports=global.DataQuality;
})(typeof window !== 'undefined' ? window : globalThis);
