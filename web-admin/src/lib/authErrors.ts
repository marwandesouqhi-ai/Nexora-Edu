import { WEAK_PASSWORD } from './passwordRule';

/** One wording for a wrong password, an address without an account and a stopped account: the form cannot be used to look addresses up. */
const WRONG = 'البريد الإلكتروني أو كلمة المرور غير صحيحة. لو متأكد منهم، جرّب «نسيت الباسورد» أو كلّم الدعم.';

const MESSAGES: Record<string, string> = {
  'auth/invalid-credential': WRONG,
  'auth/invalid-login-credentials': WRONG,
  'auth/wrong-password': WRONG,
  'auth/user-not-found': WRONG,
  'auth/user-disabled': WRONG,
  'auth/invalid-email': 'اكتب بريد إلكتروني صحيح.',
  'auth/missing-password': 'اكتب كلمة المرور.',
  'auth/email-already-in-use': 'الإيميل ده عنده حساب بالفعل. ادخل بيه، أو دوس «نسيت الباسورد».',
  'auth/weak-password': WEAK_PASSWORD,
  'auth/password-does-not-meet-requirements': WEAK_PASSWORD,
  'auth/quota-exceeded': 'وصلنا لأقصى عدد رسايل نقدر نبعتها دلوقتي. جرّب تاني بعد ساعة.',
  'auth/too-many-requests': 'محاولات كتير ورا بعض. استنى كام دقيقة وجرّب تاني.',
  'auth/network-request-failed': 'الإنترنت قطع. راجع الاتصال وجرّب تاني.',
  'auth/popup-closed-by-user': 'اتقفلت نافذة جوجل قبل ما تكمّل. جرّب تاني واختار حسابك.',
  'auth/cancelled-popup-request': 'اتقفلت نافذة جوجل قبل ما تكمّل. جرّب تاني واختار حسابك.',
  'auth/popup-blocked': 'المتصفح منع نافذة جوجل. اسمح بالنوافذ المنبثقة وجرّب تاني.',
  'auth/account-exists-with-different-credential': 'الإيميل ده عنده حساب بطريقة دخول تانية. ادخل بالإيميل وكلمة المرور مرة واحدة، وهنربط حساب جوجل بيه.',
  'auth/requires-recent-login': 'سجّل الدخول من جديد وجرّب تاني.',
  'auth/expired-action-code': 'الرابط ده مدته خلصت. اطلب رابط جديد.',
  'auth/invalid-action-code': 'الرابط ده اتستخدم قبل كده، أو مش كامل. اطلب رابط جديد.',
};

export const authErrorCode = (e: unknown): string => (e as { code?: string } | null)?.code ?? '';

/** What to tell the person, in Arabic, for any error of Firebase Authentication. */
export const authErrorMessage = (e: unknown, fallback = 'حصلت مشكلة. راجع البيانات والإنترنت وجرّب تاني.'): string => MESSAGES[authErrorCode(e)] ?? fallback;
