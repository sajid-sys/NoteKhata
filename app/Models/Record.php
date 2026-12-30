<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Str;

/** Shared base: string ids, millisecond timestamps, camelCase API fields. */
abstract class Record extends Model
{
    use HasUuids;

    protected $guarded = [];

    protected $dateFormat = 'Y-m-d H:i:s.v';

    public function newUniqueId(): string
    {
        return (string) Str::uuid();
    }

    /** @param array<string, mixed> $fields camelCase API fields */
    public function fillFields(array $fields): static
    {
        foreach ($fields as $key => $value) {
            $this->setAttribute(Str::snake($key), $value);
        }

        return $this;
    }

    /** @return array{createdAt: string, updatedAt: string} */
    protected function apiTimestamps(): array
    {
        return [
            'createdAt' => $this->created_at->utc()->format('Y-m-d\TH:i:s.v\Z'),
            'updatedAt' => $this->updated_at->utc()->format('Y-m-d\TH:i:s.v\Z'),
        ];
    }
}
