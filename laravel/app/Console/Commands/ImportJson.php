<?php

namespace App\Console\Commands;

use App\Models\Course;
use App\Models\DocFile;
use App\Models\Folder;
use App\Models\Record;
use App\Models\Semester;
use Illuminate\Console\Command;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;

class ImportJson extends Command
{
    protected $signature = 'fec:import
        {path=../.data : Directory with the Next.js app\'s JSON files}
        {--force : Import even if the database already has records, overwriting those with the same id}';

    protected $description = 'Copy folders, notes, courses and semesters from the Next.js app, keeping their ids';

    public function handle(): int
    {
        $directory = $this->argument('path');
        if (! is_dir($directory)) {
            $this->error("Not a directory: {$directory}");

            return self::FAILURE;
        }
        if (! $this->option('force') && (Folder::exists() || DocFile::exists() || Course::exists() || Semester::exists())) {
            $this->error('The database already has records. Use --force to overwrite those with the same id.');

            return self::FAILURE;
        }

        DB::transaction(function () use ($directory) {
            $counts = [
                'semesters' => $this->import(Semester::class, "{$directory}/semesters.json", ['label', 'year', 'semNumber']),
                'courses' => $this->import(Course::class, "{$directory}/courses.json",
                    ['code', 'title', 'department', 'creditHours', 'instructor', 'semesterLabel']),
                'folders' => $this->import(Folder::class, "{$directory}/folders.json",
                    ['name', 'department', 'year', 'color', 'parentId', 'ownerId']),
                'files' => $this->import(DocFile::class, "{$directory}/files.json",
                    ['title', 'subject', 'department', 'year', 'type', 'uploadedBy', 'uploadDate', 'driveId', 'color', 'size', 'folderId', 'ownerId']),
            ];
            $this->linkLooseNotes();

            foreach ($counts as $name => $count) {
                $this->info("{$name}: {$count}");
            }
        });

        return self::SUCCESS;
    }

    /** @param class-string<Record> $model */
    private function import(string $model, string $file, array $keys): int
    {
        if (! is_file($file)) {
            $this->warn("Skipped, not found: {$file}");

            return 0;
        }

        $rows = json_decode(file_get_contents($file), true, flags: JSON_THROW_ON_ERROR);
        foreach ($rows as $index => $row) {
            $record = $model::findOrNew($row['id']);
            $record->id = $row['id'];
            foreach ($keys as $key) {
                $record->fillFields([$key => ($row[$key] ?? null) === '' ? null : ($row[$key] ?? null)]);
            }
            if ($record instanceof Course) {
                $record->position = $index + 1;
            }
            $record->created_at = Carbon::parse($row['createdAt']);
            $record->updated_at = Carbon::parse($row['updatedAt']);
            // Only after setting the dates: it also turns off their formatting.
            $record->timestamps = false;
            $record->save();
        }

        return count($rows);
    }

    /** Files notes that have no folder under their subject, then recounts. */
    private function linkLooseNotes(): void
    {
        foreach (DocFile::whereNull('folder_id')->get() as $file) {
            $match = Folder::where(['department' => $file->department, 'year' => $file->year])->get()
                ->first(fn (Folder $folder) => mb_strtolower($folder->name) === mb_strtolower(trim($file->subject)));
            $match ??= Folder::create([
                'name' => trim($file->subject), 'department' => $file->department,
                'year' => $file->year, 'color' => $file->color,
            ]);
            $file->timestamps = false;
            $file->folder_id = $match->id;
            $file->save();
        }

        foreach (Folder::all() as $folder) {
            $folder->timestamps = false;
            $folder->files_count = DocFile::where('folder_id', $folder->id)->count();
            $folder->save();
        }
    }
}
