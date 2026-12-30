<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\Member;
use App\Support\Actor;
use App\Support\Input;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The people who have signed in, for administrators. A CR who is allowed to
 * sees only the students here, and changes only their semester.
 */
class UserController extends ApiController
{
    private const ADMINS_ONLY = 'Only an administrator can manage users';

    public function index(Request $request): JsonResponse
    {
        $actor = $this->manager($request, 'users-read', 240);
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
        if (! $actor->isAdmin()) {
            $role = 'student';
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
        $actor = $this->manager($request, 'users', 60);
        $body = Input::json($request);
        $id = Input::text($body['id'] ?? null, 'id', 128);

        $member = $this->exclusively(function () use ($id, $body, $actor) {
            $member = Member::find($id) ?? throw ApiException::notFound('User not found');
            if (! $actor->isAdmin()) {
                return $this->moveStudent($member, $body);
            }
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

            // Trust given for one semester does not carry over to another, or to another role.
            $fullAccess = $member->full_access && $member->role === 'cr' && $role === 'cr' && $member->semester === $semester;
            if (array_key_exists('fullAccess', $body)) {
                if (! $actor->isTopAdmin()) {
                    throw ApiException::forbidden('Only the top admin can give or take back full access');
                }
                $fullAccess = $body['fullAccess'];
                if (! is_bool($fullAccess) || ($fullAccess && $role !== 'cr')) {
                    throw ApiException::invalid('Full access must be true or false, and is only for CRs');
                }
            }

            $managesStudents = $member->manages_students && $member->role === 'cr' && $role === 'cr';
            if (array_key_exists('managesStudents', $body)) {
                $managesStudents = $body['managesStudents'];
                if (! is_bool($managesStudents) || ($managesStudents && $role !== 'cr')) {
                    throw ApiException::invalid('Changing student semesters must be true or false, and is only for CRs');
                }
            }

            $member->full_access = $fullAccess;
            $member->manages_students = $managesStudents;
            $member->role = $role;
            // Teachers and admins work in every semester.
            $member->semester = in_array($role, ['student', 'cr'], true) ? $semester : null;
            $member->save();

            return $member;
        });

        return $this->ok($member->toApi());
    }

    private function manager(Request $request, string $bucket, int $limit): Actor
    {
        $actor = $this->writer($request, $bucket, $limit);
        if (! $actor->isAdmin() && ! $actor->managesStudents()) {
            throw ApiException::forbidden(self::ADMINS_ONLY);
        }

        return $actor;
    }

    /** The one change a CR may make to someone. */
    private function moveStudent(Member $member, array $body): Member
    {
        if ($member->role !== 'student' || $member->isTopAdmin() || array_diff(array_keys($body), ['id', 'semester'])) {
            throw ApiException::forbidden('You can only change the semester of students');
        }
        $member->semester = Input::semesterNumber($body['semester'] ?? null);
        $member->save();

        return $member;
    }
}
