<?php

use App\Http\Controllers\PageController;
use Illuminate\Support\Facades\Route;

Route::controller(PageController::class)->group(function () {
    Route::get('/', 'home');
    Route::get('/notes', 'dashboard');
    Route::get('/notes/calendar', 'calendar');
    Route::get('/notes/settings', 'settings');
    Route::get('/notes/profile', 'profile');
    Route::get('/notes/users', 'users');
    Route::get('/notes/reports', 'reports');
    Route::get('/notes/courses', 'courses');
    Route::get('/notes/courses/{code}', 'course')->where('code', '.+');
    Route::get('/notes/files', 'files');
    Route::get('/notes/files/{folderId}', 'folder');
});
