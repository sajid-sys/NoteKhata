import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";

const firebaseConfig = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

// Initialize lazily, on first use, not at import time. getAuth() validates
// the API key immediately, so an eager init crashes `next build` prerendering
// whenever the Firebase env vars are absent.
export function getFirebaseApp(): FirebaseApp {
  return getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
}

/** True when the NEXT_PUBLIC_FIREBASE_* env vars are present. */
export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId
);

/**
 * Returns the Auth instance, or null when Firebase is not configured or
 * fails to initialize. Callers must treat null as "signed out, login
 * unavailable" so the Notes UI keeps working without Firebase.
 */
export function getFirebaseAuth(): Auth | null {
  if (!isFirebaseConfigured) return null;
  try {
    return getAuth(getFirebaseApp());
  } catch (err) {
    console.error("Firebase Auth failed to initialize:", err);
    return null;
  }
}
