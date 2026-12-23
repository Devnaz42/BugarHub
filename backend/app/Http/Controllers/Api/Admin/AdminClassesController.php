<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiBusinessException;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class AdminClassesController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'search' => ['nullable', 'string', 'max:120'],
            'status' => ['nullable', 'in:draft,published,cancelled,completed'],
            'class_type' => ['nullable', 'string', 'max:80'],
            'from_date' => ['nullable', 'date_format:Y-m-d'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $query = DB::table('classes');

        if (! empty($validated['status'])) {
            $query->where('status', $validated['status']);
        }
        if (! empty($validated['class_type'])) {
            $query->whereRaw('LOWER(class_type) = ?', [mb_strtolower(trim($validated['class_type']))]);
        }
        if (! empty($validated['from_date'])) {
            $query->where('class_date', '>=', $validated['from_date']);
        }
        if (! empty($validated['search'])) {
            $needle = '%'.mb_strtolower(trim($validated['search'])).'%';
            $query->where(function ($sub) use ($needle): void {
                $sub->whereRaw('LOWER(COALESCE(title, \'\')) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(class_type, \'\')) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(location, \'\')) LIKE ?', [$needle]);
            });
        }

        $total = (clone $query)->count();
        $isPaginated = array_key_exists('page', $validated) || array_key_exists('per_page', $validated);
        $page = $isPaginated ? (int) ($validated['page'] ?? 1) : 1;
        $perPage = $isPaginated ? (int) ($validated['per_page'] ?? 15) : max(1, $total);

        $query->orderBy('class_date')->orderBy('start_time');
        if ($isPaginated) {
            $query->forPage($page, $perPage);
        }

        $rows = $query->get();

        $trainerIds = $rows->pluck('trainer_id')->filter()->unique()->values()->all();
        $trainerNames = $trainerIds === []
            ? collect()
            : DB::table('profiles')->whereIn('id', $trainerIds)->pluck('full_name', 'id');

        $classes = $rows->map(fn (object $row): array => $this->mapClass(
            $row,
            (string) ($trainerNames[$row->trainer_id] ?? 'PT/Coach')
        ))->values();

        return response()->json([
            'classes' => $classes,
            'meta' => [
                'current_page' => $page,
                'per_page' => $isPaginated ? $perPage : $total,
                'total' => $total,
                'last_page' => $total === 0 ? 1 : (int) ceil($total / max(1, $perPage)),
            ],
        ]);
    }

    public function ptSchedule(): JsonResponse
    {
        $rows = DB::table('pt_bookings as b')
            ->leftJoin('profiles as m', 'm.id', '=', 'b.member_id')
            ->leftJoin('profiles as t', 't.id', '=', 'b.trainer_id')
            ->select([
                'b.id as booking_id',
                'b.member_id',
                'b.trainer_id',
                'm.full_name as member_name',
                't.full_name as trainer_name',
                'b.booking_date',
                'b.start_time',
                'b.end_time',
                'b.activity',
                'b.location',
                'b.status as booking_status',
            ])
            ->orderBy('b.booking_date')
            ->orderBy('b.start_time')
            ->get()
            ->map(static fn (object $row): array => [
                'booking_id' => (string) $row->booking_id,
                'id' => (string) $row->booking_id,
                'member_id' => (string) $row->member_id,
                'trainer_id' => (string) $row->trainer_id,
                'member_name' => (string) ($row->member_name ?: 'Member BugarHub'),
                'trainer_name' => (string) ($row->trainer_name ?: 'PT/Coach'),
                'booking_date' => (string) $row->booking_date,
                'start_time' => substr((string) $row->start_time, 0, 5),
                'end_time' => substr((string) $row->end_time, 0, 5),
                'activity' => (string) ($row->activity ?: 'Personal Training'),
                'location' => (string) ($row->location ?: 'Area Gym BugarHub'),
                'booking_status' => (string) $row->booking_status,
            ])
            ->values();

        return response()->json(['schedule' => $rows]);
    }

    public function store(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'title' => ['required', 'string', 'min:2', 'max:150'],
            'classType' => ['required_without:category', 'string', 'max:80'],
            'category' => ['required_without:classType', 'string', 'max:80'],
            'description' => ['nullable', 'string', 'max:1000'],
            'trainerId' => ['required', 'string'],
            'date' => ['required', 'date_format:Y-m-d'],
            'startTime' => ['required', 'regex:/^\d{2}:\d{2}(:\d{2})?$/'],
            'endTime' => ['required', 'regex:/^\d{2}:\d{2}(:\d{2})?$/'],
            'room' => ['nullable', 'string', 'max:120'],
            'capacity' => ['required', 'integer', 'min:1', 'max:100'],
            'status' => ['nullable', 'in:draft,published'],
        ]);

        $startTime = substr($validated['startTime'], 0, 5);
        $endTime = substr($validated['endTime'], 0, 5);
        if ($startTime >= $endTime) {
            throw new ApiBusinessException('Jam selesai harus lebih besar dari jam mulai.', 422, 'invalid_time_range');
        }

        $trainer = DB::table('profiles')
            ->where('id', $validated['trainerId'])
            ->where('role', 'trainer')
            ->first();

        if (! $trainer) {
            throw new ApiBusinessException('Trainer tidak ditemukan.', 404, 'trainer_not_found');
        }

        $id = (string) Str::uuid();
        $now = now()->toIso8601String();

        DB::table('classes')->insert([
            'id' => $id,
            'title' => trim($validated['title']),
            'class_type' => trim((string) ($validated['classType'] ?? $validated['category'])),
            'description' => trim((string) ($validated['description'] ?? '')) ?: null,
            'trainer_id' => $validated['trainerId'],
            'class_date' => $validated['date'],
            'start_time' => "{$startTime}:00",
            'end_time' => "{$endTime}:00",
            'location' => trim((string) ($validated['room'] ?? '')) ?: null,
            'capacity' => (int) $validated['capacity'],
            'enrolled_count' => 0,
            'status' => $validated['status'] ?? 'published',
            'created_by' => $authUser['id'],
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $created = DB::table('classes')->where('id', $id)->first();

        return response()->json([
            'message' => 'Kelas berhasil dibuat.',
            'class' => $this->mapClass($created, (string) ($trainer->full_name ?: 'PT/Coach')),
        ], 201);
    }

    public function update(Request $request, string $classId): JsonResponse
    {
        $existing = DB::table('classes')->where('id', $classId)->first();
        if (! $existing) {
            return response()->json(['message' => 'Kelas tidak ditemukan.'], 404);
        }

        $validated = $request->validate([
            'title' => ['sometimes', 'string', 'min:2', 'max:150'],
            'classType' => ['sometimes', 'string', 'max:80'],
            'category' => ['sometimes', 'string', 'max:80'],
            'description' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'trainerId' => ['sometimes', 'string'],
            'date' => ['sometimes', 'date_format:Y-m-d'],
            'startTime' => ['sometimes', 'regex:/^\d{2}:\d{2}(:\d{2})?$/'],
            'endTime' => ['sometimes', 'regex:/^\d{2}:\d{2}(:\d{2})?$/'],
            'room' => ['sometimes', 'nullable', 'string', 'max:120'],
            'capacity' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);

        $payload = [];
        if (array_key_exists('title', $validated)) {
            $payload['title'] = trim($validated['title']);
        }
        if (array_key_exists('classType', $validated) || array_key_exists('category', $validated)) {
            $payload['class_type'] = trim((string) ($validated['classType'] ?? $validated['category']));
        }
        if (array_key_exists('description', $validated)) {
            $payload['description'] = trim((string) ($validated['description'] ?? '')) ?: null;
        }
        if (array_key_exists('trainerId', $validated)) {
            $payload['trainer_id'] = $validated['trainerId'];
        }
        if (array_key_exists('date', $validated)) {
            $payload['class_date'] = $validated['date'];
        }
        if (array_key_exists('startTime', $validated)) {
            $payload['start_time'] = substr($validated['startTime'], 0, 5).':00';
        }
        if (array_key_exists('endTime', $validated)) {
            $payload['end_time'] = substr($validated['endTime'], 0, 5).':00';
        }
        if (array_key_exists('room', $validated)) {
            $payload['location'] = trim((string) ($validated['room'] ?? '')) ?: null;
        }
        if (array_key_exists('capacity', $validated)) {
            $payload['capacity'] = (int) $validated['capacity'];
        }

        if ($payload === []) {
            throw new ApiBusinessException('Tidak ada perubahan data kelas.', 422, 'no_changes');
        }

        $effectiveStart = substr((string) ($payload['start_time'] ?? $existing->start_time), 0, 5);
        $effectiveEnd = substr((string) ($payload['end_time'] ?? $existing->end_time), 0, 5);
        if ($effectiveStart >= $effectiveEnd) {
            throw new ApiBusinessException('Jam selesai harus lebih besar dari jam mulai.', 422, 'invalid_time_range');
        }

        $payload['updated_at'] = now()->toIso8601String();
        DB::table('classes')->where('id', $classId)->update($payload);

        $updated = DB::table('classes')->where('id', $classId)->first();
        $trainerName = (string) (DB::table('profiles')->where('id', $updated->trainer_id)->value('full_name') ?: 'PT/Coach');

        return response()->json([
            'message' => 'Kelas berhasil diperbarui.',
            'class' => $this->mapClass($updated, $trainerName),
        ]);
    }

    public function updateStatus(Request $request, string $classId): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['required', 'in:draft,published,cancelled,completed'],
        ]);

        $updated = DB::table('classes')
            ->where('id', $classId)
            ->update([
                'status' => $validated['status'],
                'updated_at' => now()->toIso8601String(),
            ]);

        if ($updated === 0) {
            return response()->json(['message' => 'Kelas tidak ditemukan.'], 404);
        }

        return response()->json([
            'message' => 'Status kelas berhasil diperbarui.',
            'status' => $validated['status'],
        ]);
    }

    public function participants(string $classId): JsonResponse
    {
        $rows = DB::table('class_reservations as cr')
            ->leftJoin('profiles as p', 'p.id', '=', 'cr.member_id')
            ->select([
                'cr.id as reservation_id',
                'cr.member_id',
                'cr.joined_at',
                'p.full_name as member_name',
                'p.email as member_email',
            ])
            ->where('cr.class_id', $classId)
            ->where('cr.status', 'joined')
            ->orderBy('cr.joined_at')
            ->get()
            ->map(static fn (object $item): array => [
                'id' => (string) $item->reservation_id,
                'classId' => $classId,
                'memberId' => (string) $item->member_id,
                'memberName' => (string) ($item->member_name ?: 'Member BugarHub'),
                'memberEmail' => (string) ($item->member_email ?? ''),
                'status' => 'joined',
                'createdAt' => $item->joined_at,
                'joinedAt' => $item->joined_at,
            ])
            ->values();

        return response()->json(['participants' => $rows]);
    }

    /**
     * @return array<string, mixed>
     */
    private function mapClass(object $row, string $trainerName): array
    {
        return [
            'id' => (string) $row->id,
            'title' => (string) $row->title,
            'category' => (string) $row->class_type,
            'classType' => (string) $row->class_type,
            'description' => (string) ($row->description ?? ''),
            'trainerId' => (string) $row->trainer_id,
            'trainerName' => $trainerName,
            'date' => (string) $row->class_date,
            'dateISO' => (string) $row->class_date,
            'startTime' => substr((string) ($row->start_time ?? ''), 0, 5),
            'endTime' => substr((string) ($row->end_time ?? ''), 0, 5),
            'room' => (string) ($row->location ?: 'Gym BugarHub'),
            'capacity' => (int) $row->capacity,
            'students' => (int) $row->enrolled_count,
            'enrolledCount' => (int) $row->enrolled_count,
            'status' => (string) $row->status,
            'createdBy' => $row->created_by ? (string) $row->created_by : null,
            'createdAt' => $row->created_at,
            'updatedAt' => $row->updated_at,
        ];
    }
}
