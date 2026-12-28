import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { applyActionCode, checkActionCode, confirmPasswordReset, verifyPasswordResetCode } from 'firebase/auth';
import { CheckCircle2, KeyRound, Loader2, XCircle } from 'lucide-react';
import { inviteHref, pendingInvite } from '../lib/accountApi';
import { requestPasswordResetEmail, type Portal } from '../lib/authEmail';
import { authErrorCode, authErrorMessage } from '../lib/authErrors';
import { PRODUCT_NAME } from '../lib/brand';
import { auth } from '../lib/firebase';
import { WEAK_PASSWORD, isStrongPassword } from '../lib/passwordRule';
import { useDarkMode } from '../hooks/useDarkMode';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { PasswordInput } from './PasswordInput';
import { PasswordRules } from './PasswordRules';
import { ThemeSwitch } from './ThemeSwitch';

export type ActionMode = 'verifyEmail' | 'resetPassword' | 'recoverEmail';

/** The only places the button may lead to. The link names one of them; an address written in the link is never followed. */
const SITES: Record<Portal, { origin: string; localPort: string; signIn: string }> = {
  student: { origin: 'https://nexoraedu.app', localPort: '5', signIn: '/account' },
  teacher: { origin: 'https://teachers.nexoraedu.app', localPort: '3', signIn: '/?login=1' },
  admin: { origin: 'https://platform-admin.nexoraedu.app', localPort: '4', signIn: '/' },
};

function readLink(fallback?: ActionMode) {
  const q = new URLSearchParams(window.location.search);
  let next = q.get('next');
  if (!next) {
    // the link of the email carries the address we asked for inside continueUrl
    try {
      next = new URL(q.get('continueUrl') ?? '').searchParams.get('next');
    } catch {
      next = null;
    }
  }
  const portal: Portal = next && Object.prototype.hasOwnProperty.call(SITES, next) ? (next as Portal) : 'student';
  return { mode: q.get('mode') ?? fallback ?? '', code: q.get('oobCode') ?? '', portal };
}

function siteHref(portal: Portal): string {
  const site = SITES[portal];
  const { hostname, port } = window.location;
  // on this computer the three sites differ by the last digit of the port
  const origin = /^(localhost|127\.0\.0\.1)$/.test(hostname) ? `http://${hostname}:${port.slice(0, -1)}${site.localPort}` : site.origin;
  return origin + site.signIn;
}

/** A link works once. React runs effects twice in development, so both runs share one request. */
const running = new Map<string, Promise<unknown>>();
function once<T>(code: string, work: () => Promise<T>): Promise<T> {
  if (!running.has(code)) running.set(code, work());
  return running.get(code) as Promise<T>;
}

type View =
  | { kind: 'working' }
  | { kind: 'password'; email: string }
  | { kind: 'done'; title: string; text: string; recovered?: string }
  | { kind: 'failed'; title: string; text: string };

const failed = (e: unknown): View =>
  authErrorCode(e) === 'auth/expired-action-code'
    ? { kind: 'failed', title: 'الرابط مدته خلصت', text: authErrorMessage(e) }
    : authErrorCode(e) === 'auth/network-request-failed'
      ? { kind: 'failed', title: 'الإنترنت قطع', text: 'راجع الاتصال وافتح الرابط تاني.' }
      : { kind: 'failed', title: 'الرابط اتستخدم قبل كده', text: 'الرابط بيشتغل مرة واحدة بس، أو ممكن يكون مش كامل. لو لسه محتاجه اطلب رابط جديد.' };

