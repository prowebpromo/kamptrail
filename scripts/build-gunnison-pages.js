'use strict';
const {helpers:{SITE,head,foot,esc}}=require('./build-state-pages.js');
const {catalog:c}=require('./gunnison-access.js');
const {encode}=require('../plan-stay.js');
const version=require('../package.json').version;
const path=h=>'hikes/gunnison'+(h?'-'+h.key:'')+'.html';
function build() {
  const files=new Map(), urls=[];
  for(const h of [null,...c.trails]){
    const canonical=SITE+'/'+path(h),name=h?h.name+' Trail at Curecanti':'Gunnison hikes for RV campers';
    const title=name+' | KampTrail';
    const question=h?'How far is the '+h.name+' Trail each way?':'Which Curecanti hikes are under two miles one way?';
    const answer=h?h.name+' is '+h.distance.text+'. '+(h.guidance||'Check the NPS trail map and current conditions before leaving.'):
      c.trails.filter(t=>parseFloat(t.distance.text)<2).map(t=>t.name+' ('+t.distance.text+')').join(', ')+'.';
    const selected=h?[h]:c.trails;
    const sources=[...c.sources,...selected.map(x=>[x.name,x.url]),...c.records.map(x=>[x.name,x.url])];
    const jsonld={'@context':'https://schema.org','@graph':[
      {'@type':'FAQPage',url:canonical,dateModified:c.verified,lastReviewed:c.verified,mainEntity:[
        {'@type':'Question',name:question,acceptedAnswer:{'@type':'Answer',text:answer}}]},
      {'@type':'Place',name:'Curecanti National Recreation Area',dateModified:c.verified},
      {'@type':'TouristTrip',name,dateModified:c.verified,url:canonical,description:answer,itinerary:{'@type':'Place',name:h?h.name:'Curecanti National Recreation Area'}}
    ]};
    const hash=encode({region:'gunnison',hikes:selected.map(x=>x.id)});
    files.set(path(h),head({title,description:answer,canonical,version,jsonld}).replace(' aria-current="page"','')+
      '<h1>'+esc(name)+'</h1><h2>'+esc(question)+'</h2><p>'+esc(answer)+'</p>'+
      '<p>Last verified '+c.verified+' · Inventory reviewed '+c.inventoryReviewed+'</p>'+
      '<p><a href="/#'+hash+'">Open in Plan a stay</a></p>'+
      '<p>'+esc(c.warning)+'</p><p>'+esc(c.reference)+'</p><p>Confirm fees and permits with NPS.</p>'+
      (h?[]:selected).map(x=>'<p><a href="/'+path(x)+'">'+esc(x.name)+'</a> · '+esc(x.distance.text)+' '+esc(x.guidance)+'</p>').join('')+
      (h?'<p><a href="/hikes/gunnison.html">All Gunnison hikes</a></p>':'')+
      '<h2>Campgrounds</h2>'+c.records.map(x=>'<h3>'+esc(x.name)+'</h3><p>'+esc(x.description)+'</p>').join('')+
      '<h2>Sources</h2><ul>'+sources.map(([n,url])=>'<li><a href="'+esc(url)+'">'+esc(n)+'</a></li>').join('')+'</ul>'+foot);
    urls.push(canonical);
  }
  return {files,urls};
}
module.exports={build};
