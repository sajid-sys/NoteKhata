<?php

namespace App\Support;

use Closure;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

final class Exclusive
{
    /**
     * Runs a check-then-write sequence with no other writer in between, so
     * duplicate and cycle checks hold when requests arrive together.
     */
    public static function run(Closure $write): mixed
    {
        return Cache::lock('notes-write', 15)->block(10, fn () => DB::transaction($write));
    }
}
