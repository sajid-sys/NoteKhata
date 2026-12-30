<?php

use App\Models\Notice;
use App\Support\ReportDeadlines;
use Illuminate\Support\Facades\Schedule;

// These run only if the host calls `php artisan schedule:run` every minute.
Schedule::call(fn () => ReportDeadlines::apply())->name('report-deadlines')->everyFiveMinutes();
Schedule::command('model:prune', ['--model' => [Notice::class]])->daily();
