<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Models\DocFile;
use App\Models\Notice;
use App\Support\Input;
use App\Support\ReportDeadlines;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The viewer's own notifications. */
class NoticeController extends ApiController
{
    public function index(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'notices-read', 240);
        [$page, $limit] = Input::pagination($request);
        ReportDeadlines::apply();

        $query = Notice::where('member_id', $actor->uid);
        $total = $query->count();
        $unread = (clone $query)->whereNull('read_at')->count();
        $notices = $query->orderByDesc('created_at')->orderBy('id')->forPage($page, $limit)->get();
        $notes = $this->onlyReadable(DocFile::whereIn('id', $notices->pluck('file_id')), $actor, 'folder_id')->get(['id', 'folder_id'])->keyBy('id');

        return $this->ok(
            $notices->map(fn (Notice $notice) => $notice->toApi($notes[$notice->file_id] ?? null)),
            extra: ['unread' => $unread, 'pagination' => $this->pagination($page, $limit, $total)],
        );
    }

    /** Marks one as read by `id`, or every one with `all: true`. */
    public function update(Request $request): JsonResponse
    {
        $actor = $this->writer($request, 'notices', 120);
        $body = Input::json($request);
        $query = Notice::where('member_id', $actor->uid);
        if (($body['all'] ?? null) !== true) {
            $query->where('id', Input::targetId($body, 'Notification'));
            if (! $query->exists()) {
                throw ApiException::notFound('Notification not found');
            }
        }
        $query->whereNull('read_at')->update(['read_at' => now()]);

        return $this->ok(extra: ['unread' => Notice::where('member_id', $actor->uid)->whereNull('read_at')->count()]);
    }
}
