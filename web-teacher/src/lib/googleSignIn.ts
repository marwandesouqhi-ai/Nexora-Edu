import { GoogleAuthProvider, linkWithCredential, signInWithPopup, signInWithRedirect, type AuthCredential, type AuthError, type User, type UserCredential } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from './firebase';
import { authErrorCode, authErrorMessage } from './authErrors';

const PORTAL = 'teacher';

// Google refuses to sign anyone in inside these apps' own browser windows, with a window or without one.
const IN_APP_BROWSER = /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|BytedanceWebview|Snapchat|Line\/|; wv\)/i;
const IN_APP = 'app/in-app-browser';

const PERSON_CLOSED_IT = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request']);
/** The window could not open here, but going to Google in this tab still works. */
const NEEDS_REDIRECT = new Set(['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment']);

/** What to tell the person when Google sign-in did not finish. */
export const googleErrorMessage = (e: unknown): string =>
  authErrorCode(e) === IN_APP
    ? 'جوجل مش بيسمح بالدخول من المتصفح اللي جوه التطبيق ده. افتح القايمة واختار «فتح في المتصفح»، أو انسخ اللينك وافتحه في كروم أو سفاري.'
    : authErrorCode(e) === 'auth/user-disabled'
      ? 'الحساب ده موقوف. تواصل مع الدعم.'
      : authErrorMessage(e, 'تعذر الدخول بحساب جوجل. جرّب تاني، أو ادخل بالإيميل وكلمة المرور.');

/** Lets the owner see in the security log why Google sign-in fails. No personal data is sent. */
function report(code: string) {
  if (PERSON_CLOSED_IT.has(code)) return;
  httpsCallable(functions, 'reportLoginFailure')({ portal: PORTAL, provider: 'google', code }).catch(() => undefined);
}

/** The Google account of someone whose address already has an account: joined to it at their next sign-in with the password. */
let waiting: { email: string; credential: AuthCredential } | null = null;

export async function linkWaitingGoogle(user: User): Promise<void> {
  if (!waiting || waiting.email !== user.email?.toLowerCase()) return;
  const { credential } = waiting;
  waiting = null;
  // they are signed in either way
  await linkWithCredential(user, credential).catch(() => undefined);
}

/** Opens Google's window. Resolves null when the whole tab goes to Google instead: the person comes back signed in. */
export async function signInWithGoogle(): Promise<UserCredential | null> {
  if (IN_APP_BROWSER.test(navigator.userAgent)) {
    report(IN_APP);
    throw Object.assign(new Error('in-app browser'), { code: IN_APP });
  }
  auth.languageCode = 'ar';
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    return await signInWithPopup(auth, provider);
  } catch (e) {
    const code = authErrorCode(e);
    // Browsers keep the answer of a redirect only when the sign-in pages are on this same address.
    if (NEEDS_REDIRECT.has(code) && auth.config.authDomain === window.location.hostname) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    if (code === 'auth/account-exists-with-different-credential') {
      const credential = GoogleAuthProvider.credentialFromError(e as AuthError);
      const email = (e as AuthError).customData?.email;
      if (credential && email) waiting = { email: email.toLowerCase(), credential };
    }
    report(code);
    throw e;
  }
}
