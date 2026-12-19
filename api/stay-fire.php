<?php
declare(strict_types=1);
require_once __DIR__ . '/_lib/stay-fire.php';
kt_require_method('GET');
try {
    $point = ksf_point($_GET);
    $dir = dirname(__DIR__, 2) . '/private/kamptrail-stay-fire';
    kf_dir($dir);
    $result = ksf_cached($dir, $point, time(), 'ksf_http');
    if ($result !== null) kt_json(200, $result);
} catch (InvalidArgumentException $e) {
    kt_json(400, ['ok'=>false, 'error'=>'invalid_coordinates']);
} catch (Throwable $e) {
    error_log('KampTrail: WFIGS unavailable');
}
header('Retry-After: 60');
kt_json(503, ['ok'=>false, 'error'=>'perimeters_unknown']);
