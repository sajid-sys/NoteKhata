<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * People who have signed in, with their role. Passwords stay in Supabase; the
 * id is the Supabase user id. Laravel's own `users` table is not used.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('members', function (Blueprint $table) {
            $table->string('id', 128)->primary();
            $table->string('name')->nullable();
            $table->string('email')->nullable()->index();
            $table->boolean('email_verified')->default(false);
            $table->string('role', 20)->default('student')->index();
            $table->unsignedTinyInteger('semester')->nullable()->index();
            $table->timestamps(3);
        });

        // Who changed a note and what it said before, so a link can be put back.
        Schema::create('note_edits', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('file_id', 64)->index();
            $table->string('editor_id', 128);
            $table->string('editor_name');
            $table->json('changes');
            $table->timestamps(3);
        });

        // The uploader's role at the time: teachers may edit what a CR added.
        Schema::table('doc_files', function (Blueprint $table) {
            $table->string('owner_role', 20)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('doc_files', function (Blueprint $table) {
            $table->dropColumn('owner_role');
        });
        Schema::dropIfExists('note_edits');
        Schema::dropIfExists('members');
    }
};
