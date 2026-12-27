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
test('a public campground gets no warning when its operator is a Scout or church group',()=>{
  for(const [name,operator] of [['Eagle Nest Lake State Park Campground','Philmont Scout Ranch'],['NFS Cimarron Campground','Philmont Scout Ranch'],['Big Bend National Park Group Site','Boy Scouts of America'],['Lake County Park Camp','LDS Church']])assert.equal(kind(name,{operator}),null,name);
  // The public name counts. A public place in the operator's own name does not, and nearby Philmont camps keep the warning.
  for(const [name,operator] of [['Cimarron River Camp','Philmont Scout Ranch'],['McCrystal Creek Camp','Philmont Scout Ranch'],['Ponderosa Park Camp','Philmont Scout Ranch']])assert.equal(kind(name,{operator}),'scout',name);
  assert.equal(kind('Camp Pine',{scout:'yes'}),'scout');assert.equal(kind('Pine State Park Camp',{scout:'yes'}),null,'a public name comes before the scout tag');
});
test('a reviewed record loses the warning by exact id and name, and nothing around it does',()=>{
  const glcc={operator:'Green Lake Conference Center'},at=(id,name,extra)=>DQ.groupCamp({...osm(name,extra),id})?.kind||null;
  const michigan={operator:'Southern Michigan Conference of the Free Methodist Church of North America'};
  assert.equal(at('osm:way:150788633','Somerset Beach Campground',michigan),null);
  assert.equal(at('osm:node:2934996704','Covenant Hills Campground',{operator:'East Michigan Free Methodist Church'}),null);
  assert.equal(at('osm:way:263299361','Anderson Cabins & Camping',glcc),null);assert.equal(at('osm:way:263299354','Tower View Circle',glcc),null);
  for(const [id,name] of [['osm:way:263299355','Cedar Grove Circle'],['osm:way:263299359','Shady Oak Circle'],['osm:way:263299360','Meadowview Village'],['osm:way:326178692','Pine Meadow'],['osm:way:271032012','Camp Grow']])assert.equal(at(id,name,glcc),'retreat',name);
  assert.equal(at('osm:way:1','Somerset Beach Campground',michigan),'retreat','another record with the same name');
  assert.equal(at('osm:way:150788633','Somerset Youth Camp',michigan),'retreat','the same record under another name');
  assert.equal(DQ.normalizeFeature(feature({...osm('Somerset Beach Campground',{...michigan,access:'private'}),id:'osm:way:150788633',osm_id:150788633})),null,'a review never overrides a private mark');
});
test('the audit file matches the published labels and gives a source for every review',()=>{
  const lines=fs.readFileSync(path.join(root,'docs/audit/2.70.0-group-camps.csv'),'utf8').trim().split('\n').map(line=>[...line.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m=>m[1]!==undefined?m[1].replaceAll('""','"'):m[2]));
  const [head,...rows]=lines.map(cells=>cells),col=name=>head.indexOf(name);assert.equal(rows.length,750);
  const reviewed=rows.filter(r=>r[col('review_note')]);assert.equal(reviewed.length,15);
  for(const r of reviewed)assert.match(r[col('review_source')],/^https:\/\//,r[col('name')]);
  for(const r of rows)if(r[col('id')].startsWith('osm:')){
    const got=DQ.groupCamp({...osm(r[col('name')],{operator:r[col('operator')],scout:r[col('scout_tag')],access:r[col('access_tag')]}),id:r[col('id')]});
    if(r[col('basis')])assert.deepEqual([got?.kind,got?.basis],[r[col('label')],r[col('basis')]],r[col('name')]);
    else assert.equal(got,null,r[col('name')]);
  }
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
