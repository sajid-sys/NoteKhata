<?php

return [
    // The same web key the browser uses; it is public by design.
    'firebase_api_key' => env('VITE_FIREBASE_API_KEY'),

    // Comma-separated. Admins manage shared folders and the syllabus.
    'admin_emails' => env('ADMIN_EMAILS', ''),
    'admin_uids' => env('ADMIN_UIDS', ''),

    // Accept `dev:<uid>:<email>` tokens. Ignored unless APP_ENV is local or testing.
    'dev_auth' => (bool) env('ENABLE_DEV_AUTH', false),
];
