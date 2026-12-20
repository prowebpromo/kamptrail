<?php
declare(strict_types=1);
// NOAA/NWS https://www.weather.gov/documentation/services-web-api
// Reuse the existing forecast cache primitives, not its NDFD sample data.
require_once __DIR__ . '/forecast.php';

const KSW_HOST = 'https://api.weather.gov';
const KSW_TTL = ['point'=>86400, 'forecast'=>3600, 'alerts'=>900];

function ksw_point(array $query): string {
    if (count($query) !== 2) throw new InvalidArgumentException();
    $coordinates = [];
    foreach (['lat'=>90, 'lon'=>180] as $key=>$limit) {
        $v = $query[$key] ?? null;
        if (!is_string($v) || !preg_match('/^-?\d{1,3}(?:\.\d{1,12})?$/D', $v) || abs((float)$v) > $limit)
            throw new InvalidArgumentException();
        $coordinates[] = rtrim(rtrim(number_format((float)$v, 4, '.', ''), '0'), '.');
    }
    return KSW_HOST . '/points/' . implode(',', $coordinates);
}

function ksw_http(string $url): array {
    kf_assert(str_starts_with($url, KSW_HOST . '/'));
    $body = '';
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_USERAGENT=>'KampTrail/1.0 (+https://kamptrail.com/)',
        CURLOPT_HTTPHEADER=>['Accept: application/geo+json'],
        CURLOPT_FOLLOWLOCATION=>false, CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,
        CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2,
        CURLOPT_CONNECTTIMEOUT_MS=>1000, CURLOPT_TIMEOUT_MS=>3000,
        CURLOPT_ENCODING=>'',
        CURLOPT_WRITEFUNCTION=>static function ($ch, $chunk) use (&$body) {
            if (strlen($body) + strlen($chunk) > 4194304) return 0;
            $body .= $chunk;
            return strlen($chunk);
        }
    ]);
    kf_assert(curl_exec($ch) === true && curl_getinfo($ch, CURLINFO_HTTP_CODE) === 200);
    // In associative mode PHP would turn both an empty object and an empty list into [].
    if (str_starts_with($url, KSW_HOST . '/alerts?'))
        kf_assert(is_array(json_decode($body, false, 64, JSON_THROW_ON_ERROR)->features ?? null));
    return json_decode($body, true, 64, JSON_THROW_ON_ERROR);
}

function ksw_normalize(string $kind, array $body): array {
    $properties = $body['properties'] ?? [];
    if ($kind === 'point') {
        // Never fetch arbitrary links from NWS. A nearest city can be across the state line.
        $grid = $properties['forecast'] ?? '';
        $zone = $properties['forecastZone'] ?? '';
        $state = null;
        if (is_string($zone) && preg_match('~^https://api\.weather\.gov/zones/forecast/([A-Z]{2})Z\d{3}$~D', $zone, $m)
            && in_array($m[1], KF_STATES, true)) $state = $m[1];
        if (!is_string($grid) || !preg_match('~^https://api\.weather\.gov/gridpoints/[A-Z0-9]{3}/\d{1,4},\d{1,4}/forecast$~D', $grid))
            $grid = null;
        kf_assert($grid !== null || $state !== null);
        return ['grid'=>$grid,'state'=>$state];
    }
    if ($kind === 'forecast') {
        $periods = $properties['periods'] ?? null;
        kf_assert(is_array($periods) && array_is_list($periods) && count($periods) >= 1 && count($periods) <= 16);
        $rows = [];
        foreach ($periods as $p) {
            foreach (['name','startTime','endTime','shortForecast'] as $key)
                kf_assert(is_string($p[$key] ?? null) && trim($p[$key]) !== '');
            kf_assert(strtotime($p['startTime']) !== false && strtotime($p['endTime']) > strtotime($p['startTime']));
            kf_assert(is_bool($p['isDaytime'] ?? null) && kf_number($p['temperature'] ?? null, -200, 200)
                && in_array($p['temperatureUnit'] ?? null, ['F','C'], true));
            $rows[] = array_intersect_key($p, array_flip(['name','startTime','endTime','shortForecast','isDaytime','temperature','temperatureUnit']));
        }
        return ['periods'=>$rows];
    }
    $features = $body['features'] ?? null;
    kf_assert(($body['type'] ?? null) === 'FeatureCollection' && is_array($features) && array_is_list($features)
        && !isset($body['pagination']['next']));
    $items = [];
    foreach ($features as $feature) {
        $p = $feature['properties'] ?? [];
        foreach (['event','severity','expires'] as $key)
            kf_assert(is_string($p[$key] ?? null) && trim($p[$key]) !== '');
        kf_assert(strtotime($p['expires']) !== false && is_string($p['headline'] ?? ''));
        $items[] = ['event'=>$p['event'], 'headline'=>$p['headline'] ?? $p['event'], 'severity'=>$p['severity'], 'expires'=>$p['expires']];
    }
    return ['items'=>$items];
}

