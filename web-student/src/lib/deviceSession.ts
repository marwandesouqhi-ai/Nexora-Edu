import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { doc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions, PORTAL } from './firebase';

/**
 * Tells the server which browser is signed in (admin: "الأجهزة وسجل الدخول"), and signs out when that browser is stopped there.
 * One small call when the sign-in is new, then at most one an hour while the page is open. See functions/deviceSessions.js.
 * The same file is in web-admin, web-teacher and web-student: MUST stay identical.
 */
const DEVICE_KEY = 'nexora_device_id';
const HELLO_KEY = 'nexora_device_hello';
const HOUR = 3_600_000;

let memoryId = '';
function deviceId(): string {
  try {
    const saved = localStorage.getItem(DEVICE_KEY);
    if (saved && /^[a-f0-9]{24}$/.test(saved)) return saved;
  } catch {
    // storage is blocked: the id lives as long as the page
  }
  memoryId ||= Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    localStorage.setItem(DEVICE_KEY, memoryId);
  } catch {
    // as above
  }
  return memoryId;
}
/** The document of this browser for the signed-in account. */
export const currentSessionId = () => (auth.currentUser ? `${auth.currentUser.uid}_${deviceId()}` : null);

async function hello(leaving = false): Promise<{ ended?: boolean }> {
  const fn = httpsCallable<Record<string, unknown>, { ended?: boolean }>(functions, 'trackDeviceSession', { timeout: 15_000 });
  return (await fn({ deviceId: deviceId(), portal: PORTAL, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, touch: navigator.maxTouchPoints > 1, leaving })).data;
}

/** Changes with every sign-in, so signing in again is reported at once. */
const loginMark = (u: User) => `${u.uid}|${u.metadata.lastSignInTime ?? ''}`;
let lastHello: { mark: string; at: number } | null = null;
function saidHello(mark: string): boolean {
  try {
    lastHello = JSON.parse(localStorage.getItem(HELLO_KEY) || 'null') ?? lastHello;
  } catch {
    // keep what this page knows
  }
  return lastHello?.mark === mark && Date.now() - lastHello.at < HOUR;
}
function remember(mark: string) {
  lastHello = { mark, at: Date.now() };
  try {
    localStorage.setItem(HELLO_KEY, JSON.stringify(lastHello));
  } catch {
    // this page still remembers
  }
}

let started = false;
export function startDeviceSession(): void {
  if (started) return;
  started = true;
  let stop: (() => void) | null = null;
  let busy = false;

  const check = async () => {
    const user = auth.currentUser;
    if (!user || busy || saidHello(loginMark(user))) return;
    busy = true;
    try {
      const { ended } = await hello();
      if (auth.currentUser?.uid !== user.uid) return;
      if (ended) await signOut(auth);
      else remember(loginMark(user));
    } catch {
      // the log must never get in the way of using the site; it is tried again later
    } finally {
      busy = false;
    }
  };

  onAuthStateChanged(auth, async (user) => {
    stop?.();
    stop = null;
    if (!user) return;
    await check();
    const id = currentSessionId();
    // until the server knows this sign-in, the document may still describe an older, stopped one
    if (auth.currentUser?.uid !== user.uid || !id || stop || !saidHello(loginMark(user))) return;
    stop = onSnapshot(
      doc(db, 'device_sessions', id),
      (snap) => {
        // a copy kept from an earlier sign-in must not sign this one out
        if (!snap.metadata.fromCache && snap.data()?.active === false && snap.data()?.endedBy === 'ADMIN') void signOut(auth);
      },
      () => undefined
    );
  });
  setInterval(() => document.visibilityState === 'visible' && void check(), 5 * 60_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void check());
}

/** Signing out by hand: written in the log first, but it never waits long for it. */
export async function signOutHere(): Promise<void> {
  if (auth.currentUser) await Promise.race([hello(true).catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]);
  await signOut(auth);
}
