'use strict';
const {helpers:{SITE,head,foot,esc}}=require('./build-state-pages.js');
const {catalog:c,review}=require('./zion-access.js');
const {hikeCopy, sectionsHtml, trailsHtml, trailList, campsHtml, recordHtml} = require('./hike-copy.js');
const {encode}=require('../plan-stay.js');
const version=require('../package.json').version;
const extra={'canyon-overlook':'KampTrail has not confirmed the entrance to the north lot.',riverside:'Over 19 ft beyond Zion Lodge requires authorization.'};
// One guide for all five trails. The single-trail addresses redirect to its sections (hosting.htaccess).
function build() {
  const copy=hikeCopy('zion',c), canonical=SITE+'/hikes/zion.html', name='Zion hikes for RV campers', title=name+' | KampTrail';
  const question='Can I drive an RV to every Zion trailhead?';
  const answer='No. Use the Visitor Center for pedestrian access to Pa\'rus. During shuttle service, start the Grotto Trail at stop 5 and Riverside Walk at stop 9. Watchman Trail is closed pending repairs.';
  const description='How RV campers reach Pa\'rus, Watchman, Grotto, Riverside Walk and Canyon Overlook, with vehicle size limits on the Zion-Mt. Carmel Highway and campground closure dates.';
  // The planner answers for one travel date. This page has no date, so it points to its own shuttle section.
  const trails=c.trails.map(t=>({...t,hash:encode({region:'zion',hikes:[t.id]}),
    text:['Distance: '+t.distance.text,[review({hike:t.key}).guidance.replace(' Shuttle schedule UNKNOWN for this date.',' Shuttle dates are listed below.'),extra[t.key]].filter(Boolean).join(' ')]}));
  const sources=[...c.sources,...c.trails.map(x=>[x.name,x.url]),...c.records.map(x=>[x.name,x.url])];
  const jsonld={'@context':'https://schema.org','@graph':[
    {'@type':'FAQPage',url:canonical,dateModified:c.verified,lastReviewed:c.verified,mainEntity:[
      {'@type':'Question',name:question,acceptedAnswer:{'@type':'Answer',text:answer}}]},
    {'@type':'Place',name:'Zion National Park'},
    {'@type':'TouristTrip',name,url:canonical,description,itinerary:{'@type':'Place',name:'Zion National Park'}},
    trailList(canonical,trails)
  ]};
  const html=head({title,description,canonical,version,jsonld,image:SITE+'/media/zion-shuttle-stops.png'}).replace(' aria-current="page"','')+
    '<h1>'+esc(name)+'</h1><h2>'+esc(question)+'</h2><p>'+esc(answer)+'</p>'+
    '<p>Last verified '+c.verified+' · Inventory reviewed '+c.inventoryReviewed+'</p>'+
    '<p><a href="/#'+encode({region:'zion',hikes:c.trails.map(x=>x.id)})+'">Open in Plan a stay</a></p>'+
    trailsHtml(trails)+sectionsHtml(copy)+campsHtml(copy,c)+'<p><a href="/hikes/">Hikes for RV campers in other regions</a></p>'+recordHtml(c)+
    '<h2>Agency sources</h2><ul>'+sources.map(([n,url])=>'<li><a href="'+esc(url)+'">'+esc(n)+'</a></li>').join('')+'</ul>'+foot;
  return {files:new Map([['hikes/zion.html',html]]),urls:[canonical],trails};
}
module.exports={build};
