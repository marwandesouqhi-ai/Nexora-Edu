import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, KeyRound, Mail } from 'lucide-react';
import { requestPasswordResetEmail } from '../lib/authEmail';
import { PRODUCT_NAME } from '../lib/brand';
import { useDarkMode } from '../hooks/useDarkMode';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { ThemeSwitch } from './ThemeSwitch';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** "Forgot password": one address, and the same answer for every address. The link itself opens /auth/action. */
export function ResetPasswordScreen() {
  const [isDark, toggleDark] = useDarkMode();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait(wait - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || wait > 0) return;
    setError('');
    setSent('');
    if (!EMAIL_RE.test(email.trim())) {
      setError('اكتب بريد إلكتروني صحيح.');
      return;
    }
    setBusy(true);
    const r = await requestPasswordResetEmail(email, 'teacher');
    setBusy(false);
    if (r.ok) setSent(r.message);
    else setError(r.message);
    if (r.retryAfterSeconds) setWait(Math.ceil(r.retryAfterSeconds));
  };

  return (
    <div dir="rtl" className="min-h-screen flex flex-col items-center justify-center p-6 pt-20 md:pt-6 bg-[var(--bg-base)] text-[var(--text-main)] relative">
      <EducationBackground screen="login" />
      <div className="absolute top-4 end-4 z-20">
        <ThemeSwitch isDark={isDark} onToggle={toggleDark} compact />
      </div>

      <main className="w-full max-w-md glass-card rounded-3xl shadow-xl p-8 text-center">
        <img src="/icon-192.png" alt={PRODUCT_NAME} className="w-20 h-20 mx-auto rounded-2xl shadow-lg mb-4" />
        <h1 className="text-xl font-black text-slate-900 dark:text-white">نسيت الباسورد؟</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">اكتب إيميلك وهنبعتلك رابط تختار منه كلمة مرور جديدة</p>

        <form noValidate onSubmit={(e) => void submit(e)} className="mt-6 space-y-3 text-start">
          <label className="block space-y-1.5 text-xs font-bold text-slate-700 dark:text-slate-300">
            <span>البريد الإلكتروني</span>
            <input
              type="email"
              name="email"
              dir="ltr"
              autoComplete="username"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError('');
              }}
              placeholder="name@example.com"
              className="w-full py-3 px-4 rounded-2xl border border-[var(--glass-border)] bg-white dark:bg-[var(--bg-base)] text-slate-900 dark:text-white text-base outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50"
            />
          </label>
          {error ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
          {sent ? (
            <p role="status" className="p-3 rounded-xl text-xs font-bold flex items-start gap-2 bg-emerald-50 dark:bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{sent}</span>
            </p>
          ) : null}
          <button
            type="submit"
            disabled={busy || wait > 0}
            className="w-full min-h-11 py-3 px-5 rounded-2xl accent-btn font-bold text-sm flex items-center justify-center gap-2 shadow-md transition disabled:opacity-60 cursor-pointer"
          >
            {sent ? <Mail className="w-4 h-4" aria-hidden="true" /> : <KeyRound className="w-4 h-4" aria-hidden="true" />}
            <span>{busy ? 'بنبعت الرابط...' : wait > 0 ? `ابعت الرابط تاني بعد ${wait} ثانية` : sent ? 'ابعت الرابط تاني' : 'ابعت الرابط'}</span>
          </button>
        </form>
        <a href="/?login=1" className="mt-3 min-h-11 inline-flex items-center justify-center px-3 text-xs font-bold text-[var(--accent)] hover:underline">
          رجوع لتسجيل الدخول
        </a>
      </main>
    </div>
  );
}
