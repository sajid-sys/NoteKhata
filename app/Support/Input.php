<?php

namespace App\Support;

use App\Exceptions\ApiException;
use Illuminate\Http\Request;
use JsonException;
use stdClass;

/**
 * Validation shared by the API controllers. The messages are part of the API:
 * the UI shows them as they are.
 *
 * In the *Fields() methods a key that is present means "supplied by the
 * client", so a partial update only touches the keys it returns.
 */
final class Input
{
    public const DEPARTMENTS = ['CSE', 'EEE', 'Civil', 'Mechanical'];

    public const YEARS = ['1st Year', '2nd Year', '3rd Year', '4th Year'];

    public const COLORS = ['blue', 'yellow', 'grey', 'red', 'green'];

    public const FILE_TYPES = ['Notes', 'Questions', 'Hand Note', 'Others Campus Note'];

    private const SEARCH_LENGTH = 100;

    /** @return array<string, mixed> */
    public static function json(Request $request): array
    {
        if (! str_contains(strtolower((string) $request->headers->get('content-type')), 'application/json')) {
            throw ApiException::invalid('Content-Type must be application/json');
        }
        try {
            $body = json_decode($request->getContent(), flags: JSON_THROW_ON_ERROR);
        } catch (JsonException) {
            throw ApiException::invalid('Invalid JSON body');
        }
        if (! $body instanceof stdClass) {
            throw ApiException::invalid('Invalid JSON body');
        }

        return get_object_vars($body);
    }

    /** A query parameter as sent; null when it is absent or not a plain string. */
    public static function query(Request $request, string $key): ?string
    {
        $value = $request->query->all()[$key] ?? null;

        return is_string($value) ? mb_scrub($value) : null;
    }

    public static function search(Request $request): string
    {
        return mb_substr(self::trim(self::query($request, 'search') ?? ''), 0, self::SEARCH_LENGTH);
    }

    /** @return array{int, int} page and limit */
    public static function pagination(Request $request): array
    {
        $number = function (string $key, int $default) use ($request): float {
            $raw = trim(self::query($request, $key) ?? (string) $default);
            $value = $raw === '' ? 0.0 : (is_numeric($raw) ? (float) $raw : (float) $default);

            return is_finite($value) ? floor($value) : (float) $default;
        };

        return [
            (int) min(1_000_000_000, max(1, $number('page', 1))),
            (int) min(200, max(1, $number('limit', 100))),
        ];
    }

    public static function text(mixed $value, string $field, int $max): string
    {
        $trimmed = is_string($value) ? self::trim($value) : '';
        if ($trimmed === '') {
            throw ApiException::invalid("{$field} is required");
        }
        if (mb_strlen($trimmed) > $max) {
            throw ApiException::invalid("{$field} must be at most {$max} characters");
        }
        if (preg_match('/[\x00-\x1f\x7f]/', $trimmed)) {
            throw ApiException::invalid("{$field} contains invalid characters");
        }

        return $trimmed;
    }

    public static function optionalText(mixed $value, string $field, int $max): ?string
    {
        return $value === null || $value === '' ? null : self::text($value, $field, $max);
    }

    /** Longer text that may span several lines; null when it is left empty. */
    public static function message(mixed $value, string $field, int $max = 1000): ?string
    {
        if ($value !== null && ! is_string($value)) {
            throw ApiException::invalid("{$field} must be text");
        }
        $text = self::trim(str_replace(["\r\n", "\r"], "\n", $value ?? ''));
        if (mb_strlen($text) > $max) {
            throw ApiException::invalid("{$field} must be at most {$max} characters");
        }
        if (preg_match('/[\x00-\x09\x0b-\x1f\x7f]/', $text)) {
            throw ApiException::invalid("{$field} contains invalid characters");
        }

        return $text === '' ? null : $text;
    }

    public static function oneOf(mixed $value, array $allowed, string $field): string
    {
        if (! is_string($value) || ! in_array($value, $allowed, true)) {
            throw ApiException::invalid("{$field} must be one of: ".implode(', ', $allowed));
        }

        return $value;
    }

    /** The id of the record a PATCH or DELETE targets. */
    public static function targetId(array $input, string $label): string
    {
        $id = self::text($input['id'] ?? null, 'id', 64);
        if (! self::isId($id)) {
            throw ApiException::notFound("{$label} not found");
        }

        return $id;
    }

    /** A folder reference: null means the root directory. */
    private static function reference(mixed $value, string $field): ?string
    {
        if ($value === null || $value === '') {
            return null;
        }
        if (! is_string($value) || ! self::isId($value)) {
            throw ApiException::invalid("{$field} is invalid");
        }

        return $value;
    }

