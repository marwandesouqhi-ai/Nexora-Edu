import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { httpsCallable } from 'firebase/functions';
import { app, functions } from './firebase';
import { VAPID_KEY } from './pushNotifications';
import { signOutHere } from './deviceSession';

/**
 * Alerts on this device for a student or parent: group messages (functions/groupMessages.js) and live lessons.
 * The service worker shows them, so they arrive when no page is open.
 */
const DEVICE_KEY = 'nexora_stu_push_did';
/** Set while alerts are on here: the account, its records and the token the server was last told about. */
const STATE_KEY = 'nexora_account_push';

const read = (key: string) => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};
const write = (key: string, value: string) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // storage is off: the alerts still work, they are only registered again next time
  }
};

export function pushDeviceId(): string {
  const saved = read(DEVICE_KEY);
  if (saved) return saved;
  const fresh = Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, '0')).join('');
  write(DEVICE_KEY, fresh);
  return fresh;
}

export const pushPossible = () => typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;

/** The push address of this browser. Throws a message for the user when it cannot be had. */
export async function browserPushToken(): Promise<string> {
  if (!pushPossible() || !VAPID_KEY || !(await isSupported().catch(() => false))) throw new Error('الإشعارات مش مدعومة على المتصفح ده. على الآيفون ثبّت الموقع على الشاشة الرئيسية الأول.');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('الإشعارات مقفولة. اسمح بيها من إعدادات المتصفح وجرّب تاني.');
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((r) => setTimeout(() => r(null), 10_000))]);
  if (!reg) throw new Error('تعذر تفعيل الإشعارات دلوقتي. حدّث الصفحة وجرّب تاني.');
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  if (!token) throw new Error('تعذر تفعيل الإشعارات دلوقتي. جرّب تاني.');
  return token;
}

const register = httpsCallable<{ deviceId: string; token?: string; off?: boolean }, { ok: boolean; records: number }>(functions, 'registerAccountPush', { timeout: 20_000 });
const stateOf = (uid: string, recordIds: string[], token: string) => JSON.stringify([uid, [...recordIds].sort(), token]);

export function accountPushOn(uid: string): boolean {
  return pushPossible() && Notification.permission === 'granted' && read(STATE_KEY).startsWith(JSON.stringify([uid]).slice(0, -1));
}
export async function enableAccountPush(uid: string, recordIds: string[]): Promise<void> {
  const token = await browserPushToken();
  const state = stateOf(uid, recordIds, token);
  if (read(STATE_KEY) === state) return; // nothing new to tell the server
  await register({ deviceId: pushDeviceId(), token });
  write(STATE_KEY, state);
}
export async function disableAccountPush(): Promise<void> {
  await register({ deviceId: pushDeviceId(), off: true });
  write(STATE_KEY, '');
}

/** Signing out by hand also stops the alerts here: the next person on this device must not get them. */
export async function signOutAccount(): Promise<void> {
  if (read(STATE_KEY)) {
    await Promise.race([disableAccountPush().catch(() => undefined), new Promise((r) => setTimeout(r, 2500))]);
    write(STATE_KEY, '');
  }
  await signOutHere();
}
