<?php

use App\Exceptions\ApiException;
use App\Http\Middleware\SecurityHeaders;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Foundation\Http\Middleware\ConvertEmptyStringsToNull;
use Illuminate\Foundation\Http\Middleware\TrimStrings;
use Illuminate\Http\Request;
use Illuminate\Routing\Middleware\SubstituteBindings;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->prepend(SecurityHeaders::class);

        // App\Support\Input validates raw values; `?parentId=` (the root) and a
        // missing parentId mean different things.
        $middleware->remove([TrimStrings::class, ConvertEmptyStringsToNull::class]);

        // Sign-in uses Supabase bearer tokens, so pages need no session or cookies.
        $middleware->group('web', [SubstituteBindings::class]);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->dontReport(ApiException::class);

        $exceptions->render(function (Throwable $e, Request $request) {
            if (! $request->is('api/*')) {
                return null;
            }

            // Anything unexpected is logged and reported without details.
            [$message, $status, $headers] = match (true) {
                $e instanceof ApiException => [$e->getMessage(), $e->status, $e->headers],
                $e instanceof HttpExceptionInterface => [
                    $e->getStatusCode() === 405 ? 'Method not allowed' : 'Not found',
                    $e->getStatusCode(),
                    $e->getHeaders(),
                ],
                default => ['Internal server error', 500, []],
            };

            return response()->json(['success' => false, 'error' => $message], $status, $headers, JSON_UNESCAPED_SLASHES);
        });
    })->create();
