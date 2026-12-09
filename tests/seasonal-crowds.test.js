'use strict';
// R7 seasonal crowds and fullness: the seasonal panel text, checked against the client helper and against the real
// PHP endpoints with an isolated database (tests/helpers/php-harness.js). Covers insufficient samples, season
// boundaries, edits and removals, and the stated scale direction.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const H=require('./helpers/php-harness.js');
const D=require('../community-discovery.js');
const root=path.resolve(__dirname,'..');
const group=(scores,count,date,season)=>({values:{scores,...(season?{season}:{})},count,latest_visit:date});
const rows=text=>text.split('\n');
const CROWD_SCALE=' · 1 = not crowded, 5 = very crowded',FULL_SCALE=' · 1 = nearly empty, 5 = completely full';

test('the seasonal panel lists crowds and fullness with counts and keeps the other new axes out',()=>{
 assert.deepEqual(D.SEASONAL_SCORES,['quietness','shade','comfort','crowds','fullness']);
 assert.deepEqual(D.HIGHER_IS_MORE,['crowds','fullness']);
 for(const k of D.HIGHER_IS_MORE)assert.ok(D.SEASONAL_SCORES.includes(k)&&D.SCORES[k],k);
 const text=D.seasonalText(D.seasonalScores([group({crowds:4,fullness:5,quietness:3,noise_day:2,noise_night:2,cleanliness:5},3,'2026-07-10')]));
 assert.deepEqual(rows(text),[
  'Summer (Jun–Aug) · Quietness: 3.0/5 · 3 explicit ratings · visits 2026-07-10 to 2026-07-10',
  'Summer (Jun–Aug) · Crowds (how crowded it felt): 4.0/5 · 3 explicit ratings · visits 2026-07-10 to 2026-07-10'+CROWD_SCALE,
  'Summer (Jun–Aug) · Fullness (camping spaces occupied): 5.0/5 · 3 explicit ratings · visits 2026-07-10 to 2026-07-10'+FULL_SCALE,
 ]);
 assert.doesNotMatch(text,/Quietness by day|Quietness by night|Cleanliness/,'day and night noise and cleanliness are not seasonal rows');
});

test('the scale direction is stated on crowds and fullness rows only, including below the minimum sample',()=>{
 const text=D.seasonalText(D.seasonalScores([group({crowds:5,shade:4},1,'2026-01-15')]));
 const crowds=rows(text).find(r=>r.includes('Crowds')),shade=rows(text).find(r=>r.includes('Shade'));
 assert.equal(crowds,'Winter (Dec–Feb) · Crowds (how crowded it felt): insufficient evidence · 1 explicit rating · visits 2026-01-15 to 2026-01-15'+CROWD_SCALE);
 assert.doesNotMatch(shade,/1 = /,'aspects where 5 is better carry no scale suffix');
});

test('minimum sample: 2 ratings show only a count, 3 show the average, and seasons never pool',()=>{
 const two=D.seasonalText(D.seasonalScores([group({crowds:2,fullness:3},1,'2026-07-01'),group({crowds:4,fullness:5},1,'2026-08-31')]));
 assert.match(two,/Crowds \(how crowded it felt\): insufficient evidence · 2 explicit ratings · visits 2026-07-01 to 2026-08-31/);
 assert.match(two,/Fullness \(camping spaces occupied\): insufficient evidence · 2 explicit ratings/);
 assert.doesNotMatch(two,/\d\.\d\/5/,'no average below the minimum');
 const three=D.seasonalText(D.seasonalScores([group({crowds:2},1,'2026-07-01'),group({crowds:4},1,'2026-08-31'),group({crowds:5},1,'2025-06-01')]));
 assert.match(three,/Summer \(Jun–Aug\) · Crowds \(how crowded it felt\): 3\.7\/5 · 3 explicit ratings · visits 2025-06-01 to 2026-08-31/);
 // Two summer ratings and two fall ratings are four ratings, but neither season reaches three.
 const split=D.seasonalText(D.seasonalScores([group({fullness:5},2,'2026-08-31'),group({fullness:1},2,'2026-09-01')]));
 assert.equal(rows(split).length,2);for(const r of rows(split))assert.match(r,/insufficient evidence · 2 explicit ratings/);
});

