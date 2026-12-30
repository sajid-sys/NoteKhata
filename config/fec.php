<?php

return [
    // The same values the browser uses; both are public by design. The URL also
    // works when copied with the /rest/v1/ ending.
    'supabase_url' => preg_replace('~/(rest/v1/?)?$~', '', (string) env('VITE_SUPABASE_URL', '')),
    'supabase_key' => env('VITE_SUPABASE_PUBLISHABLE_KEY'),

    // Comma-separated. Admins manage shared folders and the syllabus.
    'admin_emails' => env('ADMIN_EMAILS', ''),
    'admin_uids' => env('ADMIN_UIDS', ''),

    // Accept `dev:<uid>:<email>` tokens. Ignored unless APP_ENV is local or testing.
    'dev_auth' => (bool) env('ENABLE_DEV_AUTH', false),
];