/** Where the links of the two Firebase emails open, for the three sites: confirm an address, choose a new password, or take an address back. */
export function AuthActionPage({ fallbackMode }: { fallbackMode?: ActionMode }) {
  const [isDark, toggleDark] = useDarkMode();
  const [link] = useState(() => readLink(fallbackMode));
  const [view, setView] = useState<View>({ kind: 'working' });

  useEffect(() => {
    let left = false;
    const show = (v: View) => !left && setView(v);
    const { mode, code } = link;
    (async () => {
      if (mode === 'verifyEmail') {
        const done: View = { kind: 'done', title: 'إيميلك اتفعّل', text: 'ارجع للصفحة اللي كنت فيها وهتكمّل لوحدها، أو كمّل من هنا.' };
        try {
          await once(code, () => applyActionCode(auth, code));
          show(done);
        } catch (e) {
          // the same link opened twice: fine when this browser's account is confirmed already
          await auth.authStateReady().catch(() => undefined);
          const me = auth.currentUser;
          const confirmed = me ? await me.reload().then(() => me.emailVerified).catch(() => false) : false;
          show(confirmed ? { ...done, title: 'إيميلك متفعّل بالفعل' } : failed(e));
        }
      } else if (mode === 'resetPassword') {
        await once(code, () => verifyPasswordResetCode(auth, code)).then((email) => show({ kind: 'password', email }), (e) => show(failed(e)));
      } else if (mode === 'recoverEmail') {
        try {
          const email = await once(code, async () => {
            const info = await checkActionCode(auth, code);
            await applyActionCode(auth, code);
            return info.data.email ?? '';
          });
          show({ kind: 'done', title: 'رجّعنا إيميلك القديم', text: 'لو مش إنت اللي غيّرته، غيّر كلمة المرور دلوقتي عشان تحمي حسابك.', recovered: email });
        } catch (e) {
          show(failed(e));
        }
      } else if (!mode && !code) {
        // Firebase's own page did the work and sent the person here with its "continue" button
        show({ kind: 'done', title: 'تمام، خلصت', text: 'تقدر ترجع لحسابك دلوقتي.' });
      } else {
        show({ kind: 'failed', title: 'الرابط ده مش مدعوم', text: 'افتح آخر رابط وصلك على الإيميل، أو اطلب واحد جديد.' });
      }
    })();
    return () => {
      left = true;
    };
  }, [link]);

  const invite = link.portal === 'student' ? pendingInvite.get() : '';
  const back = invite && link.mode === 'verifyEmail' ? { href: inviteHref(invite), label: 'المتابعة لدعوة المدرس' } : { href: siteHref(link.portal), label: 'رجوع لحسابك' };

  return (
    <div dir="rtl" className="min-h-screen flex flex-col items-center justify-center p-6 pt-20 md:pt-6 bg-[var(--bg-base)] text-[var(--text-main)] relative">
      <EducationBackground screen="login" />
      <div className="absolute top-4 end-4 z-20">
        <ThemeSwitch isDark={isDark} onToggle={toggleDark} compact />
      </div>
      <main className="w-full max-w-md glass-card rounded-3xl shadow-xl p-8 text-center" aria-live="polite">
        <img src="/icon-192.png" alt={PRODUCT_NAME} className="w-20 h-20 mx-auto rounded-2xl shadow-lg mb-4" />
        <p className="text-sm font-black text-slate-500 dark:text-slate-400">{PRODUCT_NAME}</p>
        {view.kind === 'working' ? (
          <div className="mt-6 py-6 flex flex-col items-center gap-3 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)]" aria-hidden="true" />
            <span>ثواني، بنراجع الرابط...</span>
          </div>
        ) : view.kind === 'password' ? (
          <NewPassword
            email={view.email}
            onSave={async (password) => {
              try {
                await confirmPasswordReset(auth, link.code, password);
                setView({ kind: 'done', title: 'كلمة المرور اتغيّرت', text: 'ادخل دلوقتي بكلمة المرور الجديدة.' });
                return '';
              } catch (e) {
                if (authErrorCode(e) === 'auth/expired-action-code' || authErrorCode(e) === 'auth/invalid-action-code') setView(failed(e));
                return authErrorMessage(e);
              }
            }}
          />
        ) : (
          <Result ok={view.kind === 'done'} title={view.title} text={view.text}>
            {view.kind === 'done' && view.recovered ? <ResetFor email={view.recovered} portal={link.portal} /> : null}
            {view.kind === 'failed' && link.mode === 'resetPassword' ? (
              <a href="/reset" className="w-full min-h-11 inline-flex items-center justify-center px-6 rounded-2xl border border-[var(--accent-border)] text-[var(--accent)] text-sm font-bold">
                اطلب رابط جديد
              </a>
            ) : null}
            <a href={back.href} className="w-full min-h-11 inline-flex items-center justify-center px-6 rounded-2xl accent-btn text-sm font-bold">
              {back.label}
            </a>
          </Result>
        )}
      </main>
    </div>
  );
}

