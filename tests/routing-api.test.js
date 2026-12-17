'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const{spawn,spawnSync,execFileSync}=require('node:child_process');const root=path.resolve(__dirname,'..');
const capable=spawnSync('php',['-r','exit(extension_loaded("pdo_sqlite")?0:1);']).status===0;if(process.env.KT_REQUIRE_PHP==='1'&&!capable)throw new Error('Routing API tests require PHP PDO SQLite.');
test('fixed-provider routing: validation, migration, geometry, rate limits, and no stored coordinates',{skip:!capable},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kt-route-')),config=path.join(dir,'config.php');const dsn=process.env.KT_TEST_MYSQL_DSN||'sqlite:'+path.join(dir,'test.sqlite');
 fs.writeFileSync(config,`<?php return ['db'=>['dsn'=>${JSON.stringify(dsn)},'user'=>'root','pass'=>'test-only'],'ip_salt'=>'test-only'];`,{mode:0o600});
 const sql=s=>execFileSync('php',['-r',`$c=require ${JSON.stringify(config)};$p=new PDO($c['db']['dsn'],$c['db']['user'],$c['db']['pass']);${s}`],{encoding:'utf8'});
 if(process.env.KT_TEST_MYSQL_DSN)sql("$p->exec('DROP TABLE IF EXISTS routing_events');$p->exec('DROP TABLE IF EXISTS routing_state');try{$p->exec(\"DELETE FROM schema_migrations WHERE version='003_routing'\");}catch(PDOException $e){}");
 let mode='ok',requests=[];const upstream=http.createServer((req,res)=>{requests.push({url:req.url,ua:req.headers['user-agent']});res.setHeader('Content-Type','application/json');if(mode==='bad')return res.end('{');if(mode==='none')return res.end(JSON.stringify({code:'NoRoute'}));const route={geometry:{type:'LineString',coordinates:[[-105,40],[-105,40.5],[-104,41]]},distance:200000,duration:7200,legs:[{distance:200000,duration:7200,annotation:{distance:mode==='unaligned'?[100000]:[100000,100000]}}]};res.end(JSON.stringify({code:'Ok',routes:[route]}));});await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
 const p=spawn('php',['-S','127.0.0.1:18908','-t',root],{env:{...process.env,KAMPTRAIL_CONFIG:config,KAMPTRAIL_TEST_ROUTER:`http://127.0.0.1:${upstream.address().port}/`},stdio:'ignore'});const base='http://127.0.0.1:18908';const post=(points,headers={})=>fetch(base+'/api/route.php',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({points})});
 try{
  for(let i=0;i<60;i++){try{await fetch(base+'/api/health.php');break;}catch{await new Promise(r=>setTimeout(r,100));}}
  assert.equal((await fetch(base+'/api/route.php')).status,405);assert.equal((await post([[0,0],[1,1]],{Origin:'https://wrong.example'})).status,403);
  for(const pts of [null,[],[[0,0]],[[181,0],[1,1]],[[1,86],[1,1]],Array(27).fill([1,1]),[['no',1],[1,1]]])assert.equal((await post(pts)).status,422);
  assert.equal((await post([[-105,40],[-104,41]])).status,503);assert.equal(requests.length,0);
  sql(`require ${JSON.stringify(path.join(root,'api/_lib/bootstrap.php'))};kt_migrate($p);`);
  let r=await post([[-105,40],[-104,41]]);assert.equal(r.status,200);const d=await r.json();assert.equal(d.route.geometry.coordinates.length,3);assert.deepEqual(d.route.leg_ends,[2]);assert.equal(d.route.distance,200000);assert.match(d.route.calculated_at,/^\d{4}-/);assert.match(requests[0].ua,/KampTrail/);assert.match(requests[0].url,/overview=full/);assert.match(requests[0].url,/annotations=distance/);
  assert.equal((await post([[-105,40],[-104,41]])).status,429);assert.equal(requests.length,1,'shared provider limit must reserve before calling upstream');
  const reset=()=>sql("$p->exec('UPDATE routing_state SET last_started_ms=0');");
  for(const [m,status]of [['none',422],['bad',502],['unaligned',502]]){reset();mode=m;assert.equal((await post([[-105,40],[-104,41]])).status,status);}
  const snapshot=sql("foreach(['routing_state','routing_events'] as $t)echo json_encode($p->query('SELECT * FROM '.$t)->fetchAll(PDO::FETCH_ASSOC));");assert.ok(!snapshot.includes('-105'));assert.ok(!snapshot.includes('coordinates'));assert.ok(!snapshot.includes('geometry'));
  reset();sql("for($i=0;$i<60;$i++){$q=$p->prepare('INSERT INTO routing_events (client_hash,created_at) VALUES (?,?)');$q->execute([hash('sha256','test-only|127.0.0.1'),gmdate('Y-m-d H:i:s')]);}");assert.equal((await post([[-105,40],[-104,41]])).status,429);
 }finally{p.kill();await new Promise(r=>upstream.close(r));fs.rmSync(dir,{recursive:true,force:true});}
});

