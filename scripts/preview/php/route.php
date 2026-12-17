<?php
// KampTrail preview: forwards to production's route.php. Preview never calls the routing provider.
declare(strict_types=1);
require __DIR__ . '/_lib/preview-proxy.php';
kp_forward('route.php', ['points'], 'Use the routing control on KampTrail.');
