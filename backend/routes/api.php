<?php

use App\Http\Controllers\Api\Admin\AdminClassesController;
use App\Http\Controllers\Api\Admin\AdminDashboardController;
use App\Http\Controllers\Api\Admin\AdminMembersController;
use App\Http\Controllers\Api\Admin\AdminProfileController;
use App\Http\Controllers\Api\Admin\AdminRequestsController;
use App\Http\Controllers\Api\Admin\AdminTrainersController;
use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\HealthController;
use App\Http\Controllers\Api\Member\MemberClassController;
use App\Http\Controllers\Api\Member\MemberMembershipController;
use App\Http\Controllers\Api\Member\MemberNotificationController;
use App\Http\Controllers\Api\Member\MemberProfileController;
use App\Http\Controllers\Api\Member\MemberPtBookingController;
use App\Http\Controllers\Api\Member\MemberSettingsController;
use App\Http\Controllers\Api\Member\MidtransPaymentController;
use App\Http\Controllers\Api\Trainer\TrainerProfileController;
use App\Http\Controllers\Api\Trainer\TrainerNotificationController;
use App\Http\Controllers\Api\Trainer\TrainerWorkspaceController;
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
        Route::put('/password', [AuthController::class, 'updatePassword'])->name('api.auth.password');
    });
});

// Modul Member (Fase 3 & Fase 4)
Route::prefix('member')
    ->middleware(['supabase.auth', 'role:member'])
    ->group(function (): void {
        Route::get('/profile', [MemberProfileController::class, 'show'])->name('api.member.profile.show');
        Route::patch('/profile', [MemberProfileController::class, 'update'])->name('api.member.profile.update');
        Route::post('/profile/avatar', [MemberProfileController::class, 'uploadAvatar'])->name('api.member.profile.avatar.upload');
        Route::delete('/profile/avatar', [MemberProfileController::class, 'deleteAvatar'])->name('api.member.profile.avatar.delete');

        Route::get('/settings', [MemberSettingsController::class, 'show'])->name('api.member.settings.show');
        Route::put('/settings', [MemberSettingsController::class, 'update'])->name('api.member.settings.update');
        Route::get('/notifications/context', [MemberNotificationController::class, 'context'])->name('api.member.notifications.context');

        Route::get('/classes', [MemberClassController::class, 'index'])->name('api.member.classes.index');
        Route::post('/classes/{classId}/book', [MemberClassController::class, 'book'])->name('api.member.classes.book');
        Route::get('/class-reservations', [MemberClassController::class, 'reservations'])->name('api.member.class-reservations.index');
        Route::delete('/class-reservations/{reservationId}', [MemberClassController::class, 'cancelReservation'])->name('api.member.class-reservations.cancel');

        Route::get('/trainers', [MemberPtBookingController::class, 'trainers'])->name('api.member.trainers.index');
        Route::get('/trainers/{trainerId}/booked-slots', [MemberPtBookingController::class, 'bookedSlots'])->name('api.member.trainers.booked-slots');
        Route::get('/pt-bookings', [MemberPtBookingController::class, 'index'])->name('api.member.pt-bookings.index');
        Route::post('/pt-bookings', [MemberPtBookingController::class, 'store'])->name('api.member.pt-bookings.store');
        Route::post('/pt-bookings/{bookingId}/cancel-request', [MemberPtBookingController::class, 'requestCancellation'])->name('api.member.pt-bookings.cancel-request');

        Route::get('/membership', [MemberMembershipController::class, 'showMembership'])->name('api.member.membership.show');
        Route::post('/membership/orders', [MemberMembershipController::class, 'createOrder'])->name('api.member.membership.orders.store');
        Route::get('/membership/orders/pending', [MemberMembershipController::class, 'pendingOrder'])->name('api.member.membership.orders.pending');
        Route::get('/membership/orders/{orderId}', [MemberMembershipController::class, 'showOrder'])->name('api.member.membership.orders.show');

        Route::post('/payments/midtrans/charge', [MidtransPaymentController::class, 'charge'])->name('api.member.payments.midtrans.charge');
        Route::post('/payments/midtrans/sync', [MidtransPaymentController::class, 'sync'])->name('api.member.payments.midtrans.sync');
        Route::post('/payments/midtrans/cancel', [MidtransPaymentController::class, 'cancel'])->name('api.member.payments.midtrans.cancel');
    });