function Result({ ok, title, text, children }: { ok: boolean; title: string; text: string; children: ReactNode }) {
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <div className="mt-5 space-y-4">
      <div className={`mx-auto w-14 h-14 rounded-2xl flex items-center justify-center ${ok ? 'bg-emerald-50 dark:bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-300' : 'bg-red-50 dark:bg-[#3D161E] text-red-600 dark:text-red-300'}`}>
        <Icon className="w-8 h-8" aria-hidden="true" />
      </div>
      <h1 className="text-lg font-black text-slate-900 dark:text-white">{title}</h1>
      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{text}</p>
      {children}
    </div>
  );
}

function ResetFor({ email, portal }: { email: string; portal: Portal }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  if (message) return <p role="status" className="text-xs font-bold text-slate-600 dark:text-slate-300">{message}</p>;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void requestPasswordResetEmail(email, portal).then((r) => {
          setMessage(r.message);
          setBusy(false);
        });
      }}
      className="w-full min-h-11 px-6 rounded-2xl border border-[var(--accent-border)] text-[var(--accent)] text-sm font-bold cursor-pointer disabled:opacity-60"
    >
      ابعتلي رابط تغيير كلمة المرور
    </button>
  );
}

function NewPassword({ email, onSave }: { email: string; onSave: (password: string) => Promise<string> }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = 'w-full py-3 px-4 rounded-2xl border border-[var(--glass-border)] bg-white dark:bg-[var(--bg-base)] text-slate-900 dark:text-white text-base outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50';

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!isStrongPassword(password)) return setError(WEAK_PASSWORD);
    if (password !== again) return setError('كلمتين المرور مش زي بعض.');
    setError('');
    setBusy(true);
    setError(await onSave(password));
    setBusy(false);
  };

  return (
    <form noValidate onSubmit={(e) => void submit(e)} className="mt-4 space-y-3 text-start">
      <h1 className="text-lg font-black text-center text-slate-900 dark:text-white">اختار كلمة مرور جديدة</h1>
      {/* lets the browser save the new password for the right account */}
      <input type="email" name="email" autoComplete="username" readOnly tabIndex={-1} value={email} dir="ltr" aria-label="البريد الإلكتروني" className="w-full bg-transparent text-center text-xs text-slate-500 dark:text-slate-400 outline-none" />
      <div className="space-y-1.5 text-xs font-bold">
        <label htmlFor="new-password" className="block">كلمة المرور الجديدة</label>
        <PasswordInput id="new-password" name="new-password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={input} />
        <PasswordRules password={password} />
      </div>
      <div className="space-y-1.5 text-xs font-bold">
        <label htmlFor="confirm-password" className="block">اكتبها تاني</label>
        <PasswordInput id="confirm-password" name="confirm-password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={input} />
      </div>
      {error ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
      <button type="submit" disabled={busy} className="w-full min-h-11 py-3 px-5 rounded-2xl accent-btn font-bold text-sm flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer">
        {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <KeyRound className="w-4 h-4" aria-hidden="true" />}
        <span>احفظ كلمة المرور</span>
      </button>
    </form>
  );
}
