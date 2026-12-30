<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\DocFile;
use App\Models\Member;
use App\Models\Report;
use App\Support\Input;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class ReportController extends ApiController
{
    /** So one person cannot flood a CR. */
    private const PER_DAY = 5;

    /** `box=mine` lists what the viewer sent; `box=inbox` what they handle, `state=waiting` or `handled`. */
    public function index(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'reports-read', 240);
        $isInbox = Input::oneOf(Input::query($request, 'box'), ['mine', 'inbox'], 'box') === 'inbox';
        $state = Input::query($request, 'state');
        [$page, $limit] = Input::pagination($request);
        $this->forwardUnanswered();

        $query = $isInbox ? Report::handledBy($actor) : Report::where('reporter_id', $actor->uid);
        if ($isInbox && $state === 'waiting') {
            $query->waitingFor($actor);
        } elseif ($isInbox && $state === 'handled') {
            $query->whereNotIn('id', Report::waitingFor($actor)->select('id'));
        }

        $total = $query->count();
        // The oldest wait the longest, so they come first; otherwise the newest do.
        $reports = $query->with('events')
            ->orderBy('created_at', $isInbox && $state === 'waiting' ? 'asc' : 'desc')->orderBy('id')
            ->forPage($page, $limit)->get();
        $notes = $this->onlyReadable(DocFile::whereIn('id', $reports->pluck('file_id')), $actor, 'folder_id')->get()->keyBy('id');

        return $this->ok(
            $reports->map(fn (Report $report) => $report->toApi($actor, $isInbox, $notes[$report->file_id] ?? null)),
            extra: ['pagination' => $this->pagination($page, $limit, $total)],
        );
    }

    public function store(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'reports', 20);
        $body = Input::json($request);
        $fileId = Input::targetId(['id' => $body['fileId'] ?? null], 'File');
        $reason = Input::oneOf($body['reason'] ?? null, Report::REASONS, 'reason');
        $message = Input::message($body['message'] ?? null, 'message');
        if ($message === null && in_array($reason, ['uploader', 'other'], true)) {
            throw ApiException::invalid('Describe the problem');
        }

        [$report, $note] = $this->exclusively(function () use ($actor, $fileId, $reason, $message) {
            $note = DocFile::find($fileId);
            // The same answer for both, so ids of closed notes cannot be guessed.
            if (! $note || ! $actor->canRead($note)) {
                throw ApiException::notFound('File not found');
            }
            if (! $actor->canReport($note)) {
                throw ApiException::forbidden($actor->isAdmin() ? 'Admins can fix the note themselves' : 'You cannot report your own note');
            }
            $mine = Report::where('reporter_id', $actor->uid);
            if ((clone $mine)->where('file_id', $note->id)->whereIn('status', ['open', 'forwarded'])->exists()) {
                throw ApiException::conflict('You already reported this note. Follow it under Reports');
            }
            if ($mine->where('created_at', '>', now()->subDay())->count() >= self::PER_DAY) {
                throw new ApiException('You can send '.self::PER_DAY.' reports a day. Please try again tomorrow', 429);
            }

            $semester = $actor->semesterOf($note->folder_id);
            $report = Report::create([
                'file_id' => $note->id,
                'note_title' => $note->title,
                'owner_id' => $note->owner_id,
                'semester' => $semester,
                'reporter_id' => $actor->uid,
                'reporter_name' => $actor->name(),
                'reason' => $reason,
                'message' => $message,
                'status' => 'open',
            ]);
            $report->record('sent', $actor);
            if ($semester === null || ! Member::where(['role' => 'cr', 'semester' => $semester])->exists()) {
                $report->forward('no-cr');
            }

            return [$report, $note];
        });

        return $this->ok($report->toApi($actor, false, $note), 201);
    }

    public function update(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'reports', 60);
        $body = Input::json($request);
        $id = Input::targetId($body, 'Report');
        $action = Input::oneOf($body['action'] ?? null, ['resolve', 'reject', 'forward'], 'action');
        $message = Input::message($body['message'] ?? null, 'message');
        if ($action === 'reject' && $message === null) {
            throw ApiException::invalid('Say why you reject this report');
        }
        $this->forwardUnanswered();

        $report = $this->exclusively(function () use ($actor, $id, $action, $message) {
            $report = Report::handledBy($actor)->find($id) ?? throw ApiException::notFound('Report not found');
            if (! in_array($action, $report->actionsFor($actor), true)) {
                throw match (true) {
                    $report->status === 'open' => ApiException::forbidden('This report is about your own note. You can only forward it'),
                    $report->status !== 'forwarded' => ApiException::conflict('This report was already handled'),
                    $action === 'forward' || $actor->role() === 'cr' => ApiException::conflict('This report is already with the admins'),
                    default => ApiException::forbidden('This report is about your own note. Another admin or teacher has to close it'),
                };
            }

            if ($action === 'forward') {
                $report->forward('forwarded', $actor, $message);
            } else {
                $status = $action === 'resolve' ? 'resolved' : 'rejected';
                $report->update(['status' => $status]);
                $report->record($status, $actor, $message);
            }

            return $report;
        });

        return $this->ok($report->toApi($actor, true, $this->onlyReadable(DocFile::query(), $actor, 'folder_id')->find($report->file_id)));
    }

    /** Runs before every read and change, so the deadline holds without a scheduled task. */
    private function forwardUnanswered(): void
    {
        if (Report::unanswered()->exists()) {
            $this->exclusively(fn () => Report::unanswered()->get()->each->forward('unanswered'));
        }
    }
}
