<?php

namespace App\Http\Controllers\Api\Member;

use App\Http\Controllers\Controller;
use App\Services\Member\MemberScheduleService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class MemberClassController extends Controller
{
    public function __construct(
        private readonly MemberScheduleService $scheduleService,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'from_date' => ['nullable', 'date_format:Y-m-d'],
            'search' => ['nullable', 'string', 'max:120'],
            'class_type' => ['nullable', 'string', 'max:80'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $query = DB::table('classes')
            ->select([
                'id',
                'title',
                'class_type',
                'description',
                'trainer_id',
                'class_date',
                'start_time',
                'end_time',
                'location',
                'capacity',
                'enrolled_count',
                'status',
                'created_by',
                'created_at',
                'updated_at',
            ])
            ->where('status', 'published');

        if (! empty($validated['from_date'])) {
            $query->where('class_date', '>=', $validated['from_date']);
        }
        if (! empty($validated['class_type'])) {
            $query->whereRaw('LOWER(class_type) = ?', [mb_strtolower(trim($validated['class_type']))]);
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
            : DB::table('profiles')
                ->whereIn('id', $trainerIds)
                ->pluck('full_name', 'id');

        $classes = $rows->map(static function (object $row) use ($trainerNames): array {
            $startTime = substr((string) ($row->start_time ?? ''), 0, 5);
            $endTime = substr((string) ($row->end_time ?? ''), 0, 5);

            return [
                'id' => (string) $row->id,
                'title' => (string) $row->title,
                'category' => (string) $row->class_type,
                'classType' => (string) $row->class_type,
                'description' => (string) ($row->description ?? ''),
                'trainerId' => (string) $row->trainer_id,
                'trainerName' => (string) ($trainerNames[$row->trainer_id] ?? 'PT/Coach'),
                'date' => (string) $row->class_date,
                'dateISO' => (string) $row->class_date,
                'startTime' => $startTime,
                'endTime' => $endTime,
                'room' => (string) ($row->location ?: 'Gym BugarHub'),
                'capacity' => (int) $row->capacity,
                'students' => (int) $row->enrolled_count,
                'enrolledCount' => (int) $row->enrolled_count,
                'status' => (string) $row->status,
                'createdBy' => $row->created_by ? (string) $row->created_by : null,
                'createdAt' => $row->created_at,
                'updatedAt' => $row->updated_at,
            ];
        })->values();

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

    public function reservations(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $reservations = DB::table('class_reservations')
            ->select([
                'id',
                'class_id',
                'member_id',
                'trainer_id',
                'status',
                'joined_at',
                'cancelled_at',
            ])
            ->where('member_id', $authUser['id'])
            ->orderByDesc('joined_at')
            ->get()
            ->map(static fn (object $row): array => [
                'id' => (string) $row->id,
                'class_id' => (string) $row->class_id,
                'member_id' => (string) $row->member_id,
                'trainer_id' => (string) $row->trainer_id,
                'status' => (string) $row->status,
                'joined_at' => $row->joined_at,
                'cancelled_at' => $row->cancelled_at,
            ])
            ->values();

        return response()->json([
            'reservations' => $reservations,
        ]);
    }

    public function book(Request $request, string $classId): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $reservation = $this->scheduleService->bookClass((string) $authUser['id'], $classId);

        return response()->json([
            'message' => 'Reservasi kelas berhasil dicatat.',
            'reservation' => $reservation,
        ], 201);
    }

    public function cancelReservation(Request $request, string $reservationId): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $this->scheduleService->cancelClassReservation(
            (string) $authUser['id'],
            $reservationId,
            ($authUser['role'] ?? '') === 'admin'
        );

        return response()->json([
            'message' => 'Reservasi kelas berhasil dibatalkan.',
        ]);
    }
}
