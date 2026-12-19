'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const {spawnSync} = require('node:child_process');
const helper = path.join(__dirname, '../api/_lib/stay-weather.php');
const capable = spawnSync('php', ['-v']).status === 0;
if (!capable && process.env.KT_REQUIRE_PHP === '1') throw new Error('Stay weather requires PHP');

test('NWS transport sets an identifying User-Agent and bounds HTTPS requests', () => {
  const source = fs.readFileSync(helper, 'utf8');
  for (const token of ['CURLOPT_USERAGENT=>\'KampTrail/', 'CURLOPT_FOLLOWLOCATION=>false', 'CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS',
    'CURLOPT_SSL_VERIFYPEER=>true', 'CURLOPT_TIMEOUT_MS=>3000', 'CURLINFO_HTTP_CODE) === 200', 'strlen($body) + strlen($chunk) >'])
    assert.ok(source.includes(token), token);
});

function exercise(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-stay-weather-'));
  try {
    const input = `<?php
      require ${JSON.stringify(helper)};
      function check($v) { if (!$v) throw new Exception('Failed on line ' . debug_backtrace()[0]['line']); }
      $dir = ${JSON.stringify(dir)};
      $now = strtotime('2026-12-18T14:00:00Z');
      $url = ksw_point(['lat'=>'38.912345', 'lon'=>'-120.00000']);
      $grid = KSW_HOST . '/gridpoints/REV/30,50/forecast';
      $area = KSW_HOST . '/alerts?active=true&area=CA';
      $point = ['forecast'=>$grid, 'forecastZone'=>KSW_HOST . '/zones/forecast/CAZ072',
        'relativeLocation'=>['properties'=>['state'=>'NV']]];
      $period = ['name'=>'Today','startTime'=>'2026-12-18T12:00:00Z','endTime'=>'2026-12-19T00:00:00Z',
        'temperature'=>32,'temperatureUnit'=>'F','shortForecast'=>'Snow','isDaytime'=>true];
      $alert = ['event'=>'Winter Storm Warning','headline'=>null,'severity'=>'Severe','expires'=>'2026-12-18T14:05:00Z'];
      $data = [$url=>['properties'=>$point], $grid=>['properties'=>['periods'=>[$period]]],
        $area=>['type'=>'FeatureCollection','features'=>[['properties'=>$alert]]]];
      $calls = [];
      $http = function($u) use (&$calls, &$data) { $calls[] = $u; if (!isset($data[$u])) throw new Exception('failure'); return $data[$u]; };
      $get = fn($s)=>ksw_weather($dir, $url, $now + $s, $http);
      ${code}
      echo 'ok';`;
    const r = spawnSync('php', [], {input, encoding:'utf8', timeout:10000});
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.equal(r.stdout, 'ok');
  } finally { fs.rmSync(dir, {recursive:true, force:true}); }
}
test('NWS grid and statewide alerts use independent TTLs, shared fetch timestamps and expiry', {skip:!capable}, () => exercise(`
  check($url === 'https://api.weather.gov/points/38.9123,-120');
  $a = $get(0);
  check($calls === [$url,$grid,$area] && $a['state'] === 'CA');
  check($a['forecast']['periods'] === [$period] && $a['alerts']['items'][0]['headline'] === $alert['event']);
  check($get(299) === $a && $get(300)['alerts']['items'] === [] && count($calls) === 3);
  $b = $get(900);
  check($calls === [$url,$grid,$area,$area] && $a['forecast'] === $b['forecast']);
  check($b['alerts']['fetched_at'] === '2026-12-18T14:15:00Z');
  $get(3599);
  check(count($calls) === 5);
  $c = $get(3600);
  check(count($calls) === 6 && $c['forecast']['fetched_at'] === '2026-12-18T15:00:00Z');
`));
test('NWS failures, malformed data and incomplete responses never imply clear weather', {skip:!capable}, () => exercise(`
  unset($data[$area]);
  check($get(0)['alerts'] === null && $get(59)['forecast'] !== null && count($calls) === 3);
  $data[$area] = ['type'=>'FeatureCollection','features'=>[],'pagination'=>['next'=>'more']];
  check($get(60)['alerts'] === null);
  unset($data[$area]['pagination']);
  check($get(120)['alerts']['items'] === []);
  unset($data[$grid]);
  check($get(3600)['forecast'] === null);
  unset($data[$area]);
  check($get(4500) === null);
`));
test('NWS rejects bad coordinates and external grid URLs, never substitutes nearest city state', {skip:!capable}, () => exercise(`
  foreach (['99',[], '1e4', '1,2', '12/path'] as $bad) {
    try { ksw_point(['lat'=>$bad,'lon'=>'0']); throw new Exception('accepted'); }
    catch (InvalidArgumentException $e) {}
  }
  $data[$url]['properties']['forecast'] = 'https://example.org/gridpoints/REV/30,50/forecast';
  check($get(0)['forecast'] === null && $calls === [$url,$area]);
  unset($point['forecastZone']);
  check(ksw_normalize('point', ['properties'=>$point])['state'] === null);
`));
