<?php

namespace App\Support;

use App\Models\Course;
use App\Models\DocFile;
use App\Models\Folder;
use App\Models\Member;
use App\Models\Semester;

/**
 * The signed-in user, plus the rules on who may do what:
 *
 * - guest: sees the courses, but no folders or notes.
 * - student: reads their own semester and the earlier ones.
 * - cr: reads like a student, adds notes in their own semester and edits their own.
 *   With full access, which only the top admin gives, they also manage every
 *   folder and note of their own semester, including deleting.
 *   Separately, an admin can let them change the semester of students.
 * - teacher: adds notes in any semester, edits their own and those of CRs.
 * - admin: everything, including folders, courses, people and deleting.
 *
 * Who handles reports about notes is in App\Models\Report.
 */
final class Actor
{
    /** @var array<string, Folder>|null */
    private ?array $folders = null;

    /** @var array<string, list<array{title: string, semester: int}>>|null by lowercase code */
    private ?array $courses = null;

    public function __construct(
        public readonly string $uid,
        public readonly ?string $email = null,
        public readonly ?string $displayName = null,
        public readonly bool $emailVerified = false,
        // Given on the Users page. Being listed in .env is separate, see role().
        public readonly string $assignedRole = 'student',
        public readonly ?int $semester = null,
        private readonly bool $fullAccess = false,
        private readonly bool $managesStudents = false,
    ) {}

    /** The same person with what is saved about them: name, role, semester and permissions. */
    public function withMember(?Member $member): self
    {
        return $member
            ? new self($this->uid, $this->email, $member->name ?? $this->displayName, $this->emailVerified, $member->role, $member->semester, $member->full_access, $member->manages_students)
            : $this;
    }

    /** Listed in .env. Emails count only once verified: anyone can register with any address. */
    public static function isListedAdmin(string $uid, ?string $email, bool $emailVerified): bool
    {
        $email = mb_strtolower(trim($email ?? ''));

        return (DemoAccounts::find($uid)['role'] ?? null) === 'admin'
            || ($emailVerified && $email !== '' && in_array($email, self::list('fec.admin_emails'), true))
            || in_array(mb_strtolower($uid), self::list('fec.admin_uids'), true);
    }

    public function isTopAdmin(): bool
    {
        return self::isListedAdmin($this->uid, $this->email, $this->emailVerified);
    }

    public function role(): string
    {
        return $this->isTopAdmin() ? 'admin' : $this->assignedRole;
    }

    public function isAdmin(): bool
    {
        return $this->role() === 'admin';
    }

    public function canUpload(): bool
    {
        return in_array($this->role(), ['cr', 'teacher', 'admin'], true);
    }

    public function canUploadTo(?string $folderId): bool
    {
        if ($this->role() !== 'cr') {
            return $this->canUpload();
        }

        return $this->semester !== null && $folderId !== null
            && in_array($this->semester, $this->semestersOf($folderId), true);
    }

    /** A CR the top admin trusts with the folders and notes of their semester. */
    private function hasFullAccess(): bool
    {
        return $this->fullAccess && $this->role() === 'cr';
    }

    /** A CR an admin allows to change the semester of students, and nothing else about them. */
    public function managesStudents(): bool
    {
        return $this->managesStudents && $this->role() === 'cr';
    }

    /** Whether there is anything at all this person may create, change and delete. */
    public function managesFolders(): bool
    {
        return $this->isAdmin() || $this->hasFullAccess();
    }

    public function canManageFolder(?string $folderId): bool
    {
        return $this->isAdmin() || ($this->hasFullAccess() && $this->canUploadTo($folderId));
    }

    /** Whether they may put folders at the top of a course (or, without a code, outside any course). */
    public function canManageCourse(?string $code, ?string $title): bool
    {
        return $this->isAdmin() || ($this->hasFullAccess() && $code !== null && $this->semester !== null
            && in_array($this->semester, $this->semestersTeaching($code, $title), true));
    }

    public function canEditNote(DocFile $note): bool
    {
        if ($this->canManageFolder($note->folder_id)) {
            return true;
        }

        return $this->canUploadTo($note->folder_id)
            && ($note->owner_id === $this->uid || ($this->role() === 'teacher' && $note->owner_role === 'cr'));
    }

