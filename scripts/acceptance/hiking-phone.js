'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const service = 'https://partnerships.nationalmap.gov/arcgis/rest/services/USGSTrails/MapServer/0/query';
  const places = {
    'upper-pines':{id:'osm:way:227298735',state:'CA',lat:37.7357507,lng:-119.5630245},
    wildwood:{id:'osm:way:360962932',state:'NH',lat:44.0764017,lng:-71.7938534},
    'sand-flats':{id:'ridb:266144',state:'UT',lat:38.5676972,lng:-109.5270972}
  };
  const checks = [
    ['panZoom','Touch pan and pinch/zoom stay usable with five-mile Upper Pines trails visible.'],
    ['panel','The trail panel scrolls without accidental map movement or horizontal overflow.'],
    ['popup','Touch opens and closes a trail popup, and source credit/details remain readable.'],
    ['radius','Changing five miles to two miles by touch updates the view and leaves no stale lines.'],
    ['hide','Hide trails removes the lines and extra source credit, and the map stays responsive.'],
    ['cancel','Changing campground/radius or hiding during loading does not display the old result later.'],
    ['offlineControl','The existing Offline control opens and closes while hiking trails are visible.']
  ];
  const started = performance.now();
  const data = {schema:1,startedAt:new Date().toISOString(),physicalDevice:{status:'unverified',independentlyVerified:false},package:null,environment:{userAgent:navigator.userAgent,platform:navigator.platform,maxTouchPoints:navigator.maxTouchPoints,screen:{width:screen.width,height:screen.height,pixelRatio:devicePixelRatio},connection:connection()},requests:[],loads:[],states:[],interactions:[],manualChecks:Object.fromEntries(checks.map(([id]) => [id,{result:'unrun'}])),errors:[],frameGaps:{maximumMs:null,sampleCount:0},limits:{sourceTimeoutMs:15000,sourceFeatures:1000,geometryBytes:1048576,vertices:60000},limitations:['Physical-phone status is tester attestation, not independently detected hardware.','Full application is served from its built package without source replacement. Helper placement is synthetic and is not manual touch evidence.','Native fetch receives unchanged arguments and returns its original Response; the harness does not proxy, replay, clone or read response bodies.','The load wrapper observes app-validated metadata. Instrumentation and iframe overhead are included.','Resource sizes can be unknown without Timing-Allow-Origin. No universal phone-performance SLA is asserted.','HTTP private-LAN testing does not verify installed-PWA or production HTTPS behavior.']};
  let appWindow, monitor, frameSequence = 0, lastFrame = null, previousState = '', previousReady = '', frameInView = false;
  const elapsed = () => Math.round((performance.now() - started) * 10) / 10;
  const logError = error => {data.errors.push({atMs:elapsed(),name:error?.name || 'Error',message:String(error?.message || error).slice(0,500)});update();};
  function connection() {const c = navigator.connection;return c ? {effectiveType:c.effectiveType ?? null,downlink:c.downlink ?? null,rtt:c.rtt ?? null,saveData:c.saveData ?? null} : null;}
  function state() {try{return appWindow?.KampTrailTrails?.getStatus() ?? null;}catch{return null;}}
  function update() {
    data.physicalDevice = {status:$('physical').checked ? 'tester-confirmed-physical-phone' : 'unverified',independentlyVerified:false,modelAndOS:$('model').value.trim(),networkAndPowerNotes:$('network-note').value.trim()};
    data.notes = $('notes').value; data.visitLabel = $('visit').value; data.environment.connection = connection();
    $('summary').textContent = JSON.stringify({physicalDevice:data.physicalDevice.status,sourceRequests:data.requests.length,completedSourceLoads:data.loads.filter(x=>x.outcome==='validated').length,latestState:state(),largestObservedFrameGapMs:data.frameGaps.maximumMs,manualChecks:data.manualChecks,errors:data.errors},null,2);
  }
  async function until(predicate, timeout = 120000) {const before=performance.now();while(!predicate()){if(performance.now()-before>timeout)throw Error('Test setup did not become ready. Record this failure before retrying.');await new Promise(r=>setTimeout(r,100));}}
  function instrument(w) {
    const fetchNative = w.fetch;
    w.fetch = function(...args) {
      const input = args[0], url = typeof input === 'string' ? new URL(input,w.location.href).href : input?.url;
      if (!url?.startsWith(service + '?')) return Reflect.apply(fetchNative,this,args);
      const item = {startedAt:new Date().toISOString(),startMs:elapsed(),requestURL:url,phase:new URL(url).searchParams.get('returnCountOnly')==='true'?'count':'geometry',appState:state(),responseStatus:null,responseType:null,responseURL:null};
      data.requests.push(item);
      return Reflect.apply(fetchNative,this,args).then(response => {
        Object.assign(item,{headersAtMs:elapsed(),responseStatus:response.status,responseType:response.type,responseURL:response.url,declaredContentLength:response.headers.get('content-length')});
        update();return response;
      }, error => {Object.assign(item,{failedAtMs:elapsed(),errorName:error.name,errorMessage:String(error.message)});update();throw error;});
    };
    w.addEventListener('error', event => logError(event.error || event.message));
    w.addEventListener('unhandledrejection', event => logError(event.reason));
    w.document.addEventListener('pointerdown', event => {
      if (!event.target.closest('#map')) return;
      data.interactions.push({atMs:elapsed(),kind:'pointerdown in map',trusted:event.isTrusted,pointerType:event.pointerType});
    },true);
    w.document.addEventListener('change', event => {
      if (!event.target.closest('.kt-trails-control,.leaflet-control-layers')) return;
      data.interactions.push({atMs:elapsed(),kind:'trail/layer control change',trusted:event.isTrusted,value:event.target.value,checked:event.target.checked ?? null,state:state()});
    },true);
    w.document.addEventListener('click', event => {
      if (!event.target.closest('.kt-trails-control,.kt-trail-popup,.kt-off')) return;
      data.interactions.push({atMs:elapsed(),kind:'trail/popup/offline click',trusted:event.isTrusted,label:event.target.closest('button,summary,a')?.textContent.trim().slice(0,100) ?? null,state:state()});
    },true);
  }
  function instrumentLoader(w) {
    const nativeLoad = w.KampTrailTrailData.load;
    w.KampTrailTrailData.load = async function(...args) {
      const item = {startMs:elapsed(),point:args[0],radius:args[1],visitLabel:$('visit').value};data.loads.push(item);
      try {const result = await Reflect.apply(nativeLoad,this,args);Object.assign(item,{completedAtMs:elapsed(),outcome:'validated',sourceCount:result.sourceCount,features:result.features.length,sourceBodyBytesIncludingCount:result.bytes,retrievedAt:result.retrievedAt});return result;}
      catch(error){Object.assign(item,{completedAtMs:elapsed(),outcome:error.name==='AbortError'?'aborted':'error',errorName:error.name,errorMessage:String(error.message)});throw error;}
      finally{update();}
    };
  }
  function observe() {
    const now = state(); if(!now)return;
    const serialized=JSON.stringify(now);
    if(serialized!==previousState){data.states.push({atMs:elapsed(),state:now});previousState=serialized;update();}
    const ready = now.retrievedAt && !now.loading ? [now.selectedId,now.radius,now.count,now.retrievedAt].join('|') : '';
    if(ready && ready!==previousReady){previousReady=ready;const observed=elapsed(),snapshot={...now};appWindow.requestAnimationFrame(()=>appWindow.requestAnimationFrame(()=>{data.states.push({atMs:elapsed(),twoAnimationFramesAfterReady:true,readyObservedAtMs:observed,state:snapshot});update();}));}
  }
  function frame(now) {
    const visible=document.visibilityState==='visible' && appWindow.document.visibilityState==='visible' && frameInView;
    if(visible && lastFrame!==null){const gap=now-lastFrame;if(gap>(data.frameGaps.maximumMs||0)){Object.assign(data.frameGaps,{maximumMs:Math.round(gap*10)/10,maximumObservedAtMs:elapsed(),maximumState:state(),sampling:'Both documents foregrounded; at least half of the iframe visible.'});}data.frameGaps.sampleCount++;}
    lastFrame=visible?now:null;frameSequence=appWindow.requestAnimationFrame(frame);
  }
  $('open').onclick = async () => {
    $('open').disabled=true;$('status').textContent='Loading the unmodified built app…';
    try {
      const iframe=$('app');const loaded=new Promise(resolve=>iframe.addEventListener('load',resolve,{once:true}));
      const navigationStart=elapsed();iframe.src='/?source=pwa';await loaded;appWindow=iframe.contentWindow;instrument(appWindow);
      data.appNavigation={startedAtMs:navigationStart,instrumentationInstalledAtMs:elapsed(),note:'Trail fetch observation begins here; no claim is made about requests before instrumentation.'};
      await appWindow.KampTrailMapLoader?.start();await until(()=>appWindow.KampTrailTrailData && appWindow.KampTrailTrails && appWindow.KampTrailData && appWindow.map);
      instrumentLoader(appWindow);data.appNavigation.readyObservedAtMs=elapsed();data.initialObservedTrailState=state();
      data.appViewportAtReadiness={innerWidth:appWindow.innerWidth,innerHeight:appWindow.innerHeight,devicePixelRatio:appWindow.devicePixelRatio,enclosingViewport:{innerWidth,innerHeight,devicePixelRatio},note:'The app is inside a padded QA page iframe. This viewport can be smaller than standalone phone Safari/Chrome.'};
      data.preInstrumentationTrailResourceEntries=appWindow.performance.getEntriesByType('resource').filter(x=>x.name.startsWith(service+'?')).map(x=>({url:x.name,startTime:x.startTime,duration:x.duration}));
      monitor=setInterval(observe,100);frameSequence=appWindow.requestAnimationFrame(frame);
      $('prepare').disabled=false;$('status').textContent='Ready. Prepare a campground, then use the app controls with your finger. No manual check has been marked passed.';update();
    }catch(error){logError(error);$('status').textContent=error.message;$('open').disabled=false;}
  };
  $('prepare').onclick = async () => {
    $('prepare').disabled=true;
    try {
      if(state()?.enabled)throw Error('Use Hide trails in the app first, then prepare the next campground.');
      const place=places[$('place').value];data.interactions.push({atMs:elapsed(),kind:'synthetic helper placement',place});
      $('status').textContent='Loading the actual campground catalogue…';
      await until(()=>!appWindow.map._animatingZoom && !appWindow.map._panAnim?._inProgress);
      appWindow.map.setView([place.lat,place.lng],12,{animate:false});
      await appWindow.KampTrailData.loadStates([place.state]);
      if(!appWindow.KampTrailData.getCampsiteById(place.id))throw Error('Actual catalogue record unavailable. No substitute record was created.');
      if(!appWindow.KampTrailData.focusCampsite(place.id))throw Error('The real campground could not be focused. Check filters and catalogue status.');
      await until(()=>state()?.selectedId===place.id && appWindow.map._popup?.isOpen?.() && appWindow.map._popup.getElement()?.querySelector('.kt-site-popup[data-kt-place-id]')?.dataset.ktPlaceId===place.id);
      appWindow.map.closePopup();
      data.states.push({atMs:elapsed(),kind:'observed-off baseline after helper placement',sourceRequestsSoFar:data.requests.length,state:state()});
      $('status').textContent='Campground prepared. Open Map layers in the app and enable hiking trails by touch. Try five miles and two miles, then Hide trails.';update();
      $('app').scrollIntoView({block:'start',behavior:'smooth'});
    }catch(error){logError(error);$('status').textContent=error.message;}finally{$('prepare').disabled=false;}
  };
  function report() {
    observe();update();data.exportedAt=new Date().toISOString();
    if(appWindow){data.sourceResourceTimings=appWindow.performance.getEntriesByType('resource').filter(x=>x.name.startsWith(service+'?')).map(x=>({url:x.name,durationMs:x.duration,transferSize:x.transferSize||null,encodedBodySize:x.encodedBodySize||null,decodedBodySize:x.decodedBodySize||null,sizeNote:'Zero is recorded as unknown; cross-origin timing details may be withheld.'}));}
    return JSON.stringify(data,null,2);
  }
  for(const [id,label] of checks){const row=document.createElement('label');row.textContent=label;const select=document.createElement('select');select.id='check-'+id;for(const value of ['unrun','pass','fail','not applicable']){const option=document.createElement('option');option.value=value;option.textContent=value;select.append(option);}select.onchange=event=>{data.manualChecks[id]={result:select.value,recordedAtMs:elapsed(),trustedUserEvent:event.isTrusted};update();};row.append(select);$('checks').append(row);}
  $('snapshot').onclick=()=>{data.states.push({atMs:elapsed(),kind:'tester-requested snapshot',state:state()});update();};
  $('download').onclick=()=>{const link=document.createElement('a'),url=URL.createObjectURL(new Blob([report()],{type:'application/json'}));link.href=url;link.download='kamptrail-phone-test-'+new Date().toISOString().replace(/[:.]/g,'-')+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);};
  $('copy').onclick=()=>{$('report').hidden=false;$('report').value=report();$('report').focus();$('report').select();};
  for(const id of ['physical','model','network-note','visit','notes'])$(id).addEventListener('change',update);
  document.addEventListener('visibilitychange',()=>{lastFrame=null;data.interactions.push({atMs:elapsed(),kind:'page visibility',value:document.visibilityState});});
  if('IntersectionObserver' in window)new IntersectionObserver(entries=>{frameInView=entries[0].intersectionRatio>=0.5;lastFrame=null;data.interactions.push({atMs:elapsed(),kind:'app frame visibility',atLeastHalfVisible:frameInView});},{threshold:[0,0.5]}).observe($('app'));
  else data.limitations.push('IntersectionObserver unavailable; frame-gap measurement is disabled.');
  addEventListener('pagehide',()=>{clearInterval(monitor);if(appWindow)appWindow.cancelAnimationFrame(frameSequence);});
  fetch('/__qa__/meta.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw Error('Package identity unavailable.');return r.json();}).then(meta=>{data.package=meta;$('revision').textContent='Checkout '+meta.checkoutRevision+(meta.trackedCheckoutModified?' · tracked checkout changes present; do not call this exact-head acceptance.':' · tracked checkout clean.')+' Built bundle SHA-256 '+meta.packageMapBundleSHA256;$('open').disabled=false;$('status').textContent='Confirm the actual device above, then load the built app.';update();}).catch(logError);
})();
