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

// Run the real HTTP adapters in an isolated CLI process. Only cURL is replaced,
// so even a 500 with an otherwise valid body exercises the status gate.
test('stay adapters reject timeout, HTTP 500, blank and malformed bodies at the cache boundary', {skip:!capable}, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-stay-faults-'));
  try {
    const input = `<?php
      require ${JSON.stringify(helper)};
      foreach (['fire','elevation','nps'] as $name)
          require dirname(${JSON.stringify(helper)}) . "/stay-$name.php";
      function check($ok, $context) { if (!$ok) throw new Exception($context); }
      putenv('KAMPTRAIL_NPS_API_KEY=');
      check(!ksn_enabled(), 'empty key enabled NPS');
      putenv('KAMPTRAIL_NPS_API_KEY=' . bin2hex(random_bytes(20)));

      foreach (explode(' ', 'CURLOPT_USERAGENT CURLOPT_HTTPHEADER CURLOPT_FOLLOWLOCATION CURLOPT_PROTOCOLS CURLPROTO_HTTPS CURLOPT_SSL_VERIFYPEER CURLOPT_SSL_VERIFYHOST CURLOPT_CONNECTTIMEOUT_MS CURLOPT_TIMEOUT_MS CURLOPT_ENCODING CURLOPT_WRITEFUNCTION CURLINFO_HTTP_CODE') as $constant)
          if (!defined($constant)) define($constant, $constant);
      function curl_init($url) { return (object)['url'=>$url]; }
      function curl_setopt_array($ch, $options) { $ch->write = $options[CURLOPT_WRITEFUNCTION]; return true; }
      function curl_getinfo($ch, $option) { return $GLOBALS['fault'] === '500' ? 500 : 200; }
      function curl_exec($ch) {
          global $fault, $calls, $body;
          ++$calls;
          if ($fault === 'timeout') return false;
          $raw = match ($fault) { 'blank'=>'', 'object'=>'{}', default=>json_encode($body) };
          return ($ch->write)($ch, $raw) === strlen($raw);
      }

      $dir = ${JSON.stringify(dir)};
      $now = 1800000000;
      $query = ['lat'=>'39','lon'=>'-120'];
      $grid = KSW_HOST . '/gridpoints/REV/30,50/forecast';
      $area = KSW_HOST . '/alerts?active=true&area=CA';
      $period = ['name'=>'Tonight','startTime'=>'2027-01-15T08:00:00Z','endTime'=>'2027-01-15T20:00:00Z',
          'temperature'=>29,'temperatureUnit'=>'F','shortForecast'=>'Snow','isDaytime'=>false];
      $alert = ['event'=>'Snow','severity'=>'Severe','expires'=>'2027-01-16T01:00:00Z'];
      $cases = [
          'point'=>[86400, ['properties'=>['forecast'=>$grid]],
              fn($t)=>ksw_cached($dir,'point',ksw_point($query),$t,'ksw_http')],
          'forecast'=>[3600, ['properties'=>['periods'=>[$period]]],
              fn($t)=>ksw_cached($dir,'forecast',$grid,$t,'ksw_http')],
          'alerts'=>[900, ['type'=>'FeatureCollection','features'=>[['properties'=>$alert]]],
              fn($t)=>ksw_cached($dir,'alerts',$area,$t,'ksw_http')],
          'fire'=>[900, ['geometryType'=>'esriGeometryPolygon','spatialReference'=>['wkid'=>4326],'features'=>[]],
              fn($t)=>ksf_cached($dir,ksf_point($query),$t,'ksf_http')],
          'elevation'=>[null, ['location'=>['x'=>-120,'y'=>39,'spatialReference'=>['wkid'=>4326]],'value'=>6200],
              fn($t)=>kse_sample($dir,kse_point($query),$t,'kse_http')],
          'nps'=>[900, ['total'=>1,'start'=>0,'data'=>[['parkCode'=>'yose','title'=>'Road closure',
              'category'=>'Closure','description'=>'Detour in effect']]],
              fn($t)=>ksn_cached($dir,'yose',$t,'ksn_http')]
      ];
      foreach ($cases as $name=>[$ttl,$body,$get]) {
          $calls = 0;
          $t = $now;
          foreach (['timeout','500','blank','object'] as $fault) {
              $expected = $calls + 1;
              check($get($t) === null && $get($t+59) === null && $calls === $expected, "$name $fault");
              $t += 60;
          }
          $fault = 'ok';
          $value = $get($t);
          check($value !== null && $value['fetched_at'] === gmdate('Y-m-d\\TH:i:s\\Z',$t), "$name recovery");
          $fault = '500';
          check($get($t + ($ttl ?? 31536000) - 1) === $value && $calls === 5, "$name cache");
          if ($ttl !== null) check($get($t+$ttl) === null && $calls === 6, "$name stale");
      }
      echo 'ok';`;
    const r = spawnSync('php', ['-n', '-d', 'disable_functions=curl_init,curl_setopt_array,curl_exec,curl_getinfo'],
      {input, encoding:'utf8', timeout:15000});
    assert.equal(r.status, 0, r.stderr || r.stdout);
    assert.equal(r.stdout, 'ok');
  } finally { fs.rmSync(dir, {recursive:true, force:true}); }
});

