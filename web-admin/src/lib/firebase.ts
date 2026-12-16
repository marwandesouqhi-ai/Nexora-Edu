import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth } from 'firebase/auth';
import { getFunctions } from 'firebase/functions';
import {
  connectFirestoreEmulator,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';

export const FIRESTORE_DATABASE_ID =
  import.meta.env.VITE_FIREBASE_DATABASE_ID ||
  'ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633';

export const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'AIzaSyAr59pYtBzZJ9g90LSaztmgtnzJfbOAz2I',
  authDomain:
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'gen-lang-client-0125290990.firebaseapp.com',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'gen-lang-client-0125290990',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'gen-lang-client-0125290990.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '980653542081',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:980653542081:web:0f4a4d9e9e814fe3aa3ff5b6',
};

// The owner console and the teacher portal are two separate standalone web apps.
// Each uses its own named Firebase app so sessions never mix, even on the same origin.
export type PortalKind = 'teacher' | 'admin';


export const PORTAL: PortalKind = 'admin';

export const app = initializeApp(firebaseConfig, 'nexora-admin');
export const auth = getAuth(app);
export const functions = getFunctions(app, 'europe-west2');

export const db = initializeFirestore(
  app,
  {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  },
  FIRESTORE_DATABASE_ID
);

if (import.meta.env.VITE_USE_EMULATORS === 'true') {
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', Number(import.meta.env.VITE_FIRESTORE_EMULATOR_PORT || 8086));
}
