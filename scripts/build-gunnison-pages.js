'use strict';
const {helpers:{SITE,head,foot,esc}}=require('./build-state-pages.js');
const {catalog:c}=require('./gunnison-access.js');
const {hikeCopy, sectionsHtml, trailsHtml, trailList, campsHtml, recordHtml} = require('./hike-copy.js');
const {encode}=require('../plan-stay.js');
const version=require('../package.json').version;
// Limit the additional tap area to the Curecanti guide.
const styles = `<style>
body a { display:inline-flex; align-items:center; min-height:44px; min-width:44px; max-width:100%; overflow-wrap:anywhere }
main .stay-link { background:#17452e; color:white; padding:8px 16px; border-radius:6px; font-weight:650 }
main .stay-link:focus-visible { outline-offset:4px }
main .sources { display:flex; flex-wrap:wrap; gap:0 20px; padding:0; list-style:none }
main .sources li { margin:0 }
</style>`;
const plain=s=>s.replace('Fifth-wheel parking eligibility UNKNOWN.','KampTrail has not confirmed whether fifth wheels may park there.');
// One guide for all five trails. The single-trail addresses redirect to its sections (hosting.htaccess).
function build() {
  const copy=hikeCopy('gunnison',c), canonical=SITE+'/hikes/gunnison.html', name='Gunnison hikes for RV campers', title=name+' | KampTrail';
  const question='How long are the Curecanti hikes, and what limits an RV nearby?';
  const miles=c.trails.map(t=>parseFloat(t.distance.text)).sort((a,b)=>a-b);
  const answer='The five trails run '+miles[0].toFixed(1)+' to '+miles.at(-1).toFixed(1)+' miles one way. NPS bars vehicles over 22 ft, trailers included, on East Portal Road. Fifth-wheel fit is not confirmed.';
  const trails=c.trails.map(t=>({...t,url:t.url||c.sources.find(([n])=>n==='Hikes')[1],hash:encode({region:'gunnison',hikes:[t.id]}),
    text:['Distance: '+t.distance.text,plain(t.guidance||'')||'Check the NPS trail map and current conditions before leaving.']}));
  const sources=[...c.sources,...c.records.map(x=>[x.name,x.url])];
  const jsonld={'@context':'https://schema.org','@graph':[
    {'@type':'FAQPage',url:canonical,dateModified:c.verified,lastReviewed:c.verified,mainEntity:[
      {'@type':'Question',name:question,acceptedAnswer:{'@type':'Answer',text:answer}}]},
    {'@type':'WebPage',url:canonical,name,dateModified:c.verified,about:{'@type':'Place',name:'Curecanti National Recreation Area'}},
    {'@type':'TouristTrip',name,dateModified:c.verified,url:canonical,description:answer,itinerary:{'@type':'Place',name:'Curecanti National Recreation Area'}},
    trailList(canonical,trails)
  ]};
  const html=head({title,description:answer,canonical,version,jsonld,image:SITE+'/media/gunnison-hikes.png'}).replace(' aria-current="page"','').replace('</head>',styles+'</head>')+
    '<h1>'+esc(name)+'</h1><h2>'+esc(question)+'</h2><p>'+esc(answer)+'</p>'+
    '<p>Last verified '+c.verified+' · Inventory reviewed '+c.inventoryReviewed+'</p>'+
    '<p><a href="/#'+encode({region:'gunnison',hikes:c.trails.map(x=>x.id)})+'" class="stay-link">Open in Plan a stay</a></p>'+
    trailsHtml(trails)+sectionsHtml(copy)+campsHtml(copy,c)+'<p><a href="/hikes/">Hikes for RV campers in other regions</a></p>'+recordHtml(c)+
    '<h2>Sources</h2><ul class="sources">'+sources.map(([n,url])=>'<li><a href="'+esc(url)+'">'+esc(n)+'</a></li>').join('')+'</ul>'+foot;
  return {files:new Map([['hikes/gunnison.html',html]]),urls:[canonical],trails};
}
module.exports={build};
