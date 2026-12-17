<?php
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';
const KR_PROVIDER = 'https://routing.openstreetmap.de/routed-car/route/v1/driving/';
const KR_MAX_POINTS = 26;
const KR_MAX_RESPONSE = 5000000;
function kr_error(int $code,string $message): never {kt_json($code,['ok'=>false,'message'=>$message]);}
function kr_points($raw): array {
    if (!is_array($raw) || count($raw)<2 || count($raw)>KR_MAX_POINTS) kr_error(422,'Choose between 2 and 26 stops with valid coordinates.');
    $out=[];
    foreach ($raw as $p) {
        if (!is_array($p) || count($p)!==2 || !is_numeric($p[0]) || !is_numeric($p[1])) kr_error(422,'A stop has no valid coordinates.');
        $lng=(float)$p[0];$lat=(float)$p[1];
        if (!is_finite($lng)||!is_finite($lat)||abs($lng)>180||abs($lat)>85) kr_error(422,'A stop is outside the supported coordinate range.');
        $out[]=[round($lng,5),round($lat,5)];
    }
    if (count(array_unique(array_map(fn($p)=>implode(',',$p),$out)))<2) kr_error(422,'Choose at least two different locations.');
    return $out;
}
function kr_normalize(array $data,int $count): array {
    $route=$data['routes'][0]??null;
    if (($data['code']??'')!=='Ok' || !is_array($route)) kr_error(422,'No car route could be found. Check the stops, or use Directions for the whole trip.');
    $geometry=$route['geometry']??[];$coords=$geometry['coordinates']??[];$legs=$route['legs']??[];
    if (($geometry['type']??'')!=='LineString'||!is_array($coords)||count($coords)<2||count($coords)>150000||!is_array($legs)||count($legs)!==$count-1) kr_error(502,'The routing service returned incomplete geometry. Try a shorter trip.');
    foreach ($coords as $p) if (!is_array($p)||count($p)<2||!is_numeric($p[0])||!is_numeric($p[1])||abs((float)$p[0])>180||abs((float)$p[1])>90) kr_error(502,'The routing service returned invalid geometry.');
    $clean=[];$ends=[];$segments=0;
    foreach ($legs as $leg) {
        $dist=$leg['distance']??null;$duration=$leg['duration']??null;$annotations=$leg['annotation']['distance']??null;
        if (!is_numeric($dist)||!is_numeric($duration)||!is_finite((float)$dist)||!is_finite((float)$duration)||(float)$dist<0||(float)$duration<0||!is_array($annotations)) kr_error(502,'The routing service returned incomplete route legs.');
        $segments+=count($annotations);$ends[]=$segments;$clean[]=['distance'=>(float)$dist,'duration'=>(float)$duration];
    }
    if ($segments!==count($coords)-1) kr_error(502,'The routing service could not align its road geometry with the stops.');
    foreach (['distance','duration'] as $key) if (!is_numeric($route[$key]??null)||!is_finite((float)$route[$key])||(float)$route[$key]<0) kr_error(502,'The routing service returned invalid totals.');
    // 2.62.0: how far the router moved each stop to reach a road, when the provider says.
    $gaps=[];foreach (($data['waypoints']??[]) as $w) $gaps[]=(is_array($w)&&is_numeric($w['distance']??null)&&is_finite((float)$w['distance'])&&(float)$w['distance']>=0)?round((float)$w['distance'],1):null;
    $out=['geometry'=>['type'=>'LineString','coordinates'=>$coords],'legs'=>$clean,'leg_ends'=>$ends,'distance'=>(float)$route['distance'],'duration'=>(float)$route['duration'],'calculated_at'=>gmdate('c')];
    if (count($gaps)===$count && !in_array(null,$gaps,true)) $out['waypoint_gaps_m']=$gaps;
    return $out;
}
function kr_reserve(PDO $pdo): void {
    $pdo->beginTransaction();
    $pdo->exec('UPDATE routing_state SET last_started_ms=last_started_ms WHERE id=1');
    $last=(int)$pdo->query('SELECT last_started_ms FROM routing_state WHERE id=1')->fetchColumn();$now=(int)floor(microtime(true)*1000);
    if ($now-$last<1100) {$pdo->rollBack();header('Retry-After: 2');kr_error(429,'The routing service is busy. Wait two seconds, then retry.');}
    $since=gmdate('Y-m-d H:i:s',time()-3600);$client=kt_client_hash();
    $q=$pdo->prepare('SELECT COUNT(*) FROM routing_events WHERE client_hash=? AND created_at>=?');$q->execute([$client,$since]);
    if ((int)$q->fetchColumn()>=60) {$pdo->rollBack();kr_error(429,'This connection has reached the hourly routing limit. Cached routes still work. Please try again later.');}
    $pdo->prepare('DELETE FROM routing_events WHERE created_at<?')->execute([$since]);
    $pdo->prepare('INSERT INTO routing_events (client_hash,created_at) VALUES (?,?)')->execute([$client,kt_now()]);
    $pdo->prepare('UPDATE routing_state SET last_started_ms=? WHERE id=1')->execute([$now]);$pdo->commit();
}
function kr_provider(): string {
    // A local fixture server is allowed only under PHP's local development SAPI, never in deployed PHP-FPM.
    $fixture=getenv('KAMPTRAIL_TEST_ROUTER');
    if (PHP_SAPI==='cli-server' && is_string($fixture) && preg_match('~^http://127\.0\.0\.1:[0-9]+/$~D',$fixture)) return $fixture;
    $config=json_decode((string)file_get_contents(dirname(__DIR__,2).'/provider-config.json'),true);
    $url=$config['routing']??KR_PROVIDER;
    return is_string($url)&&preg_match('~^https://[a-z0-9.-]+/[^?#]*$~D',$url)?$url:KR_PROVIDER;
}
const KR_TABLE_PROVIDER = 'https://routing.openstreetmap.de/routed-car/table/v1/driving/';
const KR_TABLE_MAX = 25;
// 2.62.0: drive times from one origin to several destinations in one provider request (OSRM table service).
function kr_table_provider(): string {
    $fixture=getenv('KAMPTRAIL_TEST_ROUTER');
    if (PHP_SAPI==='cli-server' && is_string($fixture) && preg_match('~^http://127\.0\.0\.1:[0-9]+/$~D',$fixture)) return $fixture.'table/';
    $config=json_decode((string)file_get_contents(dirname(__DIR__,2).'/provider-config.json'),true);
    $url=$config['routing_table']??KR_TABLE_PROVIDER;
    return is_string($url)&&preg_match('~^https://[a-z0-9.-]+/[^?#]*$~D',$url)?$url:KR_TABLE_PROVIDER;
}
function kr_table_points($origin,$destinations): array {
    if (!is_array($destinations)||count($destinations)<1||count($destinations)>KR_TABLE_MAX) kr_error(422,'Choose between 1 and 25 destinations.');
    $points=kr_points(array_merge([$origin],array_values($destinations)) + []);
    return $points;
}
// Durations in seconds, distances in metres, and how far the router moved each point to reach a road.
// A destination with no road route is null, never an estimate.
// $toOrigin: times run from each other place to the first one (sources=1..n, destinations=0), so the matrix
// is a column. Otherwise from the first place to each other one (sources=0), a row.
function kr_table_query(int $count,bool $toOrigin): string {
    if (!$toOrigin) return '?sources=0&annotations=duration,distance';
    return '?sources='.implode(';',range(1,$count-1)).'&destinations=0&annotations=duration,distance';
}
function kr_table_normalize(array $data,int $count,bool $toOrigin=false): array {
    if (($data['code']??'')!=='Ok') kr_error(422,'No car route could be found for these places.');
    $rows=$data['durations']??null;$drows=$data['distances']??null;$sources=$data['sources']??null;$targets=$data['destinations']??null;
    if ($toOrigin) {
        if (!is_array($rows)||!is_array($drows)||count($rows)!==$count-1||count($drows)!==$count-1||!is_array($sources)||count($sources)!==$count-1||!is_array($targets)||count($targets)!==1) kr_error(502,'The routing service returned an incomplete table.');
        $durations=array_merge([0],array_map(fn($r)=>is_array($r)?($r[0]??null):null,$rows));$distances=array_merge([0],array_map(fn($r)=>is_array($r)?($r[0]??null):null,$drows));
        $originPoint=$targets[0];$others=array_merge([null],$sources);
    } else {
        $durations=$rows[0]??null;$distances=$drows[0]??null;
        if (!is_array($durations)||!is_array($distances)||count($durations)!==$count||count($distances)!==$count||!is_array($sources)||count($sources)!==1||!is_array($targets)||count($targets)!==$count) kr_error(502,'The routing service returned an incomplete table.');
        $originPoint=$sources[0];$others=$targets;
    }
    $gap=fn($w)=>(is_array($w)&&is_numeric($w['distance']??null)&&is_finite((float)$w['distance'])&&(float)$w['distance']>=0)?round((float)$w['distance'],1):null;
    $origin_gap=$gap($originPoint);
    if ($origin_gap===null) kr_error(502,'The routing service returned an invalid origin.');
    $out=[];
    for ($i=1;$i<$count;$i++) {
        $d=$durations[$i];$m=$distances[$i];$g=$gap($others[$i]);
        $ok=is_numeric($d)&&is_numeric($m)&&is_finite((float)$d)&&is_finite((float)$m)&&(float)$d>=0&&(float)$m>=0&&$g!==null;
        $out[]=$ok?['duration'=>(float)$d,'distance'=>(float)$m,'destination_gap_m'=>$g]:null;
    }
    return ['origin_gap_m'=>$origin_gap,'results'=>$out,'calculated_at'=>gmdate('c')];
}
