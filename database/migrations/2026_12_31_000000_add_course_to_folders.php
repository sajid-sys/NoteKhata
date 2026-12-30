<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A top-level folder can belong to a course. The title is only set for courses
 * that share a code (electives such as CSE-4XXX). Subfolders follow their parent.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('folders', function (Blueprint $table) {
            $table->string('course_code', 40)->nullable()->index();
            $table->string('course_title', 200)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('folders', function (Blueprint $table) {
            $table->dropIndex(['course_code']);
            $table->dropColumn(['course_code', 'course_title']);
        });
    }
};
