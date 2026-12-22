import { httpsCallable } from 'firebase/functions';
import { functions } from './firebase';
import { hostKind } from './hosts';

/** Who is asking: it decides which site the link in the email opens. */
export type ResetAudience = 'teacher' | 'student';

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
  /** The address itself was rejected (show it under the field). */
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

/** The student site resets for students; every other host (teachers, legacy, local) resets for teachers. */
export function defaultResetAudience(): ResetAudience {
  return hostKind() === 'student' ? 'student' : 'teacher';
}

/**
 * Asks the server to email a branded reset link (template `password_reset`, link on our own /reset/confirm page).
 * Never throws. Works for signed-out visitors.
 */
export async function requestPasswordResetEmail(
  email: string,
  audience: ResetAudience = defaultResetAudience()
): Promise<PasswordResetOutcome> {
  const send = httpsCallable<{ email: string; audience: ResetAudience; origin: string }, RequestResetResult>(
    functions,
    'requestPasswordReset'
  );
  try {
    const { data } = await send({ email: email.trim(), audience, origin: window.location.origin });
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
