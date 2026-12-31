/* Campsite loading, source normalization, map markers, and recovery. */
(function () {
  'use strict';
  const t = (key, params) => (typeof window !== 'undefined' ? window.KampTrailI18n : globalThis.KampTrailI18n)?.t(key, params) ?? String(key).replace(/\{([a-zA-Z0-9_]+)\}/g, (token, name) => Object.hasOwn(params || {}, name) ? String(params[name]) : token);
  const uiLabel = (kind,value) => (typeof window !== 'undefined' ? window.KampTrailI18n : globalThis.KampTrailI18n)?.label(kind,value) ?? value;
  const state={allCampsites:[],loadedStates:new Set(),loading:new Map(),failed:new Map(),index:null,clusterGroup:null,config:{},map:null,markers:new Map()};
  // Each box covers its state's whole Census boundary, because a listing is filed only in its own state (2.69.0).
  // Alaska and Hawaii keep narrower boxes: their boundaries cross the date line or reach far out to sea.
  const STATE_BOUNDS = {
    'AL': { s: 30.1, w: -88.5, n: 35.1, e: -84.8 },
    'AK': { s: 51.2, w: -179.1, n: 71.4, e: -129.9 },
    'AZ': { s: 31.3, w: -114.9, n: 37.1, e: -109.0 },
    'AR': { s: 33.0, w: -94.7, n: 36.5, e: -89.6 },
    'CA': { s: 32.5, w: -124.5, n: 42.1, e: -114.1 },
    'CO': { s: 36.9, w: -109.1, n: 41.1, e: -102.0 },
    'CT': { s: 40.9, w: -73.8, n: 42.1, e: -71.7 },
    'DE': { s: 38.4, w: -75.8, n: 39.9, e: -74.9 },
    'FL': { s: 24.3, w: -87.7, n: 31.1, e: -79.9 },
    'GA': { s: 30.3, w: -85.7, n: 35.1, e: -80.7 },
    'HI': { s: 18.9, w: -160.2, n: 22.2, e: -154.8 },
    'ID': { s: 41.9, w: -117.3, n: 49.1, e: -111.0 },
    'IL': { s: 36.9, w: -91.6, n: 42.6, e: -87.0 },
    'IN': { s: 37.7, w: -88.1, n: 41.8, e: -84.7 },
    'IA': { s: 40.3, w: -96.7, n: 43.6, e: -90.1 },
    'KS': { s: 36.9, w: -102.1, n: 40.1, e: -94.5 },
    'KY': { s: 36.4, w: -89.6, n: 39.2, e: -81.9 },
    'LA': { s: 28.8, w: -94.1, n: 33.1, e: -88.7 },
    'ME': { s: 42.9, w: -71.1, n: 47.5, e: -66.8 },
    'MD': { s: 37.8, w: -79.5, n: 39.8, e: -74.9 },
    'MA': { s: 41.1, w: -73.6, n: 42.9, e: -69.8 },
    'MI': { s: 41.6, w: -90.5, n: 48.4, e: -82.1 },
    'MN': { s: 43.4, w: -97.3, n: 49.4, e: -89.4 },
    'MS': { s: 30.1, w: -91.7, n: 35.0, e: -88.0 },
    'MO': { s: 35.9, w: -95.8, n: 40.7, e: -89.0 },
    'MT': { s: 44.3, w: -116.1, n: 49.1, e: -104.0 },
    'NE': { s: 39.9, w: -104.1, n: 43.1, e: -95.3 },
    'NV': { s: 35.0, w: -120.1, n: 42.1, e: -114.0 },
    'NH': { s: 42.6, w: -72.6, n: 45.4, e: -70.5 },
    'NJ': { s: 38.7, w: -75.6, n: 41.4, e: -73.8 },
    'NM': { s: 31.3, w: -109.1, n: 37.1, e: -103.0 },
    'NY': { s: 40.4, w: -79.8, n: 45.1, e: -71.7 },
    'NC': { s: 33.7, w: -84.4, n: 36.6, e: -75.4 },
    'ND': { s: 45.9, w: -104.1, n: 49.1, e: -96.5 },
    'OH': { s: 38.4, w: -84.9, n: 42.4, e: -80.5 },
    'OK': { s: 33.6, w: -103.1, n: 37.1, e: -94.4 },
    'OR': { s: 41.9, w: -124.8, n: 46.3, e: -116.4 },
    'PA': { s: 39.7, w: -80.6, n: 42.6, e: -74.6 },
    'RI': { s: 41.0, w: -72.0, n: 42.1, e: -71.0 },
    'SC': { s: 31.9, w: -83.4, n: 35.3, e: -78.4 },
    'SD': { s: 42.4, w: -104.1, n: 46.0, e: -96.4 },
    'TN': { s: 34.9, w: -90.4, n: 36.7, e: -81.6 },
    'TX': { s: 25.8, w: -106.7, n: 36.6, e: -93.5 },
    'UT': { s: 36.9, w: -114.1, n: 42.1, e: -109.0 },
    'VT': { s: 42.7, w: -73.5, n: 45.1, e: -71.4 },
    'VA': { s: 36.5, w: -83.7, n: 39.5, e: -75.1 },
    'WA': { s: 45.5, w: -124.9, n: 49.1, e: -116.9 },
    'WV': { s: 37.2, w: -82.7, n: 40.7, e: -77.7 },
    'WI': { s: 42.4, w: -92.9, n: 47.4, e: -86.2 },
    'WY': { s: 40.9, w: -111.1, n: 45.1, e: -104.0 }
  };  const defaults=()=>({cost:'all',type:'all',rigSize:'all',roadDifficulty:'all',amenities:[],minRating:0});
  const esc=value=>String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safeUrl=value=>{try{const u=new URL(value);return /^https?:$/.test(u.protocol)?u.href:null;}catch{return null;}};
  let history=null,historyTask=null,historyIds=new Map(),historyDigest=null,indexTask=null,catalogueGeneration=0;
  const historyDigests=new WeakMap();
  const historyUnavailable=(binding=false)=>Object.assign(new Error(t('Listing history is unavailable. Reconnect and retry before opening campsite records.')),{historyBinding:binding});
  // withdrawals: the same history with the listings that a later confirmed one withdrew. The digest stays that of the file.
  let historyFromSaved=false;
  function useHistory(data,withdrawals,saved){
    history=window.KampTrailListingHistory.validateHistory(withdrawals);historyDigest=historyDigests.get(data);historyFromSaved=saved;
    historyIds=window.KampTrailListingHistory.historyMap(history);state.historyStatus='ready';return history;
  }
  async function ensureHistory(){
    if(history)return history;
    if(!historyTask){const generation=catalogueGeneration;historyTask=(async()=>{
      state.historyStatus='loading';
      try{const data=await fetchJSON('data/campsites/withdrawn.json');if(generation!==catalogueGeneration)throw historyUnavailable();
        const saved=savedReads.has(data);if(!saved)confirmed={data,asked:askedAt.get(data)};
        const withdrawals=saved?await withLaterWithdrawals(data):data;if(generation!==catalogueGeneration)throw historyUnavailable();
        return useHistory(data,withdrawals,saved);}
      catch(error){if(generation===catalogueGeneration)state.historyStatus='unavailable';throw historyUnavailable();}
      finally{if(generation===catalogueGeneration){historyTask=null;notify();}}
    })();}
    return historyTask;
  }
  const activeFeature=feature=>history?window.KampTrailListingHistory.filterActiveFeature(feature,history):null;
  function checkHistoryBinding(data){if(!historyDigest||data?.history_sha256!==historyDigest){state.historyMismatch=true;throw historyUnavailable(true);}}
  async function ensureAdmission(){await ensureHistory();if(!state.index)await loadIndex();checkHistoryBinding(state.index);state.historyStatus='ready';}
  const textHash=async text=>[...new Uint8Array(await window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(v=>v.toString(16).padStart(2,'0')).join('');
  async function decodeDataset(response,target,url){
    if(target?.kind==='geojson'){
      const raw=await response.text(),hash=await textHash(raw);
      if(state.index?.source_sha256?.[url]!==hash)throw historyUnavailable(true);
      return JSON.parse(raw);
    }
    if(target?.kind!=='history')return response.json();
    const raw=await response.text(),data=JSON.parse(raw);window.KampTrailListingHistory.validateHistory(data);
    historyDigests.set(data,await textHash(raw));return data;
  }
  function getVisibleStates(map=state.map) {
    if(!map)return [];
    const b=map.getBounds(),s=b.getSouth(),n=b.getNorth(),west=b.getWest(),east=b.getEast();
    if(east-west>=360)return Object.keys(STATE_BOUNDS).filter(code=>STATE_BOUNDS[code].n>=s&&STATE_BOUNDS[code].s<=n);
    const ranges=[];
    const w=((west+180)%360+360)%360-180, width=east-west, e=w+width;
    if(e>180)ranges.push([w,180],[-180,e-360]);else ranges.push([w,e]);
    return Object.keys(STATE_BOUNDS).filter(code=>{const a=STATE_BOUNDS[code];return a.n>=s&&a.s<=n&&ranges.some(([left,right])=>a.e>=left&&a.w<=right);});
  }
  function datasetCacheTarget(url) {
    try {
      if (!window.caches || !window.location?.href) return null;
      const scope = new URL('./', window.location.href), target = new URL(url, window.location.href);
      if (target.origin !== scope.origin || !target.href.startsWith(scope.href)) return null;
      const relative = target.pathname.slice(scope.pathname.length);
      const kinds={'data/campsites/withdrawn.json':'history','data/campsites/index.json':'index','data/campsites/agency/index.json':'agencyIndex','data/campsites/ridb-sites.json':'sites','data/campsites/ridb-amenities.json':'amenityEvidence','data/campsites/usfs-site-amenities.json':'usfsSiteEvidence','data/campsites/search-index.json':'search','data/campsites/identity-hosts.json':'identityHosts'};
      if (!relative.endsWith('.geojson') && !kinds[relative]) return null;
      return {name:`kamptrail:${scope.href}:data-v1`, url:target.href, index:kinds[relative]==='index', kind:kinds[relative]||'geojson'};
    } catch { return null; }
  }
  function validDataset(data, target) {
    if(target?.kind==='history'){try{window.KampTrailListingHistory.validateHistory(data);return true;}catch{return false;}}
    if (target?.index) return Array.isArray(data?.states) && Number.isFinite(data.total_sites) && data.total_sites >= 0;
    if (target?.kind === 'agencyIndex') return data?.version === 1 && Array.isArray(data.states);
    if (target?.kind === 'sites') return [1, 2].includes(data?.version) && !!data.facilities && typeof data.facilities === 'object';
    if (target?.kind === 'amenityEvidence') return DataQuality.validRIDBAmenities(data);
    if (target?.kind === 'usfsSiteEvidence') return DataQuality.validUSFSSiteAmenities(data);
    if (target?.kind === 'search') return data?.version===1 && Array.isArray(data.sites);
    if (target?.kind === 'identityHosts') return DataQuality.validIdentityHosts(data);
    return data?.type === 'FeatureCollection' && Array.isArray(data.features);
  }
  // One rule decides whether a catalogue response is still wanted. A response belongs to the load that asked for it,
  // and that load is current until the catalogue is reset or another request replaces it. A response that is not
  // current ends there: it is not cached, not checked against the listing history and not given to a caller.
  let loadOrder=0;
  function startLoad(){
    const generation=catalogueGeneration;let replaced=false;
    const load={order:++loadOrder,asked:0,generation,abort:null,
      current:()=>!replaced&&generation===catalogueGeneration,
      check(){if(!load.current())throw historyUnavailable();},
      replace(){replaced=true;load.abort?.();}};
    return load;
  }
  // The saved copies are shared by every open tab. The catalogue files among them form one set: the listing history, the
  // metadata (index.json) and name files made for that history, and the listing files whose hashes the metadata names.
  // Only this loader writes that set. The service worker passes the loader's requests through.
  // 1. A file is saved only when it belongs to the saved set. Belonging counts before age: a copy that does not belong
  //    never keeps out one that does, whenever either was requested.
  // 2. Between two copies that belong equally, the one requested later stays. The time is kept with the copy. A time
  //    ahead of the clock is ignored, or a corrected clock would hold back every later save. A publication is as old as
  //    the latest request that returned its history, so a repeat visit makes the saved one newer.
  // 3. The saved metadata decides which history is in use: the copy stored under the hash it names, or withdrawn.json
  //    when there is none (the only copy that versions before 2.71.1 kept). A new history waits in memory for its
  //    metadata, and replacePair saves the two so that a failure or an end of the visit at any step leaves one usable pair.
  // 4. A visitor who reads both history and metadata from the saved copies gets one pair (readSavedPair), also when another
  //    tab switches it meanwhile. A history from the network is never exchanged for a saved one: without metadata for it
  //    the listings stay unavailable.
  // 5. A withdrawal that the site confirmed stays in force. A new history is saved under its own name as soon as it
  //    arrives. While the older pair is used, listings that the later history withdrew are historical there too
  //    (withLaterWithdrawals). This only removes listings. Nothing else of the later publication is shown.
  const cacheWrites=new Map(),REQUESTED='X-KampTrail-Requested';
  const IN_SET=['history','index','search','identityHosts','geojson'];
  let pendingHistory=null,confirmed=null; // confirmed: the last history this tab received from the network. A reset keeps it.
  const askedAt=new WeakMap();
  const savedReads=new WeakSet(); // Data that came from the saved copies, not from the network.
  const savedURL=name=>new URL('data/campsites/'+name,window.location.href).href;
  async function acrossTabs(target,write){
    const locks=globalThis.navigator?.locks;if(!locks?.request)return write();
    // One turn for the whole set. Listing files only read the metadata, so they can share a turn with each other.
    const name=target.name+(IN_SET.includes(target.kind)?'':':'+target.url),mode=target.kind==='geojson'?'shared':'exclusive';
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),3000);
    try{return await locks.request(name,{mode,signal:controller.signal},()=>{clearTimeout(timer);return write();});}finally{clearTimeout(timer);}
  }
  const isOlder=(saved,asked)=>{const at=Number(saved?.headers?.get(REQUESTED));return at>asked&&at<=Date.now();};
  async function putCopy(cache,url,copy,asked){
    if(!copy.headers)return cache.put(url,copy);
    const headers=new Headers(copy.headers);headers.set(REQUESTED,String(asked));
    return cache.put(url,new Response(copy.body,{status:copy.status,statusText:copy.statusText,headers}));
  }
  const readSaved=async copy=>{try{return copy?await copy.json():null;}catch{return null;}};
  const HISTORY_COPY=/\/withdrawn\.([a-f0-9]{64})\.json$/;
  async function savedHistory(cache){
    const named=(await readSaved(await cache.match(savedURL('index.json'))))?.history_sha256;
    return (named&&await cache.match(savedURL(`withdrawn.${named}.json`)))||cache.match(savedURL('withdrawn.json'));
  }
  const savedHistoryHash=async cache=>{const saved=await savedHistory(cache);return saved?textHash(await saved.text()):null;};
  const requestTime=copy=>{const at=Number(copy?.headers?.get(REQUESTED));return at>0&&at<=Date.now()?at:0;};
  // When the history in use was last requested. It can be saved twice, and either copy can have the later time.
  async function historyTime(cache){
    const used=await savedHistory(cache),other=await cache.match(savedURL('withdrawn.json'));if(!used)return 0;
    const time=requestTime(used),otherTime=requestTime(other);
    return otherTime>time&&await textHash(await other.text())===await textHash(await used.text())?otherTime:time;
  }
  const historyIsNewer=async(cache,asked)=>await historyTime(cache)>asked;
  async function saveHistory(cache,target,copy,data,load){
    if(await historyIsNewer(cache,load.asked))return;
    const hash=historyDigests.get(data),index=await readSaved(await cache.match(savedURL('index.json')));
    if(index?.history_sha256&&index.history_sha256!==hash){
      pendingHistory={hash,copy,asked:load.asked,generation:load.generation};
      await stageHistory(cache,pendingHistory);await dropUnusedHistories(cache);return;
    }
    pendingHistory=null;await renewHistory(cache,hash,copy,load.asked);
  }
  // Under its own name a history changes nothing about the pair in use, except that its withdrawals already count.
  async function stageHistory(cache,waiting){
    const url=savedURL(`withdrawn.${waiting.hash}.json`),there=await cache.match(url);
    if(!there||requestTime(there)<waiting.asked)await putCopy(cache,url,waiting.copy.clone(),waiting.asked).catch(error=>{if(!there)throw error;});
  }
  // The history in use again: both copies take the new time, each on its own, so one failed write does not stop the
  // other. A tab of an earlier version writes withdrawn.json without a time.
  async function renewHistory(cache,hash,copy,asked){
    const named=savedURL(`withdrawn.${hash}.json`),urls=[savedURL('withdrawn.json')];if(await cache.match(named))urls.push(named);
    const done=await Promise.allSettled(urls.map(url=>putCopy(cache,url,copy.clone(),asked)));
    await dropUnusedHistories(cache);const failed=done.find(result=>result.status==='rejected');if(failed)throw failed.reason;
  }
  // Named copies other than the history in use, latest first, that were requested after it.
  async function laterHistories(cache,used){
    const time=await historyTime(cache),later=[];
    for(const {url} of await cache.keys()){
      const hash=HISTORY_COPY.exec(url)?.[1];if(!hash||hash===used)continue;
      const copy=await cache.match(url),at=requestTime(copy);if(copy&&(!at||at>time))later.push({url,copy,at});
    }
    return later.sort((a,b)=>b.at-a.at);
  }
  // Every id that either history reserves. A row whose ids are partly in the later history keeps the others.
  function joinHistories(later,earlier){
    const taken=new Set(later.listings.flatMap(row=>[row.id,...row.legacy_ids])),rest=[];
    for(const row of earlier.listings){
      const ids=[row.id,...row.legacy_ids].filter(id=>!taken.has(id));if(!ids.length)continue;
      const own=items=>items.filter(item=>ids.includes(item.source_record_id));
      rest.push({...row,id:ids[0],legacy_ids:ids.slice(1),source_dates:own(row.source_dates),source_urls:own(row.source_urls)});
    }
    return {...later,listings:[...later.listings,...rest]};
  }
  async function withLaterWithdrawals(data){
    const used=historyDigests.get(data),target=datasetCacheTarget('data/campsites/withdrawn.json'),cache=await window.caches.open(target.name);
    const time=await historyTime(cache),later=[];
    if(confirmed&&historyDigests.get(confirmed.data)!==used&&confirmed.asked>time)later.push(confirmed.data);
    const copies=(await laterHistories(cache,used)).map(item=>item.copy),plain=await cache.match(target.url);
    // A tab of an earlier version can save a new history here before its metadata, and without a time.
    if(plain&&(!requestTime(plain)||requestTime(plain)>time))copies.push(plain);
    for(const copy of copies)try{later.push(await decodeDataset(copy,target));}catch{}
    return later.filter(other=>historyDigests.get(other)!==used).reduceRight((all,other)=>joinHistories(other,all),data);
  }
  async function saveIndex(cache,target,copy,data,load,url){
    const waiting=pendingHistory;
    if(waiting?.hash===data.history_sha256&&waiting?.generation===catalogueGeneration&&!await historyIsNewer(cache,waiting.asked)){
      if(await savedHistoryHash(cache)!==waiting.hash)return replacePair(cache,target,copy,load,waiting);
      // Another tab saved this history meanwhile. Its metadata can be the later one, so the ordinary rules decide.
      pendingHistory=null;await renewHistory(cache,waiting.hash,waiting.copy,waiting.asked);
    }
    if(await belongsToSet(cache,target,data,load,url)&&load.current())await putCopy(cache,target.url,copy,load.asked);
  }
  // The history is under its own name first. Saving the metadata is the one step that switches the pair.
  // withdrawn.json follows for versions before 2.71.1; until it does, the named copy is used.
  async function replacePair(cache,target,copy,load,waiting){
    try{
      await stageHistory(cache,waiting);
      if(!load.current())return;
      await putCopy(cache,target.url,copy,load.asked);
      if(pendingHistory===waiting)pendingHistory=null;
      // Without browser locks another tab can have removed the named copy meanwhile.
      await stageHistory(cache,waiting);
      await putCopy(cache,savedURL('withdrawn.json'),waiting.copy,waiting.asked);
    }finally{await dropUnusedHistories(cache);}
  }
  // The saved metadata and its history, read again when another tab switches the pair between the two reads.
  async function readSavedPair(){
    const target=datasetCacheTarget('data/campsites/index.json'),cache=await window.caches.open(target.name);
    for(let turn=0;turn<3;turn++){
      const index=await readSaved(await cache.match(target.url)),copy=index&&await savedHistory(cache);
      if(!copy||!validDataset(index,target))return null;
      const data=await decodeDataset(copy,{kind:'history'});
      if(historyDigests.get(data)===index.history_sha256)return {index,history:data};
    }
    return null;
  }
  // Removes named copies that are not in use, except the latest one requested after it (rule 5).
  async function dropUnusedHistories(cache){
    try{
      const used=(await readSaved(await cache.match(savedURL('index.json'))))?.history_sha256;if(!used)return;
      const keep=(await laterHistories(cache,used))[0]?.url;
      for(const {url} of await cache.keys()){const hash=HISTORY_COPY.exec(url)?.[1];if(hash&&hash!==used&&url!==keep)await cache.delete(url);}
    }catch{}
  }
  async function belongsToSet(cache,target,data,load,url){
    const index=target.kind==='index'?null:await readSaved(await cache.match(savedURL('index.json')));
    // decodeDataset has checked this file against the metadata in use, so that hash is the file's own.
    if(target.kind==='geojson')return !index?.source_sha256||index.source_sha256[url]===state.index?.source_sha256?.[url];
    const hash=await savedHistoryHash(cache),sources=index&&JSON.stringify(index.source_sha256);
    // 0: made for another history. 1: made for the saved history. 2: also from the same listing files as the metadata.
    const fit=file=>!file||(hash&&file.history_sha256!==hash)?0:target.kind==='search'&&sources&&JSON.stringify(file.source_sha256)===sources?2:1;
    const own=fit(data),best=target.kind==='search'&&sources?2:1;if(!own)return false;
    const saved=await cache.match(target.url),older=isOlder(saved,load.asked);if(!saved||(own===best&&!older))return true;
    const other=fit(await readSaved(saved));return own===other?!older:own>other;
  }
  function saveResponse(target,copy,data,load,url){
    const last=cacheWrites.get(target.url)||{order:0,done:Promise.resolve()};
    const done=last.done.then(async()=>{
      const cache=await window.caches.open(target.name),entry=cacheWrites.get(target.url);
      if(!load.current()||load.order<entry.order)return;
      entry.order=load.order;
      await acrossTabs(target,async()=>{
        if(!load.current())return;
        if(target.kind==='history')return saveHistory(cache,target,copy,data,load);
        if(target.kind==='index')return saveIndex(cache,target,copy,data,load,url);
        const wanted=IN_SET.includes(target.kind)?await belongsToSet(cache,target,data,load,url):!isOlder(await cache.match(target.url),load.asked);
        if(wanted&&load.current())await putCopy(cache,target.url,copy,load.asked);
      });
    }).catch(error=>console.warn('Offline data cache unavailable:',error.message));
    cacheWrites.set(target.url,Object.assign(last,{done}));
    return done;
  }
  async function fetchJSON(url,load=startLoad()) {
    const controller=new AbortController(), target=datasetCacheTarget(url);
    // The time the file itself is requested. What the load waited for before that does not make it older.
    load.asked=Date.now();
    const controlled=!!globalThis.navigator?.serviceWorker?.controller;
    // Behind the worker these files always fell back to the saved copy after 8 seconds.
    const patience=controlled&&['index','identityHosts','geojson'].includes(target?.kind)?8000:12000;
    const timer=setTimeout(()=>controller.abort(),patience);load.abort=()=>controller.abort();
    try {
      // Ask the worker to signal network loss even if navigator.onLine is still true.
      // Validation, exact-byte history binding and cache ownership stay here.
      const pageOwned=[...IN_SET,'amenityEvidence','usfsSiteEvidence'].includes(target?.kind);
      const options={signal:controller.signal};
      if(pageOwned && controlled)
        options.headers={'X-KampTrail-Fallback':'page'};
      const response=await fetch(url,options);load.check();
      if(pageOwned && response.status===204 && response.headers.get('X-KampTrail-Offline')==='1')
        throw new Error('Offline');
      if(!response.ok)throw new Error(`HTTP ${response.status}`);
      const copy=target && typeof response.clone==='function' ? response.clone() : null;
      const parseTarget=target||(url==='data/campsites/withdrawn.json'?{kind:'history'}:url.endsWith('.geojson')?{kind:'geojson'}:null);
      const data=await decodeDataset(response,parseTarget,url);
      load.check();
      if (target && !validDataset(data,target)) throw new Error('Invalid campsite data');
      // A name list for another listing history is refused here, so it is never saved.
      if(target?.kind==='search')checkHistoryBinding(data);
      askedAt.set(data,load.asked);
      // Persist the original, validated response even before a service worker controls this visit.
      if (target && copy) {await saveResponse(target,copy,data,load,url);load.check();}
      return data;
    } catch(error) {
      load.check();
      if (target && !(target.kind==='search' && error.historyBinding)) {
        try {
          const cache=await window.caches.open(target.name), cached=await (target.kind==='history'?savedHistory(cache):cache.match(target.url));
          if (cached?.ok) { const data=await decodeDataset(cached,target,url);load.check();
            // A saved name file for another history counts as not saved. The history and metadata in use are fine.
            const belongs=!['search','identityHosts'].includes(target.kind)||data?.history_sha256===historyDigest;
            if(belongs&&validDataset(data,target)){savedReads.add(data);return data;} }
        } catch(cacheError) { console.warn('Saved data could not be read:',cacheError.message); }
      }
      load.check();
      if(error.historyBinding){state.historyMismatch=true;notify();}throw error;
    } finally {clearTimeout(timer);}
  }

  function notify() {
    const detail=api.getLoadStatus();
    if(typeof CustomEvent==='function')window.dispatchEvent(new CustomEvent('kamptrail:dataupdated',{detail}));
  }
  async function loadIndex() {
    if(!indexTask){const generation=catalogueGeneration;indexTask=(async()=>{await ensureHistory();let data=await fetchJSON('data/campsites/index.json');if(generation!==catalogueGeneration)throw historyUnavailable();if(historyFromSaved&&savedReads.has(data)&&data.history_sha256!==historyDigest){const pair=await readSavedPair().catch(()=>null),withdrawals=pair&&await withLaterWithdrawals(pair.history);if(generation!==catalogueGeneration)throw historyUnavailable();if(pair){useHistory(pair.history,withdrawals,true);data=pair.index;savedReads.add(data);}}checkHistoryBinding(data);state.index=data;if(check.states)checkMetadata().then(()=>announceCheck());return data;})().catch(error=>{if(generation===catalogueGeneration)state.historyStatus='unavailable';throw historyUnavailable();}).finally(()=>{if(generation===catalogueGeneration)indexTask=null;});}
    return indexTask;
  }
  // 2.67.0: whether the state of a listing may be shown. One answer for the whole app, kept here because every path
  // that loads the catalogue runs through this file: the search box, shared links, saved stops, routes and planners.
  // It is yes only while the state file (site-states.json) was built from the catalogue in use: its catalogue hash
  // must equal the hash of the source file hashes in the catalogue's own metadata (index.json) and, once the national
  // name list has loaded by any path, the hash of that list's too. A missing or refused file, another catalogue, a
  // hash that cannot be computed and metadata not yet loaded all mean no. A reset clears all of it, and an answer
  // that belongs to an earlier catalogue or a replaced request is dropped.
  let searchLoad=null;
  const check={states:null,statesTask:null,meta:null,index:null,told:false};
  async function catalogueHash(sources){
    try{if(!sources||typeof sources!=='object')return null;return [...new Uint8Array(await window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(sources))))].map(v=>v.toString(16).padStart(2,'0')).join('');}catch{return null;}
  }
  const catalogueVerified=()=>!!check.states&&!!state.index&&check.meta?.index===state.index&&check.meta.hash===check.states.catalogue&&(!check.index||check.index.hash===check.states.catalogue);
  // Search labels already on screen follow this event. changed: the name list was replaced or the catalogue was reset.
  function announceCheck(changed=false,reset=false){
    const verified=catalogueVerified();if(!changed&&verified===check.told)return;check.told=verified;
    if(typeof CustomEvent==='function')window.dispatchEvent(new CustomEvent('kamptrail:catalogueverification',{detail:{verified,reset}}));
  }
  async function checkMetadata(){
    const index=state.index;if(!index||(check.meta?.index===index&&check.meta.hash))return;
    const hash=await catalogueHash(api.getCatalogueSources());
    // A reset clears state.index, so this also drops a hash from an earlier catalogue.
    if(state.index===index)check.meta={index,hash};
  }
  function loadSiteStates(){
    if(!check.statesTask){const generation=catalogueGeneration,task=check.statesTask=fetchJSON('data/campsites/site-states.json').then(data=>{if(generation===catalogueGeneration)check.states=DataQuality.validSiteStates(data)?data:null;}).catch(()=>{if(check.statesTask===task)check.statesTask=null;});}
    return check.statesTask.then(checkMetadata).then(()=>announceCheck());
  }
  // Waits until the check has its answer: the state file, and the metadata when it is still on its way.
  async function settleVerification(){
    const states=loadSiteStates();
    if(!state.index&&indexTask)await indexTask.catch(()=>{});
    await states;await checkMetadata();announceCheck();
  }
  // Static terrain samples have a separate validated cache. A stable per-state alias
  // survives manifest rotation; coordinate identity is checked again before use.
  const elevationSnapshots=new Map(),elevationTasks=new Map(),elevationStatus=new Map();
  let elevationManifestTask;
  function elevationCache(){
    if(!window.location?.href)return null;
    const scope=new URL('./',window.location.href);
    return{scope,name:`kamptrail:${scope.href}:elevation-v1`,root:new URL('data/campsites/elevation/',scope)};
  }
  async function elevationFetch(url,limit){
    if(typeof navigator!=='undefined'&&(globalThis.KampTrailNet?globalThis.KampTrailNet.offline():navigator.onLine===false))throw new Error('Offline');
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
    try{const r=await fetch(url,{signal:controller.signal,cache:'no-store',redirect:'error'});if(!r.ok)throw new Error('Elevation unavailable');const text=await r.text();if(text.length>limit)throw new Error('Elevation response too large');return text;}finally{clearTimeout(timer);}
  }
  async function elevationDigest(text){
    if(!window.crypto?.subtle)throw new Error('Elevation validation unavailable');
    return [...new Uint8Array(await window.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text)))].map(b=>b.toString(16).padStart(2,'0')).join('');
  }
  async function elevationManifest(force=false){
    if(force)elevationManifestTask=null;
    if(!elevationManifestTask)elevationManifestTask=(async()=>{
      const target=elevationCache();if(!target)throw new Error('Elevation unavailable');
      const url=new URL('index.json',target.root).href;
      try{const text=await elevationFetch(url,1000000),d=JSON.parse(text);if(!DataQuality.validElevationManifest(d))throw new Error('Invalid elevation index');try{const c=await window.caches.open(target.name);await c.put(url,new Response(text));}catch{}return d;}
      catch(error){try{const c=await window.caches.open(target.name),r=await c.match(url),d=r&&await r.json();if(DataQuality.validElevationManifest(d))return d;}catch{}throw error;}
    })();
    return elevationManifestTask;
  }
  function attachLoadedElevations(){for(const f of state.allCampsites)DataQuality.attachElevation(f,[...elevationSnapshots.values()]);}
  async function loadElevation(code,retry=false){
    if(!detailVisible()||!elevationCache())return;
    if(elevationTasks.has(code))return elevationTasks.get(code);
    if(!retry&&elevationStatus.has(code))return;
    const task=(async()=>{
      const target=elevationCache(),alias=new URL(`__saved_${code}__`,target.root).href;
      elevationStatus.set(code,'loading');notify();
      try{
        const index=await elevationManifest(retry),entry=index.states[code];if(!entry)throw new Error('No elevation snapshot');
        // The validator restricts this exact relative path; URL resolution cannot leave our data directory.
        const url=new URL(entry.url,target.root);if(url.origin!==target.scope.origin||!url.href.startsWith(target.root.href))throw new Error('Invalid elevation path');
        const raw=await elevationFetch(url.href,24000000);if(await elevationDigest(raw)!==entry.sha256)throw new Error('Elevation checksum mismatch');
        const d=JSON.parse(raw);if(!DataQuality.validElevationState(d,code,index.snapshot_id)||Object.keys(d.records).length!==entry.count)throw new Error('Invalid elevation snapshot');
        elevationSnapshots.set(code,d);elevationStatus.set(code,'ready');
        try{const c=await window.caches.open(target.name);await c.put(alias,new Response(JSON.stringify({sha256:entry.sha256,raw})));}catch{}
      }catch{
        let restored=false;
        try{const c=await window.caches.open(target.name),r=await c.match(alias),saved=r&&await r.json();if(typeof saved?.raw==='string'&&saved.raw.length<=24000000&&/^[a-f0-9]{64}$/.test(saved.sha256)&&await elevationDigest(saved.raw)===saved.sha256){const d=JSON.parse(saved.raw);if(DataQuality.validElevationState(d,code)){elevationSnapshots.set(code,d);elevationStatus.set(code,'saved');restored=true;}}}catch{}
        // A validated in-memory snapshot is also usable if Cache Storage is unavailable.
        if(!restored&&elevationSnapshots.has(code)){elevationStatus.set(code,'saved');restored=true;}
        if(!restored){elevationSnapshots.delete(code);elevationStatus.set(code,'unavailable');}
      }finally{elevationTasks.delete(code);attachLoadedElevations();}
    })();elevationTasks.set(code,task);return task;
  }
  // Listing identity follows the published search index (docs/DETERMINISTIC_IDENTITY.md).
  // Every load rebuilds the catalogue from each loaded state's own records in the index build's
  // order (states alphabetically, records in file order), with the index's canonical hosts.
  // The result for a set of loaded states never depends on load order or response timing.
  const stateInputs=new Map(),shownIds=new Set();
  let identity=null; // {preferredIds,previousHosts,aliases} from identity-hosts.json, or null when unavailable.
  let identityTask=null,identityTried=0,identityTimer=null;
  // Saved links already resolved against the current search index while host metadata is unavailable.
  const resolvedRedirects=new Map();
  async function loadIdentityHosts(){
    const generation=catalogueGeneration;
    identityTried=Date.now();
    try {
      await ensureAdmission();
      const data = await fetchJSON('data/campsites/identity-hosts.json');
      if (generation !== catalogueGeneration) return false;
      checkHistoryBinding(data);
      if (!DataQuality.validIdentityHosts(data)) throw new Error('Invalid identity hosts');
      const redirects = new Map(Object.entries(data.redirects || {})), savedAliases = new Map();
      for (const [alias, host] of redirects) {
        if (!savedAliases.has(host)) savedAliases.set(host, []);
        savedAliases.get(host).push(alias);
      }
      identity = {...DataQuality.identityOptions(data), ownerOnly:true, aliases:data.hosts, redirects, savedAliases};
    }
    catch(err){console.warn('Listing identity hosts unavailable; nearby records stay separate until they load.',err.message);}
    finally{if(generation===catalogueGeneration)identityTask=null;}
    if(generation!==catalogueGeneration)return false;
    if(identity){
      clearTimeout(identityTimer);
      // Reconcile once: records shown separately join their published listing. Every id shown or
      // stored meanwhile is one of that listing's own published ids, so it keeps resolving to it.
      if(stateInputs.size){rebuildCatalogue();updateMarkers();}
    } else scheduleIdentityRetry();
    return !!identity;
  }
  // 2.62.0: the reviewed destination ledger. Until it loads nothing is routed (DataQuality.destination is
  // "unchecked"), so a place under review is never routed by accident. Retried like the identity hosts.
  let destinationsTask=null,destinationsTimer=null, reviewedDestinations=null;
  async function loadDestinations(){
    try{
      const data=await fetchJSON('data/campsites/destinations.json');
      if(!DataQuality.setDestinationLedger(data))throw new Error('Invalid destination ledger');
      reviewedDestinations=data;
      clearTimeout(destinationsTimer);
      window.dispatchEvent?.(new CustomEvent('kamptrail:destinations',{detail:{generation:DataQuality.destinationGeneration()}}));
      return true;
    }catch(err){
      console.warn('Destination review list unavailable; routing waits until it loads.',err.message);
      clearTimeout(destinationsTimer);destinationsTimer=setTimeout(()=>ensureDestinations(true),30000);destinationsTimer?.unref?.();
      return false;
    }finally{destinationsTask=null;}
  }
  function ensureDestinations(force=false){
    if(DataQuality.destinationGeneration()&&!force)return Promise.resolve(true);
    return destinationsTask||(destinationsTask=loadDestinations());
  }
  window.addEventListener?.('online',()=>{if(!DataQuality.destinationGeneration())ensureDestinations(true);});
  function ensureIdentity(force=false){
    if(identity)return Promise.resolve(true);
    if(!identityTask&&(force||Date.now()-identityTried>=15000))identityTask=loadIdentityHosts();
    return identityTask||Promise.resolve(false);
  }
  function scheduleIdentityRetry(){clearTimeout(identityTimer);identityTimer=setTimeout(()=>ensureIdentity(true),30000);identityTimer?.unref?.();}
  window.addEventListener?.('online',()=>ensureIdentity(true));
  window.addEventListener?.('kamptrail:connectivity',e=>{if(!e.detail?.offline)ensureIdentity(true);});
  function identityOptions(){
    if(identity&&history)return {...identity,preferredIds:new Set([...identity.preferredIds].filter(id=>!historyIds.has(id))),previousHosts:new Map([...identity.previousHosts].filter(([id,host])=>!historyIds.has(id)&&!historyIds.has(host))),aliases:Object.fromEntries(Object.entries(identity.aliases).filter(([id])=>!historyIds.has(id)).map(([id,ids])=>[id,ids.filter(alias=>!historyIds.has(alias))]))};
    // Fallback without the published hosts: no proximity merge, so no merge the index would not
    // make and no host election that depends on load order. The same record seen in two state files
    // still joins by its id. Nearby records of one place can show as separate markers until the
    // host file arrives. docs/DETERMINISTIC_IDENTITY.md
    return {radiusMeters:-1};
  }
  function attachSidecars(f){
    if(state.siteDetails)DataQuality.attachSiteDetails(f,state.siteDetails);
    if(state.amenityDetails)DataQuality.attachRIDBAmenities(f,state.amenityDetails);
    if(state.usfsDetails)DataQuality.attachUSFSSiteAmenities(f,state.usfsDetails);
  }
  function rebuildCatalogue(){
    const input=[],withheldMembers=new Set();
    const independentAgencyIds=new Set(state.index?.independent_agencies || []);
    for(const code of [...stateInputs.keys()].sort()){
      const cached=stateInputs.get(code);
      for(const id of cached.withheld)withheldMembers.add(id);
      for(const f of cached.rows){attachSidecars(f);input.push(f);}
    }
    const cleaned=DataQuality.cleanAndDedupeGeoJSON({type:'FeatureCollection',features:input},{...identityOptions(),withheldMembers,independentAgencyIds});
    state.allCampsites=cleaned.features.map(activeFeature).filter(Boolean);
    for(const f of state.allCampsites){attachSidecars(f);shownIds.add(f.properties.id);}
    attachLoadedElevations();
  }
  function setStateInput(features,stateCode){
    features=features.map(activeFeature).filter(Boolean);
    const options={state:stateCode,siteDetails:state.siteDetails,amenityDetails:state.amenityDetails,
      independentAgencyIds:new Set(state.index?.independent_agencies || [])};
    const rows=DataQuality.publicationCandidates(features,options).map(raw=>DataQuality.normalizeFeature(raw,options)).filter(Boolean);
    for(const f of rows)f.properties.forecastStates=[stateCode];
    stateInputs.set(stateCode,{rows,withheld:DataQuality.withheldMembers(features,options)});
  }
  function mergeLoaded(features,stateCode) {
    setStateInput(features,stateCode);
    rebuildCatalogue();
  }
  // Forest Service and BLM listings (agency files) load beside each state's merged file. A missing index or
  // agency file is reported in getLoadStatus() and can be retried; listings already loaded are kept.
  // Raw source records per loaded state, so a recovered agency file rebuilds the catalogue as a normal load does.
  const mergedRaw=new Map(),agencyRaw=new Map(),agencyFailed=new Map();
  state.agencyIndex='pending';
  const errorText=error=>error?.name==='AbortError'?'Request timed out':String(error?.message||error);
  const validCollection=d=>d?.type==='FeatureCollection'&&Array.isArray(d.features);
  function fetchAgencyState(code){
    return fetchJSON(`data/campsites/agency/${code}.geojson`).then(d=>{if(!validCollection(d))throw new Error('Invalid campsite data');return d;})
      .catch(err=>{const error=errorText(err);console.warn(`Agency listings for ${code} unavailable: ${error}`);return {error};});
  }
  // Records an agency file result for a loaded state. A failure keeps any agency listings that loaded before.
  function recordAgency(code,result){
    if(!result)return;
    if(result.error)agencyFailed.set(code,{error:result.error});
    else{agencyRaw.set(code,result.features);agencyFailed.delete(code);}
  }
  const stateFeatures=code=>[...(mergedRaw.get(code)||[]),...(agencyRaw.get(code)||[])];
  async function loadAgencyIndex() {
    const generation=catalogueGeneration;
    try{
      const data=await fetchJSON('data/campsites/agency/index.json');
      if(generation!==catalogueGeneration)return;
      if(!Array.isArray(data?.states))throw new Error('Invalid agency index');
      state.agencyStates=new Set(data.states);
      state.agencyIndex='ok';delete state.agencyIndexError;
    }
    catch(err){
      if(generation!==catalogueGeneration)return;
      // A previously loaded index stays in use; only a visit without one reports the failure.
      if(state.agencyIndex!=='ok'){state.agencyIndex='failed';state.agencyIndexError=errorText(err);}
      console.warn('Agency campsite index unavailable; Recreation.gov and OSM listings still load.',err.message);
    }
  }
  // Retry: the agency index if it failed, then every missing agency file of a loaded state. Recovered files
  // merge and the catalogue is rebuilt once, with the same identity rules as a normal load.
  function retryAgency(){
    if(state.agencyRetry)return state.agencyRetry;
    const generation=catalogueGeneration;
    state.agencyRetry=(async()=>{
      try{
        // Stay 'failed' until the retry resolves it, so the notice clears only on real recovery.
        if(state.agencyIndex!=='ok')await loadAgencyIndex();
        if(state.agencyIndex==='ok'){
          const codes=[...state.loadedStates].filter(c=>state.agencyStates.has(c)&&!state.loading.has(c)&&(agencyFailed.has(c)||!agencyRaw.has(c))).sort();
          const results=await Promise.all(codes.map(async c=>[c,await fetchAgencyState(c)]));
          if(generation!==catalogueGeneration)return api.getLoadStatus();
          let changed=false;
          for(const [code,result] of results){
            // A state can finish a fresh load during the retry; its own result is newer.
            if(!state.loadedStates.has(code)||!mergedRaw.has(code))continue;
            recordAgency(code,result);
            if(!result.error){setStateInput(stateFeatures(code),code);changed=true;}
          }
          if(changed)rebuildCatalogue();
        }
      }finally{if(generation===catalogueGeneration)state.agencyRetry=null;}
      updateMarkers();
      return api.getLoadStatus();
    })();
    return state.agencyRetry;
  }
  // One shared load of campsite details for the map and Plan a stay, whichever asks first.
  let siteDetailsTask=null;
  function ensureSiteDetails(){
    if(state.siteDetails)return Promise.resolve(state.siteDetails);
    return siteDetailsTask||(siteDetailsTask=loadSiteDetails().then(()=>state.siteDetails||null).finally(()=>{siteDetailsTask=null;}));
  }
  async function loadSiteDetails() {
    try{const data=await fetchJSON('data/campsites/ridb-sites.json');if(data&&typeof data.facilities==='object'){const gen=data.evidence===3&&typeof data.generation==='string'?data.generation:null;if(gen)for(const rec of Object.values(data.facilities))if(rec&&typeof rec==='object')rec._gen=gen;state.siteDetails=data.facilities;DataQuality.setSiteEvidenceGeneration(gen);}}
    catch(err){console.warn('Campsite RV details unavailable; listings still load.',err.message);}
  }
  async function loadAmenityDetails(){
    try{
      const data=await fetchJSON('data/campsites/ridb-amenities.json');
      if(!DataQuality.validRIDBAmenities(data))throw new Error('Invalid RIDB amenity evidence');
      state.amenityDetails=data;
    }catch(err){console.warn('RIDB amenity evidence unavailable; listings still load.',err.message);}
  }
  async function loadUSFSSiteDetails(){
    try{
      const data=await fetchJSON('data/campsites/usfs-site-amenities.json');
      if(!DataQuality.validUSFSSiteAmenities(data))throw new Error('Invalid Forest Service site evidence');
      state.usfsDetails=data;
    }catch(err){console.warn('Forest Service site evidence unavailable; listings still load.',err.message);}
  }
  let followedSwitch=false;
  async function savedCopiesSwitched(){
    const pair=await readSavedPair().catch(()=>null),key=index=>JSON.stringify([index?.history_sha256,index?.source_sha256]);
    return !!pair&&key(pair.index)!==key(state.index);
  }
  async function loadState(code,{retry=false}={}) {
    if(!STATE_BOUNDS[code])return;
    ensureIdentity(retry);
    ensureDestinations();
    if(state.loadedStates.has(code))return loadElevation(code,retry);
    if(state.loading.has(code))return state.loading.get(code);
    const last=state.failed.get(code);
    if(!retry&&last&&Date.now()-last.at<15000)return;
    const generation=catalogueGeneration;
    const task=(async()=>{
      try{
        await ensureAdmission();
        if(generation!==catalogueGeneration)return;
        const agency=state.agencyStates?.has(code)?fetchAgencyState(code):null;
        const data=await fetchJSON(`data/campsites/${code}_merged.geojson`);
        if(data?.type!=='FeatureCollection'||!Array.isArray(data.features))throw new Error('Invalid campsite data');
        const agencyResult=await agency;if(generation!==catalogueGeneration)return;
        mergedRaw.set(code,data.features);recordAgency(code,agencyResult);
        mergeLoaded(stateFeatures(code),code);
        state.loadedStates.add(code);state.failed.delete(code);
        updateMarkers(); // Terrain lookup must not delay otherwise usable campsite markers.
        await loadElevation(code,retry);
      }catch(error){
        if(generation!==catalogueGeneration)return;
        // Another tab switched the saved copies after this one read their metadata. With no listings shown yet, a
        // page that runs from saved copies starts again once from the current ones.
        if(!followedSwitch&&historyFromSaved&&savedReads.has(state.index)&&!error.historyBinding&&!state.loadedStates.size&&await savedCopiesSwitched()&&generation===catalogueGeneration&&!state.loadedStates.size){
          followedSwitch=true;await api.retryHistory().catch(()=>{});return;
        }
        if(generation!==catalogueGeneration)return;
        const message=error.name==='AbortError'?'Request timed out':error.message;
        state.failed.set(code,{error:message,at:Date.now()});
        console.warn(`Campsites for ${code} could not load: ${message}`);
      }finally{if(generation===catalogueGeneration)state.loading.delete(code);}
    })();
    state.loading.set(code,task);notify();
    await task;
  }
  function costText(p) {
    if(p.fee_status==='free')return t('Free (source reported)');
    if(p.fee_status==='conditional')return t("Free with conditions (see wording)");
    if(p.fee_status==='paid')return p.cost===null?t('Paid · amount not verified'):t('${amount}/night (source reported)',{amount:p.cost});
    return t("Fee not verified");
  }
  // Cell coverage: dated camper signal reports beside a link to the FCC public map. No carrier prediction.
  const FCC_MAP='https://broadbandmap.fcc.gov/home';
  function signalReports(p){
    const d=window.KampTrailDiscovery,s=d?.summary(p);if(!s||!d.CARRIERS||!d.SIGNAL)return [];
    const rows=[];
    for(const g of s.observations||[])for(const x of g.values?.signals||[]){
      if(!d.CARRIERS[x.carrier]||!d.SIGNAL[x.signal])continue;
      rows.push({carrier:d.CARRIERS[x.carrier],signal:d.SIGNAL[x.signal],setting:(d.ENVIRONMENTS||{})[x.environment]||'',radio:(x.radio==='lte'||x.radio==='5g')&&d.RADIOS?d.RADIOS[x.radio]:'',visit:g.latest_visit,count:g.count});
    }
    return rows.sort((a,b)=>b.visit.localeCompare(a.visit)||a.carrier.localeCompare(b.carrier));
  }
  function coverageHTML(p,lat,lng,siteId){
    const rows=signalReports(p).slice(0,6);
    const list=rows.length?`<ul class="kt-signal-list">${rows.map(r=>`<li>${esc(r.carrier)}: ${esc(r.signal)}${r.radio?` · ${esc(r.radio)}`:''}${r.setting?` (${esc(r.setting)})`:''} · ${esc(t("visit {date}",{date:r.visit}))} · ${esc(t(r.count===1?"{count} report":"{count} reports",{count:r.count}))}</li>`).join('')}</ul>`:`<p class="kt-fine">${t("No camper signal reports yet.")}</p>`;
    return `<div class="kt-coverage"><strong>${t("Cell coverage:")}</strong>
      <p class="kt-fine">${t("Camper signal reports are what visitors experienced on the visit date, not a prediction.")}</p>${list}
      <p><a href="${FCC_MAP}" target="_blank" rel="noopener noreferrer">${t("Check carrier coverage (FCC map)")}</a>
      <button type="button" class="kt-linkbtn" data-kt-action="copycoords" data-siteid="${siteId}">${t("Copy coordinates")}</button>
      <span class="kt-copy-status" role="status" aria-live="polite"></span></p>
      <p class="kt-fine">${t("On the FCC map, choose Mobile Broadband and search near {coords}. It shows coverage modeled by each carrier, not a guarantee of service.",{coords:`${lat.toFixed(5)}, ${lng.toFixed(5)}`})}</p></div>`;
  }
  function rvText(p) {
    if(!p.site_count)return '';
    const parts=[],sum=DataQuality.siteSummary(p);
    if(sum){
      parts.push(sum.rv?t(sum.rv===1?"{0} RV site listed":"{0} RV sites listed",{"0":sum.rv}):t("{0} sites listed, none list RV or trailer use",{"0":p.site_count}));
      if(sum.longest)parts.push(t("longest reported {0} ft",{"0":sum.longest}));
      if(sum.roleUnknown)parts.push(t("{0} more rows not confirmed as campsites",{"0":sum.roleUnknown}));
      if(sum.group)parts.push(t("{0} group sites",{"0":sum.group}));
    }else parts.push(t("Campsite details are unavailable. Reconnect to update."));
    // The same engine and the same words as the list, Trail-first and route discovery.
    const F=window.KampTrailFilters,rig=F?.rigCriteria?F.rigCriteria():DataQuality.rigCriteria(window.kamptrailFilters||{});
    const fit=rig.siteActive?(F?.rigFitText?F.rigFitText(DataQuality.suitability(p,rig),rig):DataQuality.suitabilityText(DataQuality.suitability(p,rig),rig)):'';
    const h=p.hookups||{},hk=[['electric','electric'],['water','water'],['sewer','sewer']].filter(([k])=>h[k]>0).map(([k,l])=>t("{0} at {1}", {"0":(uiLabel('hookup',l)),"1":(h[k])}));
    // Road and approach limits: their own line, apart from the fit line, never part of the fit.
    const road=Array.isArray(p.approach_restrictions)&&p.approach_restrictions.length?`<div class="kt-approach-restriction"><strong>${t("Road access limits:")}</strong> ${p.approach_restrictions.map(r=>`${t('“{text}”',{text:esc(r.text)})} <span class="kt-fine">(${esc(t(r.source))})</span>`).join(' ')}</div>`:'';
    return road+`<div><strong>${t("RV sites (Recreation.gov):")}</strong> ${esc(parts.join(' · '))}</div>${fit?`<div class="kt-rig-fit"><strong>${t("For your rig:")}</strong> ${esc(fit)}${rig.source==='profile'?` <button type="button" class="kt-linkbtn kt-apply-rig" data-kt-action="apply-rig">${t('Apply My rig to filters')}</button>`:''}</div>`:''}${hk.length?`<div><strong>${t("Hookups reported:")}</strong> ${esc(hk.join(', '))}${t(' sites')}</div>`:''}`;
  }
  function ridbAmenitiesText(p){
    const data=p.ridb_amenity_evidence;
    if(!DataQuality.validRIDBAmenities(data))return DataQuality.ridbFacilityIds(p).length?'<div class="kt-fine">'+esc(t('Recreation.gov campsite amenity evidence unavailable.'))+'</div>':'';
    const labels={toilet:t("Toilets"),drinking_water:t("Drinking water"),shower:t("Showers"),dump:t("Dump station"),picnic_table:t("Picnic tables"),fire_fixture:t("Fire pits or rings"),grill:t("Grills"),trash_collection:t("Trash collection"),food_locker:t("Food lockers"),tent_pad:t("Tent pads"),grill_or_fire_ring:t("Grill or fire ring (source field: “Grills/Fire Ring”)")};
    const qualifiers={seasonal:t("seasonal"),peak_season:t("peak season"),coin:t("coin operated"),hand_pump:t("hand pump"),accessible:t("accessible feature"),outdoor:t("outdoor")};
    const groups=Object.values(data.facilities).map(r=>r.amenities),notes=[t("Counts describe records, not fixtures or every campsite. Missing fields and current availability are unknown.")];
    if(groups.some(g=>g.fire_fixture?.reported||g.grill_or_fire_ring?.reported))notes.push(t("A fire fixture does not establish permission to have a fire."));
    if(groups.some(g=>g.grill_or_fire_ring?.reported))notes.push(t("Quoted field name is in the original source language; it does not establish both features."));
    if(groups.some(g=>g.drinking_water?.reported))notes.push(t("Drinking water does not establish RV filling access."));
    if(groups.some(g=>g.dump?.reported))notes.push(t("Dump access and prices are unknown."));
    if(groups.some(g=>g.shower?.qualifiers.coin))notes.push(t("Coin qualifiers concern showers only."));
    const facilities=Object.entries(data.facilities).map(([fid,rec])=>{
      const rows=Object.entries(rec.amenities).map(([key,g])=>{
        const parts=[];
        if(g.reported)parts.push(t('mentioned in {count} of {total} records',{count:g.reported,total:rec.sites}));
        for(const [q,n] of Object.entries(g.qualifiers))parts.push(t('{qualifier}: {count} records',{qualifier:qualifiers[q],count:n}));
        if(g.negative)parts.push(t('explicit no: {count} records',{count:g.negative}));
        if(g.unknown)parts.push(t('blank or unrecognized: {count} records',{count:g.unknown}));
        if(g.conflict)parts.push(t('conflicting values: {count} records',{count:g.conflict}));
        return `<li>${esc(labels[key])}: ${esc(parts.join('; '))}</li>`;
      });
      return `<p><a href="https://www.recreation.gov/camping/campgrounds/${encodeURIComponent(fid)}" target="_blank" rel="noopener noreferrer">${esc(t('Recreation.gov facility {id}',{id:fid}))}</a></p>${rows.length?`<ul>${rows.join('')}</ul>`:`<p>${rec.sites?t("No mapped amenity claims in these overnight campsite records."):t("No overnight campsite records in this snapshot.")}</p>`}`;
    }).join('');
    return `<details class="kt-ridb-amenities"><summary>${esc(t('Recreation.gov campsite records report…'))}</summary>${facilities}<p class="kt-fine">${esc(notes.join(' '))}</p><p class="kt-fine">${data.source.original_retrieved_at?esc(t('Export retrieved {date}.',{date:data.source.original_retrieved_at.slice(0,10)})):esc(t('Saved export: retrieval date unknown.'))} ${esc(t('Amenity update dates unknown. Inspected {date}; inspection is not an update date.',{date:data.source.inspected_at.slice(0,10)}))} <a href="${DataQuality.RIDB_AMENITY_URL}" target="_blank" rel="noopener noreferrer">${esc(t('Public source export'))}</a></p></details>`;
  }
  // Forest Service Recreation Site statements for an exactly matched Recreation.gov ID. Separate from ridbAmenitiesText.
  function usfsSiteText(p){
    const data=p.usfs_site_evidence;
    if(!DataQuality.validUSFSSiteAmenities(data))return '';
    const labels={
      water:{drinking_water:t("Drinking water stated"),no_drinking_water:t("Not for drinking, per the text"),no_water:t("Text says no water")},
      toilet:{flush:t("Flush toilets stated"),vault_or_pit:t("Vault, pit or similar toilets stated"),no_toilet:t("Text says no toilets"),nearby_only:t("Restrooms stated as nearby only")}
    };
    const qualifiers={hand_pump:t("hand pump"),seasonal:t("seasonal"),accessible:t("accessible feature")};
    const heads={water:t("Water (Forest Service text):"),toilet:t("Restrooms (Forest Service text):")};
    const entries=Object.entries(data.facilities),separate=DataQuality.validRIDBAmenities(p.ridb_amenity_evidence);
    const facilities=entries.map(([fid,facility])=>{
      const records=facility.records.map(r=>{
        const lines=['water','toilet'].filter(field=>r[field]).map(field=>{
          const item=r[field],known=item.class!=='unknown'&&labels[field][item.class];
          const note=facility.conflicts.includes(field)?t("No normalized label: Forest Service records for this ID disagree."):known?t("Normalized: {label}",{label:[labels[field][item.class],...(item.qualifiers||[]).map(q=>qualifiers[q])].join(', ')}):t("No normalized label: the wording is ambiguous.");
          return `<li><strong>${esc(heads[field])}</strong> <span class="kt-usfs-text">“${esc(item.text)}”</span><br><span class="kt-muted">${esc(note)}</span></li>`;
        });
        const season=r.season?[r.season.open_season?t("Open season: {value}",{value:r.season.open_season}):'',r.season.description?t("Season description: {value}",{value:r.season.description}):''].filter(Boolean):[];
        const credit=r.updated?t("Source: USDA Forest Service Recreation Site record, updated {date}.",{date:r.updated}):t("Source: USDA Forest Service Recreation Site record, update date unknown.");
        return `<p><strong>${esc(r.name||t("Forest Service site record"))}</strong>${r.type?` <span class="kt-muted">(${esc(r.type)})</span>`:''}</p><ul>${lines.join('')}</ul>${season.length?`<p class="kt-fine">${esc(t("Season text on this record (context only, not about water or restrooms):"))} ${esc(season.join('; '))}</p>`:''}<p class="kt-fine">${esc(credit)}</p>`;
      }).join('');
      return `${entries.length>1?`<p><a href="https://www.recreation.gov/camping/campgrounds/${encodeURIComponent(fid)}" target="_blank" rel="noopener noreferrer">${esc(t('Recreation.gov facility {id}',{id:fid}))}</a></p>`:''}${records}`;
    }).join('');
    return `<details class="kt-usfs-site"><summary>${esc(t("Forest Service site record says…"))}</summary>${facilities}<p class="kt-fine">${esc(t("Free text written by the Forest Service and matched by Recreation.gov facility ID.")+(separate?" "+t("Kept separate from the Recreation.gov records above."):"")+" "+t("Blank or ambiguous wording is unknown, never a statement of absence. Not current availability."))}</p><p class="kt-fine">${esc(t("Data retrieved {date}. CC BY 4.0.",{date:data.source.retrieved}))} <a href="${DataQuality.USFS_SITE_URL}" target="_blank" rel="noopener noreferrer">${esc(t("Forest Service source layer"))}</a></p></details>`;
  }
  // R8 (2.31.0): the amenity evidence the filters use, with source, scope and date for every statement.
  // Amenity filters match only what this block shows, at the scope it states.
  function osmRef(id){const m=String(id||'').match(/^osm:(node|way|relation|unknown):([^:]+)/);return m?`${m[1]}/${m[2]}`:String(id||'');}
  function osmLink(id,text){const m=String(id||'').match(/^osm:(node|way|relation):([0-9]+)$/);return m?`<a href="https://www.openstreetmap.org/${m[1]}/${m[2]}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`:esc(text);}
  const day=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d/.test(d)?d.slice(0,10):null;
  function amenityEvidenceText(p){
    const e=DataQuality.amenityEvidence(p),rig=DataQuality.campsiteRigActive(window.kamptrailFilters);
    const labels={toilet:t("Toilets"),water:t("Drinking water"),dump:t("Dump station"),shower:t("Showers")};
    const status={present:t("reported"),absent:t("source says no"),conflict:t("sources disagree"),unrecognized:t("value not recognized"),unknown:t("unknown")};
    const when=r=>{const d=day(r.date);if(!d)return t("date unknown");return r.source==='osm'?t("survey date {date}",{date:d}):r.source==='usfs'?t("updated {date}",{date:d}):d;};
    const who=r=>r.source==='osm'?osmLink(r.record,t("OpenStreetMap element {ref}",{ref:osmRef(r.record)})):r.source==='ridb'?esc(t('Recreation.gov facility {id}',{id:r.record.slice(5)})):r.source==='usfs'?esc(r.name?t("Forest Service site record: {name}",{name:r.name}):t("Forest Service site record")):esc(t("{source} listing record",{source:r.label||r.record}));
    const scope=r=>r.scope==='element'?t("whole mapped element"):r.scope==='listing_record'?t("this listing's own record"):r.scope==='site_record'?t("site record"):r.scope==='other_site_record'?t("different site ({type}), not this campground",{type:r.type||t("type unknown")}):t("{count} of {total} campsite records, not every site",{count:r.count,total:r.total});
    const part=r=>`${who(r)} <span class="kt-muted">(${esc(scope(r))}${r.value!=null&&r.source!=='ridb'?` · ${esc(t("value “{value}”",{value:String(r.value).slice(0,120)}))}`:''} · ${esc(when(r))})</span>`;
    const rows=DataQuality.FILTER_AMENITIES.map(a=>{
      const x=e.amenities[a],refs=[...x.positive,...x.negative,...x.conflict,...(x.status==='unrecognized'?x.other:[]),...x.elsewhere];
      return `<li data-amenity="${a}" data-status="${x.status}"><strong>${esc(labels[a])}:</strong> ${esc(status[x.status])}${refs.length?`: ${refs.map(part).join('; ')}`:''}</li>`;
    }).join('');
    const osm=e.sources.find(s=>s.source==='osm');
    const osmBlock=osm?`<p class="kt-fine kt-osm-amenities">${osmLink(osm.record,t("OpenStreetMap element {ref}",{ref:osmRef(osm.record)}))}: <span class="kt-usfs-text">${esc(Object.entries(osm.tags).map(([k,v])=>`${k}=${v}`).join(', '))}</span>. ${esc(t("Survey: {date}.",{date:day(osm.date)||t("date unknown")}))} ${esc(t("Retrieved: {date}.",{date:day(osm.retrieved)||t("date unknown")}))} ${esc(t("Tags describe this mapped element only. A retrieval date is not a survey date."))}</p>`:'';
    const members=e.members.length?`<details class="kt-amenity-members"><summary>${esc(t("Merged elements, not used for this listing ({count})",{count:e.members.length}))}</summary><ul>${e.members.map(m=>`<li data-member="${esc(m.source_record_id)}">${/^osm:/.test(m.source_record_id)?osmLink(m.source_record_id,t("OpenStreetMap element {ref}",{ref:osmRef(m.source_record_id)})):esc(t("{source} listing record",{source:m.source||m.source_record_id}))}: <span class="kt-usfs-text">${esc(Object.entries(m.fields).map(([k,v])=>`${k}=${v}`).join(', '))}</span> <span class="kt-muted">(${esc(t("Survey: {date}.",{date:day(m.observed_at)||t("date unknown")}))} ${esc(t("Retrieved: {date}.",{date:day(m.retrieved_at)||t("date unknown")}))})</span></li>`).join('')}</ul><p class="kt-fine">${esc(t("These observations belong to other records merged into this listing, such as a single site or a duplicate outline. They are not used for this listing's amenities or filters."))}</p></details>`:'';
    const rigNote=rig&&DataQuality.FILTER_AMENITIES.some(a=>e.amenities[a].positive.some(r=>r.scope==='campsite_records'))?`<p class="kt-fine">${esc(t("A campsite length or hookup filter is on. Recreation.gov campsite-record amenities do not count toward amenity filters then, because they are not linked to the campsite that fits."))}</p>`:'';
    if(e.state==='no_source')return `<div class="kt-amenity-evidence" data-state="no_source"><strong>${t("Amenity evidence:")}</strong> ${esc(t("No amenity source for this listing."))}${members}</div>`;
    return `<div class="kt-amenity-evidence" data-state="evidence"><strong>${t("Amenity evidence:")}</strong><ul>${rows}</ul>${osmBlock}<p class="kt-fine">${esc(t("Amenity filters match only the evidence listed here, at its stated scope. Unknown is not absence."))}</p>${rigNote}${members}</div>`;
  }
  // 2.34.0: rig suitability from the listing's own sources only. Merged elements' rig tags are listed as not used.
  function rigEvidenceText(p){
    const e=DataQuality.rigEvidence(p);
    const status={present:t("reported"),absent:t("source says no"),conflict:t("sources disagree"),unrecognized:t("value not recognized")};
    const who=r=>r.source==='osm'?`${osmLink(r.record,t("OpenStreetMap element {ref}",{ref:osmRef(r.record)}))} <span class="kt-muted">(${esc(r.key)}=${esc(r.value)})</span>`:r.source==='ridb'?esc(t("Recreation.gov facility {id}: {count} of {total} campsite records list RV or trailer equipment",{id:r.record.slice(5),count:r.count,total:r.total})):r.source==='record'?esc(t("{source} listing record",{source:r.label||r.record})):'';
    const rows=Object.keys(DataQuality.RIG_CATEGORIES).filter(c=>e.categories[c].status!=='unknown').map(c=>{const x=e.categories[c],refs=[...x.positive,...x.negative,...x.other,...x.conflict].map(who).filter(Boolean);return `<li data-rig="${c}" data-status="${x.status}"><strong>${esc(t({tent:'Tents',trailer:'Trailers and caravans',rv:'RV'}[c]))}:</strong> ${esc(status[x.status])}${refs.length?`: ${refs.join('; ')}`:''}</li>`;}).join('');
    const members=e.members.length?`<details class="kt-rig-members"><summary>${esc(t("Merged elements, rig tags not used for this listing ({count})",{count:e.members.length}))}</summary><ul>${e.members.map(m=>`<li data-member="${esc(m.source_record_id)}">${/^osm:/.test(m.source_record_id)?osmLink(m.source_record_id,t("OpenStreetMap element {ref}",{ref:osmRef(m.source_record_id)})):esc(t("{source} listing record",{source:m.source||m.source_record_id}))}: <span class="kt-usfs-text">${esc(Object.entries(m.fields).map(([k,v])=>`${k}=${v}`).join(', '))}</span></li>`).join('')}</ul><p class="kt-fine">${esc(t("These rig tags belong to other records merged into this listing, such as a separate loop or a duplicate outline. They are not used for this listing's rig types or filters."))}</p></details>`:'';
    if(!rows&&!members)return '';
    return `<div class="kt-rig-evidence" data-state="${e.state}"><strong>${t("Rig types reported:")}</strong>${rows?`<ul>${rows}</ul>`:` ${esc(t("No rig source for this listing."))}`}${members}</div>`;
  }
  function popupLayout(){
    const size=state.map?.getSize?.()||{},width=Number.isFinite(size.x)?size.x:390,height=Number.isFinite(size.y)?size.y:400;
    return {width:Math.max(100,Math.min(300,width-70)),height:Math.max(80,Math.min(360,height-160))};
  }
  function popupOptions(){return {maxWidth:popupLayout().width,autoPanPaddingTopLeft:[12,80],autoPanPaddingBottomRight:[12,28]};}
  // What a merged agency record says about opening, season, restrictions or fee, kept as that record's statement
  // with its source and date. It never sets this listing's own status (2.60.5).
  function memberNotices(p){
    return (Array.isArray(p.member_notices)?p.member_notices:[]).map(n=>{
      const parts=[];
      if(n.open_status)parts.push(t("status “{0}”", {"0":esc(n.open_status)}));
      if(n.season)parts.push(t("season “{0}”", {"0":esc(n.season)}));
      if(n.restrictions)parts.push(t("restrictions “{0}”", {"0":esc(n.restrictions.length>180?n.restrictions.slice(0,177)+'…':n.restrictions)}));
      if(n.stay_limit)parts.push(t("stay limit “{0}”", {"0":esc(n.stay_limit)}));
      // The fee wording is listed here only when this listing did not take its fee class from the same record.
      if(n.fee_text&&p.fee_source_record_id!==n.source_record_id)parts.push(t("fee “{0}”", {"0":esc(n.fee_text.length>180?n.fee_text.slice(0,177)+'…':n.fee_text)}));
      if(!parts.length)return '';
      const url=safeUrl(n.source_url),who=esc(n.source==='US Forest Service'?t("Forest Service"):(n.source||t("Source")));
      return `<div class="kt-member-notice" data-kt-member="${esc(n.source_record_id)}"><strong>${n.retrieved_at?t("A separate {0} record for this campground, imported {1}, says:", {"0":who,"1":esc(n.retrieved_at)}):t("A separate {0} record for this campground says:", {"0":who})}</strong> ${parts.join('; ')}. ${t("This is that record’s wording on the import date. It does not set the status shown for this listing and may be out of date. Confirm with the operator.")}${url?` <a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${t("Open that record’s page")}</a>`:''}</div>`;
    }).join('');
  }
  // Operator directions belong to the retained listing only. Do not match nearby sites,
  // aliases or merged members. No geometry, routing actions or suitability changes.
  const nyArrivals = new Map([
    ['osm:relation:8428259', {
      name:'Lake George Battleground Campground',
      url:'https://dec.ny.gov/places/lake-george-battleground-campground',
      approach:'NYS DEC recommends I-87 Exit 21. Follow Route 9N north about 1 mile to the entrance on the right. Check your reservation for 2224 State Route 9.'
    }],
    ['osm:way:429545489', {
      name:'Hearthstone Point Campground',
      url:'https://dec.ny.gov/places/hearthstone-point-campground-and-day-use-area',
      approach:'NYS DEC recommends I-87 Exit 22. Follow Route 9N north about 2 miles to the entrance on the right at 3298 Lake Shore Drive.'
    }],
    ['osm:way:1144361693', {
      name:'Lake Placid / Whiteface Mtn. KOA Holiday',
      url:'https://koa.com/campgrounds/lake-placid/',
      approach:'From the south, KOA recommends I-87 Exit 30. From the north, use Exit 34. Check your reservation before choosing an entrance in Wilmington. Mountainside is at 5591 NY-86 and Riverside RV sites are at 5636 NY-86.',
      maxSiteFt:45
    }]
  ]);
  function arrivalNote(p) {
    const a=nyArrivals.get(p.id);
    if(!a || p.name!==a.name || p.state!=='NY')return '';
    return '<section class="kt-arrival" lang="en"><strong>Arrival directions</strong><p aria-live="polite">'+
      esc(arrivalText(a))+'</p><a href="'+esc(a.url)+'" target="_blank" rel="noopener noreferrer">Operator directions</a>'+
      '<div class="kt-fine">Checked Dec 29, 2026 online. Confirm current access and follow posted signs.</div></section>';
  }

  function arrivalText(a){
    const F=window.KampTrailFilters;
    const rig=F?.rigCriteria?.()||{};
    const notes=[a.approach];
    if(a.maxSiteFt)notes.push('KOA lists a 45 ft maximum for RV sites. This is a site limit, not a road clearance.');
    if(rig.lengthFt>0){
      const label=F.rigLengthText?.(rig.lengthFt)||rig.lengthFt+' ft';
      notes.push((rig.source==='profile'?'My rig':'Filters')+' · campsite fit length: '+label+'.');
      if(a.maxSiteFt && Math.round(rig.lengthFt*304.8)>a.maxSiteFt*304.8)
        notes.push('Your requested length exceeds the published maximum. Contact KOA before booking.');
      else notes.push('Check that length against the individual site and confirm space to turn at the entrance.');
    }else notes.push('Check the length of the individual site and the entrance turn before booking.');
    if(['trailer','fifth_wheel','pop_up'].includes(rig.type))
      notes.push('Ask the operator where to unhitch and whether the full combination can enter.');
    else if(['motorhome','camper_van','truck_camper'].includes(rig.type))
      notes.push('If towing a vehicle, confirm where to disconnect it before entering the loop.');
    return notes.join(' ');
  }

  // Refresh only notes that passed the identity and access checks at render time.
  function refreshArrivalNotes(){
    for(const note of document.querySelectorAll?.('.kt-site-popup[data-kt-place-id] .kt-arrival > p')||[]){
      const a=nyArrivals.get(note.closest('[data-kt-place-id]')?.dataset.ktPlaceId);
      if(!a)continue;
      const text=arrivalText(a);
      if(note.textContent!==text)note.textContent=text;
    }
  }
  window.addEventListener?.('kamptrail:filterschanged',refreshArrivalNotes);
  window.addEventListener?.('kamptrail:rigprofilechanged',refreshArrivalNotes);


  // Never use an absorbed listing's id or website to infer a booking window.
  function reservationPanel(p){
    const way=/^osm:way:([0-9]+)$/.exec(p.id||'')?.[1];
    const mapped=way&&p.source_url==='https://www.openstreetmap.org/way/'+way&&({'1107154596':'232487','171124802':'232490'})[way];
    const id=mapped||/^ridb:([1-9][0-9]*)$/.exec(p.id||'')?.[1];
    const bookingURL='https://www.recreation.gov/camping/campgrounds/'+id;
    if(!id||(!mapped&&p.source_url!==bookingURL))return '';
    const rules={
      '232487':['TN','Elkmont Campground'],
      '232445':['UT','Watchman Campground'],
      '232490':['AZ','Mather Campground']
    };
    const rule=rules[id];
    const known=rule&&p.state===rule[0]&&String(p.name).trim().toLowerCase()===rule[1].toLowerCase();
    if(mapped&&!known)return '';
    const note=known?'Standard campsites can open up to six months ahead. Confirm the exact release time, dates and exceptions.':'Open the official listing and check Seasons & Fees for the booking window. Some sites have different rules or cannot be reserved.';
    return '<section class="kt-booking" lang="en"><strong>Reservation planning</strong><p>'+note+' Availability is not checked here.</p>'+
      '<p><a class="kt-book-link" href="'+esc(bookingURL)+'" target="_blank" rel="noopener noreferrer">Check dates on Recreation.gov</a></p>'+
      '<p><a class="kt-book-link" href="https://boondockorbust.com/campground-reservation-calculator/#booking-'+(known?id:'custom')+'" target="_blank" rel="noopener noreferrer">Plan a release date and countdown</a></p></section>';
  }

  function popup(site) {
    const p=site.properties,[lng,lat]=site.geometry.coordinates;
    const status=typeof p.open_status==='string'?p.open_status.trim().toLowerCase():'';
    // A reviewed dated closure notice in the facility's own record outranks a member's open status (owner decision 2026-11-01).
    const ownClosure=p.own_closure_notice&&['closed','temporarily closed'].includes(p.own_closure_notice.status)?p.own_closure_notice:null;
    const closure=ownClosure?ownClosure.status:['closed','temporarily closed'].includes(status)?status:null;
    // Rig and amenity provenance debt (2.34.0): operator and website may be inherited from a merged record and are
    // not yet guarded. The popup never shows operator. source_url is normalized from the listing's own record and is
    // set for every published listing, so the inherited website below is never reached. tests/rig-ownership.test.js pins this.
    const sourceURL=safeUrl(p.source_url || p.website || p.url);
    const siteId=esc(p.id);
    const pin=DataQuality.reviewedPin(site);
    const otherId=pin?.together&&pin.records.find(([id])=>id!==p.id)?.[0];
    const other=otherId&&api.getCampsiteById(otherId);
    const switchRecord=other&&DataQuality.reviewedPin(other)===pin&&(state.displayAlternatives?.has(otherId)||state.displayAlternatives?.has(p.id))
      ? '<button type="button" class="kt-linkbtn" data-kt-action="other-record" data-siteid="'+esc(otherId)+'">'+esc(t('View other record'))+'</button>' : '';
    const layout=popupLayout();
    const routing=DataQuality.routingAction(p,lat,lng),access=routing.access;
    return `<div class="kt-site-popup" data-kt-place-id="${siteId}" tabindex="0" role="region" aria-label="${esc(t('Campsite details'))}" style="min-width:${Math.min(220,layout.width)}px;max-width:${layout.width}px;max-height:${layout.height}px;color:#263443">
      <h2 style="margin:0 0 8px;font-size:15px">${esc(p.name)}</h2>
      ${window.KampTrailZion?.listing(p)?'<p class="kt-stay-warn">'+esc(window.KampTrailZion.caution(p))+'</p>':''}
      ${window.KampTrailMoab?.listing(p)?'<p class="kt-stay-warn">'+esc(window.KampTrailMoab.caution(p))+'</p>':''}
      ${window.KampTrailGunnison?.listing(p)?'<p class="kt-stay-warn">'+esc(window.KampTrailGunnison.caution(p))+'</p>':''}
      ${access?`<div class="kt-access-restriction"><strong>${esc(t("Access, in BLM’s words:"))}</strong> “${esc(access.text)}” <span class="kt-muted">(${esc(t("Bureau of Land Management"))}${access.retrieved_at?t(", imported {0}", {"0":(esc(access.retrieved_at))}):''})</span><br>${esc(routing.kind==='map_point'?t("BLM describes arrival by river or on foot, so no driving directions are offered. The map link shows the point only. Confirm access with the BLM field office."):t("BLM names four-wheel drive for this site. Directions do not check the road or your vehicle. Confirm access with the BLM field office."))}</div>`:''}
      ${pin?'<div class="kt-fine kt-shared-pin">'+esc(t(pin.note))+' '+switchRecord+'</div>':''}
      ${p.group_camp?`<div class="kt-group-camp"><strong>${esc(t("Scout or group camp. Public access not confirmed."))}</strong> ${esc(t("This comes from the camp’s name, operator or tags in OpenStreetMap. Ask the operator before you plan a stay."))}</div>`:''}
      ${p.scenic_road?`<div class="kt-scenic-road"><strong>${esc(t("Scenic road. The pin marks the road, not a campsite."))}</strong> ${esc(t("BLM says you can camp in places along this road. Ask the BLM field office where, and what it costs."))}</div>`:''}
      ${p.record_override?.note?'<p class="kt-record-scope">'+esc(t(p.record_override.note))+'</p>':''}
      ${p.record_override?.state_applied?`<div class="kt-fine"><a href="${esc(safeUrl(p.record_override.source_url))}" target="_blank" rel="noopener noreferrer">${t('State correction source')}</a> · ${esc(p.record_override.checked_at)}</div>`:''}
      ${closure?`<div class="kt-closure-notice"><strong>${ownClosure?.current_record_supports_notice===false?t("Earlier agency notice:"):t("Agency reports:")} ${esc(closure)}.</strong> ${ownClosure?.current_record_supports_notice===false?t("Current status is unverified. Confirm reopening with the operator."):t("Confirm reopening with the operator.")}${ownClosure?.notice_date?t(" Notice dated {0}.", {"0":(esc(ownClosure.notice_date))}):''}${p.season?t(" Season reported: {0}.", {"0":(esc(p.season))}):''}</div>`:''}
      ${closure || access || routing.kind==='location_under_review' ? '' : arrivalNote(p)}
      ${closure || access || routing.kind==='location_under_review' ? '' : reservationPanel(p)}
      <div><strong>${t("Cost:")}</strong> ${esc(costText(p))}${p.fee_evidence?` <span class="kt-muted">(${esc(p.fee_evidence)})</span>`:''}</div>
      ${p.fee_text?`<div class="kt-fee-evidence"><span class="kt-muted">${esc(p.fee_source||t("Source"))}${p.fee_checked?t(", imported {0}", {"0":(esc(p.fee_checked))}):''}:</span> “${esc(p.fee_text.length>220?p.fee_text.slice(0,217)+'…':p.fee_text)}”</div>`:''}
      ${p.fee_status==='free'||p.fee_status==='conditional'?`<div class="kt-fine">${t("This is the camping fee only. Entrance fees, passes, permits, or reservation charges may still apply.")}</div>`:''}
      ${p.fee_conflict?`<div class="kt-fine">${t("Sources disagree on the fee, so it shows as unknown.")}</div>`:''}
      ${p.open_status&&status!=='none'&&!closure?`<div><strong>${t("Status (agency):")}</strong> ${esc(p.open_status)}${p.season?t(" · season {0}", {"0":(esc(p.season))}):''}</div>`:''}
      ${memberNotices(p)}
      ${p.restrictions?`<div><strong>${t("Restrictions:")}</strong> ${esc(p.restrictions.length>180?p.restrictions.slice(0,177)+'…':p.restrictions)}</div>`:''}
      ${p.stay_limit?`<div><strong>${t("Stay limit:")}</strong> ${esc(p.stay_limit)}</div>`:''}
      ${p.reservable?`<div class="kt-fine">${String(p.id).startsWith('blm-site:')?t("BLM lists this site as reservable. Its record does not name where to book. Ask the BLM field office. Reservation charges may apply. That alone does not show the camping fee."):t("Reservable on Recreation.gov. Reservation charges may apply. That alone does not show the camping fee.")}</div>`:''}
      <div><strong>${t("Type:")}</strong> ${esc(pin&&p.id.startsWith('blm-area:')?t('Recreation area'):p.record_override?.scope==='management_area'?t('Management area'):uiLabel('type',p.type))}</div>
      ${p.type==='lodging'&&p.kt_accommodation==='cabins'&&p.ridb_overnight_sites>1?'<p class="kt-fine kt-multi-cabin">'+esc(t("This one listing covers {0} cabins in the facility’s Recreation.gov record. The map point does not locate a particular cabin.", {"0":String(p.ridb_overnight_sites)}))+'</p>':''}
      ${p.camping_evidence==='owner_review_evidence_changed'?'<p class="kt-fine kt-review-changed">'+esc(t("This listing’s own record changed after its type was reviewed. It shows as Other until it is reviewed again."))+'</p>':p.camping_evidence==='proposed_withdrawal_pending_review'?'<p class="kt-fine kt-pending-withdrawal">'+esc(t("This location is under review for removal from campsite search. Its own record does not establish camping. It stays listed until the review is decided."))+'</p>':p.camping_classification==='published_pending_review'?'<p class="kt-fine">'+esc(p.type_evidence?.kind==='owner_reviewed_own_record'&&p.type!=='other'?t("This listing remains under review. Its own source record still supports the camping type shown."):t("This previously listed location is under review. Its record does not establish the camping type at this point."))+'</p>':''}
      ${p.type_evidence?.kind==='held_published_label'?'<p class="kt-fine kt-held-label">'+esc(t("The type shown is the label published before this review. Its camping type is unverified."))+'</p>':''}
      ${p.camping_evidence==='reviewed_own_facility_record'||p.type_evidence?.kind==='owner_reviewed_own_record'?'<p class="kt-fine">'+esc(p.type_evidence?.kind==='owner_reviewed_own_record'&&p.type!=='other'?t("Camping and this camping type are described in this facility’s own Recreation.gov record."):t("Camping is described in this facility’s own Recreation.gov record. Its camping type is unverified."))+'</p>':''}
      <div><strong>GPS:</strong> <span class="kt-coordinates">${lat.toFixed(5)}, ${lng.toFixed(5)}</span></div>
      ${window.KampTrailForecast?.active(window.kamptrailFilters)?`<p class="kt-forecast-evidence kt-fine">${esc(window.KampTrailForecast.describe(site,window.kamptrailFilters))}</p>`:''}
      <div class="kt-elevation-evidence">${esc(DataQuality.elevationText(site,window.kamptrailFilters?.elevationUnit||'ft'))}</div>
      ${DataQuality.elevationInfo(site)?`<p class="kt-fine">${t("Interpolated terrain from ")}<a href="${DataQuality.ELEVATION_SOURCE}" target="_blank" rel="noopener noreferrer">USGS 3DEP</a>${t(". Retrieval date is not acquisition date. Source grid resolution does not guarantee point accuracy, road grade or RV clearance.")}</p>`:''}
      ${access?'':`<div><strong>${t("Access reported:")}</strong> ${esc(p.access_label || p.access || t("Not verified"))}</div>`}
      ${!access&&String(p.id).startsWith('blm-site:')&&typeof p.source_description==='string'&&p.source_description.trim()?`<div class="kt-source-description"><span class="kt-muted">${esc(t("BLM description{0}:", {"0":(p.fee_checked?t(", imported {0}", {"0":(esc(p.fee_checked))}):'')}))}</span> “${esc(p.source_description.trim().slice(0,255))}”</div>`:''}
      ${String(p.id).startsWith('blm-site:')&&typeof p.source_description==='string'&&p.source_description.trim()?`<div class="kt-fine kt-source-description-note">${esc(t("KampTrail shows BLM’s description as written. Amenities, seasons or prices it mentions are not used in filters or in the other fields here."))}</div>`:''}
      ${amenityEvidenceText(p)}
      ${ridbAmenitiesText(p)}
      ${usfsSiteText(p)}
      <!-- Bundled road_difficulty holds surface labels with no attributable source, so it is not shown. Approach difficulty comes only from dated visitor reports. -->
      ${rigEvidenceText(p)}
      ${rvText(p)}
      ${window.KampTrailDiscovery?.summary(p)?`<div><strong>${t("Community rating:")}</strong> ${esc(t("{0}/5 · {1} published {2} · latest visit {3}",{'0':(window.KampTrailDiscovery.summary(p).rating_sum/window.KampTrailDiscovery.summary(p).rating_count).toFixed(1),'1':window.KampTrailDiscovery.summary(p).rating_count,'2':t(window.KampTrailDiscovery.summary(p).rating_count===1?'review':'reviews'),'3':window.KampTrailDiscovery.summary(p).latest_visit}))}</div>`:''}
      <details class="kt-seasonal-scores"><summary>${t("Seasonal visit sub-ratings")}</summary><p class="kt-seasonal-values">${esc(window.KampTrailDiscovery?.summary(p)?window.KampTrailDiscovery.seasonalText(window.KampTrailDiscovery.seasonalScores(window.KampTrailDiscovery.summary(p).observations)):t("Open Reviews and photos to load published numeric sub-ratings."))}</p><p class="kt-fine">${t("Subjective 1–5 scores; at least 3 explicit ratings per aspect and season for an average. US calendar seasons combine years. Not current conditions or safety guarantees.")}</p></details>
      ${p.rating!==null?`<div><strong>${t("Source rating:")}</strong> ${p.rating}/5${p.reviews_count?` (${p.reviews_count}${t(' reviews')})`:''}</div>`:''}
      <p style="font-size:11px;line-height:1.4">${t("Confirm current fees, access, and camping rules with the operator before traveling.")}${p.attributes_unverified?t(" Legacy inferred fees and amenities are hidden."):''}</p>
      ${sourceURL?`<p><a href="${esc(sourceURL)}" target="_blank" rel="noopener noreferrer">${t("Check source / operator")}</a></p>`:''}
      ${coverageHTML(p,lat,lng,siteId)}
      <div class="kt-popup-actions">
        ${window.KampTrailTrip?.hasStop?.(p.id,site)?`<button type="button" class="kt-saved-stop" aria-label="${esc(t("Saved. Open saved stops"))}" data-kt-action="trip" data-siteid="${siteId}">${t("Saved")}</button>`:`<button type="button" data-kt-action="trip" data-siteid="${siteId}">${t("Save stop")}</button>`}
        <a href="${esc(routing.href)}" target="_blank" rel="noopener noreferrer" data-kt-routing="${routing.kind}">${routing.kind==='map_point'?t("Map point (no driving route)"):routing.kind==='directions_four_wheel_drive'?t("Directions (BLM names 4WD)"):t("Directions")}</a>
        <button type="button" data-kt-action="share" data-siteid="${siteId}">${t("Share")}</button>
      </div>
      <div class="kt-popup-actions kt-popup-more">
        <button type="button" data-kt-action="permissions" data-siteid="${siteId}">${t("Overnight permission")}</button>
        <button type="button" data-kt-action="fees" data-siteid="${siteId}">${t("Fee evidence")}</button>
        <button type="button" data-kt-action="weather" data-siteid="${siteId}">${t("Forecast + elevation")}</button>
        <button type="button" data-kt-action="alerts" data-siteid="${siteId}">${t("Weather alerts")}</button>
        <button type="button" data-kt-action="environment" data-siteid="${siteId}">${t("Fire and smoke nearby")}</button>
        <button type="button" data-kt-action="land" data-siteid="${siteId}">${t("Land manager")}</button>
        <button type="button" data-kt-action="roads" data-siteid="${siteId}">${t("Approach roads")}</button>
        <button type="button" data-kt-action="nearby" data-siteid="${siteId}">${t("Nearest RV services")}</button>
      </div>
      <div class="kt-popup-extra"></div>
      <p><button type="button" class="btn" data-kt-action="reviews" data-siteid="${siteId}">${t("Reviews and photos")}</button></p>
      <p class="kt-fine"><button type="button" class="kt-linkbtn" data-kt-action="fix" data-siteid="${siteId}">${t("Suggest a fix")}</button> ${t("No account needed. A moderator reviews every report.")}</p>
    </div>`;
  }
  function updateMarkers() {
    if(!state.map||!state.clusterGroup)return;
    state.displayAlternatives=new Map();
    const filtered=DataQuality.displayPins(DataQuality.applyFilters(state.allCampsites,api.getCurrentFilters()),x=>x,state.displayAlternatives);
    const activeIds=new Set(filtered.map(f=>f.properties.id));
    for(const [id,marker] of state.markers){if(!activeIds.has(id)){state.clusterGroup.removeLayer(marker);state.markers.delete(id);}}
    const additions=[];
    for(const site of filtered){
      const id=site.properties.id;
      if(state.markers.has(id)){const m=state.markers.get(id);if(!m.isPopupOpen?.())m.setPopupContent(popup(site));continue;}
      const [lng,lat]=site.geometry.coordinates,p=site.properties;
      const color=p.fee_status==='free'?'#258543':p.fee_status==='conditional'?'#b07d10':p.fee_status==='paid'?'#2375b9':'#687780';
      const icon=L.divIcon({html:`<span style="display:block;background:${color};width:12px;height:12px;border-radius:50%;border:2px solid #fff;box-shadow:0 1px 4px #333"></span>`,className:'custom-marker',iconSize:[16,16],iconAnchor:[8,8]});
      const marker=L.marker([lat,lng],{icon,title:p.name}).bindPopup(popup(site),popupOptions());
      // Keep live controls intact while open, then render any deferred evidence
      // from the latest record before this marker is opened again.
      // Leaflet still has the closing popup on the map. Refresh its content now
      // for immediate reopen, but don't let this update start a second pan.
      marker.on('popupclose',event=>{
        const current=api.getCampsiteById(id);
        if(!current)return;
        const options=event.popup?.options,autoPan=options?.autoPan;
        if(options)options.autoPan=false;
        try{marker.setPopupContent(popup(current));}
        finally{if(options)options.autoPan=autoPan;}
      });
      marker.kamptrailId=id;state.markers.set(id,marker);additions.push(marker);
    }
    // Adding markers re-clusters nearby ones, which would close an open popup and lose what the camper
    // opened in it (services, land manager). Hold new markers until that popup closes.
    if(state.map._popup?.isOpen?.()){
      if(additions.length){(state.heldMarkers||(state.heldMarkers=[])).push(...additions);
        if(!state.flushHeld){state.flushHeld=()=>{const held=(state.heldMarkers||[]).filter(m=>state.markers.get(m.kamptrailId)===m);state.heldMarkers=[];if(held.length)state.clusterGroup.addLayers?state.clusterGroup.addLayers(held):held.forEach(m=>state.clusterGroup.addLayer(m));};state.map.on('popupclose',()=>setTimeout(()=>{if(!state.map._popup?.isOpen?.())state.flushHeld();},0));}}
    } else if(additions.length&&(state.chunking=true))state.clusterGroup.addLayers?state.clusterGroup.addLayers(additions):additions.forEach(m=>state.clusterGroup.addLayer(m));
    state.config.onFilterUpdate?.(filtered.length,state.allCampsites.length);
    notify();
  }
  async function loadBatch(codes,retry=false) {
    const list=[...new Set(codes)].filter(c=>STATE_BOUNDS[c]);let next=0;
    async function worker(){while(next<list.length){const code=list[next++];await loadState(code,{retry});updateMarkers();}}
    await Promise.all(Array.from({length:Math.min(4,list.length)},worker));
    updateMarkers();
    return api.getLoadStatus();
  }
  // ---- Zoom-gated loading: below DETAIL_ZOOM show per-state totals and download nothing. ----
  const DETAIL_ZOOM=8;
  const detailVisible=()=>!!state.map&&state.map.getZoom()>=DETAIL_ZOOM;
  const short=n=>n>=1000?`${(n/1000).toFixed(n>=10000?0:1).replace(/\.0$/,'')}k`:String(n);
  // Each listing counts once, in the state whose boundary holds it. Forest Service and BLM listings are already in
  // these counts, so the agency index adds nothing here (2.69.0).
  function stateTotals() {
    const totals={};
    for(const s of state.index?.states||[])if(STATE_BOUNDS[s.state]&&Number.isFinite(s.count))totals[s.state]=(totals[s.state]||0)+s.count;
    return totals;
  }
  // Visual centers where a bounding-box center falls in water or far from most of the state.
  const BUBBLE_ANCHOR={AK:[64.2,-152.5],FL:[28.4,-81.7],MI:[43.8,-84.7],HI:[20.6,-156.9],LA:[31.0,-92.3],MA:[42.35,-71.9],MD:[39.3,-76.9],ME:[45.3,-69.2],NY:[42.9,-75.3],VA:[37.6,-78.6],ID:[44.2,-114.6],MN:[46.2,-94.4],TX:[31.3,-99.3]};
  function bubbleIcon(size,n,dx=0,dy=0){
    return L.divIcon({className:'kt-state-bubble',html:`<span style="width:${size}px;height:${size}px${size<32?';font-size:10px':''}">${short(n)}</span>`,iconSize:[size,size],iconAnchor:[size/2-dx,size/2-dy]});
  }
  function buildOverview() {
    const group=L.layerGroup();group.items=[];
    for(const [code,n] of Object.entries(stateTotals())){
      if(!n)continue;const b=STATE_BOUNDS[code];
      const size=n>=5000?46:n>=1000?40:34;
      const ll=BUBBLE_ANCHOR[code]||[(b.s+b.n)/2,(b.w+b.e)/2];
      const m=L.marker(ll,{icon:bubbleIcon(size,n),title:t("{0}: {1} campsite listings. Select to zoom in.", {"0":(code),"1":(n.toLocaleString(window.KampTrailI18n?.locale() || 'en-US'))}),keyboard:true,zIndexOffset:n});
      m.on('add',()=>{const el=m.getElement?.();if(el)el.setAttribute('aria-label',t('{state}: {short}, {count} campsite listings. Select to zoom in.',{state:window.KampTrailStateNames?.[code]||code,short:short(n),count:n.toLocaleString(window.KampTrailI18n?.locale()||'en-US')}));});
      m.on('click',()=>{state.map.fitBounds([[b.s,b.w],[b.n,b.e]],{maxZoom:9});if(state.map.getZoom()<DETAIL_ZOOM)state.map.setView([(b.s+b.n)/2,(b.w+b.e)/2],DETAIL_ZOOM);});
      group.addLayer(m);group.items.push({code,n,base:size,size,ll,marker:m,line:null,dx:0,dy:0});
    }
    return group;
  }
  // Small eastern states overlap at national zoom. Larger totals keep their place, and each smaller
  // bubble moves to the nearest free spot, preferring east and south (open water), with a leader line.
  const BUBBLE_DIRECTIONS=[0,30,-30,60,90,-60,120,150,180,-90,-120,-150].map(d=>d*Math.PI/180);
  function layoutOverview() {
    const g=state.overview;if(!g||!g.items||!state.map||!state.map.hasLayer(g))return;
    const placed=[],scale=state.map.getZoom()<=4?0.72:1;
    for(const it of [...g.items].sort((a,b)=>b.n-a.n)){
      const size=Math.round(it.base*scale),resized=size!==it.size;it.size=size;
      const p=state.map.latLngToLayerPoint(it.ll);
      const free=(x,y)=>placed.every(q=>Math.hypot(q.x-x,q.y-y)>=(q.r+Math.max(44,it.size)/2+3));
      let dx=0,dy=0;
      if(!free(p.x,p.y)){
        let found=false;
        for(let ring=1;ring<=16&&!found;ring++){
          const dist=ring*it.size*0.75;
          for(const a of BUBBLE_DIRECTIONS){const x=p.x+Math.cos(a)*dist,y=p.y+Math.sin(a)*dist;if(free(x,y)){dx=Math.round(x-p.x);dy=Math.round(y-p.y);found=true;break;}}
        }
      }
      placed.push({x:p.x+dx,y:p.y+dy,r:Math.max(44,it.size)/2});
      if(resized||dx!==it.dx||dy!==it.dy){it.dx=dx;it.dy=dy;it.marker.setIcon(bubbleIcon(it.size,it.n,dx,dy));const el=it.marker.getElement?.();if(el)el.setAttribute('aria-label',t('{state}: {short}, {count} campsite listings. Select to zoom in.',{state:window.KampTrailStateNames?.[it.code]||it.code,short:short(it.n),count:it.n.toLocaleString(window.KampTrailI18n?.locale()||'en-US')}));}
      if(dx||dy){const end=state.map.layerPointToLatLng([p.x+dx,p.y+dy]);if(it.line)it.line.setLatLngs([it.ll,end]);else it.line=L.polyline([it.ll,end],{className:'kt-state-leader',interactive:false,weight:1.5,color:'#24613f',opacity:.8});if(!g.hasLayer(it.line))g.addLayer(it.line);}
      else if(it.line&&g.hasLayer(it.line))g.removeLayer(it.line);
    }
  }
  function syncMode() {
    if(!state.map||!state.clusterGroup)return;
    const detail=detailVisible();
    if(detail){
      if(state.overview&&state.map.hasLayer(state.overview))state.map.removeLayer(state.overview);
      if(!state.map.hasLayer(state.clusterGroup))state.map.addLayer(state.clusterGroup);
    } else {
      if(state.map.hasLayer(state.clusterGroup))state.map.removeLayer(state.clusterGroup);
      if(!state.overview)state.overview=buildOverview();
      if(!state.map.hasLayer(state.overview)){state.map.addLayer(state.overview);layoutOverview();}
    }
  }
  function requestForecast(force=false){
    if(detailVisible()&&window.KampTrailForecast?.active(api.getCurrentFilters()))return window.KampTrailForecast.ensureStates(getVisibleStates(),{force});
    return Promise.resolve();
  }
  function onView() {
    syncMode();
    if(detailVisible()){requestForecast();return loadBatch(getVisibleStates(),false);}
    notify();return Promise.resolve(api.getLoadStatus());
  }
  const api=window.KampTrailData={
    version:'2.74.3',
    DETAIL_ZOOM,
    _overviewMoved:()=>(state.overview?.items||[]).filter(i=>i.dx||i.dy).map(i=>({code:i.code,dx:i.dx,dy:i.dy,leader:!!i.line&&state.overview.hasLayer(i.line)})),
    async init(map,config={}){
      window.addEventListener?.('kamptrail:discoveryupdated',()=>updateMarkers());
      window.addEventListener?.('kamptrail:forecastupdated',()=>{updateMarkers();requestForecast();});
      state.map=map;state.config=config;
      map.on('popupopen',event=>{const id=event.popup?.getElement?.()?.querySelector('[data-kt-place-id]')?.dataset.ktPlaceId;const site=id&&api.getCampsiteById(id);if(site)window.KampTrailBeta?.viewPlace(site);});
      state.clusterGroup=L.markerClusterGroup({maxClusterRadius:50,spiderfyOnMaxZoom:true,showCoverageOnHover:false,chunkedLoading:true,chunkProgress:(done,total)=>{state.chunking=done<total;}});
      let timer;
      map.on('zoomend',layoutOverview);
      map.on('moveend',()=>{syncMode();clearTimeout(timer);timer=setTimeout(onView,250);});
      // Optional evidence must not delay the map when its request is slow or unavailable.
      // Sidecar evidence attaches before deduplication, as in the index build, so arrival rebuilds.
      loadAmenityDetails().then(()=>{
        if(state.amenityDetails&&stateInputs.size){for(const code of stateInputs.keys())setStateInput(stateFeatures(code),code);rebuildCatalogue();}
        updateMarkers();
      });
      loadUSFSSiteDetails().then(()=>{
        if(state.usfsDetails&&stateInputs.size)rebuildCatalogue();
        updateMarkers();
      });
      // Identity hosts load beside the other small metadata; failure falls back without blocking.
      // Identity hosts are awaited at most 3 s beside the other metadata. A slow or failed file never
      // blocks the map: listings load in the no-merge fallback and reconcile when the file arrives.
      const hosts=ensureIdentity(true);
      await Promise.all([ensureHistory().catch(()=>{}),loadIndex().catch(()=>{}),ensureSiteDetails(),loadAgencyIndex(),Promise.race([hosts,new Promise(r=>{const t=setTimeout(r,3000);t?.unref?.();})])]);
      if(state.overview&&map.hasLayer(state.overview))map.removeLayer(state.overview);state.overview=null;
      await onView();
    },
    loadSearchIndex(force=false){
      if(force){searchLoad?.replace();state.searchIndexPromise=null;resolvedRedirects.clear();}
      if(!state.searchIndexPromise){
        const load=searchLoad=startLoad();
        state.searchIndexPromise=load.result=(async()=>{
          try{
            await ensureAdmission();load.check();
            const d=await fetchJSON('data/campsites/search-index.json',load);load.check();
            checkHistoryBinding(d);if(d.version!==1||!Array.isArray(d.sites))throw new Error('Search index unavailable');
            const data={...d,sites:d.sites.filter(s=>!historyIds.has(String(s.id))).map(s=>({...s,legacy_ids:(s.legacy_ids||[]).filter(id=>!historyIds.has(String(id)))}))};
            // The list is checked before anyone receives it, whoever asked for it.
            const hash=await catalogueHash(d.source_sha256);load.check();
            check.index={data,hash};announceCheck(true);
            return data;
          }catch(error){
            if(load.current()){state.searchIndexPromise=null;throw error;}
            // A caller of a replaced request gets the answer of the request that replaced it, a failure included.
            // After a reset there is none to give.
            if(searchLoad!==load&&searchLoad?.current()&&searchLoad.generation===load.generation)return searchLoad.result;
            throw historyUnavailable();
          }
        })();
      }
      return state.searchIndexPromise;
    },
    // Read-only render of one listing's popup markup, for tests and the evidence fixture.
    popupHTML:site=>popup(site),
    getDefaultFilters:defaults,
    getCurrentFilters:()=>window.kamptrailFilters || defaults(),
    updateFilters(filters){window.kamptrailFilters={...defaults(),...filters};updateMarkers();requestForecast();},
    getAllCampsites:()=>state.allCampsites,
    loadSiteStates,
    settleVerification,
    catalogueVerified,
    // The state file, only while it is verified. A caller that holds a name list passes it: a list other than the
    // one that was checked gets no states.
    getVerifiedSiteStates:list=>catalogueVerified()&&(!list||check.index?.data===list)?check.states:null,
    getSearchIndex:()=>check.index?.data||null,
    // The source file hashes in the catalogue's own metadata. The state file is bound to them.
    getCatalogueSources:()=>state.index?.source_sha256||null,
    getSiteDetails:()=>state.siteDetails||null,
    ensureSiteDetails,
    // Any id ever published (canonical or legacy) finds its listing, also while only some of its states are loaded.
    // Every published id of one listing: its index id first, then its legacy ids.
    identityIds(id){const key=String(id);if(historyIds.has(key))return [key];const host=api.publishedId(key);return [...new Set([host,...(identity?.aliases[host]||[]),...(identity?.savedAliases.get(host)||[]),key])].filter(alias=>!historyIds.has(alias));},
    getCampsiteById(id){
      if(!history||historyIds.has(String(id)))return undefined;
      const key=String(id),wanted=[key,...api.identityIds(key)];
      for(const want of wanted){const site=state.allCampsites.find(s=>s.properties.id===want||s.properties.legacy_ids?.includes(want));if(site)return site;}
      return undefined;
    },
    // The listing's id in the published index. A listing shown before all its states load can carry a member's own id.
    publishedId(id){const key=String(id);if(historyIds.has(key))return key;const host=identity ? identity.previousHosts.get(key)||identity.redirects.get(key) : resolvedRedirects.get(key);return host&&!historyIds.has(host)?host:key;},
    async resolveListing(id){
      const generation=catalogueGeneration, key=String(id);await ensureHistory();
      const record=historyIds.get(key);if(record)return {kind:'historical',record,feature:window.KampTrailListingHistory.historicalFeature(record)};
      let feature=api.getCampsiteById(key);
      if (!feature) {
        const lookup = api.loadSearchIndex();
        const index = await lookup;
        const host = Object.hasOwn(index.redirects || {}, key) ? index.redirects[key] : key;
        const entry = index.sites.find(site => site.id === host || site.legacy_ids?.includes(key));
        if (entry) {
          await api.loadStates(entry.states);
          if (generation !== catalogueGeneration) throw historyUnavailable();
          feature = api.getCampsiteById(host);
          if (!identity && index === check.index?.data && key !== host && entry.id === host && feature) {
            resolvedRedirects.set(key,host);
          }
        }
      }
      return feature?{kind:'active',feature}:{kind:'missing'};
    },
    getHistoricalById:id=>historyIds.get(String(id)),
    // 2.71.0: the current listing reviewed as the same place as a retired one, or null. A failure or a listing that has
    // itself retired gives null, so the notice simply shows no link. Nothing saved is read or changed here.
    async currentReplacement(oldId){
      const generation=catalogueGeneration;
      try{
        const data=window.KampTrailListingHistory.validateReplacements(await fetchJSON('data/campsites/replacements.json'));
        const row=data.replacements.find(item=>item.old_id===String(oldId));if(!row)return null;
        const result=await api.resolveListing(row.new_id);
        return generation===catalogueGeneration&&result.kind==='active'?result.feature:null;
      }catch{return null;}
    },
    async retryHistory(){catalogueGeneration++;searchLoad?.replace();searchLoad=null;resolvedRedirects.clear();history=null;historyTask=null;indexTask=null;historyDigest=null;historyIds=new Map();state.historyMismatch=false;state.index=null;state.searchIndexPromise=null;Object.assign(check,{states:null,statesTask:null,meta:null,index:null});announceCheck(true,true);identity=null;identityTask=null;stateInputs.clear();mergedRaw.clear();agencyRaw.clear();agencyFailed.clear();state.agencyStates=new Set();state.agencyIndex='pending';delete state.agencyIndexError;state.agencyRetry=null;state.loading.clear();state.loadedStates.clear();state.failed.clear();state.allCampsites=[];updateMarkers();await ensureAdmission();await loadAgencyIndex();state.historyStatus='ready';ensureIdentity(true);await onView();notify();return api.getLoadStatus();},
    getIdentityStatus:()=>({hosts:identity?'published':'fallback',shown:shownIds.size}),
    getDestinationStatus:()=>({ledger:DataQuality.destinationGeneration()?'loaded':'pending',generation:DataQuality.destinationGeneration()}),
    ensureDestinations,
    // A cold share link can load both files before the first worker takes control.
    // Persist only the reviewed versions used by the open planner, never an older
    // generation over a different one already saved by another tab.
    async cacheStayEvidence(hikes, regional = null) {
      const ledger=reviewedDestinations;
      if(!ledger || ledger.generation!==DataQuality.destinationGeneration() || !hikes?.generation) throw Error('Evidence unavailable');
      const target=datasetCacheTarget('data/campsites/search-index.json');
      if(!target) throw Error('Cache unavailable');
      const cache=await window.caches.open(target.name);
      const ensure=async (path,value)=>{
        const url=new URL(path,window.location.href).href;
        let saved=await cache.match(url,{ignoreSearch:true});
        if(!saved){
          await cache.put(url,new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}}));
          saved=await cache.match(url);
        }
        if(!saved?.ok || JSON.stringify(await saved.json())!==JSON.stringify(value)) throw Error('Evidence mismatch');
      };
      if(regional){
        if(regional!==window.KampTrailZion?.catalog && regional!==window.KampTrailMoab?.catalog && regional!==window.KampTrailGunnison?.catalog) throw Error('Invalid regional evidence');
        await ensure('data/hikes/'+regional.revision+'.json',regional);
      }
      await Promise.all([ensure('data/hikes/hikes.json',hikes),ensure('data/campsites/destinations.json',ledger)]);
      if(ledger.generation!==DataQuality.destinationGeneration()) throw Error('Evidence changed');
    },
    // Retry the published host file now (also retried every 30 s, on reconnect and on state loads).
    async retryIdentity(){if(identityTask)await identityTask;return ensureIdentity(true);},
    getLoadedStates:()=>[...state.loadedStates],
    getVisibleStates,
    getStateBounds:()=>STATE_BOUNDS,
    getVisibleCampsites(filters=api.getCurrentFilters()){
      if(state.map&&!detailVisible())return [];
      const list=DataQuality.displayPins(DataQuality.applyFilters(state.allCampsites,filters));
      if(!state.map)return list;
      const b=state.map.getBounds();return list.filter(f=>{const [lon,lat]=f.geometry.coordinates;return b.contains([lat,lon])||b.contains([lat,lon+360])||b.contains([lat,lon-360]);});
    },
    refreshForecast:()=>requestForecast(true),
    getForecastStatus(){const f=api.getCurrentFilters(),forecast=window.KampTrailForecast;return{...forecast?.status(),unknown:forecast?.active(f)?api.getVisibleCampsites({...f,forecastMinC:null,forecastMaxC:null}).filter(s=>!forecast.get(s,f.forecastHours)).length:0};},
    getElevationStatus(){const f=api.getCurrentFilters();return{loading:[...elevationStatus.values()].includes('loading'),saved:[...elevationStatus.values()].includes('saved'),unavailable:[...elevationStatus].filter(([,v])=>v==='unavailable').map(([k])=>k),unknown:DataQuality.elevationRange(f).active?api.getVisibleCampsites({...f,elevationMin:null,elevationMax:null}).filter(s=>!DataQuality.elevationInfo(s)).length:0};},
    getLoadStatus:()=>({history:state.historyMismatch?'unavailable':state.historyStatus||'pending',loadedStates:[...state.loadedStates],loadingStates:[...state.loading.keys()],failedStates:[...state.failed].map(([code,f])=>({state:code,error:f.error})),totalSites:state.allCampsites.length,loading:state.loading.size>0,overview:!detailVisible(),catalogueTotal:Object.values(stateTotals()).reduce((a,b)=>a+b,0),
      // Forest Service and BLM listings: 'ok', 'failed' or 'pending' for the index, and loaded states whose agency file failed.
      agencyIndex:state.agencyIndex,...(state.agencyIndexError?{agencyIndexError:state.agencyIndexError}:{}),agencyFailedStates:[...agencyFailed].map(([code,f])=>({state:code,error:f.error})).sort((a,b)=>a.state.localeCompare(b.state))}),
    retryAgency,
    loadStates:async codes=>{const result=await loadBatch(codes,true);if(detailVisible()&&window.KampTrailForecast?.active(api.getCurrentFilters()))await window.KampTrailForecast.ensureStates(codes);return result;},
    refresh:()=>detailVisible()?loadBatch(getVisibleStates(),true):Promise.resolve(api.getLoadStatus()),
    getStateTotals:stateTotals,
    // Brings the whole map into view, or its top when it is taller than the screen. A popup opens low in the map, so a
    // map that is only partly on screen can hide it. Every way of opening a listing passes through here.
    showMap(){
      const box=state.map?.getContainer?.();if(!box?.scrollIntoView)return;
      const {top,bottom,height}=box.getBoundingClientRect();if(top>-1&&bottom<innerHeight+1)return;
      box.scrollIntoView({block:height<=innerHeight?'nearest':'start',behavior:'instant'});state.config.onShowMap?.();
    },
    // `current`, when given, is the caller's check that it still wants this campsite (2.66.3, WO-08 M11).
    // A superseded request resets no filters, moves nothing and opens no popup.
    focusCampsite(id,{preserveFilters=false,current=null}={}){
      const wanted=()=>typeof current!=='function'||current()===true;
      if(!wanted())return false;
      const site=api.getCampsiteById(id);if(!site)return false;
      let marker=state.markers.get(state.displayAlternatives?.get(site.properties.id)||site.properties.id);
      if(!marker && !preserveFilters && typeof window.KampTrailFilters?.reset==='function') {window.KampTrailFilters.reset();marker=state.markers.get(state.displayAlternatives?.get(site.properties.id)||site.properties.id);}
      if(!marker) {window.showToast?.(t("This campsite is hidden by your filters. Reset Filters to view it on the map."),'info',7000);return false;}
      const focusSeq=state.focusSeq=(state.focusSeq||0)+1;
      state.map.closePopup();api.showMap();
      // Open the popup against final map coordinates; a concurrent zoom reset can undo its autopan.
      const [lon,lat]=site.geometry.coordinates;state.map.setView([lat,lon],14,{animate:false});syncMode();
      // Chunked cluster loading can lag behind a focus request, so wait until the marker is placed.
      let tries=0;
      const attempt=()=>{
        if(focusSeq!==state.focusSeq||!wanted())return;
        if(!state.clusterGroup.zoomToShowLayer){marker.openPopup();return;}
        // Wait for chunked cluster loading to finish. Later chunks re-cluster and would close the popup.
        if(!state.chunking&&(marker.__parent||state.map.hasLayer(marker))){
          const fallback=()=>{if(!marker.isPopupOpen?.()&&!state.map._popup?.isOpen?.())L.popup(popupOptions()).setLatLng([lat,lon]).setContent(popup(site)).openOn(state.map);};
          // A popup bound to the marker closes whenever markercluster re-clusters it (zoom animation,
          // later chunks, neighboring states loading), losing anything the camper opened in it.
          // A map-level popup at the campsite's point survives re-clustering.
          let opened=false;const show=()=>{if(opened||focusSeq!==state.focusSeq||!wanted())return;opened=true;fallback();};
          state.clusterGroup.zoomToShowLayer(marker,()=>setTimeout(show,0));
          setTimeout(show,1500);
          return;
        }
        if(++tries<50){setTimeout(attempt,100);return;}
        L.popup(popupOptions()).setLatLng([lat,lon]).setContent(popup(site)).openOn(state.map);
      };
      attempt();
      return true;
    },
    addToTrip(id){const site=api.getCampsiteById(id);if(site)state.config.onTripAdd?.(site.properties.id);},
    toggleFavorite(id){state.config.onFavoriteToggle?.(id);},
    loadServices(lat,lng,options={}){
      const point=[lng,lat];
      return KampTrailServices.loadBounds(KampTrailServices.radiusBounds(point,30),options).then(result=>({...result,items:result.items.filter(item=>KampTrailServices.distance(point,item.coordinates)<=30)}));
    },
    nearestServices(items,lat,lng,selected=KampTrailServices.getCategories()){
      const best={};
      for(const item of items){if(!KampTrailServices.matches(item,selected))continue;const miles=KampTrailServices.distance([lng,lat],item.coordinates);if(miles>30)continue;for(const key of item.categories){if(!selected.includes(key))continue;
        // Three steps for dump stations: one with nothing against it, then an unreviewed pin next to a closed
        // station, then a closed station. Distance decides within a step. The last two always carry their note.
        const rank=key==='dump'?KampTrailServices.dumpRank?.(item)||0:0,old=best[key];if(!old||rank<old.rank||rank===old.rank&&miles<old.miles)best[key]={item,miles,rank};}}
      return best;
    },
    renderNearbyServices(box,lat,lng,force=false){
      box._serviceAbort?.abort();const controller=new AbortController();box._serviceAbort=controller;
      box.dataset.ktNearbyServices='1';box._serviceLat=lat;box._serviceLng=lng;const selected=KampTrailServices.getCategories();
      box.textContent=t("Finding services within 30 miles (straight-line)…");box.setAttribute('aria-live','polite');
      return api.loadServices(lat,lng,{categories:selected,signal:controller.signal,force}).then(result=>{
        if(controller.signal.aborted)return;
        const best=api.nearestServices(result.items,lat,lng,selected);box.replaceChildren();
        const heading=document.createElement('h3');heading.textContent=t("Services within 30 miles (straight-line)");
        const list=document.createElement('ul');
        for(const key of selected){
          const label=KampTrailServices.categories[key].label,li=document.createElement('li'),match=best[key];
          if(!match){li.textContent=`${label}: ${result.partial?t("unknown in missing areas; none in loaded coverage"):t("none in loaded source coverage")}`;list.append(li);continue;}
          const {item,miles}=match,[lng,lat]=item.coordinates;li.dataset.serviceId=item.id;const review=key==='dump'?KampTrailServices.reviewElement?.(item,document):null;
          const title=document.createElement('strong');title.textContent=t("{0}: {1}, about {2} mi ", {"0":(label),"1":(item.name||label),"2":(miles<10?miles.toFixed(1):Math.round(miles))});
          const evidence=document.createElement('p');evidence.className='kt-fine';evidence.textContent=(review?KampTrailServices.describeSource:KampTrailServices.describe)(item,result.manifest);
          const directions=document.createElement('a');directions.href=`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;directions.target='_blank';directions.rel='noopener noreferrer';directions.textContent=t("Directions");
          const osm=document.createElement('a');osm.href=`https://www.openstreetmap.org/${item.osm_type}/${item.osm_id}`;osm.target='_blank';osm.rel='noopener noreferrer';osm.textContent=t("View on OSM");
          const save=document.createElement('button');save.type='button';save.textContent=t("Save service stop");save.onclick=()=>window.KampTrailTrip?.addStop(item.id,KampTrailServices.feature(item,result.manifest));
          const permission=document.createElement('button');permission.type='button';permission.textContent=t("Overnight permission");permission.onclick=()=>window.KampTrailPermissions?.open({kind:'service',id:item.id,name:item.name,coordinates:item.coordinates});
          li.append(title,...(review?[review]:[]),evidence,directions,' · ',osm,' ',save,' ',permission);list.append(li);
        }
        const note=document.createElement('p');note.className='kt-fine';note.textContent=result.message;
        const attribution=document.createElement('a');attribution.href='https://www.openstreetmap.org/copyright';attribution.textContent=t("Derived from OpenStreetMap contributors (ODbL)");attribution.target='_blank';attribution.rel='noopener noreferrer';
        const retry=document.createElement('button');retry.type='button';retry.textContent=t("Retry nearby service areas");retry.onclick=()=>api.renderNearbyServices(box,lat,lng,true);
        box.append(heading,list,note,attribution,retry);window.KampTrailSpot?.relayout(box);return result;
      }).catch(error=>{if(error.name==='AbortError'||controller.signal.aborted)return;box.textContent=t("Service coverage unavailable. Missing areas are unknown. ");const retry=document.createElement('button');retry.type='button';retry.textContent=t("Retry nearby service areas");retry.onclick=()=>api.renderNearbyServices(box,lat,lng,true);box.append(retry);});
    },

  };
  // One document-level subscription refreshes only attached nearby panels; removed popups retain no listeners.
  window.addEventListener?.('kamptrail:servicescategories',()=>{
    for(const box of document.querySelectorAll('[data-kt-nearby-services]'))api.renderNearbyServices(box,box._serviceLat,box._serviceLng);
  });
  document.addEventListener('click',event=>{
    if(event.target?.closest?.('a.kt-book-link'))window.KampTrailBeta?.bookingOpen?.();
    const action=event.target.closest('[data-kt-action]');
    if(action){
      const id=action.dataset.siteid,kind=action.dataset.ktAction;
      if(kind==='other-record'){api.focusCampsite(id,{preserveFilters:true});return;}
      if(kind==='trip'){api.addToTrip(id);return;}
      if(kind==='apply-rig'){window.KampTrailFilters?.applyMyRig?.();return;}
      const site=api.getCampsiteById(id);if(!site)return;
      const [lng,lat]=site.geometry.coordinates;
      if(kind==='copycoords'){const text=`${lat.toFixed(5)}, ${lng.toFixed(5)}`,status=action.parentElement?.querySelector('.kt-copy-status');
        const done=ok=>{if(status)status.textContent=ok?t("Coordinates copied."):t("Copy unavailable. Coordinates: {coords}",{coords:text});};
        try{navigator.clipboard.writeText(text).then(()=>done(true),()=>done(false));}catch{done(false);}return;}
      if(kind==='alerts'){window.KampTrailEnvironment?.openAlerts(lat,lng);return;}
      if(kind==='environment'){window.KampTrailEnvironment?.showNear(lat,lng);return;}
      if(kind==='roads'){window.KampTrailMVUM?.showNear(lat,lng);return;}
      if(kind==='permissions'){window.KampTrailPermissions?.open({kind:'campsite',id:api.publishedId(site.properties.id),name:site.properties.name,coordinates:[lng,lat]});return;}
      if(kind==='reviews'){window.KampTrailCommunity?.open(site);return;}
      if(kind==='share'){window.KampTrailShare?.share({site:site.properties.id},site.properties.name);return;}
      if(kind==='fix'){if(window.KampTrailContrib)KampTrailContrib.open({kind:'correction',site});else if(window.KampTrailShare)window.open(KampTrailShare.issueUrl('fix',site),'_blank','noopener');return;}
      const extra=action.closest('.kt-site-popup')?.querySelector('.kt-popup-extra');if(!extra)return;
      const box=document.createElement('div');extra.append(box);action.disabled=true;
      if(kind==='fees')window.KampTrailSpot?.renderFeeEvidence(box,site.properties);
      else if(kind==='weather')window.KampTrailSpot?.renderForecast(box,lat,lng);
      else if(kind==='land')window.KampTrailSpot?.renderLand(box,lat,lng);
      else if(kind==='nearby')api.renderNearbyServices(box,lat,lng);
      return;
    }

  });
})();
