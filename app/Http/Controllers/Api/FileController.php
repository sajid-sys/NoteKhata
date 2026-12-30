<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\DocFile;
use App\Models\Folder;
use App\Models\NoteEdit;
use App\Support\Actor;
use App\Support\Input;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

class FileController extends ApiController
{
    public function index(Request $request): JsonResponse
    {
        $folderId = Input::query($request, 'folderId');
        $search = Input::search($request);
        [$page, $limit] = Input::pagination($request);
        $viewer = $this->viewer($request);

        $query = $this->onlyReadable(DocFile::query(), $viewer, 'folder_id');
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
        $actor = $this->uploader($request);
        $body = Input::json($request);
        $fields = Input::fileFields($body) + ['folderId' => null, 'size' => null];
        $courseCode = Input::optionalText($body['courseCode'] ?? null, 'courseCode', 40);
        $courseTitle = Input::optionalText($body['courseTitle'] ?? null, 'courseTitle', 200);

        $file = $this->exclusively(function () use ($fields, $courseCode, $courseTitle, $actor) {
            $folderId = $fields['folderId'] === null
                ? $this->folderForSubject($fields, $courseCode, $courseTitle, $actor)->id
                : $this->destination($fields['folderId'], $actor, 'add notes')->id;

            $file = (new DocFile)->fillFields([
                ...$fields,
                'folderId' => $folderId,
                'size' => $fields['size'] ?? '1.0 MB',
                // Never taken from the request: it would let users pose as others.
                'uploadedBy' => mb_substr($this->nameOf($actor), 0, 255),
                'uploadDate' => now()->utc()->format('Y-m-d'),
                'ownerId' => $actor->uid,
                'ownerRole' => $actor->role(),
            ]);
            $file->save();
            Folder::recount($folderId);

            return $file;
        });

        return $this->ok($file->toApi($actor), 201);
    }

    public function update(Request $request): JsonResponse
    {
        $actor = $this->uploader($request);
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
            $file = $this->editable($id, $actor);
            if (array_key_exists('folderId', $fields) && $fields['folderId'] === null && ! $actor->isAdmin()) {
                throw ApiException::invalid('Choose a folder for this note');
            }
            if (isset($fields['folderId']) && $fields['folderId'] !== $file->folder_id) {
                $this->destination($fields['folderId'], $actor, 'move notes to a folder');
            }

            $previous = $file->folder_id;
            $file->fillFields($fields);
            $this->remember($file, $actor);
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
        if (! $actor->managesFolders()) {
            throw ApiException::forbidden('Only administrators and CRs with full access can delete notes');
        }
        $id = Input::targetId(Input::json($request), 'File');

        $this->exclusively(function () use ($id, $actor) {
            $file = DocFile::find($id) ?? throw ApiException::notFound('File not found');
            if (! $actor->canManageFolder($file->folder_id)) {
                throw ApiException::forbidden('You can only delete notes in your own semester');
            }
            $file->delete();
            Folder::recount($file->folder_id);
        });

        return $this->ok();
    }

    /** Who changed a note and what it said before. Only for people who may edit it. */
    public function history(Request $request): JsonResponse
    {
        $actor = $this->uploader($request);
        $file = $this->editable(Input::targetId(['id' => Input::query($request, 'fileId')], 'File'), $actor);

        $edits = NoteEdit::where('file_id', $file->id)->latest()->orderBy('id')->limit(50)->get();
        $folders = Folder::whereIn('id', $edits->flatMap(fn (NoteEdit $edit) => $edit->changes['folderId'] ?? [])->filter()->unique())
            ->pluck('name', 'id');

        return $this->ok($edits->map(fn (NoteEdit $edit) => [
            'id' => $edit->id,
            'editorName' => $edit->editor_name,
            'changes' => $edit->changes,
            'editedAt' => $edit->created_at->utc()->format('Y-m-d\TH:i:s.v\Z'),
        ]), extra: ['folders' => (object) $folders->all()]);
    }

    private function uploader(Request $request): Actor
    {
        $actor = $this->writer($request, 'files', 60);
        if (! $actor->canUpload()) {
            throw ApiException::forbidden('Only CRs, teachers and administrators can add or edit notes');
        }

        return $actor;
    }

    private function editable(string $id, Actor $actor): DocFile
    {
        $file = DocFile::find($id) ?? throw ApiException::notFound('File not found');
        if (! $actor->canEditNote($file)) {
            throw ApiException::forbidden('You do not have permission to edit this note');
        }

        return $file;
    }

    private function nameOf(Actor $actor): string
    {
        return trim($actor->displayName ?? '') ?: (trim($actor->email ?? '') ?: 'Unknown');
    }

    /** Keeps the old values of an unsaved change. */
    private function remember(DocFile $file, Actor $actor): void
    {
        $changes = [];
        foreach ($file->getDirty() as $column => $value) {
            $changes[Str::camel($column)] = ['from' => $file->getOriginal($column), 'to' => $value];
        }
        if ($changes) {
            NoteEdit::create([
                'file_id' => $file->id,
                'editor_id' => $actor->uid,
                'editor_name' => mb_substr($this->nameOf($actor), 0, 255),
                'changes' => $changes,
            ]);
        }
    }

    private function destination(string $folderId, Actor $actor, string $action): Folder
    {
        $folder = Folder::find($folderId) ?? throw ApiException::invalid('Folder not found');
        if (! $actor->canUploadTo($folderId)) {
            throw ApiException::forbidden("You can only {$action} in your own semester");
        }
        if (! Folder::courseOf($folderId)) {
            throw ApiException::invalid('This folder is not in a course. Move it into a course first');
        }

        return $folder;
    }

    /** A note sent without a folder goes into a folder of its course, named after its subject. */
    private function folderForSubject(array $fields, ?string $courseCode, ?string $courseTitle, Actor $actor): Folder
    {
        if ($courseCode === null) {
            throw ApiException::invalid('Choose a course for this note');
        }
        $folder = Folder::twin(
            $fields['subject'], $fields['department'], $fields['year'], null,
            courseCode: $courseCode, courseTitle: $courseTitle,
        );
        if ($folder) {
            return $this->destination($folder->id, $actor, 'add notes');
        }
        if (! $actor->canManageCourse($courseCode, $courseTitle)) {
            throw ApiException::invalid('Choose a folder for this note');
        }

        $actor->forgetFolders();

        return Folder::create([
            'name' => $fields['subject'],
            'department' => $fields['department'],
            'year' => $fields['year'],
            'color' => $fields['color'],
            'parent_id' => null,
            'course_code' => $courseCode,
            'course_title' => $courseTitle,
            'owner_id' => $actor->uid,
        ]);
    }
}
