<?php

namespace Tests\Feature;

use App\Models\Course;
use App\Models\DocFile;
use App\Models\Folder;
use App\Models\Member;
use App\Models\Report;
use App\Models\Semester;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

class ReportsTest extends TestCase
{
    use RefreshDatabase;

    private const PLACE = ['department' => 'CSE', 'year' => '1st Year', 'color' => 'blue'];

    /** @var array<int|string, Folder> by semester; `none` belongs to no course */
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
        $this->folders['none'] = Folder::create([...self::PLACE, 'name' => 'None']);

        // Semester 3 has no CR.
        foreach (['cr' => ['cr', 1], 'cr1b' => ['cr', 1], 'cr2' => ['cr', 2], 'teacher' => ['teacher', null], 'teacher2' => ['teacher', null], 'admin' => ['admin', null], 'student' => ['student', 1], 'senior' => ['student', 3]] as $id => [$role, $semester]) {
            Member::create(['id' => $id, 'name' => ucfirst($id), 'role' => $role, 'semester' => $semester]);
        }
    }

    private function send(string $as, string $method, string $path, array $body = []): TestResponse
    {
        return $this->json($method, "/api/{$path}", $body, ['Authorization' => "Bearer dev:{$as}:{$as}@example.com"]);
    }

    private function note(int|string $folder = 1, string $owner = 'cr'): DocFile
    {
        return DocFile::create([
            ...self::PLACE, 'title' => 'Note', 'subject' => 'X', 'type' => 'Notes', 'drive_id' => 'd', 'uploaded_by' => $owner,
            'upload_date' => '2026-01-01', 'folder_id' => $this->folders[$folder]->id, 'owner_id' => $owner,
        ]);
    }

    private function report(string $as, DocFile $note, array $fields = []): TestResponse
    {
        return $this->send($as, 'POST', 'reports', ['fileId' => $note->id, 'reason' => 'wrong-file', ...$fields]);
    }

    private function handle(string $as, string $id, string $action, ?string $message = null): TestResponse
    {
        return $this->send($as, 'PATCH', 'reports', ['id' => $id, 'action' => $action, 'message' => $message]);
    }

    /** @return list<string> */
    private function inbox(string $as, string $state = ''): array
    {
        return $this->send($as, 'GET', "reports?box=inbox&state={$state}")->assertOk()->json('data.*.id');
    }

    public function test_a_report_reaches_the_crs_of_the_semester_and_teachers_only(): void
    {
        $id = $this->report('student', $this->note(), ['message' => "Line one\r\nLine two"])
            ->assertCreated()
            ->assertJsonPath('data.status', 'open')
            ->assertJsonPath('data.message', "Line one\nLine two")
            ->json('data.id');

        foreach (['cr' => [$id], 'cr1b' => [$id], 'teacher' => [$id], 'cr2' => [], 'admin' => [], 'top' => [], 'student' => [], 'senior' => []] as $who => $expected) {
            $this->assertSame($expected, $this->inbox($who), $who);
            $this->assertSame($expected, $this->inbox($who, 'waiting'), $who);
        }
        foreach (['cr2', 'admin', 'top', 'student', 'senior'] as $who) {
            $this->handle($who, $id, 'resolve')->assertNotFound();
        }

        $this->send('student', 'GET', 'reports?box=mine')->assertJsonPath('data.0.id', $id)->assertJsonPath('data.0.actions', []);
        $this->send('senior', 'GET', 'reports?box=mine')->assertJsonCount(0, 'data');
        $this->getJson('/api/reports?box=mine')->assertUnauthorized();
        $this->postJson('/api/reports', [])->assertUnauthorized();
    }

    public function test_who_can_report_which_notes(): void
    {
        $this->report('student', $this->note(2))->assertNotFound(); // an upcoming semester
        $this->report('student', $this->note('none'))->assertNotFound();
        $this->report('cr', $this->note(1, 'cr'))->assertForbidden(); // their own
        $this->report('admin', $this->note())->assertForbidden();
        $this->report('nobody', $this->note())->assertNotFound(); // has no semester yet
        $this->report('cr1b', $this->note())->assertCreated();
        $this->report('teacher', $this->note())->assertCreated();
        // An older note goes to the CR of its semester, not of the reporter's.
        $this->report('senior', $this->note(2))->assertCreated()->assertJsonPath('data.semester', 2);

        $this->send('student', 'GET', 'files?folderId='.$this->folders[1]->id)->assertJsonPath('data.0.canReport', true);
        $this->send('admin', 'GET', 'files?folderId='.$this->folders[1]->id)->assertJsonPath('data.0.canReport', false);
        $this->send('cr', 'GET', 'files?folderId='.$this->folders[1]->id)->assertJsonPath('data.0.canReport', false);
    }

    public function test_input_is_checked(): void
    {
        $note = $this->note();
        $this->report('student', $note, ['reason' => 'nonsense'])->assertStatus(400);
        $this->report('student', $note, ['reason' => 'other'])->assertStatus(400);
        $this->report('student', $note, ['reason' => 'uploader', 'message' => "  \n "])->assertStatus(400);
        $this->report('student', $note, ['message' => str_repeat('a', 1001)])->assertStatus(400);
        $this->report('student', $note, ['message' => ['x']])->assertStatus(400);
        $this->report('student', $note, ['message' => "a\0b"])->assertStatus(400);
        $this->send('student', 'GET', 'reports')->assertStatus(400);

        $id = $this->report('student', $note)->json('data.id');
        $this->handle('cr1b', $id, 'reject')->assertStatus(400);
        $this->handle('cr1b', $id, 'delete')->assertStatus(400);
        $this->handle('cr1b', 'missing', 'resolve')->assertNotFound();
    }

    public function test_reports_are_limited(): void
    {
        $note = $this->note();
        $id = $this->report('student', $note)->json('data.id');
        $this->report('student', $note)->assertConflict();
        $this->handle('cr1b', $id, 'resolve')->assertOk();
        $this->report('student', $note)->assertCreated(); // it came back

        foreach (range(3, 5) as $ignored) {
            $this->report('student', $this->note())->assertCreated();
        }
        $this->report('student', $this->note())->assertStatus(429);
        $this->report('cr1b', $this->note())->assertCreated();
        $this->travel(25)->hours();
        $this->report('student', $this->note())->assertCreated();
    }

    public function test_resolving_and_rejecting_close_the_report(): void
    {
        foreach (['cr1b', 'teacher'] as $who) {
            foreach (['resolve' => 'resolved', 'reject' => 'rejected'] as $action => $status) {
                $id = $this->report('student', $this->note())->json('data.id');
                $this->handle($who, $id, $action, 'Because')->assertOk()->assertJsonPath('data.status', $status)->assertJsonPath('data.actions', []);
                $this->handle($who, $id, $action, 'Because')->assertConflict();

                $this->assertNotContains($id, $this->inbox($who, 'waiting'));
                $this->assertContains($id, $this->inbox($who, 'handled'));
                $this->assertNotContains($id, $this->inbox('top'));
                $this->send('student', 'GET', 'reports?box=mine')
                    ->assertJsonFragment(['action' => $status, 'message' => 'Because', 'actorName' => ucfirst($who), 'actorRole' => $who === 'teacher' ? 'teacher' : 'cr']);
            }
            $this->travel(25)->hours();
        }
    }

    public function test_a_forwarded_report_is_closed_by_an_admin_with_its_history(): void
    {
        $id = $this->report('student', $this->note())->json('data.id');
        $this->handle('cr', $id, 'forward', 'Checked, it is wrong')->assertOk()->assertJsonPath('data.forwardedAs', 'forwarded');

        $this->assertSame([], $this->inbox('cr', 'waiting'));
        $this->assertSame([$id], $this->inbox('cr', 'handled'));
        $this->handle('cr', $id, 'resolve')->assertConflict();
        $this->handle('teacher', $id, 'forward')->assertConflict();
        foreach (['admin', 'top', 'teacher'] as $who) {
            $this->assertSame([$id], $this->inbox($who, 'waiting'), $who);
        }

        $this->travel(4)->days(); // the deadline is for CRs, so nothing changes now
        $this->handle('admin', $id, 'resolve')->assertOk();
        $this->assertSame(['sent', 'forwarded', 'resolved'], $this->send('top', 'GET', 'reports?box=inbox')->json('data.0.events.*.action'));
        $this->assertSame([], $this->inbox('admin', 'waiting'));
    }

    public function test_nobody_closes_a_report_about_their_own_note(): void
    {
        $id = $this->report('student', $this->note(1, 'cr'), ['reason' => 'uploader', 'message' => 'Spam'])->json('data.id');
        $this->send('cr', 'GET', 'reports?box=inbox')
            ->assertJsonPath('data.0.actions', ['forward'])
            ->assertJsonPath('data.0.reporterName', null)
            ->assertJsonPath('data.0.events.0.actorName', null)
            ->assertJsonMissing(['Student']);
        $this->send('cr1b', 'GET', 'reports?box=inbox')->assertJsonPath('data.0.reporterName', 'Student');
        $this->handle('cr', $id, 'resolve')->assertForbidden();
        $this->handle('cr', $id, 'reject', 'No')->assertForbidden();
        $this->handle('cr', $id, 'forward')->assertOk();

        foreach (['teacher', 'admin'] as $who) {
            $id = $this->report('senior', $this->note(1, $who))->json('data.id');
            $this->handle('cr', $id, 'forward')->assertOk();
            $this->handle($who, $id, 'resolve')->assertForbidden();
            $this->assertNotContains($id, $this->inbox($who, 'waiting'));
            $this->handle('top', $id, 'resolve')->assertOk();
        }
    }

    public function test_an_unanswered_report_goes_to_the_top_admin_after_three_days(): void
    {
        $id = $this->report('student', $this->note())->json('data.id');
        $isLate = fn () => $this->send('cr', 'GET', 'reports?box=inbox')->json('data.0.isLate');

        $this->travel(47)->hours();
        $this->assertFalse($isLate());
        $this->travel(2)->hours();
        $this->assertTrue($isLate());
        $this->assertSame([], $this->inbox('top'));

        $this->travel(24)->hours();
        $this->assertSame([$id], $this->inbox('top', 'waiting'));
        $this->assertSame([], $this->inbox('admin')); // only the top admin
        $this->handle('admin', $id, 'resolve')->assertNotFound();
        $this->handle('cr', $id, 'resolve')->assertConflict(); // too late
        $this->send('student', 'GET', 'reports?box=mine')->assertJsonPath('data.0.forwardedAs', 'unanswered');
        $this->handle('top', $id, 'reject', 'It is fine')->assertOk();
        $this->assertSame(['sent', 'unanswered', 'rejected'], Report::find($id)->events->pluck('action')->all());
    }

    public function test_the_deadline_holds_when_a_cr_is_the_first_to_come_back(): void
    {
        $id = $this->report('student', $this->note())->json('data.id');
        $this->travel(73)->hours();
        $this->handle('cr1b', $id, 'resolve')->assertConflict();
        $this->assertSame('unanswered', Report::find($id)->forwarded_as);
    }

    public function test_without_a_cr_it_goes_straight_to_the_top_admin(): void
    {
        $third = $this->report('senior', $this->note(3))->assertJsonPath('data.forwardedAs', 'no-cr')->json('data.id');
        $loose = $this->report('teacher', $this->note('none'))->assertJsonPath('data.forwardedAs', 'no-cr')->json('data.id');
        $this->assertEqualsCanonicalizing([$third, $loose], $this->inbox('top', 'waiting'));
        $this->assertSame([], $this->inbox('admin'));
        $this->assertContains($third, $this->inbox('teacher'));
    }

    public function test_a_report_outlives_its_note_and_follows_the_role(): void
    {
        $note = $this->note();
        $id = $this->report('student', $note)->json('data.id');
        $this->send('top', 'DELETE', 'files', ['id' => $note->id])->assertOk();
        $this->send('cr', 'GET', 'reports?box=inbox')->assertJsonPath('data.0.note', null)->assertJsonPath('data.0.noteTitle', 'Note');

        Member::find('cr')->update(['role' => 'student']);
        $this->assertSame([], $this->inbox('cr'));
        $this->handle('cr', $id, 'resolve')->assertNotFound();
        $this->handle('cr1b', $id, 'resolve')->assertOk();
    }
}
