import { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { Loader2 } from 'lucide-react';
import { auth } from '../lib/firebase';
import { authErrorMessage } from '../lib/authErrors';
import { googleErrorMessage, linkWaitingGoogle, signInWithGoogle } from '../lib/googleSignIn';
import { requestVerificationEmail } from '../lib/authEmail';
import { refreshVerifiedState } from '../lib/emailVerificationApi';
import { VerifyEmailPanel } from './VerifyEmailPanel';
import { PasswordInput } from './PasswordInput';
import { GoogleButton } from './GoogleButton';
import { PasswordRules } from './PasswordRules';
import { isStrongPassword } from '../lib/passwordRule';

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
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState<{ ok: boolean; message: string } | null>(null);
  const [sending, setSending] = useState(false);

  const run = async (work: () => Promise<unknown>, explain: (e: unknown) => string = authErrorMessage) => {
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
      <GoogleButton signup={mode === 'signup'} busy={busy} onClick={() => void run(signInWithGoogle, googleErrorMessage)} />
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
              await linkWaitingGoogle((await signInWithEmailAndPassword(auth, email.trim(), password)).user);
              return;
            }
            if (!isStrongPassword(password)) throw { code: 'auth/weak-password' };
            setSending(true);
            try {
              const { user: created } = await createUserWithEmailAndPassword(auth, email.trim(), password);
              await updateProfile(created, { displayName: name.trim() }).catch(() => undefined);
              setSent(await requestVerificationEmail('student'));
            } finally {
              setSending(false);
            }
          });
        }}
      >
        {mode === 'signup' ? (
          <label className="block space-y-1.5 text-xs font-bold">
            <span>الاسم</span>
            <input required minLength={2} maxLength={80} name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="اسمك زي ما تحب نناديك" className={field} />
          </label>
        ) : null}
        <label className="block space-y-1.5 text-xs font-bold">
          <span>البريد الإلكتروني</span>
          <input type="email" name="email" required dir="ltr" autoComplete={mode === 'signup' ? 'email' : 'username'} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" className={field} />
        </label>
        <div className="space-y-1.5 text-xs font-bold">
          <label htmlFor="account-password" className="block">كلمة المرور</label>
          <PasswordInput
            id="account-password"
            name="password"
            required
            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={field}
          />
          {mode === 'signup' ? <PasswordRules password={password} /> : null}
        </div>
        {error ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
        <button disabled={busy} className="w-full min-h-12 rounded-xl accent-btn font-black text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
          {mode === 'signup' ? 'إنشاء الحساب' : 'تسجيل الدخول'}
        </button>
        {mode === 'signin' ? (
          <a href="/reset" className="block text-center text-xs font-bold text-[var(--accent)]">
            نسيت الباسورد؟
          </a>
        ) : null}
      </form>
    </div>
  );
}
