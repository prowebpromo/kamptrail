'use strict';
// 2.71.0: reviewed links from a retired listing to the current one.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const History=require('../listing-history.js'),{check,checkFiles}=require('../scripts/check-replacements.js');
const row=(old_id,new_id,more={})=>({old_id,new_id,verified_by:'A reviewer',verified_at:'2026-12-27',source_note:'Same edit',...more});
const list=(...replacements)=>({version:1,replacements});
const old=id=>({id,legacy_ids:['alias:'+id],name:'Old camp',lat:43,lng:-75,states:['NY'],source_dates:[],source_urls:[],reason:'source_absent_latest_feed',archived_at:'2026-12-27T00:00:00Z'});
const published={index:{sites:[{id:'new',legacy_ids:['new-alias']}]},history:{version:1,listings:[old('a'),old('b')]},merges:{merges:[]}};

test('a row needs both ids, a reviewer, a real date and a note',()=>{
  assert.equal(History.validateReplacements(list(row('a','new'))).replacements.length,1);
  for(const bad of [{old_id:''},{new_id:'has space'},{verified_by:' '},{verified_at:'2026-02-31'},{verified_at:undefined},{source_note:''}])assert.throws(()=>History.validateReplacements(list(row('a','new',bad))),/Invalid replacement/);
  for(const bad of [null,{},{version:2,replacements:[]},{version:1,replacements:{}}])assert.throws(()=>History.validateReplacements(bad),/Invalid replacement list/);
});
test('no self link, loop, chain or second replacement',()=>{
  assert.throws(()=>History.validateReplacements(list(row('a','a'))),/itself replaced/);
  assert.throws(()=>History.validateReplacements(list(row('a','b'),row('b','a'))),/itself replaced/);
  assert.throws(()=>History.validateReplacements(list(row('a','b'),row('b','new'))),/itself replaced/);
  assert.throws(()=>History.validateReplacements(list(row('a','new'),row('a','other'))),/more than once/);
});
test('the old id is historical, the new one is a listing, and the older ledger agrees',()=>{
  assert.deepEqual(check(list(row('a','new'),row('b','new-alias')),published),{links:2,waiting:[]});
  assert.throws(()=>check(list(row('new','x')),published),/not a historical listing/);
  assert.throws(()=>check(list(row('a','nowhere')),published),/not a listing/);
  const merges={merges:[{absorbed:'a',host:'other'}]};
  assert.throws(()=>check(list(row('a','new')),{...published,merges}),/identity-merges\.json/);
});
test('a replacement that later retires stops the link, not the weekly refresh',()=>{
  assert.deepEqual(check(list(row('a','b')),published),{links:0,waiting:['b']});
});
test('the published list passes, and the release checks and ships it',()=>{
  const data=JSON.parse(fs.readFileSync('data/campsites/replacements.json','utf8')),result=checkFiles('data/campsites');
  assert.equal(result.links+result.waiting.length,data.replacements.length);
  for(const item of data.replacements)assert.match(item.source_url,/^https:\/\/www\.openstreetmap\.org\/changeset\/\d+$/);
  const release=fs.readFileSync('scripts/build-release.js','utf8');
  assert.match(release,/check-replacements\.js'\)\.checkFiles/);assert.match(release,/'replacements\.json'/);
});
test('no published page or script links to a retired listing',()=>{
  const retired=History.reservedIds(JSON.parse(fs.readFileSync('data/campsites/withdrawn.json','utf8')));
  for(const file of fs.readdirSync('.').filter(name=>/\.(html|js|xml)$/.test(name)))
    for(const m of fs.readFileSync(file,'utf8').matchAll(/#site=([^"'&\s<]+)/g))assert.ok(!retired.has(decodeURIComponent(m[1].replace(/%(?![0-9A-F]{2})/gi,'%25'))),file+' links to '+m[1]);
});
