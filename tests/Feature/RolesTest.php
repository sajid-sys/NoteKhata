<?php

namespace Tests\Feature;

use App\Models\Course;
use App\Models\DocFile;
use App\Models\Folder;
use App\Models\Member;
use App\Models\NoteEdit;
use App\Models\Semester;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class RolesTest extends TestCase
{
    use RefreshDatabase;

    private const PLACE = ['department' => 'CSE', 'year' => '1st Year', 'color' => 'blue'];

    private Folder $sem1;

    private Folder $sem2;

    protected function setUp(): void
    {
        parent::setUp();
        config(['fec.dev_auth' => true, 'fec.admin_emails' => 'top@example.com', 'fec.admin_uids' => '']);

        foreach ([1, 2] as $number) {
            Semester::create(['label' => "S{$number}", 'year' => '1st Year', 'sem_number' => $number]);
            Course::create(['code' => "CSE-{$number}", 'title' => 'Course', 'department' => 'CSE', 'semester_label' => "S{$number}"]);
        }
        $this->sem1 = Folder::create([...self::PLACE, 'name' => 'One', 'course_code' => 'CSE-1']);
        $this->sem2 = Folder::create([...self::PLACE, 'name' => 'Two', 'course_code' => 'CSE-2']);

        foreach (['cr' => 1, 'cr1b' => 1, 'cr2' => 2] as $id => $semester) {
            Member::create(['id' => $id, 'role' => 'cr', 'semester' => $semester]);
        }
        foreach (['teacher', 'teacher2'] as $id) {
            Member::create(['id' => $id, 'role' => 'teacher']);
        }
        Member::create(['id' => 'admin', 'role' => 'admin']);
        Member::create(['id' => 'student', 'role' => 'student', 'semester' => 1]);
    }

    private function send(string $as, string $method, string $path, array $body = []): TestResponse
    {
        return $this->json($method, "/api/{$path}", $body, ['Authorization' => "Bearer dev:{$as}:{$as}@example.com"]);
    }

    private function upload(string $as, ?Folder $folder, array $fields = []): TestResponse
    {
        return $this->send($as, 'POST', 'files', [
            ...self::PLACE, 'title' => 'Note', 'subject' => 'X', 'type' => 'Notes', 'driveId' => 'old-link', 'folderId' => $folder?->id, ...$fields,
        ]);
    }

    public function test_who_can_upload_where(): void
    {
        foreach (['student' => [403, 403], 'nobody' => [403, 403], 'cr' => [201, 403], 'cr2' => [403, 201], 'teacher' => [201, 201], 'admin' => [201, 201]] as $who => [$one, $two]) {
            $this->upload($who, $this->sem1)->assertStatus($one);
            $this->upload($who, $this->sem2)->assertStatus($two);
        }

        $child = Folder::create([...self::PLACE, 'name' => 'Child', 'parent_id' => $this->sem1->id]);
        $this->upload('cr', $child)->assertCreated();
        $this->upload('cr2', $child)->assertForbidden();

        // Naming a new subject must not create a folder for a CR or teacher.
        foreach (['cr', 'teacher'] as $who) {
            $this->upload($who, null, ['courseCode' => 'CSE-1', 'subject' => 'New'])->assertStatus(400);
        }
        $this->upload('cr2', null, ['courseCode' => 'CSE-1', 'subject' => 'One'])->assertForbidden();
        $this->assertSame(3, Folder::count());
    }

    public function test_only_admins_change_folders_courses_and_semesters(): void
    {
        $folder = [...self::PLACE, 'name' => 'New', 'courseCode' => 'CSE-1'];
        $course = ['code' => 'CSE-1', 'title' => 'Course', 'department' => 'CSE', 'semesterLabel' => 'S1'];
        $semester = ['label' => 'S1', 'year' => '1st Year', 'semNumber' => 1];

        foreach (['student', 'cr', 'teacher'] as $who) {
            $this->send($who, 'POST', 'folders', $folder)->assertForbidden();
            $this->send($who, 'POST', 'folders', [...$folder, 'parentId' => $this->sem1->id])->assertForbidden();
            $this->send($who, 'PATCH', 'folders', ['id' => $this->sem1->id, 'name' => 'Renamed'])->assertForbidden();
            $this->send($who, 'DELETE', 'folders', ['id' => $this->sem1->id])->assertForbidden();
            $this->send($who, 'POST', 'courses', $course)->assertForbidden();
            $this->send($who, 'POST', 'semesters', $semester)->assertForbidden();
            $this->send($who, 'GET', 'users')->assertForbidden();
            $this->send($who, 'PATCH', 'users', ['id' => $who, 'role' => 'admin'])->assertForbidden();
        }
        $this->send('admin', 'POST', 'folders', $folder)->assertCreated();
        $this->send('admin', 'POST', 'courses', $course)->assertOk();
        $this->send('admin', 'POST', 'semesters', $semester)->assertOk();
    }

    public function test_who_can_edit_and_delete_notes(): void
    {
        $ids = [];
        foreach (['cr', 'teacher', 'admin'] as $owner) {
            $ids[$owner] = $this->upload($owner, $this->sem1)->json('data.id');
        }
        $editors = [
            'cr' => ['cr', 'teacher', 'teacher2', 'admin'],
            'teacher' => ['teacher', 'admin'],
            'admin' => ['admin'],
        ];

        foreach ($ids as $owner => $id) {
            foreach (['student', 'cr', 'cr1b', 'cr2', 'teacher', 'teacher2', 'admin'] as $who) {
                $allowed = in_array($who, $editors[$owner], true);
                $this->send($who, 'PATCH', 'files', ['id' => $id, 'title' => "By {$who}"])->assertStatus($allowed ? 200 : 403);
                $this->send($who, 'GET', "files/history?fileId={$id}")->assertStatus($allowed ? 200 : 403);
                $flags = collect($this->send($who, 'GET', "files?folderId={$this->sem1->id}")->json('data'))->firstWhere('id', $id);
                $this->assertSame([$allowed, $who === 'admin'], [$flags['canManage'], $flags['canDelete']], "{$who} on a note by {$owner}");
                if ($who !== 'admin') {
                    $this->send($who, 'DELETE', 'files', ['id' => $id])->assertForbidden();
                }
            }
        }
        $this->send('admin', 'DELETE', 'files', ['id' => $ids['cr']])->assertOk();
    }

    public function test_a_note_moves_only_to_folders_the_editor_may_use(): void
    {
        $id = $this->upload('cr', $this->sem1)->json('data.id');
        $loose = Folder::create([...self::PLACE, 'name' => 'Loose']);
        $move = fn (string $who, ?string $folderId) => $this->send($who, 'PATCH', 'files', ['id' => $id, 'folderId' => $folderId]);

        $move('cr', $this->sem2->id)->assertForbidden();
        $move('cr', null)->assertStatus(400);
        $move('teacher', $loose->id)->assertStatus(400);
        $move('teacher', $this->sem2->id)->assertOk();
        // Now outside the CR's semester.
        $this->send('cr', 'PATCH', 'files', ['id' => $id, 'title' => 'X'])->assertForbidden();
    }

    public function test_edits_are_remembered_and_keep_the_uploader(): void
    {
        $id = $this->upload('cr', $this->sem1)->json('data.id');
        $this->send('teacher', 'PATCH', 'files', ['id' => $id, 'title' => 'Note', 'driveId' => 'new-link', 'folderId' => $this->sem2->id])
            ->assertOk()->assertJsonPath('data.uploadedBy', 'cr');
        $this->send('teacher', 'PATCH', 'files', ['id' => $id, 'title' => 'Note'])->assertOk(); // nothing changed

        $this->send('admin', 'GET', "files/history?fileId={$id}")
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.editorName', 'teacher')
            ->assertJsonPath('data.0.changes.driveId', ['from' => 'old-link', 'to' => 'new-link'])
            ->assertJsonMissingPath('data.0.changes.title')
            ->assertJsonPath("folders.{$this->sem1->id}", 'One')
            ->assertJsonMissingPath('data.0.editorId');
        $this->assertSame('cr', DocFile::find($id)->owner_role);
        $this->assertSame(1, NoteEdit::count());
    }

    public function test_students_open_their_semester_and_earlier_ones_only(): void
    {
        $child = Folder::create([...self::PLACE, 'name' => 'Two child', 'parent_id' => $this->sem2->id]);
        $loose = Folder::create([...self::PLACE, 'name' => 'Loose']);
        $notes = [];
        foreach (['sem1' => $this->sem1, 'sem2' => $this->sem2, 'child' => $child] as $key => $folder) {
            $notes[$key] = $this->upload('admin', $folder)->json('data.id');
        }
        $notes['loose'] = DocFile::create([
            ...self::PLACE, 'title' => 'Note', 'subject' => 'X', 'type' => 'Notes', 'drive_id' => 'd',
            'uploaded_by' => 'x', 'upload_date' => '2026-01-01', 'folder_id' => $loose->id,
        ])->id;
        Member::create(['id' => 'second', 'semester' => 2]);
        Member::create(['id' => 'unset']);

        $early = ['folders' => ['One'], 'notes' => ['sem1']];
        $both = ['folders' => ['One', 'Two', 'Two child'], 'notes' => ['child', 'sem1', 'sem2']];
        $all = ['folders' => ['Loose', ...$both['folders']], 'notes' => ['child', 'loose', 'sem1', 'sem2']];
        foreach (['student' => $early, 'cr' => $early, 'second' => $both, 'cr2' => $both, 'teacher' => $all, 'admin' => $all, 'unset' => ['folders' => [], 'notes' => []]] as $who => $expected) {
            foreach (['', '?search=o'] as $query) {
                $folders = collect($this->send($who, 'GET', "folders{$query}")->json('data'))->pluck('name')->sort()->values()->all();
                $this->assertSame($expected['folders'], $folders, "{$who} folders{$query}");
                $found = collect($this->send($who, 'GET', "files{$query}")->json('data'))->pluck('id')->map(fn ($id) => array_search($id, $notes))->sort()->values()->all();
                $this->assertSame($expected['notes'], $found, "{$who} files{$query}");
            }
        }

        // Opening an upcoming place directly says why, without its name or notes.
        foreach (["parentId={$this->sem2->id}", "parentId={$child->id}", "parentId={$loose->id}", 'courseCode=cse-2'] as $query) {
            $this->send('student', 'GET', "folders?{$query}")
                ->assertJsonPath('locked', 'semester')->assertJsonPath('breadcrumbs', [])->assertJsonPath('course', null)->assertJsonCount(0, 'data');
        }
        $this->send('student', 'GET', "files?folderId={$child->id}")->assertJsonCount(0, 'data');
        $this->send('student', 'GET', "folders?parentId={$this->sem1->id}")->assertJsonPath('locked', null)->assertJsonPath('breadcrumbs.0.name', 'One');
        $this->send('student', 'GET', 'folders?parentId=missing')->assertJsonPath('locked', null);
        $this->send('unset', 'GET', 'folders?parentId=null')->assertJsonPath('locked', 'choose-semester');

        // Moving up a semester opens it at once.
        $this->send('admin', 'PATCH', 'users', ['id' => 'student', 'semester' => 2])->assertOk();
        $this->send('student', 'GET', "files?folderId={$child->id}")->assertJsonCount(1, 'data');
    }

    public function test_losing_the_role_ends_the_access_at_once(): void
    {
        $id = $this->upload('cr', $this->sem1)->json('data.id');
        $this->send('admin', 'PATCH', 'users', ['id' => 'cr', 'role' => 'student'])->assertOk();

        $this->upload('cr', $this->sem1)->assertForbidden();
        $this->send('cr', 'PATCH', 'files', ['id' => $id, 'title' => 'X'])->assertForbidden();
        // Teachers can still fix what the former CR added.
        $this->send('teacher', 'PATCH', 'files', ['id' => $id, 'title' => 'X'])->assertOk();
    }

    public function test_a_cr_with_full_access_manages_their_own_semester_until_it_is_taken_back(): void
    {
        $access = fn (string $as, bool $on) => $this->send($as, 'PATCH', 'users', ['id' => 'cr', 'fullAccess' => $on]);
        $new = [...self::PLACE, 'name' => 'New', 'courseCode' => 'CSE-1'];
        $byTeacher = $this->upload('teacher', $this->sem1)->json('data.id');
        $elsewhere = $this->upload('teacher', $this->sem2)->json('data.id');
        $loose = Folder::create([...self::PLACE, 'name' => 'Loose']);

        $access('admin', true)->assertForbidden();
        $access('cr', true)->assertForbidden();
        $this->send('cr', 'POST', 'folders', $new)->assertForbidden();
        $access('top', true)->assertOk()->assertJsonPath('data.fullAccess', true);
        $this->send('cr', 'POST', 'me', ['fullAccess' => false])->assertJsonPath('data.fullAccess', true);

        // Everything in their own semester.
        $id = $this->send('cr', 'POST', 'folders', $new)->assertCreated()->assertJsonPath('data.canManage', true)->json('data.id');
        $child = $this->send('cr', 'POST', 'folders', [...self::PLACE, 'name' => 'Child', 'parentId' => $id])->assertCreated()->json('data.id');
        $this->send('cr', 'PATCH', 'folders', ['id' => $id, 'name' => 'Renamed'])->assertOk();
        $this->send('cr', 'PATCH', 'folders', ['id' => $child, 'parentId' => $this->sem1->id])->assertOk();
        $this->upload('cr', null, ['courseCode' => 'CSE-1', 'subject' => 'Subject'])->assertCreated();
        $this->send('cr', 'PATCH', 'files', ['id' => $byTeacher, 'title' => 'Fixed'])->assertOk()->assertJsonPath('data.canDelete', true);

        // Nothing outside it.
        $this->send('cr', 'POST', 'folders', [...$new, 'courseCode' => 'CSE-2'])->assertForbidden();
        $this->send('cr', 'POST', 'folders', [...self::PLACE, 'name' => 'In', 'parentId' => $this->sem2->id])->assertForbidden();
        foreach ([['parentId' => $this->sem2->id], ['parentId' => null, 'courseCode' => 'CSE-2'], ['parentId' => null]] as $place) {
            $this->send('cr', 'PATCH', 'folders', ['id' => $id, ...$place])->assertForbidden();
        }
        foreach ([$this->sem2, $loose] as $folder) {
            $this->send('cr', 'PATCH', 'folders', ['id' => $folder->id, 'name' => 'X'])->assertForbidden();
            $this->send('cr', 'DELETE', 'folders', ['id' => $folder->id])->assertForbidden();
        }
        $this->send('cr', 'PATCH', 'files', ['id' => $elsewhere, 'title' => 'X'])->assertForbidden();
        $this->send('cr', 'DELETE', 'files', ['id' => $elsewhere])->assertForbidden();
        $this->send('cr', 'POST', 'semesters', ['label' => 'S1', 'year' => '1st Year', 'semNumber' => 1])->assertForbidden();
        $this->send('cr', 'POST', 'courses', ['code' => 'CSE-1', 'title' => 'Course', 'department' => 'CSE', 'semesterLabel' => 'S1'])->assertForbidden();
        $this->send('cr', 'GET', 'users')->assertForbidden();

        $this->send('cr', 'DELETE', 'files', ['id' => $byTeacher])->assertOk();
        $this->send('cr', 'DELETE', 'folders', ['id' => $child])->assertOk();

        // Taken back: only adding notes and editing their own is left.
        $access('admin', false)->assertForbidden();
        $access('top', false)->assertOk()->assertJsonPath('data.fullAccess', false);
        $this->send('cr', 'POST', 'folders', [...$new, 'name' => 'Late'])->assertForbidden();
        $this->send('cr', 'PATCH', 'folders', ['id' => $id, 'name' => 'X'])->assertForbidden();
        $this->send('cr', 'DELETE', 'folders', ['id' => $id])->assertForbidden();
        $own = $this->upload('cr', $this->sem1)->assertCreated()->json('data.id');
        $this->send('cr', 'PATCH', 'files', ['id' => $own, 'title' => 'Mine'])->assertOk()->assertJsonPath('data.canDelete', false);
        $this->send('cr', 'DELETE', 'files', ['id' => $own])->assertForbidden();
    }

    public function test_full_access_is_for_crs_and_ends_with_their_role_or_semester(): void
    {
        $set = fn (string $as, string $id, array $fields) => $this->send($as, 'PATCH', 'users', ['id' => $id, ...$fields]);

        $set('top', 'teacher', ['fullAccess' => true])->assertStatus(400);
        $set('top', 'cr', ['fullAccess' => 'yes'])->assertStatus(400);
        foreach ([['semester' => 2], ['role' => 'student']] as $change) {
            $set('top', 'cr', ['role' => 'cr', 'semester' => 1, 'fullAccess' => true])->assertOk();
            $set('admin', 'cr', ['role' => 'cr', 'semester' => 1])->assertOk()->assertJsonPath('data.fullAccess', true);
            $set('admin', 'cr', $change)->assertOk();
            $set('admin', 'cr', ['role' => 'cr', 'semester' => 1])->assertOk()->assertJsonPath('data.fullAccess', false);
        }
    }

    public function test_signing_in_saves_the_person_as_a_student(): void
    {
        $this->postJson('/api/me')->assertStatus(401);
        $this->send('new', 'POST', 'me', ['role' => 'admin'])->assertOk()
            ->assertJsonPath('data.role', 'student')->assertJsonPath('data.semester', null)->assertJsonPath('data.email', 'new@example.com');
        $this->send('new', 'POST', 'me', ['semester' => 3])->assertOk()->assertJsonPath('data.semester', 3);
        $this->send('new', 'POST', 'me', ['x' => 1])->assertJsonPath('data.semester', 3);
        $this->send('new', 'POST', 'me', ['semester' => 9])->assertStatus(400);
        $this->send('new', 'POST', 'me', ['semester' => 4])->assertForbidden();
        $this->send('admin', 'PATCH', 'users', ['id' => 'new', 'semester' => 4])->assertOk();
        $this->send('cr', 'POST', 'me', ['semester' => 2])->assertForbidden();
        $this->assertSame(1, Member::find('cr')->semester);
    }

    public function test_a_name_changed_on_the_profile_is_kept_and_used(): void
    {
        $this->send('top', 'POST', 'me', ['x' => 1])->assertJsonPath('data.name', 'top');
        $this->send('top', 'POST', 'me', ['name' => '  Site Admin '])->assertOk()->assertJsonPath('data.name', 'Site Admin');
        $this->send('top', 'POST', 'me', ['x' => 1])->assertJsonPath('data.name', 'Site Admin'); // signing in again
        foreach (['', '  ', null, str_repeat('x', 121)] as $name) {
            $this->send('top', 'POST', 'me', ['name' => $name])->assertStatus(400);
        }

        $id = $this->upload('top', $this->sem1)->assertJsonPath('data.uploadedBy', 'Site Admin')->json('data.id');
        $this->send('top', 'PATCH', 'files', ['id' => $id, 'title' => 'New']);
        $this->send('top', 'GET', "files/history?fileId={$id}")->assertJsonPath('data.0.editorName', 'Site Admin');
    }

    public function test_an_allowed_cr_changes_only_the_semester_of_students(): void
    {
        $set = fn (string $as, string $id, array $fields) => $this->send($as, 'PATCH', 'users', ['id' => $id, ...$fields]);
        $this->send('top', 'POST', 'me', ['x' => 1]); // saved as a student, but listed in .env
        $this->send('student', 'POST', 'me', ['x' => 1]);

        $set('cr', 'student', ['semester' => 2])->assertForbidden();
        $set('cr', 'cr', ['managesStudents' => true])->assertForbidden();
        $set('admin', 'teacher', ['managesStudents' => true])->assertStatus(400);
        $set('admin', 'cr', ['managesStudents' => 1])->assertStatus(400);
        $set('admin', 'cr', ['managesStudents' => true])->assertOk()
            ->assertJsonPath('data.managesStudents', true)->assertJsonPath('data.fullAccess', false);

        // Only students are listed, whatever is asked for.
        foreach (['', '?role=admin', '?role=cr', '?search=t'] as $query) {
            $this->assertSame(['student'], collect($this->send('cr', 'GET', "users{$query}")->assertOk()->json('data'))->pluck('id')->all(), $query);
        }

        $set('cr', 'student', ['semester' => 2])->assertOk()->assertJsonPath('data.semester', 2);
        $this->send('student', 'GET', "folders?parentId={$this->sem2->id}")->assertJsonPath('locked', null);
        foreach ([null, 0, 9, '3'] as $semester) {
            $set('cr', 'student', ['semester' => $semester])->assertStatus(400);
        }
        $set('cr', 'student', [])->assertStatus(400);
        foreach ([['role' => 'cr'], ['fullAccess' => true], ['managesStudents' => true]] as $extra) {
            $set('cr', 'student', ['semester' => 1, ...$extra])->assertForbidden();
        }
        foreach (['cr', 'cr2', 'teacher', 'admin', 'top'] as $id) {
            $set('cr', $id, ['semester' => 1])->assertForbidden();
        }
        $this->assertSame([2, 'student'], [Member::find('student')->semester, Member::find('student')->role]);
        $this->send('cr', 'POST', 'folders', [...self::PLACE, 'name' => 'New', 'courseCode' => 'CSE-1'])->assertForbidden();

        // Taking it back works at once, and so does losing the role.
        $set('admin', 'cr', ['managesStudents' => false])->assertOk();
        $set('cr', 'student', ['semester' => 1])->assertForbidden();
        $this->send('cr', 'GET', 'users')->assertForbidden();
        $set('admin', 'cr', ['managesStudents' => true])->assertOk();
        $set('admin', 'cr', ['semester' => 2])->assertJsonPath('data.managesStudents', true);
        $set('admin', 'cr', ['role' => 'student'])->assertOk();
        $set('admin', 'cr', ['role' => 'cr', 'semester' => 1])->assertJsonPath('data.managesStudents', false);
    }

    public function test_people_fill_in_their_own_profile(): void
    {
        $this->get('/notes/profile')->assertOk()->assertSee('Profile · NoteKhata', false);
        $this->send('student', 'POST', 'me', ['department' => 'EEE', 'session' => '2021-22', 'role' => 'admin'])->assertOk()
            ->assertJsonPath('data.department', 'EEE')->assertJsonPath('data.session', '2021-22')->assertJsonPath('data.role', 'student');
        $this->send('student', 'POST', 'me', ['x' => 1])->assertJsonPath('data.session', '2021-22');
        $this->send('student', 'POST', 'me', ['session' => '1999-00'])->assertStatus(400);
        foreach (['2021', '2021-23', '2021-2022', '2090-91', 2021, ''] as $session) {
            $this->send('student', 'POST', 'me', ['session' => $session])->assertStatus(400);
        }
        $this->send('student', 'POST', 'me', ['department' => 'Law'])->assertStatus(400);
        $this->send('student', 'POST', 'me', ['session' => null])->assertOk()->assertJsonPath('data.session', null)->assertJsonPath('data.department', 'EEE');
        $this->assertNull(Member::find('cr')->department);
    }

    public function test_admins_assign_roles(): void
    {
        $this->send('top', 'POST', 'me', ['x' => 1])->assertJsonPath('data.isTopAdmin', true);
        $this->assertSame('student', Member::find('top')->role); // so leaving .env ends it
        $set = fn (string $as, string $id, array $fields) => $this->send($as, 'PATCH', 'users', ['id' => $id, ...$fields]);

        $set('admin', 'student', ['role' => 'cr', 'semester' => null])->assertStatus(400);
        $set('admin', 'student', ['role' => 'cr', 'semester' => 2])->assertOk()->assertJsonPath('data.semester', 2);
        $set('admin', 'student', ['role' => 'teacher'])->assertOk()->assertJsonPath('data.semester', null);
        $set('admin', 'student', ['role' => 'boss'])->assertStatus(400);
        $set('admin', 'missing', ['role' => 'cr'])->assertNotFound();

        $set('admin', 'student', ['role' => 'admin'])->assertForbidden();
        $set('admin', 'admin', ['role' => 'student'])->assertForbidden();
        $set('admin', 'top', ['role' => 'student'])->assertForbidden();
        $set('top', 'top', ['role' => 'student'])->assertForbidden();
        $set('top', 'student', ['role' => 'admin'])->assertOk();
        $set('admin', 'student', ['role' => 'student'])->assertForbidden();
        $set('top', 'admin', ['role' => 'student'])->assertOk();
        $this->send('admin', 'GET', 'users')->assertForbidden();
    }

    public function test_the_user_list_can_be_searched_and_filtered(): void
    {
        $this->send('top', 'POST', 'me', ['x' => 1]);
        $ids = fn (string $query) => collect($this->send('top', 'GET', "users?{$query}")->assertOk()->json('data'))->pluck('id')->sort()->values()->all();

        $this->assertSame(['admin', 'top'], $ids('role=admin'));
        $this->assertSame(['student'], $ids('role=student'));
        $this->assertSame(['cr', 'cr1b', 'cr2'], $ids('role=cr'));
        $this->assertSame(['top'], $ids('search=TOP@'));
        $this->assertCount(8, $ids(''));
    }
}
