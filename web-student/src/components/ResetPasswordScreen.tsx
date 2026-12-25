import { useEffect, useState, type FormEvent } from 'react';
import { confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { ArrowRight, CheckCircle2, KeyRound, Moon, Sun } from 'lucide-react';
import { auth } from '../lib/firebase';
import { requestPasswordResetEmail } from '../lib/passwordResetApi';
import { PRODUCT_NAME } from '../lib/brand';
import { useDarkMode } from '../hooks/useDarkMode';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { PasswordInput } from './PasswordInput';
import { PASSWORD_HINT, WEAK_PASSWORD, isStrongPassword, isWeakPasswordCode } from '../lib/passwordRule';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
  const [resetDone, setResetDone] = useState(false);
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
    'w-full py-3 px-4 rounded-2xl border border-[var(--glass-border)] bg-white dark:bg-[var(--bg-base)] text-slate-900 dark:text-white text-base outline-none focus:border-[var(--accent-border)]';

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
      // The server sends our own branded email (same reply whether or not the address has an account).
      const outcome = await requestPasswordResetEmail(trimmed);
      if (outcome.ok) {
        setStatusMessage({ type: 'ok', text: outcome.message });
      } else if (outcome.invalidEmail) {
        setEmailError('يرجى إدخال بريد إلكتروني صحيح.');
      } else {
        setStatusMessage({ type: 'err', text: outcome.message });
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

    if (!isStrongPassword(newPassword)) {
      setPasswordError(WEAK_PASSWORD);
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError('كلمتا المرور غير متطابقتين.');
      return;
    }

    setBusy(true);
    try {
      await confirmPasswordReset(auth, oobCode, newPassword);
      setResetDone(true);
      setStatusMessage({ type: 'ok', text: 'تم تحديث كلمة المرور بنجاح! جارٍ تحويلك لصفحة تسجيل الدخول...' });
      window.setTimeout(() => {
        window.location.replace('/account?reset=success');
      }, 1800);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (isWeakPasswordCode(code)) {
        setPasswordError(WEAK_PASSWORD);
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
    <div dir="rtl" className="min-h-screen flex flex-col items-center justify-center p-6 bg-[var(--bg-base)] relative">
      <EducationBackground screen="login" />
      <button
        type="button"
        onClick={toggleDark}
        aria-label="تبديل المظهر"
        className="absolute top-5 end-5 min-w-10 min-h-10 flex items-center justify-center p-2.5 rounded-xl glass-card text-slate-700 dark:text-slate-200 shadow-sm hover:border-[var(--accent-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
        title="تبديل المظهر"
      >
        {isDark ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
      </button>

      <div className="w-full max-w-md glass-card rounded-3xl shadow-xl p-8 text-center">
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
                    ? 'bg-emerald-50 dark:bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-300'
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
              className="w-full min-h-11 py-3 px-5 rounded-2xl accent-btn font-bold text-sm flex items-center justify-center gap-2 shadow-md transition disabled:opacity-60 cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>{busy ? 'جارٍ الإرسال...' : 'إرسال رابط تعيين كلمة المرور'}</span>
            </button>
          </form>
        ) : verifying ? (
          <div className="mt-6 py-8 text-sm text-slate-500 dark:text-slate-400">جارٍ التحقق من الرابط...</div>
        ) : codeInvalid ? (
          <div className="mt-6 space-y-4">
            <div className="p-4 rounded-2xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs font-bold">
              {codeInvalid}
            </div>
            <a
              href="/reset"
              className="min-h-11 inline-flex items-center justify-center px-5 py-2.5 rounded-2xl accent-btn text-xs font-bold"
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
              <PasswordInput
                id="new-password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setPasswordError(null);
                  setStatusMessage(null);
                }}
                placeholder={PASSWORD_HINT}
                className={`${inputClass} text-left`}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="confirm-password" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                تأكيد كلمة المرور
              </label>
              <PasswordInput
                id="confirm-password"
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
              <div
                role={statusMessage.type === 'ok' ? 'status' : 'alert'}
                className={`p-3 rounded-xl text-xs font-bold flex items-center gap-2 ${
                  statusMessage.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-300'
                }`}
              >
                {statusMessage.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : null}
                <span>{statusMessage.text}</span>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={busy || resetDone}
              className="w-full min-h-11 py-3 px-5 rounded-2xl accent-btn font-bold text-sm flex items-center justify-center gap-2 shadow-md transition disabled:opacity-60 cursor-pointer"
            >
              <span>{resetDone ? 'تم التحديث بنجاح ✓' : busy ? 'جارٍ الحفظ...' : 'حفظ كلمة المرور الجديدة'}</span>
            </button>
          </form>
        )}

        <div className="mt-5">
          <a
            href="/"
            className="min-h-11 inline-flex items-center justify-center gap-1.5 px-3 text-xs font-bold text-[var(--accent)] hover:underline"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>العودة لتسجيل الدخول</span>
          </a>
        </div>
      </div>
    </div>
  );
}
