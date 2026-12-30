<?php

/*
 * Demo accounts for trying each role on your own PC. They work only when
 * ENABLE_DEV_AUTH=1, APP_ENV is local or testing, and Firebase is not set up.
 * Never put a real password here.
 *
 * Guest is the third role: just stay signed out.
 */
return [
    'accounts' => [
        ['uid' => 'demo-admin', 'name' => 'Demo Admin', 'email' => 'demo.admin@gmail.com', 'password' => 'demo-admin-13', 'admin' => true],

        // Two students, to see that one cannot change what the other made.
        ['uid' => 'demo-student-1', 'name' => 'Demo Student One', 'email' => 'demo.student1@gmail.com', 'password' => 'demo-student-13', 'admin' => false],
        ['uid' => 'demo-student-2', 'name' => 'Demo Student Two', 'email' => 'demo.student2@gmail.com', 'password' => 'demo-student-13', 'admin' => false],
    ],
];
