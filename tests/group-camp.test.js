'use strict';
// 2.70.0: Scout and retreat camps stay listed with a warning. Names of places are not owners.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const DQ=require('../data-quality.js'),root=path.join(__dirname,'..');
const osm=(name,extra={})=>({id:'osm:way:1',osm_type:'way',osm_id:1,source:'openstreetmap',tourism:'camp_site',name,...extra}),kind=(name,extra)=>DQ.groupCamp(osm(name,extra))?.kind||null;
const feature=p=>({type:'Feature',geometry:{type:'Point',coordinates:[-90.3,37.6]},properties:p});
test('a Scout group or a church group as operator, a scout tag, or an organization in the name is labeled',()=>{
  for(const [name,extra,want,basis] of [['Camp Minsi',{operator:'BSA Minsi Trails Council'},'scout','operator'],['Abreu',{operator:'Philmont Scout Ranch'},'scout','operator'],['Camp Molly Lauman',{operator:"Girls Scouts of Ohio's Heartland"},'scout','operator'],
    ['Quaker Ridge',{scout:'yes'},'scout','tag'],['Bear Paw Scout Camp',{},'scout','name'],['Boy Scouts Camp Wah-Tut-Ca',{},'scout','name'],['Camp Trask BSA',{},'scout','name'],['Girl Scout Camp',{},'scout','name'],
    ['Darby Camp',{operator:'LDS Church'},'retreat','operator'],['Emmanuel Campgrounds',{operator:'Tri-County Baptist'},'retreat','operator'],['Arrowhead Bible Camp',{},'retreat','name'],['Asbury Hills Camp and Retreat Center',{},'retreat','name'],['YMCA Camp Kern',{},'retreat','name'],['Butcher Bend 4-H Camp',{},'retreat','name']])
    assert.deepEqual(DQ.groupCamp(osm(name,extra)),{kind:want,basis,public_access:'unconfirmed'},name);
});
test('places named after Scouts, churches or retreats are not labeled',()=>{
  for(const name of ['Scout Lake','Scout Mountain Campground','Boy Scout Point','Boy Scout Trail Camp',"Scout's Rest",'Scout Hollow Campground','Scouting Knob','Church Creek Shelter','Church Hill Dam (4)','Old Church Campground','Methodist Cove Campground','Moravian Falls Family Campground & Cabin Rentals',"Long's Retreat","Marlee's RV Retreat",'Mountain Retreat RV Park','Doe Bay Resort & Retreat','Meade State Park Boy Scout Campground','Brooks Memorial State Park Retreat Center'])assert.equal(kind(name),null,name);
});
test('a record that states public access, or a public operator, is not labeled',()=>{
  for(const access of ['yes','public','permissive'])assert.equal(kind('Bear Paw Scout Camp',{access}),null,access);
  for(const extra of [{operator:'United States Forest Service'},{'operator:type':'government'},{operator:'Kimble County'},{operator:'National Park Service'}])assert.equal(kind('Scout Camp',extra),null);
  assert.equal(kind('North Campgrounds',{operator:'Elkhart County 4-H Fairgrounds'}),null);
  for(const access of ['customers','permit',undefined])assert.equal(kind('Bear Paw Scout Camp',{access}),'scout','still unconfirmed for the public');
});
test('only the OpenStreetMap element itself is read',()=>{
  assert.equal(DQ.groupCamp({id:'ridb:1',source:'recreation.gov',name:'Boy Scout Camp'}),null);assert.equal(DQ.groupCamp(null),null);
});
test('a labeled camp stays listed, and only a camp its own record marks private is left out',()=>{
  const shown=DQ.normalizeFeature(feature(osm('Bear Paw Scout Camp')));assert.equal(shown.properties.camping_classification,'campsite');assert.equal(shown.properties.group_camp.public_access,'unconfirmed');
  assert.deepEqual(DQ.normalizeFeature(shown).properties.group_camp,shown.properties.group_camp,'the same on a second pass');
  for(const access of ['private','no'])assert.equal(DQ.normalizeFeature(feature(osm('Camp Gamble',{operator:'BSA',access}))),null);
  assert.equal(DQ.normalizeFeature(feature(osm('Pine Campground'))).properties.group_camp,undefined);
  assert.equal(DQ.normalizeFeature(feature(osm('Scout Lake',{group_camp:{kind:'scout'}}))).properties.group_camp,undefined,'a stale label does not stick');
});
test('the published index marks these camps, and every one is still there',()=>{
  const sites=JSON.parse(fs.readFileSync(path.join(root,'data/campsites/search-index.json'),'utf8')).sites,marked=sites.filter(s=>s.m.h);
  assert.ok(marked.length>0);assert.ok(marked.every(s=>['scout','retreat'].includes(s.m.h)&&s.id.startsWith('osm:')));
});
test('a state page row carries the warning',()=>{
  const code=fs.readFileSync(path.join(root,'scripts/build-state-pages.js'),'utf8');assert.match(code,/s\.m\.h \? '<br><small>Scout or group camp\. Public access not confirmed\.<\/small>'/);
});
