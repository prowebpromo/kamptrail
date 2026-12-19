'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {spawnSync} = require('node:child_process');
const helper = path.join(__dirname, '../api/_lib/stay-elevation.php');
const capable = spawnSync('php', ['-v']).status === 0;
if (!capable && process.env.KT_REQUIRE_PHP === '1') throw new Error('Stay elevation requires PHP');

test('USGS EPQS transport sets an identifying User-Agent and bounds HTTPS requests', () => {
  const source = fs.readFileSync(helper, 'utf8');
  for (const token of ['CURLOPT_USERAGENT=>\'KampTrail/', 'CURLOPT_FOLLOWLOCATION=>false', 'CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS',
    'CURLOPT_SSL_VERIFYPEER=>true', 'CURLOPT_TIMEOUT_MS=>4000', '$status === 200', 'strlen($body) + strlen($chunk) >'])
    assert.ok(source.includes(token), token);
});

function exercise(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-stay-elevation-'));
  try {
    const input = `<?php
      require ${JSON.stringify(helper)};
      function check($v) { if (!$v) throw new Exception('Failed on line ' . debug_backtrace()[0]['line']); }
      $dir = ${JSON.stringify(dir)};
      $now = strtotime('2026-12-18T14:00:00Z');
      $query = ['lat'=>'38.91234567', 'lon'=>'-120.0000'];
      $point = kse_point($query);
      $expected = 'https://epqs.nationalmap.gov/v1/json?x=-120.0000000&y=38.9123457&wkid=4326&units=Feet&includeDate=false';
      $body = ['location'=>['x'=>-120, 'y'=>38.9123457, 'spatialReference'=>['wkid'=>4326]], 'value'=>6370.44];
      $calls = [];
      $http = function($u) use (&$calls, &$body) { $calls[] = $u; return [200,json_encode($body)]; };
      $get = fn($s)=>kse_sample($dir, $point, $now+$s, $http);
      ${code}
      echo 'ok';`;
    const r = spawnSync('php', [], {input, encoding:'utf8', timeout:10000});
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.equal(r.stdout, 'ok');
  } finally { fs.rmSync(dir, {recursive:true, force:true}); }
}
test('USGS elevation is cached statically per precise point in feet', {skip:!capable}, () => exercise(`
  $a = $get(0);
  check($a === ['ok'=>true, 'feet'=>6370, 'source'=>$expected, 'fetched_at'=>'2026-12-18T14:00:00Z']);
  check($get(365*86400) === $a && $calls === [$expected]);
  $query['lat'] = '38.912349';
  $body['location']['y'] = 38.912349;
  $body['value'] = '-12.8';
  check(kse_sample($dir, kse_point($query), $now+1, $http)['feet'] === -13 && count($calls) === 2);
`));
test('USGS unavailable or missing elevation stays unknown and a retry can recover zero', {skip:!capable}, () => exercise(`
  $body['value'] = -1000000;
  check($get(0) === null);
  $body['value'] = 0;
  check($get(59) === null && count($calls) === 1);
  check($get(60)['feet'] === 0 && count($calls) === 2);
`));
test('USGS refuses invalid input, non-200, malformed, mismatched or out-of-range samples', {skip:!capable}, () => exercise(`
  foreach ([['lat'=>'91'], ['lon'=>[]], ['lon'=>'-120&units=Meters'], ['url'=>'http://example.org']] as $bad) {
    try { kse_point($bad + $query); throw new Exception('accepted'); }
    catch (InvalidArgumentException $e) {}
  }
  $badLocation = $body; $badLocation['location']['x'] = -121;
  $badCrs = $body; $badCrs['location']['spatialReference']['wkid'] = 3857;
  $cases = [[404, json_encode($body)], [200,'invalid'], [200,json_encode($badLocation)], [200,json_encode($badCrs)]];
  foreach ([true, null, 'NoData', -9999, 45000] as $v) $cases[] = [200,json_encode(['value'=>$v] + $body)];
  foreach ($cases as $case) {
    try { kse_feet($point, $case); throw new Exception('accepted'); }
    catch (KfException|JsonException $e) {}
  }
`));
