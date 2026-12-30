<?php

namespace Tests\Feature;

use App\Models\Folder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DemoAccountsTest extends TestCase
{
    use RefreshDatabase;

    private const PLACE = ['department' => 'CSE', 'year' => '2nd Year', 'color' => 'blue'];

    protected function setUp(): void
    {
        parent::setUp();
        config(['fec.dev_auth' => true, 'fec.firebase_api_key' => null, 'fec.admin_emails' => '', 'fec.admin_uids' => '']);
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
        [$admin, $one, $two] = [$this->signIn('demo-admin'), $this->signIn('demo-student-1'), $this->signIn('demo-student-2')];
        $shared = Folder::create([...self::PLACE, 'name' => 'Shared', 'owner_id' => null]);

        // Guest: reads only.
        $this->getJson('/api/folders')->assertOk();
        $this->postJson('/api/folders', [...self::PLACE, 'name' => 'Guest'])->assertStatus(401);

        // Student: adds, and manages only their own.
        $mine = $this->postJson('/api/folders', [...self::PLACE, 'name' => 'Mine'], $one)->assertCreated()->json('data.id');
        $this->patchJson('/api/folders', ['id' => $mine, 'name' => 'Renamed'], $one)->assertOk();
        $this->patchJson('/api/folders', ['id' => $mine, 'name' => 'Taken'], $two)->assertForbidden();
        $this->patchJson('/api/folders', ['id' => $shared->id, 'name' => 'Taken'], $one)->assertForbidden();
        $this->deleteJson('/api/semesters', ['id' => 'x'], $one)->assertForbidden();

        // Admin: manages everything.
        $this->patchJson('/api/folders', ['id' => $shared->id, 'name' => 'By admin'], $admin)->assertOk();
        $this->deleteJson('/api/folders', ['id' => $mine], $admin)->assertOk();
        $this->deleteJson('/api/semesters', ['id' => 'x'], $admin)->assertNotFound();
    }

    public function test_wrong_passwords_are_rejected(): void
    {
        $this->postJson('/api/demo-sign-in', ['email' => 'demo.admin@gmail.com', 'password' => 'wrong'])->assertStatus(401);
        $this->postJson('/api/demo-sign-in', ['email' => ['x'], 'password' => null])->assertStatus(401);
    }

    public function test_demo_accounts_are_off_unless_local_and_without_firebase(): void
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

        config(['fec.firebase_api_key' => 'key']);
        $assertOff(403); // still a dev token, but no longer an admin

        config(['fec.firebase_api_key' => null, 'fec.dev_auth' => false]);
        $assertOff(401);

        config(['fec.dev_auth' => true]);
        $this->app['env'] = 'production';
        $assertOff(401);
    }
}
