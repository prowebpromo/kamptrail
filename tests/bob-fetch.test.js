'use strict';
// boondockorbust.com sometimes refuses a GitHub runner with HTTP 403. The dump review refresh and the guide check ask again.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {withRetries,DELAYS}=require('../scripts/bob-fetch.js'),{fetchFeed}=require('../scripts/build-dump-reviews.js');
const root=path.resolve(__dirname,'..');
const quiet=(waits=[])=>({log(){},sleep:async ms=>{waits.push(ms);}});
const answers=(...list)=>{let n=0;const next=async()=>{const a=list[Math.min(n++,list.length-1)];if(a instanceof Error)throw a;return new Response(a===200?'{"records":[]}':'no',{status:a,headers:{'content-type':'application/json'}});};next.calls=()=>n;return next;};

test('a refused request is tried again after a wait, and an answer ends the tries',async()=>{
  const waits=[],ask=answers(403,new Error('reset'),200);
  assert.equal((await withRetries(ask,quiet(waits))).status,200);assert.equal(ask.calls(),3);assert.deepEqual(waits,DELAYS.slice(0,2));
});
test('a lasting refusal is returned as it is, a lasting network fault is thrown, and a wrong page is never retried',async()=>{
  const refused=answers(403);assert.equal((await withRetries(refused,quiet())).status,403);assert.equal(refused.calls(),DELAYS.length+1);
  const down=answers(new Error('reset'));await assert.rejects(withRetries(down,quiet()),/reset/);assert.equal(down.calls(),DELAYS.length+1);
  for(const status of [200,301,400,404]){const once=answers(status===301?400:status);await withRetries(once,quiet());assert.equal(once.calls(),1);}
});
test('the dump review feed recovers from one refusal and still fails on a lasting one',async t=>{
  const real=global.fetch;t.after(()=>{global.fetch=real;});
  global.fetch=answers(403,200);assert.deepEqual(await fetchFeed(quiet()),{records:[]});
  global.fetch=answers(403);await assert.rejects(fetchFeed(quiet()),/HTTP 403/);
});

// The real check script against a stand-in for the host. Timers are cut so that the waits take no time.
function guides(host){
  const stub=`const real=setTimeout;global.setTimeout=(f,ms,...a)=>real(f,0,...a);AbortSignal.timeout=()=>undefined;
    const post=slug=>({id:slug.length,slug,status:'publish',link:'https://boondockorbust.com/resources/'+slug+'/'});let n=0;
    global.fetch=async url=>{n++;const api=String(url).includes('/wp-json/');const status=(${host})(api,n,String(url));
      return new Response(api?JSON.stringify([post('overnight-rv-parking-ohio'),post('i-80-overnight-rv-parking')]):'<h2 id="state-guides">',{status,headers:status===200?{'access-control-allow-origin':'*'}:{}});};`;
  return spawnSync(process.execPath,['-e',stub+"require('./scripts/acceptance/verify-overnight-guides.js')"],{cwd:root,encoding:'utf8'});
}
test('the guide check passes after a short refusal, asks for a new runner on a lasting one, and fails on a missing guide',()=>{
  assert.equal(guides('()=>200').status,0);
  assert.equal(guides('(api,n)=>n===1?403:200').status,0);
  assert.equal(guides('()=>403').status,75);
  assert.equal(guides('api=>api?200:403').status,75);
  assert.equal(guides("(api,n,url)=>api?200:url.includes('ohio')?404:200").status,1);
  assert.equal(guides("(api,n,url)=>api?200:url.includes('ohio')?404:403").status,1,'a missing guide outranks refusals');
});
