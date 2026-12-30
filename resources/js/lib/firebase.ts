import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// Initialize lazily, on first use, not at import time. getAuth() validates
// the API key immediately, so an eager init crashes the build-time prerender
// whenever the Firebase env vars are absent.
export function getFirebaseApp(): FirebaseApp {
  return getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
}

/** True when the VITE_FIREBASE_* env vars are present. */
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
