<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Only descriptions of the notes live here. The documents themselves stay in
 * Google Drive and are referenced by `drive_id`.
 *
 * Ids are strings so records imported from the previous app keep their URLs.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('folders', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('name');
            $table->string('department', 40);
            $table->string('year', 40);
            $table->string('color', 20);
            $table->unsignedInteger('files_count')->default(0);
            $table->string('parent_id', 64)->nullable()->index();
            $table->string('owner_id', 128)->nullable()->index();
            $table->timestamps(3);
        });

        Schema::create('doc_files', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('title', 500);
            $table->string('subject');
            $table->string('department', 40);
            $table->string('year', 40);
            $table->string('type', 40);
            $table->string('uploaded_by');
            $table->string('upload_date', 40);
            $table->string('drive_id', 500);
            $table->string('color', 20);
            $table->string('size', 30)->nullable();
            $table->string('folder_id', 64)->nullable()->index();
            $table->string('owner_id', 128)->nullable()->index();
            $table->timestamps(3);
        });

        Schema::create('courses', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            // Keeps courses that share a code (electives) in a stable order.
            $table->unsignedInteger('position')->default(0);
            $table->string('code', 40)->index();
            $table->string('title');
            $table->string('department', 40);
            $table->double('credit_hours')->default(3);
            $table->string('instructor')->nullable();
            $table->string('semester_label', 80)->index();
            $table->timestamps(3);
        });

        Schema::create('semesters', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('label', 80)->unique();
            $table->string('year', 40);
            $table->unsignedTinyInteger('sem_number');
            $table->timestamps(3);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('semesters');
        Schema::dropIfExists('courses');
        Schema::dropIfExists('doc_files');
        Schema::dropIfExists('folders');
    }
};
