<?php

namespace Tests\Feature;

use App\Models\Course;
use App\Models\DocFile;
use App\Models\Folder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Illuminate\Testing\TestResponse;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class NotesApiTest extends TestCase
{
    use RefreshDatabase;

    private const PLACE = ['department' => 'CSE', 'year' => '2nd Year', 'color' => 'blue'];

    private const NEW_FOLDER = [...self::PLACE, 'courseCode' => 'CSE-2101'];

    protected function setUp(): void
    {
        parent::setUp();
        config(['fec.dev_auth' => true, 'fec.admin_emails' => 'admin@example.com,a@b.c']);
        Http::preventStrayRequests();
    }

    private function send(string $method, string $path, array $body = [], ?string $as = 'admin'): TestResponse
    {
        return $this->json($method, "/api/{$path}", $body, $as ? ['Authorization' => "Bearer dev:{$as}:{$as}@example.com"] : []);
    }

    private function folder(array $fields = [], ?string $owner = 'alice'): Folder
    {
        return Folder::create([...self::PLACE, 'name' => 'Folder '.uniqid(), 'course_code' => 'CSE-2101', 'owner_id' => $owner, ...$fields]);
    }

    private function note(array $fields = []): array
    {
        return [...self::NEW_FOLDER, 'title' => 'Note', 'subject' => 'DSA', 'type' => 'Notes', 'driveId' => 'drive-1', ...$fields];
    }

    public function test_guests_see_courses_but_no_folders_or_notes(): void
    {
        $folder = $this->folder();
        $this->send('POST', 'files', $this->note(['folderId' => $folder->id]))->assertCreated()->assertJsonMissingPath('data.ownerId');
        Course::create(['code' => 'CSE-2101', 'title' => 'DSA', 'department' => 'CSE', 'semester_label' => 'S3']);

        $this->send('GET', 'courses', as: null)->assertOk()->assertJsonCount(1, 'data');
        foreach (['folders', 'folders?search=folder', 'folders?courseCode=CSE-2101', "folders?parentId={$folder->id}"] as $path) {
            $this->send('GET', $path, as: null)->assertOk()->assertJsonCount(0, 'data')->assertJsonPath('locked', 'sign-in')->assertJsonPath('breadcrumbs', []);
        }
        foreach (['files', 'files?search=note', "files?folderId={$folder->id}"] as $path) {
            $this->send('GET', $path, as: null)->assertOk()->assertJsonCount(0, 'data')->assertJsonPath('pagination.total', 0);
        }
    }

    public function test_writes_need_a_signed_in_user(): void
    {
        foreach (['folders', 'files', 'courses', 'semesters'] as $path) {
            foreach (['POST', 'PATCH', 'DELETE'] as $method) {
                $this->send($method, $path, as: null)->assertStatus(401)->assertExactJson(['success' => false, 'error' => 'Unauthorized']);
            }
        }
    }

    public function test_dev_tokens_do_not_work_in_production(): void
    {
        $this->app['env'] = 'production';

        $this->send('POST', 'folders', [...self::NEW_FOLDER, 'name' => 'X'])->assertStatus(401);
    }

    public function test_tokens_are_checked_with_supabase_and_cached(): void
    {
        config(['fec.supabase_url' => 'https://project.supabase.co', 'fec.supabase_key' => 'key']);
        Http::fake(['project.supabase.co/auth/v1/user' => Http::sequence()
            ->push(['id' => 'uid-1', 'email' => 'a@b.c', 'user_metadata' => ['full_name' => 'Ann'], 'email_confirmed_at' => '2026-01-01T00:00:00Z'])
            ->push(['error_code' => 'bad_jwt'], 403)]);

        $as = fn (string $token, string $name) => $this->postJson('/api/folders', [...self::NEW_FOLDER, 'name' => $name], ['Authorization' => "Bearer {$token}"]);
        $as('good', 'One')->assertCreated();
        $as('good', 'Two')->assertCreated();
        $as('bad', 'Three')->assertStatus(401);
        $as('bad', 'Four')->assertStatus(401);

        Http::assertSentCount(2);
        Http::assertSent(fn ($request) => $request->hasHeader('Authorization', 'Bearer good') && $request->hasHeader('apikey', 'key'));
        $this->assertSame('uid-1', Folder::firstWhere('name', 'One')->owner_id);
    }

    public function test_an_admin_email_counts_only_once_it_is_verified(): void
    {
        config(['fec.supabase_url' => 'https://project.supabase.co', 'fec.supabase_key' => 'key']);
        $user = ['id' => 'uid-1', 'email' => 'A@b.c', 'user_metadata' => ['email_verified' => true]];
        Http::fake(['project.supabase.co/auth/v1/user' => Http::sequence()
            ->push([...$user, 'email_confirmed_at' => null])
            ->push($user)
            ->push([...$user, 'email_confirmed_at' => '2026-01-01T00:00:00Z'])]);

        foreach (['impostor' => 403, 'unknown' => 403, 'real' => 201] as $token => $status) {
            $this->postJson('/api/folders', [...self::NEW_FOLDER, 'name' => 'X'], ['Authorization' => "Bearer {$token}"])->assertStatus($status);
        }
    }

    public function test_folders_reject_cycles_and_same_names(): void
    {
        $top = $this->folder(['name' => 'Top']);
        $child = $this->folder(['name' => 'Child', 'parent_id' => $top->id]);
        $leaf = $this->folder(['name' => 'Leaf', 'parent_id' => $child->id]);

        $this->send('PATCH', 'folders', ['id' => $top->id, 'parentId' => $leaf->id])->assertStatus(409);
        $this->send('PATCH', 'folders', ['id' => $top->id, 'parentId' => $top->id])->assertStatus(409);
        $this->send('POST', 'folders', [...self::NEW_FOLDER, 'name' => 'tOP'])->assertStatus(409);
        $this->send('POST', 'folders', [...self::NEW_FOLDER, 'name' => 'Top', 'parentId' => $top->id])->assertCreated();
        $this->send('PATCH', 'folders', ['id' => $leaf->id, 'parentId' => null])->assertOk()->assertJsonPath('data.parentId', null);
    }

    public function test_a_folder_can_belong_to_a_course(): void
    {
        $names = fn (string $query) => array_column($this->send('GET', "folders?{$query}")->json('data'), 'name');
        $in = fn (array $course) => $this->send('POST', 'folders', [...self::PLACE, 'name' => 'Week 1', ...$course]);

        $id = $in(['courseCode' => 'CSE-1101'])->assertCreated()->assertJsonPath('data.courseCode', 'CSE-1101')->json('data.id');
        $in(['courseCode' => 'CSE-1101'])->assertStatus(409);
        $in(['courseCode' => 'CSE-4XXX', 'courseTitle' => 'Option-I'])->assertCreated();
        $in(['courseCode' => 'CSE-4XXX', 'courseTitle' => 'Option-II'])->assertCreated();

        $this->assertSame(['Week 1'], $names('courseCode=cse-1101'));
        $this->assertSame(['Week 1'], $names('courseCode=CSE-4XXX&courseTitle=Option-I'));
        $this->assertSame([], $names('courseCode=CSE-4XXX'));
        $this->assertSame([], $names('courseCode=CSE-1102'));
        $this->assertSame([], $names('parentId=null'));
        $this->assertCount(3, $names('search=week'));

        // A subfolder follows its parent instead of having a course of its own.
        $child = $this->send('POST', 'folders', [...self::NEW_FOLDER, 'name' => 'Sub', 'parentId' => $id, 'courseCode' => 'CSE-1102'])
            ->assertCreated()->assertJsonPath('data.courseCode', null)->json('data.id');
        $this->send('GET', "folders?parentId={$child}")->assertJsonPath('course', ['code' => 'CSE-1101', 'title' => null]);
    }

    public function test_new_folders_and_notes_need_a_course(): void
    {
        $loose = $this->folder(['course_code' => null]);
        $inside = $this->folder(['course_code' => null, 'parent_id' => $this->folder()->id]);
        $folder = fn (array $fields) => $this->send('POST', 'folders', [...self::PLACE, 'name' => 'New', ...$fields]);
        $note = fn (array $fields) => $this->send('POST', 'files', [...$this->note(), 'courseCode' => null, ...$fields]);

        $folder([])->assertStatus(400)->assertJsonPath('error', 'Choose a course for this folder');
        $folder(['parentId' => $loose->id, 'courseCode' => 'CSE-2101'])->assertStatus(400);
        $folder(['parentId' => $inside->id])->assertCreated();

        $note([])->assertStatus(400)->assertJsonPath('error', 'Choose a course for this note');
        $note(['folderId' => $loose->id, 'courseCode' => 'CSE-2101'])->assertStatus(400);
        $note(['folderId' => $inside->id])->assertCreated();
        $this->assertSame(1, DocFile::count());

        $id = $note(['courseCode' => 'CSE-2101'])->assertCreated()->json('data.folderId');
        $this->assertSame('CSE-2101', Folder::find($id)->course_code);
    }

    public function test_moving_a_folder_sets_or_clears_its_course(): void
    {
        $folder = $this->folder(['name' => 'Lab']);
        $other = $this->folder();
        $patch = fn (array $fields, string $as = 'admin') => $this->send('PATCH', 'folders', ['id' => $folder->id, ...$fields], $as);

        $patch(['parentId' => null, 'courseCode' => 'CSE-1101'], 'bob')->assertForbidden();
        $patch(['parentId' => null, 'courseCode' => 'CSE-1101'])->assertOk()->assertJsonPath('data.courseCode', 'CSE-1101');
        $patch(['name' => 'Lab 1'])->assertOk()->assertJsonPath('data.courseCode', 'CSE-1101');
        $patch(['parentId' => $other->id])->assertOk()->assertJsonPath('data.courseCode', null);
        $patch(['parentId' => null, 'courseCode' => 'CSE-1101'])->assertOk();
        $patch(['parentId' => null])->assertOk()->assertJsonPath('data.courseCode', null);
    }

    public function test_deleting_a_folder_removes_everything_inside_it_only(): void
    {
        $top = $this->folder();
        $child = $this->folder(['parent_id' => $top->id]);
        $other = $this->folder();
        $this->send('POST', 'files', $this->note(['folderId' => $child->id]))->assertCreated();
        $this->send('POST', 'files', $this->note(['folderId' => $other->id]))->assertCreated();

        $this->send('DELETE', 'folders', ['id' => $top->id])->assertOk()->assertExactJson(['success' => true]);

        $this->assertSame([$other->id], Folder::pluck('id')->all());
        $this->assertSame([$other->id], DocFile::pluck('folder_id')->all());
    }

    public function test_a_note_keeps_its_drive_id_and_the_real_uploader(): void
    {
        $response = $this->send('POST', 'files', $this->note(['uploadedBy' => 'Prof. Fake']))
            ->assertCreated()
            ->assertJsonPath('data.driveId', 'drive-1')
            ->assertJsonPath('data.uploadedBy', 'admin')
            ->assertJsonPath('data.size', '1.0 MB');

        $folder = Folder::find($response->json('data.folderId'));
        $this->assertSame(['DSA', 1], [$folder->name, $folder->files_count]);
    }

    public function test_moving_and_deleting_notes_keeps_the_folder_counts_right(): void
    {
        [$from, $to] = [$this->folder(), $this->folder()];
        $id = $this->send('POST', 'files', $this->note(['folderId' => $from->id]))->json('data.id');
        $counts = fn () => [$from->fresh()->files_count, $to->fresh()->files_count];

        $this->assertSame([1, 0], $counts());
        $this->send('PATCH', 'files', ['id' => $id, 'folderId' => $to->id])->assertOk();
        $this->assertSame([0, 1], $counts());
        $this->send('PATCH', 'files', ['id' => $id, 'title' => 'X'], 'bob')->assertForbidden();
        $this->send('DELETE', 'files', ['id' => $id])->assertOk();
        $this->assertSame([0, 0], $counts());
    }

    public function test_courses_are_edited_by_admins_only(): void
    {
        $course = ['code' => 'CSE-1', 'title' => 'Intro', 'department' => 'CSE', 'creditHours' => 1.5, 'semesterLabel' => 'S1'];

        $this->send('POST', 'courses', $course)->assertCreated()->assertJsonPath('data.creditHours', 1.5);
        $this->send('POST', 'courses', $course)->assertOk();
        $this->send('POST', 'courses', [...$course, 'code' => 'CSE-9'], 'bob')->assertForbidden();
        $this->send('POST', 'semesters', ['label' => 'S1', 'year' => '1st Year', 'semNumber' => 1], 'bob')->assertForbidden();
        $id = Course::sole()->id;
        $this->send('PATCH', 'courses', ['id' => $id, 'code' => 'CSE-2'], 'bob')->assertForbidden();
        $this->send('PATCH', 'courses', ['id' => $id, 'code' => 'CSE-2'], 'admin')->assertOk()->assertJsonPath('data.id', $id);
        $this->send('DELETE', 'courses', ['id' => $id], 'admin')->assertOk();
        $this->send('DELETE', 'courses', ['id' => $id], 'admin')->assertNotFound();
    }

    public function test_search_treats_wildcards_literally(): void
    {
        $this->folder(['name' => '100% Done_Deal!']);
        $this->folder(['name' => 'Other']);

        foreach (['%' => 1, '_' => 1, '!' => 1, 'dONE' => 1, 'e' => 2, '(' => 0] as $term => $total) {
            $this->send('GET', 'folders?search='.urlencode($term))->assertOk()->assertJsonPath('pagination.total', $total);
        }
    }

    public function test_too_many_writes_are_throttled(): void
    {
        for ($i = 0; $i < 60; $i++) {
            $this->send('DELETE', 'files', ['id' => 'none'])->assertNotFound();
        }

        $this->send('DELETE', 'files', ['id' => 'none'])->assertStatus(429)->assertHeader('Retry-After');
    }

    #[DataProvider('oldLinks')]
    public function test_old_links_redirect(string $from, string $to): void
    {
        $this->get($from)->assertStatus(307)->assertRedirect($to);
    }

    public static function oldLinks(): array
    {
        return [
            ['/notes?folder=f-dsa', '/notes/files/f-dsa'],
            ['/notes?folder=f-dsa&sem=3', '/notes/files/f-dsa?sem=3'],
            ['/notes?type=hand_note', '/notes/files?type=Hand+Note'],
        ];
    }
}
