/* Road geometry and along-route discovery. Distances from a route are not driving detours. */
(function(global){
  'use strict';
  const t = (key, params) => (typeof window !== 'undefined' ? window.KampTrailI18n : globalThis.KampTrailI18n)?.t(key, params) ?? String(key).replace(/\{([a-zA-Z0-9_]+)\}/g, (token, name) => Object.hasOwn(params || {}, name) ? String(params[name]) : token);
  const uiLabel = (kind,value) => (typeof window !== 'undefined' ? window.KampTrailI18n : globalThis.KampTrailI18n)?.label(kind,value) ?? value;
  const MI=1609.344,EARTH=3958.7613,MAX_STOPS=25,CELL=.5,PAGE=40;
  const st={dialog:null,view:0,previousFocus:null};
  const rad=v=>v*Math.PI/180;
  function miles(a,b){const dlat=rad(b[1]-a[1]),dlon=rad(b[0]-a[0]),h=Math.sin(dlat/2)**2+Math.cos(rad(a[1]))*Math.cos(rad(b[1]))*Math.sin(dlon/2)**2;return EARTH*2*Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h)));}
  function segmentDistance(p,a,b){
    const wrap=x=>((x+540)%360)-180,c=Math.cos(rad(p[1])),ax=rad(wrap(a[0]-p[0]))*EARTH*c,ay=rad(a[1]-p[1])*EARTH,bx=ax+rad(wrap(b[0]-a[0]))*EARTH*c,by=rad(b[1]-p[1])*EARTH;
    const dx=bx-ax,dy=by-ay,t=dx*dx+dy*dy?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/(dx*dx+dy*dy))):0;
    return{distance:Math.hypot(ax+t*dx,ay+t*dy),t};
  }
  function simplify(points,tolerance=.025){
    if(points.length<3)return points;const keep=new Set([0,points.length-1]),stack=[[0,points.length-1]];
    while(stack.length){const[a,b]=stack.pop();let max=tolerance,split=-1;for(let i=a+1;i<b;i++){const d=segmentDistance(points[i],points[a],points[b]).distance;if(d>max){max=d;split=i;}}if(split>=0){keep.add(split);stack.push([a,split],[split,b]);}}
    return [...keep].sort((a,b)=>a-b).map(i=>points[i]);
  }
  function validRoute(r){return r&&Number.isFinite(Date.parse(r.calculated_at))&&Number.isFinite(r.distance)&&r.distance>=0&&Number.isFinite(r.duration)&&r.duration>=0&&r.geometry?.type==='LineString'&&Array.isArray(r.geometry.coordinates)&&r.geometry.coordinates.length>=2&&r.geometry.coordinates.length<=150000&&r.geometry.coordinates.every(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<=180&&Math.abs(p[1])<=90)&&Array.isArray(r.legs)&&r.legs.length>=1&&r.legs.every(l=>Number.isFinite(l.distance)&&l.distance>=0&&Number.isFinite(l.duration)&&l.duration>=0)&&Array.isArray(r.leg_ends)&&r.leg_ends.length===r.legs.length&&r.leg_ends.every((n,i)=>Number.isInteger(n)&&n>=(i?r.leg_ends[i-1]:0)&&n<r.geometry.coordinates.length)&&r.leg_ends.at(-1)===r.geometry.coordinates.length-1;}
  function corridor(route,radius){
    const grid=new Map(),segments=[];let start=0,progress=0;
    route.leg_ends.forEach((end,leg)=>{const line=simplify(route.geometry.coordinates.slice(start,end+1));start=end;for(let i=1;i<line.length;i++){
      const a=line[i-1],b=line[i],length=miles(a,b),index=segments.length;segments.push({a,b,leg,progress,length});progress+=length;
      const dy=(radius+.03)/69,dx=dy/Math.max(.07,Math.cos(rad(Math.max(Math.abs(a[1]),Math.abs(b[1])))));
      const endLng=a[0]+((b[0]-a[0]+540)%360)-180;const west=Math.floor((Math.min(a[0],endLng)-dx)/CELL),east=Math.floor((Math.max(a[0],endLng)+dx)/CELL),south=Math.floor((Math.min(a[1],b[1])-dy)/CELL),north=Math.floor((Math.max(a[1],b[1])+dy)/CELL);
      for(let x=west;x<=east;x++)for(let y=south;y<=north;y++){const key=(((x+360)%720+720)%720-360)+','+y;if(!grid.has(key))grid.set(key,[]);grid.get(key).push(index);}
    }});
    return p=>{const ids=grid.get(Math.floor(p[0]/CELL)+','+Math.floor(p[1]/CELL))||[];let best=null;for(const id of ids){const s=segments[id],d=segmentDistance(p,s.a,s.b);if(d.distance<=radius&&(!best||d.distance<best.distance))best={distance:d.distance,leg:s.leg,progress:s.progress+s.length*d.t};}return best;};
  }
  // 2.61.0: an index row names the facility whose site evidence it uses. The evidence is attached from the one
  // loaded ridb-sites.json, the same table the map listings use. Without that table the row is "unavailable".
  function indexFeature(row,table){if(!table||typeof table!=='object'||Array.isArray(table))table=global.KampTrailData?.getSiteDetails?.();const feature=indexRow(row),m=row.m||{};
    if(typeof m.c==='string'&&m.c){if(table&&table[m.c]&&global.DataQuality){const p=feature.properties,keep={fee_status:p.fee_status};p.facility_id=m.c;global.DataQuality.attachSiteDetails(feature,table);Object.assign(p,keep);if(m.k&&feature.properties.site_classes)feature.properties.site_evidence_gen=m.k;}
      if(!feature.properties.site_classes)feature.properties.site_evidence_legacy=true;}
    return feature;}
  function indexRow(row){const m=row.m||{};return{type:'Feature',geometry:{type:'Point',coordinates:[row.lng,row.lat]},properties:{forecastStates:Array.isArray(row.states)?row.states:[],elevation:m.e||null,id:row.id,legacy_ids:Array.isArray(row.legacy_ids)?row.legacy_ids:[],name:row.name,fee_status:m.f||'unknown',type:m.t||'unknown',amenities:Array.isArray(m.a)?m.a:[],amenity_filter:{g:Array.isArray(m.a)?m.a:[],s:Array.isArray(m.s)?m.s:[]},rig_friendly:Array.isArray(m.r)?m.r:[],road_difficulty:m.d||null,open_status:typeof m.o==='string'?m.o.trim().toLowerCase():null,rating:Number.isFinite(m.q)?m.q:null,...(Array.isArray(m.g)&&m.g.length&&!m.c?{site_evidence_legacy:true}:{}),access_kinds:Array.isArray(m.x)?m.x:[],...(typeof m.h==='string'?{group_camp:{kind:m.h,public_access:'unconfirmed'}}:{}),...(m.b===1?{scenic_road:true}:{})}};}
  function find(sites,route,radius,filters={},exclude=[],table=global.KampTrailData?.getSiteDetails?.()){const near=corridor(route,radius),skip=new Set(exclude),out=[];
    if(skip.size&&global.DataQuality?.reviewedPin){
      const saved=new Set(sites.filter(row=>skip.has(row.id)).map(row=>DataQuality.reviewedPin(row)).filter(pin=>pin?.together));
      if(saved.size)for(const row of sites)if(saved.has(DataQuality.reviewedPin(row)))skip.add(row.id);
    }
    for(const row of sites){if(skip.has(row.id)||!Number.isFinite(row.lng)||!Number.isFinite(row.lat))continue;const hit=near([row.lng,row.lat]);if(!hit)continue;const feature=indexFeature(row,table);out.push({row,feature,...hit});}const accepted=global.DataQuality?new Set(DataQuality.applyFilters(out.map(x=>x.feature),filters)):null;return out.filter(x=>!accepted||accepted.has(x.feature)).sort((a,b)=>a.leg-b.leg||a.progress-b.progress||a.distance-b.distance||a.row.name.localeCompare(b.row.name));}
  const cacheName=()=>`kamptrail:${new URL('./',location.href).href}:routes-v1:${provider().id}`;
  const key=points=>points.map(p=>p.map(v=>+v.toFixed(5)).join(',')).join(';');
  const cacheURL=points=>new URL('__saved_road_route__?points='+encodeURIComponent(key(points)),new URL('./',location.href)).href;
  async function cached(points){try{const c=await caches.open(cacheName()),r=await c.match(cacheURL(points));if(r){const d=await r.json();if(validRoute(d)&&Number.isFinite(Date.parse(d.calculated_at)))return d;}}catch{}return null;}
  async function remember(points,route){try{const c=await caches.open(cacheName());await c.put(cacheURL(points),new Response(JSON.stringify(route),{headers:{'Content-Type':'application/json'}}));const keys=await c.keys();for(const k of keys.slice(0,Math.max(0,keys.length-8)))await c.delete(k);}catch{/* Storage failure never turns a successful route into a failed calculation. */}}
  // A request the caller no longer wants. Callers pass `valid`, a check that the trip this route was asked for
  // still stands. It is read after the saved-route lookup, which can take time: before a saved route is returned,
  // before anything is sent to the router, and before a late answer is saved. A stale request sends nothing.
  const invalidated=()=>Object.assign(new Error(t("Your stops changed. Calculate the new route first.")),{name:'RouteInvalidated',invalidated:true});
  // 2.62.0: the routing provider in use. Part of every cache key, so a provider change starts fresh.
  const provider=()=>{const p=global.KampTrailProviders?.routing_provider;return{id:typeof p?.id==='string'&&p.id?p.id:'fossgis-osrm-car',name:p?.name||'FOSSGIS OSRM car routing',profile:p?.profile||'passenger car',
    attribution:p?.attribution||'Routing © OpenStreetMap contributors, FOSSGIS routing server',fix_map:p?.fix_map||'https://www.openstreetmap.org/fixthemap'};};
  const notRouted=blocked=>Object.assign(new Error(t("{name} is not routed: {why}",{name:blocked.name||blocked.id||t("A place"),why:whyNot(blocked)})),{name:'NotRoutable',blocked});
  function whyNot(d){return d.reason==='gunnison_access'?global.KampTrailGunnison.catalog.warning:d.reason==='moab_access'?global.KampTrailMoab.catalog.warning:d.reason==='zion_access'?global.KampTrailZion.catalog.warning:d.state==='disputed'?t("its location is under review."):d.state==='map_point'?t("it is not reached by car."):t("checking which places can be routed. Try again in a moment.");}
  async function calculate(points,{refresh=false,valid=null,places=null}={}){
    // Every place on the route is checked before anything is read from the cache or sent: origin, stops, end.
    const current=()=>typeof valid!=='function'||valid()===true;
    if(Array.isArray(places)){
      // 2.66.3 (WO-08 M1): points and places are one snapshot. A place list that does not match the points
      // sends nothing, and a trip that changed while the ledger loaded is not checked or routed.
      if(places.length!==points?.length||places.some((f,i)=>!Array.isArray(points[i])||f?.geometry?.coordinates?.[0]!==points[i][0]||f?.geometry?.coordinates?.[1]!==points[i][1]))throw invalidated();
      if(!global.DataQuality?.destinationGeneration?.()){await global.KampTrailData?.ensureDestinations?.();if(!current())throw invalidated();}
      for(const f of places){const d=global.DataQuality.destination(f?.properties,f?.geometry?.coordinates);if(!d.routable)throw notRouted({...d,id:f?.properties?.id,name:f?.properties?.name});}
    }
    if(location.hostname==='prowebpromo.github.io')throw new Error(t("Road routing runs at kamptrail.com. Export your saved stops as GPX here, then import them at the current address."));
    if(!Array.isArray(points)||points.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)||Math.abs(p[0])>180||Math.abs(p[1])>85)||points.length<2||points.length>26||new Set(points.map(p=>p.join(','))).size<2)throw new Error(t("Choose at least two different locations, with at most 25 saved stops."));
    const saved=await cached(points),age=saved?Date.now()-Date.parse(saved.calculated_at):Infinity;
    if(!current())throw invalidated();
    if(saved&&((globalThis.KampTrailNet?globalThis.KampTrailNet.offline():navigator.onLine===false)||(!refresh&&age<86400000)))return{...saved,from_cache:true,offline:(globalThis.KampTrailNet?globalThis.KampTrailNet.offline():navigator.onLine===false)};
    if((globalThis.KampTrailNet?globalThis.KampTrailNet.offline():navigator.onLine===false))throw new Error(t("This road route has not been saved on this device. Reconnect to calculate it."));
    await paced();if(!current())throw invalidated();
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
    try{const r=await fetch('api/route.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({points}),signal:controller.signal}),d=await r.json().catch(()=>({}));if(!r.ok)throw new Error((d.message?t(d.message):null)||t("Road routing is unavailable. Try again later."));if(!current())throw invalidated();if(!validRoute(d.route))throw new Error(t("The routing service returned incomplete road geometry."));await remember(points,d.route);return d.route;}catch(e){if(e?.invalidated||!current())throw invalidated();if(saved)return{...saved,from_cache:true,source_unavailable:true};if(e.name==='AbortError')throw new Error(t("Road routing timed out. Try again or use external directions."));throw e;}finally{clearTimeout(timer);}
  }
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  function button(text,fn){const b=el('button',text,'btn');b.type='button';b.onclick=fn;return b;}
  function shell(){if(!st.dialog){const d=el('dialog');d.id='kt-route-discovery';d.setAttribute('aria-labelledby','kt-route-discovery-title');const h=el('div',null,'kt-report-head'),title=el('h2',t("Campsites along your route"));title.id='kt-route-discovery-title';h.append(title,button(t("Close"),()=>d.close()));d.append(h,el('div',null,'kt-route-discovery-body'));d.addEventListener('close',()=>{st.view++;st.previousFocus?.focus?.();});document.body.append(d);st.dialog=d;}st.view++;const body=st.dialog.querySelector('.kt-route-discovery-body');body.replaceChildren();if(!st.dialog.open)st.dialog.showModal();return body;}
  const fee=p=>({free:t("Reported free"),conditional:t("Free with conditions"),paid:t("Paid; amount in listing"),unknown:t("Fee unknown")}[p.fee_status]||t("Fee unknown"));
  const time=s=>{const m=Math.round(s/60),h=Math.floor(m/60);return h?t("{0} hr {1} min", {"0":(h),"1":(m%60)}):`${m} min`;};
  function activeFilters(f){return(f.cost&&f.cost!=='all')||(f.type&&f.type!=='all')||(f.rigSize&&f.rigSize!=='all')||f.rigLength>0||f.amenities?.length||f.hookups?.length||f.minRating>0||(f.roadDifficulty&&f.roadDifficulty!=='all')||global.KampTrailDiscovery?.active(f)||global.DataQuality?.elevationRange(f).active||global.KampTrailForecast?.active(f);}
  function filtersLabel(f){return[global.KampTrailForecast?.active(f)?t("Published forecast samples, next {0} h: {1} to {2} °{3} (inclusive)", {"0":(f.forecastHours||24),"1":(f.forecastMinC==null?t("any minimum"):global.KampTrailForecast.fromC(f.forecastMinC,f.forecastUnit)),"2":(f.forecastMaxC==null?t("any maximum"):global.KampTrailForecast.fromC(f.forecastMaxC,f.forecastUnit)),"3":(f.forecastUnit==='C'?'C':'F')}):null,DataQuality.elevationRange(f).active?t("Elevation {0} to {1} {2} (inclusive)", {"0":(f.elevationMin===null||f.elevationMin===undefined?t("any minimum"):DataQuality.elevationFromMetres(f.elevationMin,f.elevationUnit||'ft')),"1":(f.elevationMax===null||f.elevationMax===undefined?t("any maximum"):DataQuality.elevationFromMetres(f.elevationMax,f.elevationUnit||'ft')),"2":(f.elevationUnit==='m'?'m':'ft')}):null,f.cost&&f.cost!=='all'?t('{fee} fees',{fee:uiLabel('fee',f.cost)}):null,f.type&&f.type!=='all'?uiLabel('type',f.type):null,f.rigLength>0?t('{length} ft rig',{length:f.rigLength}):null,...(f.hookups||[]).map(value=>uiLabel('hookup',value)),...(f.amenities||[]).map(value=>uiLabel('amenity',value)),f.rigSize&&f.rigSize!=='all'?uiLabel('rig',f.rigSize):null,f.minRating>0?t("Community rating ")+f.minRating+'+':null,+f.minReviews>1?(t('{count}+ published reviews',{count:f.minReviews})):f.minRating>0?t("1+ published reviews"):null,...Object.entries(global.KampTrailDiscovery?.AXES||{}).filter(([k])=>f['observed_'+k]).map(([k,a])=>a.label+': '+(k==='access'?global.KampTrailDiscovery.ACCESS_FILTER:a.values)[f['observed_'+k]]),f.observed_carrier?global.KampTrailDiscovery.CARRIERS[f.observed_carrier]:null,f.observed_radio?global.KampTrailDiscovery.RADIOS[f.observed_radio]:null,f.observed_signal?t("Signal: ")+global.KampTrailDiscovery.SIGNAL_FILTER[f.observed_signal]:null,global.KampTrailDiscovery?.conditions(f)?(+f.observedDays>0?t('Visits within {days} days',{days:f.observedDays}):t("Any visit date")):null].filter(Boolean).join(' · ')||t("All fees and campsite types");}
  // Stops, their points and whether each may be driven to. A restriction learned after a route was made
  // changes only the last part, and that alone makes the route and anything built on it stale.
  function tripKey(sites){return sites.map(s=>s.properties.id+'@'+s.geometry.coordinates.join(',')+(global.DataQuality?.drivable&&!global.DataQuality.drivable(s.properties,s.geometry?.coordinates)?'!':'')).join('|');}
  // Rows have already passed the shared service corridor/category/access predicate.
  // This local pass only locates their route leg for itinerary insertion.
  function serviceOrder(items,route,radius,categories,includeRestricted=false,exclude=[],manifest=null){
    const api=global.KampTrailServices,near=corridor(route,radius+.05),skip=new Set(exclude),out=[];
    if(!api)return out;
    for(const item of items){if(skip.has(item.id)||!api.matches(item,categories,includeRestricted))continue;
      let hit=near(item.coordinates);
      if(!hit){let progress=0,start=0;route.leg_ends.forEach((end,leg)=>{for(let i=start+1;i<=end;i++){const a=route.geometry.coordinates[i-1],b=route.geometry.coordinates[i],length=miles(a,b),d=segmentDistance(item.coordinates,a,b);if(!hit||d.distance<hit.distance)hit={distance:d.distance,leg,progress:progress+length*d.t};progress+=length;}start=end;});}
      if(hit)out.push({item,feature:api.feature(item,manifest),...hit});
    }
    return out.sort((a,b)=>a.leg-b.leg||a.progress-b.progress||a.distance-b.distance||a.item.id.localeCompare(b.item.id));
  }
  function servicePanel(panel,route,sites,callbacks,isCurrent){
    const api=global.KampTrailServices,originalKey=tripKey(sites),revision=global.KampTrailTrip?.getRevision?.();let run=0,controller=null,rows=[],shown=0,selected=false;
    const validContext=()=>{const saved=global.KampTrailTrip?.getStops?.();return Array.isArray(saved)&&saved.length===sites.length&&saved.every(s=>s.feature?.geometry?.type==='Point')&&tripKey(saved.map(s=>s.feature))===originalKey&&route.legs.length===sites.length-1&&(revision===undefined||global.KampTrailTrip.getRevision?.()===revision);};
    panel.append(el('p',t("Find dated service records near the road route. Categories are shared with map and nearby services. Campsite filters do not filter services."),'kt-fine'),el('p',t("Service searches run locally against published data; route coordinates are not sent to a POI provider. Geometry is a representative location, not a verified entrance. Access, current operation, RV fit, LPG cylinder refill and overnight permission are not verified."),'kt-fine'));
    if(!api){panel.append(el('p',t("Services discovery is unavailable. Reload the app when connected.")));return{activate(){},deactivate(){}};}
    const controls=el('div',null,'kt-route-search-controls'),categories=el('fieldset',null,'kt-service-category-controls');categories.append(el('legend',t("Service categories")));const boxes=new Map();
    for(const [id,def]of Object.entries(api.categories)){const label=el('label'),input=el('input');input.type='checkbox';input.value=id;input.checked=api.getCategories().includes(id);input.onchange=()=>api.setCategories([...boxes].filter(([,box])=>box.checked).map(([key])=>key));label.append(input,' '+def.label);categories.append(label);boxes.set(id,input);}
    const restricted=el('input');restricted.type='checkbox';const restrictedLabel=el('label');restrictedLabel.append(restricted,t(" Include private or prohibited access (check permission)"));
    const radius=el('select');radius.setAttribute('aria-label',t("Service search distance on each side of route"));for(const n of [1,5,10,25]){const o=el('option',t("{0} {1} each side", {"0":(n),"1":(t(n===1?'mile':'miles'))}));o.value=n;o.selected=n===5;radius.append(o);}const radiusLabel=el('label',t("Service search corridor "));radiusLabel.append(radius);
    const terms=el('input');terms.type='search';terms.placeholder=t("Service name (optional)");terms.setAttribute('aria-label',t("Filter service names"));
    const sort=el('select');sort.setAttribute('aria-label',t("Sort service route results"));for(const [value,label]of [['progress',t("Order along route")],['distance',t("Distance from route")]]){const o=el('option',label);o.value=value;sort.append(o);}
    controls.append(categories,button(t("Clear service categories"),()=>api.setCategories([])),restrictedLabel,radiusLabel,terms,sort);panel.append(controls);
    const status=el('p',t("Choose service categories to search."));status.setAttribute('role','status');status.setAttribute('aria-live','polite');const evidence=el('p',null,'kt-fine'),list=el('div',null,'kt-service-route-results'),more=button(t("Show more services"),renderMore),retry=button(t("Retry services"),()=>search(true));more.hidden=true;retry.hidden=true;panel.append(status,evidence,list,more,retry);
    const credit=el('p',null,'kt-fine');credit.append(t("Service data derived from "));const source=el('a','OpenStreetMap contributors');source.href='https://www.openstreetmap.org/copyright';source.target='_blank';source.rel='noopener noreferrer';credit.append(source,t(" · ODbL-1.0. Source dates describe the data, not a visit or inspection."));panel.append(credit);
    const current=n=>selected&&isCurrent()&&n===run;
    function stale(){rows=[];list.replaceChildren();more.hidden=true;retry.hidden=true;status.textContent=t("Your stops changed. Calculate the new route before using these results.");}
    function renderMore(){if(!validContext()){stale();return;}for(const match of rows.slice(shown,shown+PAGE)){
      const {item,feature}=match,card=el('article',null,'kt-route-result kt-service-route-result'),note=el('p',null,'kt-fine'),actions=el('div',null,'kt-community-actions');note.setAttribute('role','status');
      card.append(el('h3',item.name),el('p',t("{0} · about {1} mi from route · leg {2}", {"0":(item.categories.map(id=>api.categories[id]?.label||id).join(' · ')),"1":(match.distance.toFixed(1)),"2":(match.leg+1)})),...[api.reviewElement?.(item,document)].filter(Boolean),el('p',(item.review||item.beside?api.describeSource:api.describe)(item,lastResult?.manifest),'kt-fine kt-service-evidence'));
      const access=item.tags?.access;if(access)card.append(el('p',t("Reported access: {0}{1}", {"0":(access),"1":(['private','no'].includes(access)?t(". Permission may be prohibited; do not assume access."):t(". Confirm any restrictions with the operator."))}),'kt-fine'));
      if(item.tags?.['access:conditional'])card.append(el('p',t("Access conditions: ")+item.tags['access:conditional'],'kt-fine'));
      for(const [key,label]of [['opening_hours',t("Reported hours")],['fee',t("Reported fee")],['charge',t("Reported charge")]])if(item.tags?.[key])card.append(el('p',t("{0}: {1}. Confirm current details.", {"0":(label),"1":(item.tags[key])}),'kt-fine'));
      const add=button(t("Add service after stop {0}", {"0":(match.leg+1)}),()=>{if(!isCurrent()||!validContext()){note.textContent=t("Your stops changed. Calculate the new route first.");return;}const saved=global.KampTrailTrip.getStops();if(saved.some(s=>s.id===item.id)){note.textContent=t("This service is already saved in your trip.");return;}if(saved.length>=MAX_STOPS){note.textContent=t("Road routes support up to {0} saved stops. Remove a stop before adding this service.", {"0":(MAX_STOPS)});return;}if(typeof callbacks.insert!=='function'){note.textContent=t("Open service discovery from your saved trip to add this stop.");return;}st.dialog.close();callbacks.insert(feature,match.leg);global.showToast?.(t("Service stop added in route order. Calculate again to update the road route."),'info');});
      actions.append(add,button(t("Overnight permission"),()=>global.KampTrailPermissions?.open({kind:'service',id:item.id,name:item.name,coordinates:item.coordinates})));if(['node','way','relation'].includes(item.osm_type)&&/^[1-9]\d{0,19}$/.test(item.osm_id)){const sourceLink=el('a',t("View OpenStreetMap source"),'btn');sourceLink.href=`https://www.openstreetmap.org/${item.osm_type}/${item.osm_id}`;sourceLink.target='_blank';sourceLink.rel='noopener noreferrer';actions.append(sourceLink);}card.append(actions,note);list.append(card);
    }shown=Math.min(rows.length,shown+PAGE);more.hidden=shown>=rows.length;}
    let lastResult=null;
    async function search(force=false){const n=++run;controller?.abort();controller=new AbortController();rows=[];shown=0;list.replaceChildren();more.hidden=true;retry.hidden=true;evidence.textContent='';if(!selected||!isCurrent())return;if(!validContext()){stale();return;}
      const chosen=api.getCategories();if(!chosen.length){status.textContent=t("No service categories selected. Choose a category to search along this route.");return;}
      status.textContent=t("Loading dated service records along the route…");try{
        const result=await api.loadRoute(route.geometry.coordinates,+radius.value,{categories:chosen,includeRestricted:restricted.checked,maxShards:128,maxBytes:12*1024*1024,force,signal:controller.signal,onProgress:()=>{if(current(n))status.textContent=t("Loading dated service areas along the route…");}});
        if(!current(n))return;if(!validContext()){stale();return;}lastResult=result;
        const term=terms.value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();rows=serviceOrder(result.items,route,+radius.value,chosen,restricted.checked,sites.map(s=>s.properties.id),result.manifest).filter(x=>!term||x.item.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(term));if(sort.value==='distance')rows.sort((a,b)=>a.distance-b.distance||a.progress-b.progress);
        status.textContent=rows.length?t("{0} matching services in loaded source coverage within {1} miles of the road route.", {"0":(rows.length.toLocaleString((typeof window !== 'undefined' ? window.KampTrailI18n : globalThis.KampTrailI18n)?.locale())),"1":(radius.value)}):t("No matching services in the loaded source coverage for this corridor.");
        if(result.partial){status.textContent+=t(" Partial results: some areas were not loaded; unsearched areas are unknown.");retry.hidden=false;}if(result.offline)status.textContent+=t(" Offline: showing saved dated records; current operation is unknown.");evidence.textContent=result.message||'';renderMore();
      }catch(error){if(!current(n)||error?.name==='AbortError')return;status.textContent=t("Service records could not load. This does not mean there are no services along the route. Reconnect or retry.");retry.hidden=false;}
    }
    const sync=()=>{for(const [id,box]of boxes)box.checked=api.getCategories().includes(id);if(selected)search();};global.addEventListener?.('kamptrail:servicescategories',sync);
    const changed=()=>{if(selected&&!validContext()){++run;controller?.abort();stale();}};global.addEventListener?.('kamptrail:tripchanged',changed);
    const offline=()=>{if(selected)search();};global.addEventListener?.('offline',offline);global.addEventListener?.('online',offline);global.addEventListener?.('kamptrail:connectivity',offline);
    let timer;radius.onchange=()=>search();restricted.onchange=()=>search();sort.onchange=()=>search();terms.oninput=()=>{clearTimeout(timer);timer=setTimeout(()=>search(),200);};
    st.dialog.addEventListener('close',()=>{selected=false;++run;controller?.abort();clearTimeout(timer);global.removeEventListener?.('kamptrail:servicescategories',sync);global.removeEventListener?.('kamptrail:tripchanged',changed);global.removeEventListener?.('offline',offline);global.removeEventListener?.('online',offline);global.removeEventListener?.('kamptrail:connectivity',offline);},{once:true});
    return{activate(){selected=true;search();},deactivate(){selected=false;++run;controller?.abort();}};
  }
  async function open(route,sites,callbacks={}){
    if(!validRoute(route))return;st.previousFocus=document.activeElement;const body=shell(),view=st.view,originalKey=tripKey(sites),points=sites.map(s=>s.geometry.coordinates),filters={...(global.kamptrailFilters||{})};let index=null,rows=[],shown=0,searchRun=0;
    if(route.from_cache)body.append(el('p',t("Saved route from {0}. {1} Conditions may have changed.", {"0":(route.calculated_at.slice(0,10)),"1":(route.offline?t('Offline.'):route.source_unavailable?t("Routing service unavailable."):'')}),'kt-fine'));
    body.append(el('p',t("{0} road miles · {1} by car. Route calculated {2}.", {"0":(Math.round(route.distance/MI).toLocaleString((typeof window !== 'undefined' ? window.KampTrailI18n : globalThis.KampTrailI18n)?.locale())),"1":(time(route.duration)),"2":(route.calculated_at.slice(0,10))})),el('p',t("Find catalogue campsites near the actual road route. Distance from the line is approximate straight-line distance. Driving detours are calculated separately. Routes do not check RV height, weight, length or road conditions."),'kt-fine'));
    const tabs=el('div',null,'kt-route-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label',t("Discover along route"));const campPanel=el('section'),servicesPanel=el('section');campPanel.id='kt-route-campsites-panel';servicesPanel.id='kt-route-services-panel';servicesPanel.hidden=true;
    const campTab=button(t("Campsites"),()=>selectTab(false)),servicesTab=button(t("Services"),()=>selectTab(true));for(const [tab,panel,id]of [[campTab,campPanel,'kt-route-campsites-tab'],[servicesTab,servicesPanel,'kt-route-services-tab']]){tab.id=id;tab.setAttribute('role','tab');tab.setAttribute('aria-controls',panel.id);panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',id);tabs.append(tab);}campTab.setAttribute('aria-selected','true');servicesTab.setAttribute('aria-selected','false');servicesTab.tabIndex=-1;body.append(tabs,campPanel,servicesPanel);
    const services=servicePanel(servicesPanel,route,sites,callbacks,()=>view===st.view&&st.dialog.open);
    function selectTab(service){campPanel.hidden=service;servicesPanel.hidden=!service;campTab.setAttribute('aria-selected',String(!service));servicesTab.setAttribute('aria-selected',String(service));campTab.tabIndex=service?-1:0;servicesTab.tabIndex=service?0:-1;if(service)services.activate();else services.deactivate();}
    tabs.addEventListener('keydown',event=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();const service=event.key==='End'||event.key!=='Home'&&document.activeElement===campTab;selectTab(service);(service?servicesTab:campTab).focus();}});
    const controls=el('div',null,'kt-route-search-controls'),radius=el('select');radius.setAttribute('aria-label',t("Search distance on each side of route"));for(const n of [1,5,10,25]){const o=el('option',t("{0} {1} each side", {"0":(n),"1":(t(n===1?'mile':'miles'))}));o.value=n;o.selected=n===5;radius.append(o);}const radiusLabel=el('label',t("Search corridor "));radiusLabel.append(radius);
    const use=el('input');use.type='checkbox';use.checked=true;const useLabel=el('label');useLabel.append(use,t(" Use current map filters"));const terms=el('input');terms.type='search';terms.setAttribute('aria-label',t("Filter campsite names"));terms.placeholder=t("Campsite name (optional)");const sort=el('select');sort.setAttribute('aria-label',t("Sort route results"));for(const [value,text]of [['progress',t("Order along route")],['distance',t("Distance from route")]]){const o=el('option',text);o.value=value;sort.append(o);}controls.append(radiusLabel,useLabel,el('p',filtersLabel(filters),'kt-fine'),terms,sort);campPanel.append(controls);
    const evidence=el('p',null,'kt-fine');campPanel.append(evidence);
    const status=el('p',t("Loading national campsite index…"));status.setAttribute('role','status');status.setAttribute('aria-live','polite');const list=el('div',null,'kt-route-results'),more=button(t("Show more campsites"),()=>renderMore());more.hidden=true;campPanel.append(status,list,more);
    const unchanged=()=>{const now=global.KampTrailTrip?.getStops?.().map(x=>x.feature).filter(Boolean);return !now||tripKey(now)===originalKey;};
    const stillCurrent=()=>view===st.view&&st.dialog.open;
    // Every current stop must still be one a car route may include, checked again before each request.
    const endpointsDrivable=()=>{const now=global.KampTrailTrip?.getStops?.().map(x=>x.feature).filter(Boolean);return !now||now.every(site=>global.DataQuality.drivable(site.properties,site.geometry?.coordinates));};
    // A restriction was learned for a stop while this panel was open: the route under these results is no longer
    // a route a car can drive, so the results are withdrawn. An ordinary edit keeps them and is refused per action, as before.
    // Once withdrawn, this open view stays withdrawn: a radius change, a forecast or community update, a retry or a late
    // completion must not bring the results back. Calculating again opens a new view.
    let withdrawn=false;
    const invalidate=()=>{if(!stillCurrent()||withdrawn||endpointsDrivable())return;withdrawn=true;++searchRun;rows=[];list.replaceChildren();shown=0;more.hidden=true;status.textContent=t("Your stops changed. Calculate the new route before using these results.");};
    global.addEventListener?.('kamptrail:tripchanged',invalidate);st.dialog.addEventListener('close',()=>global.removeEventListener?.('kamptrail:tripchanged',invalidate),{once:true});
    async function search(){if(!index||!stillCurrent()||withdrawn)return;const run=++searchRun;list.replaceChildren();shown=0;more.hidden=true;
      if(use.checked&&(activeFilters(filters)&&index.filter_version!==1||filters.amenities?.length&&index.amenity_version!==1||global.KampTrailDiscovery?.active(filters)&&index.community_version!==1||DataQuality.elevationRange(filters).active&&index.elevation_version!==1)){status.textContent=t("Filter details are unavailable in this saved catalogue. Reconnect and retry the catalogue.");status.append(button(t("Retry catalogue"),()=>load(true)));return;}
      evidence.textContent=global.KampTrailDiscovery?.active(filters)&&use.checked?global.KampTrailDiscovery.status():'';
      const forecast=global.KampTrailForecast,weatherActive=use.checked&&forecast?.active(filters);
      let weatherCandidates=[];
      if(weatherActive){
        weatherCandidates=find(index.sites,route,+radius.value,{...filters,forecastMinC:null,forecastMaxC:null},sites.map(s=>s.properties.id));
        status.textContent=t("Loading published forecast samples for campsites in this corridor…");
        await forecast.ensureStates(weatherCandidates.flatMap(x=>x.row.states||[]));
        if(!stillCurrent()||run!==searchRun)return;
        evidence.textContent=[evidence.textContent,forecast.statusText()].filter(Boolean).join(' ');
      }
      rows=find(index.sites,route,+radius.value,use.checked?filters:{},sites.map(s=>s.properties.id));const term=terms.value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();if(term)rows=rows.filter(x=>x.row.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(term));rows=global.DataQuality.displayPins(rows,x=>x.row);if(sort.value==='distance')rows.sort((a,b)=>a.distance-b.distance||a.progress-b.progress);
      status.textContent=rows.length?t("{0} matching campsites within {1} miles of the road route.", {"0":(rows.length.toLocaleString((typeof window !== 'undefined' ? window.KampTrailI18n : globalThis.KampTrailI18n)?.locale())),"1":(radius.value)}):t("No catalogue campsites match this corridor and these filters. Unknown fees or rig lengths do not count as verified matches.");if(use.checked&&DataQuality.elevationRange(filters).active){const unknown=find(index.sites,route,+radius.value,{...filters,elevationMin:null,elevationMax:null},sites.map(s=>s.properties.id)).filter(x=>!DataQuality.elevationInfo(x.feature)&&(!term||x.row.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(term))).length;status.textContent+=t(" {0} listings matching other filters in this corridor have unknown elevation and are excluded.", {"0":(unknown)});}if(weatherActive){const unknown=weatherCandidates.filter(x=>!forecast.get(x.feature,filters.forecastHours)&&(!term||x.row.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(term))).length;status.textContent+=t(" {0} listings matching other filters in this corridor have unknown or incomplete current forecasts and are excluded.", {"0":(unknown)});if(!forecast.status().loading)status.append(button(t("Retry forecast samples"),async()=>{await forecast.ensureStates(weatherCandidates.flatMap(x=>x.row.states||[]),{force:true});search();}));}renderMore();
    }
    function renderMore(){if(withdrawn)return;for(const match of rows.slice(shown,shown+PAGE)){
      const{row,feature}=match,card=el('article',null,'kt-route-result'),p=feature.properties;card.append(el('h3',row.name));global.KampTrailZion?.annotate(card,p);global.KampTrailMoab?.annotate(card,p); global.KampTrailGunnison?.annotate(card,p);
      if(['closed','temporarily closed'].includes(p.open_status)){const notice=el('p',null,'kt-closure-notice');notice.append(el('strong',t("Agency reports: {0}.", {"0":(p.open_status)})),t(" Confirm reopening with the operator."));card.append(notice);}
      card.append(el('p',t("{0} · about {1} mi from route · leg {2}", {"0":(fee(p)),"1":(match.distance.toFixed(1)),"2":(match.leg+1)})));
      if(DataQuality.elevationInfo(feature)||use.checked&&DataQuality.elevationRange(filters).active)card.append(el('p',DataQuality.elevationText(feature,filters.elevationUnit||'ft')+t(". Interpolated terrain; not road grade or RV clearance."),'kt-fine'));
      if(use.checked&&global.KampTrailForecast?.active(filters))card.append(el('p',global.KampTrailForecast.describe(feature,filters),'kt-fine kt-forecast-evidence'));
      const community=global.KampTrailDiscovery?.summary(p);if(community)card.append(el('p',t("{0}/5 · {1} published {2} · latest visit {3}", {"0":((community.rating_sum/community.rating_count).toFixed(1)),"1":(community.rating_count),"2":(community.rating_count===1?t("review"):t("reviews")),"3":(global.KampTrailDiscovery.visitLabel?.(community.latest_visit)??community.latest_visit)}),'kt-fine'));
      const matched=use.checked?global.KampTrailDiscovery?.matchNote(p,filters):'';if(matched)card.append(el('p',matched,'kt-fine'));
      const rig=use.checked?(global.KampTrailFilters?.rigCriteria?.()||DataQuality.rigCriteria(filters)):null;if(rig?.siteActive){const r=DataQuality.suitability(p,rig),fit=el('p',global.KampTrailFilters?.rigFitText?global.KampTrailFilters.rigFitText(r,rig):DataQuality.suitabilityText(r,rig),'kt-fine kt-rig-fit');fit.dataset.ktFit=r.state;card.append(fit);}
      const note=el('p',null,'kt-fine'),actions=el('div',null,'kt-community-actions');
      actions.append(button(t("View listing"),async()=>{if(!unchanged()){note.textContent=t("Your stops changed. Calculate the new route before using these results.");return;}note.textContent=t("Loading listing…");try{global.map?.setView([row.lat,row.lng],12);await KampTrailData.loadStates(row.states||[]);if(!stillCurrent())return;st.dialog.close();if(!KampTrailData.focusCampsite(row.id,{preserveFilters:use.checked&&(DataQuality.elevationRange(filters).active||global.KampTrailForecast?.active(filters))}))global.showToast?.(t("The source listing is unavailable or no longer matches your filters. Check the filters or try again when connected."),'error');}catch{note.textContent=t("This listing could not load. Try again when connected.");}}));
      actions.append(button(t("Overnight permission"),()=>global.KampTrailPermissions?.open({kind:'campsite',id:row.id,name:p.name,coordinates:[row.lng,row.lat]})));
      // No car route is requested through a campsite its own record describes as reached by river or on foot.
      if(p.group_camp)card.append(el('p',t("Scout or group camp. Public access not confirmed."),'kt-fine kt-group-camp'));
      const pin=global.DataQuality.reviewedPin(feature);if(pin)card.append(el('p',t(pin.note),'kt-fine kt-shared-pin'));
      if(p.scenic_road)card.append(el('p',t("Scenic road. The pin marks the road, not a campsite."),'kt-fine kt-scenic-road'));
      const reachable=DataQuality.drivable(p,[row.lng,row.lat]),access=DataQuality.accessRestriction(p);
      if(access)card.append(el('p',reachable?t("BLM names four-wheel drive for this site. Open the listing for BLM’s wording."):t("BLM describes arrival by river or on foot. No driving detour is offered. Open the listing for BLM’s wording."),'kt-fine kt-access-restriction'));
      const detour=button(t("Estimate driving detour"),async()=>{if(!unchanged()||!endpointsDrivable()){note.textContent=t("Your stops changed. Calculate the new route first.");return;}detour.disabled=true;note.textContent=t("Calculating a car route through this campsite…");try{const via=points.slice();via.splice(match.leg+1,0,[row.lng,row.lat]);const added=await calculate(via,{valid:()=>stillCurrent()&&!withdrawn&&unchanged()&&endpointsDrivable()});if(!stillCurrent())return;if(withdrawn||!endpointsDrivable()){note.textContent=t("Your stops changed. Calculate the new route first.");return;}if(!unchanged()){note.textContent=t("Your stops changed while routing. Calculate the updated trip.");return;}const seconds=Math.max(0,added.duration-route.duration),distance=Math.max(0,(added.distance-route.distance)/MI);note.textContent=t("Estimated added car driving: {0}, {1} mi. The route can change; RV restrictions are not checked.", {"0":(time(seconds)),"1":(distance.toFixed(1))});}catch(e){note.textContent=e.message;}finally{detour.disabled=false;}});if(reachable)actions.append(detour);
      actions.append(button(t("Add after stop {0}", {"0":(match.leg+1)}),()=>{if(!unchanged()){note.textContent=t("Your stops changed. Calculate the new route first.");return;}st.dialog.close();callbacks.insert?.(feature,match.leg);global.showToast?.(t("Stop added in route order. Calculate again to update the road route."),'info');}));card.append(actions,note);list.append(card);
    }shown=Math.min(rows.length,shown+PAGE);more.hidden=shown>=rows.length;}
    async function load(force=false){if(withdrawn)return;status.textContent=t("Loading national campsite index…");try{index=await KampTrailData.loadSearchIndex(force);if(stillCurrent())search();}catch{if(stillCurrent()&&!withdrawn){status.textContent=t("The campsite catalogue is unavailable. Reconnect or retry.");status.append(button(t("Retry catalogue"),()=>load(true)));}}}
    global.addEventListener?.('kamptrail:forecastupdated',search);st.dialog.addEventListener('close',()=>global.removeEventListener?.('kamptrail:forecastupdated',search),{once:true});
    global.addEventListener?.('kamptrail:discoveryupdated',search);st.dialog.addEventListener('close',()=>global.removeEventListener?.('kamptrail:discoveryupdated',search),{once:true});if(global.KampTrailDiscovery?.active(filters))global.KampTrailDiscovery.load();
    radius.onchange=search;use.onchange=search;sort.onchange=search;let timer;terms.oninput=()=>{clearTimeout(timer);timer=setTimeout(search,200);};await load();
  }
  // 2.62.0: road drive times between one place and several. Passenger-car routing. One request for every
  // routable place (OSRM table). Places that may not be routed are reported, never sent. No road route is
  // reported as such, never replaced by a straight-line estimate.
  const driveSettings=()=>{const d=global.KampTrailProviders?.drive_times||{},n=(v,f)=>Number.isFinite(v)&&v>0?v:f;
    return{warn:n(d.gap_warn_m,400),withhold:n(d.gap_withhold_m,1609),tableMax:Math.min(25,n(d.table_max_destinations,25)),fallbackMax:Math.min(5,n(d.fallback_max_destinations,5))};};
  const pt=p=>p.map(v=>+v.toFixed(5));
  const driveCacheName=()=>`kamptrail:${new URL('./',location.href).href}:drive-times-v1:${provider().id}`;
  // One entry per pair: both points, both destination states, the ledger generation, the provider and the direction.
  const driveKey=(o,d,direction)=>new URL(`drive-cache/${encodeURIComponent([provider().id,global.DataQuality.destinationGeneration(),direction,o.state,pt(o.point).join(','),d.state,pt(d.point).join(',')].join('|'))}`,location.href).href;
  async function driveCached(key){try{const c=await caches.open(driveCacheName()),r=await c.match(key);if(r){const v=await r.json();if(Number.isFinite(Date.parse(v.calculated_at)))return v;}}catch{}return null;}
  async function driveRemember(key,value){try{const c=await caches.open(driveCacheName());await c.put(key,new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}}));const keys=await c.keys();for(const k of keys.slice(0,Math.max(0,keys.length-500)))await c.delete(k);}catch{}}
  const offline=()=>globalThis.KampTrailNet?globalThis.KampTrailNet.offline():navigator.onLine===false;
  // The server starts at most one provider request every 1.1 s across all visitors (api/_lib/routing.php kr_reserve)
  // and answers 429 inside that gap. Space starts by 1.2 s. For sequential drive batches also pace from the
  // previous successful response headers: unequal network/proxy delays can compress the gap at the server.
  const PROVIDER_GAP_MS=1200;let providerGate=Promise.resolve(),providerLast=-Infinity;
  function paced(){const turn=providerGate.then(async()=>{const wait=providerLast+PROVIDER_GAP_MS-Date.now();if(wait>0)await new Promise(r=>setTimeout(r,Math.min(wait,PROVIDER_GAP_MS)));providerLast=Date.now();});providerGate=turn.catch(()=>{});return turn;}
  async function driveTimes(origin,destinations,{direction='from',valid=null,refresh=false}={}){
    const current=()=>typeof valid!=='function'||valid()===true,settings=driveSettings();
    if(!['from','to'].includes(direction))throw new Error('direction');
    if(!global.DataQuality?.destinationGeneration?.())await global.KampTrailData?.ensureDestinations?.();
    const o=global.DataQuality.destination(origin?.properties,origin?.geometry?.coordinates);
    if(!o.routable)throw notRouted({...o,id:origin?.properties?.id,name:origin?.properties?.name});
    const calcId=`${direction}|${o.state}|${pt(o.point).join(',')}|${global.DataQuality.destinationGeneration()}|${Date.now()}`;
    const results=(destinations||[]).map(f=>{const d=global.DataQuality.destination(f?.properties,f?.geometry?.coordinates);
      const base={id:f?.properties?.id||null,name:f?.properties?.name||'',state:d.state,verified:d.verified,reason:d.reason,
        straight_miles:d.point?Math.round(miles(o.point,d.point)*10)/10:null,duration:null,distance:null,gap_m:null,warn:false,from_cache:false,calculated_at:null};
      return d.routable?{...base,status:'pending',_d:d}:{...base,status:'withheld'};});
    const finish=(r,v)=>{const gap=Number.isFinite(v.origin_gap_m)&&Number.isFinite(v.destination_gap_m)?Math.max(v.origin_gap_m,v.destination_gap_m):null;
      Object.assign(r,{gap_m:gap,calculated_at:v.calculated_at});
      if(v.duration==null)r.status='no_route';
      // An unknown gap at either end is withheld like a gap over the limit: it could be one.
      else if(gap==null)r.status='withheld_gap_unknown';
      else if(gap>settings.withhold)r.status='withheld_gap';
      else Object.assign(r,{status:'ok',duration:v.duration,distance:v.distance,warn:gap>settings.warn});};
    const pending=results.filter(r=>r.status==='pending');
    const gapsKnown=v=>Number.isFinite(v?.origin_gap_m)&&Number.isFinite(v?.destination_gap_m);
    for(const r of pending){const saved=await driveCached(driveKey(o,r._d,direction));if(!saved)continue;
      // A saved time without both road gaps is never shown: online it is calculated again, offline it is withheld.
      if(!gapsKnown(saved)&&saved.duration!=null&&!offline())continue;
      if(offline()||(!refresh&&Date.now()-Date.parse(saved.calculated_at)<86400000)){finish(r,saved);r.from_cache=true;}}
    if(!current())throw invalidated();
    let todo=results.filter(r=>r.status==='pending');
    if(todo.length&&offline()){todo.forEach(r=>{r.status='offline';});todo=[];}
    if(todo.length>settings.tableMax)throw Object.assign(new Error(t("Choose up to {n} places for drive times.",{n:settings.tableMax})),{code:'choose_fewer',max:settings.tableMax});
    if(todo.length){
      if(location.hostname==='prowebpromo.github.io')throw new Error(t("Road routing runs at kamptrail.com. Export your saved stops as GPX here, then import them at the current address."));
      await paced();if(!current())throw invalidated();
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
      let response,data;
      try{response=await fetch('api/drive-times.php',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({origin:pt(o.point),destinations:todo.map(r=>pt(r._d.point)),direction}),signal:controller.signal});
        if(response.ok)providerLast=Date.now();
        data=await response.json().catch(()=>({}));}finally{clearTimeout(timer);}
      if(!current())throw invalidated();
      // Slow-down and busy answers carry their code and any Retry-After (seconds or a date) for the caller. No retry here.
      if(response.status===429||response.status===503){const ra=response.headers.get('Retry-After');let sec=ra==null||ra===''?NaN:Number(ra);if(ra&&!Number.isFinite(sec)){const at=Date.parse(ra);if(Number.isFinite(at))sec=Math.max(0,(at-Date.now())/1000);}
        throw Object.assign(new Error(t("Road routing is unavailable. Try again later.")),{code:response.status===429?'rate_limited':'unavailable',status:response.status,retryAfter:Number.isFinite(sec)?Math.ceil(sec):undefined});}
      if(response.status===501&&data.table_unavailable){
        // Without the table service, only a few explicitly chosen places, one route request each, spaced out.
        if(todo.length>settings.fallbackMax)throw Object.assign(new Error(t("Drive times for many places at once are unavailable right now. Choose up to five places.")),{code:'choose_fewer',max:settings.fallbackMax});
        for(const r of todo){
          const pair=direction==='to'?[r._d.point,o.point]:[o.point,r._d.point];
          let route=await calculate(pair.map(pt),{valid,refresh});
          // A route saved before snapping distances were recorded is calculated once more to get them.
          if(!Array.isArray(route.waypoint_gaps_m)&&route.from_cache&&!offline())route=await calculate(pair.map(pt),{valid,refresh:true});
          const g=Array.isArray(route.waypoint_gaps_m)&&route.waypoint_gaps_m.length===2?route.waypoint_gaps_m:null;
          const v={duration:route.duration,distance:route.distance,calculated_at:route.calculated_at,origin_gap_m:g?g[direction==='to'?1:0]:null,destination_gap_m:g?g[direction==='to'?0:1]:null};
          finish(r,v);if(!route.from_cache&&gapsKnown(v))await driveRemember(driveKey(o,r._d,direction),v);
          if(!route.from_cache)await new Promise(res=>setTimeout(res,1200));
        }
      }else{
        if(!response.ok||!data.ok||!Array.isArray(data.results)||data.results.length!==todo.length)throw new Error((data.message?t(data.message):null)||t("Road routing is unavailable. Try again later."));
        for(let i=0;i<todo.length;i++){const x=data.results[i];
          const v=x?{duration:x.duration,distance:x.distance,destination_gap_m:x.destination_gap_m,origin_gap_m:data.origin_gap_m,calculated_at:data.calculated_at}:{duration:null,distance:null,destination_gap_m:null,origin_gap_m:data.origin_gap_m,calculated_at:data.calculated_at};
          finish(todo[i],v);if(gapsKnown(v)||v.duration==null)await driveRemember(driveKey(o,todo[i]._d,direction),v);}
      }
    }
    if(!current())throw invalidated();
    // Checked again just before the answer is used: a place that changed state meanwhile is withheld.
    for(const r of results){const f=(destinations||[]).find(x=>x?.properties?.id===r.id);const d=f&&global.DataQuality.destination(f.properties,f.geometry?.coordinates);if(d&&!d.routable)Object.assign(r,{status:'withheld',state:d.state,reason:d.reason,duration:null,distance:null});delete r._d;}
    return{id:calcId,direction,results,provider:provider(),settings};
  }
  global.KampTrailRoutes={version:'2.77.0',driveTimes,driveSettings,provider,calculate,open,validRoute,indexFeature,find,serviceOrder,corridor,simplify,segmentDistance,miles,key,MAX_STOPS};
})(typeof window!=='undefined'?window:globalThis);
