<?php

namespace App\Models;

class Course extends Record
{
    protected $casts = ['credit_hours' => 'float', 'position' => 'integer'];

    protected static function booted(): void
    {
        static::creating(function (self $course) {
            $course->position ??= (int) self::max('position') + 1;
        });
    }

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'code' => $this->code,
            'title' => $this->title,
            'department' => $this->department,
            'creditHours' => $this->credit_hours,
            ...($this->instructor === null ? [] : ['instructor' => $this->instructor]),
            'semesterLabel' => $this->semester_label,
            ...$this->apiTimestamps(),
        ];
    }
}
