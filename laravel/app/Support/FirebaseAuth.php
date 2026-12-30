<?php

namespace App\Support;

use Composer\CaBundle\CaBundle;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Throwable;

/**
 * Verifies Firebase ID tokens through Google's Identity Toolkit.
 *
 * There is no local-decode fallback: a missing key, a network failure or a
 * rejected token all mean "anonymous" (fail closed).
 */
class FirebaseAuth
{
    private const TTL = 60;

    private const NEGATIVE_TTL = 30;

    private const MAX_TOKEN_LENGTH = 8192;

    public function user(Request $request): ?Actor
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
        $key = 'firebase-token:'.hash('sha256', $token);
        $cached = Cache::get($key);
        if (is_array($cached)) {
            return $cached ? new Actor(...$cached) : null;
        }

        $user = $this->lookup($token);
        Cache::put($key, $user ? [$user->uid, $user->email, $user->displayName] : [], $user ? self::TTL : self::NEGATIVE_TTL);

        return $user;
    }

    /**
     * `dev:<uid>:<email>` tokens, for testing without a Firebase project.
     * Needs ENABLE_DEV_AUTH=1 and an APP_ENV of local or testing.
     */
    private function devUser(string $token): ?Actor
    {
        if (! DemoAccounts::devTokensAllowed() || ! str_starts_with($token, 'dev:')) {
            return null;
        }
        [, $uid, $email] = array_pad(explode(':', $token), 3, '');

        if ($demo = DemoAccounts::find($uid)) {
            return new Actor($uid, $demo['email'], $demo['name'], $demo['admin']);
        }

        return $uid === '' ? null : new Actor($uid, $email ?: "{$uid}@dev.local", $uid);
    }

    private function lookup(string $token): ?Actor
    {
        $apiKey = config('fec.firebase_api_key');
        if (! $apiKey) {
            Log::error('[FirebaseAuth] VITE_FIREBASE_API_KEY is not set; rejecting the request.');

            return null;
        }

        try {
            // Bundled CA list: many Windows and shared-hosting PHP installs
            // have none configured, which would break every sign-in.
            $response = Http::timeout(5)
                ->withOptions(['verify' => CaBundle::getSystemCaRootBundlePath()])
                ->post('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='.urlencode($apiKey), ['idToken' => $token]);
        } catch (Throwable $e) {
            // The exception text can contain the request URL, so log the type only.
            Log::warning('[FirebaseAuth] Token verification failed: '.$e::class);

            return null;
        }

        if (! $response->successful()) {
            Log::warning('[FirebaseAuth] Token rejected: '.$response->status());

            return null;
        }

        $user = $response->json('users.0');

        return empty($user['localId']) ? null : new Actor($user['localId'], $user['email'] ?? null, $user['displayName'] ?? null);
    }
}
