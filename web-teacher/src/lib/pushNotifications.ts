import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { getMessaging, getToken, isSupported, onMessage } from 'firebase/messaging';
import { app, db } from './firebase';

export interface PushContext {
  uid: string;
  role: 'TEACHER' | 'ASSISTANT';
  ownerUid: string;
}

const DEFAULT_VAPID_KEY =
  'BMgsEcJAejXT0VMd6bzaABaE3vQYNlBvGFM9AkGdq462csZNCwkk1RBDlEh0PCLgMKTLOdPwA9l5Xqfm60m6K10';

export const VAPID_KEY = (
  (import.meta.env.VITE_FIREBASE_VAPID_KEY as string | undefined) || DEFAULT_VAPID_KEY
).trim();

const DEVICE_ID_STORAGE_KEY = 'nexora_push_device_id';

export function hasVapidKey(): boolean {
  return VAPID_KEY.length > 0;
}

function getOrCreateDeviceId(): string {
  const randomAlnum = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) =>
      'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'[b % 62]
    ).join('');

  try {
    const existing = localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9]{8,24}$/.test(existing)) return existing;
    const fresh = randomAlnum();
    localStorage.setItem(DEVICE_ID_STORAGE_KEY, fresh);
    return fresh;
  } catch {
    return randomAlnum();
  }
}

export async function registerPushToken(
  ctx: PushContext
): Promise<{ ok: boolean; reason?: string }> {
  if (typeof window === 'undefined' || !('Notification' in window) || !('serviceWorker' in navigator)) {
    return { ok: false, reason: 'unsupported' };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, reason: 'permission-not-granted' };
  }
  if (!VAPID_KEY) {
    return { ok: false, reason: 'missing-vapid' };
  }
  const supported = await isSupported().catch(() => false);
  if (!supported) {
    return { ok: false, reason: 'messaging-unsupported' };
  }

  try {
    const reg = await navigator.serviceWorker.ready;
    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: VAPID_KEY,
      serviceWorkerRegistration: reg,
    });
    if (!token) {
      return { ok: false, reason: 'empty-token' };
    }

    const deviceId = getOrCreateDeviceId();
    const tokenDocId = `${ctx.uid}_${deviceId}`;
    await setDoc(doc(db, 'push_tokens', tokenDocId), {
      uid: ctx.uid,
      token,
      role: ctx.role,
      ownerUid: ctx.ownerUid,
      userAgent: navigator.userAgent.slice(0, 200),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'token-error',
    };
  }
}

export function subscribeForegroundPush(
  onReceive: (payload: { title: string; body: string; url?: string }) => void
): () => void {
  let active = true;
  let unsub: (() => void) | null = null;

  void isSupported()
    .then((ok) => {
      if (!ok || !active) return;
      const messaging = getMessaging(app);
      unsub = onMessage(messaging, (msg) => {
        const title = msg.data?.title || msg.notification?.title || 'Nexora Edu';
        const body = msg.data?.body || msg.notification?.body || '';
        const url = msg.data?.url;
        if (title || body) {
          onReceive({ title, body, url });
        }
      });
    })
    .catch(() => undefined);

  return () => {
    active = false;
    if (unsub) unsub();
  };
}
