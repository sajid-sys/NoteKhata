<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\Member;
use App\Support\Input;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The people who have signed in, for administrators. */
class UserController extends ApiController
{
    private const ADMINS_ONLY = 'Only an administrator can manage users';

    public function index(Request $request): JsonResponse
    {
        $this->admin($request, 'users-read', 240, self::ADMINS_ONLY);
        $search = Input::search($request);
        $role = Input::query($request, 'role');
        [$page, $limit] = Input::pagination($request);

        $query = Member::query();
        if ($search !== '') {
            $query->whereRaw(
                "(LOWER(COALESCE(name, '')) LIKE ? ESCAPE '!' OR LOWER(COALESCE(email, '')) LIKE ? ESCAPE '!')",
                array_fill(0, 2, $this->searchPattern($search)),
            );
        }
        if (in_array($role, Member::ROLES, true)) {
            $top = Member::topAdminIds();
            $role === 'admin'
                ? $query->where(fn ($query) => $query->where('role', $role)->orWhereIn('id', $top))
                : $query->where('role', $role)->whereNotIn('id', $top);
        }

        $total = $query->count();
        $members = $query->orderBy('name')->orderBy('id')->forPage($page, $limit)->get();

        return $this->ok($members->map->toApi(), extra: ['pagination' => $this->pagination($page, $limit, $total)]);
    }

    public function update(Request $request): JsonResponse
    {
        $actor = $this->admin($request, 'users', 60, self::ADMINS_ONLY);
        $body = Input::json($request);
        $id = Input::text($body['id'] ?? null, 'id', 128);

        $member = $this->exclusively(function () use ($id, $body, $actor) {
            $member = Member::find($id) ?? throw ApiException::notFound('User not found');
            if ($member->isTopAdmin()) {
                throw ApiException::forbidden('The top admin cannot be changed here');
            }
            if ($member->id === $actor->uid) {
                throw ApiException::forbidden('You cannot change your own role');
            }

            $role = array_key_exists('role', $body) ? Input::oneOf($body['role'], Member::ROLES, 'role') : $member->role;
            if (in_array('admin', [$role, $member->role], true) && ! $actor->isTopAdmin()) {
                throw ApiException::forbidden('Only the top admin can add, change or remove admins');
            }

            $semester = array_key_exists('semester', $body) ? $body['semester'] : $member->semester;
            $semester = $semester === null ? null : Input::semesterNumber($semester);
            if ($role === 'cr' && $semester === null) {
                throw ApiException::invalid('Choose a semester for this CR');
            }

            $member->role = $role;
            // Teachers and admins work in every semester.
            $member->semester = in_array($role, ['student', 'cr'], true) ? $semester : null;
            $member->save();

            return $member;
        });

        return $this->ok($member->toApi());
    }
}
