import { initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  onAuthStateChanged,
  signInAnonymously,
  type Auth,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string | undefined,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string | undefined,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId,
);

let app: FirebaseApp | null = null;
let auth: Auth | null = null;
let db: Firestore | null = null;
let emulatorsConnected = false;

export function getFirebaseServices(): { app: FirebaseApp; auth: Auth; db: Firestore } {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase is not configured. Add VITE_FIREBASE_* variables to .env.local.');
  }

  if (!app) {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);

    if (
      import.meta.env.VITE_USE_FIREBASE_EMULATORS === 'true' &&
      !emulatorsConnected &&
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ) {
      connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      connectFirestoreEmulator(db, '127.0.0.1', 8080);
      emulatorsConnected = true;
    }
  }

  return { app, auth: auth!, db: db! };
}

let authInitPromise: Promise<string> | null = null;

/**
 * Transparently ensures an anonymous Firebase Auth session exists.
 * Persists across browser refreshes and phone lock/unlock so players and hosts reconnect seamlessly.
 */
export function ensureAnonymousUid(): Promise<string> {
  const { auth: firebaseAuth } = getFirebaseServices();
  if (firebaseAuth.currentUser) {
    return Promise.resolve(firebaseAuth.currentUser.uid);
  }
  if (authInitPromise) return authInitPromise;

  authInitPromise = new Promise<string>((resolve, reject) => {
    const unsubscribe = onAuthStateChanged(
      firebaseAuth,
      async (user) => {
        unsubscribe();
        if (user) {
          resolve(user.uid);
          return;
        }
        try {
          const cred = await signInAnonymously(firebaseAuth);
          resolve(cred.user.uid);
        } catch (err) {
          authInitPromise = null;
          reject(err);
        }
      },
      (err) => {
        unsubscribe();
        authInitPromise = null;
        reject(err);
      },
    );
  });

  return authInitPromise;
}
