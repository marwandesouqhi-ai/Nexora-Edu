import { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { auth } from '../lib/firebase';
import { googleErrorMessage, signInWithGoogle } from '../lib/googleSignIn';
import { refreshVerifiedState, requestVerificationEmail } from '../lib/emailVerificationApi';
import { VerifyEmailPanel } from './VerifyEmailPanel';
import { PasswordInput } from './PasswordInput';
import { PASSWORD_HINT, WEAK_PASSWORD, isStrongPassword } from '../lib/passwordRule';

/** Firebase session plus "the email address is confirmed". `user` is undefined until Auth has answered. */
export function useAccount() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [verified, setVerified] = useState(false);
  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        setVerified(Boolean(u?.emailVerified));
        setUser(u);
      }),
    []
  );
  return { user, verified, markVerified: () => setVerified(true) };
}

const field =
  'w-full px-4 py-3 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-sm outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50';

const ERRORS: Record<string, string> = {
  'auth/email-already-in-use': 'الإيميل ده عنده حساب بالفعل. اختار "عندي حساب" وادخل بيه.',
  'auth/invalid-credential': 'الإيميل أو كلمة المرور غير صحيحة.',
  'auth/wrong-password': 'الإيميل أو كلمة المرور غير صحيحة.',
  'auth/user-not-found': 'الإيميل أو كلمة المرور غير صحيحة.',
  'auth/weak-password': WEAK_PASSWORD,
  'auth/password-does-not-meet-requirements': WEAK_PASSWORD,
  'auth/invalid-email': 'اكتب إيميل صحيح.',
  'auth/too-many-requests': 'محاولات كتير. استنى شوية وجرّب تاني.',
};

const explainError = (e: unknown): string =>
  ERRORS[(e as { code?: string })?.code ?? ''] ?? 'تعذر الدخول. راجع البيانات والإنترنت وجرّب تاني.';

/** New account, Google, or an existing account; then the "confirm your email" step when it is needed. */
export function AccountAuthForm({
  user,
  startWith = 'signup',
  onVerified,
}: {
  user: User | null;
  startWith?: 'signup' | 'signin';
  onVerified: () => void;
}) {
  const [mode, setMode] = useState(startWith);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<{ ok: boolean; message: string } | null>(null);
  const [sending, setSending] = useState(false);

  const run = async (work: () => Promise<unknown>, explain = explainError) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };

  if (user && !user.emailVerified && !sending) {
    return (
      <VerifyEmailPanel
        email={user.email ?? ''}
        audience="student"
        justSent={sent?.ok ?? false}
        initialError={sent && !sent.ok ? sent.message : null}
        onCheck={async () => {
          const ok = await refreshVerifiedState(user);
          if (ok) onVerified();
          return ok;
        }}
        onBack={async () => {
          setSent(null);
          await signOut(auth).catch(() => undefined);
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <button
        type="button"
        disabled={busy}
        onClick={() => void run(signInWithGoogle, googleErrorMessage)}
        className="w-full min-h-12 rounded-xl border border-[var(--glass-border)] bg-white text-slate-800 font-bold text-sm flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
      >
        <svg className="w-5 h-5" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M23.7 12.3c0-.7 0-1.4-.2-2H12v4.4h6.6a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2 3.6-5.1 3.6-9.1Z" />
          <path fill="#34A853" d="M12 24c3.2 0 6-1 7.9-2.9l-3.9-3a7.2 7.2 0 0 1-10.7-3.8h-4v3.1A12 12 0 0 0 12 24Z" />
          <path fill="#FBBC05" d="M5.3 14.2a7.2 7.2 0 0 1 0-4.4V6.6h-4a12 12 0 0 0 0 10.8l4-3.2Z" />
          <path fill="#EA4335" d="M12 4.8c1.8 0 3.4.6 4.6 1.8L20 3.1A12 12 0 0 0 1.3 6.6l4 3.2A7.2 7.2 0 0 1 12 4.8Z" />
        </svg>
        <span>المتابعة بحساب Google</span>
      </button>
      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--glass-bg-soft)]" role="tablist" aria-label="نوع الدخول">
        {(
          [
            ['signup', 'حساب جديد'],
            ['signin', 'عندي حساب'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            onClick={() => {
              setMode(id);
              setError('');
            }}
            className={`min-h-10 rounded-lg text-xs font-bold cursor-pointer ${mode === id ? 'accent-btn' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            if (mode === 'signin') {
              await signInWithEmailAndPassword(auth, email.trim(), password);
              return;
            }
            if (!isStrongPassword(password)) throw { code: 'auth/weak-password' };
            setSending(true);
            try {
              await createUserWithEmailAndPassword(auth, email.trim(), password);
              setSent(await requestVerificationEmail('student'));
            } finally {
              setSending(false);
            }
          });
        }}
      >
        <label className="block space-y-1.5 text-xs font-bold">
          <span>البريد الإلكتروني</span>
          <input type="email" required dir="ltr" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={field} />
        </label>
        <div className="space-y-1.5 text-xs font-bold">
          <label htmlFor="account-password" className="block">كلمة المرور</label>
          <PasswordInput
            id="account-password"
            required
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={field}
          />
          {mode === 'signup' ? <p className="font-normal text-slate-500 dark:text-slate-400">{PASSWORD_HINT}</p> : null}
        </div>
        {error ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
        <button disabled={busy} className="w-full min-h-12 rounded-xl accent-btn font-black text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          {mode === 'signup' ? 'إنشاء الحساب' : 'تسجيل الدخول'}
        </button>
        {mode === 'signin' ? (
          <a href="/reset" className="block text-center text-xs font-bold text-[var(--accent)]">
            نسيت كلمة المرور؟
          </a>
        ) : null}
      </form>
    </div>
  );
}
