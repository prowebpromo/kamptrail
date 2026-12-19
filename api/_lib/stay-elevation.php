<?php
declare(strict_types=1);
// Isolated budget/cache, shared private I/O and coordinate validation.
require_once __DIR__ . '/stay-weather.php';

// The National Map EPQS returns interpolated point estimates, not surveyed heights or trail gain.
// https://epqs.nationalmap.gov/v1/docs/
const KSE_EPQS = 'https://epqs.nationalmap.gov/v1/json';

function kse_point(array $query): array {
    ksw_point($query); // Strict decimal and range checks. Preserve more precision than weather grids.
    return ['x'=>number_format((float)$query['lon'], 7, '.', ''), 'y'=>number_format((float)$query['lat'], 7, '.', '')];
}

function kse_url(array $point): string {
    return KSE_EPQS . '?' . http_build_query([
        'x'=>$point['x'], 'y'=>$point['y'], 'wkid'=>4326, 'units'=>'Feet', 'includeDate'=>'false'
    ], '', '&', PHP_QUERY_RFC3986);
}

function kse_http(string $url): array {
    kf_assert(str_starts_with($url, KSE_EPQS . '?'));
    $ch = curl_init($url);
    $body = '';
    curl_setopt_array($ch, [
        CURLOPT_USERAGENT=>'KampTrail/1.0 (+https://kamptrail.com/)',
        CURLOPT_FOLLOWLOCATION=>false, CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,
        CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2,
        CURLOPT_CONNECTTIMEOUT_MS=>1200, CURLOPT_TIMEOUT_MS=>4000, CURLOPT_ENCODING=>'',
        CURLOPT_WRITEFUNCTION=>static function ($ch, $chunk) use (&$body) {
            if (strlen($body) + strlen($chunk) > 16384) return 0;
            $body .= $chunk;
            return strlen($chunk);
        }
    ]);
    kf_assert(curl_exec($ch) === true);
    return [curl_getinfo($ch, CURLINFO_HTTP_CODE), $body];
}

function kse_feet(array $point, array $response): int {
    [$status, $body] = $response;
    kf_assert($status === 200);
    $data = json_decode($body, true, 16, JSON_THROW_ON_ERROR);
    $location = $data['location'] ?? [];
    kf_assert(!isset($data['error']) && ($location['spatialReference']['wkid'] ?? null) === 4326);
    foreach (['x'=>180, 'y'=>90] as $axis=>$limit) {
        kf_assert(kf_number($location[$axis] ?? null, -$limit, $limit)
            && abs($location[$axis] - (float)$point[$axis]) <= 0.000001);
    }
    $value = $data['value'] ?? null;
    if (is_string($value) && preg_match('/^-?\d+(?:\.\d+)?$/D', $value)) $value = (float)$value;
    // Keep zero and below-sea-level terrain. Reject NoData sentinels and implausible US heights.
    kf_assert(kf_number($value, -500, 21000));
    return (int)round($value);
}

// No TTL for confirmed points. Cap private storage at 4096 buckets of 64 points.
// Never reuse another point's height or evict an established entry when a bucket is full.
function kse_sample(string $dir, array $point, int $now, callable $http): ?array {
    $url = kse_url($point);
    $file = "$dir/epqs-v1-" . substr(hash('sha256', $url), 0, 3);
    $lock = ksw_lock("$file.lock", 33);
    if ($lock === null) return null;
    try {
        $samples = json_decode(kf_read("$file.json", 16384) ?? '{}', true, 8, JSON_THROW_ON_ERROR);
        kf_assert(is_array($samples));
        foreach ($samples as $id=>$entry) {
            if (isset($entry['retry']) && $entry['retry'] <= $now) unset($samples[$id]);
        }
        if (!isset($samples[$url])) {
            if (count($samples) >= 64) return null;
            ksw_budget($dir, $now);
            try {
                $samples[$url] = ['feet'=>kse_feet($point, $http($url)), 'time'=>$now];
            } catch (Throwable $e) {
                $samples[$url] = ['retry'=>$now + 60];
            }
            kf_write("$file.json", json_encode($samples, JSON_THROW_ON_ERROR | JSON_UNESCAPED_SLASHES));
        }
        $sample = $samples[$url];
        if (isset($sample['retry'])) return null;
        kf_assert(kf_int($sample['feet'] ?? null, -500, 21000) && kf_int($sample['time'] ?? null, 1, $now + 10));
        return ['ok'=>true, 'feet'=>$sample['feet'], 'source'=>$url, 'fetched_at'=>gmdate('Y-m-d\TH:i:s\Z', $sample['time'])];
    } finally { kf_unlock($lock); }
}
