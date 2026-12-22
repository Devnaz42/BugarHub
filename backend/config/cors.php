<?php

$rawOrigins = array_filter([
    (string) env('FRONTEND_URL', ''),
    (string) env('FRONTEND_URLS', ''),
]);

$frontendOrigins = array_values(array_unique(array_filter(array_map(
    static fn (string $origin): string => rtrim(trim($origin), '/'),
    explode(',', $rawOrigins !== [] ? implode(',', $rawOrigins) : 'http://localhost:5173,http://127.0.0.1:5173')
))));

return [

    'paths' => ['api/*', 'sanctum/csrf-cookie'],

    'allowed_methods' => ['*'],

    'allowed_origins' => $frontendOrigins,

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    'exposed_headers' => [],

    'max_age' => 0,

    'supports_credentials' => false,

];
