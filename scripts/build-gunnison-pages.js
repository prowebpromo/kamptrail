'use strict';
const {compareHikes} = require('./hike-comparisons.js');
const {helpers:{SITE,head,foot,esc}}=require('./build-state-pages.js');
const {catalog:c}=require('./gunnison-access.js');
const {hikeCopy, sectionsHtml, campsHtml, recordHtml} = require('./hike-copy.js');
const {encode}=require('../plan-stay.js');
const version=require('../package.json').version;
// Limit the additional tap area to the six Curecanti guides.
const styles = `<style>
body a { display:inline-flex; align-items:center; min-height:44px; min-width:44px; max-width:100%; overflow-wrap:anywhere }
main .stay-link { background:#17452e; color:white; padding:8px 16px; border-radius:6px; font-weight:650 }
main .stay-link:focus-visible { outline-offset:4px }
main .sources { display:flex; flex-wrap:wrap; gap:0 20px; padding:0; list-style:none }
main .sources li { margin:0 }
</style>`;
const plain=s=>s.replace('Fifth-wheel parking eligibility UNKNOWN.','KampTrail has not confirmed whether fifth wheels may park there.');
const path=h=>'hikes/gunnison'+(h?'-'+h.key:'')+'.html';
function build() {
  const copy=hikeCopy('gunnison',c);
  const files=new Map(), urls=[];
  for(const h of [null,...c.trails]){
    const canonical=SITE+'/'+path(h),name=h?h.name+' Trail at Curecanti':'Gunnison hikes for RV campers';
    const title=name+' | KampTrail';
    const question=h?'How far is the '+h.name+' Trail each way?':'Which Curecanti hikes are under two miles one way?';
    const answer=h?h.name+' is '+h.distance.text+'. '+(plain(h.guidance)||'Check the NPS trail map and current conditions before leaving.'):
      c.trails.filter(t=>parseFloat(t.distance.text)<2).map(t=>t.name+' ('+t.distance.text+')').join(', ')+'.';
    const selected=h?[h]:c.trails;
    const sources=[...c.sources,...c.records.map(x=>[x.name,x.url])];
    const jsonld={'@context':'https://schema.org','@graph':[
      {'@type':'FAQPage',url:canonical,dateModified:c.verified,lastReviewed:c.verified,mainEntity:[
        {'@type':'Question',name:question,acceptedAnswer:{'@type':'Answer',text:answer}}]},
      {'@type':'WebPage',url:canonical,name,dateModified:c.verified,about:{'@type':'Place',name:'Curecanti National Recreation Area'}},
      {'@type':'TouristTrip',name,dateModified:c.verified,url:canonical,description:answer,itinerary:{'@type':'Place',name:h?h.name:'Curecanti National Recreation Area'}}
    ]};
    const hash=encode({region:'gunnison',hikes:selected.map(x=>x.id)});
    files.set(path(h),head({title,description:answer,canonical,version,jsonld}).replace(' aria-current="page"','').replace('</head>',styles+'</head>')+
      '<h1>'+esc(name)+'</h1><h2>'+esc(question)+'</h2><p>'+esc(answer)+'</p>'+
      '<p>Last verified '+c.verified+' · Inventory reviewed '+c.inventoryReviewed+'</p>'+
      '<p><a href="/#'+hash+'" class="stay-link">Open in Plan a stay</a></p>'+
      (h?'':'<h2>Trails</h2>')+
      (h?[]:selected).map(x=>'<p><a href="/'+path(x)+'">'+esc(x.name)+'</a> · '+esc(x.distance.text)+(x.guidance?'. '+esc(plain(x.guidance)):'')+'</p>').join('')+
      sectionsHtml(copy)+
      (h?compareHikes('Compare other Curecanti hikes',c.trails,h,path,
        t=>[t.distance.text,plain(t.guidance)].filter(Boolean).join('. ')):'')+
      (h?'<p><a href="/hikes/gunnison.html">All Gunnison hikes</a> <a href="/hikes/gunnison.html#campgrounds">Curecanti campgrounds for RVs</a></p>':campsHtml(copy,c)+'<p><a href="/hikes/">Hikes for RV campers in other regions</a></p>')+
      recordHtml(c)+
      '<h2>Sources</h2><ul class="sources">'+sources.map(([n,url])=>'<li><a href="'+esc(url)+'">'+esc(n)+'</a></li>').join('')+'</ul>'+foot);
    urls.push(canonical);
  }
  return {files,urls};
}
module.exports={build};
