<?php
declare(strict_types=1);
require_once __DIR__ . '/_lib/stay-elevation.php';
kt_require_method('GET');
try {
    $point = kse_point($_GET);
    $directory = dirname(__DIR__, 2) . '/private/kamptrail-stay-elevation';
    kf_dir($directory);
    $sample = kse_sample($directory, $point, time(), 'kse_http');
    if ($sample !== null) kt_json(200, $sample);
} catch (InvalidArgumentException $e) {
    kt_json(400, ['ok'=>false, 'error'=>'invalid_coordinates']);
} catch (Throwable $e) {
    error_log('KampTrail stay elevation: service unavailable');
}
header('Retry-After: 60');
kt_json(503, ['ok'=>false, 'error'=>'elevation_unavailable']);
