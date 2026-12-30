<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\Course;
use App\Support\Input;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class CourseController extends ApiController
{
    public function index(Request $request): JsonResponse
    {
        $label = Input::query($request, 'semesterLabel');

        return $this->ok(
            Course::when($label, fn ($query) => $query->where('semester_label', $label))
                ->orderBy('code')->orderBy('position')->get()->map->toApi(),
        );
    }

    /** Creates a course, or updates the one with the same code, title and semester. */
    public function store(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'catalog', 120);
        $fields = Input::courseFields(Input::json($request));

        [$course, $created] = $this->exclusively(function () use ($fields, $actor) {
            $course = Course::where([
                'code' => $fields['code'],
                'title' => $fields['title'],
                'semester_label' => $fields['semesterLabel'],
            ])->first();

            if ($course && ! $actor->isAdmin() && (
                $course->department !== $fields['department']
                || $course->credit_hours != $fields['creditHours']
                || $course->instructor !== $fields['instructor']
            )) {
                throw ApiException::forbidden('This course already exists. Ask an administrator to change it.');
            }

            $created = ! $course;
            $course ??= new Course;
            $course->fillFields($fields);
            $course->updated_at = $course->freshTimestamp();
            $course->save();

            return [$course, $created];
        });

        return $this->ok($course->toApi(), $created ? 201 : 200);
    }

    public function update(Request $request): JsonResponse
    {
        if (! $this->writer($request, 'catalog', 120)->isAdmin()) {
            throw ApiException::forbidden('Only an administrator can edit courses');
        }
        $body = Input::json($request);
        $id = Input::text($body['id'] ?? null, 'id', 64);

        $course = $this->exclusively(function () use ($id, $body) {
            $course = Course::find($id) ?? throw ApiException::notFound('Course not found');
            if (array_key_exists('instructor', $body)) {
                Input::text($body['instructor'], 'instructor', 120);
            }
            $course->fillFields(Input::courseFields([
                ...array_diff_key($course->toApi(), ['id' => 1, 'createdAt' => 1, 'updatedAt' => 1]),
                ...$body,
            ]));
            $course->updated_at = $course->freshTimestamp();
            $course->save();

            return $course;
        });

        return $this->ok($course->toApi());
    }

    public function destroy(Request $request): JsonResponse
    {
        if (! $this->writer($request, 'catalog', 120)->isAdmin()) {
            throw ApiException::forbidden('Only an administrator can delete courses');
        }
        $id = Input::text(Input::json($request)['id'] ?? null, 'id', 64);
        if (! Course::whereKey($id)->delete()) {
            throw ApiException::notFound('Course not found');
        }

        return $this->ok();
    }
}
