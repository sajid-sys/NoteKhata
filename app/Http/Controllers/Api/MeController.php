<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\Member;
use App\Support\Input;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MeController extends ApiController
{
    /** Saves who signed in and returns their role. A student may set their semester once. */
    public function __invoke(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'me', 60);
        $body = Input::json($request);

        $member = Member::firstOrCreate(['id' => $actor->uid], ['role' => $actor->assignedRole, 'semester' => $actor->semester]);
        $member->fill([
            'name' => mb_substr(trim($actor->displayName ?? ''), 0, 255) ?: null,
            'email' => $actor->email === null ? null : mb_substr($actor->email, 0, 255),
            'email_verified' => $actor->emailVerified,
        ]);
        if (array_key_exists('semester', $body)) {
            $semester = Input::semesterNumber($body['semester']);
            // It decides which notes they can open, so changing it is up to an admin.
            if (! $actor->isAdmin() && $member->semester !== null && $member->semester !== $semester) {
                throw ApiException::forbidden('Only an administrator can change your semester');
            }
            $member->semester = $semester;
        }
        $member->save();

        return $this->ok($member->toApi());
    }
}