// 2.66.3 (WO-08 L2): a colliding fresh entry no longer denies service. One bounded second slot is probed under lock.
test('2.66.3: colliding point keys get independent hits from a bounded second slot', {skip:!capable}, () => exercise(`
  $seen = []; $pair = null;
  for ($i = 1; $i < 20000 && !$pair; $i++) {
    $u = ksw_point(['lat'=>sprintf('38.%04d', $i), 'lon'=>'-120.00000']);
    $p = substr(hash('sha256', $u), 0, 3);
    if (isset($seen[$p])) $pair = [$seen[$p], $u]; else $seen[$p] = $u;
  }
  check($pair !== null);
  $n = 0;
  $h = function($u) use (&$n, $point) { $n++; return ['properties'=>$point]; };
  $a = ksw_cached($dir, 'point', $pair[0], $now, $h);
  $b = ksw_cached($dir, 'point', $pair[1], $now, $h);
  check($a !== null && $b !== null && $a['source'] === $pair[0] && $b['source'] === $pair[1] && $n === 2);
  check(ksw_cached($dir, 'point', $pair[0], $now + 60, $h) === $a && ksw_cached($dir, 'point', $pair[1], $now + 60, $h) === $b && $n === 2);
  check(count(glob("$dir/point-*.json")) === 2);
`));
test('2.66.3: the shared two-slot cache checks exact keys, never evicts a fresh entry and stores at most two', {skip:!capable}, () => exercise(`
  $files = ["$dir/t-a", "$dir/t-b"];
  $fills = 0;
  $put = function($key, $t, $ttl = 100) use ($files, &$fills) {
    return kf_slot_cache($files, 4096, $t, fn($p)=>kf_lock($p), fn($e)=>$e['key'] === $key,
      function() use ($key, $t, $ttl, &$fills) { $fills++; return [['key'=>$key], json_encode(['key'=>$key,'time'=>$t,'until'=>$t+$ttl,'value'=>['key'=>$key]])]; });
  };
  check($put('A', $now) === ['key'=>'A'] && $put('B', $now) === ['key'=>'B'] && $fills === 2);
  check($put('A', $now + 1) === ['key'=>'A'] && $put('B', $now + 1) === ['key'=>'B'] && $fills === 2);
  // A third key finds both slots fresh: nothing is fetched or written, and storage stays at two entries.
  check($put('C', $now + 2) === null && $fills === 2 && count(glob("$dir/t-*.json")) === 2);
  // After expiry the freed slot is reused, still exact-key checked.
  check($put('C', $now + 101) === ['key'=>'C'] && $fills === 3 && count(glob("$dir/t-*.json")) === 2);
  // A key fresh in the second slot is found even when the first slot has expired.
  check(json_decode(file_get_contents("$dir/t-a.json"), true)['key'] === 'C');
`));