    private static function isId(string $value): bool
    {
        return preg_match('/^[A-Za-z0-9_-]{1,64}$/D', $value) === 1;
    }

    /** @return array<string, mixed> */
    public static function folderFields(array $input, bool $partial = false): array
    {
        return self::collect($input, $partial, [
            'name' => fn ($v) => self::text($v, 'name', 120),
            'department' => fn ($v) => self::oneOf($v, self::DEPARTMENTS, 'department'),
            'year' => fn ($v) => self::oneOf($v, self::YEARS, 'year'),
            'color' => fn ($v) => self::oneOf($v, self::COLORS, 'color'),
        ], [
            'parentId' => fn ($v) => self::reference($v, 'parentId'),
            'courseCode' => fn ($v) => self::optionalText($v, 'courseCode', 40),
            'courseTitle' => fn ($v) => self::optionalText($v, 'courseTitle', 200),
        ]);
    }

    /** @return array<string, mixed> */
    public static function fileFields(array $input, bool $partial = false): array
    {
        return self::collect($input, $partial, [
            'title' => fn ($v) => self::text($v, 'title', 300),
            'subject' => fn ($v) => self::text($v, 'subject', 120),
            'department' => fn ($v) => self::oneOf($v, self::DEPARTMENTS, 'department'),
            'year' => fn ($v) => self::oneOf($v, self::YEARS, 'year'),
            'type' => fn ($v) => self::oneOf($v, self::FILE_TYPES, 'type'),
            'driveId' => fn ($v) => self::text($v, 'driveId', 500),
            'color' => fn ($v) => self::oneOf($v, self::COLORS, 'color'),
        ], [
            'size' => fn ($v) => self::optionalText($v, 'size', 30),
            'folderId' => fn ($v) => self::reference($v, 'folderId'),
        ]);
    }

    /** @return array<string, mixed> */
    public static function courseFields(array $input): array
    {
        $fields = [
            'code' => self::text($input['code'] ?? null, 'code', 40),
            'title' => self::text($input['title'] ?? null, 'title', 200),
            'department' => self::oneOf($input['department'] ?? null, self::DEPARTMENTS, 'department'),
            'semesterLabel' => self::text($input['semesterLabel'] ?? null, 'semesterLabel', 80),
            'instructor' => self::optionalText($input['instructor'] ?? null, 'instructor', 120),
            'creditHours' => 3,
        ];

        if (array_key_exists('creditHours', $input)) {
            $hours = $input['creditHours'];
            if (! is_int($hours) && ! (is_float($hours) && is_finite($hours))) {
                throw ApiException::invalid('creditHours must be a number');
            }
            if ($hours < 0 || $hours > 20) {
                throw ApiException::invalid('creditHours must be between 0 and 20');
            }
            $fields['creditHours'] = $hours;
        }

        return $fields;
    }

    /** @return array<string, mixed> */
    public static function semesterFields(array $input): array
    {
        $label = self::text($input['label'] ?? null, 'label', 80);
        $year = self::oneOf($input['year'] ?? null, self::YEARS, 'year');

        return ['label' => $label, 'year' => $year, 'semNumber' => self::semesterNumber($input['semNumber'] ?? null, 'semNumber')];
    }

    public static function semesterNumber(mixed $number, string $field = 'semester'): int
    {
        if ((! is_int($number) && ! is_float($number)) || $number < 1 || $number > 8 || floor($number) != $number) {
            throw ApiException::invalid("{$field} must be an integer between 1 and 8");
        }

        return (int) $number;
    }

    /** An academic session such as 2021-22. */
    public static function session(mixed $value): string
    {
        if (! is_string($value) || ! preg_match('/^(20\d\d)-(\d\d)$/D', $value, $parts)
            || (int) $parts[2] !== ((int) $parts[1] + 1) % 100 || (int) $parts[1] > (int) date('Y') + 1) {
            throw ApiException::invalid('session must look like 2021-22');
        }

        return $value;
    }

    private static function collect(array $input, bool $partial, array $required, array $optional): array
    {
        $fields = [];
        foreach ($required as $key => $validate) {
            if (! $partial || array_key_exists($key, $input)) {
                $fields[$key] = $validate($input[$key] ?? null);
            }
        }
        foreach ($optional as $key => $validate) {
            if (array_key_exists($key, $input)) {
                $fields[$key] = $validate($input[$key]);
            }
        }

        return $fields;
    }

    /** Trims Unicode whitespace as well as ASCII. */
    private static function trim(string $value): string
    {
        return preg_replace('/^[\s\p{Z}\x{FEFF}]+|[\s\p{Z}\x{FEFF}]+$/u', '', $value) ?? '';
    }
}
