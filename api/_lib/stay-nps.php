<?php
declare(strict_types=1);
require_once __DIR__ . '/forecast.php';

// https://www.nps.gov/subjects/developer/guides.htm
// Park codes must come from explicit agency evidence. Never derive a park from a nearby point.
const KSN_ENDPOINT = 'https://developer.nps.gov/api/v1/alerts';

function ksn_code(array $query): string {
    $code = $query['parkCode'] ?? null;
    if (count($query) !== 1 || !is_string($code) || !preg_match('/^[a-zA-Z]{4}$/D', $code))
        throw new InvalidArgumentException();
    return strtolower($code);
}

function ksn_enabled(): bool {
    $key = getenv('KAMPTRAIL_NPS_API_KEY');
    if ($key === false || $key === '') return false;
    kf_assert(preg_match('/^[a-zA-Z0-9]{40}$/D', $key) === 1);
    return true;
}

function ksn_http(string $code): array {
    kf_assert(ksn_enabled());
    $key = getenv('KAMPTRAIL_NPS_API_KEY');
    $ch = curl_init(KSN_ENDPOINT . '?parkCode=' . ksn_code(['parkCode'=>$code]) . '&limit=100&start=0');
    $body = '';
    curl_setopt_array($ch, [
        CURLOPT_USERAGENT=>'KampTrail/1.0 (+https://kamptrail.com/)',
        CURLOPT_HTTPHEADER=>['Accept: application/json', 'X-Api-Key: ' . $key],
        CURLOPT_FOLLOWLOCATION=>false, CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,
        CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2,
        CURLOPT_CONNECTTIMEOUT_MS=>1000, CURLOPT_TIMEOUT_MS=>3500, CURLOPT_ENCODING=>'',
        CURLOPT_WRITEFUNCTION=>static function ($ch, $chunk) use (&$body) {
            if (strlen($body) + strlen($chunk) > 524288) return 0;
            $body .= $chunk;
            return strlen($chunk);
        }
    ]);
    kf_assert(curl_exec($ch) === true && curl_getinfo($ch, CURLINFO_HTTP_CODE) === 200);
    kf_assert(!str_contains($body, $key));
    $data = json_decode($body, false, 32, JSON_THROW_ON_ERROR);
    kf_assert(is_object($data) && is_array($data->data ?? null) && !property_exists($data, 'error'));
    return ['total'=>$data->total ?? null, 'start'=>$data->start ?? null, 'data'=>$data->data];
}

function ksn_normalize(string $code, int $now, array $body): array {
    $rows = $body['data'] ?? null;
    kf_assert(is_array($rows) && array_is_list($rows) && count($rows) <= 100);
    // A missing page must never look like a complete list of alerts.
    kf_assert(in_array($body['start'] ?? null, [0,'0'], true)
        && in_array($body['total'] ?? null, [count($rows), (string)count($rows)], true));
    $items = [];
    foreach ($rows as $row) {
        kf_assert(is_object($row) && is_string($row->parkCode ?? null) && strtolower($row->parkCode) === $code);
        foreach (['title','category','description'] as $field)
            kf_assert(is_string($row->$field ?? null) && trim($row->$field) !== '');
        $url = $row->url ?? null;
        if (!is_string($url) || !preg_match('~^https://(?:www\.)?nps\.gov/~i', $url)
            || !filter_var($url, FILTER_VALIDATE_URL)) $url = null;
        $items[] = ['title'=>$row->title, 'category'=>$row->category, 'description'=>$row->description, 'url'=>$url];
    }
    return ['ok'=>true, 'enabled'=>true, 'park_code'=>$code, 'fetched_at'=>gmdate('Y-m-d\TH:i:s\Z', $now),
        'source'=>'https://www.nps.gov/planyourvisit/alerts.htm', 'items'=>$items];
}

// At most ten misses per minute across all clients, below the default 1,000/hour per key.
function ksn_budget(string $dir, int $now): void {
    $lock = kf_lock("$dir/budget.lock");
    kf_assert($lock !== null);
    try {
        $path = "$dir/budget.json";
        $last = json_decode(kf_read($path, 128) ?? '[]', true);
        $minute = intdiv($now, 60);
        $used = ($last['minute'] ?? null) === $minute ? $last['used'] : 0;
        kf_assert($used < 10);
        kf_write($path, json_encode(['minute'=>$minute, 'used'=>$used+1], JSON_THROW_ON_ERROR));
    } finally { kf_unlock($lock); }
}

function ksn_cached(string $dir, string $code, int $now, callable $http): ?array {
    $path = $dir . '/' . substr(hash('sha256', $code), 0, 3);
    $lock = kf_lock("$path.lock");
    if (!$lock) return null;
    try {
        $entry = json_decode(kf_read("$path.json", 65536) ?? 'null', true);
        if (($entry['until'] ?? 0) > $now) {
            if ($entry['code'] !== $code || $entry['time'] > $now + 10) return null;
            return $entry['value'];
        }
        ksn_budget($dir, $now);
        try {
            $value = ksn_normalize($code, $now, $http($code));
            $json = json_encode(['code'=>$code, 'time'=>$now, 'until'=>$now+900, 'value'=>$value], JSON_THROW_ON_ERROR);
            kf_assert(strlen($json) <= 65536);
        } catch (Throwable $e) {
            $value = null;
            $json = json_encode(['code'=>$code, 'time'=>$now, 'until'=>$now+60, 'value'=>null], JSON_THROW_ON_ERROR);
        }
        kf_write("$path.json", $json);
        return $value;
    } finally { kf_unlock($lock); }
}
