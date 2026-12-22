<?php

namespace App\Http\Controllers\Api\Member;

use App\Http\Controllers\Controller;
use App\Services\Membership\MembershipOrderService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class MemberSettingsController extends Controller
{
    public const DEFAULTS = [
        'weeklyReport' => true,
        'classReminders' => true,
        'workoutTips' => false,
        'accountAlerts' => true,
    ];

    public function show(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $row = DB::table('user_settings')
            ->select(['user_id', 'weekly_report', 'class_reminders', 'workout_tips', 'account_alerts'])
            ->where('user_id', $authUser['id'])
            ->first();

        return response()->json([
            'settings' => $this->mapSettings($row),
        ]);
    }

    public function update(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'weeklyReport' => ['sometimes', 'boolean'],
            'classReminders' => ['sometimes', 'boolean'],
            'workoutTips' => ['sometimes', 'boolean'],
            'accountAlerts' => ['sometimes', 'boolean'],
            'weekly_report' => ['sometimes', 'boolean'],
            'class_reminders' => ['sometimes', 'boolean'],
            'workout_tips' => ['sometimes', 'boolean'],
            'account_alerts' => ['sometimes', 'boolean'],
        ]);

        $existing = DB::table('user_settings')
            ->where('user_id', $authUser['id'])
            ->first();

        $current = $this->mapSettings($existing);

        $weeklyReport = (bool) ($validated['weeklyReport'] ?? $validated['weekly_report'] ?? $current['weeklyReport']);
        $classReminders = (bool) ($validated['classReminders'] ?? $validated['class_reminders'] ?? $current['classReminders']);
        $workoutTips = (bool) ($validated['workoutTips'] ?? $validated['workout_tips'] ?? $current['workoutTips']);
        $accountAlerts = (bool) ($validated['accountAlerts'] ?? $validated['account_alerts'] ?? $current['accountAlerts']);

        $now = now()->toIso8601String();

        DB::table('user_settings')->upsert(
            [
                'user_id' => $authUser['id'],
                'weekly_report' => $weeklyReport,
                'class_reminders' => $classReminders,
                'workout_tips' => $workoutTips,
                'account_alerts' => $accountAlerts,
                'created_at' => $existing->created_at ?? $now,
                'updated_at' => $now,
            ],
            ['user_id'],
            ['weekly_report', 'class_reminders', 'workout_tips', 'account_alerts', 'updated_at']
        );

        $saved = DB::table('user_settings')
            ->select(['user_id', 'weekly_report', 'class_reminders', 'workout_tips', 'account_alerts'])
            ->where('user_id', $authUser['id'])
            ->first();

        MembershipOrderService::forgetMemberCache((string) $authUser['id']);

        return response()->json([
            'message' => 'Preferensi berhasil disimpan.',
            'settings' => $this->mapSettings($saved),
        ]);
    }

    /**
     * @return array<string, bool>
     */
    private function mapSettings(?object $row): array
    {
        return [
            'weeklyReport' => $row !== null ? (bool) $row->weekly_report : self::DEFAULTS['weeklyReport'],
            'classReminders' => $row !== null ? (bool) $row->class_reminders : self::DEFAULTS['classReminders'],
            'workoutTips' => $row !== null ? (bool) $row->workout_tips : self::DEFAULTS['workoutTips'],
            'accountAlerts' => $row !== null ? (bool) $row->account_alerts : self::DEFAULTS['accountAlerts'],
        ];
    }
}
