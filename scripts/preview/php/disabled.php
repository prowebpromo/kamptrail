<?php
// KampTrail preview: this endpoint is disabled. The preview never stores or changes data.
declare(strict_types=1);
http_response_code(404);
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');
echo '{"ok":false,"error":"preview_disabled","message":"This feature is not available in the preview. Use kamptrail.com."}';