// A burst of cards can share one upstream request. Wait briefly for its cache, never indefinitely.
function ksw_lock(string $path, int $attempts) {
    while (($lock = kf_lock($path)) === null && --$attempts > 0) usleep(25000);
    return $lock;
}

// Bound upstream traffic across clients, including random coordinate cache misses.
function ksw_budget(string $dir, int $now): void {
    $lock = ksw_lock("$dir/budget.lock", 5);
    kf_assert($lock !== null);
    try {
        $path = "$dir/budget.json";
        $entry = json_decode(kf_read($path, 128) ?? '[]', true);
        $minute = intdiv($now, 60);
        $count = ($entry['minute'] ?? null) === $minute ? $entry['count'] : 0;
        kf_assert($count < 60);
        kf_write($path, json_encode(['minute'=>$minute,'count'=>$count+1], JSON_THROW_ON_ERROR));
    } finally { kf_unlock($lock); }
}

function ksw_cached(string $dir, string $kind, string $url, int $now, callable $http): ?array {
    // Fixed slots bound disk use. Verify the full URL before reuse and never evict a fresh result.
    // 2.66.3 (WO-08 L2): a colliding fresh entry no longer denies service: one bounded second slot (256 per kind) is probed.
    $hash = hash('sha256', $url);
    $slot = $kind === 'alerts' ? substr($url, -2) : substr($hash, 0, 3);
    $files = ["$dir/$kind-$slot", "$dir/$kind-x" . substr($hash, 3, 2)];
    $limit = ['point'=>1024,'forecast'=>16384,'alerts'=>524288][$kind];
    return kf_slot_cache($files, $limit, $now, fn($p)=>ksw_lock($p, 33), fn($e)=>($e['source'] ?? null) === $url,
        function() use ($dir, $kind, $url, $now, $http, $limit) {
            ksw_budget($dir, $now);
            try {
                $value = ksw_normalize($kind, $http($url));
                $value['source'] = $url;
                $value['fetched_at'] = gmdate('Y-m-d\TH:i:s\Z', $now);
                $until = $now + KSW_TTL[$kind];
                $json = json_encode(['source'=>$url,'time'=>$now,'until'=>$until,'value'=>$value], JSON_THROW_ON_ERROR);
                kf_assert(strlen($json) <= $limit);
            } catch (Throwable $e) {
                // Back off errors briefly. They never become empty alerts or a usable forecast.
                $value = null;
                $json = json_encode(['source'=>$url,'time'=>$now,'until'=>$now+60,'value'=>null], JSON_THROW_ON_ERROR);
            }
            return [$value, $json];
        });
}

function ksw_weather(string $dir, string $url, int $now, callable $http): ?array {
    $point = ksw_cached($dir, 'point', $url, $now, $http);
    if ($point === null) return null;
    $state = $point['state'];
    $forecast = $alerts = null;
    if ($point['grid'] !== null) {
        try {
            $forecast = ksw_cached($dir, 'forecast', $point['grid'], $now, $http);
            if ($forecast !== null) {
                $forecast['periods'] = array_values(array_filter($forecast['periods'], fn($p)=>strtotime($p['endTime']) > $now));
                if (!$forecast['periods']) $forecast = null;
            }
        } catch (Throwable $e) { $forecast = null; }
    }
    if ($state !== null) {
        try {
            // Direct target of /alerts/active, without following HTTP redirects.
            $alerts = ksw_cached($dir, 'alerts', KSW_HOST . '/alerts?active=true&area=' . $state, $now, $http);
            if ($alerts !== null) $alerts['items'] = array_values(array_filter($alerts['items'], fn($a)=>strtotime($a['expires']) > $now));
        } catch (Throwable $e) { $alerts = null; }
    }
    if ($forecast === null && $alerts === null) return null;
    return ['ok'=>true,'state'=>$state,'forecast'=>$forecast,'alerts'=>$alerts];
}
