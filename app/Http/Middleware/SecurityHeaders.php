<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Vite;
use Symfony\Component\HttpFoundation\Response;

class SecurityHeaders
{
    public function handle(Request $request, Closure $next): Response
    {
        $response = $next($request);

        $response->headers->add([
            'Content-Security-Policy' => $this->policy(),
            'X-Content-Type-Options' => 'nosniff',
            'X-Frame-Options' => 'DENY',
            'Referrer-Policy' => 'strict-origin-when-cross-origin',
            'Permissions-Policy' => 'camera=(), microphone=(), geolocation=()',
            'Strict-Transport-Security' => 'max-age=63072000; includeSubDomains; preload',
        ]);
        header_remove('X-Powered-By');

        return $response;
    }

    /**
     * Sign-in talks to Supabase from the browser and Drive previews are
     * embedded in frames. Everything else is same-origin.
     */
    private function policy(): string
    {
        $script = $style = $font = $connect = '';

        if ($supabase = config('fec.supabase_url')) {
            $connect = " {$supabase}";
        }

        // `npm run dev` serves assets from its own port and injects inline scripts.
        if (app()->isLocal() && Vite::isRunningHot()) {
            $vite = trim((string) file_get_contents(Vite::hotFile()));
            $script = " 'unsafe-inline' 'unsafe-eval' {$vite}";
            $style = $font = " {$vite}";
            $connect .= " {$vite} ".preg_replace('/^http/', 'ws', $vite);
        }

        return implode('; ', array_filter([
            "default-src 'self'",
            "script-src 'self'{$script}",
            "style-src 'self' 'unsafe-inline'{$style}",
            "img-src 'self' data: blob: https://drive.google.com https://lh3.googleusercontent.com{$style}",
            "font-src 'self' data:{$font}",
            "connect-src 'self'{$connect}",
            "frame-src 'self' https://drive.google.com",
            "frame-ancestors 'none'",
            "base-uri 'self'",
            "form-action 'self'",
            "object-src 'none'",
            app()->isProduction() ? 'upgrade-insecure-requests' : null,
        ]));
    }
}
