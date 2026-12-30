/**
 * Minimal in-memory rate limiter for mutating API routes.
 *
 * It is deliberately dependency-free. On a multi-instance deployment this only
 * throttles per instance (a shared store such as Redis is the proper fix), but
 * it still stops a single client from hammering the auth lookup or the data
 * store.
 */
interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();
const MAX_BUCKETS = 10_000;

function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return headers.get("x-real-ip") ?? "unknown";
}

export interface RateLimitResult {
  limited: boolean;
  retryAfter: number;
}

export function checkRateLimit(
  request: Request,
  key: string,
  { limit = 60, windowMs = 60_000 }: { limit?: number; windowMs?: number } = {}
): RateLimitResult {
  const now = Date.now();
  const bucketKey = `${key}:${clientIp(request.headers)}`;
  const bucket = buckets.get(bucketKey);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(bucketKey, { count: 1, resetAt: now + windowMs });
    if (buckets.size > MAX_BUCKETS) {
      for (const [name, value] of buckets) {
        if (value.resetAt <= now) buckets.delete(name);
      }
    }
    return { limited: false, retryAfter: 0 };
  }

  bucket.count += 1;
  if (bucket.count > limit) {
    return { limited: true, retryAfter: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)) };
  }
  return { limited: false, retryAfter: 0 };
}
