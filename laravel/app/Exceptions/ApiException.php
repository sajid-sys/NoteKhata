<?php

namespace App\Exceptions;

use RuntimeException;

/** An expected failure whose message is safe to show to the client. */
class ApiException extends RuntimeException
{
    public function __construct(string $message, public readonly int $status = 400, public readonly array $headers = [])
    {
        parent::__construct($message);
    }

    public static function invalid(string $message): self
    {
        return new self($message, 400);
    }

    public static function forbidden(string $message): self
    {
        return new self($message, 403);
    }

    public static function notFound(string $message): self
    {
        return new self($message, 404);
    }

    public static function conflict(string $message): self
    {
        return new self($message, 409);
    }
}
