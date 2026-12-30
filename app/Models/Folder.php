<?php

namespace App\Models;

use App\Support\Actor;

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
            'filesCount' => $this->files_count,
            'canManage' => Actor::canManage($this->owner_id, $actor),
            'canContribute' => Actor::canContribute($this->owner_id, $actor),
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
    public static function twin(string $name, string $department, string $year, ?string $parentId, ?string $exceptId = null): ?self
    {
        return self::where(['department' => $department, 'year' => $year, 'parent_id' => $parentId])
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
