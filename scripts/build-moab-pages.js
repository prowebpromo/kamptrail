'use strict';
const {compareHikes} = require('./hike-comparisons.js');
const {helpers:{SITE,head,foot,esc}}=require('./build-state-pages.js');
const {catalog:c,review}=require('./moab-access.js');
const {encode}=require('../plan-stay.js');
const version=require('../package.json').version;
const path=h=>'hikes/moab'+(h?'-'+h.key:'')+'.html';
function build() {
  const files=new Map(), urls=[];
  for(const h of [null,...c.trails]){
    const canonical=SITE+'/'+path(h),name=h?h.name+' at Moab':'Moab hikes for RV campers';
    const title=name+' | KampTrail';
    const question=h?'Where should I park for '+h.name+'?':'Where should I park for these five Arches hikes?';
    const answer=h?review({key:h.key}).guidance:
      'Use Devils Garden for Landscape Arch, Wolfe Ranch for Delicate Arch and The Windows for the other three hikes. Leave oversized vehicles in town or at the visitor center as NPS recommends.';
    const description=h?h.name+' in Arches National Park · '+h.distance.text+'. Check trailhead parking and RV limits. Vehicle fit is unverified.':answer;
    const selected=h?[h]:c.trails;
    const sources=[...c.sources,...selected.map(x=>[x.name,x.url]),...c.records.map(x=>[x.name,x.url])];
    const image=h?undefined:SITE+'/media/moab-parking.png';
    const jsonld={'@context':'https://schema.org','@graph':[
      {'@type':'FAQPage',url:canonical,dateModified:c.verified,lastReviewed:c.verified,mainEntity:[
        {'@type':'Question',name:question,acceptedAnswer:{'@type':'Answer',text:answer}}]},
      {'@type':'WebPage',url:canonical,name,image,dateModified:c.verified,about:{'@type':'Place',name:'Arches National Park'}},
      {'@type':'TouristTrip',name,dateModified:c.verified,url:canonical,description,itinerary:{'@type':'Place',name:h?h.name:'Arches National Park'}}
    ]};
    const hash=encode({region:'moab',hikes:selected.map(x=>x.id)});
    files.set(path(h),head({title,description,canonical,version,jsonld,image}).replace(' aria-current="page"','')+
      '<h1>'+esc(name)+'</h1>'+(h?'<p>'+esc(h.distance.text)+'</p>':'')+'<h2>'+esc(question)+'</h2><p>'+esc(answer)+'</p>'+
      '<p>Last verified '+c.verified+' · Inventory reviewed '+c.inventoryReviewed+'</p>'+
      '<p><a href="/#'+hash+'">Open in Plan a stay</a></p>'+
      '<p>'+esc(c.warning)+'</p><p>'+esc(c.reference)+'</p><p>Confirm fees and permits with NPS.</p>'+
      (h?[]:selected).map(x=>'<p><a href="/'+path(x)+'">'+esc(x.name)+'</a> · '+esc(x.distance.text)+'</p>').join('')+
      (h?compareHikes('Compare other Arches hikes',c.trails,h,path,
        t=>t.distance.text+(t.lot===h.lot?' · Same parking area':'')):'')+
      (h?'<p><a href="/hikes/moab.html">All Moab hikes</a></p>':'')+
      '<h2>Campgrounds</h2>'+c.records.map(x=>'<h3>'+esc(x.name)+'</h3><p>'+esc(x.description)+'</p>').join('')+
      '<h2>Agency sources</h2><ul>'+sources.map(([n,url])=>'<li><a href="'+esc(url)+'">'+esc(n)+'</a></li>').join('')+'</ul>'+foot);
    urls.push(canonical);
  }
  return {files,urls};
}
module.exports={build};