test('drive times: one table request per origin, road gaps returned, no route never estimated, shared limits, nothing stored',{skip:!capable},async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kt-table-')),config=path.join(dir,'config.php');const dsn=process.env.KT_TEST_MYSQL_DSN||'sqlite:'+path.join(dir,'test.sqlite');
 fs.writeFileSync(config,`<?php return ['db'=>['dsn'=>${JSON.stringify(dsn)},'user'=>'root','pass'=>'test-only'],'ip_salt'=>'test-only'];`,{mode:0o600});
 const sql=s=>execFileSync('php',['-r',`$c=require ${JSON.stringify(config)};$p=new PDO($c['db']['dsn'],$c['db']['user'],$c['db']['pass']);${s}`],{encoding:'utf8'});
 if(process.env.KT_TEST_MYSQL_DSN)sql("$p->exec('DROP TABLE IF EXISTS routing_events');$p->exec('DROP TABLE IF EXISTS routing_state');try{$p->exec(\"DELETE FROM schema_migrations WHERE version='003_routing'\");}catch(PDOException $e){}");
 let mode='ok';const requests=[];
 const upstream=http.createServer((req,res)=>{requests.push(req.url);res.setHeader('Content-Type','application/json');
  if(mode==='unavailable'){res.statusCode=400;return res.end(JSON.stringify({code:'NotImplemented',message:'service not enabled'}));}
  if(mode==='bad')return res.end('{');
  const n=req.url.split('?')[0].split('/').pop().split(';').length;
  const wp=d=>({location:[0,0],name:'',distance:d});
  if(req.url.includes('destinations=0')){const col=Array.from({length:n-1},(_,i)=>i===1?null:600*(i+1)),dist=Array.from({length:n-1},(_,i)=>i===1?null:10000*(i+1));
   return res.end(JSON.stringify({code:'Ok',durations:col.map(v=>[v]),distances:dist.map(v=>[v]),sources:Array.from({length:n-1},(_,i)=>wp(i===0?2500:30)),destinations:[wp(12.5)]}));}
  res.end(JSON.stringify({code:'Ok',durations:[[0,...Array.from({length:n-1},(_,i)=>i===1?null:600*(i+1))]],distances:[[0,...Array.from({length:n-1},(_,i)=>i===1?null:10000*(i+1))]],
   sources:[wp(12.5)],destinations:[wp(12.5),...Array.from({length:n-1},(_,i)=>wp(i===0?2500:30))]}));});
 await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
 const p=spawn('php',['-S','127.0.0.1:18909','-t',root],{env:{...process.env,KAMPTRAIL_CONFIG:config,KAMPTRAIL_TEST_ROUTER:`http://127.0.0.1:${upstream.address().port}/`},stdio:'ignore'});const base='http://127.0.0.1:18909';
 const post=(body,headers={})=>fetch(base+'/api/drive-times.php',{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
 const reset=()=>sql("$p->exec('UPDATE routing_state SET last_started_ms=0');");
 try{
  for(let i=0;i<60;i++){try{await fetch(base+'/api/health.php');break;}catch{await new Promise(r=>setTimeout(r,100));}}
  assert.equal((await fetch(base+'/api/drive-times.php')).status,405);
  assert.equal((await post({origin:[-106.9,38.5],destinations:[[-107,38.6]]},{Origin:'https://wrong.example'})).status,403);
  for(const body of [{},{origin:[-106.9,38.5]},{origin:[-106.9,38.5],destinations:[]},{origin:[-106.9,38.5],destinations:Array(26).fill([-107,38.6])},{origin:[181,0],destinations:[[-107,38.6]]}])
   assert.equal((await post(body)).status,422,JSON.stringify(body).slice(0,80));
  assert.equal(requests.length,0);
  sql(`require ${JSON.stringify(path.join(root,'api/_lib/bootstrap.php'))};kt_migrate($p);`);
  const dests=[[-107,38.6],[-107.1,38.7],[-107.2,38.8]];
  let r=await post({origin:[-106.9,38.5],destinations:dests});assert.equal(r.status,200);const d=await r.json();
  assert.equal(requests.length,1,'one provider request for every destination');
  assert.match(requests[0],/^\/table\/-106\.9,38\.5;-107,38\.6;-107\.1,38\.7;-107\.2,38\.8\?sources=0&annotations=duration,distance$/);
  assert.equal(d.origin_gap_m,12.5);
  assert.deepEqual(d.results[0],{duration:600,distance:10000,destination_gap_m:2500});
  assert.equal(d.results[1],null,'no road route is null, never an estimate');
  assert.deepEqual(d.results[2],{duration:1800,distance:30000,destination_gap_m:30});
  assert.equal((await post({origin:[-106.9,38.5],destinations:dests})).status,429);assert.equal(requests.length,1,'the shared server limit applies before the provider');
  // Times to one place from several (Trail-first: campgrounds to one trailhead): the same results in the same order.
  reset();r=await post({origin:[-106.9,38.5],destinations:dests,direction:'to'});assert.equal(r.status,200);const to=await r.json();
  assert.match(requests.at(-1),/\?sources=1;2;3&destinations=0&annotations=duration,distance$/);
  assert.deepEqual([to.origin_gap_m,to.results[0],to.results[1],to.results[2]],[12.5,{duration:600,distance:10000,destination_gap_m:2500},null,{duration:1800,distance:30000,destination_gap_m:30}]);
  reset();assert.equal((await post({origin:[-106.9,38.5],destinations:dests,direction:'sideways'})).status,422);
  reset();mode='unavailable';r=await post({origin:[-106.9,38.5],destinations:dests});assert.equal(r.status,501);assert.equal((await r.json()).table_unavailable,true);
  reset();mode='bad';assert.equal((await post({origin:[-106.9,38.5],destinations:dests})).status,502);
  const snapshot=sql("foreach(['routing_state','routing_events'] as $t)echo json_encode($p->query('SELECT * FROM '.$t)->fetchAll(PDO::FETCH_ASSOC));");assert.ok(!snapshot.includes('-106'));assert.ok(!snapshot.includes('38.5'));
 }finally{p.kill();await new Promise(r=>upstream.close(r));fs.rmSync(dir,{recursive:true,force:true});}
});
