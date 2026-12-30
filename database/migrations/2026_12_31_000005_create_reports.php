<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Problems people report about notes, and what was done about each one. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('reports', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            // The note may be deleted later, so its title and uploader are kept here.
            $table->string('file_id', 64)->index();
            $table->string('note_title', 300);
            $table->string('owner_id', 128)->nullable();
            $table->unsignedTinyInteger('semester')->nullable();
            $table->string('reporter_id', 128);
            $table->string('reporter_name');
            $table->string('reason', 20);
            $table->text('message')->nullable();
            $table->string('status', 20);
            // Why it went to the admins; null while it never did.
            $table->string('forwarded_as', 20)->nullable();
            $table->timestamps(3);
            $table->index(['status', 'created_at']);
            $table->index(['semester', 'status']);
            $table->index(['reporter_id', 'created_at']);
        });

        Schema::create('report_events', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('report_id', 64);
            // Two steps can happen in the same millisecond, so time alone cannot order them.
            $table->unsignedSmallInteger('step');
            $table->string('action', 20);
            // Empty when the site did it by itself.
            $table->string('actor_id', 128)->nullable();
            $table->string('actor_name')->nullable();
            $table->string('actor_role', 20)->nullable();
            $table->text('message')->nullable();
            $table->timestamps(3);
            $table->unique(['report_id', 'step']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('report_events');
        Schema::dropIfExists('reports');
    }
};
