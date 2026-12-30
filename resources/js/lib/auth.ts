/**
 * What the Notes screens use to sign in: Supabase when it is configured,
 * otherwise the demo accounts in config/demo.php when the server offers them
 * (local setups only).
 */
import { AuthClient, isAuthError, type User as SupabaseUser } from "@supabase/auth-js";

export interface User {
  uid: string;
  email: string | null;
  displayName: string | null;
}

type DemoSession = { uid: string; email: string; displayName: string; token: string };

const STORAGE_KEY = "fec-demo-session";
const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? "").replace(/\/(rest\/v1\/?)?$/, "");
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? "";

const listeners = new Set<(user: User | null) => void>();
let user: User | null = null;
let ready = false;
let demoToken: string | null = null;
let client: InstanceType<typeof AuthClient> | null = null;
let started = false;

const MESSAGES: Record<string, string> = {
  invalid_credentials: "Invalid email or password. Please try again.",
  email_not_confirmed: "Confirm your email first. Enter the code we sent you, or ask for a new one.",
  otp_expired: "That code is wrong or has expired. Check it, or ask for a new one.",
  user_already_exists: "This email already has an account. Sign in instead.",
  email_exists: "This email already has an account. Sign in instead.",
  email_provider_disabled: "Email sign-in is turned off in Supabase.",
  signup_disabled: "Registration is closed.",
  email_address_not_authorized: "The confirmation email could not be sent. Please tell an administrator.",
  over_email_send_rate_limit: "Too many emails were sent. Wait a while and try again.",
  over_request_rate_limit: "Too many attempts. Wait a few minutes and try again.",
};

/** An error whose message can be shown to the person signing in. */
export class SignInError extends Error {
  constructor(message: string, readonly needsConfirmation = false) {
    super(message);
  }
}

function check(error: unknown): void {
  if (!error) return;
  const code = isAuthError(error) ? error.code : undefined;
  const fallback = error instanceof Error ? error.message : "An authentication error occurred";
  throw new SignInError(MESSAGES[code ?? ""] ?? fallback, code === "email_not_confirmed");
}

function setUser(next: User | null) {
  ready = true;
  // Token refreshes repeat the same person; keep the object so screens do not reload.
  const same = user && next && user.uid === next.uid && user.email === next.email && user.displayName === next.displayName;
  if (!same) user = next;
  listeners.forEach((listener) => listener(user));
}

function setDemoSession(session: DemoSession | null) {
  demoToken = session?.token ?? null;
  if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  else localStorage.removeItem(STORAGE_KEY);
  setUser(session && { uid: session.uid, email: session.email, displayName: session.displayName });
}

const fromSupabase = (account: SupabaseUser): User => ({
  uid: account.id,
  email: account.email ?? null,
  displayName: account.user_metadata?.full_name || null,
});

/** Restores the saved session once, in the browser only. */
function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  if (SUPABASE_URL && SUPABASE_KEY) {
    client = new AuthClient({
      url: `${SUPABASE_URL}/auth/v1`,
      headers: { apikey: SUPABASE_KEY },
      storageKey: "fec-auth",
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true, // the link in the confirmation email signs in
    });
    client.onAuthStateChange((_event, session) => setUser(session ? fromSupabase(session.user) : null));
  } else if (hasDemo()) {
    try {
      setDemoSession(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
    } catch {
      setDemoSession(null);
    }
  } else {
    setUser(null); // sign-in is not set up: browse signed out
  }
}

const hasDemo = () => document.querySelector('meta[name="demo-sign-in"]') !== null;

export const getCurrentUser = (): User | null => user;

export async function getAccessToken(): Promise<string | null> {
  if (!client) return demoToken;
  return (await client.getSession()).data.session?.access_token ?? null;
}

/** Calls back with the current person, then on every change. */
export function onUserChange(listener: (user: User | null) => void): () => void {
  start();
  listeners.add(listener);
  if (ready) listener(user);
  return () => {
    listeners.delete(listener);
  };
}

export async function signIn(email: string, password: string): Promise<void> {
  start();
  if (client) {
    check((await client.signInWithPassword({ email, password })).error);
    return;
  }
  if (!hasDemo()) throw new SignInError("Sign-in is not set up on this site yet.");
  const res = await fetch("/api/demo-sign-in", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  }).then((r) => r.json());
  if (!res.success) throw new SignInError(res.error);
  setDemoSession(res.data);
}

const emailRedirectTo = () => `${window.location.origin}/notes`;

/** Returns false when the email must be confirmed before signing in. */
export async function register(email: string, password: string, name: string): Promise<boolean> {
  start();
  if (!client) {
    throw new SignInError(hasDemo()
      ? "Registration needs Supabase. Sign in with one of the demo accounts in config/demo.php."
      : "Sign-in is not set up on this site yet.");
  }
  const { data, error } = await client.signUp({
    email,
    password,
    options: { data: { full_name: name.trim() }, emailRedirectTo: emailRedirectTo() },
  });
  check(error);
  return data.session !== null;
}

/** Confirms the address with the code from the email, which also signs in. */
export async function confirmEmail(email: string, code: string): Promise<void> {
  if (client) check((await client.verifyOtp({ type: "email", email, token: code })).error);
}

export async function resendConfirmation(email: string): Promise<void> {
  if (client) check((await client.resend({ type: "signup", email, options: { emailRedirectTo: emailRedirectTo() } })).error);
}

export async function signOut(): Promise<void> {
  if (client) check((await client.signOut({ scope: "local" })).error);
  else setDemoSession(null);
}
