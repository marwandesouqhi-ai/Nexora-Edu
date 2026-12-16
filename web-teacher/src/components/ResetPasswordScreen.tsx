import { useEffect, useState, type FormEvent } from 'react';
import {
  confirmPasswordReset,
  sendPasswordResetEmail,
  verifyPasswordResetCode,
} from 'firebase/auth';
import { ArrowRight, CheckCircle2, KeyRound, Moon, Sun } from 'lucide-react';
import { auth } from '../lib/firebase';
import { PRODUCT_NAME } from '../lib/brand';
import { useDarkMode } from '../hooks/useDarkMode';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RESET_SENT_MSG = 'تم إرسال رابط تعيين كلمة المرور إلى بريدك الإلكتروني';

export function ResetPasswordScreen({ mode }: { mode: 'request' | 'confirm' }) {
  const [isDark, toggleDark] = useDarkMode();

  // Request mode state (/reset)
  const [email, setEmail] = useState('');
  const [emailError, setEmailError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Confirm mode state (/reset/confirm?oobCode=...)
  const oobCode =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('oobCode') || ''
      : '';
  const [verifying, setVerifying] = useState(mode === 'confirm');
  const [verifiedEmail, setVerifiedEmail] = useState<string | null>(null);
  const [codeInvalid, setCodeInvalid] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (mode !== 'confirm') return;
    if (!oobCode) {
      setCodeInvalid('رابط تعيين كلمة المرور غير صالح أو منتهي الصلاحية.');
      setVerifying(false);
      return;
    }
    let cancelled = false;
    verifyPasswordResetCode(auth, oobCode)
      .then((accountEmail) => {
        if (!cancelled) {
          setVerifiedEmail(accountEmail);
          setVerifying(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCodeInvalid('رابط تعيين كلمة المرور غير صالح أو انتهت صلاحيته. اطلب رابطاً جديداً.');
          setVerifying(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mode, oobCode]);

  const inputClass =
    'w-full py-3 px-4 rounded-2xl border border-slate-200 dark:border-[#243447] bg-white dark:bg-[#0D1318] text-slate-900 dark:text-white text-base outline-none focus:border-[#10B981]';

  const handleRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setEmailError(null);
    setStatusMessage(null);

    const trimmed = email.trim();
    if (!trimmed) {
      setEmailError('يرجى إدخال البريد الإلكتروني.');
      return;
    }
    if (!EMAIL_RE.test(trimmed)) {
      setEmailError('يرجى إدخال بريد إلكتروني صحيح.');
      return;
    }

    setBusy(true);
    try {
      const actionCodeSettings = {
        url: `${window.location.origin}/reset/confirm`,
        handleCodeInApp: true,
      };
      try {
        await sendPasswordResetEmail(auth, trimmed, actionCodeSettings);
      } catch (innerErr) {
        const innerCode = (innerErr as { code?: string })?.code;
        if (innerCode === 'auth/unauthorized-continue-uri' || innerCode === 'auth/invalid-continue-uri') {
          await sendPasswordResetEmail(auth, trimmed);
        } else {
          throw innerErr;
        }
      }
      setStatusMessage({ type: 'ok', text: RESET_SENT_MSG });
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/user-not-found') {
        // Non-enumerating response
        setStatusMessage({ type: 'ok', text: RESET_SENT_MSG });
      } else if (code === 'auth/invalid-email') {
        setEmailError('يرجى إدخال بريد إلكتروني صحيح.');
      } else if (code === 'auth/too-many-requests') {
        setStatusMessage({ type: 'err', text: 'محاولات كثيرة. حاول مرة أخرى لاحقاً.' });
      } else {
        setStatusMessage({ type: 'err', text: 'تعذر إرسال الرابط. تأكد من البريد وحاول مرة أخرى.' });
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setPasswordError(null);
    setStatusMessage(null);

    if (newPassword.length < 6) {
      setPasswordError('كلمة المرور يجب أن تكون 6 أحرف على الأقل.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('كلمتا المرور غير متطابقتين.');
      return;
    }

    setBusy(true);
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      window.location.replace('/?reset=success');
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/weak-password') {
        setPasswordError('كلمة المرور ضعيفة، يجب أن تكون 6 أحرف على الأقل.');
      } else {
        setStatusMessage({
          type: 'err',
          text: 'انتهت صلاحية رابط التعيين. يرجى طلب رابط جديد.',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir="rtl" className="min-h-screen flex flex-col items-center justify-center p-6 bg-[#F4F7F9] dark:bg-[#0D1318] relative">
      <button
        type="button"
        onClick={toggleDark}
        aria-label="تبديل المظهر"
        className="absolute top-5 end-5 min-w-10 min-h-10 flex items-center justify-center p-2.5 rounded-xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-slate-700 dark:text-slate-200 shadow-sm hover:border-[#10B981] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
        title="تبديل المظهر"
      >
        {isDark ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
      </button>

      <div className="w-full max-w-md bg-white dark:bg-[#131D27] rounded-3xl border border-slate-200 dark:border-[#243447] shadow-xl p-8 text-center">
        <img src="/icon-192.png" alt={PRODUCT_NAME} className="w-20 h-20 mx-auto rounded-2xl shadow-lg mb-4" />
        <h1 className="text-2xl font-black text-slate-900 dark:text-white">{PRODUCT_NAME}</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
          {mode === 'request' ? 'إعادة تعيين كلمة المرور' : 'تعيين كلمة مرور جديدة'}
        </p>

        {mode === 'request' ? (
          <form noValidate onSubmit={handleRequestSubmit} className="mt-6 space-y-3 text-right">
            <div className="space-y-1.5">
              <label htmlFor="reset-email" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                البريد الإلكتروني
              </label>
              <input
                id="reset-email"
                type="email"
                dir="ltr"
                autoComplete="email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setEmailError(null);
                  setStatusMessage(null);
                }}
                placeholder="البريد الإلكتروني"
                className={`${inputClass} text-left`}
              />
              {emailError ? (
                <p className="text-xs font-bold text-red-600 dark:text-red-400">{emailError}</p>
              ) : null}
            </div>

            {statusMessage ? (
              <div
                className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                  statusMessage.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-[#0B352A] text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-300'
                }`}
              >
                {statusMessage.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : null}
                <span>{statusMessage.text}</span>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-11 py-3 px-5 rounded-2xl bg-[#10B981] hover:bg-[#059669] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition disabled:opacity-60 cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>{busy ? 'جارٍ الإرسال...' : 'إرسال رابط تعيين كلمة المرور'}</span>
            </button>
          </form>
        ) : verifying ? (
          <div className="mt-6 py-8 text-sm text-slate-500">جارٍ التحقق من الرابط...</div>
        ) : codeInvalid ? (
          <div className="mt-6 space-y-4">
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs font-bold">
              {codeInvalid}
            </div>
            <a
              href="/reset"
              className="min-h-11 inline-flex items-center justify-center px-5 py-2.5 rounded-2xl bg-[#10B981] text-white text-xs font-bold"
            >
              طلب رابط جديد
            </a>
          </div>
        ) : (
          <form noValidate onSubmit={handleConfirmSubmit} className="mt-6 space-y-3 text-right">
            {verifiedEmail ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 text-center" dir="ltr">
                {verifiedEmail}
              </p>
            ) : null}

            <div className="space-y-1.5">
              <label htmlFor="new-password" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                كلمة المرور الجديدة
              </label>
              <input
                id="new-password"
                type="password"
                dir="ltr"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setPasswordError(null);
                  setStatusMessage(null);
                }}
                placeholder="6 أحرف على الأقل"
                className={`${inputClass} text-left`}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="confirm-password" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                تأكيد كلمة المرور
              </label>
              <input
                id="confirm-password"
                type="password"
                dir="ltr"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setPasswordError(null);
                  setStatusMessage(null);
                }}
                placeholder="أعد كتابة كلمة المرور"
                className={`${inputClass} text-left`}
              />
              {passwordError ? (
                <p className="text-xs font-bold text-red-600 dark:text-red-400">{passwordError}</p>
              ) : null}
            </div>

            {statusMessage ? (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-300 text-xs font-bold">
                {statusMessage.text}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-11 py-3 px-5 rounded-2xl bg-[#10B981] hover:bg-[#059669] text-white font-bold text-sm flex items-center justify-center gap-2 shadow-md transition disabled:opacity-60 cursor-pointer"
            >
              <span>{busy ? 'جارٍ الحفظ...' : 'حفظ كلمة المرور الجديدة'}</span>
            </button>
          </form>
        )}

        <div className="mt-5">
          <a
            href="/"
            className="min-h-11 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-bold text-[#10B981] hover:underline"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>العودة لتسجيل الدخول</span>
          </a>
        </div>
      </div>
    </div>
  );
}
