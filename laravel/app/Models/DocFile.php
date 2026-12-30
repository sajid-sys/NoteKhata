<?php

namespace App\Models;

use App\Support\Actor;

/** A note. The document itself is in Google Drive, under `drive_id`. */
class DocFile extends Record
{
    /** @return array<string, mixed> The owner id is never exposed. */
    public function toApi(?Actor $actor): array
    {
        return [
            'id' => $this->id,
            'title' => $this->title,
            'subject' => $this->subject,
            'department' => $this->department,
            'year' => $this->year,
            'type' => $this->type,
            'uploadedBy' => $this->uploaded_by,
            'uploadDate' => $this->upload_date,
            'driveId' => $this->drive_id,
            'color' => $this->color,
            ...($this->size === null ? [] : ['size' => $this->size]),
            'folderId' => $this->folder_id,
            'canManage' => Actor::canManage($this->owner_id, $actor),
            'canContribute' => Actor::canContribute($this->owner_id, $actor),
            ...$this->apiTimestamps(),
        ];
    }
}
