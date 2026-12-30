<?php

/*
 * Demo accounts for trying each role on your own PC. They work only when
 * ENABLE_DEV_AUTH=1, APP_ENV is local or testing, and Supabase is not set up.
 * Never put a real password here.
 *
 * To see the site as a guest, just stay signed out.
 */
return [
    'accounts' => [
        ['uid' => 'demo-admin', 'name' => 'Demo Admin', 'email' => 'demo.admin@gmail.com', 'password' => 'demo-admin-13', 'role' => 'admin'],

        ['uid' => 'demo-cr', 'name' => 'Demo CR', 'email' => 'demo.cr@gmail.com', 'password' => 'demo-cr-1234', 'role' => 'cr', 'semester' => 1],
        ['uid' => 'demo-teacher', 'name' => 'Demo Teacher', 'email' => 'demo.teacher@gmail.com', 'password' => 'demo-teacher-1234', 'role' => 'teacher'],

        // Students only read. Roles changed on the Users page win over these.
        ['uid' => 'demo-student-1', 'name' => 'Demo Student One', 'email' => 'demo.student1@gmail.com', 'password' => 'demo-student-13', 'role' => 'student'],
        ['uid' => 'demo-student-2', 'name' => 'Demo Student Two', 'email' => 'demo.student2@gmail.com', 'password' => 'demo-student-13', 'role' => 'student'],
    ],
];
