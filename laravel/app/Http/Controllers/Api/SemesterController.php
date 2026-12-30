<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\Semester;
use App\Support\Input;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class SemesterController extends ApiController
{
    public function index(Request $request): JsonResponse
    {
        if ($label = Input::query($request, 'label')) {
            $semester = Semester::firstWhere('label', $label) ?? throw ApiException::notFound('Semester not found');

            return $this->ok($semester->toApi());
        }

        return $this->ok(Semester::orderBy('sem_number')->orderBy('created_at')->orderBy('id')->get()->map->toApi());
    }

    /** Creates a semester, or updates the one with the same label. */
    public function store(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'catalog', 120);
        $fields = Input::semesterFields(Input::json($request));

        [$semester, $created] = $this->exclusively(function () use ($fields, $actor) {
            $semester = Semester::firstWhere('label', $fields['label']);
            if ($semester && ! $actor->isAdmin()
                && ($semester->year !== $fields['year'] || $semester->sem_number !== $fields['semNumber'])) {
                throw ApiException::forbidden('This semester already exists. Ask an administrator to change it.');
            }

            $created = ! $semester;
            $semester ??= new Semester;
            $semester->fillFields($fields);
            $semester->updated_at = $semester->freshTimestamp();
            $semester->save();

            return [$semester, $created];
        });

        return $this->ok($semester->toApi(), $created ? 201 : 200);
    }

    public function update(Request $request): JsonResponse
    {
        if (! $this->writer($request, 'catalog', 120)->isAdmin()) {
            throw ApiException::forbidden('Only an administrator can edit semesters');
        }
        $body = Input::json($request);
        $id = Input::text($body['id'] ?? null, 'id', 64);

        $semester = $this->exclusively(function () use ($id, $body) {
            $semester = Semester::find($id) ?? throw ApiException::notFound('Semester not found');
            $fields = Input::semesterFields([
                'label' => is_string($body['label'] ?? null) ? $body['label'] : $semester->label,
                'year' => is_string($body['year'] ?? null) ? $body['year'] : $semester->year,
                'semNumber' => is_int($body['semNumber'] ?? null) || is_float($body['semNumber'] ?? null)
                    ? $body['semNumber'] : $semester->sem_number,
            ]);
            if (Semester::where('label', $fields['label'])->whereKeyNot($id)->exists()) {
                throw ApiException::conflict('A semester with this label already exists');
            }
            $semester->fillFields($fields);
            $semester->updated_at = $semester->freshTimestamp();
            $semester->save();

            return $semester;
        });

        return $this->ok($semester->toApi());
    }

    public function destroy(Request $request): JsonResponse
    {
        if (! $this->writer($request, 'catalog', 120)->isAdmin()) {
            throw ApiException::forbidden('Only an administrator can delete semesters');
        }
        $id = Input::text(Input::json($request)['id'] ?? null, 'id', 64);
        if (! Semester::whereKey($id)->delete()) {
            throw ApiException::notFound('Semester not found');
        }

        return $this->ok();
    }
}
