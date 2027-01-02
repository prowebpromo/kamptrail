/* Basemaps, public land, RV services, and "check this spot". All public, keyless sources. */
(function () {
  'use strict';
  const t = (key, params) => (typeof window !== 'undefined' ? window.KampTrailI18n : globalThis.KampTrailI18n)?.t(key, params) ?? String(key).replace(/\{([a-zA-Z0-9_]+)\}/g, (token, name) => Object.hasOwn(params || {}, name) ? String(params[name]) : token);
  const STORE = 'kt_layers_v1';
  const st = {map: null, base: null, overlays: {}, services: null, serviceSequence: 0, serviceAbort: null, serviceStatus: null, serviceControls: null, includeRestricted: false, landLegend: null, popupOpenAtDown: false};
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const directions = (lat, lng) => `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lng.toFixed(6)}`;
  function readPrefs() { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } }
  function writePrefs(p) { try { localStorage.setItem(STORE, JSON.stringify(p)); } catch {} }

  function basemaps() {
    let errors = 0;
    const osm = L.tileLayer((window.KampTrailProviders?.tiles?.standard || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'), {maxZoom: 19, attribution: (window.KampTrailProviders?.attribution?.standard || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>')});
    let lastTileNotice=0;osm.on('tileerror',()=>{if(!window.KampTrailNet?.offline() && Date.now()-lastTileNotice>15000){lastTileNotice=Date.now();window.showToast?.(t('Standard map tiles are unavailable. Choose Topo or Satellite in Layers. Saved stops still work.'),'error');}});
    osm.on('tileerror', () => { if (++errors === 3 && !(globalThis.KampTrailNet?globalThis.KampTrailNet.offline():navigator.onLine===false)) window.showToast?.(t("Map imagery is temporarily unavailable. Campsite search, lists, and saved stops still work."), 'error'); });
    return {
      Standard: osm,
      Topo: L.tileLayer((window.KampTrailProviders?.tiles?.topo || 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSTopo/MapServer/tile/{z}/{y}/{x}'), {maxNativeZoom: 16, maxZoom: 19, attribution: (window.KampTrailProviders?.attribution?.topo || 'USGS The National Map')}),
      Satellite: L.tileLayer((window.KampTrailProviders?.tiles?.satellite || 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}'), {maxNativeZoom: 16, maxZoom: 19, attribution: (window.KampTrailProviders?.attribution?.satellite || 'USGS The National Map: orthoimagery')})
    };
  }
  function landLayer() {
    const saved=Number(readPrefs().landOpacity),opacity=Number.isFinite(saved)&&saved>=0.1&&saved<=1?saved:0.55;
    return L.tileLayer(`${KampTrailSpot.SMA_URL}/tile/{z}/{y}/{x}`, {opacity, maxNativeZoom: 16, maxZoom: 19, attribution: 'BLM Surface Management Agency', className: 'kt-land-tiles'});
  }
  function legendControl() {
    const c = L.control({position: matchMedia('(max-width:760px)').matches ? 'topleft' : 'bottomleft'});
    c.onAdd = () => {
      const el = L.DomUtil.create('div', 'kt-land-legend');
      el.setAttribute('role', 'note');
      el.innerHTML = `<strong>${t("Public land")}</strong><span><i style="background:#fee679"></i>BLM</span><span><i style="background:#ccebc5"></i>${t("Forest Service")}</span><span><i style="background:#cabddc"></i>${t("National Park")}</span><small>${t("Tap the map to check who manages a spot.")}</small>`;
      const label=document.createElement('label');label.textContent=t("Public land opacity");
      const slider=document.createElement('input');slider.type='range';slider.name='land-opacity';slider.min='10';slider.max='100';slider.step='5';slider.value=String(Math.round((st.overlays['Public land (BLM, USFS, NPS)']?.options.opacity||0.55)*100));
      slider.oninput=()=>{const opacity=Number(slider.value)/100;st.overlays['Public land (BLM, USFS, NPS)']?.setOpacity(opacity);const prefs=readPrefs();prefs.landOpacity=opacity;writePrefs(prefs);};label.append(slider);el.append(label);
      L.DomEvent.disableClickPropagation(el);
      closableLegend(el,'land',t("Public land key"));
      return el;
    };
    return c;
  }
  // Map legends can be closed to uncover the map. The choice is remembered on this device.
  // first: put the buttons at the top of tall panels so Hide is reachable without scrolling.
  // el.ktLegendAuto(hidden, warning) reports the panel's own state after each update. hidden applies only while the
  // visitor has made no choice. A warning (a short id such as 'offline') opens the panel even after Hide, without
  // changing the saved choice, which applies again once the warning clears. Hide pressed during a warning puts that
  // warning away until it clears or a different one replaces it.
  function closableLegend(el,key,label,first=false){
    const KEY='kt_legends_hidden_v1';
    const read=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{};}catch(_){return {};}};
    const close=document.createElement('button');close.type='button';close.className='kt-legend-close';close.textContent=t("Hide");close.setAttribute('aria-label',t("Hide {name}",{name:label}));
    const open=document.createElement('button');open.type='button';open.className='kt-legend-open';open.textContent=label;open.setAttribute('aria-label',t("Show {name}",{name:label}));
    let choice=read()[key],autoHidden=false,warning='',dismissed='';
    const render=()=>{
      const preferred=typeof choice==='boolean'?choice:autoHidden,warned=!!warning&&warning!==dismissed,hidden=preferred&&!warned;
      const focused=el.contains(document.activeElement)?document.activeElement:null;
      el.classList.toggle('kt-legend-collapsed',hidden);el.classList.toggle('kt-legend-warning',preferred&&warned);
      // The control that had keyboard focus may have just disappeared; keep focus inside the panel.
      if(focused&&!focused.getClientRects().length)(hidden?open:close).focus({preventScroll:true});
    };
    const choose=hidden=>{choice=hidden;dismissed=hidden?warning:'';const all=read();all[key]=hidden;try{localStorage.setItem(KEY,JSON.stringify(all));}catch(_){}render();(hidden?open:close).focus();};
    close.onclick=()=>choose(true);open.onclick=()=>choose(false);
    if(first)el.prepend(close,open);else el.append(close,open);render();
    el.ktLegendAuto=(hidden,next='')=>{autoHidden=!!hidden;if(next!==warning)dismissed='';warning=next;render();};
    return el;
  }
  if(typeof window!=='undefined')window.KampTrailClosableLegend=closableLegend;

  // Services use the same dated, spatially bounded loader as nearby and routes.
  const TRAILS_LAYER = 'Hiking trails near campground';
  const OHV_LAYER = 'Near OHV use';
  const TRAIL_AREAS_LAYER = 'Trail-first discovery';

  // Keep feature assets out of the normal map bundle and offline install.
  // A failed asset can be retried on the next activation.
  const areaAssets = new Map();
  function loadAreaAsset(file) {
    if (areaAssets.has(file)) return areaAssets.get(file);
    const style = file.endsWith('.css');
    const node = document.createElement(style ? 'link' : 'script');
    const loaded = new Promise((resolve, reject) => {
      node.onload = resolve;
      node.onerror = () => {
        areaAssets.delete(file);
        node.remove();
        reject(new Error('Trail area assets unavailable'));
      };
      if (style) {
        node.rel = 'stylesheet';
        node.href = file + '?v=' + encodeURIComponent('2.76.3');
      } else {
        node.src = file + '?v=' + encodeURIComponent('2.76.3');
      }
      document.head.appendChild(node);
    });
    areaAssets.set(file, loaded);
    return loaded;
  }

  function trailAreaLayer(map) {
    const layer = L.layerGroup();
    let visit = 0;
    let cleanup;
    layer.on('add', async () => {
      const current = ++visit;
      try {
        await Promise.all(['trail-areas.css', 'trail-areas-data.js', 'trail-area-camps.js', 'trail-elevation.js', 'trail-areas.js'].map(loadAreaAsset));
        if (current === visit) cleanup = window.KampTrailTrailAreas.mount(map, layer);
      } catch {
        if (current !== visit) return;
        const notice = L.control({position: 'topright'});
        notice.onAdd = () => {
          const box = L.DomUtil.create('div', 'leaflet-bar leaflet-control-layers');
          box.setAttribute('role', 'alert');
          box.textContent = t('Trail discovery could not load. Turn the layer off and on to retry.');
          return box;
        };
        notice.addTo(map);
        cleanup = () => notice.remove();
      }
    });
    layer.on('remove', () => {
      visit++;
      cleanup?.();
      cleanup = null;
      layer.clearLayers();
    });
    return layer;
  }
  const SERVICE_LAYER = 'Services (7 categories)';
  const SERVICE_ATTRIBUTION='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>';
  function serviceIcon(kind, closed=false) {
    const k = KampTrailServices.categories[kind] || KampTrailServices.categories.dump;
    return L.divIcon({className: 'kt-svc-icon'+(closed?' kt-svc-icon-closed':''), html: `<span style="background:${closed?'#5c5c5c':k.color}">${k.letter}</span>`, iconSize: [24, 24], iconAnchor: [12, 12]});
  }
  function servicePopup(item, manifest) {
    const box=document.createElement('div');box.className='kt-svc-popup';box.dataset.serviceId=item.id;
    const title=document.createElement('h2');title.textContent=item.name||item.categories.map(k=>KampTrailServices.categories[k].label).join(', ');
    const evidence=document.createElement('p');evidence.className='kt-fine';evidence.textContent=KampTrailServices.describeSource(item,manifest);const review=KampTrailServices.reviewElement(item,document);
    const attribution=document.createElement('p');attribution.className='kt-fine';attribution.textContent=t("Derived from OpenStreetMap contributors (ODbL).");
    const actions=document.createElement('div');actions.className='kt-popup-actions';
    const save=document.createElement('button');save.type='button';save.textContent=t("Save service stop");save.onclick=()=>window.KampTrailTrip?.addStop(item.id,KampTrailServices.feature(item,manifest));
    const [lng,lat]=item.coordinates;
    for(const [label,url] of [[t("Directions"),directions(lat,lng)],[t("View on OSM"),`https://www.openstreetmap.org/${item.osm_type}/${item.osm_id}`],[t("ODbL source"),'https://www.openstreetmap.org/copyright']]){const a=document.createElement('a');a.href=url;a.textContent=label;a.target='_blank';a.rel='noopener noreferrer';actions.append(a);}
    const permission=document.createElement('button');permission.type='button';permission.textContent=t("Overnight permission");permission.onclick=()=>window.KampTrailPermissions?.open({kind:'service',id:item.id,name:item.name,coordinates:item.coordinates});
    actions.prepend(save,permission);box.append(title,...(review?[review]:[]),evidence,attribution,actions);return box;
  }
  function serviceControl() {
    const control=L.control({position:'topright'});
    control.onAdd=()=>{
      const box=L.DomUtil.create('div','kt-services-control');box.hidden=true;st.serviceControls=box;
      const fields=document.createElement('fieldset'),legend=document.createElement('legend');legend.textContent=t("Service categories");fields.append(legend);
      for(const [key,meta] of Object.entries(KampTrailServices.categories)){
        const label=document.createElement('label'),input=document.createElement('input');input.type='checkbox';input.name='service-category';input.value=key;input.checked=KampTrailServices.getCategories().includes(key);
        input.onchange=()=>KampTrailServices.setCategories([...fields.querySelectorAll('input:checked')].map(n=>n.value));label.append(input,meta.label);fields.append(label);
      }
      const actions=document.createElement('div');actions.className='kt-services-actions';
      for(const [label,values] of [[t("All"),Object.keys(KampTrailServices.categories)],[t("Clear"),[]]]){const button=document.createElement('button');button.type='button';button.textContent=label;button.setAttribute('aria-label',t('{label} service categories',{label}));button.onclick=()=>KampTrailServices.setCategories(values);actions.append(button);}
      const restricted=document.createElement('label'),check=document.createElement('input');check.type='checkbox';check.name='include-restricted';check.onchange=()=>{st.includeRestricted=check.checked;loadServices();};restricted.append(check,t("Include no/private access (restricted)"));
      const status=document.createElement('p');status.className='kt-services-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');st.serviceStatus=status;
      const retry=document.createElement('button');retry.type='button';retry.textContent=t("Retry service areas");retry.onclick=()=>loadServices(true);
      const attribution=document.createElement('p');attribution.className='kt-fine';attribution.textContent=t("Service locations derived from OpenStreetMap contributors (ODbL).");
      box.append(fields,actions,restricted,status,attribution,retry);
      window.dispatchEvent(new CustomEvent('kamptrail:dumpcontrol',{detail:box}));
      closableLegend(box,'services',t("Service categories"),true);L.DomEvent.disableClickPropagation(box);L.DomEvent.disableScrollPropagation(box);
      window.addEventListener('kamptrail:servicescategories',()=>{for(const input of fields.querySelectorAll('input'))input.checked=KampTrailServices.getCategories().includes(input.value);loadServices();});
      return box;
    };return control;
  }
  async function loadServices(force=false) {
    const sequence=++st.serviceSequence;st.serviceAbort?.abort();st.serviceAbort=new AbortController();
    if(!st.map||!st.services)return;
    const enabled=st.map.hasLayer(st.services);if(st.serviceControls)st.serviceControls.hidden=!enabled;
    st.services.clearLayers();
    // Zoom, offline and error messages open a hidden panel; ordinary results leave the visitor's choice alone.
    const warn=id=>st.serviceControls?.ktLegendAuto?.(false,id);
    if(!enabled){warn('');return;}
    if(st.map.getZoom()<10){warn('zoom');st.serviceStatus.textContent=t('Zoom to level 10 or closer to load services. Coverage depends on imported sources; missing areas are unknown.');return;}
    const b=st.map.getBounds();st.serviceStatus.textContent=t('Loading dated service areas…');
    try{
      const result=await KampTrailServices.loadBounds({south:Math.max(-90,b.getSouth()),west:b.getWest(),north:Math.min(90,b.getNorth()),east:b.getEast()},{categories:KampTrailServices.getCategories(),includeRestricted:st.includeRestricted,signal:st.serviceAbort.signal,force,onProgress:p=>{if(sequence===st.serviceSequence)st.serviceStatus.textContent=t("Loading service areas {0}/{1}…", {"0":(p.loaded),"1":(p.total)});}});
      if(sequence!==st.serviceSequence)return;
      const selected=KampTrailServices.getCategories();
      const markers=result.items.map(item=>{const kind=item.categories.find(k=>selected.includes(k));const closed=kind==='dump'&&KampTrailServices.dumpClosed(item),name=item.name||KampTrailServices.categories[kind].label;const marker=L.marker([item.coordinates[1],item.coordinates[0]],{icon:serviceIcon(kind,closed),title:closed?`${name}: ${KampTrailServices.reviewStatus(item)}`:name,keyboard:true});marker.ktServiceId=item.id;const size=st.map.getSize();marker.bindPopup(()=>servicePopup(item,result.manifest),{maxWidth:Math.max(180,Math.min(300,size.x-70)),maxHeight:Math.max(160,size.y-120),autoPanPaddingTopLeft:[12,80],autoPanPaddingBottomRight:[12,28]});return marker;});
      st.services.addLayers?st.services.addLayers(markers):markers.forEach(marker=>st.services.addLayer(marker));
      st.serviceStatus.textContent=result.message;warn(result.offline?'offline':'');
      return result;
    }catch(error){if(sequence===st.serviceSequence&&error.name!=='AbortError'){st.serviceStatus.textContent=t("Service coverage unavailable. Missing areas are unknown. Reconnect and retry.");warn('error');}}
  }

  // ---- Check this spot ----
  async function openFacility({spot,facility}) {
    const [lat,lng]=spot, water=facility.startsWith('w:');
    const size=st.map.getSize(),message=document.createElement('p');
    message.textContent=t("Loading facility details…");
    const popup=L.popup({maxWidth:Math.max(180,Math.min(300,size.x-70)),maxHeight:Math.max(140,size.y-150),
      autoPanPaddingTopLeft:[12,80],autoPanPaddingBottomRight:[12,28]}).setLatLng(spot).setContent(message).openOn(st.map);
    let box;
    try {
      if(facility.startsWith('rest:')){
        box=await st.overlays['Official rest areas'].directoryPopup(facility.slice(5),lat,lng);
      }else{
        const category=water?'water':'dump',delta=0.00001;
        const result=await KampTrailServices.loadBounds({south:lat-delta,north:lat+delta,west:lng-delta,east:lng+delta},
          {categories:[category],includeRestricted:true});
        const item=result.items.find(x=>x.id===facility.slice(2) && x.categories.includes(category) &&
          +x.coordinates[1].toFixed(5)===lat && +x.coordinates[0].toFixed(5)===lng);
        if(item){
          box=servicePopup(item,result.manifest);
          if(!water && !item.review){
            const note=document.createElement('p');
            note.textContent=t("No confirmed dump access. Check with the operator.");
            box.querySelector('h2').after(note);
          }
        }
      }
    } catch { /* A missing catalogue must never resolve to a different facility. */ }
    if(!popup.isOpen())return;
    if(!box){
      message.textContent=t("Facility details unavailable. Check the source before traveling.")+(water?' '+t("Water quality and access are unverified. Check with the operator before drinking or cooking."):'');
      popup.update();return;
    }
    const share=document.createElement('button');share.type='button';share.textContent=t("Share");
    share.onclick=()=>window.KampTrailShare.share({spot,facility},box.querySelector('h2').textContent);
    box.querySelector('.kt-popup-actions').append(share);
    popup.setContent(box);
  }

  function openSpot(latlng) {
    const lat = latlng.lat, lng = ((latlng.lng + 540) % 360) - 180;
    const box = document.createElement('div');
    box.className = 'kt-spot-popup';
    const h = document.createElement('h3'); h.textContent = t("This spot");
    const gps = document.createElement('div'); gps.className = 'kt-muted'; gps.textContent = `GPS ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
    const land = document.createElement('div'); land.className = 'kt-spot-land';
    const wx = document.createElement('div'); wx.className = 'kt-spot-wx';
    const actions = document.createElement('div'); actions.className = 'kt-popup-actions';
    const btn = (text, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.onclick = fn; return b; };
    // Disable rather than remove: removing the clicked node makes Leaflet treat the click as a map click and close the popup.
    const wxBtn = btn(t("Forecast + elevation"), () => { wxBtn.disabled = true; KampTrailSpot.renderForecast(wx, lat, lng); });
    const save = btn(t("Save stop"), () => {
      window.KampTrailTrip?.addStop(`spot:${lat.toFixed(5)},${lng.toFixed(5)}`, {type: 'Feature', geometry: {type: 'Point', coordinates: [lng, lat]}, properties: {id: `spot:${lat.toFixed(5)},${lng.toFixed(5)}`, name: t("Spot {0}, {1}", {"0":(lat.toFixed(4)),"1":(lng.toFixed(4))}), type: 'spot', fee_status: 'unknown', amenities: [], rig_friendly: []}});
    });
    const alerts = btn(t("Weather alerts"), () => KampTrailEnvironment.openAlerts(lat, lng));
    const context = btn(t("Fire and smoke nearby"), () => KampTrailEnvironment.showNear(lat, lng));
    const share = btn(t("Share"), () => window.KampTrailShare?.share({spot: [lat, lng]}, t("This spot")));
    const dir = document.createElement('a'); dir.href = directions(lat, lng); dir.target = '_blank'; dir.rel = 'noopener noreferrer'; dir.textContent = t("Directions");
    const permission=btn(t("Overnight permission"),()=>window.KampTrailPermissions?.open({kind:'spot',id:`spot:${lat.toFixed(5)},${lng.toFixed(5)}`,name:t("This spot"),coordinates:[lng,lat]}));
    const care = btn(t('Camping care'), () => KampTrailSpot.openCampingCare());
    actions.append(wxBtn, alerts, context, permission, care, save, share, dir);
    const suggest = document.createElement('p'); suggest.className = 'kt-fine';
    const sug = btn(t("Suggest a campsite here"), () => window.KampTrailContrib ? KampTrailContrib.open({kind: 'new_place', lat, lng}) : window.KampTrailShare && window.open(KampTrailShare.issueUrl('new', {lat, lng}), '_blank', 'noopener'));
    sug.className = 'kt-linkbtn';
    suggest.append(sug, t(" No account needed."));
    box.append(h, gps, land, wx, actions, suggest);
    L.popup({maxWidth: 320, className: 'kt-spot'}).setLatLng([lat, latlng.lng]).setContent(box).openOn(st.map);
    KampTrailSpot.renderLand(land, lat, lng);
  }

  function init(map) {
    st.map = map;
    const prefs = readPrefs();
    const bases = basemaps();
    st.bases = bases;
    st.base = bases[prefs.base] ? prefs.base : 'Standard';
    const land = landLayer();
    // Standard, Satellite and land tiles are online-only. Keep saved USGS Topo
    // areas available through the worker even when the device is disconnected.
    const offline = () => navigator.onLine === false || window.KampTrailNet?.offline();
    const onlineLayers = [bases.Standard, bases.Satellite, land];
    for (const layer of onlineLayers) {
      const url = layer.getTileUrl;
      layer.getTileUrl = function(coords) {
        return offline() ? L.Util.emptyImageUrl : url.call(this, coords);
      };
    }
    const reconnect = () => {
      if (!offline()) for (const layer of onlineLayers) if (map.hasLayer(layer)) layer.redraw();
    };
    window.addEventListener('online', reconnect);
    window.addEventListener('kamptrail:connectivity', reconnect);
    bases[st.base].addTo(map);
    const roads = KampTrailMVUM.init(map);
    const environment = KampTrailEnvironment.init(map);
    const fireWeather = window.KampTrailFireWeather?.init(map);
    const restAreas = window.KampTrailRestAreas?.init(map);
    const clearances = window.KampTrailClearances?.init(map);
    const trails = window.KampTrailTrails?.init(map);
    const ohv = window.KampTrailOHV?.init(map);
    const areas = trailAreaLayer(map);
    st.services = L.markerClusterGroup ? L.markerClusterGroup({maxClusterRadius: 40, showCoverageOnHover: false, chunkedLoading: false, iconCreateFunction: c => L.divIcon({className: 'kt-svc-cluster', html: `<span>${c.getChildCount()}</span>`, iconSize: [28, 28]})}) : L.layerGroup();
    st.overlays = {'Public land (BLM, USFS, NPS)': land, [SERVICE_LAYER]: st.services, ...(restAreas?{'Official rest areas':restAreas}:{}), ...(clearances?{'Clearance candidates (OpenStreetMap)':clearances}:{}), 'USFS motor vehicle roads': roads, ...(trails?{[TRAILS_LAYER]:trails}:{}), ...(ohv?{[OHV_LAYER]:ohv}:{}), [TRAIL_AREAS_LAYER]:areas, ...environment, ...fireWeather};
    st.landLegend = legendControl();
    serviceControl().addTo(map);
    // Any redraw of the clustered layer can close a popup: clustering unfolds, and a lone marker can join a new cluster.
    // So while a station is being read and is still in view, a pan waits. The layer catches up when the popup closes.
    let serviceTimer,servicesWaiting=false;
    const readingService=()=>{const popup=map._popup;if(!popup?.isOpen?.()||map.getZoom()<10||!map.hasLayer(st.services))return false;const marker=st.services.getLayers().find(m=>m.getPopup?.()===popup);return !!marker&&map.getBounds().contains(marker.getLatLng());};
    const servicesMoved=()=>{clearTimeout(serviceTimer);if(readingService()){servicesWaiting=true;return;}servicesWaiting=false;st.serviceAbort?.abort();++st.serviceSequence;serviceTimer=setTimeout(()=>{if(readingService())servicesWaiting=true;else loadServices();},180);};
    map.on('moveend',servicesMoved);
    // Leaflet still reports a popup as open while it is closing, so look again just after.
    map.on('popupclose',()=>setTimeout(()=>{if(servicesWaiting)servicesMoved();},0));
    // Losing or regaining the connection changes what the panel must say. An open popup is left alone until it closes.
    let connectionTimer,reconnected=false;
    const refreshServices=()=>{
      if(!map.hasLayer(st.services))return;
      if(map._popup?.isOpen?.()){map.once('popupclose',()=>setTimeout(refreshServices,0));return;}
      loadServices(reconnected);
    };
    const connectionChanged=()=>{clearTimeout(connectionTimer);connectionTimer=setTimeout(()=>{reconnected=!offline();refreshServices();},0);};
    for(const name of ['offline','online','kamptrail:connectivity'])window.addEventListener(name,connectionChanged);
    const control = L.control.layers(Object.fromEntries(Object.entries(bases).map(([name,layer])=>[t(name),layer])), Object.fromEntries(Object.entries(st.overlays).map(([name,layer])=>[t(name),layer])), {position: 'topright', collapsed: true}).addTo(map);
    const container = control.getContainer();
    // Closing a popup can send a compatibility mouseover to the control beneath
    // the finger. Touch-only screens open the picker with its own tap target.
    if (matchMedia('(hover: none)').matches) L.DomEvent.off(container, 'mouseenter mouseleave');
    window.KampTrailCoverage?.init(map, control);
    // Visual and keyboard order agree; hiding later panels never moves this picker.
    const corner = container.parentNode;
    if (corner && corner.firstChild !== container) corner.insertBefore(container, corner.firstChild);
    container.setAttribute('aria-label', t("Map layers"));
    const toggle = container.querySelector('.leaflet-control-layers-toggle');
    if (toggle) {
      toggle.setAttribute('aria-label', t("Map layers"));
      toggle.title = t("Map layers");
      toggle.setAttribute('role', 'button');
      const expanded = () => container.classList.contains('leaflet-control-layers-expanded');
      const announceState = () => toggle.setAttribute('aria-expanded', String(expanded()));
      announceState();
      new MutationObserver(announceState).observe(container, {attributes: true, attributeFilter: ['class']});
      container.addEventListener('keydown', event => {
        if (event.key !== 'Escape' || !expanded()) return;
        event.preventDefault();
        event.stopPropagation();
        control.collapse();
        toggle.focus({preventScroll: true});
      });
    }
    map.on('baselayerchange', e => { st.base = Object.keys(bases).find(name=>bases[name]===e.layer) || st.base; const p = readPrefs(); p.base = st.base; writePrefs(p); });
    map.on('overlayadd overlayremove', e => {
      const on = e.type === 'overlayadd';
      if (!st.overnight && e.layer !== trails && e.layer !== ohv && e.layer !== areas) {
        const p = readPrefs(); p.overlays = p.overlays || {}; p.overlays[Object.keys(st.overlays).find(name=>st.overlays[name]===e.layer) || e.name] = on; writePrefs(p);
      }
      if (e.layer === land) { on ? st.landLegend.addTo(map) : st.landLegend.remove(); }
      if (e.layer === st.services) {
        if(on)map.attributionControl?.addAttribution(SERVICE_ATTRIBUTION);else map.attributionControl?.removeAttribution(SERVICE_ATTRIBUTION);
        loadServices();
      }
    });
    if(prefs.overlays?.['RV services (dump, water, propane)']&&prefs.overlays[SERVICE_LAYER]===undefined)prefs.overlays[SERVICE_LAYER]=true;
    Object.entries(prefs.overlays || {}).forEach(([name, on]) => { if (on && name !== TRAILS_LAYER && name !== OHV_LAYER && name !== TRAIL_AREAS_LAYER && st.overlays[name]) st.overlays[name].addTo(map); });
    // Spot check: long-press or right-click anywhere. Single tap also works while public land is shown.
    map.on('mousedown touchstart', () => { st.popupOpenAtDown = !!map._popup && map.hasLayer(map._popup); });
    map.on('contextmenu', e => openSpot(e.latlng));
    map.on('click', e => {
      if (!map.hasLayer(land) || st.popupOpenAtDown) return;
      if (e.originalEvent && e.originalEvent.target && e.originalEvent.target.closest && e.originalEvent.target.closest('.leaflet-marker-icon,.leaflet-popup,.leaflet-control')) return;
      openSpot(e.latlng);
    });
  }
  // Suspend optional overlays while the dedicated mode owns the displayed pins.
  // Restore the visitor's layers without rewriting their device preferences.
  function pauseOverlays(on) {
    if (on && !st.overnight) {
      st.overnight = Object.values(st.overlays).filter(layer => st.map.hasLayer(layer));
      for (const layer of st.overnight) st.map.removeLayer(layer);
    } else if (!on && st.overnight) {
      for (const layer of st.overnight) st.map.addLayer(layer);
      st.overnight = null;
    }
  }
  window.KampTrailLayers = {closableLegend, getBase: () => st.base, setBase: name => { const next = st.bases?.[name]; if (!st.map || !next || st.base === name) return st.base === name; for (const layer of Object.values(st.bases)) if (layer !== next && st.map.hasLayer(layer)) st.map.removeLayer(layer); next.addTo(st.map); st.map.fire('baselayerchange', {layer: next, name}); return true; }, pauseOverlays, overnightRestRecords: force => st.overlays['Official rest areas'].loadOvernightRecords(force), version: '2.76.3', init, openSpot, openFacility, loadServices, showRestAreas:()=>{const l=st.overlays['Official rest areas'];if(st.map&&l&&!st.map.hasLayer(l))l.addTo(st.map);}, showServices:()=>{if(st.map&&!st.map.hasLayer(st.services))st.services.addTo(st.map);return loadServices();}, serviceIds:()=>st.services?.getLayers().map(m=>m.ktServiceId)||[], showLand: () => { const l = st.overlays['Public land (BLM, USFS, NPS)']; if (st.map && l && !st.map.hasLayer(l)) l.addTo(st.map); }, isOn: name => !!(st.map && st.overlays[name] && st.map.hasLayer(st.overlays[name])), getBase: () => st.base};
})();
