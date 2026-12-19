<?php
declare(strict_types=1);
// Share lock, rate and private-cache primitives. The fire budget has its own directory.
require_once __DIR__ . '/stay-weather.php';

// NIFC WFIGS current service, item d1c32af3212341869b3c810f1a215824.
// Includes wildfire and prescribed fire. Not all incidents have a mapped perimeter.
const KSF_LAYER = 'https://services3.arcgis.com/T4QMspbfLg3qTGWY/arcgis/rest/services/WFIGS_Interagency_Perimeters_Current/FeatureServer/0';
const KSF_MILES = 25;

function ksf_point(array $query): array {
    if (count($query) !== 2) throw new InvalidArgumentException();
    $point = [];
    foreach (['lon'=>180, 'lat'=>90] as $key=>$limit) {
        $v = $query[$key] ?? null;
        if (!is_string($v) || !preg_match('/^-?\d{1,3}(?:\.\d{1,12})?$/D', $v) || abs((float)$v) > $limit)
            throw new InvalidArgumentException();
        $point[] = (float)$v;
    }
    return $point;
}

function ksf_url(array $point): string {
    return KSF_LAYER . '/query?' . http_build_query([
        'f'=>'json', 'where'=>'1=1', 'geometry'=>implode(',', $point),
        'geometryType'=>'esriGeometryPoint', 'inSR'=>4326, 'outSR'=>4326,
        'spatialRel'=>'esriSpatialRelIntersects', 'distance'=>KSF_MILES, 'units'=>'esriSRUnit_StatuteMile',
        'outFields'=>'poly_IncidentName,attr_IncidentTypeCategory,attr_PercentContained,poly_GISAcres,attr_ModifiedOnDateTime_dt,poly_PolygonDateTime',
        'returnGeometry'=>'true'
    ], '', '&', PHP_QUERY_RFC3986);
}

function ksf_http(string $url): array {
    kf_assert(str_starts_with($url, KSF_LAYER . '/query?'));
    $body = '';
    $ch = curl_init($url);
    curl_setopt_array($ch, [
        CURLOPT_USERAGENT=>'KampTrail/1.0 (+https://kamptrail.com/)',
        CURLOPT_FOLLOWLOCATION=>false, CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS,
        CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2,
        CURLOPT_CONNECTTIMEOUT_MS=>1200, CURLOPT_TIMEOUT_MS=>5500, CURLOPT_ENCODING=>'',
        CURLOPT_WRITEFUNCTION=>static function ($ch, $chunk) use (&$body) {
            if (strlen($body) + strlen($chunk) > 4194304) return 0;
            $body .= $chunk;
            return strlen($chunk);
        }
    ]);
    kf_assert(curl_exec($ch) === true);
    return [curl_getinfo($ch, CURLINFO_HTTP_CODE), $body];
}

// ArcGIS decides inclusion via geodesic buffer. These local tangent-plane distances
// are approximate for display only. Preserve all returned polygons, including holes.
function ksf_proximity(array $point, array $rings): array {
    kf_assert(count($rings) > 0);
    [$lon, $lat] = $point;
    $scale = cos(deg2rad($lat));
    $inside = false;
    $best = INF;
    foreach ($rings as $ring) {
        kf_assert(is_array($ring) && count($ring) >= 4 && $ring[0] == end($ring));
        $area = 0.0;
        foreach ($ring as $i=>$xy) {
            kf_assert(is_array($xy) && kf_number($xy[0] ?? null, -180, 180) && kf_number($xy[1] ?? null, -90, 90));
            $x = (fmod($xy[0] - $lon + 540, 360) - 180) * $scale;
            $y = $xy[1] - $lat;
            if ($i > 0) {
                $dx = $x - $px; $dy = $y - $py;
                $area += $px * $y - $x * $py;
                if (($py > 0) !== ($y > 0) && $px - $py * $dx / $dy > 0) $inside = !$inside;
                $len2 = $dx*$dx + $dy*$dy;
                $t = $len2 > 0 ? max(0, min(1, -($px*$dx + $py*$dy) / $len2)) : 0;
                $best = min($best, hypot($px + $t*$dx, $py + $t*$dy));
            }
            $px = $x; $py = $y;
        }
        kf_assert($area != 0.0);
    }
    $inside = $inside || $best < 1e-10;
    return ['inside'=>$inside, 'distance_mi'=>$inside ? 0 : round(deg2rad($best) * 3958.76, 2)];
}

