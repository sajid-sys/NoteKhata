<?php

namespace App\Models;

use App\Support\Actor;
use App\Support\Notify;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * A problem someone reported about a note.
 *
 * It starts `open`, with the CRs of the note's semester. They (or a teacher)
 * resolve it, reject it or forward it to the admins. Without an answer it goes
 * to the top admin, as it does when the semester has no CR.
 */
class Report extends Record
{
    public const REASONS = ['wrong-file', 'broken-link', 'wrong-place', 'unreadable', 'uploader', 'other'];

    public const REMIND_AFTER_DAYS = 2;

    public const FORWARD_AFTER_DAYS = 3;

    protected $casts = ['semester' => 'integer', 'reminded_at' => 'datetime'];

    public function events(): HasMany
    {
        return $this->hasMany(ReportEvent::class)->orderBy('step');
    }

    /** Reports this person may see as someone who handles them. */
    public function scopeHandledBy(Builder $query, Actor $actor): void
    {
        match (true) {
            $actor->isTopAdmin() => $query->whereNotNull('forwarded_as'),
            // Those nobody answered are for the top admin alone.
            $actor->isAdmin() => $query->where('forwarded_as', 'forwarded'),
            $actor->role() === 'teacher' => null,
            $actor->role() === 'cr' && $actor->semester !== null => $query->where('semester', $actor->semester),
            default => $query->whereRaw('1 = 0'),
        };
    }

    /** Of those, the ones that still need this person; actionsFor() is the same rule for one report. */
    public function scopeWaitingFor(Builder $query, Actor $actor): void
    {
        $query->where(function (Builder $query) use ($actor) {
            if (! $actor->isAdmin()) {
                $query->where('status', 'open');
            }
            if ($actor->role() !== 'cr') {
                $query->orWhere(fn (Builder $query) => $query->where('status', 'forwarded')->when(
                    ! $actor->isTopAdmin(),
                    fn (Builder $query) => $query->where(fn (Builder $query) => $query->whereNull('owner_id')->orWhere('owner_id', '!=', $actor->uid)),
                ));
            }
        });
    }

    /** Reports the CRs left without an answer for too long. */
    public function scopeUnanswered(Builder $query): void
    {
        $query->where('status', 'open')->where('created_at', '<=', now()->subDays(self::FORWARD_AFTER_DAYS));
    }

    public function scopeDueForReminder(Builder $query): void
    {
        $query->where('status', 'open')->whereNull('reminded_at')->where('created_at', '<=', now()->subDays(self::REMIND_AFTER_DAYS));
    }

    /**
     * What someone who handles this report may do with it. Nobody but the top
     * admin closes a report about their own note.
     *
     * @return list<string>
     */
    public function actionsFor(Actor $actor): array
    {
        $isWaiting = $this->status === 'open' ? ! $actor->isAdmin() : ($this->status === 'forwarded' && $actor->role() !== 'cr');
        if (! $isWaiting) {
            return [];
        }

        return [
            ...($this->isAbout($actor) && ! $actor->isTopAdmin() ? [] : ['resolve', 'reject']),
            ...($this->status === 'open' ? ['forward'] : []),
        ];
    }

    /** Adds a step to the history and tells the people it concerns. */
    public function record(string $action, ?Actor $actor = null, ?string $message = null): void
    {
        $this->events()->create([
            'step' => $this->events()->count() + 1,
            'action' => $action,
            'actor_id' => $actor?->uid,
            'actor_name' => $actor?->name(),
            'actor_role' => $actor?->role(),
            'message' => $message,
        ]);
        Notify::report($this, $action, $actor);
    }

    /** @param string $as forwarded, unanswered or no-cr */
    public function forward(string $as, ?Actor $actor = null, ?string $message = null): void
    {
        $this->update(['status' => 'forwarded', 'forwarded_as' => $as]);
        $this->record($as, $actor, $message);
    }

    private function isAbout(Actor $actor): bool
    {
        return $this->owner_id === $actor->uid;
    }

    /**
     * @param  bool  $asHandler  false for the person who sent it
     * @return array<string, mixed>
     */
    public function toApi(Actor $actor, bool $asHandler, ?DocFile $note): array
    {
        // The uploader handles reports about their own notes too, but is not told who sent them.
        $hideReporter = $asHandler && $this->isAbout($actor) && ! $actor->isTopAdmin();
        $isOpen = $this->status === 'open';

        return [
            'id' => $this->id,
            'noteTitle' => $this->note_title,
            // Null when it was deleted or this person may no longer open it.
            'note' => $note ? ['folderId' => $note->folder_id, 'driveId' => $note->drive_id] : null,
            'semester' => $this->semester,
            'reason' => $this->reason,
            'message' => $this->message,
            'status' => $this->status,
            'forwardedAs' => $this->forwarded_as,
            'reporterName' => $hideReporter ? null : $this->reporter_name,
            'isAboutMe' => $asHandler && $this->isAbout($actor),
            'answerBy' => $isOpen ? $this->created_at->addDays(self::FORWARD_AFTER_DAYS)->utc()->format('Y-m-d\TH:i:s.v\Z') : null,
            'isLate' => $isOpen && $this->created_at->lte(now()->subDays(self::REMIND_AFTER_DAYS)),
            'actions' => $asHandler ? $this->actionsFor($actor) : [],
            'events' => $this->events->map(fn (ReportEvent $event) => [
                'id' => $event->id,
                'action' => $event->action,
                'actorName' => $hideReporter && $event->actor_id === $this->reporter_id ? null : $event->actor_name,
                'actorRole' => $event->actor_role,
                'message' => $event->message,
                'at' => $event->created_at->utc()->format('Y-m-d\TH:i:s.v\Z'),
            ]),
            ...$this->apiTimestamps(),
        ];
    }
}
