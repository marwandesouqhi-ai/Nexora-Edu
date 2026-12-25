import { useState, type FormEvent } from 'react';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword, type User } from 'firebase/auth';
import { AlertCircle, CheckCircle2, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { PasswordInput } from './PasswordInput';
import { accountCard } from './AccountShell';
import { PASSWORD_HINT, WEAK_PASSWORD, isStrongPassword } from '../lib/passwordRule';

const inputCls =
  'w-full px-3.5 py-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-sm text-[var(--text-main)] outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 transition';

const AUTH_ERRORS: Record<string, string> = {
  'auth/wrong-password': 'كلمة المرور الحالية غير صحيحة.',
  'auth/invalid-credential': 'كلمة المرور الحالية غير صحيحة.',
  'auth/weak-password': WEAK_PASSWORD,
  'auth/password-does-not-meet-requirements': WEAK_PASSWORD,
  'auth/too-many-requests': 'محاولات كثيرة متتالية. انتظر قليلاً ثم حاول مرة أخرى.',
  'auth/requires-recent-login': 'انتهت صلاحية الجلسة. سجّل الدخول مرة أخرى ثم أعد المحاولة.',
};

/** In-app password change for signed-in users using Firebase reauthentication. */
export function ChangePasswordCard({ user }: { user: User }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const hasPasswordProvider = user.providerData.some((p) => p.providerId === 'password');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!user.email) {
      setError('لا يوجد بريد إلكتروني مرتبط بهذا الحساب.');
      return;
    }
    if (!currentPassword) {
      setError('أدخل كلمة المرور الحالية.');
      return;
    }
    if (!isStrongPassword(newPassword)) {
      setError(WEAK_PASSWORD);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('كلمتا المرور الجديدتان غير متطابقتين.');
      return;
    }
    if (newPassword === currentPassword) {
      setError('كلمة المرور الجديدة يجب أن تكون مختلفة عن الحالية.');
      return;
    }

    setBusy(true);
    try {
      const credential = EmailAuthProvider.credential(user.email, currentPassword);
      await reauthenticateWithCredential(user, credential);
      await updatePassword(user, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setSuccess('تم تحديث كلمة المرور بنجاح.');
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      setError(AUTH_ERRORS[code] ?? 'تعذر تحديث كلمة المرور. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`${accountCard} space-y-4`} aria-label="الأمان وتغيير كلمة المرور">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
          <ShieldCheck className="w-5 h-5" />
        </div>
        <div className="min-w-0">
          <h2 className="font-black text-base">الأمان وتغيير كلمة المرور</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            غيّر كلمة المرور مباشرة من هنا باستخدام كلمة المرور الحالية دون انتظار بريد إلكتروني.
          </p>
        </div>
      </div>

      {!hasPasswordProvider ? (
        <div className="rounded-xl bg-[var(--glass-bg-soft)] border border-[var(--glass-border)] p-4 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          حسابك مسجّل عبر <strong>Google</strong> ولا يستخدم كلمة مرور محلية. لإدارة كلمة المرور أو الأمان، استخدم إعدادات حساب Google الخاص بك.
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <div className="space-y-1">
            <label htmlFor="stu-cur-pw" className="block text-xs font-bold text-slate-600 dark:text-slate-300">
              كلمة المرور الحالية
            </label>
            <PasswordInput
              id="stu-cur-pw"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                setError('');
                setSuccess('');
              }}
              placeholder="أدخل كلمة المرور الحالية"
              className={`${inputCls} text-left`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="stu-new-pw" className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                كلمة المرور الجديدة
              </label>
              <PasswordInput
                id="stu-new-pw"
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  setError('');
                  setSuccess('');
                }}
                placeholder={PASSWORD_HINT}
                className={`${inputCls} text-left`}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="stu-confirm-pw" className="block text-xs font-bold text-slate-600 dark:text-slate-300">
                تأكيد كلمة المرور الجديدة
              </label>
              <PasswordInput
                id="stu-confirm-pw"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => {
                  setConfirmPassword(e.target.value);
                  setError('');
                  setSuccess('');
                }}
                placeholder="أعد كتابة كلمة المرور الجديدة"
                className={`${inputCls} text-left`}
              />
            </div>
          </div>

          {error ? (
            <div role="alert" className="flex items-center gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs font-bold text-red-600 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          {success ? (
            <div role="status" className="flex items-center gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-bold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{success}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="min-h-11 px-5 rounded-xl accent-btn text-sm font-black inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              <span>{busy ? 'جارٍ التحديث...' : 'تحديث كلمة المرور'}</span>
            </button>
            <a href="/reset" className="text-xs font-bold text-[var(--accent)] hover:underline">
              نسيت كلمة المرور الحالية؟
            </a>
          </div>
        </form>
      )}
    </section>
  );
}
