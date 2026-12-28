import { useState, type FormEvent } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import { AdminBrandMark, AdminControlBadge } from '../admin/AdminBrandLogo';
import { AmbientBg, ThemeSwitch } from './ThemeSwitch';
import { PasswordInput } from './PasswordInput';

interface AuthGateScreenProps {
  loading: boolean;
  blockedReason: string | null;
  authError: string | null;
  isDark: boolean;
  onToggleDark: () => void;
  onSignIn: (email: string, password: string) => void;
  onResetPassword?: (email: string) => Promise<string>;
  subtitle?: string;
  footer?: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function AuthGateScreen({
  loading,
  blockedReason,
  authError,
  isDark,
  onToggleDark,
  onSignIn,
  onResetPassword,
  subtitle = 'لوحة إدارة المنصة',
  footer = 'مسموح فقط لحساب مالك المنصة',
}: AuthGateScreenProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const clearFeedback = () => {
    setFieldError(null);
    setNotice(null);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    clearFeedback();

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setFieldError({ field: 'email', message: 'يرجى إدخال البريد الإلكتروني.' });
      return;
    }
    if (!EMAIL_RE.test(trimmedEmail)) {
      setFieldError({ field: 'email', message: 'يرجى إدخال بريد إلكتروني صحيح.' });
      return;
    }
    if (!password) {
      setFieldError({ field: 'password', message: 'يرجى إدخال كلمة المرور.' });
      return;
    }

    onSignIn(trimmedEmail, password);
  };

  const handleReset = async () => {
    if (!onResetPassword || loading) return;
    clearFeedback();
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setFieldError({ field: 'email', message: 'يرجى إدخال البريد الإلكتروني أولاً.' });
      return;
    }
    if (!EMAIL_RE.test(trimmedEmail)) {
      setFieldError({ field: 'email', message: 'يرجى إدخال بريد إلكتروني صحيح.' });
      return;
    }
    setNotice(await onResetPassword(trimmedEmail));
  };

  const inputClass =
    'w-full py-3 px-4 rounded-2xl glass-input text-base sm:text-sm transition text-left';

  // Ensure only one message appears on screen at a time
  const activeBanner =
    fieldError || notice
      ? null
      : blockedReason
      ? { kind: 'blocked' as const, text: blockedReason }
      : authError
      ? { kind: 'err' as const, text: authError }
      : null;

  return (
    <div dir="rtl" className="min-h-dvh w-full flex flex-col items-center pt-20 pb-8 md:pt-8 px-4 bg-[var(--bg-base)] text-[var(--text-main)] relative overflow-hidden">
      <AmbientBg />
      <div className="absolute top-4 end-4 z-20">
        <ThemeSwitch isDark={isDark} onToggle={onToggleDark} compact />
      </div>

      <main className="relative z-10 my-auto w-full max-w-md glass-card rounded-[28px] p-7 sm:p-8 text-center">
        <AdminBrandMark size={72} className="mx-auto mb-5" />
        <h1 className="text-2xl font-bold text-[var(--text-main)]">Nexora Edu</h1>
        <AdminControlBadge className="mt-2" />
        <p className="text-sm text-[var(--text-muted)] mt-1.5">{subtitle}</p>

        {activeBanner?.kind === 'blocked' ? (
          <div role="alert" className="mt-6 p-4 rounded-2xl bg-red-50 dark:bg-[#3D161E] border border-red-200 dark:border-red-900/50 text-start">
            <div className="flex items-start gap-3">
              <ShieldAlert className="w-6 h-6 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="font-bold text-red-800 dark:text-red-300 text-sm">
                  الدخول محظور على لوحة الإدارة
                </h2>
                <p className="text-xs text-red-700 dark:text-red-200/90 mt-1 leading-relaxed">
                  {activeBanner.text}
                </p>
              </div>
            </div>
          </div>
        ) : activeBanner?.kind === 'err' ? (
          <div role="alert" className="mt-5 p-3 rounded-xl bg-amber-50 dark:bg-[#3B2B0C] text-amber-800 dark:text-amber-200 text-xs">
            {activeBanner.text}
          </div>
        ) : null}

        {notice ? (
          <div role="status" className="mt-5 p-3 rounded-xl bg-emerald-50 dark:bg-[var(--accent-soft)] text-emerald-800 dark:text-emerald-200 text-xs font-semibold">
            {notice}
          </div>
        ) : null}

        <form noValidate onSubmit={handleSubmit} className="mt-6 space-y-3 text-start">
          <div className="space-y-1">
            <label htmlFor="auth-email" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              البريد الإلكتروني
            </label>
            <input
              id="auth-email"
              type="email"
              dir="ltr"
              name="email"
              autoComplete="username"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearFeedback();
              }}
              placeholder="البريد الإلكتروني"
              className={inputClass}
            />
            {fieldError?.field === 'email' ? (
              <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{fieldError.message}</p>
            ) : null}
          </div>

          <div className="space-y-1">
            <label htmlFor="auth-password" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              كلمة المرور
            </label>
            <PasswordInput
              id="auth-password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clearFeedback();
              }}
              placeholder="كلمة المرور"
              className={inputClass}
            />
            {fieldError?.field === 'password' ? (
              <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{fieldError.message}</p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-11 py-3.5 px-5 rounded-full accent-btn font-bold text-sm flex items-center justify-center gap-3 transition disabled:opacity-60 cursor-pointer"
          >
            {loading ? (
              <span>جارٍ التحقق من الصلاحيات...</span>
            ) : (
              <>
                <ShieldCheck className="w-5 h-5" />
                <span>تسجيل الدخول</span>
              </>
            )}
          </button>

          {onResetPassword ? (
            <div className="text-center">
              <button
                type="button"
                className="min-h-11 inline-flex items-center justify-center px-3 text-xs font-bold text-[var(--accent)] hover:underline cursor-pointer"
                onClick={() => void handleReset()}
              >
                نسيت الباسورد؟
              </button>
            </div>
          ) : null}
        </form>

        <p className="mt-5 text-xs text-[var(--text-muted)] text-center">{footer}</p>
      </main>
    </div>
  );
}
