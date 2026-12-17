<?php
// KampTrail preview: road routing is forwarded to production, never to the routing provider.
// Production's single rate limiter and hourly budget then govern preview and production traffic together.
// Nothing is stored. No database. Never add a straight-line fallback.
declare(strict_types=1);
require_once __DIR__ . '/bootstrap.php';

const KP_UPSTREAM = 'https://kamptrail.com/api/';
const KP_MAX_BODY = 5000;
const KP_MAX_RESPONSE = 5100000;
const KP_TIMEOUT = 25;
const KP_PASS_STATUS = [200, 400, 403, 405, 413, 422, 429, 501, 502, 503];
const KP_UNAVAILABLE = 'Road routing is unavailable right now. Saved stops and external directions still work.';

function kp_upstream(): string {
    // A local fixture is allowed only under PHP's development server on loopback, never in deployed PHP.
    $fixture = getenv('KAMPTRAIL_PREVIEW_TEST_UPSTREAM');
    if (PHP_SAPI === 'cli-server' && is_string($fixture) && preg_match('~^http://127\.0\.0\.1:[0-9]+/api/$~D', $fixture)) return $fixture;
    return KP_UPSTREAM;
}

function kp_fail(): never {
    kt_json(502, ['ok' => false, 'message' => KP_UNAVAILABLE]);
}

/** @param list<string> $keys Request fields production reads. Everything else is dropped. */
function kp_forward(string $endpoint, array $keys, string $originMessage): never {
    kt_require_method('POST');
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin !== '' && parse_url($origin, PHP_URL_HOST) !== explode(':', $_SERVER['HTTP_HOST'] ?? '')[0]) kt_json(403, ['ok' => false, 'message' => $originMessage]);
    $body = kt_json_body(KP_MAX_BODY);
    $payload = [];
    foreach ($keys as $key) if (array_key_exists($key, $body)) $payload[$key] = $body[$key];
    $content = json_encode((object)$payload, JSON_UNESCAPED_SLASHES | JSON_PRESERVE_ZERO_FRACTION);
    if (!is_string($content)) kt_json(400, ['ok' => false, 'error' => 'invalid_json']);
    // Server to server: no Origin, no cookies, no Authorization. Production allows an empty Origin.
    $context = stream_context_create([
        'http' => ['method' => 'POST', 'timeout' => KP_TIMEOUT, 'ignore_errors' => true, 'follow_location' => 0, 'max_redirects' => 1,
            'header' => "Content-Type: application/json\r\nAccept: application/json\r\nUser-Agent: KampTrail preview proxy (+https://github.com/prowebpromo/kamptrail)\r\n",
            'content' => $content],
        'ssl' => ['verify_peer' => true, 'verify_peer_name' => true],
    ]);
    $raw = @file_get_contents(kp_upstream() . $endpoint, false, $context, 0, KP_MAX_RESPONSE + 1);
    $status = 0; $retry = null; $type = '';
    foreach (($http_response_header ?? []) as $h) {
        if (preg_match('~^HTTP/\S+\s+(\d{3})~', $h, $m)) { $status = (int)$m[1]; $retry = null; $type = ''; }
        elseif (preg_match('~^Retry-After:\s*(\d{1,4})\s*$~i', $h, $m)) $retry = (int)$m[1];
        elseif (preg_match('~^Content-Type:\s*(.+)$~i', $h, $m)) $type = strtolower(trim($m[1]));
    }
    if (!is_string($raw) || strlen($raw) > KP_MAX_RESPONSE || !in_array($status, KP_PASS_STATUS, true) || !str_starts_with($type, 'application/json')) {
        error_log('KampTrail preview: production routing request failed');
        kp_fail();
    }
    $data = json_decode($raw, true);
    if (!is_array($data) || !is_bool($data['ok'] ?? null)) kp_fail();
    http_response_code($status);
    kt_headers();
    if ($retry !== null && $retry <= 3600) header('Retry-After: ' . $retry);
    echo $raw;
    exit;
}
