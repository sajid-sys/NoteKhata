<?php

namespace App\Models;

use App\Support\Actor;

/** Someone who has signed in. The id is their Supabase user id. */
class Member extends Record
{
    public const ROLES = ['student', 'cr', 'teacher', 'admin'];

    protected $attributes = ['role' => 'student'];

    protected $casts = ['email_verified' => 'boolean', 'semester' => 'integer'];

    /** Set in .env (or a demo admin), so the Users page cannot change them. */
    public function isTopAdmin(): bool
    {
        return Actor::isListedAdmin($this->id, $this->email, $this->email_verified);
    }

    /** @return list<string> */
    public static function topAdminIds(): array
    {
        return self::get(['id', 'email', 'email_verified'])->filter->isTopAdmin()->modelKeys();
    }

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'email' => $this->email,
            'emailVerified' => $this->email_verified,
            'role' => $this->isTopAdmin() ? 'admin' : $this->role,
            'semester' => $this->semester,
            'isTopAdmin' => $this->isTopAdmin(),
            ...$this->apiTimestamps(),
        ];
    }
}
