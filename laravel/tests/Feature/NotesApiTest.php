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

    protected function setUp(): void
    {
        parent::setUp();
        config(['fec.dev_auth' => true, 'fec.admin_emails' => 'admin@example.com']);
        Http::preventStrayRequests();
    }

    private function send(string $method, string $path, array $body = [], ?string $as = 'alice'): TestResponse
    {
        return $this->json($method, "/api/{$path}", $body, $as ? ['Authorization' => "Bearer dev:{$as}:{$as}@example.com"] : []);
    }

    private function folder(array $fields = [], ?string $owner = 'alice'): Folder
    {
        return Folder::create([...self::PLACE, 'name' => 'Folder '.uniqid(), 'owner_id' => $owner, ...$fields]);
    }

    private function note(array $fields = []): array
    {
        return [...self::PLACE, 'title' => 'Note', 'subject' => 'DSA', 'type' => 'Notes', 'driveId' => 'drive-1', ...$fields];
    }

    public function test_reads_are_public_and_hide_the_owner(): void
    {
        $folder = $this->folder();

        $this->send('GET', 'folders?parentId=null', as: null)
            ->assertOk()
            ->assertJsonPath('data.0.id', $folder->id)
            ->assertJsonPath('data.0.canManage', false)
            ->assertJsonMissingPath('data.0.ownerId');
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

        $this->send('POST', 'folders', [...self::PLACE, 'name' => 'X'])->assertStatus(401);
    }

    public function test_firebase_tokens_are_checked_with_google_and_cached(): void
    {
        config(['fec.firebase_api_key' => 'key']);
        Http::fake(['identitytoolkit.googleapis.com/*' => Http::sequence()
            ->push(['users' => [['localId' => 'uid-1', 'email' => 'a@b.c', 'displayName' => 'Ann']]])
            ->push(['error' => 'INVALID_ID_TOKEN'], 400)]);

        $as = fn (string $token, string $name) => $this->postJson('/api/folders', [...self::PLACE, 'name' => $name], ['Authorization' => "Bearer {$token}"]);
        $as('good', 'One')->assertCreated();
        $as('good', 'Two')->assertCreated();
        $as('bad', 'Three')->assertStatus(401);
        $as('bad', 'Four')->assertStatus(401);

        Http::assertSentCount(2);
        $this->assertSame('uid-1', Folder::firstWhere('name', 'One')->owner_id);
    }

    public function test_only_the_owner_or_an_admin_manages_a_folder(): void
    {
        $mine = $this->folder();
        $shared = $this->folder(owner: null);

        $this->send('PATCH', 'folders', ['id' => $mine->id, 'name' => 'Taken'], 'bob')->assertForbidden();
        $this->send('DELETE', 'folders', ['id' => $mine->id], 'bob')->assertForbidden();
        $this->send('POST', 'folders', [...self::PLACE, 'name' => 'In', 'parentId' => $mine->id], 'bob')->assertForbidden();
        $this->send('PATCH', 'folders', ['id' => $shared->id, 'name' => 'Taken'])->assertForbidden();
        $this->send('POST', 'folders', [...self::PLACE, 'name' => 'In', 'parentId' => $shared->id])->assertCreated();
        $this->send('PATCH', 'folders', ['id' => $mine->id, 'name' => 'Renamed'])->assertOk()->assertJsonPath('data.name', 'Renamed');
        $this->send('PATCH', 'folders', ['id' => $shared->id, 'name' => 'By admin'], 'admin')->assertOk();
    }

    public function test_folders_reject_cycles_and_same_names(): void
    {
        $top = $this->folder(['name' => 'Top']);
        $child = $this->folder(['name' => 'Child', 'parent_id' => $top->id]);
        $leaf = $this->folder(['name' => 'Leaf', 'parent_id' => $child->id]);

        $this->send('PATCH', 'folders', ['id' => $top->id, 'parentId' => $leaf->id])->assertStatus(409);
        $this->send('PATCH', 'folders', ['id' => $top->id, 'parentId' => $top->id])->assertStatus(409);
        $this->send('POST', 'folders', [...self::PLACE, 'name' => 'tOP'])->assertStatus(409);
        $this->send('POST', 'folders', [...self::PLACE, 'name' => 'Top', 'parentId' => $top->id])->assertCreated();
        $this->send('PATCH', 'folders', ['id' => $leaf->id, 'parentId' => null])->assertOk()->assertJsonPath('data.parentId', null);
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
            ->assertJsonPath('data.uploadedBy', 'alice')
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
        $this->send('POST', 'courses', $course, 'bob')->assertOk();
        $this->send('POST', 'courses', [...$course, 'creditHours' => 4], 'bob')->assertForbidden();
        $id = Course::sole()->id;
        $this->send('PATCH', 'courses', ['id' => $id, 'code' => 'CSE-2'])->assertForbidden();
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
