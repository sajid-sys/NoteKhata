import { NextResponse } from "next/server";
import { AppError } from "@/lib/errors";
import { checkRateLimit } from "@/lib/rateLimit";

export function ok<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ success: true, data }, { status });
}

export function fail(message: string, status = 400, extra?: Record<string, unknown>): NextResponse {
  return NextResponse.json({ success: false, error: message, ...extra }, { status });
}

/**
 * Converts an error into a client-safe response. Expected `AppError`s keep
 * their message; anything else is logged server-side and reported as a generic
 * 500 so driver/database details never leak.
 */
export function errorResponse(label: string, error: unknown): NextResponse {
  if (error instanceof AppError) {
    return fail(error.message, error.status);
  }
  console.error(`[${label}]`, error);
  return fail("Internal server error", 500);
}

/** Returns a 429 response when the client is over the limit, otherwise null. */
export function rateLimited(
  request: Request,
  key: string,
  options?: { limit?: number; windowMs?: number }
): NextResponse | null {
  const result = checkRateLimit(request, key, options);
  if (!result.limited) return null;
  return NextResponse.json(
    { success: false, error: "Too many requests. Please try again shortly." },
    { status: 429, headers: { "Retry-After": String(result.retryAfter) } }
  );
}
