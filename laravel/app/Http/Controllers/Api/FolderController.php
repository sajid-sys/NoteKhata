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
        $search = Input::search($request);
        [$page, $limit] = Input::pagination($request);
        $viewer = $this->viewer($request);
        $directory = in_array($parentId, [null, '', 'null'], true) ? null : $parentId;

        $query = Folder::query();
        if ($search !== '') {
            $query->whereRaw("LOWER(name) LIKE ? ESCAPE '!'", [$this->searchPattern($search)]);
        } elseif ($parentId !== null) {
            $query->where('parent_id', $directory);
        }

        $total = $query->count();
        $folders = $query->orderByDesc('updated_at')->orderBy('id')->forPage($page, $limit)->get();

        return $this->ok($folders->map->toApi($viewer), extra: [
            'breadcrumbs' => Folder::breadcrumbs($directory),
            'pagination' => $this->pagination($page, $limit, $total),
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'folders', 60);
        $fields = Input::folderFields(Input::json($request)) + ['parentId' => null];

        $folder = $this->exclusively(function () use ($fields, $actor) {
            $this->assertParent($fields['parentId'], $actor);
            $this->assertUnique($fields['name'], $fields['department'], $fields['year'], $fields['parentId']);

            $folder = (new Folder)->fillFields([...$fields, 'ownerId' => $actor->uid]);
            $folder->save();

            return $folder;
        });

        return $this->ok($folder->toApi($actor), 201);
    }

    public function update(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'folders', 60);
        $body = Input::json($request);
        $id = Input::targetId($body, 'Folder');
        $fields = Input::folderFields($body, partial: true);
        if (! $fields) {
            throw ApiException::invalid('No changes supplied');
        }

        $folder = $this->exclusively(function () use ($id, $fields, $actor) {
            $folder = $this->managed($id, $actor, 'modify');

            if (array_key_exists('parentId', $fields)) {
                $this->assertParent($fields['parentId'], $actor);
                if ($fields['parentId'] !== null && in_array($fields['parentId'], $folder->branchIds(), true)) {
                    throw ApiException::conflict('Cannot move a folder into itself or its descendants');
                }
            }

            $folder->fillFields($fields);
            $this->assertUnique($folder->name, $folder->department, $folder->year, $folder->parent_id, $folder->id);
            $folder->updated_at = $folder->freshTimestamp();
            $folder->save();

            return $folder;
        });

        return $this->ok($folder->toApi($actor));
    }

    /** Deletes the folder, every folder below it, and the notes inside them. */
    public function destroy(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'folders', 60);
        $id = Input::targetId(Input::json($request), 'Folder');

        $this->exclusively(function () use ($id, $actor) {
            $ids = $this->managed($id, $actor, 'delete')->branchIds();
            DocFile::whereIn('folder_id', $ids)->delete();
            Folder::whereIn('id', $ids)->delete();
        });

        return $this->ok();
    }

    private function managed(string $id, Actor $actor, string $verb): Folder
    {
        $folder = Folder::find($id) ?? throw ApiException::notFound('Folder not found');
        if (! Actor::canManage($folder->owner_id, $actor)) {
            throw ApiException::forbidden("You do not have permission to {$verb} this folder");
        }

        return $folder;
    }

    private function assertParent(?string $parentId, Actor $actor): void
    {
        if ($parentId === null) {
            return;
        }
        $parent = Folder::find($parentId) ?? throw ApiException::invalid('Parent folder not found');
        if (! Actor::canContribute($parent->owner_id, $actor)) {
            throw ApiException::forbidden('You do not have permission to use that parent folder');
        }
    }

    private function assertUnique(string $name, string $department, string $year, ?string $parentId, ?string $exceptId = null): void
    {
        if (Folder::twin($name, $department, $year, $parentId, $exceptId)) {
            throw ApiException::conflict('A folder with this name already exists in this directory');
        }
    }
}
