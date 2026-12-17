<?php
// KampTrail preview: configuration template. It holds no secrets because the preview needs none.
//
// The preview has no database, no moderator, no mail and no routing salt. Its routing endpoints forward to
// https://kamptrail.com/api/, so production's limiter and budget apply. Every write endpoint returns 404.
//
// You do not need to create this file. The preview runs without it. If you create it anyway, put it here and
// nowhere else, with permissions 600:
//
//   /home/<account>/domains/preview.kamptrail.com/private/kamptrail-preview-config.php
//
// The preview bootstrap reads only that path. It ignores the KAMPTRAIL_CONFIG environment variable and never
// reads kamptrail-config.php. Its kt_db() always returns null, so a 'db' entry here would have no effect.
// Never copy production values (database, moderator password, SMTP, FCC token, ip_salt) into this file.
//
// The same private folder holds the password file for HTTP basic auth (see docs/preview/PREVIEW.md):
//
//   /home/<account>/domains/preview.kamptrail.com/private/.htpasswd
//
// and the read-only caches that environment, forecast and route-terrain lookups create on first use.
declare(strict_types=1);

return [
    'preview' => true,
];
