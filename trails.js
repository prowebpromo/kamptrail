/* Opt-in, source-reported hiking trail context near one selected campground. */
(function(global){
  'use strict';
  const VERSION='2.51.0';
  const SOURCE='https://www.usgs.gov/national-digital-trails/how-access-or-view-usgs-trails-dataset';
  const SERVICE='https://partnerships.nationalmap.gov/arcgis/rest/services/USGSTrails/MapServer/0';
  const CREDIT='<a href="'+SOURCE+'" target="_blank" rel="noopener noreferrer">Data compiled by the U.S. Geological Survey</a>';
  const t=(key,params)=>global.KampTrailI18n?.t(key,params)??String(key).replace(/\{([a-zA-Z0-9_]+)\}/g,(token,name)=>Object.hasOwn(params||{},name)?String(params[name]):token);
  const st={map:null,group:null,control:null,box:null,enabled:false,selected:null,radius:5,sequence:0,abort:null,features:[],loading:false,result:null};
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const text=value=>typeof value==='string'&&value.trim()?value.trim():t('Unknown');
  const name=feature=>typeof feature.properties?.name==='string'&&feature.properties.name.trim()?feature.properties.name.trim():t('Unnamed trail segment');
  function date(value){if(value===null||value===undefined||value==='')return t('Unknown');const d=new Date(value);return Number.isFinite(d.getTime())?d.toISOString().slice(0,10):t('Unknown');}
  function invalidate(){++st.sequence;st.abort?.abort();st.abort=null;st.loading=false;st.features=[];st.result=null;st.group?.clearLayers();if(st.list)st.list.replaceChildren();if(st.listNote)st.listNote.textContent='';}
  function selectedText(){st.drivePilot?.update(st.selected?.id);if(st.summary)st.summary.textContent=st.selected?t('Hiking trails near {name}',{name:st.selected.name}):t('Hiking trails near campground');if(st.selectedName)st.selectedName.textContent=st.selected?t('Campground: {name}',{name:st.selected.name}):t('Select a campground on the map or campsite list.');}
  function status(message){if(st.status)st.status.textContent=message;if(st.retry)st.retry.disabled=st.loading||!st.selected;}
  function popup(feature,result){
    const p=feature.properties,box=el('div',undefined,'kt-trail-popup');box.append(el('h2',name(feature)),el('p',t('Difficulty: Not rated')),el('p',t('Source lists hiking.')));
    for(const [label,value] of [[t('Source provider'),text(p.sourceoriginator)],[t('Trail maintainer'),text(p.primarytrailmaintainer)],[t('Source edit date'),date(p.sourceeditdate)],[t('Source published date'),date(p.publisheddate)]])box.append(el('p',label+': '+value));
    box.append(el('p',t('Retrieved: {date}',{date:result.retrievedAt})),el('p',t('A nearby line is not a trailhead or a walking route. Confirm access and closures with the trail manager.'),'kt-fine'));
    const a=el('a',t('USGS source record'));a.href=SERVICE+'/query?f=pjson&objectIds='+encodeURIComponent(String(p.objectid??feature.id))+'&outFields=*&returnGeometry=false';a.target='_blank';a.rel='noopener noreferrer';box.append(a);return box;
  }
  function render(result){
    const byFeature=new Map();
    const lines=L.geoJSON({type:'FeatureCollection',features:result.features},{style:{color:'#703fa3',weight:4,opacity:.9},onEachFeature:(feature,layer)=>{layer.ktTrailId=String(feature.properties.objectid??feature.id);layer.bindPopup(()=>popup(feature,result),{maxWidth:Math.min(300,Math.max(180,global.innerWidth-80)),maxHeight:Math.max(150,Math.min(400,global.innerHeight*.5))});byFeature.set(feature,layer);}});
    lines.addTo(st.group);st.features=result.features;st.result=result;if(st.summary)st.summary.textContent=t('Hiking trails: {count} segments near {name}',{count:result.features.length,name:st.selected.name});
    for(const feature of result.features.slice(0,30)){
      const item=el('li'),button=el('button',name(feature));button.type='button';button.setAttribute('aria-label',t('Open trail segment {name}',{name:name(feature)}));button.onclick=()=>{const layer=byFeature.get(feature);if(layer){layer.openPopup();const bounds=layer.getBounds();if(bounds.isValid()&&!st.map.getBounds().contains(bounds.getCenter()))st.map.panTo(bounds.getCenter());}};item.append(button,el('span',t('Not rated'),'kt-trail-rating'));st.list.append(item);
    }
    st.listNote.textContent=result.features.length>30?t('First 30 of {count} source segments. All returned segments are drawn.',{count:result.features.length}):'';
    status(result.features.length?t('{count} source-reported hiking segments within {radius} miles. Difficulty: Not rated.',{count:result.features.length,radius:st.radius}):t('No source-reported hiking segments returned. Coverage and hiking-use flags are incomplete; nearby trails may be missing.'));
    if(st.retrieved)st.retrieved.textContent=t('Retrieved: {date}',{date:result.retrievedAt});
  }
  async function refresh(){
    invalidate();selectedText();if(st.retrieved)st.retrieved.textContent='';
    if(!st.enabled)return;
    if(!st.selected){status(t('Select a campground to load nearby hiking trails.'));return;}
    const sequence=st.sequence,controller=new AbortController();st.abort=controller;st.loading=true;
    status(t('Loading hiking trails near {name}…',{name:st.selected.name}));
    try{
      const result=await global.KampTrailTrailData.load(st.selected.point,st.radius,{signal:controller.signal});
      if(sequence!==st.sequence||!st.enabled||controller.signal.aborted)return;
      st.loading=false;render({...result,features:global.KampTrailTrailData.filter(result.features,st.selected.point,st.radius)});
    }catch(error){
      if(sequence!==st.sequence||!st.enabled||controller.signal.aborted)return;
      st.loading=false;status(t('Trail data could not load. Coverage is unknown. Retry or choose a smaller radius.')+(error?.code==='too-dense'?' '+t('Too many trail segments; choose 2 miles.') : ''));
    }finally{if(sequence===st.sequence){st.loading=false;st.abort=null;if(st.retry)st.retry.disabled=!st.selected;}}
  }
  function selectPopup(event){
    const box=event?.popup?.getElement?.()?.querySelector('.kt-site-popup[data-kt-place-id]');
    const id=box?.dataset.ktPlaceId,site=id&&global.KampTrailData?.getCampsiteById(id);
    if(!site||site.geometry?.type!=='Point'||!Array.isArray(site.geometry.coordinates))return;
    const point=site.geometry.coordinates;if(point.length<2||!Number.isFinite(point[0])||!Number.isFinite(point[1]))return;
    if(st.selected?.id===id&&st.selected.point[0]===point[0]&&st.selected.point[1]===point[1])return;
    st.selected={id,name:text(site.properties?.name),point:[point[0],point[1]]};selectedText();if(st.enabled)refresh();
  }
  function makeControl(){
    const control=L.control({position:'topright'});control.onAdd=()=>{
      const box=el('div',undefined,'kt-trails-control'),details=el('details');details.open=!global.matchMedia('(max-width: 760px)').matches;
      st.summary=el('summary',t('Hiking trails near campground'));details.append(st.summary);
      const body=el('div',undefined,'kt-trails-body');st.selectedName=el('p',undefined,'kt-trails-selected');body.append(st.selectedName);
      const radiusLabel=el('label',t('Trail search radius')),radius=el('select');radius.setAttribute('aria-label',t('Trail search radius'));for(const value of [2,5]){const option=el('option',t('{radius} miles',{radius:value}));option.value=String(value);radius.append(option);}radius.value=String(st.radius);radius.onchange=()=>{st.radius=Number(radius.value);refresh();};radiusLabel.append(radius);body.append(radiusLabel);
      st.status=el('p',undefined,'kt-trails-status');st.status.setAttribute('role','status');st.status.setAttribute('aria-live','polite');body.append(st.status);
      body.append(el('p',t('Straight-line radius from the campground pin to trail lines. Lines can extend beyond it. This does not locate trailheads or establish walking access, current closures or permission.'),'kt-fine'));
      body.append(el('p',t('Only source-reported hiking uses are shown. Missing trails and hiking-use flags are unknown. All difficulty ratings are Not rated.'),'kt-fine'));
      const actions=el('div',undefined,'kt-trails-actions');st.retry=el('button',t('Retry trails'));st.retry.type='button';st.retry.onclick=refresh;const hide=el('button',t('Hide trails'));hide.type='button';hide.onclick=()=>st.map.removeLayer(st.group);actions.append(st.retry,hide);body.append(actions);
      st.drivePilot=global.KampTrailTrailDriveTimes?.createPanel();if(st.drivePilot)body.append(st.drivePilot.element);
      st.list=el('ol',undefined,'kt-trail-list');st.list.setAttribute('aria-label',t('Nearby hiking trail segments'));st.listNote=el('p',undefined,'kt-fine');st.retrieved=el('p',undefined,'kt-trails-retrieved kt-fine');
      if(st.drivePilot){
        const label=el('label'),include=el('input');
        include.type='checkbox';include.checked=true;
        include.onchange=()=>{st.list.hidden=st.listNote.hidden=!include.checked;};
        label.append(include,' ',t('List nearby unrated trail segments'));body.append(label);
      }
      body.append(st.list,st.listNote,st.retrieved);
      const credit=el('p',undefined,'kt-trails-credit kt-fine'),a=el('a',t('Data compiled by the U.S. Geological Survey'));a.href=SOURCE;a.target='_blank';a.rel='noopener noreferrer';credit.append(a);body.append(credit);details.append(body);box.append(details);L.DomEvent.disableClickPropagation(box);L.DomEvent.disableScrollPropagation(box);st.box=box;selectedText();return box;
    };return control;
  }
  function init(map){
    if(st.group)return st.group;st.map=map;st.group=L.layerGroup();
    map.on('popupopen',selectPopup);
    st.group.on('add',()=>{st.enabled=true;st.control=makeControl().addTo(map);map.attributionControl?.addAttribution(CREDIT);selectPopup({popup:map._popup});if(!st.loading)refresh();});
    st.group.on('remove',()=>{st.enabled=false;invalidate();st.control?.remove();st.control=null;st.box=null;st.drivePilot=null;map.attributionControl?.removeAttribution(CREDIT);});
    return st.group;
  }
  global.KampTrailTrails={version:VERSION,init,refresh,getStatus:()=>({enabled:st.enabled,selectedId:st.selected?.id??null,radius:st.radius,count:st.features.length,loading:st.loading,retrievedAt:st.result?.retrievedAt??null})};
})(window);
