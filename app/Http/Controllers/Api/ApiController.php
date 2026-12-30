<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Support\Actor;
use App\Support\SupabaseAuth;
use Closure;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\RateLimiter;

abstract class ApiController
{
    public function __construct(private readonly SupabaseAuth $auth) {}

    protected function ok(mixed $data = null, int $status = 200, array $extra = []): JsonResponse
    {
        return response()->json(
            ['success' => true, ...($data === null ? [] : ['data' => $data]), ...$extra],
            $status,
            options: JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE,
        );
    }

    protected function viewer(Request $request): ?Actor
    {
        return $this->auth->user($request);
    }

    /** Requires a signed-in user who is under the per-minute write limit. */
    protected function writer(Request $request, string $bucket, int $limit): Actor
    {
        $actor = $this->auth->user($request) ?? throw new ApiException('Unauthorized', 401);

        $key = "{$bucket}:write:{$actor->uid}:{$request->ip()}";
        if (RateLimiter::hit($key, 60) > $limit) {
            throw new ApiException(
                'Too many requests. Please try again shortly.',
                429,
                ['Retry-After' => (string) max(1, RateLimiter::availableIn($key))],
            );
        }

        return $actor;
    }

    /** Like writer(), for administrators only. */
    protected function admin(Request $request, string $bucket, int $limit, string $message): Actor
    {
        $actor = $this->writer($request, $bucket, $limit);
        if (! $actor->isAdmin()) {
            throw ApiException::forbidden($message);
        }

        return $actor;
    }

    /**
     * Runs a check-then-write sequence with no other writer in between, so
     * duplicate and cycle checks hold when requests arrive together.
     */
    protected function exclusively(Closure $write): mixed
    {
        return Cache::lock('notes-write', 15)->block(10, fn () => DB::transaction($write));
    }

    /**
     * Leaves out what the viewer may not open yet.
     *
     * @template T of Builder
     *
     * @param  T  $query
     * @return T
     */
    protected function onlyReadable(Builder $query, ?Actor $viewer, string $folderColumn): Builder
    {
        $readable = $viewer ? $viewer->readableFolders() : [];

        return $readable === null ? $query : $query->whereIn($folderColumn, $readable);
    }

    protected function searchPattern(string $search): string
    {
        return '%'.str_replace(['!', '%', '_'], ['!!', '!%', '!_'], mb_strtolower($search)).'%';
    }

    protected function pagination(int $page, int $limit, int $total): array
    {
        return ['page' => $page, 'limit' => $limit, 'total' => $total, 'totalPages' => (int) ceil($total / $limit)];
    }
}
