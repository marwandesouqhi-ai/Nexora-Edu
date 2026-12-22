import type { User } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from './firebase';

/** Who the message is for: it decides which site the link in the email opens. */
export type VerificationAudience = 'teacher' | 'student';

interface SendVerificationResult {
  ok: boolean;
  alreadyVerified: boolean;
  cooldownSeconds?: number;
}

export interface VerificationOutcome {
  ok: boolean;
  /** Arabic text ready to show on screen. */
  message: string;
  /** Seconds before another message may be requested. */
  retryAfterSeconds?: number;
  alreadyVerified?: boolean;
}

const HAS_ARABIC = /[\u0600-\u06FF]/;

function arabicMessage(err: unknown, fallback: string): string {
  const message = (err as { message?: unknown })?.message;
  return typeof message === 'string' && HAS_ARABIC.test(message) ? message : fallback;
}

/** Asks the server to email a fresh verification link to the signed-in account. Never throws. */
export async function requestVerificationEmail(audience: VerificationAudience): Promise<VerificationOutcome> {
  const send = httpsCallable<{ audience: VerificationAudience; origin: string }, SendVerificationResult>(
    functions,
    'sendVerificationEmail'
  );
  try {
    const { data } = await send({ audience, origin: window.location.origin });
    if (data.alreadyVerified) {
      return { ok: true, alreadyVerified: true, message: 'بريدك الإلكتروني مفعّل بالفعل.' };
    }
    return {
      ok: true,
      message: 'أرسلنا رسالة التفعيل. افتح بريدك (وتفقد الرسائل غير المرغوبة) واضغط على رابط التفعيل.',
      retryAfterSeconds: data.cooldownSeconds ?? 60,
    };
  } catch (err) {
    const details = (err as { details?: { retryAfterSeconds?: unknown } })?.details;
    const retry = typeof details?.retryAfterSeconds === 'number' ? details.retryAfterSeconds : undefined;
    return {
      ok: false,
      message: arabicMessage(err, 'تعذر إرسال رسالة التفعيل الآن. تأكد من الاتصال وحاول مرة أخرى.'),
      retryAfterSeconds: retry,
    };
  }
}

/**
 * Re-reads the account from Auth and, once the address is confirmed, refreshes the ID token so Firestore rules and
 * callable functions see email_verified = true. Resolves false while the address is still unconfirmed.
 */
export async function refreshVerifiedState(user: User): Promise<boolean> {
  await user.reload();
  if (!user.emailVerified) return false;
  await user.getIdToken(true);
  return true;
}

/** True when a callable refused the request because the caller has not confirmed their email address yet. */
export function isEmailNotVerifiedError(err: unknown): boolean {
  const e = err as { code?: string; details?: { reason?: string } } | null;
  return Boolean(e && e.code === 'functions/failed-precondition' && e.details?.reason === 'email-not-verified');
}

/**
 * Runs a student action that needs a confirmed address. When the server says it is not confirmed, the account may
 * simply have been verified in another tab (the token in this tab is stale): refresh once and try again.
 */
export async function withVerifiedEmailRetry<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    if (!isEmailNotVerifiedError(err)) throw err;
    const current = auth.currentUser;
    const nowVerified = current ? await refreshVerifiedState(current).catch(() => false) : false;
    if (!nowVerified) throw err;
    return run();
  }
}
