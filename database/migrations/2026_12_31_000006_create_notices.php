<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Notifications inside the site, one row for each person told. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('notices', function (Blueprint $table) {
            $table->string('id', 64)->primary();
            $table->string('member_id', 128);
            $table->string('type', 30);
            $table->string('file_id', 64);
            $table->string('note_title', 300);
            $table->string('actor_name')->nullable();
            $table->timestamp('read_at', 3)->nullable();
            $table->timestamps(3);
            $table->index(['member_id', 'created_at']);
            $table->index(['member_id', 'read_at']);
            $table->index('created_at');
        });

        Schema::table('reports', function (Blueprint $table) {
            // So the CR is reminded once, however often the check runs.
            $table->timestamp('reminded_at', 3)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('reports', function (Blueprint $table) {
            $table->dropColumn('reminded_at');
        });
        Schema::dropIfExists('notices');
    }
};
