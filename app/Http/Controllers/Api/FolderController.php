<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\DocFile;
use App\Models\Folder;
use App\Support\Actor;
use App\Support\Input;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class FolderController extends ApiController
{
    public function index(Request $request): JsonResponse
    {
        $parentId = Input::query($request, 'parentId');
        $courseCode = Input::query($request, 'courseCode') ?: null;
        $courseTitle = Input::query($request, 'courseTitle') ?: null;
        $search = Input::search($request);
        [$page, $limit] = Input::pagination($request);
        $viewer = $this->viewer($request);
        $directory = in_array($parentId, [null, '', 'null'], true) ? null : $parentId;

        $locked = Actor::lockFor($viewer, $directory, $courseCode, $courseTitle);

        $query = $this->onlyReadable(Folder::query(), $viewer, 'id');
        if ($search !== '') {
            $query->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$this->searchPattern($search)]);
        } elseif ($directory !== null) {
            $query->where('parent_id', $directory);
        } elseif ($parentId !== null || $courseCode !== null) {
            $query->topLevel($courseCode, $courseTitle);
        }

        $total = $query->count();
        $folders = $query->orderByDesc('updated_at')->orderBy('id')->forPage($page, $limit)->get();

        return $this->ok($folders->map->toApi($viewer), extra: [
            // The name of a closed folder is not shown either.
            'breadcrumbs' => $locked ? [] : Folder::breadcrumbs($directory),
            'course' => $locked ? null : Folder::courseOf($directory),
            'locked' => $locked,
            'pagination' => $this->pagination($page, $limit, $total),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $actor = $this->manager($request);
        $fields = Input::folderFields(Input::json($request)) + ['parentId' => null];
        $fields = $this->placed($fields);

        $folder = $this->exclusively(function () use ($fields, $actor) {
            $this->assertParent($fields['parentId']);
            if ($fields['parentId'] === null ? $fields['courseCode'] === null : ! Folder::courseOf($fields['parentId'])) {
                throw ApiException::invalid('Choose a course for this folder');
            }
            $this->assertPlace($actor, $fields);
            $folder = (new Folder)->fillFields([...$fields, 'ownerId' => $actor->uid]);
            $this->assertUnique($folder);
            $folder->save();
            $actor->forgetFolders();

            return $folder;
        });

        return $this->ok($folder->toApi($actor), 201);
    }

    public function update(Request $request): JsonResponse
    {
        $actor = $this->manager($request);
        $body = Input::json($request);
        $id = Input::targetId($body, 'Folder');
        $fields = Input::folderFields($body, partial: true);
        if (! $fields) {
            throw ApiException::invalid('No changes supplied');
        }
        if (array_key_exists('parentId', $fields)) {
            $fields = $this->placed($fields);
        } else {
            unset($fields['courseCode'], $fields['courseTitle']); // a course is only set as part of a move
        }

        $folder = $this->exclusively(function () use ($id, $fields, $actor) {
            $folder = $this->existing($id, $actor);

            if (array_key_exists('parentId', $fields)) {
                $this->assertParent($fields['parentId']);
                $this->assertPlace($actor, $fields);
                if ($fields['parentId'] !== null && in_array($fields['parentId'], $folder->branchIds(), true)) {
                    throw ApiException::conflict('Cannot move a folder into itself or its descendants');
                }
            }

            $folder->fillFields($fields);
            $this->assertUnique($folder);
            $folder->updated_at = $folder->freshTimestamp();
            $folder->save();

            return $folder;
        });

        return $this->ok($folder->toApi($actor));
    }

    /** Deletes the folder, every folder below it, and the notes inside them. */
    public function destroy(Request $request): JsonResponse
    {
        $actor = $this->manager($request);
        $id = Input::targetId(Input::json($request), 'Folder');

        $this->exclusively(function () use ($id, $actor) {
            $ids = $this->existing($id, $actor)->branchIds();
            DocFile::whereIn('folder_id', $ids)->delete();
            Folder::whereIn('id', $ids)->delete();
        });

        return $this->ok();
    }

    private function manager(Request $request): Actor
    {
        $actor = $this->writer($request, 'folders', 60);
        if (! $actor->managesFolders()) {
            throw ApiException::forbidden('Only administrators and CRs with full access can create, change or delete folders');
        }

        return $actor;
    }

    private function existing(string $id, Actor $actor): Folder
    {
        $folder = Folder::find($id) ?? throw ApiException::notFound('Folder not found');
        if (! $actor->canManageFolder($id)) {
            throw ApiException::forbidden('You can only change folders in your own semester');
        }

        return $folder;
    }

    /** Whether this person may put a folder there. */
    private function assertPlace(Actor $actor, array $fields): void
    {
        $allowed = $fields['parentId'] === null
            ? $actor->canManageCourse($fields['courseCode'], $fields['courseTitle'])
            : $actor->canManageFolder($fields['parentId']);
        if (! $allowed) {
            throw ApiException::forbidden('You can only put folders in your own semester');
        }
    }

    private function assertParent(?string $parentId): void
    {
        if ($parentId !== null && ! Folder::whereKey($parentId)->exists()) {
            throw ApiException::invalid('Parent folder not found');
        }
    }

    /** Where a folder goes: inside a parent, or at the top level of a course or of All files. */
    private function placed(array $fields): array
    {
        $courseCode = $fields['parentId'] === null ? ($fields['courseCode'] ?? null) : null;

        return [
            ...$fields,
            'courseCode' => $courseCode,
            'courseTitle' => $courseCode === null ? null : ($fields['courseTitle'] ?? null),
        ];
    }

    private function assertUnique(Folder $folder): void
    {
        if (Folder::twin(
            $folder->name, $folder->department, $folder->year, $folder->parent_id,
            $folder->id, $folder->course_code, $folder->course_title,
        )) {
            throw ApiException::conflict('A folder with this name already exists in this directory');
        }
    }
}
