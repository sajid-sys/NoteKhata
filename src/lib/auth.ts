import { NextRequest } from "next/server";
import type { Actor } from "@/lib/authz";

export type AuthenticatedUser = Actor;

interface CacheEntry {
  user: AuthenticatedUser | null;
  expiresAt: number;
}

/**
 * Successful AND failed verifications are cached briefly so a signed-in client
 * doesn't trigger a Google round-trip on every API call, and bogus tokens
 * cannot be used to amplify outbound requests.
 */
const VERIFY_CACHE = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 60_000;
const NEGATIVE_CACHE_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 1_000;
const MAX_TOKEN_LENGTH = 8_192;

function getBearerToken(request: NextRequest): string | null {
  const authHeader = request.headers.get("authorization");
  if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) return null;
  const token = authHeader.slice(7).trim();
  if (!token || token.length > MAX_TOKEN_LENGTH) return null;
  return token;
}

function cacheUser(token: string, user: AuthenticatedUser | null): void {
  if (VERIFY_CACHE.size >= MAX_CACHE_ENTRIES) {
    const oldest = VERIFY_CACHE.keys().next().value;
    if (oldest) VERIFY_CACHE.delete(oldest);
  }
  VERIFY_CACHE.set(token, {
    user,
    expiresAt: Date.now() + (user ? CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS),
  });
}

/**
 * Development-only convenience authentication.
 *
 * Enabled only when BOTH:
 *   - NODE_ENV is not "production" (so a production build can never use it), and
 *   - ENABLE_DEV_AUTH=1 is explicitly set.
 *
 * Token format: `dev:<uid>:<email>`. This exists so the app can be developed
 * and tested without a Firebase project; it is not a fallback for real tokens.
 */
function devUser(token: string): AuthenticatedUser | null {
  if (process.env.NODE_ENV === "production") return null;
  if (process.env.ENABLE_DEV_AUTH !== "1") return null;
  if (!token.startsWith("dev:")) return null;

  const [, uid, email] = token.split(":");
  if (!uid) return null;

  return {
    uid,
    email: email || `${uid}@dev.local`,
    displayName: uid,
  };
}

/**
 * Verifies a Firebase ID token through Google's Identity Toolkit.
 *
 * Security notes:
 *   - The token signature is validated by Google, not decoded locally.
 *   - There is NO local-decode fallback: if the key is missing, the network is
 *     down or the API rejects the token, the request is treated as anonymous.
 *     Failing closed matters more than availability for an auth primitive.
 */
export async function verifyAuth(request: NextRequest): Promise<AuthenticatedUser | null> {
  const token = getBearerToken(request);
  if (!token) return null;

  const dev = devUser(token);
  if (dev) return dev;

  const cached = VERIFY_CACHE.get(token);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }
  if (cached) VERIFY_CACHE.delete(token);

  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) {
    console.error(
      "[verifyAuth] NEXT_PUBLIC_FIREBASE_API_KEY is not set; rejecting the request (fail closed)."
    );
    cacheUser(token, null);
    return null;
  }

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken: token }),
        signal: AbortSignal.timeout(5_000),
      }
    );

    if (!res.ok) {
      const errorText = await res.text();
      console.warn(
        `[verifyAuth] Identity Toolkit rejected the token: ${res.status} ${errorText.slice(0, 200)}`
      );
      cacheUser(token, null);
      return null;
    }

    const data = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; displayName?: string }>;
    };
    const firebaseUser = data.users?.[0];
    if (!firebaseUser?.localId) {
      cacheUser(token, null);
      return null;
    }

    const user: AuthenticatedUser = {
      uid: firebaseUser.localId,
      email: firebaseUser.email,
      displayName: firebaseUser.displayName,
    };
    cacheUser(token, user);
    return user;
  } catch (error) {
    console.warn(
      "[verifyAuth] Token verification failed; treating request as anonymous (fail closed).",
      error instanceof Error ? error.message : error
    );
    cacheUser(token, null);
    return null;
  }
}

/**
 * Like `verifyAuth`, but for public read endpoints that merely want to know
 * whether the caller may manage the returned resources. Never throws and never
 * blocks a public read.
 */
export async function optionalAuth(request: NextRequest): Promise<AuthenticatedUser | null> {
  if (!request.headers.get("authorization")) return null;
  return verifyAuth(request);
}
