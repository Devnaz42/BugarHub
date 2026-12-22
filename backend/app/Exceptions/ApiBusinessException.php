<?php

namespace App\Exceptions;

use RuntimeException;

class ApiBusinessException extends RuntimeException
{
    public function __construct(
        string $message,
        public readonly int $statusCode = 422,
        public readonly string $errorCode = 'business_rule_violation',
    ) {
        parent::__construct($message, $statusCode);
    }
}
