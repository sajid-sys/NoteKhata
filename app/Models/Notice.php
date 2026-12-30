<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\MassPrunable;

/** Something one person is told about. App\Support\Notify decides who gets which. */
class Notice extends Record
{
    use MassPrunable;

    public const KEEP_DAYS = 90;

    /** The `mine-` types are for the person who sent the report. */
    private const TITLES = [
        'note-added' => 'New note',
        'note-edited' => 'A teacher edited your note',
        'report-new' => 'New report to check',
        'report-own' => 'Your note was reported',
        'report-late' => 'Reminder: this report goes to the top admin in a day',
        'report-forwarded' => 'A report was forwarded to the admins',
        'report-unanswered' => 'Report not answered by CR',
        'report-no-cr' => 'Report about a note without a CR',
        'mine-forwarded' => 'Your report is with the admins',
        'mine-unanswered' => 'The CR did not answer, so your report went to the top admin',
        'mine-resolved' => 'Your report was resolved',
        'mine-rejected' => 'Your report was rejected',
    ];

    protected $casts = ['read_at' => 'datetime'];

    public function prunable(): Builder
    {
        return static::where('created_at', '<', now()->subDays(self::KEEP_DAYS));
    }

    /**
     * @param  DocFile|null  $note  null when it was deleted or this person may no longer open it
     * @return array<string, mixed>
     */
    public function toApi(?DocFile $note): array
    {
        return [
            'id' => $this->id,
            'title' => self::TITLES[$this->type],
            'text' => $this->note_title.($this->actor_name === null ? '' : ", by {$this->actor_name}"),
            'href' => match (true) {
                str_starts_with($this->type, 'mine-') => '/notes/reports?tab=mine',
                str_starts_with($this->type, 'report-') => '/notes/reports',
                default => $note ? '/notes/files'.($note->folder_id ? '/'.rawurlencode($note->folder_id) : '') : null,
            },
            'isRead' => $this->read_at !== null,
            ...$this->apiTimestamps(),
        ];
    }
}
