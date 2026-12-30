<?php

namespace App\Http\Controllers;

use App\Support\Input;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Vite;
use Illuminate\View\View;

/** Serves the HTML shell; the React screens in resources/js take over from there. */
class PageController
{
    private const NOTES_DESCRIPTION = 'Lecture notes, question papers and course resources for FEC students.';

    public function home(): View
    {
        // Written by `npm run build`, so the page has content before scripts run.
        $prerendered = base_path('bootstrap/ssr/home.html');

        return view('app', [
            'title' => 'Faridpur Engineering College',
            'description' => 'Faridpur Engineering College — programs, campus life, and the student notes & questions portal.',
            'content' => ! Vite::isRunningHot() && is_file($prerendered) ? file_get_contents($prerendered) : '',
        ]);
    }

    public function dashboard(Request $request): View|RedirectResponse
    {
        if ($target = $this->legacyTarget($request)) {
            return redirect($target, 307);
        }

        return $this->notes('Dashboard');
    }

    public function calendar(): View
    {
        return $this->notes('Calendar');
    }

    public function courses(): View
    {
        return $this->notes('My Courses');
    }

    public function course(string $code): View
    {
        return $this->notes("{$code} Files");
    }

    public function files(): View
    {
        return $this->notes('Files');
    }

    public function folder(): View
    {
        return $this->notes('Folder');
    }

    public function settings(): View
    {
        return $this->notes('Settings');
    }

    public function profile(): View
    {
        return $this->notes('Profile');
    }

    public function users(): View
    {
        return $this->notes('Users');
    }

    public function reports(): View
    {
        return $this->notes('Reports');
    }

    private function notes(string $title): View
    {
        return view('app', [
            'title' => "{$title} · NoteKhata",
            'description' => self::NOTES_DESCRIPTION,
            'content' => '',
        ]);
    }

    /** Old share links looked like /notes?folder=<id> or /notes?type=notes. */
    private function legacyTarget(Request $request): ?string
    {
        $folder = Input::query($request, 'folder');
        $type = match (preg_replace('/[\s_]+/', '-', mb_strtolower(trim(Input::query($request, 'type') ?? '')))) {
            'notes', 'note' => 'Notes',
            'questions', 'question' => 'Questions',
            'hand-note', 'hand-notes' => 'Hand Note',
            'others', 'others-campus-note', 'others-campus-notes' => 'Others Campus Note',
            default => null,
        };
        if (! $folder && ! $type) {
            return null;
        }

        $sem = Input::query($request, 'sem');
        $query = http_build_query(array_filter([
            'sem' => is_numeric($sem) && in_array((float) $sem, range(1, 8)) ? (int) $sem : null,
            'type' => $folder ? null : $type,
        ]));

        return '/notes/files'.($folder ? '/'.rawurlencode($folder) : '').($query ? "?{$query}" : '');
    }
}
