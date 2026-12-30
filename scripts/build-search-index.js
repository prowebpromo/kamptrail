#!/usr/bin/env node
'use strict';

// Build campsite-name discovery from the same publishable records as the map.
// No geocoding, name invention, or provider calls occur in this build.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
require('./build-record-overrides.js').build();
const DataQuality = require('../data-quality.js');
const History = require('../listing-history.js');

function featureIds(feature) {
  const p = feature.properties;
  return [...new Set([p.id, ...(p.legacy_ids || [])].filter(id => id != null && id !== '').map(String))];
}

// The old [length, hookup bits, count] signature from site classes, so a page cached before 2.61.0 keeps working.
function legacySignature(classes){
  const out=new Map();
  for(const [count,eq,veh,,e,w,s,flags] of classes){if(flags&32)continue;const len=Math.max(0,...eq)||(veh>0?veh:0),bits=(e>0?1:0)|(w>0?2:0)|(s>0?4:0),key=len+','+bits;out.set(key,(out.get(key)||0)+count);}
  return [...out].map(([k,n])=>[...k.split(',').map(Number),n]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
}
// One published row. The browser identity check builds the same row from map listings.
function listingRow(feature, quality = DataQuality, states = []) {
  const [lng, lat] = feature.geometry.coordinates;
  const p=feature.properties,m={f:p.fee_status,t:p.type};
  // a: amenities with campground-wide evidence. s: amenities named on individual Recreation.gov campsite records.
  const amenity=quality.amenityFilterSets?quality.amenityFilterSets(p):{g:p.amenities||[],s:[]};
  if(amenity.g.length)m.a=amenity.g;
  if(amenity.s.length)m.s=amenity.s;
  // r: rig categories with present own-source evidence, exactly what the Tents and Trailers filters match (2.34.0).
  const rig=quality.rigFilterSet?quality.rigFilterSet(p):(p.rig_friendly||[]);
  if(rig.length)m.r=rig;
  if(p.road_difficulty)m.d=p.road_difficulty;
  if(typeof p.open_status==='string'&&p.open_status.trim()&&p.open_status.trim().toLowerCase()!=='none')m.o=p.open_status.trim().toLowerCase().slice(0,80);
  if(p.rating!==null)m.q=p.rating;
  // g: the pre-2.61.0 length signature, kept for one release for pages cached before 2.61.0.
  // c, k: the Recreation.gov facility whose 2.61.0 site evidence this listing uses, and that evidence's generation
  // (docs/DESIGN_2.61.0_SUITABILITY.md). The evidence itself is read from ridb-sites.json, one copy for every surface.
  if(p.rv_sigs?.length)m.g=p.rv_sigs;
  if(Array.isArray(p.site_classes)){m.c=String(p.facility_id);m.g=legacySignature(p.site_classes);if(!m.g.length)delete m.g;if(p.site_evidence_gen)m.k=p.site_evidence_gen;}
  // x: access wording kinds from the listing's own agency record (2.60.2). Lists use it to withhold drive times.
  const access=quality.accessRestriction?quality.accessRestriction(p):null;if(access)m.x=access.kinds;
  // h: a Scout, church, YMCA, 4-H or retreat camp whose public access is not confirmed (2.70.0).
  if(p.group_camp)m.h=p.group_camp.kind;
  // b: a BLM scenic road with camping along it. The pin is not a campsite (2.73.3).
  if(p.scenic_road)m.b=1;
  const elevation=quality.elevationInfo(feature);if(elevation)m.e=elevation;
  return {id:p.id,legacy_ids:(p.legacy_ids||[]).filter(id=>id!==p.id),name:p.name,states,lat,lng,m};
}

function buildSearchIndex(collections, quality = DataQuality, siteDetails = null, elevationSnapshots = [], preferredIds = null, previousHosts = null, amenitySidecars = {}, history = null, declaredHosts = null) {
  if (history) History.validateHistory(history);
  // Amenity evidence is attached exactly as the map attaches it, so search and route filters match the popup.
  const attachAmenities = feature => {
    if (amenitySidecars.ridb) quality.attachRIDBAmenities(feature, amenitySidecars.ridb);
    if (amenitySidecars.usfs) quality.attachUSFSSiteAmenities(feature, amenitySidecars.usfs);
  };
  const separateAgencies = new Set();
  const agencyIdentity = {independentAgencyIds:preferredIds, separateAgencies};
  const input = [];
  const stateById = new Map();
  for (const {state, geojson} of collections) {
    if (!/^[A-Z]{2}$/.test(state)) throw new Error(`Invalid source state: ${state}`);
    if (geojson?.type !== 'FeatureCollection' || !Array.isArray(geojson.features)) {
      throw new Error(`${state} is not a GeoJSON FeatureCollection`);
    }
    const active = geojson.features.map(raw => History.filterActiveFeature(raw, history)).filter(Boolean);
    // Own overnight campsite records corroborate a Recreation.gov record's own facility type.
    const options = {state, ...agencyIdentity, ...(siteDetails ? {siteDetails} : {}), ...(amenitySidecars.ridb ? {amenityDetails:amenitySidecars.ridb} : {})};
    for (const raw of quality.publicationCandidates(active,options)) {
      const feature = quality.normalizeFeature(raw, options);
      if (!feature) continue;
      if(siteDetails)quality.attachSiteDetails(feature,siteDetails);
      attachAmenities(feature);
      input.push(feature);
      for (const id of featureIds(feature)) {
        if (!stateById.has(id)) stateById.set(id, new Set());
        stateById.get(id).add(state);
      }
    }
  }

  // Members of unclassified hosts stay withheld across state files.
  const withheldMembers = quality.withheldMembers ? new Set(collections.flatMap(({state, geojson}) => [...quality.withheldMembers(geojson.features.map(raw=>History.filterActiveFeature(raw,history)).filter(Boolean), {state, ...(siteDetails ? {siteDetails} : {}), ...(amenitySidecars.ridb ? {amenityDetails:amenitySidecars.ridb} : {})})])) : null;
  const cleaned = quality.cleanAndDedupeGeoJSON({type:'FeatureCollection', features:input}, {...agencyIdentity, ...(preferredIds ? {preferredIds} : {}), ...(previousHosts ? {previousHosts} : {}), ...(siteDetails ? {siteDetails} : {}), ...(amenitySidecars.ridb ? {amenityDetails:amenitySidecars.ridb} : {}), ...(withheldMembers ? {withheldMembers} : {}), ...(declaredHosts?.size ? {declaredHosts} : {})});
  // A declared member that can no longer lend facts safely (moved, or now in conflict) stops the build. The last
  // published catalogue stays until a person has looked. The browser applies the same guard and takes no facts.
  const unsafe = cleaned.features.filter(feature => feature.properties.declared_review?.length);
  if (unsafe.length) throw new Error('Declared merge needs review before publication: ' + unsafe.slice(0, 5).map(feature => feature.properties.declared_review.map(row => `${row.source_record_id} into ${feature.properties.id} (${row.reasons.join('; ')})`).join(', ')).join(' | '));
  const sites = cleaned.features.map(feature => {
    quality.attachElevation(feature,elevationSnapshots);
    attachAmenities(feature);
    // Rig conflict check for an OSM host joined to a Recreation.gov facility by alias, as the map attaches it.
    if(siteDetails&&quality.attachRigCheck)quality.attachRigCheck(feature,siteDetails);
    const states = new Set();
    // An OpenStreetMap element is filed under every state whose download box contains it, so one near a border
    // sits in two state files. A member the ledger merged in does not lend those states to an agency host:
    // Au Train Lake in Michigan is not also in Wisconsin.
    const lent = id => id !== feature.properties.id && id.startsWith('osm:') && declaredHosts?.get(id) === feature.properties.id;
    for (const id of featureIds(feature)) {
      if (lent(id)) continue;
      for (const state of stateById.get(id) || []) states.add(state);
    }
    if (!states.size) throw new Error(`No source snapshot found for ${feature.properties.id}`);
    return listingRow(feature, quality, [...states].sort());
  });
  // Keep a saved link on its surviving published host after its source stops contributing.
  // These links never appear in current source membership, amenities, or map admission.
  const canonicals = new Set(sites.map(site => site.id));
  const currentIds = new Set(sites.flatMap(site => [site.id, ...site.legacy_ids]));
  const reserved = History.reservedIds(history);
  const missing = new Map([...(previousHosts || [])].filter(([id, host]) =>
    canonicals.has(host) && !currentIds.has(id) && !reserved.has(id)));
  // A source still in a snapshot must pass the ordinary membership and continuity gates.
  if (missing.size) for (const {geojson} of collections) for (const {properties} of geojson.features) {
    if (!properties) continue;
    missing.delete(properties.id);
    for (const id of properties.source_ids || []) missing.delete(id);
    for (const id of properties.legacy_ids || []) missing.delete(id);
  }
  // A declared merge whose two listings are both published must have been applied. Anything else is a
  // record that sits inside another listing, which the ledger does not cover, so the build stops.
  if (declaredHosts?.size) {
    const hostOf = new Map(sites.flatMap(site => [site.id, ...site.legacy_ids].map(id => [id, site.id])));
    for (const [absorbed, host] of declaredHosts) {
      if (hostOf.has(absorbed) && hostOf.has(host) && hostOf.get(absorbed) !== hostOf.get(host)) throw new Error(`Declared merge not applied: ${absorbed} is in ${hostOf.get(absorbed)}, ${host} is in ${hostOf.get(host)}`);
      if (hostOf.has(absorbed) && hostOf.get(absorbed) === hostOf.get(host) && hostOf.get(host) !== host) throw new Error(`Declared merge elected the wrong host: ${absorbed} and ${host} are in ${hostOf.get(host)}`);
    }
  }
  const links = [...missing].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  sites.sort((a,b) => a.name.localeCompare(b.name, 'en') || a.id.localeCompare(b.id, 'en'));
  return {version:1, filter_version:1, community_version:1, elevation_version:1, amenity_version:1,
    ...(separateAgencies.size ? {independent_agencies:[...separateAgencies].sort()} : {}),
    ...(links.length ? {redirects:Object.fromEntries(links)} : {}),
    ...(history ? {history_sha256:crypto.createHash('sha256').update(History.serializeHistory(history)).digest('hex')} : {}), sites};
}

function readElevationSnapshots(directory){
  const root=path.join(directory,'elevation'),file=path.join(root,'index.json');
  if(!fs.existsSync(file))return [];
  const manifest=JSON.parse(fs.readFileSync(file,'utf8'));
  if(!DataQuality.validElevationManifest(manifest))throw new Error('Invalid elevation manifest');
  return Object.entries(manifest.states).map(([code,entry])=>{
    // Manifest validation restricts the relative path to snapshots/<id>/<state>.json.
    const bytes=fs.readFileSync(path.join(root,entry.url));
    if(bytes.length>24000000||crypto.createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw new Error('Elevation snapshot checksum mismatch: '+code);
    const d=JSON.parse(bytes.toString('utf8'));
    if(!DataQuality.validElevationState(d,code,manifest.snapshot_id)||Object.keys(d.records).length!==entry.count)throw new Error('Invalid elevation snapshot: '+code);
    return d;
  });
}

// Hash only stable coordinate identity; fee and terrain enrichment cannot rotate weather.
function coordinateIndex(sites) {
  const seen=new Set();
  const rows=sites.map(row=>{
    const key=DataQuality.coordinateKey([row.lng,row.lat]);
    if(typeof row.id!=='string'||!row.id||seen.has(row.id)||!key||!Array.isArray(row.states)||!row.states.length)throw new Error('Invalid coordinate catalogue row');
    seen.add(row.id);return[row.id,key,[...new Set(row.states)].sort()];
  }).sort((a,b)=>Buffer.compare(Buffer.from(a[0],'utf8'),Buffer.from(b[0],'utf8')));
  return{version:1,sha256:crypto.createHash('sha256').update(JSON.stringify(rows),'utf8').digest('hex'),count:rows.length};
}

// The reviewed merge ledger: absorbed listing id to host listing id. See docs/RELEASE_2.60.4.md.
function readDeclaredHosts(directory) {
  const file = path.join(directory, 'identity-merges.json');
  if (!fs.existsSync(file)) return null;
  return require('./build-identity-merges.js').declaredHosts(JSON.parse(fs.readFileSync(file, 'utf8')));
}

// Canonical IDs in the committed index. Records keyed by them (reviews, saved stops) must keep resolving.
function publishedIds(directory) {
  const file = path.join(directory, 'search-index.json');
  if (!fs.existsSync(file)) return null;
  const sites = JSON.parse(fs.readFileSync(file, 'utf8')).sites;
  return Array.isArray(sites) ? new Set(sites.map(site => site.id)) : null;
}

// Alias to canonical ID in the committed index, so an alias stays with its listing across rebuilds.
function publishedHosts(directory) {
  const file = path.join(directory, 'search-index.json');
  if (!fs.existsSync(file)) return null;
  const index = JSON.parse(fs.readFileSync(file, 'utf8')), sites = index.sites;
  const hosts = new Map(Object.entries(index.redirects || {}));
  if (Array.isArray(sites)) for (const site of sites) for (const alias of site.legacy_ids || []) hosts.set(alias, site.id);
  return hosts;
}

// options.order reorders the sorted state files and options.features reorders each state's records.
// Both exist so tests can prove the published rows do not depend on read order. Builds use neither.
function buildFromDirectory(directory, options = {}) {
  const historyPath=path.join(directory,'withdrawn.json');
  const history=fs.existsSync(historyPath)?History.validateHistory(JSON.parse(fs.readFileSync(historyPath,'utf8'))):{version:1,listings:[]};
  const files = fs.readdirSync(directory).filter(name => /^[A-Z]{2}_merged\.geojson$/.test(name)).sort();
  if (files.length !== 50) {
    throw new Error(`Expected 50 saved state snapshots; found ${files.length}. Search index was not replaced.`);
  }
  const detailsFile=path.join(directory,'ridb-sites.json');
  const detailsData=fs.existsSync(detailsFile)?JSON.parse(fs.readFileSync(detailsFile,'utf8')):null;
  const siteDetails=detailsData?.facilities||null;
  // The index rows carry the generation of the site evidence they were built from.
  DataQuality.setSiteEvidenceGeneration(null);
  if(siteDetails&&detailsData.evidence===3&&typeof detailsData.generation==='string')for(const rec of Object.values(siteDetails))if(rec&&typeof rec==='object')rec._gen=detailsData.generation;
  const sidecar=(name,valid)=>{const file=path.join(directory,name);if(!fs.existsSync(file))return null;const data=JSON.parse(fs.readFileSync(file,'utf8'));if(!valid(data))throw new Error('Invalid amenity evidence: '+name);return data;};
  const amenitySidecars={ridb:sidecar('ridb-amenities.json',DataQuality.validRIDBAmenities),usfs:sidecar('usfs-site-amenities.json',DataQuality.validUSFSSiteAmenities)};
  // Agency records (USFS, BLM) load beside each state snapshot, so search must index them too.
  const sourceHashes={};
  const readSource=name=>{
    const raw=fs.readFileSync(path.join(directory,name));
    sourceHashes['data/campsites/'+name.replaceAll('\\','/')]=crypto.createHash('sha256').update(raw).digest('hex');
    return JSON.parse(raw.toString('utf8'));
  };
  const result=buildSearchIndex((options.order ? options.order([...files]) : files).map(name => {
    const state = name.slice(0,2);
    const geojson = readSource(name);
    const agencyFile = path.join(directory, 'agency', `${state}.geojson`);
    if (fs.existsSync(agencyFile)) {
      const agency = readSource('agency/'+`${state}.geojson`);
      if (agency?.type === 'FeatureCollection' && Array.isArray(agency.features)) geojson.features = [...geojson.features, ...agency.features];
    }
    if (options.features) geojson.features = options.features([...geojson.features]);
    return {state, geojson};
  }),DataQuality,siteDetails,readElevationSnapshots(directory),publishedIds(directory),publishedHosts(directory),amenitySidecars,history,options.declaredHosts===undefined?readDeclaredHosts(directory):options.declaredHosts);
  result.source_sha256=sourceHashes;
  return result;
}

// Builds everything, then replaces the published files. A build that stops, for a declared merge that needs
// review or for any other reason, replaces nothing: the last good catalogue stays as it was.
let BOUNDS=null;
function stateCounts(sites) {
  const {loadBoundaries,stateOf}=require('./build-site-states.js');BOUNDS||=loadBoundaries();
  const counts=new Map();
  for(const site of sites){const state=stateOf(site,BOUNDS);if(state)counts.set(state,(counts.get(state)||0)+1);}
  return counts;
}
function publish(directory, options = {}) {
  const historyPath=path.join(directory,'withdrawn.json');
  const history=fs.existsSync(historyPath)?History.validateHistory(JSON.parse(fs.readFileSync(historyPath,'utf8'))):{version:1,listings:[]};
  const result = buildFromDirectory(directory, options);
  if (!result.sites.length) throw new Error('No publishable campsites found. Search index was not replaced.');
  const indexText = JSON.stringify(result) + '\n';
  // Everything that could fail is computed before the first file is touched.
  const hostsText = JSON.stringify({...require('./build-identity-hosts.js').identityHosts(indexText,readDeclaredHosts(directory)),history_sha256:result.history_sha256})+'\n';
  const coordinateText = JSON.stringify(coordinateIndex(result.sites))+'\n';
  const stateIndex=path.join(directory,'index.json');
  let metadataText=null;
  if(fs.existsSync(stateIndex)){
    const metadata=JSON.parse(fs.readFileSync(stateIndex,'utf8'));
    metadata.history_sha256=result.history_sha256;
    metadata.source_sha256=result.source_sha256;
    if (result.independent_agencies) metadata.independent_agencies=result.independent_agencies;
    else delete metadata.independent_agencies;
    if(Array.isArray(metadata.states)){
      // Every listing counts once, in the state whose Census boundary holds its point, so the counts add up to the
      // number of listings. A row's own states say which files to load, and a listing can need two (2.69.0).
      const counts=stateCounts(result.sites);
      metadata.states=metadata.states.map(row=>({...row,count:counts.get(row.state)||0}));
      metadata.total_sites=metadata.states.reduce((total,row)=>total+row.count,0);
      if(metadata.total_sites!==result.sites.length)throw new Error(`State counts add up to ${metadata.total_sites} for ${result.sites.length} listings. Run scripts/assign-campsite-states.js first.`);
    }
    metadataText=JSON.stringify(metadata,null,2)+'\n';
  }
  // All new files are written beside the old ones first. Then the old ones are set aside and the new ones moved
  // in. If any step fails, every file already replaced is put back and the leftovers are removed, so the
  // directory never holds a new index beside an old host map.
  const output = path.join(directory, 'search-index.json');
  const outputs = [[historyPath, History.serializeHistory(history)], [output, indexText],
    // Canonical hosts for the browser, so the map elects the same listing ids as this index.
    [path.join(directory,'identity-hosts.json'), hostsText], ...(metadataText!==null?[[stateIndex, metadataText]]:[]), [path.join(directory,'coordinate-index.json'), coordinateText]];
  const io = options.fs || fs, moved = [];
  try {
    for (const [file, text] of outputs) io.writeFileSync(file+'.tmp', text);
    for (const [file] of outputs) {
      const existed = io.existsSync(file);
      if (existed) io.renameSync(file, file+'.previous');
      moved.push([file, existed]);
      io.renameSync(file+'.tmp', file);
    }
  } catch (error) {
    for (const [file, existed] of moved.reverse()) {
      try { if (existed && fs.existsSync(file+'.previous')) { fs.rmSync(file, {force: true}); fs.renameSync(file+'.previous', file); } else if (!existed) fs.rmSync(file, {force: true}); } catch { /* reported below */ }
    }
    for (const [file] of outputs) fs.rmSync(file+'.tmp', {force: true});
    throw new Error('Publishing stopped and the previous files were restored: ' + error.message);
  }
  for (const [file] of outputs) fs.rmSync(file+'.previous', {force: true});
  return {result, bytes: fs.statSync(output).size};
}

if (require.main === module) {
  const directory = path.resolve(__dirname, '../data/campsites');
  try {
    const {result, bytes} = publish(directory);
    console.log(`Indexed ${result.sites.length.toLocaleString('en-US')} publishable campsites from 50 state snapshots and agency records (${bytes.toLocaleString('en-US')} bytes).`);
  } catch (error) {
    console.error(`Campsite search index build failed: ${error.message}`);
    process.exitCode = 1;
  }
}

module.exports = {buildSearchIndex, listingRow, buildFromDirectory, readDeclaredHosts, publish, readElevationSnapshots, coordinateIndex, publishedIds, publishedHosts};
