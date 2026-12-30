<?php

namespace App\Support;

/**
 * The signed-in Firebase user, plus the ownership rules.
 *
 * - ownerId null: shared content. Any signed-in user may add to it, only an
 *   admin may rename, move or delete it.
 * - ownerId = uid: private container, managed by that user or an admin.
 *
 * Reads are public; only writes are gated.
 */
final class Actor
{
    public function __construct(
        public readonly string $uid,
        public readonly ?string $email = null,
        public readonly ?string $displayName = null,
        private readonly bool $demoAdmin = false,
    ) {}

    public function isAdmin(): bool
    {
        $email = mb_strtolower(trim($this->email ?? ''));

        return $this->demoAdmin
            || ($email !== '' && in_array($email, self::list('fec.admin_emails'), true))
            || in_array(mb_strtolower($this->uid), self::list('fec.admin_uids'), true);
    }

    public static function canManage(?string $ownerId, ?self $actor): bool
    {
        if (! $actor) {
            return false;
        }

        return ($ownerId && $ownerId === $actor->uid) || $actor->isAdmin();
    }

    public static function canContribute(?string $ownerId, ?self $actor): bool
    {
        if (! $actor) {
            return false;
        }

        return ! $ownerId || $ownerId === $actor->uid || $actor->isAdmin();
    }

    /** @return list<string> */
    private static function list(string $key): array
    {
        return array_values(array_filter(array_map(
            fn (string $item) => mb_strtolower(trim($item)),
            explode(',', (string) config($key)),
        ), fn (string $item) => $item !== ''));
    }
}
