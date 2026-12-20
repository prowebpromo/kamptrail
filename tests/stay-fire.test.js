'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const path = require('node:path'), fs = require('node:fs'), os = require('node:os');
const {spawnSync} = require('node:child_process');
const file = path.join(__dirname, '../api/_lib/stay-fire.php');
const capable = spawnSync('php', ['-v']).status === 0;
if (!capable && process.env.KT_REQUIRE_PHP === '1') throw new Error('Stay fire requires PHP');

function run(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-fire-'));
  try {
    const input = `<?php
      require ${JSON.stringify(file)};
      function check($v) { if (!$v) throw new Exception('Failed on line ' . debug_backtrace()[0]['line']); }
      $dir = ${JSON.stringify(dir)};
      $now = 1800000000;
      $pt = ksf_point(['lat'=>'0', 'lon'=>'-120']);
      $empty = ['geometryType'=>'esriGeometryPolygon','spatialReference'=>['wkid'=>4326],'features'=>[]];
      $ring = [[-120.1,-.1],[-120.1,.1],[-119.9,.1],[-119.9,-.1],[-120.1,-.1]];
      $hole = [[-120.05,-.05],[-119.95,-.05],[-119.95,.05],[-120.05,.05],[-120.05,-.05]];
      ${code}
      echo 'ok';`;
    const result = spawnSync('php', [], {input, encoding:'utf8', timeout:10000});
    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.equal(result.stdout, 'ok');
  } finally { fs.rmSync(dir, {recursive:true, force:true}); }
}

test('WFIGS buffer uses point order, distances to ring edges, holes and mapped coverage', {skip:!capable}, () => run(`
  parse_str(parse_url(ksf_url($pt), PHP_URL_QUERY), $args);
  check($args['geometry'] === '-120,0' && $args['distance'] === '25' && $args['units'] === 'esriSRUnit_StatuteMile');
  check(ksf_proximity($pt, [$ring])['inside']);
  check(ksf_proximity([-120.1,0], [$ring])['inside']);
  $gap = ksf_proximity($pt, [$ring,$hole]);
  check(!$gap['inside'] && abs($gap['distance_mi'] - 3.45) < .02);
  check(abs(ksf_proximity([-120,.2], [$ring])['distance_mi'] - 6.91) < .02);
  $data = $empty;
  $data['features'][] = ['geometry'=>['rings'=>[$ring]], 'attributes'=>['poly_IncidentName'=>'Test',
    'attr_IncidentTypeCategory'=>'RX','attr_PercentContained'=>0,'poly_GISAcres'=>123.45,'attr_ModifiedOnDateTime_dt'=>1800000000000]];
  $data['features'][] = ['geometry'=>['rings'=>[$ring,$hole]], 'attributes'=>['attr_PercentContained'=>null]];
  $r = ksf_parse($pt, $now, [200,json_encode($data)]);
  [$a,$b] = $r['items'];
  check($a['containment_pct'] === 0 && $a['acres'] === 123.45 && $a['name'] === 'Test' && $a['type'] === 'RX');
  check($a['source_at'] === $r['fetched_at'] && $a['perimeter_at'] === null);
  check($b['name'] === null && $b['acres'] === null && $b['containment_pct'] === null);
`));

test('only complete WFIGS HTTP 200 yields empty results, errors never masquerade as clear', {skip:!capable}, () => run(`
  $live = ['objectIdFieldName'=>'OBJECTID','uniqueIdField'=>['name'=>'OBJECTID','isSystemMaintained'=>true],
    'globalIdFieldName'=>'GlobalID','features'=>[]];
  check(ksf_parse($pt, $now, [200,json_encode($live)])['items'] === []);
  foreach ([[503,json_encode($empty)], [204,''], [200,'{'], [200,'{}'], [200,json_encode($empty + ['error'=>['code'=>500]])],
    [200,json_encode($live + ['geometryType'=>'esriGeometryPolygon'])], [200,'{"features":[]}'],
    [200,json_encode(array_replace($live,['features'=>[['attributes'=>(object)[],'geometry'=>['rings'=>[$ring]]]]]))],
    [200,json_encode($empty + ['exceededTransferLimit'=>true])], [200,json_encode($empty + ['nextPageToken'=>'page2'])],
    [200,json_encode(array_replace($empty,['features'=>(object)[]]))],
    [200,json_encode(array_replace($empty,['features'=>[['attributes'=>(object)[],'geometry'=>['rings'=>[]]]]]))]] as $bad) {
    try { ksf_parse($pt, $now, $bad); } catch (Throwable $e) { continue; }
    check(false);
  }
  foreach ([['lat'=>'91','lon'=>'1'],['lat'=>'0','lon'=>'-120&distance=1'],['lat'=>[],'lon'=>'0']] as $bad) {
    try { ksf_point($bad); } catch (InvalidArgumentException $e) { continue; }
    check(false);
  }
`));

test('cache shares 15-minute results and fails closed at expiry with a short error backoff', {skip:!capable}, () => run(`
  $calls = 0;
  $http = function($url) use (&$calls,$empty) { return [++$calls === 2 ? 502 : 200, json_encode($empty)]; };
  $get = fn($s)=>ksf_cached($dir, $pt, $now+$s, $http);
  $first = $get(0);
  check($first['ok'] && $first['items'] === [] && $get(899) === $first && $calls === 1);
  check($get(900) === null && $get(959) === null && $calls === 2);
  check($get(960)['fetched_at'] !== $first['fetched_at'] && $calls === 3);
`));

// 2.66.3 (WO-08 L2): a colliding fresh entry no longer denies service for up to 15 minutes.
test('2.66.3: colliding fire keys get independent hits from a bounded second slot', {skip:!capable}, () => run(`
  $seen = []; $pair = null;
  for ($i = 1; $i < 20000 && !$pair; $i++) {
    $p = ksf_point(['lat'=>sprintf('0.%04d', $i), 'lon'=>'-120']);
    $s = substr(hash('sha256', ksf_url($p)), 0, 3);
    if (isset($seen[$s])) $pair = [$seen[$s], $p]; else $seen[$s] = $p;
  }
  check($pair !== null);
  $calls = 0;
  $http = function($url) use (&$calls, $empty) { $calls++; return [200, json_encode($empty)]; };
  $a = ksf_cached($dir, $pair[0], $now, $http);
  $b = ksf_cached($dir, $pair[1], $now, $http);
  check($a !== null && $b !== null && $calls === 2);
  check(ksf_cached($dir, $pair[0], $now + 60, $http) === $a && ksf_cached($dir, $pair[1], $now + 60, $http) === $b && $calls === 2);
  check(count(glob("$dir/*.json")) === 3); // two slots and the request budget
`));
