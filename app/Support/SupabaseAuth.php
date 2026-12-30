<?php

namespace App\Support;

use App\Models\Member;
use Composer\CaBundle\CaBundle;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Verifies sign-in tokens by asking Supabase Auth who they belong to.
 *
 * There is no local-decode fallback: a missing key, a network failure or a
 * rejected token all mean "anonymous" (fail closed).
 */
class SupabaseAuth
{
    private const TTL = 60;

    private const NEGATIVE_TTL = 30;

    private const MAX_TOKEN_LENGTH = 8192;

    /** The signed-in user with their saved role, or null. */
    public function user(Request $request): ?Actor
    {
        $actor = $this->identify($request);

        return $actor?->withMember(Member::find($actor->uid));
    }

    private function identify(Request $request): ?Actor
    {
        $header = (string) $request->headers->get('authorization');
        if (stripos($header, 'bearer ') !== 0) {
            return null;
        }
        $token = trim(substr($header, 7));
        if ($token === '' || strlen($token) > self::MAX_TOKEN_LENGTH) {
            return null;
        }

        if ($dev = $this->devUser($token)) {
            return $dev;
        }

        // Rejections are cached too, so bogus tokens cannot be used to amplify
        // outbound requests. Only a hash of the token is stored.
        $key = 'supabase-token:'.hash('sha256', $token);
        $cached = Cache::get($key);
        if (is_array($cached)) {
            return $cached ? new Actor(...$cached) : null;
        }

        $user = $this->lookup($token);
        Cache::put($key, $user ? [$user->uid, $user->email, $user->displayName, $user->emailVerified] : [], $user ? self::TTL : self::NEGATIVE_TTL);

        return $user;
    }

    /**
     * `dev:<uid>:<email>` tokens, for testing without a Supabase project.
     * Needs ENABLE_DEV_AUTH=1 and an APP_ENV of local or testing.
     */
    private function devUser(string $token): ?Actor
    {
        if (! DemoAccounts::devTokensAllowed() || ! str_starts_with($token, 'dev:')) {
            return null;
        }
        [, $uid, $email] = array_pad(explode(':', $token), 3, '');

        if ($demo = DemoAccounts::find($uid)) {
            return new Actor($uid, $demo['email'], $demo['name'], true, $demo['role'] === 'admin' ? 'student' : $demo['role'], $demo['semester'] ?? null);
        }

        return $uid === '' ? null : new Actor($uid, $email ?: "{$uid}@dev.local", $uid, true);
    }

    private function lookup(string $token): ?Actor
    {
        $url = config('fec.supabase_url');
        $key = config('fec.supabase_key');
        if (! $url || ! $key) {
            Log::error('[SupabaseAuth] VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY is not set; rejecting the request.');

            return null;
        }

        try {
            // Bundled CA list: many Windows and shared-hosting PHP installs
            // have none configured, which would break every sign-in.
            $response = Http::timeout(5)
                ->withOptions(['verify' => CaBundle::getSystemCaRootBundlePath()])
                ->withHeaders(['apikey' => $key])
                ->withToken($token)
                ->get("{$url}/auth/v1/user");
        } catch (Throwable $e) {
            // The exception text can contain request details, so log the type only.
            Log::warning('[SupabaseAuth] Token verification failed: '.$e::class);

            return null;
        }

        if (! $response->successful()) {
            Log::warning('[SupabaseAuth] Token rejected: '.$response->status());

            return null;
        }

        $user = $response->json();
        if (empty($user['id']) || ! is_string($user['id'])) {
            return null;
        }
        $name = $user['user_metadata']['full_name'] ?? null;

        // Only email_confirmed_at proves the address: people can edit their own user_metadata.
        return new Actor($user['id'], ($user['email'] ?? null) ?: null, is_string($name) ? $name : null, ! empty($user['email_confirmed_at']));
    }
}
