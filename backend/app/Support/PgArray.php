<?php

namespace App\Support;

use Illuminate\Support\Facades\DB;

class PgArray
{
    /**
     * Mengubah array PostgreSQL ("{Yoga,HIIT}") atau JSON array menjadi array string PHP.
     *
     * @return array<int, string>
     */
    public static function parse(mixed $value): array
    {
        if (is_array($value)) {
            return array_values(array_filter(array_map(
                static fn ($item): string => trim((string) $item),
                $value
            ), static fn (string $item): bool => $item !== ''));
        }

        if (! is_string($value) || trim($value) === '') {
            return [];
        }

        $trimmed = trim($value);

        if (str_starts_with($trimmed, '[')) {
            $decoded = json_decode($trimmed, true);

            return is_array($decoded) ? self::parse($decoded) : [];
        }

        if (str_starts_with($trimmed, '{') && str_ends_with($trimmed, '}')) {
            $inner = substr($trimmed, 1, -1);
            if ($inner === '') {
                return [];
            }

            return array_values(array_filter(array_map(
                static fn (string $item): string => trim($item, " \t\n\r\0\x0B\""),
                str_getcsv($inner, ',', '"', '\\')
            ), static fn (string $item): bool => $item !== ''));
        }

        return [$trimmed];
    }

    /**
     * Mengubah array string PHP ke literal PostgreSQL text[] (untuk pgsql) atau JSON (untuk sqlite test).
     *
     * @param  array<int, string>  $values
     */
    public static function encode(array $values): string
    {
        $clean = array_values(array_unique(array_filter(array_map(
            static fn ($item): string => trim((string) $item),
            $values
        ), static fn (string $item): bool => $item !== '')));

        if (DB::getDriverName() !== 'pgsql') {
            return json_encode($clean, JSON_UNESCAPED_UNICODE);
        }

        if ($clean === []) {
            return '{}';
        }

        $escaped = array_map(static function (string $item): string {
            $item = str_replace(['\\', '"'], ['\\\\', '\\"'], $item);

            return '"'.$item.'"';
        }, $clean);

        return '{'.implode(',', $escaped).'}';
    }
}
