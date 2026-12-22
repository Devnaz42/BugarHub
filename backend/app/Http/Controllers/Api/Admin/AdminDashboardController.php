<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class AdminDashboardController extends Controller
{
    private const GYM_TIMEZONE = 'Asia/Makassar';

    public function dashboard(): JsonResponse
    {
        $now = CarbonImmutable::now(self::GYM_TIMEZONE);
        $today = $now->format('Y-m-d');
        $weekEnd = $now->addDays(7)->format('Y-m-d');
        $thirtyDaysAgoIso = $now->subDays(29)->startOfDay()->utc()->toIso8601String();

        $members = DB::table('profiles')
            ->select(['id', 'full_name', 'status', 'created_at'])
            ->where('role', 'member')
            ->orderByDesc('created_at')
            ->get();

        $trainers = DB::table('profiles')
            ->select(['id', 'status'])
            ->where('role', 'trainer')
            ->get();

        $trainerDetails = DB::table('trainer_profiles')
            ->select(['user_id', 'status'])
            ->get();

        $memberships = DB::table('membership_accounts')
            ->select(['member_id', 'status', 'started_at', 'expires_at', 'created_at'])
            ->orderByDesc('created_at')
            ->get();

        $classes = DB::table('classes')
            ->select(['id', 'enrolled_count', 'class_date', 'status'])
            ->where('status', 'published')
            ->where('class_date', '>=', $today)
            ->where('class_date', '<', $weekEnd)
            ->get();

        $ptRowsThisWeek = DB::table('pt_bookings')
            ->select(['id', 'booking_date', 'status'])
            ->where('booking_date', '>=', $today)
            ->where('booking_date', '<', $weekEnd)
            ->whereNotIn('status', ['cancelled', 'rejected', 'declined'])
            ->get();

        $orders = DB::table('membership_orders')
            ->select(['id', 'member_id', 'total', 'payment_status', 'created_at'])
            ->where('payment_status', 'paid')
            ->where('created_at', '>=', $thirtyDaysAgoIso)
            ->orderByDesc('created_at')
            ->get();

        $latestMembershipByMember = [];
        foreach ($memberships as $m) {
            $memberId = (string) $m->member_id;
            if (! isset($latestMembershipByMember[$memberId])) {
                $latestMembershipByMember[$memberId] = $m;
            }
        }

        $nowUtc = CarbonImmutable::now();
        $activeMembers = 0;
        $expiredMemberships = 0;

        foreach ($members as $member) {
            $m = $latestMembershipByMember[(string) $member->id] ?? null;
            if (! $m) {
                continue;
            }

            $start = ! empty($m->started_at) ? CarbonImmutable::parse((string) $m->started_at) : null;
            $expiry = ! empty($m->expires_at) ? CarbonImmutable::parse((string) $m->expires_at) : null;

            if (
                (string) $m->status === 'active'
                && ($start === null || $start->lessThanOrEqualTo($nowUtc))
                && ($expiry === null || $expiry->greaterThan($nowUtc))
            ) {
                $activeMembers++;
            } elseif ((string) $m->status === 'expired' || ($expiry !== null && $expiry->lessThanOrEqualTo($nowUtc))) {
                $expiredMemberships++;
            }
        }

        $activeTrainerProfileIds = $trainerDetails
            ->filter(static fn (object $t): bool => (string) $t->status === 'active')
            ->pluck('user_id')
            ->map(static fn ($id): string => (string) $id)
            ->flip();

        $activeTrainers = $trainers
            ->filter(static fn (object $t): bool => (string) $t->status === 'active' && $activeTrainerProfileIds->has((string) $t->id))
            ->count();

        $attendeesThisWeek = (int) $classes->sum('enrolled_count') + $ptRowsThisWeek->count();
        $revenueThisMonth = (float) $orders->sum('total');

        $dailyBuckets = [];
        $chartStart = $now->subDays(29)->startOfDay();
        for ($i = 0; $i < 30; $i++) {
            $d = $chartStart->addDays($i);
            $key = $d->format('Y-m-d');
            $dailyBuckets[$key] = [
                'date' => $d->toIso8601String(),
                'total' => 0.0,
            ];
        }

        foreach ($orders as $order) {
            if (empty($order->created_at)) {
                continue;
            }
            $key = CarbonImmutable::parse((string) $order->created_at)->setTimezone(self::GYM_TIMEZONE)->format('Y-m-d');
            if (isset($dailyBuckets[$key])) {
                $dailyBuckets[$key]['total'] += (float) $order->total;
            }
        }

        $memberNames = $members->pluck('full_name', 'id');

        $activities = [];
        foreach ($members->take(12) as $member) {
            if (! empty($member->created_at)) {
                $activities[] = [
                    'title' => 'Member terdaftar',
                    'detail' => (string) ($member->full_name ?: 'Member BugarHub'),
                    'at' => $member->created_at,
                    'icon' => 'users',
                ];
            }
        }
        foreach ($orders->take(12) as $order) {
            if (! empty($order->created_at)) {
                $name = (string) ($memberNames[$order->member_id] ?? 'Member');
                $formattedTotal = number_format((float) $order->total, 0, ',', '.');
                $activities[] = [
                    'title' => 'Pembayaran diterima',
                    'detail' => "{$name} • Rp {$formattedTotal}",
                    'at' => $order->created_at,
                    'icon' => 'wallet',
                ];
            }
        }

        usort($activities, static fn (array $a, array $b): int => strcmp((string) $b['at'], (string) $a['at']));
        $activities = array_slice($activities, 0, 6);

        return response()->json([
            'totalMembers' => $members->count(),
            'activeMembers' => $activeMembers,
            'expiredMemberships' => $expiredMemberships,
            'activeTrainers' => $activeTrainers,
            'classesThisWeek' => $classes->count() + $ptRowsThisWeek->count(),
            'attendeesThisWeek' => $attendeesThisWeek,
            'revenueThisMonth' => $revenueThisMonth,
            'dailyRevenue' => array_values($dailyBuckets),
            'activities' => $activities,
            'updatedAt' => $nowUtc->toIso8601String(),
        ]);
    }

    public function salesReport(): JsonResponse
    {
        $now = CarbonImmutable::now(self::GYM_TIMEZONE);
        $firstMonth = $now->startOfMonth()->subMonths(5);

        $orders = DB::table('membership_orders')
            ->select(['id', 'total', 'subtotal', 'discount', 'payment_status', 'created_at'])
            ->where('payment_status', 'paid')
            ->where('created_at', '>=', $firstMonth->utc()->toIso8601String())
            ->orderBy('created_at')
            ->get();

        $orderIds = $orders->pluck('id')->all();
        $itemsByOrder = $orderIds === []
            ? collect()
            : DB::table('membership_order_items')
                ->select(['order_id', 'item_type', 'item_name', 'quantity', 'unit_price', 'line_total'])
                ->whereIn('order_id', $orderIds)
                ->get()
                ->groupBy('order_id');

        $months = [];
        for ($i = 0; $i < 6; $i++) {
            $d = $firstMonth->addMonths($i);
            $key = $d->format('Y-m');
            $months[$key] = [
                'key' => $key,
                'month' => $d->locale('id')->translatedFormat('M Y'),
                'membership' => 0.0,
                'ptTokens' => 0.0,
                'total' => 0.0,
                'transactions' => 0,
            ];
        }

        $salesByItem = [];
        $membershipRevenue = 0.0;
        $ptTokenRevenue = 0.0;
        $totalRevenue = 0.0;
        $totalTransactions = 0;
        $currentMonthRevenue = 0.0;
        $previousMonthRevenue = 0.0;
        $currentKey = $now->format('Y-m');
        $previousKey = $now->startOfMonth()->subMonth()->format('Y-m');

        foreach ($orders as $order) {
            if (empty($order->created_at)) {
                continue;
            }
            $date = CarbonImmutable::parse((string) $order->created_at)->setTimezone(self::GYM_TIMEZONE);
            $key = $date->format('Y-m');
            $orderItems = $itemsByOrder->get($order->id, collect());
            $rawItemsTotal = (float) $orderItems->sum('line_total');
            $paidTotal = (float) $order->total;

            if (! isset($months[$key]) || $orderItems->isEmpty() || $rawItemsTotal <= 0) {
                continue;
            }

            $months[$key]['transactions']++;
            $totalTransactions++;

            foreach ($orderItems as $item) {
                $itemRawTotal = (float) $item->line_total;
                $actualRevenue = $paidTotal * ($itemRawTotal / $rawItemsTotal);
                $category = (string) $item->item_type === 'membership'
                    ? 'membership'
                    : ((string) $item->item_type === 'pt_tokens' ? 'ptTokens' : 'other');

                if (isset($months[$key][$category])) {
                    $months[$key][$category] += $actualRevenue;
                }
                $months[$key]['total'] += $actualRevenue;
                $totalRevenue += $actualRevenue;

                if ($category === 'membership') {
                    $membershipRevenue += $actualRevenue;
                } elseif ($category === 'ptTokens') {
                    $ptTokenRevenue += $actualRevenue;
                }

                $itemName = (string) ($item->item_name ?: ($category === 'ptTokens' ? 'Paket Token PT' : ($category === 'membership' ? 'Membership' : 'Produk lainnya')));
                if (! isset($salesByItem[$itemName])) {
                    $salesByItem[$itemName] = [
                        'item' => $itemName,
                        'type' => $category,
                        'order_ids' => [],
                        'quantity' => 0,
                        'unitValueTotal' => 0.0,
                        'revenue' => 0.0,
                    ];
                }
                $salesByItem[$itemName]['order_ids'][(string) $order->id] = true;
                $qty = (int) ($item->quantity ?? 0);
                $salesByItem[$itemName]['quantity'] += $qty;
                $salesByItem[$itemName]['unitValueTotal'] += ((float) $item->unit_price) * $qty;
                $salesByItem[$itemName]['revenue'] += $actualRevenue;
            }

            if ($key === $currentKey) {
                $currentMonthRevenue += $paidTotal;
            }
            if ($key === $previousKey) {
                $previousMonthRevenue += $paidTotal;
            }
        }

        $salesRows = array_map(static function (array $row) use ($totalRevenue): array {
            return [
                'item' => $row['item'],
                'type' => $row['type'],
                'transactions' => count($row['order_ids']),
                'averagePrice' => $row['quantity'] > 0 ? ($row['unitValueTotal'] / $row['quantity']) : 0,
                'revenue' => $row['revenue'],
                'contribution' => $totalRevenue > 0 ? (($row['revenue'] / $totalRevenue) * 100) : 0,
            ];
        }, array_values($salesByItem));

        usort($salesRows, static fn (array $a, array $b): int => $b['revenue'] <=> $a['revenue']);

        $growthPercent = $previousMonthRevenue > 0
            ? (($currentMonthRevenue - $previousMonthRevenue) / $previousMonthRevenue) * 100
            : null;

        $monthsList = array_values($months);

        return response()->json([
            'months' => $monthsList,
            'salesRows' => $salesRows,
            'membershipRevenue' => $membershipRevenue,
            'ptTokenRevenue' => $ptTokenRevenue,
            'totalRevenue' => $totalRevenue,
            'totalTransactions' => $totalTransactions,
            'currentMonthRevenue' => $currentMonthRevenue,
            'previousMonthRevenue' => $previousMonthRevenue,
            'growthPercent' => $growthPercent,
            'periodLabel' => "{$monthsList[0]['month']} – {$monthsList[5]['month']}",
            'updatedAt' => CarbonImmutable::now()->toIso8601String(),
        ]);
    }
}