function ksf_date($ms): ?string {
    return kf_number($ms, 1, 4133980800000) ? gmdate('Y-m-d\TH:i:s\Z', (int)($ms / 1000)) : null;
}

function ksf_parse(array $point, int $now, array $response): array {
    [$status, $raw] = $response;
    kf_assert($status === 200);
    // Decode objects as objects: a malformed {} must never become a valid empty [].
    $body = json_decode($raw, false, 32, JSON_THROW_ON_ERROR);
    kf_assert(is_object($body) && !property_exists($body, 'error') && !property_exists($body, 'nextPageToken')
        && (!property_exists($body, 'exceededTransferLimit') || $body->exceededTransferLimit === false)
        && is_array($body->features ?? null) && count($body->features) < 2000);
    // WFIGS omits geometry metadata for an empty result. Require the observed layer ID fields instead.
    $empty = $body->features === [] && !property_exists($body, 'geometryType') && !property_exists($body, 'spatialReference')
        && ($body->objectIdFieldName ?? null) === 'OBJECTID' && ($body->globalIdFieldName ?? null) === 'GlobalID'
        && ($body->uniqueIdField->name ?? null) === 'OBJECTID' && ($body->uniqueIdField->isSystemMaintained ?? null) === true;
    kf_assert($empty || (($body->geometryType ?? null) === 'esriGeometryPolygon' && ($body->spatialReference->wkid ?? null) === 4326));
    $items = [];
    foreach ($body->features as $feature) {
        $a = $feature->attributes ?? null;
        kf_assert(is_object($a) && is_array($feature->geometry->rings ?? null));
        $name = is_string($a->poly_IncidentName ?? null) ? trim($a->poly_IncidentName) : '';
        $items[] = ksf_proximity($point, $feature->geometry->rings) + [
            'name'=>$name !== '' ? $name : null,
            'type'=>in_array($a->attr_IncidentTypeCategory ?? null, ['WF','RX'], true) ? $a->attr_IncidentTypeCategory : null,
            'containment_pct'=>kf_number($a->attr_PercentContained ?? null, 0, 100) ? $a->attr_PercentContained : null,
            'acres'=>kf_number($a->poly_GISAcres ?? null, 0, PHP_FLOAT_MAX) ? $a->poly_GISAcres : null,
            'source_at'=>ksf_date($a->attr_ModifiedOnDateTime_dt ?? null),
            'perimeter_at'=>ksf_date($a->poly_PolygonDateTime ?? null)
        ];
    }
    usort($items, fn($a, $b)=>$a['distance_mi'] <=> $b['distance_mi']);
    return ['ok'=>true, 'radius_mi'=>KSF_MILES, 'source'=>KSF_LAYER,
        'fetched_at'=>gmdate('Y-m-d\TH:i:s\Z', $now), 'items'=>$items];
}

function ksf_cached(string $dir, array $point, int $now, callable $http): ?array {
    $url = ksf_url($point);
    $hash = hash('sha256', $url);
    $path = $dir . '/' . substr($hash, 0, 3);
    $lock = ksw_lock("$path.lock", 9);
    if (!$lock) return null;
    try {
        $entry = json_decode(kf_read("$path.json", 32768) ?? 'null', true);
        if (($entry['until'] ?? 0) > $now) {
            if ($entry['hash'] !== $hash || $entry['time'] > $now + 10) return null;
            return $entry['value'];
        }
        ksw_budget($dir, $now);
        try {
            $value = ksf_parse($point, $now, $http($url));
            $json = json_encode(['hash'=>$hash,'time'=>$now,'until'=>$now+900,'value'=>$value], JSON_THROW_ON_ERROR);
            kf_assert(strlen($json) <= 32768);
        } catch (Throwable $e) {
            // Fail closed on timeouts, ArcGIS errors, oversized or incomplete/paginated datasets.
            $value = null;
            $json = json_encode(['hash'=>$hash,'time'=>$now,'until'=>$now+60,'value'=>null], JSON_THROW_ON_ERROR);
        }
        kf_write("$path.json", $json);
        return $value;
    } finally { kf_unlock($lock); }
}
