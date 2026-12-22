import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';

interface RequestResetResult {
  ok: boolean;
  cooldownSeconds?: number;
}

export interface PasswordResetOutcome {
  ok: boolean;
  /** Arabic text ready to show on screen. */
  message: string;
  /** Seconds before another message may be requested. */
  retryAfterSeconds?: number;
  /** The address itself was rejected. */
  invalidEmail?: boolean;
}

/** Same wording whether or not the address has an account, so the form cannot be used to look addresses up. */
export const RESET_SENT_MESSAGE =
  'إذا كان هذا البريد مسجّلاً لدينا فسيصلك رابط تعيين كلمة المرور خلال دقائق. تفقّد الرسائل غير المرغوبة أيضاً.';

const HAS_ARABIC = /[\u0600-\u06FF]/;

function arabicMessage(err: unknown, fallback: string): string {
  const message = (err as { message?: unknown })?.message;
  return typeof message === 'string' && HAS_ARABIC.test(message) ? message : fallback;
}

/**
 * Asks the server to email a branded reset link (template `password_reset`). The link opens the teachers site's
 * /reset/confirm page, which works for every account of this Firebase project, platform admins included.
 * Never throws. Works for signed-out visitors.
 */
export async function requestPasswordResetEmail(email: string): Promise<PasswordResetOutcome> {
  const send = httpsCallable<{ email: string; audience: 'admin'; origin: string }, RequestResetResult>(
    functions,
    'requestPasswordReset'
  );
  try {
    const { data } = await send({ email: email.trim(), audience: 'admin', origin: window.location.origin });
    return { ok: true, message: RESET_SENT_MESSAGE, retryAfterSeconds: data.cooldownSeconds ?? 60 };
  } catch (err) {
    const e = err as { code?: string; details?: { retryAfterSeconds?: unknown } };
    const retry = typeof e?.details?.retryAfterSeconds === 'number' ? e.details.retryAfterSeconds : undefined;
    return {
      ok: false,
      invalidEmail: e?.code === 'functions/invalid-argument',
      retryAfterSeconds: retry,
      message: arabicMessage(err, 'تعذر إرسال رابط تعيين كلمة المرور الآن. تأكد من الاتصال وحاول مرة أخرى.'),
    };
  }
}
