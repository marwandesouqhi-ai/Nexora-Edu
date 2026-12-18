import { useState, type FormEvent } from 'react';
import { ShieldAlert, ShieldCheck, Smartphone, Sun, Moon, UserPlus } from 'lucide-react';
import type { TeacherSignupInput } from '../hooks/useAuthPortal';
import { PRODUCT_NAME } from '../lib/brand';

interface AuthGateScreenProps {
  loading: boolean;
  blockedReason: string | null;
  authError: string | null;
  isDark: boolean;
  onToggleDark: () => void;
  onSignIn: (email: string, password: string) => void;
  onRegisterTeacher?: (input: TeacherSignupInput) => Promise<void>;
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
  onRegisterTeacher,
  subtitle = 'بوابة المعلم ومساعد المعلم',
  footer = 'مسموح فقط لحسابات: المعلم • مساعد المعلم',
}: AuthGateScreenProps) {
  const initialMode =
    onRegisterTeacher &&
    typeof window !== 'undefined' &&
    window.location.pathname.replace(/\/+$/, '') === '/signup'
      ? 'signup'
      : 'login';

  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [subject, setSubject] = useState('');
  const [educationalStage, setEducationalStage] = useState('');
  const [phone, setPhone] = useState('');

  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const [resetSuccessBanner, setResetSuccessBanner] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('reset') === 'success';
  });

  const clearFeedback = () => {
    setFieldError(null);
    setResetSuccessBanner(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    clearFeedback();

    const trimmedEmail = email.trim();
    if (mode === 'signup') {
      if (!fullName.trim()) {
        setFieldError({ field: 'fullName', message: 'يرجى إدخال اسم المدرس أو السنتر.' });
        return;
      }
      if (!subject.trim()) {
        setFieldError({ field: 'subject', message: 'يرجى إدخال المادة الدراسية.' });
        return;
      }
      if (!educationalStage.trim()) {
        setFieldError({ field: 'educationalStage', message: 'يرجى إدخال المرحلة الدراسية.' });
        return;
      }
      if (!phone.trim()) {
        setFieldError({ field: 'phone', message: 'يرجى إدخال رقم الموبايل / واتساب.' });
        return;
      }
    }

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

    if (mode === 'signup') {
      if (password.length < 6) {
        setFieldError({ field: 'password', message: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' });
        return;
      }
      if (!onRegisterTeacher) return;
      await onRegisterTeacher({
        fullName,
        subject,
        educationalStage,
        phone,
        email: trimmedEmail,
        password,
      });
      return;
    }

    onSignIn(trimmedEmail, password);
  };

  const inputClass =
    'w-full py-3 px-4 rounded-2xl border border-slate-200 dark:border-[#243447] bg-white dark:bg-[#0D1318] text-slate-900 dark:text-white text-base outline-none focus:border-[#10B981]';

  // Ensure only one message appears on screen at a time
  const activeBanner =
    fieldError
      ? null
      : blockedReason
      ? { kind: 'blocked' as const, text: blockedReason }
      : authError
      ? { kind: 'err' as const, text: authError }
      : resetSuccessBanner
      ? { kind: 'ok' as const, text: 'تم تعيين كلمة المرور الجديدة بنجاح. يمكنك تسجيل الدخول الآن.' }
      : null;

  return (
    <div className="min-h-dvh w-full flex flex-col items-center py-8 px-4 bg-[#F4F7F9] dark:bg-[#0D1318] relative">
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
        <img src="/icon-192.png" alt={PRODUCT_NAME} className="w-20 h-20 mx-auto rounded-2xl shadow-lg mb-4" />
        <h1 className="text-2xl font-black text-slate-900 dark:text-white">{PRODUCT_NAME}</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">{subtitle}</p>

        {onRegisterTeacher ? (
          <div className={`mt-5 grid grid-cols-2 p-1 rounded-2xl bg-slate-100 dark:bg-[#0D1318] border border-slate-200 dark:border-[#243447]`}>
            <button
              type="button"
              onClick={() => {
                setMode('login');
                clearFeedback();
              }}
              className={`py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                mode === 'login'
                  ? 'bg-white dark:bg-[#131D27] text-[#047857] dark:text-[#34D399] shadow-sm'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              تسجيل الدخول
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                clearFeedback();
              }}
              className={`py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                mode === 'signup'
                  ? 'bg-white dark:bg-[#131D27] text-[#047857] dark:text-[#34D399] shadow-sm'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              إنشاء حساب جديد
            </button>
          </div>
        ) : null}

        {activeBanner?.kind === 'blocked' ? (
          activeBanner.text.includes('حسابك غير مكتمل') ? (
            <div className="mt-5 p-4 rounded-2xl bg-amber-50 dark:bg-[#3B2B0C] border border-amber-200 dark:border-amber-800/50 text-right space-y-3">
              <div className="flex items-start gap-3">
                <UserPlus className="w-6 h-6 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-bold text-amber-900 dark:text-amber-200 text-sm">
                    استكمال بيانات الحساب
                  </h2>
                  <p className="text-xs text-amber-800 dark:text-amber-100/90 mt-1 leading-relaxed">
                    {activeBanner.text}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {onRegisterTeacher ? (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      clearFeedback();
                    }}
                    className="px-3.5 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold cursor-pointer"
                  >
                    استكمال كمعلم (حساب مجاني)
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="mt-5 p-4 rounded-2xl bg-red-50 dark:bg-[#3D161E] border border-red-200 dark:border-red-900/50 text-right">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-6 h-6 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-bold text-red-800 dark:text-red-300 text-sm">
                    الدخول محظور على بوابة الويب
                  </h2>
                  <p className="text-xs text-red-700 dark:text-red-200/90 mt-1 leading-relaxed">
                    {activeBanner.text}
                  </p>
                </div>
              </div>
              <div className="mt-3 flex items-center gap-2 text-xs text-red-600 dark:text-red-300 font-semibold">
                <Smartphone className="w-4 h-4" />
                <span>الطلاب وأولياء الأمور يدخلون من بوابة الطالب /portal</span>
              </div>
            </div>
          )
        ) : activeBanner?.kind === 'err' ? (
          <div className="mt-4 p-3 rounded-xl bg-amber-50 dark:bg-[#3B2B0C] text-amber-800 dark:text-amber-200 text-xs font-bold">
            {activeBanner.text}
          </div>
        ) : activeBanner?.kind === 'ok' ? (
          <div className="mt-4 p-3 rounded-xl bg-emerald-50 dark:bg-[#0B352A] text-emerald-700 dark:text-emerald-300 text-xs font-bold">
            {activeBanner.text}
          </div>
        ) : null}

        <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-3 text-right">
          {mode === 'signup' ? (
            <>
              <div className="space-y-1">
                <label htmlFor="signup-fullname" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  اسم المدرس / السنتر
                </label>
                <input
                  id="signup-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    clearFeedback();
                  }}
                  placeholder="اسم المدرس / السنتر (مثال: أ. محمد أحمد)"
                  className={inputClass}
                />
                {fieldError?.field === 'fullName' ? (
                  <p className="text-xs font-bold text-red-600 dark:text-red-400">{fieldError.message}</p>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label htmlFor="signup-subject" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    المادة الدراسية
                  </label>
                  <input
                    id="signup-subject"
                    type="text"
                    value={subject}
                    onChange={(e) => {
                      setSubject(e.target.value);
                      clearFeedback();
                    }}
                    placeholder="المادة الدراسية"
                    className={inputClass}
                  />
                  {fieldError?.field === 'subject' ? (
                    <p className="text-xs font-bold text-red-600 dark:text-red-400">{fieldError.message}</p>
                  ) : null}
                </div>
                <div className="space-y-1">
                  <label htmlFor="signup-stage" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    المرحلة الدراسية
                  </label>
                  <input
                    id="signup-stage"
                    type="text"
                    value={educationalStage}
                    onChange={(e) => {
                      setEducationalStage(e.target.value);
                      clearFeedback();
                    }}
                    placeholder="المرحلة الدراسية"
                    className={inputClass}
                  />
                  {fieldError?.field === 'educationalStage' ? (
                    <p className="text-xs font-bold text-red-600 dark:text-red-400">{fieldError.message}</p>
                  ) : null}
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="signup-phone" className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  رقم الموبايل / واتساب
                </label>
                <input
                  id="signup-phone"
                  type="tel"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    clearFeedback();
                  }}
                  placeholder="رقم الموبايل / واتساب (01XXXXXXXXX)"
                  className={`${inputClass} text-right`}
                />
                {fieldError?.field === 'phone' ? (
                  <p className="text-xs font-bold text-red-600 dark:text-red-400">{fieldError.message}</p>
                ) : null}
              </div>
            </>
          ) : null}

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
              className={`${inputClass} text-left`}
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
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                clearFeedback();
              }}
              placeholder={mode !== 'login' ? 'كلمة المرور (6 أحرف على الأقل)' : 'كلمة المرور'}
              className={`${inputClass} text-left`}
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
              <span>{mode === 'signup' ? 'جارٍ إنشاء مساحتك المجانية...' : 'جارٍ التحقق من الصلاحيات...'}</span>
            ) : mode === 'signup' ? (
              <>
                <UserPlus className="w-5 h-5" />
                <span>إنشاء حساب معلم مجاني (Starter)</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-5 h-5" />
                <span>تسجيل الدخول</span>
              </>
            )}
          </button>

          {mode === 'login' ? (
            <div className="text-center">
              <a
                href="/reset"
                className="min-h-11 inline-flex items-center justify-center px-3 text-xs font-bold text-[#10B981] hover:underline"
              >
                نسيت كلمة المرور / تعيين كلمة مرور
              </a>
            </div>
          ) : null}
        </form>

        <p className="mt-4 text-xs text-slate-600 dark:text-slate-400">{footer}</p>
        <a
          href="/privacy"
          className="mt-2 inline-block text-[11px] text-slate-600 dark:text-slate-400 hover:text-[#10B981] hover:underline"
        >
          سياسة الخصوصية
        </a>
      </main>
    </div>
  );
}
