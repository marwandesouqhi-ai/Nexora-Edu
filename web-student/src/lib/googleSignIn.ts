import { GoogleAuthProvider, signInWithPopup, signInWithRedirect, type UserCredential } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from './firebase';

// Google refuses to sign anyone in inside these apps' own browser windows.
const IN_APP_BROWSER = /FBAN|FBAV|FB_IAB|Instagram|TikTok|musical_ly|BytedanceWebview|Snapchat|Line\/|; wv\)/i;

const MESSAGES: Record<string, string> = {
  'app/in-app-browser': 'جوجل مش بيسمح بالدخول من المتصفح اللي جوه التطبيق ده. افتح القايمة واختار «فتح في المتصفح»، أو انسخ اللينك وافتحه في كروم أو سفاري.',
  'auth/popup-closed-by-user': 'اتقفلت نافذة جوجل قبل ما تكمّل. جرّب تاني واختار حسابك.',
  'auth/cancelled-popup-request': 'اتقفلت نافذة جوجل قبل ما تكمّل. جرّب تاني واختار حسابك.',
  'auth/popup-blocked': 'المتصفح منع نافذة جوجل. اسمح بالنوافذ المنبثقة وجرّب تاني.',
  'auth/network-request-failed': 'الاتصال بجوجل اتقطع. راجع الإنترنت وجرّب تاني.',
  'auth/user-disabled': 'الحساب ده موقوف. تواصل مع الدعم.',
  'auth/too-many-requests': 'محاولات كتير. استنى شوية وجرّب تاني.',
};
const PERSON_CLOSED_IT = new Set(['auth/popup-closed-by-user', 'auth/cancelled-popup-request']);
/** The window could not open here, but going to Google in this tab still works. */
const NEEDS_REDIRECT = new Set(['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment']);

const codeOf = (e: unknown) => (e as { code?: string })?.code ?? '';

/** What to tell the student when Google sign-in did not finish. */
export const googleErrorMessage = (e: unknown): string =>
  MESSAGES[codeOf(e)] ?? 'تعذر الدخول بحساب جوجل. جرّب تاني، أو ادخل بالإيميل وكلمة المرور.';

/** Lets the owner see in the security log why Google sign-in fails. No personal data is sent. */
function report(code: string) {
  if (PERSON_CLOSED_IT.has(code)) return;
  httpsCallable(functions, 'reportLoginFailure')({ portal: 'student', code }).catch(() => undefined);
}

/** Opens Google's window. Resolves null when the whole tab goes to Google instead: the student comes back signed in. */
export async function signInWithGoogle(): Promise<UserCredential | null> {
  if (IN_APP_BROWSER.test(navigator.userAgent)) {
    report('app/in-app-browser');
    throw Object.assign(new Error('in-app browser'), { code: 'app/in-app-browser' });
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    return await signInWithPopup(auth, provider);
  } catch (e) {
    const code = codeOf(e);
    // Browsers keep the answer of a redirect only when the sign-in pages are on this same address.
    if (NEEDS_REDIRECT.has(code) && auth.config.authDomain === window.location.hostname) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    report(code);
    throw e;
  }
}
