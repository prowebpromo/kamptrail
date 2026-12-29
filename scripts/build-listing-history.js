#!/usr/bin/env node
'use strict';
// Freeze old published identities as dated historical notices, never as current advice.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const History=require('../listing-history');
const DQ=require('../data-quality');
// BLM primitive campsite points are refreshed by their own fetcher, so they have their own health scope.
const sourceOf=id=>id.startsWith('osm:')?'osm':id.startsWith('ridb:')?'ridb':id.startsWith('usfs:')?'usfs':id.startsWith('blm-site:')?'blm_sites':/^blm(?:-area)?:/.test(id)?'blm':null;
function recordId(feature){
  const p=feature?.properties||{};
  if(p.facility_id!=null)return `ridb:${p.facility_id}`;
  if(p.osm_id!=null&&p.osm_type)return `osm:${p.osm_type}:${p.osm_id}`;
  return p.id!=null?String(p.id):null;
}
function successfulScopes(health){
  const start=Date.parse(health?.run?.started),result=new Set();
  if(!Number.isFinite(start))return result;
  for(const [source,entry] of Object.entries(health.sources||{}))for(const [state,row] of Object.entries(entry.scopes||{}))
    if(row.outcome==='fresh'&&Date.parse(row.last_attempt)>=start&&Date.parse(row.last_success)>=start)result.add(`${source}:${state}`);
  return result;
}
function ownRecords(records,id){return records.filter(row=>recordId(row.feature)===id);}
function sourceDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z)?$/.test(value)||!Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,10)!==value.slice(0,10))return null;
  return value;
}
function evidence(rows,id){
  const dates=[],urls=[];
  for(const {feature} of rows){
    const p=feature.properties||{},retrieved=sourceDate(p.source_retrieved_at||p.retrieved_at),updated=sourceDate(p.source_updated_at||p.osm_timestamp||p.LastUpdatedDate);
    const date={source_record_id:id,retrieved_at:retrieved,updated_at:updated};
    if(!dates.some(row=>JSON.stringify(row)===JSON.stringify(date)))dates.push(date);
    const fallback=id.startsWith('osm:')?`https://www.openstreetmap.org/${id.split(':')[1]}/${id.split(':')[2]}`
      :id.startsWith('ridb:')?`https://www.recreation.gov/camping/campgrounds/${id.slice(5)}`:null;
    const value=p.source_url||fallback;
    if(value){let u;try{u=new URL(value);}catch{throw Error('Invalid old source URL '+id);}
      if(!['https:','http:'].includes(u.protocol)||u.username||u.password)throw Error('Unsafe old source URL '+id);
      if(!urls.some(row=>row.url===value))urls.push({source_record_id:id,url:value});}
  }
  if(!dates.length)dates.push({source_record_id:id,retrieved_at:null,updated_at:null});
  return {source_dates:dates,source_urls:urls};
}
// A real calendar date written YYYY-MM-DD, in the years 2000 to 2999. Words such as "pending" are not a review
// date. The year range is the same in scripts/fetch_blm_recreation_sites.py, so both parsers agree on every value.
const reviewDate=value=>typeof value==='string'&&/^2\d{3}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
// Ids an owner review has cleared to leave the BLM primitive campsite capture.
function reviewedRemovals(root){
  const file=path.join(root,'data/sources/blm-sites-reviewed-removals.json');
  if(!fs.existsSync(file))return new Set();
  const data=JSON.parse(fs.readFileSync(file,'utf8'));
  if(data?.version!==1||!Array.isArray(data.removed))throw Error('Invalid reviewed removals file');
  for(const row of data.removed)if(!row||typeof row.id!=='string'||!/^blm-site:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(row.id)||!['reason','reviewed_by','reviewed_at'].every(key=>typeof row[key]==='string'&&row[key].trim())||!reviewDate(row.reviewed_at))throw Error('Invalid reviewed removal entry');
  return new Set(data.removed.map(row=>row.id));
}
// Ids whose point is outside all 50 states (scripts/assign-campsite-states.js).
function outsideStates(root){
  const file=path.join(root,'data/sources/outside-50-states.json');
  if(!fs.existsSync(file))return new Set();
  return new Set(require('./assign-campsite-states.js').validateLog(JSON.parse(fs.readFileSync(file,'utf8'))).listings.map(row=>row.id));
}
// Ledger hosts a person has approved for archiving while a member is still published.
function hostRetirements(root){
  const file=path.join(root,'data/campsites/identity-review-holds.json');
  if(!fs.existsSync(file))return new Set();
  return new Set((require('./build-identity-merges.js').validateHolds(JSON.parse(fs.readFileSync(file,'utf8'))).host_retirements||[]).map(row=>row.host));
}
function buildHistory({previousIndex,currentIndex,priorHistory={version:1,listings:[]},previousRecords=[],currentRecords=[],scopes=new Set(),archivedAt,reviewedRemovals:cleared=new Set(),outside=new Set(),declaredHosts=new Map(),hostRetirements=new Set()}){
  History.validateHistory(priorHistory);
  if(!Array.isArray(previousIndex?.sites)||!Array.isArray(currentIndex?.sites))throw Error('Invalid history build index');
  const result={version:1,listings:structuredClone(priorHistory.listings)},reserved=History.historyMap(priorHistory);
  const currentCanonicals=new Set(currentIndex.sites.map(row=>row.id));
  // A listing the reviewed ledger merged into another is not archived: its id is a member of the host and keeps resolving there.
  const currentHost=new Map(currentIndex.sites.flatMap(row=>(row.legacy_ids||[]).map(id=>[id,row.id])));
  const mergedAway=id=>declaredHosts.has(id)&&currentHost.get(id)===declaredHosts.get(id);
  const redirectedIds = new Map();
  for (const [id, host] of Object.entries(previousIndex.redirects || {})) {
    if (!redirectedIds.has(host)) redirectedIds.set(host, []);
    redirectedIds.get(host).push(id);
  }
  const publishable=id=>ownRecords(currentRecords,id).some(row=>{const normalized=DQ.normalizeFeature(row.feature,{state:row.state});return normalized&&normalized.properties.camping_classification==='campsite';});
  for(const site of previousIndex.sites){
    if(reserved.has(site.id)||currentCanonicals.has(site.id)||mergedAway(site.id))continue;
    // A ledger host that leaves the catalogue while a declared member is still publishable is never archived
    // on its own: archiving reserves the host and every alias for good, and the member would vanish with it.
    // Nothing is written until a person records the retirement in data/campsites/identity-review-holds.json.
    const activeMembers=[...declaredHosts].filter(([member,host])=>host===site.id&&publishable(member)).map(([member])=>member);
    if(activeMembers.length&&!hostRetirements.has(site.id))throw Error('Ledger host left the catalogue while its member is still published; review before archiving: '+site.id+' (member '+activeMembers.join(', ')+')');
    const source=sourceOf(site.id),old=ownRecords(previousRecords,site.id),now=ownRecords(currentRecords,site.id);
    // An archived id is never reactivated. A BLM point's GlobalID can change, and a point can be held for a
    // passing fault, so one that leaves the catalogue is archived only after a review names it.
    if(source==='blm_sites'&&!cleared.has(site.id))throw Error('BLM primitive campsite left the catalogue without a review; nothing archived: '+site.id);
    if(!source||!old.length)throw Error('Missing original own source evidence for '+site.id);
    // A record outside the 50 states is still in its source. The boundary, not a source refresh, retires it.
    const left=outside.has(site.id);
    const states=[...new Set(old.map(row=>row.state).filter(Boolean))];
    const needed=['usfs','blm','blm_sites'].includes(source)?[`${source}:US`]:states.map(state=>`${source}:${state}`);
    if(!left&&(!needed.length||needed.some(scope=>!scopes.has(scope))))throw Error('Source refresh not successful for lost listing '+site.id);
    if(!left&&now.some(row=>{
      const normalized=DQ.normalizeFeature(row.feature,{state:row.state});
      return normalized&&normalized.properties.camping_classification==='campsite';
    }))throw Error('Current own record remains publishable; fix identity merge instead of archiving '+site.id);
    // The own record's end date, when it is why the record can no longer be published.
    const ended=now.map(row=>row.feature.properties).find(p=>DQ.temporaryPlace(p,String(p.name||'').trim())&&DQ.lastDay(p.end_date));
    const provenance={source_dates:[],source_urls:[]};
    for(const id of [site.id,...(site.legacy_ids||[])]){
      const own=evidence(ownRecords(previousRecords,id),id);
      provenance.source_dates.push(...own.source_dates);provenance.source_urls.push(...own.source_urls);
    }
    result.listings.push({id:site.id,legacy_ids:[...(site.legacy_ids||[]),...(redirectedIds.get(site.id)||[])],name:site.name,lat:site.lat,lng:site.lng,
      states:[...site.states],...provenance,reason:left||now.length?'no_longer_in_current_catalogue':'source_absent_latest_feed',...(left?{note:'outside_50_states'}:{}),...(!left&&ended?{source_end_date:DQ.lastDay(ended.end_date)}:{}),archived_at:archivedAt});
  }
  // Never alter/reactivate prior historical rows, even when their source reappears.
  History.validateHistory(result);
  for(const prior of priorHistory.listings)if(JSON.stringify(result.listings.find(row=>row.id===prior.id))!==JSON.stringify(prior))throw Error('Historical listing changed '+prior.id);
  return result;
}
function sourcePaths(names){return names.filter(name=>/^data\/opencampingmap\/[A-Z]{2}\.geojson$/.test(name)||/^data\/campsites\/[A-Z]{2}(?:\(1\))?\.geojson$/.test(name)||/^data\/campsites\/agency\/[A-Z]{2}\.geojson$/.test(name));}
function readRecords(names,read){
  const records=[];
  for(const name of sourcePaths(names)){
    if(name.includes('(1)')&&names.includes(name.replace('(1)','')))continue;
    const data=JSON.parse(read(name));
    if(!Array.isArray(data.features))throw Error('Invalid source collection '+name);
    const state=path.basename(name).slice(0,2);
    for(const feature of data.features)records.push({feature,state});
  }
  return records;
}
function buildFromCheckout({root,baselineRoot=root,baseRef,previousIndexPath,output,archivedAt}){
  if(!/^[A-Za-z0-9_./-]+$/.test(baseRef)||baseRef.startsWith('-'))throw Error('Invalid baseline revision');
  const git=(...args)=>execFileSync('git',args,{cwd:baselineRoot,encoding:'utf8',maxBuffer:64*1024*1024});
  const names=git('ls-tree','-r','--name-only',baseRef,'data/opencampingmap','data/campsites').trim().split('\n');
  const currentNames=[];
  for(const dir of ['data/opencampingmap','data/campsites','data/campsites/agency'])if(fs.existsSync(path.join(root,dir)))for(const name of fs.readdirSync(path.join(root,dir)))currentNames.push(`${dir}/${name}`);
  const historyPath=path.join(root,'data/campsites/withdrawn.json');
  const prior=fs.existsSync(historyPath)?JSON.parse(fs.readFileSync(historyPath,'utf8')):{version:1,listings:[]};
  if(names.includes('data/campsites/withdrawn.json')){
    const committed=History.validateHistory(JSON.parse(git('show',`${baseRef}:data/campsites/withdrawn.json`)));
    const currentHistory=History.historyMap(prior);
    for(const row of committed.listings)if(JSON.stringify(currentHistory.get(row.id))!==JSON.stringify(row))throw Error('Committed historical listing missing or changed '+row.id);
  }
  const previous=JSON.parse(previousIndexPath?fs.readFileSync(previousIndexPath,'utf8'):git('show',`${baseRef}:data/campsites/search-index.json`));
  const current=JSON.parse(fs.readFileSync(path.join(root,'data/campsites/search-index.json'),'utf8'));
  const health=JSON.parse(fs.readFileSync(path.join(root,'data/health.json'),'utf8'));
  const result=buildHistory({previousIndex:previous,currentIndex:current,priorHistory:prior,
    previousRecords:readRecords(names,name=>git('show',`${baseRef}:${name}`)),currentRecords:readRecords(currentNames,name=>fs.readFileSync(path.join(root,name),'utf8')),
    scopes:successfulScopes(health),archivedAt,reviewedRemovals:reviewedRemovals(root),outside:outsideStates(root),declaredHosts:require('./build-search-index.js').readDeclaredHosts(path.join(root,'data/campsites'))||new Map(),hostRetirements:hostRetirements(root)});
  fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output+'.tmp',History.serializeHistory(result));fs.renameSync(output+'.tmp',output);
  return result;
}
if(require.main===module){
  try{
    const args=process.argv.slice(2),opts={root:path.resolve(__dirname,'..'),baseRef:'HEAD',archivedAt:new Date().toISOString()};
    for(let i=0;i<args.length;i+=2){const key={'--root':'root','--baseline-root':'baselineRoot','--base-ref':'baseRef','--previous-index':'previousIndexPath','--output':'output','--archived-at':'archivedAt'}[args[i]];if(!key||!args[i+1])throw Error('Invalid history builder option');opts[key]=args[i+1];}
    opts.root=path.resolve(opts.root);opts.output=path.resolve(opts.output||path.join(opts.root,'data/campsites/withdrawn.json'));
    const result=buildFromCheckout(opts);console.log(`Historical listings: ${result.listings.length}; reserved identities: ${History.reservedIds(result).size}.`);
  }catch(error){console.error('Listing history build failed: '+error.message);process.exitCode=1;}
}
module.exports={outsideStates,hostRetirements,buildHistory,buildFromCheckout,successfulScopes,readRecords,recordId,reviewedRemovals,reviewDate};
