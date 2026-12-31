'use strict';
// Facts for the free-camping pages, read from each listing's own source record by exact id. Values from an absorbed
// or nearby record are never used. A missing value stays missing. It is never read as a no.
const fs = require('node:fs'), path = require('node:path');
const root = path.resolve(__dirname, '..');
function loadRecords() {
  const out = new Map();
  for (const [dir, pattern] of [['data/campsites', /^[A-Z]{2}_merged\.geojson$/], ['data/campsites/agency', /^[A-Z]{2}\.geojson$/]])
    for (const file of fs.readdirSync(path.join(root, dir)).filter(f => pattern.test(f)).sort())
      for (const f of JSON.parse(fs.readFileSync(path.join(root, dir, file), 'utf8')).features)
        if (!out.has(f.properties.id)) out.set(f.properties.id, f.properties);
  return out;
}

const FS = 'Forest Service', BLM = 'BLM', NPS = 'National Park Service', ACE = 'Army Corps of Engineers', FWS = 'U.S. Fish and Wildlife Service', BOR = 'Bureau of Reclamation';
// {group, name}: the group is for page totals, the name is shown on the row. Spelling variants of one agency share a name.
function manager(record) {
  const raw = String(record.operator || record.agency || '').replace(/^=+/, '').replace(/[:,]?\s*\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}.*$/, '').replace(/\s+/g, ' ').trim();
  if (!raw) return record.source === 'Bureau of Land Management' ? {group: BLM, name: BLM} : null;
  if (/^(?:n\/a|usa|unknown|main\.gov|national forest|united states department of agriculture|usda|dnr|georgia)$/i.test(raw)) return null;
  if (/\bBLM\b|bureau of lands?\b(?! recl)/i.test(raw) || /^bureau oo land/i.test(raw)) return {group: BLM, name: BLM};
  if (/bureau of reclamation/i.test(raw)) return {group: BOR, name: BOR};
  if (/army corps|\bUSACE\b|\bACOE\b/i.test(raw)) return {group: ACE, name: ACE};
  if (/fish (?:&|and) wildlife service|national wildlife refuge/i.test(raw)) return {group: FWS, name: /refuge/i.test(raw) ? raw : FWS};
  if (/forest serv|\bUSFS\b|\bNFS\b|forestry service|national (?:forest|forrest|fore$|forr)|\bNFs?\b|national grassland|ranger (?:district|station)|basin management unit|mount rogers national/i.test(raw)) {
    const name = raw.split(';')[0]
      .replace(/^.*\((.*\bNF)\)$/, '$1')
      .replace(/^(?:(?:U\.?S\.?(?:DA)?|United States(?: Department of Agriculture)?|National|Northwest)?[ -]*Forest Serv(?:ice|ie)|USFS|USDA|Visit|American Land and L[a-z]+ for)[ ,-]*/i, '')
      .replace(/[, ]+(?:[A-Z][\w.]+(?: (?:and|&) | )?)+Ranger Districts?.*$/, '').replace(/\bNF\b/, 'National Forest').replace(/National Fore$/, 'National Forests')
      .replace(/(National Forests?) (?:Recreation|Service)$/, '$1').replace(/-Long Cane$/, '').trim();
    return {group: FS, name: /National (?:Forests?|Grassland)|\bNFs\b|Management Unit|Mount Rogers/.test(name) && !/^National Forests?$/.test(name) ? name : FS};
  }
  if (/national parks? service|^NPS$|national park$|(?:glen canyon|delaware water gap|chickasaw) (?:national recreation area|NRA)/i.test(raw))
    return {group: NPS, name: /^(?:u\.?s\.? |united states )?national parks? service$|^NPS$/i.test(raw) ? NPS : raw.replace(/^National Park Service - /, '').replace(/ \(National Park Service\)$/, '')};
  if (/^iowa dnr$/i.test(raw)) return {group: 'other', name: 'Iowa DNR'};
  return {group: 'other', name: raw};
}

// An end date in the source marks something that stops existing on that day, such as an event camp.
const isTemporary = record => Boolean(record && record.end_date);
const DAY_USE = /^(?:full day|day[ -]use(?: only)?)\.?$/i;
// Row notes stay short. The state page explains once what they mean for a vehicle.
// A shelter, tent site or cabin whose own description puts it on a trail, or a site the source tags as backcountry.
const ON_FOOT = /\b(?:hike[- ]?in|walk[- ]?in|[Tt]rail(?:head)?|\(AT\)|backpack(?:ing|ers?)?)\b/;
const SHELTER = /\b(?:shelters?|tent ?sites?|lean-?tos?)\b/i;
function footAccess(record) {
  if (record.backcountry === 'yes') return 'Backcountry';
  if (/\b(?:shelters?|tent ?sites?|lean-?tos?|cabin|campsites?)\b/i.test(record.name || '') && ON_FOOT.test(record.description || '')) return 'Hike-in';
  return '';
}
function facts(record) {
  if (!record) return {manager: null, notes: [], rv: null, dayUse: false, permit: false, onFoot: false};
  const notes = [], limit = String(record.stay_limit || record.maxstay || '').replace(/\s+/g, ' ').trim(), dayUse = DAY_USE.test(limit);
  if (dayUse) notes.push('The source lists this as day use. Overnight camping not confirmed.');
  else if (limit && limit.length <= 90 && /[a-z]/i.test(limit)) notes.push('Stay limit: ' + limit.replace(/^(?:stay limit(?: is|:)?|camping is limited to) /i, '').replace(/[.]+$/, ''));
  const foot = dayUse ? '' : footAccess(record);
  if (foot) notes.push(foot);
  else if (!dayUse && SHELTER.test(record.name || '')) notes.push('Vehicle access not confirmed');
  const rvValue = String(record.caravans || record.motorhome || '').toLowerCase();
  const rv = rvValue === 'no' ? 'no' : /^(?:yes|designated)$/.test(rvValue) ? 'yes' : null;
  if (rv) notes.push(rv === 'yes' ? 'RVs: yes' : 'RVs: no');
  const permit = record.access === 'permit';
  if (permit) notes.push('Permit needed');
  if (record.access === 'customers') notes.push('Customers only');
  const season = String(record.season || '').replace(/\s+/g, ' ').trim();
  if (/ to |year[ -]?round|-/i.test(season) && season.length <= 45) notes.push('Season: ' + season.replace(/[.]+$/, ''));
  return {manager: manager(record), notes, rv, dayUse, permit, onFoot: Boolean(foot), limit: limit && !dayUse ? limit : ''};
}
module.exports = {loadRecords, manager, facts, isTemporary};
