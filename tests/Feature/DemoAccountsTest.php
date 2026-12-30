<?php

namespace Tests\Feature;

use App\Models\Course;
use App\Models\Folder;
use App\Models\Semester;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DemoAccountsTest extends TestCase
{
    use RefreshDatabase;

    private const PLACE = ['department' => 'CSE', 'year' => '2nd Year', 'color' => 'blue'];

    protected function setUp(): void
    {
        parent::setUp();
        config(['fec.dev_auth' => true, 'fec.supabase_url' => 'https://project.supabase.co', 'fec.supabase_key' => null, 'fec.admin_emails' => '', 'fec.admin_uids' => '']);
    }

    /** Signs in with the password, as the form does, and returns the request headers. */
    private function signIn(string $uid): array
    {
        $account = collect(config('demo.accounts'))->firstWhere('uid', $uid);
        $token = $this->postJson('/api/demo-sign-in', ['email' => $account['email'], 'password' => $account['password']])
            ->assertOk()->assertJsonPath('data.displayName', $account['name'])->json('data.token');

        return ['Authorization' => "Bearer {$token}"];
    }

    public function test_each_role_gets_its_own_permissions(): void
    {
        $new = [...self::PLACE, 'courseCode' => 'CSE-1101', 'name' => 'Mine'];
        Semester::create(['label' => 'S1', 'year' => '1st Year', 'sem_number' => 1]);
        Course::create(['code' => 'CSE-1101', 'title' => 'Intro', 'department' => 'CSE', 'semester_label' => 'S1']);

        // Guest: cannot add anything.
        $this->getJson('/api/folders')->assertOk();
        $this->postJson('/api/folders', $new)->assertStatus(401);

        // Admin: manages everything.
        $admin = $this->signIn('demo-admin');
        $folder = $this->postJson('/api/folders', $new, $admin)->assertCreated()->json('data.id');
        $this->deleteJson('/api/semesters', ['id' => 'x'], $admin)->assertNotFound();

        // CR and teacher: add notes. Student: only reads.
        $note = [...self::PLACE, 'title' => 'N', 'subject' => 'Mine', 'type' => 'Notes', 'driveId' => 'd', 'folderId' => $folder];
        foreach (['demo-cr' => 201, 'demo-teacher' => 201, 'demo-student-1' => 403] as $uid => $status) {
            $headers = $this->signIn($uid);
            $this->postJson('/api/files', $note, $headers)->assertStatus($status);
            $this->postJson('/api/folders', [...$new, 'name' => 'Other'], $headers)->assertForbidden();
        }
        $this->postJson('/api/me', ['x' => 1], $this->signIn('demo-admin'))->assertJsonPath('data.isTopAdmin', true);
    }

    public function test_wrong_passwords_are_rejected(): void
    {
        $this->postJson('/api/demo-sign-in', ['email' => 'demo.admin@gmail.com', 'password' => 'wrong'])->assertStatus(401);
        $this->postJson('/api/demo-sign-in', ['email' => ['x'], 'password' => null])->assertStatus(401);
    }

    public function test_demo_accounts_are_off_unless_local_and_without_supabase(): void
    {
        $account = config('demo.accounts.0');
        $admin = $this->signIn('demo-admin');
        $shared = Folder::create([...self::PLACE, 'name' => 'Shared', 'owner_id' => null]);
        $this->get('/notes')->assertSee('demo-sign-in', false);

        $assertOff = function (int $status) use ($account, $admin, $shared) {
            $this->postJson('/api/demo-sign-in', $account)->assertNotFound();
            $this->get('/notes')->assertDontSee('demo-sign-in', false);
            $this->patchJson('/api/folders', ['id' => $shared->id, 'name' => 'Taken'], $admin)->assertStatus($status);
        };

        config(['fec.supabase_key' => 'key']);
        $assertOff(403); // still a dev token, but no longer an admin

        config(['fec.supabase_key' => null, 'fec.dev_auth' => false]);
        $assertOff(401);

        config(['fec.dev_auth' => true]);
        $this->app['env'] = 'production';
        $assertOff(401);
    }
}
