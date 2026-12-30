<?php

use App\Http\Controllers\Api\CourseController;
use App\Http\Controllers\Api\DemoSignInController;
use App\Http\Controllers\Api\FileController;
use App\Http\Controllers\Api\FolderController;
use App\Http\Controllers\Api\MeController;
use App\Http\Controllers\Api\NoticeController;
use App\Http\Controllers\Api\ReportController;
use App\Http\Controllers\Api\SemesterController;
use App\Http\Controllers\Api\UserController;
use Illuminate\Support\Facades\Route;

Route::post('/demo-sign-in', DemoSignInController::class);
Route::post('/me', MeController::class);
Route::get('/users', [UserController::class, 'index']);
Route::patch('/users', [UserController::class, 'update']);
Route::get('/reports', [ReportController::class, 'index']);
Route::post('/reports', [ReportController::class, 'store']);
Route::patch('/reports', [ReportController::class, 'update']);
Route::get('/notices', [NoticeController::class, 'index']);
Route::patch('/notices', [NoticeController::class, 'update']);
Route::get('/files/history', [FileController::class, 'history']);

// PATCH and DELETE take the record id in the JSON body, not in the URL.
foreach ([
    'folders' => FolderController::class,
    'files' => FileController::class,
    'courses' => CourseController::class,
    'semesters' => SemesterController::class,
] as $path => $controller) {
    Route::controller($controller)->prefix($path)->group(function () {
        Route::get('/', 'index');
        Route::post('/', 'store');
        Route::patch('/', 'update');
        Route::delete('/', 'destroy');
    });
}