// Modul Trainer (Fase 5)
Route::prefix('trainer')
    ->middleware(['supabase.auth', 'role:trainer'])
    ->group(function (): void {
        Route::get('/profile', [TrainerProfileController::class, 'show'])->name('api.trainer.profile.show');
        Route::post('/profile/avatar', [TrainerProfileController::class, 'uploadAvatar'])->name('api.trainer.profile.avatar.upload');
        Route::get('/permissions', [TrainerProfileController::class, 'permissions'])->name('api.trainer.permissions');

        Route::get('/requests', [TrainerProfileController::class, 'listRequests'])->name('api.trainer.requests.index');
        Route::post('/requests/class-permission', [TrainerProfileController::class, 'requestClassPermission'])->name('api.trainer.requests.class-permission');
        Route::post('/requests/profile-change', [TrainerProfileController::class, 'requestProfileChange'])->name('api.trainer.requests.profile-change');

        Route::get('/classes', [TrainerWorkspaceController::class, 'classes'])->name('api.trainer.classes.index');
        Route::post('/classes', [TrainerWorkspaceController::class, 'storeClass'])->name('api.trainer.classes.store');
        Route::patch('/classes/{classId}', [TrainerWorkspaceController::class, 'updateClass'])->name('api.trainer.classes.update');
        Route::get('/classes/{classId}/participants', [TrainerWorkspaceController::class, 'classParticipants'])->name('api.trainer.classes.participants');
        Route::get('/class-participants', [TrainerWorkspaceController::class, 'allClassParticipants'])->name('api.trainer.class-participants');

        Route::get('/pt-bookings', [TrainerWorkspaceController::class, 'ptBookings'])->name('api.trainer.pt-bookings.index');
        Route::get('/notifications', [TrainerNotificationController::class, 'index'])->name('api.trainer.notifications.index');
        Route::post('/pt-bookings/{bookingId}/complete', [TrainerWorkspaceController::class, 'completePtBooking'])->name('api.trainer.pt-bookings.complete');
        Route::post('/pt-bookings/{bookingId}/cancel-request', [TrainerWorkspaceController::class, 'requestPtCancellation'])->name('api.trainer.pt-bookings.cancel-request');
    });

// Modul Admin (Fase 5)
Route::prefix('admin')
    ->middleware(['supabase.auth', 'role:admin'])
    ->group(function (): void {
        Route::get('/dashboard', [AdminDashboardController::class, 'dashboard'])->name('api.admin.dashboard');
        Route::get('/reports/sales', [AdminDashboardController::class, 'salesReport'])->name('api.admin.reports.sales');

        Route::get('/members', [AdminMembersController::class, 'index'])->name('api.admin.members.index');
        Route::patch('/members/{memberId}/status', [AdminMembersController::class, 'updateStatus'])->name('api.admin.members.status');

        Route::get('/trainers', [AdminTrainersController::class, 'index'])->name('api.admin.trainers.index');
        Route::post('/trainers', [AdminTrainersController::class, 'store'])->name('api.admin.trainers.store');
        Route::patch('/trainers/{trainerId}/profile', [AdminTrainersController::class, 'updateProfile'])->name('api.admin.trainers.profile');
        Route::post('/trainers/{trainerId}/manage', [AdminTrainersController::class, 'manage'])->name('api.admin.trainers.manage');

        Route::get('/classes', [AdminClassesController::class, 'index'])->name('api.admin.classes.index');
        Route::get('/pt-schedule', [AdminClassesController::class, 'ptSchedule'])->name('api.admin.pt-schedule');
        Route::post('/classes', [AdminClassesController::class, 'store'])->name('api.admin.classes.store');
        Route::patch('/classes/{classId}', [AdminClassesController::class, 'update'])->name('api.admin.classes.update');
        Route::patch('/classes/{classId}/status', [AdminClassesController::class, 'updateStatus'])->name('api.admin.classes.status');
        Route::get('/classes/{classId}/participants', [AdminClassesController::class, 'participants'])->name('api.admin.classes.participants');

        Route::get('/trainer-requests', [AdminRequestsController::class, 'trainerRequests'])->name('api.admin.trainer-requests.index');
        Route::post('/trainer-requests/{requestId}/resolve', [AdminRequestsController::class, 'resolveTrainerRequest'])->name('api.admin.trainer-requests.resolve');

        Route::get('/pt-cancellations', [AdminRequestsController::class, 'ptCancellations'])->name('api.admin.pt-cancellations.index');
        Route::post('/pt-cancellations/{bookingId}/resolve', [AdminRequestsController::class, 'resolvePtCancellation'])->name('api.admin.pt-cancellations.resolve');

        Route::get('/profile', [AdminProfileController::class, 'show'])->name('api.admin.profile.show');
        Route::patch('/profile', [AdminProfileController::class, 'update'])->name('api.admin.profile.update');
        Route::post('/profile/avatar', [AdminProfileController::class, 'uploadAvatar'])->name('api.admin.profile.avatar');
        Route::put('/profile/settings', [AdminProfileController::class, 'updateSettings'])->name('api.admin.profile.settings');
        Route::put('/profile/email', [AdminProfileController::class, 'updateEmail'])->name('api.admin.profile.email');
        Route::put('/profile/password', [AdminProfileController::class, 'updatePassword'])->name('api.admin.profile.password');
    });
