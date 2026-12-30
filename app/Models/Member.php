<?php

namespace App\Models;

use App\Support\Actor;

/** Someone who has signed in. The id is their Supabase user id. */
class Member extends Record
{
    public const ROLES = ['student', 'cr', 'teacher', 'admin'];

    protected $attributes = ['role' => 'student', 'full_access' => false, 'manages_students' => false];

    protected $casts = ['email_verified' => 'boolean', 'semester' => 'integer', 'full_access' => 'boolean', 'manages_students' => 'boolean'];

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
            'department' => $this->department,
            'session' => $this->session,
            'fullAccess' => $this->role === 'cr' && $this->full_access,
            'managesStudents' => $this->role === 'cr' && $this->manages_students,
            'isTopAdmin' => $this->isTopAdmin(),
            ...$this->apiTimestamps(),
        ];
    }
}
