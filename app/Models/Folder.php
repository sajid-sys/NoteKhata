<?php

namespace App\Models;

use App\Support\Actor;
use Illuminate\Database\Eloquent\Builder;

class Folder extends Record
{
    protected $attributes = ['files_count' => 0];

    protected $casts = ['files_count' => 'integer'];

    /** @return array<string, mixed> The owner id is never exposed. */
    public function toApi(?Actor $actor): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'department' => $this->department,
            'year' => $this->year,
            'color' => $this->color,
            'parentId' => $this->parent_id,
            'courseCode' => $this->course_code,
            'courseTitle' => $this->course_title,
            'filesCount' => $this->files_count,
            'canManage' => (bool) $actor?->canManageFolder($this->id),
            'canContribute' => (bool) $actor?->canUploadTo($this->id),
            ...$this->apiTimestamps(),
        ];
    }

    /** @return list<array{id: string, name: string}> from the root down to $id */
    public static function breadcrumbs(?string $id): array
    {
        $crumbs = [];
        while ($id && ! isset($crumbs[$id]) && count($crumbs) < 100 && ($folder = self::find($id))) {
            $crumbs[$id] = ['id' => $folder->id, 'name' => $folder->name];
            $id = $folder->parent_id;
        }

        return array_values(array_reverse($crumbs));
    }

    /** @return array{code: string, title: ?string}|null the course a folder's branch belongs to */
    public static function courseOf(?string $id): ?array
    {
        $top = self::breadcrumbs($id)[0] ?? null;
        $folder = $top ? self::find($top['id']) : null;

        return $folder?->course_code ? ['code' => $folder->course_code, 'title' => $folder->course_title] : null;
    }

    /** Top-level folders of a course; without a code, those that belong to no course. */
    public function scopeTopLevel(Builder $query, ?string $courseCode = null, ?string $courseTitle = null): void
    {
        $query->whereNull('parent_id');
        if ($courseCode === null) {
            $query->whereNull('course_code');
        } else {
            $query->whereRaw('LOWER(course_code) = ?', [mb_strtolower($courseCode)])->where('course_title', $courseTitle);
        }
    }

    /** @return list<string> this folder's id and those of everything below it */
    public function branchIds(): array
    {
        $ids = $level = [$this->id];
        while ($level) {
            $level = array_values(array_diff(self::whereIn('parent_id', $level)->pluck('id')->all(), $ids));
            $ids = [...$ids, ...$level];
        }

        return $ids;
    }

    /** Another folder with this name (ignoring case) in the same place. */
    public static function twin(string $name, string $department, string $year, ?string $parentId, ?string $exceptId = null, ?string $courseCode = null, ?string $courseTitle = null): ?self
    {
        return self::where(['department' => $department, 'year' => $year])
            ->when(
                $parentId === null,
                fn (Builder $query) => $query->topLevel($courseCode, $courseTitle),
                fn (Builder $query) => $query->where('parent_id', $parentId),
            )
            ->latest('updated_at')
            ->get()
            ->first(fn (self $folder) => $folder->id !== $exceptId && mb_strtolower($folder->name) === mb_strtolower($name));
    }

    /** Recounts from the notes themselves, so the number cannot drift. */
    public static function recount(?string $id): void
    {
        if ($id && $folder = self::find($id)) {
            $folder->files_count = DocFile::where('folder_id', $id)->count();
            $folder->updated_at = $folder->freshTimestamp();
            $folder->save();
        }
    }
}