    public function canRead(DocFile $note): bool
    {
        $readable = $this->readableFolders();

        return $readable === null || in_array($note->folder_id, $readable, true);
    }

    /** Whether to offer it on a note they can already read. Admins fix the note instead. */
    public function canReport(DocFile $note): bool
    {
        return ! $this->isAdmin() && $note->owner_id !== $this->uid;
    }

    /** The name to show for what they do. */
    public function name(): string
    {
        return mb_substr(trim($this->displayName ?? '') ?: (trim($this->email ?? '') ?: 'Unknown'), 0, 255);
    }

    /** Teachers and admins read everything. */
    private function readsAll(): bool
    {
        return in_array($this->role(), ['teacher', 'admin'], true);
    }

    /**
     * The folders this person may open; null means all of them. Folders outside
     * a course have no semester, so only teachers and admins see those.
     *
     * @return list<string>|null
     */
    public function readableFolders(): ?array
    {
        if ($this->readsAll()) {
            return null;
        }
        if ($this->semester === null) {
            return [];
        }
        $this->loadFolders();

        return array_values(array_filter(
            array_map(strval(...), array_keys($this->folders)),
            fn (string $id) => $this->reaches($this->semestersOf($id)),
        ));
    }

    /** Why a folder or course (or, with neither, everything) is closed to this viewer; null when it is open. */
    public static function lockFor(?self $viewer, ?string $folderId = null, ?string $courseCode = null, ?string $courseTitle = null): ?string
    {
        if (! $viewer) {
            return 'sign-in';
        }
        if ($viewer->readsAll()) {
            return null;
        }
        if ($viewer->semester === null) {
            return 'choose-semester';
        }
        if ($folderId !== null) {
            $viewer->loadFolders();

            return isset($viewer->folders[$folderId]) && ! $viewer->reaches($viewer->semestersOf($folderId)) ? 'semester' : null;
        }
        $semesters = $courseCode === null ? [] : $viewer->semestersTeaching($courseCode, $courseTitle);

        return $semesters && ! $viewer->reaches($semesters) ? 'semester' : null;
    }

    /** @param list<int> $semesters */
    private function reaches(array $semesters): bool
    {
        return $semesters && min($semesters) <= $this->semester;
    }

    /** Call after adding a folder, so the rules see it. */
    public function forgetFolders(): void
    {
        $this->folders = null;
    }

    private function loadFolders(): void
    {
        $this->folders ??= Folder::get(['id', 'parent_id', 'course_code', 'course_title'])->keyBy('id')->all();
    }

    /** The semester a folder is for; their own when several teach its course. */
    public function semesterOf(?string $folderId): ?int
    {
        $semesters = $folderId === null ? [] : $this->semestersOf($folderId);

        return in_array($this->semester, $semesters, true) ? $this->semester : ($semesters ? min($semesters) : null);
    }

    /** @return list<int> the semesters that teach the course this folder belongs to */
    private function semestersOf(string $folderId): array
    {
        $this->loadFolders();
        $top = $this->folders[$folderId] ?? null;
        for ($depth = 0; $top?->parent_id && $depth < 100; $depth++) {
            $top = $this->folders[$top->parent_id] ?? null;
        }

        return $top?->course_code ? $this->semestersTeaching($top->course_code, $top->course_title) : [];
    }

    /** @return list<int> */
    private function semestersTeaching(string $code, ?string $title): array
    {
        if ($this->courses === null) {
            $numbers = Semester::pluck('sem_number', 'label');
            $this->courses = [];
            foreach (Course::get(['code', 'title', 'semester_label']) as $course) {
                if (isset($numbers[$course->semester_label])) {
                    $this->courses[mb_strtolower($course->code)][] = ['title' => $course->title, 'semester' => (int) $numbers[$course->semester_label]];
                }
            }
        }

        return array_column(array_filter(
            $this->courses[mb_strtolower($code)] ?? [],
            fn (array $course) => $title === null || $course['title'] === $title,
        ), 'semester');
    }

    /** @return list<string> */
    private static function list(string $key): array
    {
        return array_values(array_filter(array_map(
            fn (string $item) => mb_strtolower(trim($item)),
            explode(',', (string) config($key)),
        ), fn (string $item) => $item !== ''));
    }
}
