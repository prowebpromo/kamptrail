/* KampTrail application shell. All map code and place search ship with the app. */
(function () {
  'use strict';
  const t = (key, params) => (typeof window !== 'undefined' ? window.KampTrailI18n : globalThis.KampTrailI18n)?.t(key, params) ?? String(key).replace(/\{([a-zA-Z0-9_]+)\}/g, (token, name) => Object.hasOwn(params || {}, name) ? String(params[name]) : token);
  if (document.querySelector('meta[name="kamptrail-version"]')?.content !== '2.76.1' || [window.KampTrailSafety,window.KampTrailBeta,window.KampTrailZion,window.KampTrailMoab,window.KampTrailGunnison,window.KampTrailI18n,window.DataQuality,window.KampTrailListingHistory,window.KampTrailData,window.KampTrailTrip,window.KampTrailFilters,window.KampTrailSpot,window.KampTrailLayers,window.KampTrailTrailData,window.KampTrailTrails,window.KampTrailOHVData,window.KampTrailOHV,window.KampTrailCoverage,window.KampTrailShare,window.KampTrailOffline,window.KampTrailContrib,window.KampTrailFeedback,window.KampTrailInstall,window.KampTrailCommunity,window.KampTrailMVUM,window.KampTrailRoutes,window.KampTrailDiscovery,window.KampTrailEnvironment,window.KampTrailForecast,window.KampTrailServices,window.KampTrailPermissions,window.KampTrailRestAreas,window.KampTrailOvernight,window.KampTrailFinders,window.KTOvernightGuides,window.KampTrailRigProfile,window.KampTrailRouteElevation,window.KampTrailClearances,window.KampTrailRouteClearance].some(module=>module?.version!=='2.76.1')) {
    showToast(t("Updating KampTrail. This page will reload automatically when the update is ready."),'info',0);
    document.getElementById('result-summary').textContent=t("Updating the saved app…");
    return;
  }
  const dataDialog = document.getElementById('data-dialog');
  document.getElementById('about-data').addEventListener('click', () => {updateCatalogueSummary();dataDialog.showModal();});
  document.getElementById('kt-my-reports')?.addEventListener('click', () => {dataDialog.close();KampTrailContrib.showReports();});
  document.getElementById('kt-my-reviews')?.addEventListener('click', () => {dataDialog.close();KampTrailCommunity.mine();});
  dataDialog.addEventListener('click', event => { if (event.target === dataDialog) {
    const box=dataDialog.getBoundingClientRect();
    if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)dataDialog.close();
  }});
  if (!window.L || !L.markerClusterGroup) {
    showToast(t("Map files could not load. Reload the page when connected."), 'error', 0);
    document.getElementById('result-summary').textContent = t("The map could not start.");
    return;
  }
  const map = window.map = L.map('map', {zoomControl:true, preferCanvas:true, scrollWheelZoom:false, dragging:!window.matchMedia('(pointer: coarse)').matches, minZoom:3, worldCopyJump:true});
  // Leaflet owns these two controls; set their explicit labels without touching map/source content.
  for (const [button, label] of [[map.zoomControl?._zoomInButton, t("Zoom in")], [map.zoomControl?._zoomOutButton, t("Zoom out")]]) {
    if (button) {button.title = t(label); button.setAttribute('aria-label', t(label));}
  }
  let saved;
  try { saved = JSON.parse(localStorage.getItem('kt_last_position')); } catch (_) {}
  if (saved && [saved.lat,saved.lng,saved.zoom].every(Number.isFinite) && Math.abs(saved.lat) <= 85 && Math.abs(saved.lng) <= 180 && saved.zoom >= 3 && saved.zoom <= 19) {
    map.setView([saved.lat, saved.lng], saved.zoom);
  } else map.setView([39.8283, -98.5795], 4);
  map.on('moveend', () => {
    const c = map.getCenter().wrap();
    try { localStorage.setItem('kt_last_position', JSON.stringify({lat:c.lat,lng:c.lng,zoom:map.getZoom()})); } catch (_) {}
  });
  KampTrailLayers.init(map);
  const skip=document.querySelector('.kt-skip-map');
  if(skip){skip.href='#map';skip.onclick=event=>{event.preventDefault();document.querySelector('#map .leaflet-control-layers-toggle')?.focus();};}
  function markerNames(){
    for(const el of document.querySelectorAll('#map .leaflet-marker-icon')){
      if(el.classList.contains('kt-state-bubble'))continue;
      const count=el.textContent.trim();
      if(count&&/^\d+[.,]?\d*k?$/.test(count))el.setAttribute('aria-label',t('{count} map locations. Zoom in to explore.',{count}));
      else if(el.title)el.setAttribute('aria-label',el.title);
    }
  }
  map.on('moveend layeradd',()=>requestAnimationFrame(markerNames));

  KampTrailOffline.init(map);
  const key=L.control({position:'bottomright'});
  key.onAdd=()=>{
    const el=L.DomUtil.create('div','map-key');
    el.innerHTML=`<span><i style="background:#258543"></i>${t("Reported free")}</span><span><i style="background:#b07d10"></i>${t("Free with conditions")}</span><span><i style="background:#2375b9"></i>${t("Paid")}</span><span><i style="background:#687780"></i>${t("Fee unknown")}</span>`;
    L.DomEvent.disableClickPropagation(el);KampTrailLayers.closableLegend(el,'fees',t("Fee colors"));return el;
  };key.addTo(map);
  const resize = () => map.invalidateSize();
  addEventListener('resize', resize);
  new ResizeObserver(resize).observe(document.getElementById('map'));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) resize(); });

  // Expanded map: the search bar, campsite list and map fill the window. Escape or the same button returns to the page.
  const expandButtons=[];
  function setExpanded(on){
    document.body.classList.toggle('kt-map-full',on);
    for(const b of expandButtons)b.textContent=t(on?"Exit expanded map":"Expand map");
    // Content behind the expanded map leaves the tab order until the map is restored.
    for(const node of document.querySelectorAll('body>.kt-home-section,body>.kt-site-feedback,body>.kt-legal-nav')){if(on){if(!node.inert){node.inert=true;node.dataset.ktInertByMap='1';}}else if(node.dataset.ktInertByMap){node.inert=false;delete node.dataset.ktInertByMap;}}
    if(!on){document.getElementById('explore')?.scrollIntoView({block:'start'});expandTool.focus({preventScroll:true});}
    resize();setTimeout(resize,60);
  }
  // Leaflet turns two quick taps anywhere inside the map box into a double-tap zoom, including
  // taps on the buttons and panels that sit over the map. Only two taps on the map itself zoom.
  let controlTapAt=0;
  const onControl=node=>!!node?.closest?.('.leaflet-control-container,.leaflet-popup,.leaflet-marker-icon');
  document.getElementById('map').addEventListener('click',e=>{
    if(onControl(e.target))controlTapAt=Date.now();
  },true);
  if(map.doubleClickZoom){
    const zoomer=map.doubleClickZoom,was=zoomer.enabled(),zoomOnDouble=zoomer._onDoubleClick;
    zoomer.disable();
    zoomer._onDoubleClick=function(e){if(onControl(e.originalEvent?.target)||Date.now()-controlTapAt<600)return;zoomOnDouble.call(this,e);};
    if(was)zoomer.enable();
  }

  // One control, on the map where a full-view button is expected.
  const expandTool=document.createElement('button');expandTool.type='button';expandTool.id='kt-expand-map';expandTool.textContent=t("Expand map");
  expandButtons.push(expandTool);
  const expandControl=L.control({position:'topleft'});
  expandControl.onAdd=()=>{const box=L.DomUtil.create('div','kt-expand-control leaflet-control');box.append(expandTool);L.DomEvent.disableClickPropagation(box);return box;};
  expandControl.addTo(map);
  // On phones and portrait tablets the panels in the right corner reach across to this button's column. Above the narrow zoom
  // buttons it stays level with the Layers button, higher than any panel. Wider maps keep it below zoom.
  const narrow=matchMedia('(max-width:900px)'),placeExpand=()=>{
    const box=expandControl.getContainer(),corner=box?.parentNode,zoom=corner?.querySelector('.leaflet-control-zoom');
    if(zoom)corner.insertBefore(box,narrow.matches?zoom:zoom.nextSibling);
  };
  placeExpand();narrow.addEventListener?.('change',placeExpand);
  // Expanding or returning moves the page under the finger, so the second half of a quick double tap would press
  // whatever arrives there: zoom, Near me, a menu, or this button again. For 600 ms, presses near the first tap do
  // nothing. Presses elsewhere and the keyboard work as usual.
  let expandTap=null;
  const strayTap=e=>{
    if(!expandTap||e.timeStamp-expandTap.at>=600)return;
    if(e.type==='click'&&!e.detail)return;
    if(Math.hypot(e.clientX-expandTap.x,e.clientY-expandTap.y)<=48){e.preventDefault();e.stopImmediatePropagation();}
  };
  // mousedown as well as click: it is what focuses a field or opens a list.
  for(const type of ['mousedown','click','dblclick'])window.addEventListener(type,strayTap,true);
  expandTool.addEventListener('click',e=>{
    expandTap=e.detail?{x:e.clientX,y:e.clientY,at:e.timeStamp}:null;
    setExpanded(!document.body.classList.contains('kt-map-full'));
  });
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('kt-map-full')&&!document.querySelector('dialog[open]')&&!map._popup?.isOpen?.()&&document.getElementById('search-results').hidden&&!e.defaultPrevented&&!/^(SELECT|TEXTAREA)$/.test(document.activeElement?.tagName||'')&&!document.activeElement?.closest?.('#kt-filter-panel,#kt-trip-drawer'))setExpanded(false);});

  // Corner controls sit above popups. A popup that opens underneath a visible corner slides clear.
  // If it cannot fit beside or below them, the top controls hide until it closes. Screens up to
  // 960 px wide still hide the right corner for every popup, as before.
  const mapBox=document.getElementById('map');
  map.on('popupclose',()=>mapBox.classList.remove('kt-popup-hides-controls'));
  map.on('popupopen',e=>{
    mapBox.classList.remove('kt-popup-hides-controls');
    const popup=e.popup,node=popup.getElement()?.querySelector('.leaflet-popup-content-wrapper');
    if(!node)return;
    // The slide applies while the map is where an automatic pan left it. Once the visitor
    // moves or zooms the map, the popup stays where they put it.
    let automatic=!!map._panAnim?._inProgress,anchor=automatic?null:map.getCenter(),queued=0,watch=null;
    const off=p=>map.latLngToContainerPoint(p).distanceTo(map.latLngToContainerPoint(map.getCenter()));
    const onAuto=()=>{automatic=true;};
    const onMoved=()=>{
      if(automatic||!anchor){automatic=false;anchor=map.getCenter();settle();}
      else if(off(anchor)>=3)manual();
    };
    const stop=()=>{clearTimeout(queued);watch?.disconnect();map.off('autopanstart',onAuto);map.off('moveend',onMoved);map.off('dragstart zoomstart',manual);};
    // The visitor took over. Nothing repositions this popup again: not this check, and not
    // Leaflet's own pan when a late lookup (land manager, forecast) changes the popup's size.
    function manual(){popup.options.autoPan=false;stop();}
    // Bound popups are reused. The setting the popup opened with comes back when it closes, so the
    // next opening pans into view again. A popup that opened with panning off, such as the search pin, stays off.
    const autoPanWas=popup.options.autoPan;
    popup.once('remove',()=>{popup.options.autoPan=autoPanWas;});
    const clear=()=>{
      if(!popup.isOpen()){stop();return;}
      if(map._panAnim?._inProgress||map._animatingZoom)return;
      if(!anchor)anchor=map.getCenter();
      if(off(anchor)>=3){manual();return;}
      const view=mapBox.getBoundingClientRect(),box=node.getBoundingClientRect(),gap=8;
      const blocks=[...mapBox.querySelectorAll('.leaflet-top.leaflet-left,.leaflet-top.leaflet-right')].map(corner=>{
        if(getComputedStyle(corner).visibility==='hidden')return null;
        const parts=[...corner.children].filter(c=>c.offsetParent&&getComputedStyle(c).visibility!=='hidden').map(c=>c.getBoundingClientRect());
        return parts.length?{left:Math.min(...parts.map(r=>r.left)),right:Math.max(...parts.map(r=>r.right)),bottom:Math.max(...parts.map(r=>r.bottom)),side:corner.classList.contains('leaflet-left')?'left':'right'}:null;
      }).filter(Boolean);
      let dx=0,dy=0;
      // A popup that fills in after opening grows upward without telling Leaflet, and can end up
      // above the map's top edge, under the search bar and tools. The search bar can also stay
      // pinned over the top of the map after scrolling. Either way the popup slides back down.
      const bar=document.getElementById('explore'),pinned=bar&&/sticky|fixed/.test(getComputedStyle(bar).position)?bar.getBoundingClientRect().bottom:0;
      const ceiling=Math.max(view.top,pinned)+gap,floor=Math.min(view.bottom,innerHeight)-gap;
      if(box.top<ceiling){
        const down=ceiling-box.top;
        if(box.bottom+down<=floor||pinned<=view.top)dy+=down;
        else scrollBy({top:-Math.min(pinned-view.top,down),behavior:'instant'});
      }
      for(const b of blocks){
        const left=box.left+dx,right=box.right+dx,top=box.top+dy;
        if(top>=b.bottom||right<=b.left||left>=b.right)continue;
        // Slide sideways when the popup still fits between the corners, otherwise down.
        const across=b.side==='left'?b.right+gap-left:b.left-gap-right,down=b.bottom+gap-top;
        const other=blocks.find(o=>o!==b);
        const fitsAcross=b.side==='left'?right+across<=(other?other.left-gap:view.right-gap):left+across>=(other?other.right+gap:view.left+gap);
        const fitsDown=box.bottom+dy+down<=view.bottom-gap;
        if(fitsAcross&&(Math.abs(across)<=down||!fitsDown))dx+=across;else if(fitsDown)dy+=down;else{mapBox.classList.add('kt-popup-hides-controls');break;}
      }
      dx=Math.round(dx);dy=Math.round(dy);
      if(dx||dy){map.fire('autopanstart');map.panBy([-dx,-dy],{animate:true,duration:.2});}
    };
    // Popups that fill in after opening (land manager, forecast) grow upward, so the check repeats on resize.
    const settle=()=>{clearTimeout(queued);queued=setTimeout(clear,60);};
    map.on('autopanstart',onAuto);map.on('moveend',onMoved);map.on('dragstart zoomstart',manual);
    if(typeof ResizeObserver==='function'){watch=new ResizeObserver(settle);watch.observe(node);}
    popup.once('remove',stop);
    settle();
  });

  // Restore the original view on close unless the visitor moved or zoomed in between.
  let popupPan=null;
  map.on('autopanstart',()=>{
    const pan=popupPan={center:popupPan?.center||map.getCenter(),zoom:map.getZoom()};
    map.once('moveend',()=>{pan.to=map.getCenter();});
  });
  map.on('dragstart zoomstart',()=>{popupPan=null;});
  map.on('popupclose',()=>{
    const pan=popupPan;
    if(!pan)return;
    // Wait for Leaflet to detach the popup, then finish before the next user action.
    // A quick close can interrupt the automatic pan before its first moveend.
    queueMicrotask(()=>{
      if(popupPan!==pan||map._popup?.isOpen?.())return;
      popupPan=null;
      if(map.getZoom()!==pan.zoom||map._animatingZoom)return;
      if(pan.to&&(map._panAnim?._inProgress||map.latLngToContainerPoint(pan.to).distanceTo(map.latLngToContainerPoint(map.getCenter()))>=3))return;
      map.panTo(pan.center,{animate:false});
    });
  });

  // A single, replaceable location marker. Permission failure never blocks the app.
  let locationLayer;
  const near = document.getElementById('near');
  near.addEventListener('click', () => {
    if (locationLayer) {
      map.removeLayer(locationLayer); locationLayer = null;
      window.KampTrailOvernight?.near(null);window.KampTrailFinders?.near(null);
      near.classList.remove('active'); near.setAttribute('aria-pressed', 'false');
      return;
    }
    if((globalThis.KampTrailNet?globalThis.KampTrailNet.offline():navigator.onLine===false))showToast(t("You're offline. Listings not saved on this device may be unavailable. Saved areas and stops still work."));
    if (!navigator.geolocation) return showToast(t("Your browser does not support location. Search a city or choose a state."), 'error');
    near.disabled = true;
    navigator.geolocation.getCurrentPosition(pos => {
      const {latitude:lat, longitude:lng, accuracy} = pos.coords;
      locationLayer = L.circle([lat,lng], {radius:Math.min(accuracy || 100,5000),color:'#2a7850',fillOpacity:.15}).addTo(map);
      map.setView([lat,lng], 8);
      window.KampTrailOvernight?.near([lng, lat]);window.KampTrailFinders?.near([lng, lat]);
      near.disabled = false; near.classList.add('active'); near.setAttribute('aria-pressed','true');
      showToast(window.KampTrailBeta?.entry.mode === 'overnight-parking' ? 'Showing overnight stops near your location.' : window.KampTrailFinders?.active() ? t('Showing the closest places on the list to your location.') : t("Showing campsite listings near your location."));
    }, () => {
      near.disabled = false; near.classList.remove('active'); near.setAttribute('aria-pressed','false');
      showToast(t("Location is unavailable or permission was denied. Search a city or choose a state."), 'error');
    }, {enableHighAccuracy:false,timeout:10000,maximumAge:60000});
  });

  const main = document.querySelector('main');
  const listToggle = document.getElementById('results-toggle');
  const setList = open => {
    main.classList.toggle('list-closed', !open);
    listToggle.setAttribute('aria-expanded', String(open));
    resize();
  };
  setList(matchMedia('(min-width:761px)').matches);
  listToggle.onclick = () => setList(main.classList.contains('list-closed'));

  const stateNames = {AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming'};
  window.KampTrailStateNames=stateNames;
  const stateSelect = document.getElementById('state-select');
  Object.entries(stateNames).sort((a,b)=>a[1].localeCompare(b[1])).forEach(([code,name]) => {
    const option = document.createElement('option'); option.value = code; option.textContent = name; stateSelect.append(option);
  });
  function jumpState(code) {
    const b = KampTrailData.getStateBounds()[code];
    if (!b) return;
    if((globalThis.KampTrailNet?globalThis.KampTrailNet.offline():navigator.onLine===false))showToast(t("You're offline. Listings not saved on this device may be unavailable. Saved areas and stops still work."));
    map.fitBounds([[b.s,b.w],[b.n,b.e]], {padding:[16,16],maxZoom:8});
    // Listings show from the detail zoom. Large states open at their center instead of a view that only shows totals.
    if (map.getZoom() < KampTrailData.DETAIL_ZOOM) map.setView([(b.s+b.n)/2,(b.w+b.e)/2], KampTrailData.DETAIL_ZOOM);
    KampTrailData.loadStates([code]).then(status=>{if(status.failedStates.some(s=>s.state===code))showToast(t("Listings for this area are unavailable. Saved areas and stops still work. Reconnect and retry."),'error');}).catch(() => showToast(t("Some listings could not load. Use Retry in the campsite list."), 'error'));
    stateSelect.value = code;
    dismissSearch();
  }
  stateSelect.onchange = () => { if (stateSelect.value) jumpState(stateSelect.value); };

  function renderResults() {
    const savedIds = new Set((window.KampTrailTrip?.getStops?.() || []).map(stop => String(stop.id)));
    const status = KampTrailData.getLoadStatus();
    const sites = KampTrailData.getVisibleCampsites();
    const summary = document.getElementById('result-summary');
    const entryLayer=window.kamptrailFilters?.entryLayer;
    if (entryLayer === 'overnight-parking') {
      summary.textContent = 'Overnight parking';
      const note = document.createElement('p');
      note.textContent = 'Use Stops in this map view in the overnight parking filters to inspect and save a location.';
      document.getElementById('result-list').replaceChildren(note);
      return;
    }
    if(['rest-areas','dump-stations'].includes(entryLayer)){
      const note=document.createElement('p');note.className='list-empty';note.textContent=t(entryLayer==='rest-areas'?'Official rest-area layer is on. Tap an R marker for source details. Coverage is incomplete.':'Dump-station layer is on. Tap a D marker for source details. Coverage is incomplete.');
      summary.textContent=t(entryLayer==='rest-areas'?'Official rest areas':'Dump stations');document.getElementById('result-list').replaceChildren(note);return;
    }
    if(['free-dump-stations','rv-water'].includes(entryLayer)){
      const note=document.createElement('p');note.className='list-empty';note.textContent=t('The list above the map shows the closest places first.');
      summary.textContent=t(window.KampTrailBeta.modes[entryLayer].label);document.getElementById('result-list').replaceChildren(note);return;
    }
    // Load failures render first, so the overview keeps the notice and its Retry.
    const errors = document.getElementById('data-errors');
    const agencyFailed = status.agencyFailedStates || [], agencyMissing = status.agencyIndex === 'failed' || agencyFailed.length > 0;
    const historyMissing=status.history==='unavailable';
    errors.replaceChildren(); errors.hidden = !status.failedStates.length && !agencyMissing && !historyMissing;
    if(historyMissing){const message=document.createElement('p');message.textContent=t('Listing history is unavailable. Reconnect and retry before opening campsite records.');const retry=document.createElement('button');retry.type='button';retry.textContent=t('Retry');retry.onclick=()=>{retry.disabled=true;KampTrailData.retryHistory().then(()=>openSharedLink()).catch(error=>showToast(error.message,'error')).finally(()=>{retry.disabled=false;});};errors.append(message,retry);}
    if (status.failedStates.length) {
      const message = document.createElement('div');
      message.textContent = t("Could not load: {states}. Saved listings remain available.", {states:status.failedStates.map(s=>s.state).join(', ')});
      const retry = document.createElement('button'); retry.textContent = t("Retry missing data"); retry.onclick = () => KampTrailData.refresh();
      errors.append(message, retry);
    }
    // Forest Service and BLM listings are a separate source: name it and the states it is missing for.
    if (agencyMissing) {
      const notice = document.createElement('div'); notice.className = 'kt-agency-notice';
      const message = document.createElement('div');
      message.textContent = status.agencyIndex === 'failed' ? t("Forest Service and BLM listings could not load. Other listings are shown.") : t("Forest Service and BLM listings could not load for {states}. Other listings are shown.", {states:agencyFailed.map(s=>stateNames[s.state] || s.state).join(', ')});
      const retry = document.createElement('button'); retry.type = 'button'; retry.textContent = t("Retry");
      retry.onclick = () => { retry.disabled = true; KampTrailData.retryAgency().finally(() => { retry.disabled = false; }); };
      notice.append(message, retry); errors.append(notice);
    }
    if (status.overview) {
      summary.textContent = t("Zoomed out · {count} campsite listings nationwide", {count:status.catalogueTotal.toLocaleString(window.KampTrailI18n?.locale() || 'en-US')});
      const note = document.createElement('p'); note.className = 'list-empty';
      note.textContent = t("Zoom in, search, or select a state bubble to see campsites. Listings load for the area you view, which keeps the map fast on a weak signal.");
      document.getElementById('result-list').replaceChildren(note);
      return;
    }
    summary.textContent = t("{count} in this view · {total} loaded{loading}", {count:sites.length.toLocaleString(window.KampTrailI18n?.locale()),total:status.totalSites.toLocaleString(window.KampTrailI18n?.locale()),loading:status.loading?' · '+t('Loading…'):''});
    const list = document.getElementById('result-list');
    const fragment = document.createDocumentFragment();
    const center = map.getCenter();
    const sorted = sites.slice().sort((a,b) => {
      const [x,y] = a.geometry.coordinates, [u,v] = b.geometry.coordinates;
      return map.distance(center,[y,x]) - map.distance(center,[v,u]);
    });
    const active = window.kamptrailFilters || {};
    // The filters decide which listings show. Every fit line reads the one resolved rig (filters, else the saved profile).
    const rigCriteria = DataQuality.rigCriteria(active), fitCriteria = KampTrailFilters.rigCriteria();
    if(fitCriteria.source==='profile'){const note=document.createElement('p');note.className='kt-fine kt-rig-source';note.append(t('Fit lines are based on My rig. The list is not filtered by it.')+' ',KampTrailFilters.applyMyRigButton());fragment.append(note);}
    const order=document.createElement('p');order.className='kt-fine kt-sort-note';order.textContent=t('Sorted by straight-line distance from map center.');fragment.append(order);
    sorted.slice(0,100).forEach(site => {
      const p = site.properties;
      const pin=DataQuality.reviewedPin(site);
      const card = document.createElement('article'); card.className = 'site-card';
      const heading = document.createElement('h3'); heading.textContent = p.name;
      const details = document.createElement('p');
      const cost = p.fee_status === 'free' ? t("Reported free") : p.fee_status === 'conditional' ? t("Free with conditions") : p.fee_status === 'paid' ? (Number.isFinite(p.cost) ? t("Reported ${amount}", {amount:p.cost}) : t("Paid · amount unknown")) : t("Fee unknown");
      details.textContent = `${cost} · ${pin&&p.id.startsWith('blm-area:')?t('Recreation area'):p.record_override?.scope==='management_area'?t('Management area'):p.type === 'established' ? t("Campground") : ({dispersed:t('Dispersed'),backcountry:t('Backcountry'),parking:t('Overnight parking'),lodging:t('Lookout, cabin or other lodging')}[p.type] || p.type || t("Type unknown"))} · ${p.state || (window.KampTrailSearchRegions?.get(String(p.id))?.length?t('Map area: {state}',{state:window.KampTrailSearchRegions.get(String(p.id)).join(', ')}):t("State not reported"))}`;
      const actions = document.createElement('div'); actions.className = 'site-actions';
      const view = document.createElement('button'); view.textContent = t("View on map"); view.onclick = () => { KampTrailData.focusCampsite(p.id); if (innerWidth < 761) setList(false); };
      const saved = savedIds.has(String(p.id)), otherSaved=pin&&KampTrailTrip.otherRecordSaved(site);
      const trip = document.createElement('button'); trip.textContent = saved ? t("Saved") : otherSaved ? t("Other record saved") : t("Save stop"); if (saved) { trip.className = 'kt-saved-stop'; trip.setAttribute('aria-label', t("Saved. Open saved stops")); } trip.onclick = () => KampTrailTrip.addStop(p.id);
      actions.append(view, trip); card.append(heading,details);
      if(pin){const note=document.createElement('p');note.className='kt-fine kt-shared-pin';note.textContent=t(pin.note);card.append(note);}
      if(p.group_camp){const group=document.createElement('p');group.className='kt-fine kt-group-camp';group.textContent=t('Scout or group camp. Public access not confirmed.');card.append(group);} if(p.scenic_road){const road=document.createElement('p');road.className='kt-fine kt-scenic-road';road.textContent=t('Scenic road. The pin marks the road, not a campsite.');card.append(road);} window.KampTrailZion?.annotate(card,p); window.KampTrailMoab?.annotate(card,p); window.KampTrailGunnison?.annotate(card,p);
      if(fitCriteria.siteActive){const fit=document.createElement('p');fit.className='kt-fine kt-rig-fit';const r=DataQuality.suitability(p,fitCriteria);fit.dataset.ktFit=r.state;fit.textContent=KampTrailFilters.rigFitText(r,fitCriteria);card.append(fit);}if(p.record_override?.state_applied){const provenance=document.createElement('a');provenance.href=p.record_override.source_url;provenance.target='_blank';provenance.rel='noopener noreferrer';provenance.className='kt-fine';provenance.textContent=t('State correction source')+' · '+p.record_override.checked_at;card.append(provenance);}if(p.record_override?.note){const context=document.createElement('p');context.className='kt-fine';context.textContent=t(p.record_override.note);card.append(context);}if(DataQuality.elevationInfo(site)||DataQuality.elevationRange(active).active){const elevation=document.createElement('p');elevation.className='kt-fine';elevation.textContent=DataQuality.elevationText(site,active.elevationUnit||'ft');card.append(elevation);}if(window.KampTrailForecast?.active(active)){const weather=document.createElement('p');weather.className='kt-fine kt-forecast-evidence';weather.textContent=window.KampTrailForecast.describe(site,active);card.append(weather);}const evidence=window.KampTrailDiscovery?.summary(p);if(evidence){const note=document.createElement('p');note.className='kt-fine';note.textContent=t("{0}/5 · {1} published {2} · latest visit {3}", {"0":((evidence.rating_sum/evidence.rating_count).toFixed(1)),"1":(evidence.rating_count),"2":(evidence.rating_count===1?t('review'):t('reviews')),"3":(window.KampTrailDiscovery.visitLabel?.(evidence.latest_visit)??evidence.latest_visit)});card.append(note);const match=window.KampTrailDiscovery.matchNote(p,active);if(match){const n=document.createElement('p');n.className='kt-fine';n.textContent=match;card.append(n);}}card.append(actions); fragment.append(card);
    });
    if(window.KampTrailForecast?.active(active)){const info=KampTrailData.getForecastStatus(),note=document.createElement('p');note.className='kt-fine';note.textContent=t("{0} listings matching other filters here have unknown or incomplete current forecasts and are excluded. {1}", {"0":(info.unknown.toLocaleString((typeof window !== 'undefined' ? window.KampTrailI18n : globalThis.KampTrailI18n)?.locale())),"1":(window.KampTrailForecast.statusText())});fragment.append(note);const retry=document.createElement('button');retry.className='btn';retry.textContent=t("Retry forecast samples");retry.disabled=info.loading;retry.onclick=()=>KampTrailData.refreshForecast();fragment.append(retry);}
    if(DataQuality.elevationRange(active).active){const info=KampTrailData.getElevationStatus();const note=document.createElement('p');note.className='kt-fine';note.textContent=t("{0} listings matching other filters here have unknown elevation and are excluded.{1}", {"0":(info.unknown.toLocaleString((typeof window !== 'undefined' ? window.KampTrailI18n : globalThis.KampTrailI18n)?.locale())),"1":(info.saved?t(" Saved static elevation evidence is in use."):'')});fragment.append(note);}
    // One pass gives both notes below: listings left out only for unknown evidence, and the other-equipment group.
    // Each listing is judged on its own, so the listings in view are a plain subset of the catalogue-wide lists.
    let buckets = null;
    const inView = f => { const [lon,lat] = f.geometry.coordinates; return map.getBounds().contains([lat,lon]); };
    const rigBuckets = () => buckets || (buckets = DataQuality.filterBuckets(KampTrailData.getAllCampsites(), active));
    if (+active.rigLength > 0 && !active.rigIncludeUnknown) {
      const hidden = rigBuckets().unknown.filter(inView).length;
      if (hidden > 0) {
        const tip = document.createElement('div'); tip.className = 'free-tip';
        const p1 = document.createElement('p');
        p1.textContent = t("{0} more {1} your other filters here but {2} no documented RV length. Most free and dispersed sites never publish one.", {"0":(hidden.toLocaleString(window.KampTrailI18n?.locale() || 'en-US')),"1":(hidden === 1 ? 'listing matches' : 'listings match'),"2":(hidden === 1 ? 'has' : 'have')});
        const inc = document.createElement('button'); inc.type = 'button'; inc.textContent = t("Include them, labeled");
        inc.onclick = () => KampTrailFilters.setIncludeUnknownLength(true);
        tip.append(p1, inc); fragment.append(tip);
      }
    }
    // Campgrounds that list the length only for other equipment: one collapsed group, never counted as matches.
    if (rigCriteria.siteActive && rigCriteria.lengthFt && rigCriteria.type !== 'all' && rigCriteria.type !== 'tent') {
      // Only the listings in view are shown in the group, as for the list itself.
      const others = rigBuckets().alternatives.filter(inView);
      if (others.length) {
        const box = document.createElement('details'); box.className = 'kt-alternatives';
        const head = document.createElement('summary');
        head.textContent = t(others.length === 1 ? '{n} other campground lists {length} for other equipment. {type} limits unknown.' : '{n} other campgrounds list {length} for other equipment. {type} limits unknown.',
          {n: others.length.toLocaleString(window.KampTrailI18n?.locale() || 'en-US'), length: KampTrailFilters.rigLengthText(rigCriteria.lengthFt), type: DataQuality.rigTypeLabel(rigCriteria.type)});
        const items = document.createElement('ul');
        for (const f of others.slice(0, 50)) {
          const li = document.createElement('li'), go = document.createElement('button');
          go.type = 'button'; go.className = 'kt-linkbtn'; go.textContent = f.properties.name; go.onclick = () => { KampTrailData.focusCampsite(f.properties.id); if (innerWidth < 761) setList(false); };
          const why = document.createElement('span'); why.className = 'kt-fine'; why.textContent = ' · ' + DataQuality.suitabilityText(DataQuality.suitability(f.properties, rigCriteria), rigCriteria, {lengthText: KampTrailFilters.rigLengthText(rigCriteria.lengthFt)});
          li.append(go, why); items.append(li);
        }
        box.append(head, items); fragment.append(box);
      }
    }
    if ((active.cost === 'free' || active.cost === 'conditional') && sites.length < 15) {
      const tip = document.createElement('div'); tip.className = 'free-tip';
      const p1 = document.createElement('p');
      p1.textContent = t("Few listings report free camping. Most free camping is dispersed camping on public land. BLM says most of its land allows dispersed camping unless posted closed. National forests set their own rules.");
      const show = document.createElement('button'); show.type = 'button'; show.textContent = t("Show public land");
      show.onclick = () => { KampTrailLayers.showLand(); showToast(t("Public land is on. Long-press any spot to see who manages it and its stay rules.")); };
      tip.append(p1, show); fragment.append(tip);
    }
    if (!sites.length || sites.length > 100) {
      const note = document.createElement('p'); note.className = 'list-empty';
      note.textContent = !sites.length ? (status.loading ? t("Loading listings for this area…") : t("No matching campsite listings in this view. Reset filters, zoom out, or choose another state. Coverage is incomplete.")) : t("Showing the nearest 100 matching campsites. Zoom in to narrow this list.");
      fragment.append(note);
    }
    list.replaceChildren(fragment);
  }
  addEventListener('kamptrail:dataupdated', renderResults);
  addEventListener('kamptrail:tripchanged', renderResults);
  map.on('moveend', renderResults);

  // Search local cities, loaded campsite names, states, and literal coordinates.
  // No keystrokes or location searches are sent to an external geocoder.
  let places = [], campsiteIndex = [];
  const placeLoad = fetch('data/places-us.json').then(r => {if (!r.ok) throw new Error('Place index unavailable');return r.json();}).then(d => {places = d.places || [];}).catch(() => {});
  // The national name index is large, so it loads on first search or shared link, not on page load.
  // 2.67.0: the state of each listing, for search results. A small file, loaded the first time the search box is used.
  // The data loader decides whether it may be used, for every path that loads the catalogue. Without a verified
  // file no state is shown for a listing, only its nearest city with that city's state.
  let indexData=null;
  const verifiedStates=()=>KampTrailData.getVerifiedSiteStates(indexData);
  const ensureSiteStates=()=>KampTrailData.loadSiteStates();
  // The nearest city of a point does not change, so it is found once per listing and position.
  // A listing's name is normalized once, not on every search.
  const nameKeys=new Map();
  const nameKey=s=>{const hit=nameKeys.get(s.id);if(hit&&hit[0]===s.name)return hit[1];const key=normalize(s.name);nameKeys.set(s.id,[s.name,key]);return key;};
  const nearCache=new Map();
  const nearOf=s=>{const key=String(s.id),hit=nearCache.get(key);if(hit&&hit.lat===s.lat&&hit.lng===s.lng)return hit.near;const near=DataQuality.nearestPlace(places,s.lat,s.lng);nearCache.set(key,{lat:s.lat,lng:s.lng,near});return near;};
  window.KampTrailSearchState={verified:()=>!!verifiedStates()};
  const useRegions=data=>{window.KampTrailSearchRegions=data?new Map(data.sites.map(s=>[String(s.id),s.states])):undefined;};
  function useSiteIndex(data){indexData=data;campsiteIndex=data?.sites||[];useRegions(data);}
  // Once a search has asked for the national list, the search box uses it, whichever request delivers it.
  let wantsIndex=false;
  const ensureSiteIndex = () => (wantsIndex=true,KampTrailData.loadSearchIndex().then(useSiteIndex).catch(()=>{}));
  // The verification can change while matches are on screen. The map areas always come from the loader's
  // current name list, whichever path loaded it. Suggestions keep to nearby listings until a
  // search needs the national list. A reset drops both.
  // Counts resets. pendingReset is the one whose new catalogue is not in yet, resuming the one being picked up.
  let resets=0,pendingReset=0,resuming=0;
  addEventListener('kamptrail:catalogueverification',event=>{
    if(event.detail?.reset){pendingReset=++resets;useSiteIndex(null);refreshChoices(false);return;}
    const current=KampTrailData.getSearchIndex();
    if(current&&current!==indexData){if(wantsIndex)useSiteIndex(current);else useRegions(current);}
    // Between a reset and the new catalogue there may be nothing to search, so the matches on screen stay as they are.
    refreshChoices(!pendingReset||campsiteIndex.length>0);
  });
  // Once the new catalogue is in, the matches on screen are found again.
  addEventListener('kamptrail:dataupdated',async()=>{
    const reset=pendingReset,status=KampTrailData.getLoadStatus();
    if(!reset||resuming===reset||status.loading||status.history!=='ready')return;
    resuming=reset;
    if(shown){const {prefix,found}=shown;await Promise.all([ensureSiteStates(),prefix&&!found.wanted?null:ensureSiteIndex()]);}
    if(pendingReset!==reset)return;
    pendingReset=0;refreshChoices(true);
  });
  async function updateHealth() {
    const box = document.getElementById('kt-health'); if (!box) return;
    let sum = null;
    try { const r = await fetch('data/health.json', {cache: 'no-cache'}); if (r.ok) sum = DataQuality.summarizeHealth(await r.json()); } catch {}
    box.replaceChildren();
    const p = (text, cls) => { const e = document.createElement('p'); if (cls) e.className = cls; e.textContent = text; return e; };
    if (!sum) { box.append(p(t("Data freshness is unavailable right now."), 'kt-muted')); return; }
    if (sum.runFailed) box.append(p(t("Degraded: the last data refresh ({0}) did not save any new data. Saved data is shown.", {"0":(sum.lastRun)}), 'kt-health-warn'));
    else if (sum.degraded) box.append(p(t("Some sources are out of date: {0}.", {"0":(sum.rows.filter(r => r.status === 'stale' || r.status === 'failing').map(r => r.label).join(', '))}), 'kt-health-warn'));
    const table = document.createElement('table'); table.className = 'kt-health-table';
    table.innerHTML = `<caption>${t("Data freshness")}</caption><thead><tr><th scope="col">${t("Source")}</th><th scope="col">${t("Freshness date")}</th><th scope="col">${t("Status")}</th></tr></thead>`;
    const tb = document.createElement('tbody');
    const label = {current: t("Current"), partial: t("Partly refreshed"), stale: t("Out of date"), failing: t("Refresh failing")};
    for (const r of sum.rows) {
      const tr = document.createElement('tr');
      const when = !r.newest ? t("Unknown") : r.oldest && r.oldest !== r.newest ? t("{0} to {1}", {"0":(r.oldest),"1":(r.newest)}) : r.newest;
      const note = String(r.note || '').replace(/Expanded extracts cover (\d+) of 50 states\. Dates describe source extracts\./g, (_, count) => t('Expanded extracts cover {count} of 50 states. Dates describe source extracts.', {count}));
      const status = label[r.status] + (note ? `. ${note}` : '');
      for (const [i, t] of [r.label, when, status].entries()) { const c = document.createElement(i ? 'td' : 'th'); if (!i) c.scope = 'row'; c.textContent = t; tr.append(c); }
      tr.dataset.status = r.status; tb.append(tr);
    }
    table.append(tb); box.append(table);
    if (sum.lastRun) box.append(p(t("Last refresh run: {0}.", {"0":(sum.lastRun)}), 'kt-muted'));
  }
  function updateCatalogueSummary() {
    updateHealth();
    const totals = KampTrailData.getStateTotals ? KampTrailData.getStateTotals() : {};
    const n = Object.values(totals).reduce((a,b) => a + b, 0), states = Object.keys(totals).filter(k => totals[k] > 0).length;
    document.getElementById('catalogue-summary').textContent = n ? t("{count} campsite listings across {states} states in the current catalogue. Each is counted once. Coverage is incomplete.", {count:n.toLocaleString(window.KampTrailI18n?.locale()),states}) : t("Catalogue count is unavailable. Source coverage is incomplete.");
  }
  const normalize = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const searchResults = document.getElementById('search-results');
  // Choosing a match removes the list and can scroll the page, which puts the map under the finger.
  // A second quick tap would then zoom or move the map. The map ignores pointer input for a moment.
  // The timer alone is not enough. Loading the chosen place can hold the page for longer than the guard, and the
  // timer can then lift it before a tap that was made in time is handled. So input on the map is also judged by
  // when it was made (the event's own time), not by when the page got to it.
  let guardTimer=0,guardFrom=-Infinity;
  const GUARD_MS=700;
  function guardMap(madeAt){
    guardFrom=Math.max(guardFrom,Number.isFinite(madeAt)?madeAt:performance.now());
    document.body.classList.add('kt-map-guard');clearTimeout(guardTimer);guardTimer=setTimeout(()=>document.body.classList.remove('kt-map-guard'),GUARD_MS);
  }
  // A double-tap event carries the time it was sent, not the time of the tap, so it follows the tap's own click.
  let heldClick=false;
  for(const type of ['pointerdown','touchstart','mousedown','click','dblclick'])document.addEventListener(type,e=>{
    // Same reach as the CSS guard: the map surface only. Controls, popups and markers keep their own pointer
    // events under it, so a control clicked right after a search still works.
    if(!e.target?.closest?.('#map')||e.target.closest('.leaflet-control-container,.leaflet-popup,.leaflet-interactive'))return;
    const held=type==='dblclick'?heldClick:e.timeStamp-guardFrom<GUARD_MS;
    if(type==='click')heldClick=held;
    if(!held)return;
    e.stopImmediatePropagation();if(e.cancelable&&type!=='touchstart'&&type!=='pointerdown')e.preventDefault();
  },true);
  // One match: {key, label, action, site|city|state}. action gets the match, the search run that chose it and,
  // when nobody chose it, the rule that has to allow it.
  function makeChoice(match) {
    const choice={...match,button:document.createElement('button'),text:document.createTextNode(match.label)},{button}=choice;
    button.type='button';button.append(choice.text);
    button.onclick = async event => {
      if(searchResults.hidden||!searchResults.contains(button))return;
      if(event.detail===0)destination.focus({preventScroll:true});
      const run=dismissSearch();guardMap(event?.timeStamp);
      try{await choice.action(choice,run);}catch{if(run===searchRun)showToast(t("The selected location could not load. Please try again."), 'error');}
    };
    const record=match.site;
    if(record) { window.KampTrailZion?.annotate(button,record); window.KampTrailMoab?.annotate(button,record); window.KampTrailGunnison?.annotate(button,record); }
    return choice;
  }
  let choices=[],typeTimer=0,searchRun=0;
  // The search whose matches are on screen ({query, prefix, found}), and the last match announced as opened.
  let shown=null,announced=null;
  const destination = document.getElementById('destination');
  // A new query, selection or dismissal supersedes pending suggestions and index lookups.
  function dismissSearch(){
    clearTimeout(typeTimer);
    searchResults.hidden=true;
    choices=[];shown=null;
    return ++searchRun;
  }
  // One pin marks the last place searched, so the spot stays findable after zooming or panning.
  let searchPin=null;
  function dropPin(lat,lng,label){
    // Bring the map into view when a search is run from higher up the page.
    const mapBox=document.getElementById('map').getBoundingClientRect();
    if(innerHeight-mapBox.top<300&&!document.body.classList.contains('kt-map-full')){document.getElementById('explore').scrollIntoView({block:'start'});guardMap();}
    searchPin?.remove();
    searchPin=L.marker([lat,lng],{icon:L.divIcon({className:'kt-search-pin',html:'<span></span>',iconSize:[30,38],iconAnchor:[15,36]}),title:t("Searched location: {name}",{name:label}),alt:t("Searched location: {name}",{name:label}),zIndexOffset:900}).addTo(map);
    searchPin.bindTooltip(label,{permanent:true,direction:'top',offset:[0,-36],className:'kt-search-pin-label'});
    const box=document.createElement('div');box.className='kt-search-pin-popup';
    const text=document.createElement('p');text.textContent=t("Searched location: {name}",{name:label});
    const remove=document.createElement('button');remove.type='button';remove.textContent=t("Remove pin");remove.onclick=()=>{searchPin?.remove();searchPin=null;};
    box.append(text,remove);searchPin.bindPopup(box,{autoPan:false});
  }
  // guard: when the map guard last started and how long it holds, on the clock of event.timeStamp. For tests.
  window.KampTrailSearchPin={get:()=>searchPin?searchPin.getLatLng():null,guard:()=>({from:guardFrom,ms:GUARD_MS})};
  // The letters and digits of a name, without spaces: "R.V.", "R V" and "RV" are one name of two letters. A name of
  // one or two letters is part of too many words ("rv" is in "reservoir"), so it matches whole words only and never
  // opens anything by itself.
  const letters=name=>name.replaceAll(' ','');
  const isShort=name=>letters(name).length<3;
  const holdsShort=(name,short)=>` ${name} `.includes(` ${letters(short)} `);
  const stateResolver=()=>DataQuality.siteStateResolver(verifiedStates(),places);
  const published=s=>window.KampTrailData.publishedId?.(s.id)??s.id;
  const whereIs=(resolve,s)=>resolve(published(s),s.lat,s.lng,nearOf(s));
  // Matches for the search box. With prefix set, the last word may be unfinished, for suggestions while typing.
  function findMatches(typed,prefix){
    const query=DataQuality.plainState(typed,stateNames);
    const key = normalize(query);
    const out={key,states:[],sites:[],cities:[]};
    if(!key)return out;
    out.states=Object.entries(stateNames).filter(([c,n]) => key === normalize(c) || key === normalize(n) || (prefix && key.length>2 && normalize(n).startsWith(key)));
    const indexedSites = campsiteIndex.length ? campsiteIndex : KampTrailData.getAllCampsites().map(s=>({id:s.properties.id,name:s.properties.name,states:[],lat:s.geometry.coordinates[1],lng:s.geometry.coordinates[0]}));
    // Each match carries its state and nearest listed city, so campgrounds that share a name can be told apart.
    const resolve=stateResolver(),place=s=>({...s,where:whereIs(resolve,s)});
    const limit=prefix?5:8;
    // "south fork campground, wy": the name in that state first, then whatever matches the whole text.
    const wanted=out.wanted=DataQuality.stateQualifier(query,stateNames,normalize);
    // A listing whose whole name was typed comes before one that only contains it. siteTotal counts every match,
    // so the list can say when it is showing only some of them.
    const exactFirst=(rows,name)=>[...rows.filter(s=>nameKey(s)===name),...rows.filter(s=>nameKey(s)!==name)];
    // Names that contain the whole text, state words included.
    let whole=!prefix||key.length>2?indexedSites.filter(s=>nameKey(s).includes(key)):[],inState=[];
    if(wanted){
      out.short=isShort(wanted.name);
      const named=indexedSites.filter(s=>out.short?holdsShort(nameKey(s),wanted.name):nameKey(s).includes(wanted.name));
      // With a verified state file, a listing is ruled out by its exception entry or the state's bounding box before
      // any city search, so only listings that could be in the state are resolved. Without one, the listing's state
      // files stand in (or its nearest city's state when it has none), and out.unverified says so.
      if(resolve.known)inState=named.filter(s=>resolve.possible(published(s),s.lat,s.lng,wanted.state)).map(place).filter(s=>s.where.state===wanted.state);
      else{out.unverified=true;inState=named.filter(s=>s.states.length?s.states.includes(wanted.state):nearOf(s)?.place.state===wanted.state).map(place);}
      inState=exactFirst(inState,wanted.name);
      // After a comma the text is a state and nothing else, so only listings in that state qualify. Without a comma
      // the last words can also be part of a name ("Little Texas"), so names that hold the whole text, in whole
      // words, are listed too. They are never opened unless they are in that state (see mayOpen).
      const comma=query.lastIndexOf(',')>0;
      whole=comma?inState.filter(s=>nameKey(s).includes(key)):whole.filter(s=>prefix||` ${nameKey(s)} `.includes(` ${key} `));
    }
    whole=exactFirst(whole,key);
    // Order: a listing named exactly as typed, then the name in the typed state, then names containing the whole text.
    const seen=new Set(),rows=[...whole.filter(s=>nameKey(s)===key),...inState,...whole].filter(s=>!seen.has(s.id)&&seen.add(s.id));
    const pins=DataQuality.displayPins(rows);out.siteTotal=pins.length;out.sites=pins.slice(0,limit).map(s=>s.where?s:place(s));
    // The state the text names, and the name before it. "rv me" (two words, no comma) is searched as a campsite name,
    // but its last word is also a state code. A state's own name ("West Virginia") names that state and nothing more.
    const words = key.split(' '),last=words.length-1,code=words[last].toUpperCase();
    out.asked=wanted||(last>0&&(Object.hasOwn(stateNames,code)||code==='DC')?{name:words.slice(0,-1).join(' '),state:code}:null);
    const region=out.asked||{name:'',state:out.states.find(([,n])=>normalize(n)===key)?.[0]};
    const afterComma=!!wanted&&query.lastIndexOf(',')>0;
    out.cities = places.filter(p => {
      const city = normalize(p.name);
      if(region.state){
        // Only that state's cities qualify, by the name before it. Without a comma the state words can belong to a
        // city's own name ("Mount Washington"), as for campsites above.
        if(!afterComma&&` ${city} `.includes(` ${key}${prefix?'':' '}`))return true;
        if(p.state!==region.state)return false;
        const names=[city,...(p.aliases || []).map(normalize)];
        if(isShort(region.name))return !region.name||names.some(n=>holdsShort(n,region.name));
        return region.name.split(' ').every(w=>names.some(n=>n.split(' ').includes(w)));
      }
      const state = normalize(p.state), fullState = normalize(stateNames[p.state] || 'District of Columbia');
      const names = [city,...(p.aliases || []).map(normalize)];
      return words.every((w,i) => names.some(n => n.split(' ').some(part=>part===w||(prefix&&i===last&&part.startsWith(w)))) || state === w || fullState.split(' ').some(part=>part===w||(prefix&&i===last&&w.length>1&&part.startsWith(w))));
    }).sort((a,b) => {
      const exact = p => normalize(p.name) === key || normalize(`${p.name} ${p.state}`) === key || (!!out.asked && p.state === out.asked.state && normalize(p.name) === out.asked.name);
      const starts = p => normalize(`${p.name} ${p.state}`).startsWith(key);
      return Number(exact(b)) - Number(exact(a)) || (prefix ? Number(starts(b)) - Number(starts(a)) : 0) || b.population - a.population;
    }).slice(0,8);
    return out;
  }
  // The one rule for opening anything without the visitor choosing it. With a state in the text, only a city or
  // campsite whose whole name is the name before the state, in that state, opens. A campsite's state must be verified.
  // Every other match is listed. One or two letters never open a place, unless the whole text is its whole name.
  // Asked again right before opening, because the verification can change while the area loads.
  function mayOpen(found,choice){
    const {asked}=found,place=choice.site||choice.city;
    if(!place)return !asked||choice.state===asked.state;
    const name=normalize(place.name);
    if(!found.wanted&&name===found.key)return true;
    if(isShort(asked?asked.name:found.key))return false;
    if(!asked)return true;
    if(name!==asked.name&&!place.aliases?.some(alias=>normalize(alias)===asked.name))return false;
    if(choice.city)return place.state===asked.state;
    const resolve=stateResolver();return resolve.known&&whereIs(resolve,place).state===asked.state;
  }
  // The match that answers the text by itself, or null. mayOpen still has to allow it.
  function bestChoice(found){
    const {key,wanted,asked}=found,only=list=>list.length===1?list[0]:null;
    const exactCity=only(found.cities.filter(p=>asked?p.state===asked.state&&normalize(p.name)===asked.name:normalize(p.name+' '+(stateNames[p.state]||''))===key));
    const exactSites=found.sites.filter(p=>normalize(p.name)===key);
    // One listing with the typed name in the typed state opens directly.
    const wantedSite=wanted&&only(found.sites.filter(p=>normalize(p.name)===wanted.name&&p.where.state===wanted.state));
    const siteChoice=site=>choices.find(c=>c.site?.id===site.id)||null;
    // A city named with its state opens as a city, whatever is known about campgrounds.
    if(exactCity&&!exactSites.length)return choices.find(c=>c.city===exactCity)||null;
    if(choices.length===1)return choices[0];
    if(found.cities.length)return null;
    if(exactSites.length===1)return siteChoice(exactSites[0]);
    return wantedSite&&!found.states.length?siteChoice(wantedSite):null;
  }
  // "South Fork Campground · Campsite · WY, 14 mi from Buffalo". The state comes from Census boundaries. The city is
  // the nearest one in the city list, in a straight line. Its state is named when it differs or when the listing's is unknown.
  function siteLabel(site){
    const base=t("{name} · Campsite", {name:site.name}),where=site.where,near=where?.near;
    if(!near)return where?.state?base+' · '+where.state:base;
    const miles=Math.max(1,Math.round(near.miles)),city=near.place.name,cityState=near.place.state;
    if(where.state&&where.state===cityState)return base+' · '+t("{state}, {miles} mi from {city}",{state:where.state,miles,city});
    if(where.state)return base+' · '+t("{state}, {miles} mi from {city}, {cityState}",{state:where.state,miles,city,cityState});
    return base+' · '+t("{miles} mi from {city}, {cityState}",{miles,city,cityState});
  }
  // 2.66.3 (WO-08 M11): every action carries the search run that chose it. A newer search, selection or
  // dismissal ends it: after the state data arrives, before focus and before any announcement. It returns false
  // when nothing was opened, and 'unconfirmed' when the rule for opening unasked no longer allows it.
  const openState=(choice,run,allowed)=>{if(run!==searchRun)return false;if(allowed&&!allowed())return 'unconfirmed';jumpState(choice.state);return true;};
  const openCity=({city:p},run,allowed)=>{
    if(run!==searchRun)return false;
    if(allowed&&!allowed())return 'unconfirmed';
    destination.value=`${p.name}, ${p.state}`;map.setView([p.lat,p.lng],10);dropPin(p.lat,p.lng,`${p.name}, ${p.state}`);KampTrailData.refresh();return true;
  };
  const openSite=async(choice,run,allowed)=>{
    if(run!==searchRun)return false;
    showToast(t("Opening campsite…"));
    await KampTrailData.loadStates(choice.site.states);
    if(run!==searchRun)return false;
    if(allowed&&!allowed())return 'unconfirmed';
    const opened=KampTrailData.focusCampsite(choice.site.id,{current:()=>run===searchRun});
    if(run!==searchRun)return false;
    if(!opened){showToast(t("This campsite area could not load. Connect to the internet and retry."), 'error');return false;}
    document.getElementById('toast').classList.remove('show');if(innerWidth<761)setList(false);
    return true;
  };
  // Shows the matches. A match already on screen keeps its button, so keyboard focus stays on the same listing while
  // the matches around it change. When the focused match no longer qualifies, focus returns to the search box.
  function listMatches(found){
    const matches=[
      ...found.states.map(([c,n])=>({key:'state:'+c,label:t("{name} · State", {name:n}),state:c,action:openState})),
      ...found.sites.map(site=>({key:'site:'+site.id,label:siteLabel(site),site,action:openSite})),
      ...found.cities.map(p=>({key:`city:${p.name},${p.state},${p.lat},${p.lng}`,label:t("{name}, {state} · City", {name:p.name,state:p.state}),city:p,action:openCity}))];
    const focused=searchResults.contains(document.activeElement)?document.activeElement:null,before=new Map(choices.map(c=>[c.key,c]));
    choices=matches.map(match=>{
      const kept=before.get(match.key);if(!kept||!searchResults.contains(kept.button))return makeChoice(match);
      Object.assign(kept,match);if(kept.text.nodeValue!==match.label)kept.text.nodeValue=match.label;return kept;
    });
    const buttons=choices.map(c=>c.button),at=buttons.indexOf(focused);
    for(const node of [...searchResults.childNodes])if(!buttons.includes(node))node.remove();
    buttons.forEach((button,i)=>{if(i<at)searchResults.insertBefore(button,focused);else if(i!==at)searchResults.append(button);});
    if(focused&&at<0)destination.focus({preventScroll:true});
  }
  const unverifiedHint=found=>!!found.wanted&&!!found.unverified&&found.sites.length>0;
  const relabel=(choice,resolve=stateResolver())=>{if(!choice.site)return;choice.site.where=whereIs(resolve,choice.site);choice.label=siteLabel(choice.site);if(choice.text.nodeValue!==choice.label)choice.text.nodeValue=choice.label;};
  // The line under the matches.
  function writeHint(){
    const {found,prefix}=shown,line=document.createElement('p');line.className='kt-search-hint';
    for(const node of [...searchResults.childNodes])if(!choices.some(c=>c.button===node))node.remove();
    if(prefix)line.textContent=(choices.length?t("Choose a match, or press Search to also look up campsite names."):t("No city or state matches yet. Press Search to also look up campsite names, or enter latitude, longitude."))+(found.sites.length?' '+siteHint(found):found.short?' '+shortHint(found).trim():'');
    else if(!choices.length){line.className='';line.textContent=t("No match. Try a city and state (Albany, NY), choose a state, or enter latitude, longitude. Try a campground name or a nearby city.")+(found.short?' '+shortHint(found).trim():'');}
    else if(found.sites.length>1||unverifiedHint(found)||(found.short&&found.sites.length))line.textContent=siteHint(found);
    else if(found.short)line.textContent=shortHint(found).trim();
    else return;
    searchResults.append(line);
  }
  // Why the matches of a finished search wait for the visitor's choice, or an empty text when nothing needs saying.
  function offerText(found){
    const held=bestChoice(found);
    if(choices.length>1&&!held)return t('Several places match. Choose a result.');
    if(unverifiedHint(found))return t('The state could not be confirmed. Check the result before you open it.');
    if(!held||mayOpen(found,held))return '';
    if(found.short)return shortHint(found).trim();
    const elsewhere=(held.site?.where.state||held.city?.state||held.state)!==found.asked?.state;
    return found.asked&&elsewhere?t('Check the state of this result before you open it.'):'';
  }
  // Finds and shows the matches for a text. Every change of the matches on screen goes through here.
  function present(query,prefix){const found=findMatches(query,prefix);listMatches(found);shown={query,prefix,found};writeHint();return found;}
  // The verification, the name list or the catalogue changed. again: find the matches again, with their count and
  // warning. Right after a reset there is nothing to search yet, so only the claims are taken off.
  function refreshChoices(again){
    const resolve=stateResolver(),toast=document.getElementById('toast');
    if(announced&&toast.textContent===t('Opened {name}',{name:announced.label})){relabel(announced,resolve);toast.textContent=t('Opened {name}',{name:announced.label});}
    if(!shown)return;
    if(again){
      const before=offerText(shown.found),found=present(shown.query,shown.prefix),now=offerText(found);
      // The message that asked for a choice follows the matches. It is never replaced by a second message.
      if(before&&toast.textContent===before){if(now&&choices.length)toast.textContent=now;else toast.classList.remove('show');}
      return;
    }
    choices.forEach(choice=>relabel(choice,resolve));if(shown.found.wanted)shown.found.unverified=!resolve.known;writeHint();
  }
  const shortHint=found=>found.short?t('Short name: only whole-word matches are listed. Type more of the campground name.')+' ':'';
  const siteHint=found=>shortHint(found)+(unverifiedHint(found)?t("State not confirmed for these results. The file that confirms each state could not be checked.")+' ':'')+(found.siteTotal>found.sites.length?t("Showing {shown} of {total} campsite names.",{shown:found.sites.length,total:found.siteTotal})+' ':'')+t("Add a state to narrow campsite names, for example: South Fork Campground, WY. Miles are straight-line to the nearest city of 5,000 or more people.");
  // Suggestions while typing use the city list and listings already on this device. Nothing typed is sent anywhere.
  function suggest(){
    const run=dismissSearch();
    typeTimer=setTimeout(async()=>{
      const query=destination.value.trim();
      if(query.length<2||/^-?\d/.test(query))return;
      searchResults.textContent=t('Loading…');searchResults.hidden=false;
      await Promise.all([placeLoad,ensureSiteStates()]);
      if(run!==searchRun||destination.value.trim()!==query)return;
      const show=()=>{const found=present(query,true);searchResults.hidden=false;return found;};
      const found=show();
      // A name with a state and no city by that name ("south fork campground, wy") is a campsite name search.
      // The national name list then loads without another press, and the matches are listed when it arrives.
      if(!campsiteIndex.length&&found.wanted&&!found.cities.length&&!found.states.length){
        await ensureSiteIndex();
        if(run===searchRun&&destination.value.trim()===query&&campsiteIndex.length)show();
      }
    },140);
  }
  window.KampTrailMapLoader?.searchReady?.();
  destination.addEventListener('input',suggest);
  destination.addEventListener('focus',()=>{
    if(searchResults.hidden&&destination.value.trim())suggest();
  });
  destination.addEventListener('keydown',e=>{if(e.key==='Tab')dismissSearch();});
  // A first-time visitor may already have typed while the map scripts were loading.
  if(document.activeElement===destination&&destination.value.trim())suggest();
  // Arrow keys move between the box and its matches. Enter on a match opens it.
  destination.addEventListener('keydown',e=>{if(e.key==='ArrowDown'&&!searchResults.hidden&&choices.length){e.preventDefault();choices[0].button.focus();}});
  searchResults.addEventListener('keydown',e=>{
    if(!['ArrowDown','ArrowUp'].includes(e.key))return;
    const at=choices.findIndex(c=>c.button===document.activeElement);if(at<0)return;
    e.preventDefault();
    if(e.key==='ArrowUp'&&at===0)destination.focus();else choices[Math.min(choices.length-1,at+(e.key==='ArrowDown'?1:-1))].button.focus();
  });
  document.getElementById('search-form').onsubmit = async e => {
    e.preventDefault();
    const run=dismissSearch();
    const query = destination.value.trim();
    if (!query) return;
    window.KampTrailBeta?.search();
    const coords = query.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (coords) {
      const lat = +coords[1],lng = +coords[2];
      if (Math.abs(lat) > 85 || Math.abs(lng) > 180) return showToast(t("Enter valid latitude, longitude coordinates."), 'error');
      map.setView([lat,lng],11); dropPin(lat,lng,`${lat}, ${lng}`); return;
    }
    if((globalThis.KampTrailNet?globalThis.KampTrailNet.offline():navigator.onLine===false))showToast(t('You are offline. Search can use only names previously saved on this device. Coordinates still work.'));
    await Promise.all([placeLoad,ensureSiteIndex(),ensureSiteStates()]);
    if(run!==searchRun||destination.value.trim()!==query)return;
    let found=present(query,false),unique=bestChoice(found);
    // A campsite's state needs the catalogue check. When its answer is still on the way, wait for it. A city does not.
    if(found.wanted&&!verifiedStates()&&!unique?.city){
      searchResults.textContent=t('Loading…');searchResults.hidden=false;
      await KampTrailData.settleVerification();
      if(run!==searchRun||destination.value.trim()!==query)return;
      found=present(query,false);unique=bestChoice(found);
    }
    const offer=()=>{searchResults.hidden=false;const text=offerText(found);if(text)showToast(text);};
    if(!unique||!mayOpen(found,unique)){offer();return;}
    searchResults.hidden=true;
    let opened=false;
    try{opened=await unique.action(unique,run,()=>mayOpen(found,unique));}catch{if(run===searchRun)showToast(t("The selected location could not load. Please try again."), 'error');return;}
    if(run!==searchRun)return;
    if(opened==='unconfirmed'){found=present(query,false);offer();}
    else if(opened===true){relabel(unique);announced=unique;showToast(t('Opened {name}',{name:unique.label}));}
  };
  document.addEventListener('keydown', e => {
    if(e.key!=='Escape')return;
    if(!searchResults.hidden){
      if(searchResults.contains(document.activeElement))destination.focus({preventScroll:true});
      if(document.activeElement===destination)e.preventDefault();
    }
    dismissSearch();
  });
  document.addEventListener('click', e => {if (!e.target.closest('.search-bar')) dismissSearch();});

  // Initialize controls before requesting data. Slow sources cannot disable tools.
  KampTrailFilters.init(map);
  window.KampTrailRigProfile?.init();
  document.getElementById('rig-profile').onclick=()=>window.KampTrailRigProfile?.open();
  KampTrailTrip.init(map);
  // Historical records have their own view; current fee, access and rig renderers never see them.
  function openHistorical(record,requestedId=record.id){
    const box=document.createElement('section');box.className='kt-historical-listing';box.setAttribute('aria-label',t('Historical listing'));box.style.overflowWrap='anywhere';
    const text=(tag,value)=>{const node=document.createElement(tag);node.textContent=value;box.append(node);return node;};
    const heading=text('h2',record.name);heading.tabIndex=-1;text('strong',t('Historical listing'));
    const close=document.createElement('button');close.type='button';close.className='btn';close.style.display='block';close.style.minHeight='44px';close.style.margin='10px 0';close.textContent=t('Close');close.setAttribute('aria-label',t('Close historical listing'));close.onclick=()=>map.closePopup();box.append(close);
    const current=document.createElement('div');current.className='kt-current-listing';current.setAttribute('role','status');box.append(current);
    text('p',t('Current status is unverified. This dated record is kept for saved stops and shared links and is excluded from current campsite search. It does not establish current access, camping permission, fees or rig suitability.'));
    const reasons={source_absent_latest_feed:'This listing was absent from the latest source feed.',no_longer_in_current_catalogue:'This listing is no longer in the current catalogue.',historical_identity_pending_reconciliation:'This historical listing’s identity still needs reconciliation.'};
    if(record.source_end_date)text('p',t('The source lists this as a temporary place with an end date of {date}.',{date:record.source_end_date}));else text('p',t(record.note==='outside_50_states'?'This place is outside the 50 U.S. states, the area KampTrail covers.':reasons[record.reason]));text('p',t('Original listing ID: {id}',{id:record.id}));if(requestedId!==record.id)text('p',t('Opened saved ID: {id}',{id:requestedId}));
    for(const date of record.source_dates)text('p',t('Source {id} · retrieved: {retrieved} · updated: {updated}',{id:date.source_record_id,retrieved:date.retrieved_at||t('Date unavailable'),updated:date.updated_at||t('Date unavailable')}));
    if(!record.source_dates.length)text('p',t('Source dates unavailable.'));
    text('p',t('Archived in KampTrail: {date}. This is a bookkeeping date, not a visit or source observation.',{date:record.archived_at}));
    for(const source of record.source_urls){const link=document.createElement('a');link.href=source.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent=t('Original source: {id}',{id:source.source_record_id});const p=document.createElement('p');p.append(link);box.append(p);}
    const size=map.getSize();
    KampTrailData.showMap();map.setView([record.lat,record.lng],12,{animate:false});const popup=L.popup({closeButton:false,maxWidth:Math.max(100,Math.min(300,size.x-70)),maxHeight:Math.max(80,Math.min(320,size.y-230)),autoPanPaddingTopLeft:[12,140],autoPanPaddingBottomRight:[12,28]}).setLatLng([record.lat,record.lng]).setContent(box).openOn(map);heading.focus({preventScroll:true});
    // 2.71.0: a reviewed link to the listing that replaced this one. The saved stop keeps this record.
    KampTrailData.currentReplacement(record.id).then(feature=>{
      if(!feature||!popup.isOpen())return;
      const line=document.createElement('p');if(feature.properties.name)line.textContent=t('Listed now as: {name}',{name:feature.properties.name});
      const open=document.createElement('button');open.type='button';open.className='btn';open.style.display='block';open.style.minHeight='44px';open.style.whiteSpace='normal';open.textContent=t('This place now has a current listing');
      open.onclick=()=>KampTrailData.focusCampsite(feature.properties.id);
      const note=document.createElement('p');note.textContent=t('Your saved stop, notes and dates stay on this older record.');
      current.append(line,open,note);popup.update();
    });
  }
  window.KampTrailHistorical={open:openHistorical};
  // Shared links: #site=<id> opens a campsite, #spot=lat,lng opens the spot check.
  async function openSharedLink() {
    const target = KampTrailShare.parse();
    if (!target) return;
    if(target.elevation)KampTrailFilters.setElevationFilters(target.elevation);
    if(target.forecast)KampTrailFilters.setForecastFilters(target.forecast);
    if (target.spot) { KampTrailData.showMap(); map.setView(target.spot, 13);
      if(target.facility)return KampTrailLayers.openFacility(target);
      KampTrailLayers.openSpot(L.latLng(target.spot[0], target.spot[1])); return; }
    const result=await KampTrailData.resolveListing(target.site);
    if(result.kind==='historical'){openHistorical(result.record,target.site);return;}
    if (!KampTrailData.focusCampsite(target.site,{preserveFilters:!!target.elevation||!!target.forecast})) showToast(KampTrailData.getCampsiteById(target.site)?t("That campsite does not match your filters or has unknown or expired evidence. Change filters to view it."):t("That shared campsite could not be found. It may have been removed from the catalogue."), 'error');
  }
  addEventListener('hashchange', () => openSharedLink().catch(error => showToast(error.message,'error')));
  window.KampTrailMapDataReady=KampTrailData.init(map, {maxMarkers:5000,onShowMap:()=>guardMap(),onTripAdd:id=>KampTrailTrip.addStop(id)}).then(() => { renderResults(); return openSharedLink(); }).catch(err => {
    console.error(err);setLoading(false);
    showToast(t("Some campsite listings could not load. Open the campsite list and retry."), 'error');
  });


})();
