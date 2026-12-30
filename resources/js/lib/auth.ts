/**
 * What the Notes screens use to sign in: Firebase when it is configured,
 * otherwise the demo accounts in config/demo.php when the server offers them
 * (local setups only). Same names and shapes as "firebase/auth".
 */
import * as firebase from "firebase/auth";
import type { Auth, User } from "firebase/auth";
import { getFirebaseAuth as getRealAuth, isFirebaseConfigured } from "./firebase";

export type { User };

type DemoSession = { uid: string; email: string; displayName: string; token: string };

const STORAGE_KEY = "fec-demo-session";
const listeners = new Set<(user: User | null) => void>();
const demoAuth = { currentUser: null as User | null };
let restored = false;

const isDemo = (auth: Auth) => (auth as unknown) === demoAuth;

function setSession(session: DemoSession | null) {
  demoAuth.currentUser = session
    ? ({
        uid: session.uid,
        email: session.email,
        displayName: session.displayName,
        getIdToken: async () => session.token,
      } as User)
    : null;
  if (session) localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  else localStorage.removeItem(STORAGE_KEY);
  listeners.forEach((listener) => listener(demoAuth.currentUser));
}

export function getFirebaseAuth(): Auth | null {
  if (isFirebaseConfigured) return getRealAuth();
  if (typeof document === "undefined" || !document.querySelector('meta[name="demo-sign-in"]')) return null;
  if (!restored) {
    restored = true;
    try {
      setSession(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
    } catch {
      setSession(null);
    }
  }
  return demoAuth as unknown as Auth;
}

export function onAuthStateChanged(auth: Auth, listener: (user: User | null) => void): () => void {
  if (!isDemo(auth)) return firebase.onAuthStateChanged(auth, listener);
  listeners.add(listener);
  listener(demoAuth.currentUser);
  return () => {
    listeners.delete(listener);
  };
}

export async function signInWithEmailAndPassword(auth: Auth, email: string, password: string): Promise<void> {
  if (!isDemo(auth)) {
    await firebase.signInWithEmailAndPassword(auth, email, password);
    return;
  }
  const res = await fetch("/api/demo-sign-in", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  }).then((r) => r.json());
  if (!res.success) throw new Error(res.error);
  setSession(res.data);
}

export async function createUserWithEmailAndPassword(auth: Auth, email: string, password: string) {
  if (isDemo(auth)) {
    throw new Error("Registration needs Firebase. Sign in with one of the demo accounts in config/demo.php.");
  }
  return firebase.createUserWithEmailAndPassword(auth, email, password);
}

export async function signOut(auth: Auth): Promise<void> {
  if (isDemo(auth)) setSession(null);
  else await firebase.signOut(auth);
}

export const updateProfile = firebase.updateProfile;
