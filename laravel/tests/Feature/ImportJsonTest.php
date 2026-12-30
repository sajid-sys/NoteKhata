<?php

namespace Tests\Feature;

use App\Models\DocFile;
use App\Models\Folder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Tests\TestCase;

class ImportJsonTest extends TestCase
{
    use RefreshDatabase;

    public function test_import_keeps_ids_dates_and_files_loose_notes(): void
    {
        $directory = storage_path('framework/testing/import');
        File::ensureDirectoryExists($directory);
        $dates = ['createdAt' => '2026-12-04T10:01:28.641Z', 'updatedAt' => '2026-12-05T10:01:28.007Z'];
        $place = ['department' => 'CSE', 'year' => '2nd Year', 'color' => 'blue'];
        File::put("{$directory}/folders.json", json_encode([['id' => 'f-dsa', 'name' => 'DSA', 'filesCount' => 9, ...$place, ...$dates]]));
        File::put("{$directory}/files.json", json_encode([[
            'id' => 'x-1', 'title' => 'Sorting', 'subject' => 'dsa', 'type' => 'Notes', 'uploadedBy' => 'T',
            'uploadDate' => '2026-12-04', 'driveId' => 'abc', 'folderId' => null, ...$place, ...$dates,
        ]]));

        $this->artisan('fec:import', ['path' => $directory])->assertSuccessful();
        $this->artisan('fec:import', ['path' => $directory])->assertFailed();
        File::deleteDirectory($directory);

        $folder = Folder::sole()->toApi(null);
        $this->assertSame(['f-dsa', 1], [$folder['id'], $folder['filesCount']]);
        $this->assertSame(array_values($dates), [$folder['createdAt'], $folder['updatedAt']]);
        $this->assertSame('f-dsa', DocFile::sole()->folder_id);
    }
}
