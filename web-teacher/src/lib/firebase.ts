import type { FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, browserPopupRedirectResolver, connectAuthEmulator, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth';
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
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
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'nexora-edu-app.web.app',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'gen-lang-client-0125290990',
  storageBucket:
    import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'gen-lang-client-0125290990.firebasestorage.app',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '980653542081',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:980653542081:web:61b53c859f4cecddace240',
};

// The owner console and the teacher portal are two separate standalone web apps.
// Each uses its own named Firebase app so sessions never mix, even on the same origin.
export type PortalKind = 'teacher' | 'admin';


export const PORTAL: PortalKind = 'teacher';

export const app = initializeApp(firebaseConfig, '[DEFAULT]');

/** Off until the steps in docs/security-rollout.md are done; then VITE_APP_CHECK=true in .env.production of the three sites. */
const APP_CHECK_ENABLED = import.meta.env.VITE_APP_CHECK === 'true';

// App Check: proves requests come from our published sites. The reCAPTCHA key is public and
// only works on these hosts, so local development and the emulators skip it.
/** Every Firebase app that talks to the backend needs this, including short-lived secondary ones. */
export function attachAppCheck(target: FirebaseApp): void {
  if (!APP_CHECK_ENABLED) return;
  // Local emulator mode: no App Check at all.
  if (import.meta.env.VITE_USE_EMULATORS === 'true') return;
  if (typeof window !== 'undefined' && /^((www|teachers|platform-admin)\.)?nexoraedu\.app$|^nexora-edu-(app|teachers|admin)\.(web\.app|firebaseapp\.com)$/.test(window.location.hostname)) {
    initializeAppCheck(target, {
      provider: new ReCaptchaEnterpriseProvider('6LdzmUkuAAAAAExLPwN_ENocA_NVXMdVtPoNRrtF'),
      isTokenAutoRefreshEnabled: true,
    });
    return;
  }
  // Local dev only: lets localhost pass App Check enforcement. Never runs in production builds.
  const debugToken = import.meta.env.DEV ? import.meta.env.VITE_APPCHECK_DEBUG_TOKEN : undefined;
  if (typeof window !== 'undefined' && debugToken) {
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
      debugToken === 'true' ? true : debugToken;
    initializeAppCheck(target, {
      provider: new ReCaptchaEnterpriseProvider('6LdzmUkuAAAAAExLPwN_ENocA_NVXMdVtPoNRrtF'),
      isTokenAutoRefreshEnabled: true,
    });
  }
}
attachAppCheck(app);
// Signed in until they sign out, also after the browser is closed. The second place is where sessions were kept before:
// Firebase finds them there and moves them, so nobody is signed out by this.
export const auth = initializeAuth(app, {
  persistence: [browserLocalPersistence, indexedDBLocalPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});
export const storage = getStorage(app);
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
  connectStorageEmulator(storage, '127.0.0.1', 9199);
  connectFunctionsEmulator(functions, '127.0.0.1', 5001);
}

// Every page that signs people in loads this file: from here the signed-in browser is reported to the server.
void import('./deviceSession').then((m) => m.startDeviceSession()).catch(() => undefined);
