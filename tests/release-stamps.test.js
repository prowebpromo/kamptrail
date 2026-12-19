'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const S=require('../scripts/release-stamps.js');
const page=v=>`<head><meta name="kamptrail-version" content="${v}"></head>`,worker=c=>`const VERSION = '${c}';`;
test('changed app code with the old version or cache name stops publication (the 2.62.0 slip)',()=>{
  const before={index:page('2.61.0'),worker:worker('kt-v116')};
  assert.match(S.check({changed:['routes.js','data/campsites/destinations.json'],before,after:{index:page('2.61.0'),worker:worker('kt-v116')}}),/app version is still 2\.61\.0/);
  assert.match(S.check({changed:['routes.js'],before,after:{index:page('2.62.1'),worker:worker('kt-v116')}}),/cache name is still kt-v116/);
  assert.equal(S.check({changed:['routes.js'],before,after:{index:page('2.62.1'),worker:worker('kt-v118')}}),null);
  // Data-only refreshes keep the version.
  assert.equal(S.check({changed:['data/campsites/ridb-sites.json','release.json'],before,after:before}),null);
});
test('this release is stamped consistently',()=>{
  const index=fs.readFileSync('index.html','utf8'),pkg=require('../package.json');
  assert.equal(S.appVersion(index),pkg.version);
  assert.equal(S.cacheName(fs.readFileSync('service-worker.js','utf8')),'kt-v121');
  const stale=[...index.matchAll(/\?v=([0-9.]+)/g)].map(m=>m[1]).filter(v=>v!==pkg.version);
  assert.deepEqual(stale,[]);
});
test('a built package agrees with itself, and a stale asset query is caught',()=>{
  const os=require('node:os'),path=require('node:path');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'stamps-'));
  for(const f of ['index.html','service-worker.js','locale.js'])fs.copyFileSync(f,path.join(dir,f));
  // A source worker has no asset generation yet; only the release build stamps one.
  assert.match(S.packageStamps(dir).problem,/asset generation/);
  fs.writeFileSync(path.join(dir,'service-worker.js'),fs.readFileSync('service-worker.js','utf8').replace("const SHELL_DIGEST = 'source';","const SHELL_DIGEST = 'abc123def456';"));
  const ok=S.packageStamps(dir);
  assert.deepEqual(ok,{problem:null,version:require('../package.json').version,cache:'kt-v121',shell:'abc123def456'});
  fs.writeFileSync(path.join(dir,'index.html'),fs.readFileSync('index.html','utf8').replace('app.css?v='+require('../package.json').version,'app.css?v=2.61.0'));
  assert.match(S.packageStamps(dir).problem,/2\.61\.0/);
  fs.rmSync(dir,{recursive:true,force:true});
});

test('a data refresh that regenerates state pages keeps its version, app code does not',()=>{
  const worker=c=>`const VERSION = '${c}';\nconst SHELL = [\n  './','index.html','app.js','plan.html'\n];`;
  const before={index:page('2.62.1'),worker:worker('kt-v117')};
  assert.equal(S.check({changed:['camping/colorado/index.html','sitemap.xml','data/campsites/CO_merged.geojson','release.json'],before,after:before}),null);
  assert.match(S.check({changed:['plan.html'],before,after:before}),/app version is still/);
  assert.match(S.check({changed:['app.bundle.js'],before,after:before}),/app version is still/);
  assert.equal(S.check({changed:['vendor/x.js'],before,after:before}),null,'not in this shell list');
  assert.deepEqual(S.shellList(worker('kt-v117')),['index.html','app.js','plan.html']);
});
