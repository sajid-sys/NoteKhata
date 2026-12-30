<?php

namespace App\Models;

class Semester extends Record
{
    protected $casts = ['sem_number' => 'integer'];

    /** @return array<string, mixed> */
    public function toApi(): array
    {
        return [
            'id' => $this->id,
            'label' => $this->label,
            'year' => $this->year,
            'semNumber' => $this->sem_number,
            ...$this->apiTimestamps(),
        ];
    }
}
