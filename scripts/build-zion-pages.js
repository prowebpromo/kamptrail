'use strict';
const {compareHikes} = require('./hike-comparisons.js');
const {helpers:{SITE,head,foot,esc}}=require('./build-state-pages.js');
const {catalog:c,review}=require('./zion-access.js');
const {encode}=require('../plan-stay.js');
const version=require('../package.json').version;
const path=h=>'hikes/zion'+(h?'-'+h.key:'')+'.html';
function build() {
  const files=new Map(), urls=[];
  for(const h of [null,...c.trails]){
    const canonical=SITE+'/'+path(h),name=h?h.name+' at Zion':'Zion hikes for RV campers';
    const title=name+' | KampTrail';
    const question=h?'How do I reach '+h.name+'?':'Can I drive an RV to every Zion trailhead?';
    const answer=h?review({hike:h.key}).guidance+(h.key==='canyon-overlook'?' North parking entrance UNKNOWN.':h.key==='riverside'?' Over 19 ft beyond Zion Lodge requires authorization.':''):
      'No. Use the Visitor Center for pedestrian access to Pa\'rus. During shuttle service, start the Grotto Trail at stop 5 and Riverside Walk at stop 9. Watchman Trail is closed pending repairs.';
    const selected=h?[h]:c.trails;
    const sources=[...c.sources,...selected.map(x=>[x.name,x.url]),...c.records.map(x=>[x.name,x.url])];
    const jsonld={'@context':'https://schema.org','@graph':[
      {'@type':'FAQPage',url:canonical,dateModified:c.verified,lastReviewed:c.verified,mainEntity:[
        {'@type':'Question',name:question,acceptedAnswer:{'@type':'Answer',text:answer}}]},
      {'@type':'Place',name:'Zion National Park'},
      {'@type':'TouristTrip',name,url:canonical,description:answer,itinerary:{'@type':'Place',name:h?h.name:'Zion National Park'}}
    ]};
    const hash=encode({region:'zion',hikes:selected.map(x=>x.id)});
    files.set(path(h),head({title,description:answer,canonical,version,jsonld}).replace(' aria-current="page"','')+
      '<h1>'+esc(name)+'</h1>'+(h?'<p>'+esc(h.distance.text)+'</p>':'')+'<h2>'+esc(question)+'</h2><p>'+esc(answer)+'</p>'+
      '<p>Last verified '+c.verified+' · Inventory reviewed '+c.inventoryReviewed+'</p>'+
      '<p><a href="/#'+hash+'">Open in Plan a stay</a></p>'+
      '<p>'+esc(c.warning)+'</p><p>'+esc(c.reference)+'</p><p>Oversized Visitor Center entrance UNKNOWN. Confirm fees and permits with NPS.</p>'+
      (h?[]:selected).map(x=>'<p><a href="/'+path(x)+'">'+esc(x.name)+'</a> · '+esc(x.distance.text)+'</p>').join('')+
      (h?compareHikes('Compare other Zion hikes',c.trails,h,path,
        t=>t.key==='watchman'?review({hike:t.key}).guidance:t.distance.text):'')+
      (h?'<p><a href="/hikes/zion.html">All Zion hikes</a></p>':'')+
      '<h2>Campgrounds</h2>'+c.records.map(x=>'<h3>'+esc(x.name)+'</h3><p>'+esc(x.description)+'</p>').join('')+
      '<h2>Agency sources</h2><ul>'+sources.map(([n,url])=>'<li><a href="'+esc(url)+'">'+esc(n)+'</a></li>').join('')+'</ul>'+foot);
    urls.push(canonical);
  }
  return {files,urls};
}
module.exports={build};
