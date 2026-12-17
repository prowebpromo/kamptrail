<?php
// KampTrail preview: forwards to production's drive-times.php. Preview never calls the routing provider.
declare(strict_types=1);
require __DIR__ . '/_lib/preview-proxy.php';
kp_forward('drive-times.php', ['origin', 'destinations', 'direction'], 'Use the drive-time control on KampTrail.');
