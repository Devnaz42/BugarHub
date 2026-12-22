<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\HealthController;
use App\Http\Controllers\Api\Member\MemberClassController;
use App\Http\Controllers\Api\Member\MemberMembershipController;
use App\Http\Controllers\Api\Member\MemberProfileController;
use App\Http\Controllers\Api\Member\MemberPtBookingController;
use App\Http\Controllers\Api\Member\MemberSettingsController;
use App\Http\Controllers\Api\Member\MidtransPaymentController;
use App\Http\Controllers\Api\Webhook\MidtransWebhookController;
use Illuminate\Support\Facades\Route;

Route::get('/health', HealthController::class)->name('api.health');

// Katalog paket publik (dibaca di halaman landing & membership)
Route::get('/membership/catalog', [MemberMembershipController::class, 'catalog'])->name('api.membership.catalog');

// Webhook Midtrans (diverifikasi melalui SHA-512 signature_key)
Route::post('/webhooks/midtrans', [MidtransWebhookController::class, 'handle'])->name('api.webhooks.midtrans');

Route::prefix('auth')->group(function (): void {
    Route::post('/login', [AuthController::class, 'login'])->name('api.auth.login');
    Route::post('/register', [AuthController::class, 'register'])->name('api.auth.register');
    Route::post('/refresh', [AuthController::class, 'refresh'])->name('api.auth.refresh');
    Route::post('/forgot-password', [AuthController::class, 'forgotPassword'])->name('api.auth.forgot-password');

    Route::middleware('supabase.auth')->group(function (): void {
        Route::get('/me', [AuthController::class, 'me'])->name('api.auth.me');
        Route::post('/logout', [AuthController::class, 'logout'])->name('api.auth.logout');
    });
});

// Modul Member (Fase 3 & Fase 4)
Route::prefix('member')
    ->middleware(['supabase.auth', 'role:member'])
    ->group(function (): void {
        // Profil & Avatar
        Route::get('/profile', [MemberProfileController::class, 'show'])->name('api.member.profile.show');
        Route::patch('/profile', [MemberProfileController::class, 'update'])->name('api.member.profile.update');
        Route::post('/profile/avatar', [MemberProfileController::class, 'uploadAvatar'])->name('api.member.profile.avatar.upload');
        Route::delete('/profile/avatar', [MemberProfileController::class, 'deleteAvatar'])->name('api.member.profile.avatar.delete');

        // Pengaturan Notifikasi
        Route::get('/settings', [MemberSettingsController::class, 'show'])->name('api.member.settings.show');
        Route::put('/settings', [MemberSettingsController::class, 'update'])->name('api.member.settings.update');

        // Jadwal Kelas & Reservasi
        Route::get('/classes', [MemberClassController::class, 'index'])->name('api.member.classes.index');
        Route::post('/classes/{classId}/book', [MemberClassController::class, 'book'])->name('api.member.classes.book');
        Route::get('/class-reservations', [MemberClassController::class, 'reservations'])->name('api.member.class-reservations.index');
        Route::delete('/class-reservations/{reservationId}', [MemberClassController::class, 'cancelReservation'])->name('api.member.class-reservations.cancel');

        // Personal Trainer & Booking PT
        Route::get('/trainers', [MemberPtBookingController::class, 'trainers'])->name('api.member.trainers.index');
        Route::get('/trainers/{trainerId}/booked-slots', [MemberPtBookingController::class, 'bookedSlots'])->name('api.member.trainers.booked-slots');
        Route::get('/pt-bookings', [MemberPtBookingController::class, 'index'])->name('api.member.pt-bookings.index');
        Route::post('/pt-bookings', [MemberPtBookingController::class, 'store'])->name('api.member.pt-bookings.store');
        Route::post('/pt-bookings/{bookingId}/cancel-request', [MemberPtBookingController::class, 'requestCancellation'])->name('api.member.pt-bookings.cancel-request');

        // Membership, Order & Pembayaran Midtrans
        Route::get('/membership', [MemberMembershipController::class, 'showMembership'])->name('api.member.membership.show');
        Route::post('/membership/orders', [MemberMembershipController::class, 'createOrder'])->name('api.member.membership.orders.store');
        Route::get('/membership/orders/pending', [MemberMembershipController::class, 'pendingOrder'])->name('api.member.membership.orders.pending');
        Route::get('/membership/orders/{orderId}', [MemberMembershipController::class, 'showOrder'])->name('api.member.membership.orders.show');

        Route::post('/payments/midtrans/charge', [MidtransPaymentController::class, 'charge'])->name('api.member.payments.midtrans.charge');
        Route::post('/payments/midtrans/sync', [MidtransPaymentController::class, 'sync'])->name('api.member.payments.midtrans.sync');
        Route::post('/payments/midtrans/cancel', [MidtransPaymentController::class, 'cancel'])->name('api.member.payments.midtrans.cancel');
    });
