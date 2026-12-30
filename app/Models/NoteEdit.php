<?php

namespace App\Models;

/** One change to a note: `changes` maps a field to its old and new value. */
class NoteEdit extends Record
{
    protected $casts = ['changes' => 'array'];
}
