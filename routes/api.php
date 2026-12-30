<?php

use App\Http\Controllers\Api\CourseController;
use App\Http\Controllers\Api\DemoSignInController;
use App\Http\Controllers\Api\FileController;
use App\Http\Controllers\Api\FolderController;
use App\Http\Controllers\Api\SemesterController;
use Illuminate\Support\Facades\Route;

Route::post('/demo-sign-in', DemoSignInController::class);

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