test('season boundaries: month edges, a confirmed adjacent season, and a non-adjacent or undated one',()=>{
 const season=(date,chosen)=>Object.keys(D.seasonalScores([group({crowds:3},1,date,chosen)]));
 assert.deepEqual(season('2026-02-28'),['winter']);assert.deepEqual(season('2026-03-01'),['spring']);
 assert.deepEqual(season('2026-05-31'),['spring']);assert.deepEqual(season('2026-06-01'),['summer']);
 assert.deepEqual(season('2026-08-31'),['summer']);assert.deepEqual(season('2026-09-01'),['fall']);
 assert.deepEqual(season('2026-11-30'),['fall']);assert.deepEqual(season('2026-12-01'),['winter']);
 assert.deepEqual(season('2026-03-01','winter'),['winter'],'a stay that began in February may be rated as winter');
 assert.deepEqual(season('2026-03-01','summer'),['summer'],'the following season is adjacent too');
 assert.deepEqual(season('2026-03-01','fall'),['spring'],'a non-adjacent stored season falls back to the visit date');
 assert.deepEqual(season('','summer'),[],'no visit date, no season');
 assert.deepEqual(season('2026-02-30','winter'),[],'an invalid calendar date enters no season');
 const text=D.seasonalText(D.seasonalScores([group({crowds:4},3,'2026-03-01','winter'),group({crowds:1},3,'2026-03-02')]));
 assert.match(text,/Winter \(Dec–Feb\) · Crowds \(how crowded it felt\): 4\.0\/5 · 3 explicit ratings/);
 assert.match(text,/Spring \(Mar–May\) · Crowds \(how crowded it felt\): 1\.0\/5 · 3 explicit ratings/);
});

test('Spanish and French show the seasonal crowds and fullness rows and the panel sentence with the scale direction',()=>{
 const load=code=>{const c={Intl,Date,localStorage:{getItem:()=>code,setItem(){}},module:{exports:{}}};c.window=c;vm.runInNewContext(fs.readFileSync(path.join(root,'locale-'+code+'.js'),'utf8')+'\n'+fs.readFileSync(path.join(root,'locale.js'),'utf8'),c);vm.runInNewContext(fs.readFileSync(path.join(root,'community-discovery.js'),'utf8'),c);return c;};
 const sentence='Crowds and fullness: 5 is more crowded or fuller. Other aspects: 5 is the better experience.';
 assert.ok(fs.readFileSync(path.join(root,'community.js'),'utf8').includes('t("'+sentence+'")'),'the seasonal panel states the direction');
 const es=load('es'),fr=load('fr');
 const groups=[group({crowds:4,fullness:2},3,'2026-07-10')];
 const esText=es.KampTrailDiscovery.seasonalText(es.KampTrailDiscovery.seasonalScores(groups)),frText=fr.KampTrailDiscovery.seasonalText(fr.KampTrailDiscovery.seasonalScores(groups));
 assert.match(esText,/Afluencia \(cuánta gente sentiste\): 4\.0\/5 · valoraciones explícitas: 3 · visitas del 2026-07-10 al 2026-07-10 · 1 = sin aglomeración, 5 = muy concurrido/);
 assert.match(esText,/Ocupación \(espacios de acampada ocupados\): 2\.0\/5 .* · 1 = casi vacío, 5 = completamente lleno/);
 assert.match(frText,/Affluence \(impression de foule\) : 4\.0\/5 · évaluations explicites : 3 · visites du 2026-07-10 au 2026-07-10 · 1 = pas de foule, 5 = très bondé/);
 assert.match(frText,/Remplissage \(emplacements occupés\) : 2\.0\/5 .* · 1 = presque vide, 5 = complet/);
 for(const c of [es,fr]){const said=c.KampTrailI18n.t(sentence);assert.notEqual(said,sentence);assert.match(said,/5/);}
});

const site='usfs:r7-seasonal';
const base={action:'submit',campsite_id:site,campsite_name:'R7 seasonal fixture',display_name:'Harness camper',rating:'4',body:'Firsthand harness visit report for the seasonal crowd rows.',visited_on:'2026-07-10',rig:'',firsthand:'1',elapsed_ms:'8000'};
const obs=(o,extra={})=>({...base,...extra,observations:JSON.stringify(o)});

