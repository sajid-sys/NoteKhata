<?php

namespace App\Support;

/** The accounts in config/demo.php. Off everywhere except a local or test setup. */
final class DemoAccounts
{
    /** Whether `dev:` tokens are accepted at all. */
    public static function devTokensAllowed(): bool
    {
        return app()->environment('local', 'testing') && config('fec.dev_auth');
    }

    /** Whether the sign-in form uses the demo accounts. Supabase takes over once it is set up. */
    public static function enabled(): bool
    {
        return self::devTokensAllowed() && ! (config('fec.supabase_url') && config('fec.supabase_key'));
    }

    public static function attempt(string $email, string $password): ?array
    {
        foreach (self::enabled() ? config('demo.accounts') : [] as $account) {
            if ($account['email'] === mb_strtolower(trim($email)) && hash_equals($account['password'], $password)) {
                return $account;
            }
        }

        return null;
    }

    public static function find(string $uid): ?array
    {
        return self::enabled() ? collect(config('demo.accounts'))->firstWhere('uid', $uid) : null;
    }
}
