'use strict';
const {helpers:{SITE,head,foot,esc}}=require('./build-state-pages.js');
const {catalog:c,review}=require('./moab-access.js');
const {hikeCopy, sectionsHtml, trailsHtml, trailList, campsHtml, recordHtml} = require('./hike-copy.js');
const {encode}=require('../plan-stay.js');
const version=require('../package.json').version;
const plain=s=>s.replace('Separate distance UNKNOWN','Separate distance not confirmed')
  .replace('Vehicle eligibility and parking entrance UNKNOWN.','KampTrail has not confirmed which vehicles may park there or which entrance to use.');
// One guide for all five trails. The single-trail addresses redirect to its sections (hosting.htaccess).
function build() {
  const copy=hikeCopy('moab',c), canonical=SITE+'/hikes/moab.html', name='Moab hikes for RV campers', title=name+' | KampTrail';
  const question='Where should I park for these five Arches hikes?';
  const answer='Use Devils Garden for Landscape Arch, Wolfe Ranch for Delicate Arch and The Windows for the other three hikes. Leave oversized vehicles in town or at the visitor center as NPS recommends.';
  const trails=c.trails.map(t=>({...t,hash:encode({region:'moab',hikes:[t.id]}),
    text:['Distance: '+plain(t.distance.text),plain(review({key:t.key}).guidance)]}));
  const sources=[...c.sources,...c.trails.map(x=>[x.name,x.url]),...c.records.map(x=>[x.name,x.url])];
  const image=SITE+'/media/moab-parking.png';
  const jsonld={'@context':'https://schema.org','@graph':[
    {'@type':'FAQPage',url:canonical,dateModified:c.verified,lastReviewed:c.verified,mainEntity:[
      {'@type':'Question',name:question,acceptedAnswer:{'@type':'Answer',text:answer}}]},
    {'@type':'WebPage',url:canonical,name,image,dateModified:c.verified,about:{'@type':'Place',name:'Arches National Park'}},
    {'@type':'TouristTrip',name,dateModified:c.verified,url:canonical,description:answer,itinerary:{'@type':'Place',name:'Arches National Park'}},
    trailList(canonical,trails)
  ]};
  const html=head({title,description:answer,canonical,version,jsonld,image}).replace(' aria-current="page"','')+
    '<h1>'+esc(name)+'</h1><h2>'+esc(question)+'</h2><p>'+esc(answer)+'</p>'+
    '<p>Last verified '+c.verified+' · Inventory reviewed '+c.inventoryReviewed+'</p>'+
    '<p><a href="/#'+encode({region:'moab',hikes:c.trails.map(x=>x.id)})+'">Open in Plan a stay</a></p>'+
    trailsHtml(trails)+sectionsHtml(copy)+campsHtml(copy,c)+'<p><a href="/hikes/">Hikes for RV campers in other regions</a></p>'+recordHtml(c)+
    '<h2>Agency sources</h2><ul>'+sources.map(([n,url])=>'<li><a href="'+esc(url)+'">'+esc(n)+'</a></li>').join('')+'</ul>'+foot;
  return {files:new Map([['hikes/moab.html',html]]),urls:[canonical],trails};
}
module.exports={build};
