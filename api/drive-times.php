<?php
// 2.62.0: road drive times from one origin to up to 25 destinations, in one provider request.
// Passenger-car routing. Same server rate limit and hourly budget as route.php. Nothing is stored.
declare(strict_types=1);
require __DIR__ . '/_lib/routing.php';
kt_require_method('POST');
$origin=$_SERVER['HTTP_ORIGIN']??'';
if ($origin!=='' && parse_url($origin,PHP_URL_HOST)!==explode(':',$_SERVER['HTTP_HOST']??'')[0]) kr_error(403,'Use the drive-time control on KampTrail.');
$body=kt_json_body(5000);
$points=kr_table_points($body['origin']??null,$body['destinations']??null);
$direction=$body['direction']??'from';
if (!in_array($direction,['from','to'],true)) kr_error(422,'Choose times from or to the first place.');
$toOrigin=$direction==='to';
$pdo=kt_db();
if (!$pdo || !in_array('003_routing',kt_applied_migrations($pdo),true)) kr_error(503,'Road routing is temporarily unavailable. Saved stops and external directions still work.');
try {
    kr_reserve($pdo);
    $coords=implode(';',array_map(fn($p)=>$p[0].','.$p[1],$points));
    $url=kr_table_provider().$coords.kr_table_query(count($points),$toOrigin);
    $context=stream_context_create(['http'=>['timeout'=>15,'ignore_errors'=>true,'header'=>"User-Agent: KampTrail route planner (+https://github.com/prowebpromo/kamptrail)\r\nAccept: application/json\r\n"]]);
    $raw=@file_get_contents($url,false,$context,0,KR_MAX_RESPONSE+1);
    $status=0;foreach (($http_response_header??[]) as $h) if (preg_match('~^HTTP/\S+\s+(\d{3})~',$h,$m)) $status=(int)$m[1];
    if (!is_string($raw)||strlen($raw)>KR_MAX_RESPONSE) kr_error(502,'Road routing is unavailable right now. Try again later.');
    $data=json_decode($raw,true);
    // A provider without the table service says so; the client then times a few chosen places one at a time.
    if ($status===400 && is_array($data) && in_array($data['code']??'',['NotImplemented','InvalidService'],true)) kt_json(501,['ok'=>false,'table_unavailable'=>true,'message'=>'Drive times for several places at once are unavailable. Choose up to five places.']);
    if (!is_array($data)) kr_error(502,'Road routing is unavailable right now. Try again later.');
    kt_json(200,['ok'=>true,'provider'=>'FOSSGIS OSRM car routing']+kr_table_normalize($data,count($points),$toOrigin));
} catch (Throwable $e) {
    if ($pdo->inTransaction())$pdo->rollBack();
    error_log('KampTrail drive times: provider request failed');kr_error(502,'Road routing is unavailable right now. Saved stops and external directions still work.');
}
