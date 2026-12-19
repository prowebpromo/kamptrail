<?php
declare(strict_types=1);
require_once __DIR__ . '/_lib/stay-nps.php';
kt_require_method('GET');
try {
    $code = ksn_code($_GET);
    if (!ksn_enabled()) kt_json(200, ['ok'=>false, 'enabled'=>false]);
    $dir = dirname(__DIR__, 2) . '/private/kamptrail-stay-nps';
    kf_dir($dir);
    $result = ksn_cached($dir, $code, time(), 'ksn_http');
    if ($result !== null) kt_json(200, $result);
} catch (InvalidArgumentException $e) {
    kt_json(400, ['ok'=>false, 'error'=>'invalid_park_code']);
} catch (Throwable $e) {
    // Never log request headers, upstream error bodies or credentials.
}
header('Retry-After: 60');
kt_json(503, ['ok'=>false, 'error'=>'nps_alerts_unknown']);