test('seasonal rows follow the published reviews through the API: threshold, boundary stay, edit, hide and delete',{skip:!H.capable},async()=>{
 const e=await H.start({port:18951});try{
  const panel=async()=>{const v=await e.get('/api/community.php?site='+encodeURIComponent(site));return {v,text:D.seasonalText(v.seasonal_scores)};};
  const submit=async(o,extra)=>{const r=await e.post(obs(o,extra));assert.equal(r.status,201);return r.json();};
  assert.match((await panel()).text,/Unreported stays unknown/,'nothing published yet');
  const a=await submit({scores:{crowds:2,fullness:5}}),b=await submit({scores:{crowds:4,fullness:4}},{visited_on:'2026-08-31'});
  // Pending reviews never reach the seasonal panel.
  assert.match((await panel()).text,/Unreported stays unknown/);
  await e.publish(a.id);await e.publish(b.id);
  let p=await panel();
  assert.match(p.text,/Summer \(Jun–Aug\) · Crowds \(how crowded it felt\): insufficient evidence · 2 explicit ratings · visits 2026-07-10 to 2026-08-31 · 1 = not crowded, 5 = very crowded/);
  assert.match(p.text,/Summer \(Jun–Aug\) · Fullness \(camping spaces occupied\): insufficient evidence · 2 explicit ratings .* · 1 = nearly empty, 5 = completely full/);
  // A third summer rating reaches the minimum. A spring-dated stay confirmed as summer counts in summer.
  const c=await submit({scores:{crowds:3,fullness:3},season:'summer'},{visited_on:'2026-05-31'});await e.publish(c.id);
  p=await panel();
  assert.match(p.text,/Summer \(Jun–Aug\) · Crowds \(how crowded it felt\): 3\.0\/5 · 3 explicit ratings · visits 2026-05-31 to 2026-08-31/);
  assert.match(p.text,/Summer \(Jun–Aug\) · Fullness \(camping spaces occupied\): 4\.0\/5 · 3 explicit ratings/);
  assert.doesNotMatch(p.text,/Spring/,'the boundary stay is not counted in its visit-date season as well');
  // The client's own aggregation of the discovery feed agrees with the server sums the panel shows.
  const disc=await e.get('/api/community-discovery.php');assert.deepEqual(D.seasonalScores(disc.sites[site].observations),p.v.seasonal_scores);
  // Edit: the review returns to pending, so the season drops below the minimum until it is approved again.
  assert.equal((await e.post(obs({scores:{crowds:5,fullness:null},season:null},{action:'edit',visited_on:'2026-05-31'}),c.token)).status,200);
  p=await panel();assert.match(p.text,/Crowds \(how crowded it felt\): insufficient evidence · 2 explicit ratings/);assert.doesNotMatch(p.text,/3\.0\/5/);
  // Approved again with fullness cleared and the confirmed season cleared: crowds moves to spring, fullness loses the rating.
  await e.publish(c.id);p=await panel();
  assert.match(p.text,/Spring \(Mar–May\) · Crowds \(how crowded it felt\): insufficient evidence · 1 explicit rating · visits 2026-05-31 to 2026-05-31/);
  assert.match(p.text,/Summer \(Jun–Aug\) · Fullness \(camping spaces occupied\): insufficient evidence · 2 explicit ratings/);
  assert.doesNotMatch(p.text,/Spring \(Mar–May\) · Fullness/,'a cleared score leaves no seasonal row');
  // Hiding a review removes its ratings; restoring it brings them back.
  await e.admin({do:'community_review',review_id:a.id,status:'hidden'});p=await panel();
  assert.match(p.text,/Summer \(Jun–Aug\) · Crowds \(how crowded it felt\): insufficient evidence · 1 explicit rating · visits 2026-08-31 to 2026-08-31/);
  await e.admin({do:'community_review',review_id:a.id,status:'published'});p=await panel();
  assert.match(p.text,/Summer \(Jun–Aug\) · Crowds \(how crowded it felt\): insufficient evidence · 2 explicit ratings/);
  // Author deletion removes the review and its seasonal contribution for good.
  assert.equal((await e.post({action:'delete'},b.token)).status,200);p=await panel();
  assert.match(p.text,/Summer \(Jun–Aug\) · Crowds \(how crowded it felt\): insufficient evidence · 1 explicit rating · visits 2026-07-10 to 2026-07-10/);
  assert.match(p.text,/Summer \(Jun–Aug\) · Fullness \(camping spaces occupied\): insufficient evidence · 1 explicit rating/);
  for(const id of [a,c])assert.equal((await e.post({action:'delete'},id.token)).status,200);
  assert.match((await panel()).text,/Unreported stays unknown/,'all removed: the panel is empty again, not zero');
 }finally{e.close();}
});
