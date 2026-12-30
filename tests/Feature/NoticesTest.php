<?php

namespace Tests\Feature;

use App\Models\Course;
use App\Models\Folder;
use App\Models\Member;
use App\Models\Notice;
use App\Models\Semester;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class NoticesTest extends TestCase
{
    use RefreshDatabase;

    private const PLACE = ['department' => 'CSE', 'year' => '1st Year', 'color' => 'blue'];

    /** @var array<int, Folder> by semester */
    private array $folders;

    protected function setUp(): void
    {
        parent::setUp();
        $this->freezeTime();
        config(['fec.dev_auth' => true, 'fec.admin_emails' => 'top@example.com', 'fec.admin_uids' => '']);

        foreach ([1, 2, 3] as $number) {
            Semester::create(['label' => "S{$number}", 'year' => '1st Year', 'sem_number' => $number]);
            Course::create(['code' => "CSE-{$number}", 'title' => 'Course', 'department' => 'CSE', 'semester_label' => "S{$number}"]);
            $this->folders[$number] = Folder::create([...self::PLACE, 'name' => "F{$number}", 'course_code' => "CSE-{$number}"]);
        }
        // Semester 3 has no CR. The top admin is saved as a student of semester 1, as people are at first sign-in.
        foreach (['cr' => ['cr', 1], 'cr1b' => ['cr', 1], 'cr2' => ['cr', 2], 'teacher' => ['teacher', null], 'teacher2' => ['teacher', null], 'admin' => ['admin', null], 'top' => ['student', 1], 's1' => ['student', 1], 's1b' => ['student', 1], 's2' => ['student', 2], 's3' => ['student', 3]] as $id => [$role, $semester]) {
            Member::create(['id' => $id, 'name' => ucfirst($id), 'email' => "{$id}@example.com", 'email_verified' => true, 'role' => $role, 'semester' => $semester]);
        }
    }

    private function send(string $as, string $method, string $path, array $body = []): TestResponse
    {
        return $this->json($method, "/api/{$path}", $body, ['Authorization' => "Bearer dev:{$as}:{$as}@example.com"]);
    }

    private function upload(string $as, int $semester = 1): string
    {
        return $this->send($as, 'POST', 'files', [
            ...self::PLACE, 'title' => 'Trees', 'subject' => 'X', 'type' => 'Notes', 'driveId' => 'd', 'folderId' => $this->folders[$semester]->id,
        ])->assertCreated()->json('data.id');
    }

    private function report(string $as, string $fileId): string
    {
        return $this->send($as, 'POST', 'reports', ['fileId' => $fileId, 'reason' => 'wrong-file'])->assertCreated()->json('data.id');
    }

    private function handle(string $as, string $id, string $action): void
    {
        $this->send($as, 'PATCH', 'reports', ['id' => $id, 'action' => $action, 'message' => 'Because'])->assertOk();
    }

    /** Checks everything that was sent since the last call: type => people. */
    private function assertSent(array $expected): void
    {
        $sent = Notice::orderBy('member_id')->get()->groupBy('type')->map(fn ($notices) => $notices->pluck('member_id')->all())->all();
        ksort($sent);
        ksort($expected);
        $this->assertSame($expected, $sent);
        Notice::query()->delete();
    }

    public function test_students_of_the_semester_hear_about_new_notes(): void
    {
        $id = $this->upload('cr');
        $this->send('s1', 'GET', 'notices')->assertOk()
            ->assertJsonPath('unread', 1)
            ->assertJsonPath('data.0.title', 'New note')
            ->assertJsonPath('data.0.text', 'Trees, by Cr')
            ->assertJsonPath('data.0.href', '/notes/files/'.$this->folders[1]->id);
        $this->assertSent(['note-added' => ['s1', 's1b']]);

        $this->upload('teacher', 2);
        $this->assertSent(['note-added' => ['s2']]);
        $this->upload('admin');
        $this->assertSent([]);

        // Edits are not announced, except to the CR whose note a teacher changed.
        $edit = fn (string $as, string $title) => $this->send($as, 'PATCH', 'files', ['id' => $id, 'title' => $title])->assertOk();
        $edit('cr', 'One');
        $edit('admin', 'Two');
        $this->assertSent([]);
        $edit('teacher', 'Two'); // nothing changed
        $this->assertSent([]);
        $edit('teacher', 'Three');
        $this->assertSent(['note-edited' => ['cr']]);
    }

    public function test_a_course_of_two_semesters_reaches_both(): void
    {
        Course::create(['code' => 'CSE-1', 'title' => 'Course', 'department' => 'CSE', 'semester_label' => 'S3']);
        $this->upload('teacher');
        $this->assertSent(['note-added' => ['s1', 's1b', 's3']]);
    }

    public function test_many_students_can_be_told_at_once(): void
    {
        foreach (range(1, 250) as $number) {
            Member::create(['id' => "many{$number}", 'role' => 'student', 'semester' => 3]);
        }
        $this->upload('teacher', 3);
        $this->assertSame(251, Notice::distinct()->count('member_id'));
    }

    public function test_who_hears_about_a_report(): void
    {
        $crs = $this->upload('cr');
        $teachers = $this->upload('teacher');
        Notice::query()->delete();

        $id = $this->report('s1', $crs);
        $this->assertSent(['report-new' => ['cr1b'], 'report-own' => ['cr']]);
        $this->handle('cr1b', $id, 'forward');
        $this->assertSent(['report-forwarded' => ['admin', 'top'], 'mine-forwarded' => ['s1']]);
        $this->handle('admin', $id, 'resolve');
        $this->assertSent(['mine-resolved' => ['s1']]);

        $id = $this->report('s1', $teachers);
        $this->assertSent(['report-new' => ['cr', 'cr1b'], 'report-own' => ['teacher']]);
        $this->handle('cr', $id, 'reject');
        $this->assertSent(['mine-rejected' => ['s1']]);

        // Nobody is told about what they did themselves.
        $id = $this->report('cr1b', $crs);
        $this->assertSent(['report-own' => ['cr']]);
        $this->handle('cr1b', $id, 'resolve');
        $this->assertSent([]);
    }

    public function test_a_notice_does_not_name_the_reporter(): void
    {
        $id = $this->upload('cr');
        $this->report('s1', $id);
        $this->assertStringNotContainsString('S1', $this->send('cr', 'GET', 'notices')->assertJsonPath('data.0.title', 'Your note was reported')->getContent());
    }

    public function test_a_semester_without_a_cr(): void
    {
        $id = $this->upload('teacher', 3);
        Notice::query()->delete();
        $this->report('s3', $id);
        $this->assertSent(['report-no-cr' => ['top'], 'report-own' => ['teacher']]);
    }

    public function test_the_scheduler_reminds_once_and_then_passes_the_report_on(): void
    {
        $this->report('s1', $this->upload('teacher'));
        Notice::query()->delete();
        $tick = fn () => $this->artisan('schedule:run')->assertSuccessful();

        $this->travelTo(now()->addHours(47)->startOfHour());
        $tick();
        $this->assertSent([]);
        $this->travel(2)->hours();
        $tick();
        $tick();
        $this->assertSent(['report-late' => ['cr', 'cr1b']]);
        $this->travel(24)->hours();
        $tick();
        $tick();
        $this->assertSent(['report-unanswered' => ['top'], 'mine-unanswered' => ['s1']]);
    }

    public function test_deadlines_hold_without_a_scheduler(): void
    {
        $this->report('s1', $this->upload('teacher'));
        Notice::query()->delete();
        $this->travel(49)->hours();
        $this->send('s2', 'GET', 'notices')->assertOk();
        $this->assertSent(['report-late' => ['cr', 'cr1b']]);

        // Nobody came by between the second and the third day: no late reminder.
        $this->report('s1b', $this->upload('teacher'));
        Notice::query()->delete();
        $this->travel(80)->hours();
        $this->send('s2', 'GET', 'notices')->assertOk();
        $this->assertSent(['report-unanswered' => ['top', 'top'], 'mine-unanswered' => ['s1', 's1b']]);
    }

    public function test_people_read_only_their_own(): void
    {
        $this->upload('cr');
        $this->upload('cr');
        [$first] = $this->send('s1', 'GET', 'notices')->assertJsonPath('unread', 2)->json('data.*.id');

        $this->send('s1b', 'PATCH', 'notices', ['id' => $first])->assertNotFound();
        $this->send('s1', 'PATCH', 'notices', ['id' => $first])->assertOk()->assertJsonPath('unread', 1);
        $this->send('s1', 'PATCH', 'notices', ['id' => $first])->assertOk()->assertJsonPath('unread', 1);
        $this->send('s1', 'PATCH', 'notices', [])->assertStatus(400);
        $this->send('s1', 'PATCH', 'notices', ['all' => true])->assertJsonPath('unread', 0);
        $this->send('s1b', 'GET', 'notices')->assertJsonPath('unread', 2)->assertJsonPath('data.0.isRead', false);
        $this->getJson('/api/notices')->assertUnauthorized();
        $this->patchJson('/api/notices', ['all' => true])->assertUnauthorized();
    }

    public function test_a_notice_does_not_link_to_a_note_that_is_gone_or_closed(): void
    {
        $id = $this->upload('cr2', 2);
        Member::find('s2')->update(['semester' => 1]);
        $this->send('s2', 'GET', 'notices')->assertJsonPath('data.0.href', null);
        Member::find('s2')->update(['semester' => 2]);
        $this->send('admin', 'DELETE', 'files', ['id' => $id])->assertOk();
        $this->send('s2', 'GET', 'notices')->assertJsonPath('data.0.href', null)->assertJsonPath('data.0.text', 'Trees, by Cr2');
    }

    public function test_old_notices_are_removed(): void
    {
        $this->upload('cr');
        $this->travel(91)->days();
        $this->upload('cr2', 2);
        $this->artisan('model:prune', ['--model' => [Notice::class]])->assertSuccessful();
        $this->assertSent(['note-added' => ['s2']]);
    }
}
