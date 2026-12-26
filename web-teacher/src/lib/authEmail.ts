import { sendEmailVerification, sendPasswordResetEmail, type ActionCodeSettings } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from './firebase';
import { authErrorCode, authErrorMessage } from './authErrors';

/**
 * The only two emails of the platform. Firebase Authentication sends them; the server only gives the turn first
 * (functions/authEmails.js: one a minute, five an hour for an address). Same file in the three sites.
 */
export type Portal = 'student' | 'teacher' | 'admin';

export interface SendOutcome {
  ok: boolean;
  /** Arabic text ready to show on screen. */
  message: string;
  /** Seconds before another message may be requested. */
  retryAfterSeconds?: number;
  alreadyVerified?: boolean;
  /** The address itself was rejected (show it under the field). */
  invalidEmail?: boolean;
}

export const RESEND_COOLDOWN_SECONDS = 60;
export const VERIFY_SENT_MESSAGE = 'بعتنالك رابط على إيميلك. افتحه ودوس على الرابط، وهنكمّل لوحدنا.';
/** Same wording whether or not the address has an account, so the form cannot be used to look addresses up. */
export const RESET_SENT_MESSAGE = 'لو الإيميل ده مسجّل عندنا، هيوصلك رابط تغيير كلمة المرور خلال دقايق. مش لاقيه؟ بص في Spam.';

/** The page the links open (AuthActionPage of the student site). `next` is a name from a fixed list, never an address. */
function actionSettings(portal: Portal): ActionCodeSettings {
  const { hostname, port } = window.location;
  // the local sites sit side by side: the student one has the port that ends with 5
  const origin = /^(localhost|127\.0\.0\.1)$/.test(hostname) ? `http://${hostname}:${port.slice(0, -1)}5` : 'https://nexoraedu.app';
  return { url: `${origin}/auth/action?next=${portal}`, handleCodeInApp: true };
}

interface Turn {
  ok: boolean;
  alreadyVerified?: boolean;
  cooldownSeconds?: number;
}
const claim = async (data: { type: 'verify' | 'reset'; portal: Portal; email?: string }) => (await httpsCallable<typeof data, Turn>(functions, 'claimAuthEmail')(data)).data;

function refused(e: unknown): SendOutcome {
  const err = e as { message?: string; details?: { retryAfterSeconds?: unknown } };
  const retry = Number(err?.details?.retryAfterSeconds);
  const code = authErrorCode(e);
  return {
    ok: false,
    invalidEmail: code === 'functions/invalid-argument' || code === 'auth/invalid-email',
    retryAfterSeconds: retry > 0 ? retry : undefined,
    // the server's own refusals are written in Arabic already
    message: code.startsWith('functions/') && /[\u0600-\u06FF]/.test(err?.message ?? '') ? (err.message as string) : authErrorMessage(e, 'تعذر إرسال الرسالة دلوقتي. راجع الإنترنت وجرّب تاني.'),
  };
}

/** Sends the confirmation link to the signed-in account. Never throws. */
export async function requestVerificationEmail(portal: Portal): Promise<SendOutcome> {
  try {
    const user = auth.currentUser;
    if (!user) throw { code: 'auth/requires-recent-login' };
    const turn = await claim({ type: 'verify', portal });
    if (turn.alreadyVerified) return { ok: true, alreadyVerified: true, message: 'إيميلك متفعّل بالفعل.' };
    auth.languageCode = 'ar';
    await sendEmailVerification(user, actionSettings(portal));
    return { ok: true, message: VERIFY_SENT_MESSAGE, retryAfterSeconds: turn.cooldownSeconds };
  } catch (e) {
    return refused(e);
  }
}

/** Sends the "new password" link. Works for signed-out visitors, never throws, and never says if the address has an account. */
export async function requestPasswordResetEmail(email: string, portal: Portal): Promise<SendOutcome> {
  const address = email.trim();
  try {
    const turn = await claim({ type: 'reset', portal, email: address });
    auth.languageCode = 'ar';
    await sendPasswordResetEmail(auth, address, actionSettings(portal)).catch((e) => {
      if (authErrorCode(e) !== 'auth/user-not-found') throw e;
    });
    return { ok: true, message: RESET_SENT_MESSAGE, retryAfterSeconds: turn.cooldownSeconds };
  } catch (e) {
    return refused(e);
  }
}
