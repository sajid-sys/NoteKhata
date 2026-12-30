<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\Member;
use App\Support\Input;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MeController extends ApiController
{
    /** Saves who signed in and returns their profile. A student may set their semester once. */
    public function __invoke(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'me', 60);
        $body = Input::json($request);

        $member = Member::firstOrCreate(['id' => $actor->uid], ['role' => $actor->assignedRole, 'semester' => $actor->semester]);
        $member->fill([
            // The name given at registration, until they change it on their profile.
            'name' => $member->name ?? (mb_substr(trim($actor->displayName ?? ''), 0, 255) ?: null),
            'email' => $actor->email === null ? null : mb_substr($actor->email, 0, 255),
            'email_verified' => $actor->emailVerified,
        ]);
        if (array_key_exists('name', $body)) {
            $member->name = Input::text($body['name'], 'name', 120);
        }
        if (array_key_exists('semester', $body)) {
            $semester = Input::semesterNumber($body['semester']);
            // It decides which notes they can open, so changing it is up to an admin.
            if (! $actor->isAdmin() && $member->semester !== null && $member->semester !== $semester) {
                throw ApiException::forbidden('You cannot change your semester yourself. Ask an administrator');
            }
            $member->semester = $semester;
        }
        if (array_key_exists('department', $body)) {
            $member->department = $body['department'] === null ? null : Input::oneOf($body['department'], Input::DEPARTMENTS, 'department');
        }
        if (array_key_exists('session', $body)) {
            $member->session = $body['session'] === null ? null : Input::session($body['session']);
        }
        $member->save();

        return $this->ok($member->toApi());
    }
}
