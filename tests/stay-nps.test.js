'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const path = require('node:path'), fs = require('node:fs'), os = require('node:os');
const {spawnSync} = require('node:child_process');
const api = path.join(__dirname, '../api/stay-nps.php');
const lib = path.join(__dirname, '../api/_lib/stay-nps.php');
const capable = spawnSync('php', ['-v']).status === 0;
if (!capable && process.env.KT_REQUIRE_PHP === '1') throw new Error('Stay NPS requires PHP');

function php(code) {
  const env = {...process.env};
  delete env.KAMPTRAIL_NPS_API_KEY;
  const r = spawnSync('php', [], {env, input:'<?php ' + code, encoding:'utf8', timeout:10000});
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return JSON.parse(r.stdout);
}

test('NPS uses a fixed HTTPS origin and private request header only', () => {
  const source = fs.readFileSync(lib, 'utf8');
  for (const token of ['https://developer.nps.gov/api/v1/alerts', 'X-Api-Key: ', 'CURLOPT_FOLLOWLOCATION=>false',
    'CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS', 'CURLOPT_TIMEOUT_MS=>3500', 'CURLINFO_HTTP_CODE) === 200'])
    assert.ok(source.includes(token), token);
  assert.doesNotMatch(source, /[?&]api_key=|error_log\(|CURLOPT_VERBOSE/i);
});

test('NPS stays dormant without credentials and rejects malformed codes before lookup', {skip:!capable}, () => {
  const call = q => php('$_GET = ' + q + '; require ' + JSON.stringify(api) + ';');
  assert.deepEqual(call("['parkCode'=>'ACAD']"), {ok:false, enabled:false});
  for (const q of ["['parkCode'=>'acad,dena']", "['parkCode'=>[]]", "['parkCode'=>'acad','limit'=>1]", "['parkCode'=>'../x']", '[]'])
    assert.deepEqual(call(q), {ok:false, error:'invalid_park_code'});
});

test('NPS validates complete park-specific results, strips non-NPS links and caches failures separately', {skip:!capable}, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-nps-'));
  try {
    const result = php(`
      require ${JSON.stringify(lib)};
      $dir = ${JSON.stringify(dir)};
      $code = ksn_code(['parkCode'=>'ACAD']);
      $a = (object)['parkCode'=>'acad', 'title'=>'Closure', 'description'=>'Road work', 'category'=>'Closure',
        'url'=>'https://www.nps.gov/acad/'];
      $b = clone $a;
      $b->url = 'https://www.nps.gov.example.org/';
      $calls = 0;
      $http = function($c) use (&$calls, $a, $b) {
          $calls++;
          if ($calls === 2) return ['total'=>'3','start'=>'0','data'=>[$a,$b]];
          if ($calls === 3) { $b->parkCode = 'dena'; return ['total'=>1,'start'=>0,'data'=>[$b]]; }
          if ($calls === 4) throw new Exception('unavailable');
          if ($calls === 5) return ['total'=>'0','start'=>'0','data'=>[]];
          return ['total'=>'2','start'=>'0','data'=>[$a,$b]];
      };
      $get = fn($s)=>ksn_cached($dir, $code, 1800000000+$s, $http);
      $results = [$get(0),$get(899),$get(900),$get(959),$get(960),$get(1020),$get(1080)];
      echo json_encode([$results,$calls]);`);
    const [[first, cached, partial, retry, mismatch, unavailable, none], calls] = result;
    assert.equal(first.park_code, 'acad');
    assert.deepEqual(first.items.map(x=>x.url), ['https://www.nps.gov/acad/',null]);
    assert.deepEqual(first,cached);
    assert.deepEqual([partial,retry,mismatch,unavailable],[null,null,null,null]);
    assert.deepEqual(none.items,[]);
    assert.equal(calls,5);
  } finally { fs.rmSync(dir, {recursive:true, force:true}); }
});

// 2.66.3 (WO-08 L2): a colliding fresh park entry no longer denies service.
test('2.66.3: colliding park codes get independent hits from a bounded second slot', {skip:!capable}, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-nps-'));
  try {
    const result = php(`
      require ${JSON.stringify(lib)};
      $dir = ${JSON.stringify(dir)};
      $seen = []; $pair = null;
      foreach (range('a','z') as $x) foreach (range('a','z') as $y) foreach (range('a','z') as $z) {
        if ($pair) break 3;
        $c = ksn_code(['parkCode'=>"a$x$y$z"]);
        $s = substr(hash('sha256', $c), 0, 3);
        if (isset($seen[$s])) $pair = [$seen[$s], $c]; else $seen[$s] = $c;
      }
      $calls = 0;
      $http = function($c) use (&$calls) { $calls++; return ['total'=>'1','start'=>'0','data'=>[(object)['parkCode'=>$c,'title'=>'Closure','description'=>'Road work','category'=>'Closure','url'=>'https://www.nps.gov/' . $c . '/']]]; };
      $t = 1800000000;
      $a = ksn_cached($dir, $pair[0], $t, $http); $b = ksn_cached($dir, $pair[1], $t, $http);
      $a2 = ksn_cached($dir, $pair[0], $t + 60, $http); $b2 = ksn_cached($dir, $pair[1], $t + 60, $http);
      echo json_encode(['pair'=>$pair, 'a'=>$a, 'b'=>$b, 'same'=>$a === $a2 && $b === $b2, 'calls'=>$calls, 'files'=>count(glob("$dir/*.json"))]);`);
    assert.notEqual(result.pair[0], result.pair[1]);
    assert.equal(result.a.park_code, result.pair[0]);
    assert.equal(result.b.park_code, result.pair[1]);
    assert.deepEqual([result.same, result.calls, result.files], [true, 2, 3]);
  } finally { fs.rmSync(dir, {recursive:true, force:true}); }
});
