<?php

namespace App\Support;

use App\Models\DocFile;
use App\Models\Member;
use App\Models\Notice;
use App\Models\Report;
use Illuminate\Support\Str;

/**
 * Decides who is told about what. Nobody is told about their own actions, and
 * a notice never names the person who sent a report.
 */
final class Notify
{
    /** Tells the students of the semester. Edits and notes of admins are not announced. */
    public static function noteAdded(DocFile $note, Actor $by): void
    {
        if (in_array($by->role(), ['cr', 'teacher'], true)) {
            self::send('note-added', Member::idsIn('student', $by->semestersOf($note->folder_id)), $note->id, $note->title, $by);
        }
    }

    /** Tells a CR that a teacher changed their note. */
    public static function noteEdited(DocFile $note, Actor $by): void
    {
        if ($by->role() === 'teacher' && $note->owner_role === 'cr' && $note->owner_id !== null) {
            self::send('note-edited', [$note->owner_id], $note->id, $note->title, $by);
        }
    }

    /** @param string $action as in the history of the report */
    public static function report(Report $report, string $action, ?Actor $by): void
    {
        $send = fn (string $type, array $to) => self::send($type, $to, $report->file_id, $report->note_title, except: $by);

        if ($action === 'sent') {
            $crs = self::crsOf($report);
            $isOwner = fn (string $id) => $id === $report->owner_id;
            $isTeachers = Member::where(['id' => $report->owner_id, 'role' => 'teacher'])->exists();
            $send('report-new', array_filter($crs, fn (string $id) => ! $isOwner($id)));
            $send('report-own', $isTeachers ? [$report->owner_id] : array_filter($crs, $isOwner));

            return;
        }

        match ($action) {
            'forwarded' => $send('report-forwarded', Member::adminIds()),
            'unanswered', 'no-cr' => $send("report-{$action}", Member::topAdminIds()),
            default => null,
        };
        // Without a CR they were told so when they sent it.
        if ($action !== 'no-cr') {
            $send("mine-{$action}", [$report->reporter_id]);
        }
    }

    public static function reminder(Report $report): void
    {
        self::send('report-late', self::crsOf($report), $report->file_id, $report->note_title);
    }

    /** @return list<string> */
    private static function crsOf(Report $report): array
    {
        return $report->semester === null ? [] : Member::idsIn('cr', [$report->semester]);
    }

    /**
     * @param  array<string>  $to
     * @param  Actor|null  $by  named in the notice, and not told about it
     * @param  Actor|null  $except  not told about it
     */
    private static function send(string $type, array $to, string $fileId, string $title, ?Actor $by = null, ?Actor $except = null): void
    {
        $now = now()->format('Y-m-d H:i:s.v');
        $rows = array_map(fn (string $id) => [
            'id' => (string) Str::uuid(),
            'member_id' => $id,
            'type' => $type,
            'file_id' => $fileId,
            'note_title' => $title,
            'actor_name' => $by?->name(),
            'created_at' => $now,
            'updated_at' => $now,
        ], array_diff(array_unique($to), [($by ?? $except)?->uid]));

        // One insert for many people; SQLite limits how many values it may hold.
        foreach (array_chunk($rows, 100) as $chunk) {
            Notice::insert($chunk);
        }
    }
}
