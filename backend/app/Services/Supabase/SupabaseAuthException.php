<?php

namespace App\Services\Supabase;

use RuntimeException;

class SupabaseAuthException extends RuntimeException
{
    public function __construct(
        string $message,
        public readonly int $statusCode = 401,
        public readonly ?string $errorCode = null,
    ) {
        parent::__construct($message, $statusCode);
    }
}
