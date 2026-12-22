<?php

namespace App\Http\Controllers\Api\Member;

use App\Http\Controllers\Controller;
use App\Services\Membership\MembershipOrderService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class MemberMembershipController extends Controller
{
    public function __construct(
        private readonly MembershipOrderService $membershipOrders,
    ) {}

    public function catalog(): JsonResponse
    {
        return response()->json($this->membershipOrders->getCatalog());
    }

    public function showMembership(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        return response()->json(
            $this->membershipOrders->getMemberMembershipData((string) $authUser['id'])
        );
    }

    public function createOrder(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'item_type' => ['required', 'in:membership,pt_tokens,membership_and_tokens'],
            'membership_plan_id' => ['nullable', 'string'],
            'token_package_id' => ['nullable', 'string'],
            'quantity' => ['nullable', 'integer', 'min:1', 'max:100'],
            'payment_method' => ['nullable', 'in:qris,virtual_account'],
        ]);

        $order = $this->membershipOrders->createOrder((string) $authUser['id'], $validated);

        return response()->json([
            'message' => 'Pesanan berhasil dibuat.',
            'order' => $order,
        ], 201);
    }

    public function pendingOrder(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        return response()->json([
            'pending_order' => $this->membershipOrders->getPendingOrder((string) $authUser['id']),
        ]);
    }

    public function showOrder(Request $request, string $orderId): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        return response()->json([
            'order' => $this->membershipOrders->getOrder((string) $authUser['id'], $orderId),
        ]);
    }
}
