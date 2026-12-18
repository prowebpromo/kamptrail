<?php
declare(strict_types=1);
require_once __DIR__ . '/_lib/stay-weather.php';
kt_require_method('GET');
try {
    $point = ksw_point($_GET);
    $directory = dirname(__DIR__, 2) . '/private/kamptrail-stay-weather';
    kf_dir($directory);
    $weather = ksw_weather($directory, $point, time(), 'ksw_http');
    if ($weather !== null) kt_json(200, $weather);
} catch (InvalidArgumentException $e) {
    kt_json(400, ['ok'=>false, 'error'=>'invalid_coordinates']);
} catch (Throwable $e) {
    error_log('KampTrail stay weather: service unavailable');
}
header('Retry-After: 60');
kt_json(503, ['ok'=>false, 'error'=>'weather_unavailable']);
