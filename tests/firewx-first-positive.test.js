'use strict';
// R12 authentic positive capture, December 9, 2026: a real Red Flag Warning for two Maui fire zones.
// tests/fixtures/fire-weather/captured/first-positive/        the capture script's seven-day output, unchanged
// tests/fixtures/fire-weather/captured/first-positive-active/ the exact production query while the warning was active
// Nothing here is synthetic. Where a test changes only the clock, it says so.
const test = require('node:test'), assert = require('node:assert/strict'), vm = require('node:vm'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const helper = path.join(root, 'api/_lib/environment.php');
const captured = path.join(root, 'tests/fixtures/fire-weather/captured');
const capable = spawnSync('php', ['-v']).status === 0;
if (process.env.KT_REQUIRE_PHP === '1' && !capable) throw new Error('First-positive fire-weather tests require PHP.');
const read = (...p) => fs.readFileSync(path.join(captured, ...p), 'utf8');
const lit = (...p) => JSON.stringify(read(...p));
function php(code) {
  const result = spawnSync('php', [], { input: `<?php require ${JSON.stringify(helper)};
function check($condition, $message='assertion failed') { if (!$condition) throw new Exception($message); }
function rejects($fn, $reason) { try { $fn(); } catch (KeException $e) { check($e->reason === $reason, $e->reason); return; } throw new Exception('expected rejection'); }
${code}`, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}
function client() {
  const c = { window: {}, URLSearchParams, Date, Object, Number, String, Set, Map, Array, JSON, Math, Error, matchMedia: () => ({ matches: false }) };
  c.window = c; c.globalThis = c; vm.createContext(c);
  for (const f of ['environment.js', 'firewx.js']) vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), c);
  return c.KampTrailFireWeather;
}
const CAPTURED_AT = '2026-12-09T10:48:34Z';             // retrieved_at of the active capture
const WARNING = 'urn:oid:2.49.0.1.840.0.675721e7b4f515be975d55f04ed065b56d40af75.001.1';
const ids = list => Array.from(list, a => a.id);

test('first positive: every saved byte matches its manifest, and the capture holds real fire alerts', () => {
  for (const dir of ['first-positive', 'first-positive-active']) {
    const manifest = JSON.parse(read(dir, 'manifest.json'));
    assert.equal(manifest.positive, true, dir);
    assert.match(manifest.user_agent, /^KampTrail fire-weather fixture capture/);
    for (const f of manifest.files) {
      const bytes = fs.readFileSync(path.join(captured, dir, f.file));
      assert.equal(bytes.length, f.bytes, dir + '/' + f.file);
      assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), f.sha256, dir + '/' + f.file);
      assert.equal(f.http_status, 200); assert.match(f.url, /^https:\/\/api\.weather\.gov\//); assert.match(f.retrieved_at, /^2026-12-09T10:4[78]:\d\dZ$/);
      assert.equal(JSON.stringify(JSON.parse(bytes.toString('utf8'))).includes('"fixture"'), false, 'no fixture marker in real data');
    }
    // Every file in the folder is listed, so nothing unrecorded rides along.
    const listed = new Set(manifest.files.map(f => f.file));
    const walk = d => fs.readdirSync(path.join(captured, dir, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
    assert.deepEqual(walk('').filter(f => f !== 'manifest.json').sort(), [...listed].sort(), dir);
  }
  const week = JSON.parse(read('first-positive', 'manifest.json'));
  assert.equal(week.fire_alert_features, 9);
  const rfw = JSON.parse(read('first-positive', 'alerts/red-flag-warning-p1.json')).features, fww = JSON.parse(read('first-positive', 'alerts/fire-weather-watch-p1.json')).features;
  assert.equal(rfw.length, 7); assert.equal(fww.length, 2);
  for (const f of rfw) { assert.equal(f.properties.event, 'Red Flag Warning'); assert.equal(f.properties.status, 'Actual'); assert.match(f.properties.id, /^urn:oid:2\.49\.0\.1\.840\./); assert.equal(f.geometry, null, 'real fire alerts here are zone-only'); }
  for (const f of fww) assert.equal(f.properties.event, 'Fire Weather Watch');
  const active = JSON.parse(read('first-positive-active', 'active.json'));
  assert.equal(active.features.length, 1); assert.equal(active.features[0].properties.id, WARNING);
  assert.ok(rfw.some(f => f.properties.id === WARNING), 'the active warning is the newest message of the seven-day record');
});

test('first positive: the proxy turns the real active response into one zone-only warning, then drops it at expiry', { skip: !capable }, () => {
  const out = php(`
  $raw=json_decode(${lit('first-positive-active', 'active.json')},true);
  $now=strtotime(${JSON.stringify(CAPTURED_AT)});
  $transport=function($url,$q)use($raw){check($url===KE_ALERTS);check($q===['event'=>'Red Flag Warning,Fire Weather Watch','status'=>'actual']);return $raw;};
  $result=ke_fetch(['kind'=>'firewx'],$transport,$now);
  check($result['ok']===true && $result['kind']==='firewx' && $result['partial']===false);
  $f=$result['data']['features']; check(count($f)===1, 'one active warning');
  $p=$f[0]['properties'];
  check($p['id']===${JSON.stringify(WARNING)} && $p['event']==='Red Flag Warning' && $p['messageType']==='Update' && $p['severity']==='Severe');
  check($f[0]['geometry']===null, 'zone-only');
  check($p['zones']===['fire/HIZ328','fire/HIZ330'] && $p['zone_count']===2, json_encode($p['zones']));
  check($p['areaDesc']==='Maui Leeward West; Maui Central Valley South');
  check(strtotime($p['expires'])===strtotime('2026-12-09T15:15:00Z') && strtotime($p['ends'])===strtotime('2026-12-10T04:00:00Z'));
  check(count($p['references'])===1 && str_starts_with($p['references'][0],'urn:oid:'));
  check(!array_key_exists('description',$p) && !array_key_exists('instruction',$p), 'long NWS text is not forwarded');
  check(in_array($p['references'][0],$result['data']['retired'],true), 'the message it replaces is retired');
  check(!array_key_exists('fixture',$result) && !array_key_exists('fixture',$result['data']), 'the server never marks real data as a fixture');
  echo json_encode($result);
  // Same real bytes, later clock: one second before the stated expiry it is still shown, at expiry it is gone.
  check(count(ke_normalize('firewx',$raw,strtotime('2026-12-09T15:14:59Z'))['features'])===1);
  check(ke_normalize('firewx',$raw,strtotime('2026-12-09T15:15:00Z'))['features']===[]);
  `);
  // The browser module accepts the proxy's answer as it is and shows the same single warning.
  const fw = client(), payload = JSON.parse(out), now = Date.parse(CAPTURED_AT);
  assert.doesNotThrow(() => fw.validate(payload, now));
  const picked = fw.select(payload.data.features, now, fw.retiredIds(payload));
  assert.deepEqual(ids(picked.alerts), [WARNING]);
  const alert = picked.alerts[0];
  assert.equal(alert.geometry, null); assert.deepEqual(Array.from(alert.zones), ['fire/HIZ328', 'fire/HIZ330']);
  assert.deepEqual(Array.from(fw.neededZones(picked.alerts, new Map(), now)), ['fire/HIZ328', 'fire/HIZ330']);
  assert.deepEqual(ids(fw.select(payload.data.features, Date.parse('2026-12-09T15:15:00Z'), fw.retiredIds(payload)).alerts), [], 'expired on the client clock too');
});

test('first positive: the two real Maui fire zones resolve through the proxy and draw as one shape for the warning', { skip: !capable }, () => {
  const zones = {};
  for (const id of ['HIZ328', 'HIZ330']) {
    zones['fire/' + id] = JSON.parse(php(`
    $raw=json_decode(${lit('first-positive-active', 'zones/fire_' + id + '.json')},true); $zone=${JSON.stringify('fire/' + id)};
    $result=ke_fetch(['kind'=>'zone','zone'=>$zone],function($url,$q)use($zone,$raw){check($url===KE_ZONE_BASE.$zone && $q===[]);return $raw;},strtotime(${JSON.stringify(CAPTURED_AT)}));
    $g=$result['data']['features'][0]['geometry']; check(in_array($g['type'],['Polygon','MultiPolygon'],true));
    $rings=$g['type']==='Polygon'?$g['coordinates']:array_merge(...$g['coordinates']);
    foreach($rings as $ring){check(count($ring)>=4 && count($ring)<=1501 && $ring[0]===$ring[count($ring)-1]);
      foreach($ring as $pt){check($pt[0]<-155.9 && $pt[0]>-156.8 && $pt[1]>20.5 && $pt[1]<21.1, 'on Maui: '.json_encode($pt));}}
    check($result['data']['features'][0]['properties']['id']===${JSON.stringify(id)});
    // A zone answer for a different id is refused.
    rejects(fn()=>ke_fetch(['kind'=>'zone','zone'=>'fire/HIZ999'],fn($u,$q)=>$raw,strtotime(${JSON.stringify(CAPTURED_AT)})),'upstream_unavailable');
    echo json_encode($result);
    `));
  }
  const fw = client(), now = Date.parse(CAPTURED_AT);
  const alert = { id: WARNING, geometry: null, zones: ['fire/HIZ328', 'fire/HIZ330'], zoneCount: 2 };
  const cache = new Map();
  assert.equal(fw.resolveShape(alert, cache, now).state, 'pending');
  cache.set('fire/HIZ328', { geometry: fw.validateZone(zones['fire/HIZ328'], 'fire/HIZ328'), at: now });
  assert.equal(fw.resolveShape(alert, cache, now).state, 'partial');
  cache.set('fire/HIZ330', { geometry: fw.validateZone(zones['fire/HIZ330'], 'fire/HIZ330'), at: now });
  const shape = fw.resolveShape(alert, cache, now);
  assert.equal(shape.state, 'zones'); assert.equal(shape.geometry.type, 'MultiPolygon'); assert.equal(shape.geometry.coordinates.length, 2);
  assert.throws(() => fw.validateZone(zones['fire/HIZ328'], 'fire/HIZ330'), 'a zone answer never stands in for another zone');
});

test('first positive: the real seven-day record of issue and updates leaves only the newest message', { skip: !capable }, () => {
  // The history endpoint answers in pages. A paginated answer is refused as incomplete, as in production.
  php(`
  $raw=json_decode(${lit('first-positive', 'alerts/red-flag-warning-p1.json')},true);
  check(isset($raw['pagination']));
  rejects(fn()=>ke_normalize('firewx',$raw,strtotime(${JSON.stringify(CAPTURED_AT)})),'zoom_in');
  `);
  // Joining the saved pages (page 2 of each event is empty) and dropping the page pointer changes no alert record.
  const out = php(`
  $rfw=json_decode(${lit('first-positive', 'alerts/red-flag-warning-p1.json')},true); $rfw2=json_decode(${lit('first-positive', 'alerts/red-flag-warning-p2.json')},true);
  $fww=json_decode(${lit('first-positive', 'alerts/fire-weather-watch-p1.json')},true); $fww2=json_decode(${lit('first-positive', 'alerts/fire-weather-watch-p2.json')},true);
  check($rfw2['features']===[] && $fww2['features']===[]);
  $all=$rfw; unset($all['pagination']); $all['features']=array_merge($rfw['features'],$fww['features']);
  $now=strtotime(${JSON.stringify(CAPTURED_AT)});
  $n=ke_normalize('firewx',$all,$now);
  check(count($n['features'])===1 && $n['features'][0]['properties']['id']===${JSON.stringify(WARNING)}, 'by the stated expiry times only the newest update is current');
  // Every earlier message of the chain is named as replaced, including the two original issues.
  $replaced=[]; foreach($rfw['features'] as $f){foreach($f['properties']['references'] as $r){$replaced[$r['identifier']]=true;}}
  foreach(array_keys($replaced) as $id){check(in_array($id,$n['retired'],true), 'retired: '.$id);}
  // The Guam watch (issued and updated December 3) expired days before the capture.
  foreach($n['features'] as $f){check($f['properties']['event']!=='Fire Weather Watch');}
  // Clock set to when all nine messages were still unexpired is not possible (they span four days), so use the
  // real moment the fourth update was current: the proxy returns it and the older unexpired messages together.
  $mid=ke_normalize('firewx',$all,strtotime('2026-12-08T02:00:00Z'));
  echo json_encode(['mid'=>$mid,'at'=>'2026-12-08T02:00:00Z']);
  `);
  // The browser module must show one warning for the area, not one row per message, even when several unexpired
  // messages of the same chain are present. Messages sent after that moment are left out, as the live feed would.
  const fw = client(), { mid, at } = JSON.parse(out), now = Date.parse(at);
  const seen = mid.features.filter(f => Date.parse(f.properties.sent) <= now);
  assert.ok(seen.length >= 2, 'several unexpired messages of one chain: ' + seen.length);
  const picked = fw.select(seen, now);
  assert.equal(picked.alerts.length, 1, 'one warning shown: ' + ids(picked.alerts).join(', '));
  assert.equal(picked.hidden.superseded, seen.length - 1);
  assert.deepEqual(Array.from(picked.alerts[0].zones), ['fire/HIZ328', 'fire/HIZ330']);
  const newest = seen.reduce((a, b) => Date.parse(a.properties.sent) > Date.parse(b.properties.sent) ? a : b);
  assert.equal(picked.alerts[0].id, newest.properties.id, 'and it is the newest one');
});
