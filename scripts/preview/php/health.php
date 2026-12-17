<?php
// KampTrail preview health. States only, never paths or configuration values.
// It also proves isolation from the live site: PHP here must not see the production website folder.
declare(strict_types=1);
require __DIR__ . '/_lib/bootstrap.php';
kt_require_method('GET');
$release = json_decode((string)@file_get_contents(dirname(__DIR__) . '/release.json'), true);
$site = dirname(__DIR__, 2);
$production = dirname($site) . '/kamptrail.com';
$basedir = (string)ini_get('open_basedir');
$productionVisible = @is_dir($production) || @is_dir($production . '/private');
$previewConfig = str_ends_with(kt_config_path(), '/private/kamptrail-preview-config.php');
$isolated = $basedir !== '' && !$productionVisible && $previewConfig;
kt_json($isolated ? 200 : 503, [
    'ok' => $isolated,
    'preview' => true,
    'source_commit' => is_array($release) ? ($release['source_commit'] ?? null) : null,
    'pr' => is_array($release) ? ($release['pr'] ?? null) : null,
    'version' => is_array($release) ? ($release['version'] ?? null) : null,
    'database' => 'none',
    'routing' => 'forwarded_to_production',
    'open_basedir' => $basedir === '' ? 'missing' : 'set',
    'production_site_visible' => $productionVisible,
    'config_path' => $previewConfig ? 'preview' : 'unexpected',
]);
