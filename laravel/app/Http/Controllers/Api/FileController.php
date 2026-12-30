<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\DocFile;
use App\Models\Folder;
use App\Support\Actor;
use App\Support\Input;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class FileController extends ApiController
{
    public function index(Request $request): JsonResponse
    {
        $folderId = Input::query($request, 'folderId');
        $search = Input::search($request);
        [$page, $limit] = Input::pagination($request);
        $viewer = $this->viewer($request);

        $query = DocFile::query();
        if ($search !== '') {
            $query->whereRaw(
                "(LOWER(title) LIKE ? ESCAPE '!' OR LOWER(subject) LIKE ? ESCAPE '!' OR LOWER(uploaded_by) LIKE ? ESCAPE '!')",
                array_fill(0, 3, $this->searchPattern($search)),
            );
        } elseif ($folderId !== null) {
            $query->where('folder_id', in_array($folderId, ['', 'null'], true) ? null : $folderId);
        }

        $total = $query->count();
        $files = $query->orderByDesc('created_at')->orderBy('id')->forPage($page, $limit)->get();
        $breadcrumbs = $files->pluck('folder_id')->filter()->unique()
            ->mapWithKeys(fn (string $id) => [$id => Folder::breadcrumbs($id)]);

        return $this->ok(
            $files->map(fn (DocFile $file) => [
                ...$file->toApi($viewer),
                'breadcrumbs' => $breadcrumbs[$file->folder_id ?? ''] ?? [],
            ]),
            extra: ['pagination' => $this->pagination($page, $limit, $total)],
        );
    }

    public function store(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'files', 60);
        $fields = Input::fileFields(Input::json($request)) + ['folderId' => null, 'size' => null];

        $file = $this->exclusively(function () use ($fields, $actor) {
            $folderId = $fields['folderId'] === null
                ? $this->folderForSubject($fields, $actor)->id
                : $this->destination($fields['folderId'], $actor, 'add notes to this folder')->id;

            $file = (new DocFile)->fillFields([
                ...$fields,
                'folderId' => $folderId,
                'size' => $fields['size'] ?? '1.0 MB',
                // Never taken from the request: it would let users pose as others.
                'uploadedBy' => trim($actor->displayName ?? '') ?: (trim($actor->email ?? '') ?: 'Anonymous Student'),
                'uploadDate' => now()->utc()->format('Y-m-d'),
                'ownerId' => $actor->uid,
            ]);
            $file->save();
            Folder::recount($folderId);

            return $file;
        });

        return $this->ok($file->toApi($actor), 201);
    }

    public function update(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'files', 60);
        $body = Input::json($request);
        $id = Input::targetId($body, 'File');
        $fields = Input::fileFields($body, partial: true);
        if (! $fields) {
            throw ApiException::invalid('No changes supplied');
        }
        if (! isset($fields['size'])) {
            unset($fields['size']); // an empty size leaves the current one alone
        }

        $file = $this->exclusively(function () use ($id, $fields, $actor) {
            $file = $this->managed($id, $actor, 'modify');
            if (isset($fields['folderId'])) {
                $this->destination($fields['folderId'], $actor, 'move a note into that folder');
            }

            $previous = $file->folder_id;
            $file->fillFields($fields);
            $file->updated_at = $file->freshTimestamp();
            $file->save();

            if ($previous !== $file->folder_id) {
                Folder::recount($previous);
                Folder::recount($file->folder_id);
            }

            return $file;
        });

        return $this->ok($file->toApi($actor));
    }

    /** Removes the note from the portal. The document in Google Drive is untouched. */
    public function destroy(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'files', 60);
        $id = Input::targetId(Input::json($request), 'File');

        $this->exclusively(function () use ($id, $actor) {
            $file = $this->managed($id, $actor, 'delete');
            $file->delete();
            Folder::recount($file->folder_id);
        });

        return $this->ok();
    }

    private function managed(string $id, Actor $actor, string $verb): DocFile
    {
        $file = DocFile::find($id) ?? throw ApiException::notFound('File not found');
        if (! Actor::canManage($file->owner_id, $actor)) {
            throw ApiException::forbidden("You do not have permission to {$verb} this note");
        }

        return $file;
    }

    private function destination(string $folderId, Actor $actor, string $action): Folder
    {
        $folder = Folder::find($folderId) ?? throw ApiException::invalid('Folder not found');
        if (! Actor::canContribute($folder->owner_id, $actor)) {
            throw ApiException::forbidden("You do not have permission to {$action}");
        }

        return $folder;
    }

    /** A note sent without a folder goes into a root folder named after its subject. */
    private function folderForSubject(array $fields, Actor $actor): Folder
    {
        $folder = Folder::twin($fields['subject'], $fields['department'], $fields['year'], null);
        if ($folder) {
            if (! Actor::canContribute($folder->owner_id, $actor)) {
                throw ApiException::forbidden('A folder with this name already exists and belongs to another user');
            }

            return $folder;
        }

        return Folder::create([
            'name' => $fields['subject'],
            'department' => $fields['department'],
            'year' => $fields['year'],
            'color' => $fields['color'],
            'parent_id' => null,
            'owner_id' => $actor->uid,
        ]);
    }
}
