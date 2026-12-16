import { useState, type FormEvent } from 'react';
import { ShieldAlert, ShieldCheck, Sun, Moon } from 'lucide-react';
import { AdminBrandMark, AdminControlBadge } from '../admin/AdminBrandLogo';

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
    'w-full py-3 px-4 rounded-2xl border border-slate-200 dark:border-[#243447] bg-white dark:bg-[#0D1318] text-slate-900 dark:text-white text-base outline-none focus:border-[#10B981] text-left';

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
    <div dir="rtl" className="min-h-dvh w-full flex flex-col items-center py-8 px-4 bg-[#F4F7F9] dark:bg-[#0D1318] relative">
      <button
        type="button"
        onClick={onToggleDark}
        aria-label="تبديل المظهر"
        className="absolute top-5 end-5 min-w-10 min-h-10 flex items-center justify-center p-2.5 rounded-xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] text-slate-700 dark:text-slate-200 shadow-sm hover:border-[#10B981] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
        title="تبديل المظهر"
      >
        {isDark ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
      </button>

      <main className="my-auto w-full max-w-md bg-white dark:bg-[#131D27] rounded-3xl border border-slate-200 dark:border-[#243447] shadow-xl p-8 text-center">
        <AdminBrandMark size={80} className="mx-auto rounded-2xl shadow-lg mb-5" />
        <h1 className="text-2xl font-black text-slate-900 dark:text-white">NexoraEDU</h1>
        <AdminControlBadge className="mt-2" />
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{subtitle}</p>

        {activeBanner?.kind === 'blocked' ? (
          <div className="mt-6 p-4 rounded-2xl bg-red-50 dark:bg-[#3D161E] border border-red-200 dark:border-red-900/50 text-right">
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
          <div className="mt-5 p-3 rounded-xl bg-amber-50 dark:bg-[#3B2B0C] text-amber-800 dark:text-amber-200 text-xs">
            {activeBanner.text}
          </div>
        ) : null}

        {notice ? (
          <div className="mt-5 p-3 rounded-xl bg-emerald-50 dark:bg-[#0B352A] text-emerald-800 dark:text-emerald-200 text-xs font-semibold">
            {notice}
          </div>
        ) : null}

        <form noValidate onSubmit={handleSubmit} className="mt-6 space-y-3 text-right">
          <div className="space-y-1">
            <label htmlFor="auth-email" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              البريد الإلكتروني
            </label>
            <input
              id="auth-email"
              type="email"
              dir="ltr"
              autoComplete="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                clearFeedback();
              }}
              placeholder="البريد الإلكتروني"
              className={inputClass}
            />
            {fieldError?.field === 'email' ? (
              <p className="text-xs font-bold text-red-600 dark:text-red-400">{fieldError.message}</p>
            ) : null}
          </div>

          <div className="space-y-1">
            <label htmlFor="auth-password" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              كلمة المرور
            </label>
            <input
              id="auth-password"
              type="password"
              dir="ltr"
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
              <p className="text-xs font-bold text-red-600 dark:text-red-400">{fieldError.message}</p>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-11 py-3.5 px-5 rounded-2xl bg-[#10B981] hover:bg-[#059669] text-white font-bold text-sm flex items-center justify-center gap-3 shadow-md transition disabled:opacity-60 cursor-pointer"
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
                className="min-h-11 inline-flex items-center justify-center px-3 text-xs font-bold text-[#10B981] hover:underline cursor-pointer"
                onClick={() => void handleReset()}
              >
                نسيت كلمة المرور / تعيين كلمة مرور
              </button>
            </div>
          ) : null}
        </form>

        <p className="mt-5 text-xs text-slate-600 dark:text-slate-400 text-center">{footer}</p>
      </main>
    </div>
  );
}
