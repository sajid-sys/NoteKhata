<?php

namespace App\Http\Controllers\Api;

use App\Exceptions\ApiException;
use App\Support\DemoAccounts;
use App\Support\Input;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Stands in for Firebase sign-in on a local setup. See config/demo.php. */
class DemoSignInController extends ApiController
{
    public function __invoke(Request $request): JsonResponse
    {
        if (! DemoAccounts::enabled()) {
            throw ApiException::notFound('Not found');
        }

        $body = Input::json($request);
        $email = is_string($body['email'] ?? null) ? $body['email'] : '';
        $password = is_string($body['password'] ?? null) ? $body['password'] : '';
        $account = DemoAccounts::attempt($email, $password) ?? throw new ApiException('Invalid email or password', 401);

        return $this->ok([
            'uid' => $account['uid'],
            'email' => $account['email'],
            'displayName' => $account['name'],
            'token' => "dev:{$account['uid']}:{$account['email']}",
        ]);
    }
}
