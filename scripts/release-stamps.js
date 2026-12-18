'use strict';
// Release stamps: the app version in index.html and the worker's shell cache name. Code or page changes must
// change both, so a returning visitor's worker installs a fresh shell instead of rewriting the one in use.
const appVersion=html=>(String(html).match(/<meta name="kamptrail-version" content="([^"]+)">/)||[])[1]||null;
const cacheName=worker=>(String(worker).match(/const VERSION = '([^']+)';/)||[])[1]||null;
const shellDigest=worker=>(String(worker).match(/const SHELL_DIGEST = '([^']+)';/)||[])[1]||null;
// App code: the worker's shell list plus root-level scripts and styles. Pages generated from data (state, service and
// rest-area pages) change with every data refresh and are not app code, so a data-only refresh keeps its version.
const shellList=worker=>{const m=String(worker).match(/const SHELL = \[([\s\S]*?)\];/);return m?[...m[1].matchAll(/'([^']+)'/g)].map(x=>x[1].replace(/^\.\//,'')).filter(Boolean):[];};
function check({changed,before,after}){
  const shell=new Set([...shellList(after.worker),'index.html','service-worker.js']);
  const code=(changed||[]).filter(f=>shell.has(f)||/^[^/]+\.(?:js|css)$/.test(f));
  if(!code.length)return null;
  const v0=appVersion(before.index),v1=appVersion(after.index),c0=cacheName(before.worker),c1=cacheName(after.worker);
  if(!v1||!c1)return 'The release has no app version or worker cache name';
  if(v0&&v0===v1)return `App files changed (${code.slice(0,3).join(', ')}${code.length>3?', …':''}) but the app version is still ${v1}`;
  if(c0&&c0===c1)return `App files changed but the worker cache name is still ${c1}`;
  return null;
}
// Every stamp in a built package: page meta, footer, asset queries, the French catalogue request and the worker.
function packageStamps(dir){
  const fs=require('node:fs'),path=require('node:path');
  const index=fs.readFileSync(path.join(dir,'index.html'),'utf8'),worker=fs.readFileSync(path.join(dir,'service-worker.js'),'utf8');
  const version=appVersion(index),cache=cacheName(worker);
  if(!version||!cache)return{problem:'The package has no app version or worker cache name',version,cache};
  const queries=[...index.matchAll(/\?v=([0-9][0-9.]*)/g)].map(m=>m[1]).filter(v=>v!==version);
  if(queries.length)return{problem:`Asset URLs carry ${[...new Set(queries)].join(', ')}, not ${version}`,version,cache};
  if(!index.includes(`>v${version}</a>`))return{problem:`The page footer does not show v${version}`,version,cache};
  const locale=fs.readFileSync(path.join(dir,'locale.js'),'utf8');
  if(!locale.includes(`const FR_VERSION = '${version}'`))return{problem:'locale.js requests another French catalogue version',version,cache};
  const shell=shellDigest(worker);
  if(!shell||shell==='source')return{problem:'The worker has no asset generation (SHELL_DIGEST)',version,cache};
  return{problem:null,version,cache,shell};
}
module.exports={check,appVersion,cacheName,shellDigest,packageStamps,shellList};
