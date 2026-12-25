import { useState, type FormEvent } from 'react';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { AlertCircle, CheckCircle2, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { auth } from '../lib/firebase';
import { PasswordInput } from './PasswordInput';
import { PASSWORD_HINT, WEAK_PASSWORD, isStrongPassword } from '../lib/passwordRule';

const inputCls =
  'w-full px-3.5 py-2.5 rounded-2xl glass-input text-base sm:text-sm outline-none focus:border-[var(--accent-border)] transition';

const AUTH_ERRORS: Record<string, string> = {
  'auth/wrong-password': 'كلمة المرور الحالية غير صحيحة.',
  'auth/invalid-credential': 'كلمة المرور الحالية غير صحيحة.',
  'auth/weak-password': WEAK_PASSWORD,
  'auth/password-does-not-meet-requirements': WEAK_PASSWORD,
  'auth/too-many-requests': 'محاولات كثيرة متتالية. انتظر قليلاً ثم حاول مرة أخرى.',
  'auth/requires-recent-login': 'انتهت صلاحية الجلسة. سجّل الدخول مرة أخرى ثم أعد المحاولة.',
};

/** In-app password change for signed-in teachers and assistants using Firebase reauthentication. */
export function ChangePasswordCard({
  onSuccess,
}: {
  onSuccess?: (msg: string) => void;
}) {
  const user = auth.currentUser;
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  if (!user) return null;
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
      const msg = 'تم تحديث كلمة المرور بنجاح.';
      setSuccess(msg);
      onSuccess?.(msg);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      setError(AUTH_ERRORS[code] ?? 'تعذر تحديث كلمة المرور. حاول مرة أخرى.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pt-4 mt-2 border-t border-[var(--glass-border)] space-y-3">
      <div className="flex items-center gap-2">
        <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0" />
        <h3 className="font-black text-sm text-[var(--text-main)]">الأمان وتغيير كلمة المرور</h3>
      </div>

      {!hasPasswordProvider ? (
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          حسابك مسجّل عبر <strong>Google</strong> ولا يستخدم كلمة مرور محلية. يمكنك إدارة كلمة المرور من إعدادات حساب Google.
        </p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          <div className="space-y-1">
            <label htmlFor="tch-cur-pw" className="block text-xs font-bold text-[var(--text-muted)]">
              كلمة المرور الحالية
            </label>
            <PasswordInput
              id="tch-cur-pw"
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
              <label htmlFor="tch-new-pw" className="block text-xs font-bold text-[var(--text-muted)]">
                كلمة المرور الجديدة
              </label>
              <PasswordInput
                id="tch-new-pw"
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
              <label htmlFor="tch-confirm-pw" className="block text-xs font-bold text-[var(--text-muted)]">
                تأكيد كلمة المرور الجديدة
              </label>
              <PasswordInput
                id="tch-confirm-pw"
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
              className="min-h-10 px-5 rounded-full accent-btn text-xs font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5" />}
              <span>{busy ? 'جارٍ التحديث...' : 'تحديث كلمة المرور'}</span>
            </button>
            <a href="/reset" className="text-xs font-bold text-[var(--accent)] hover:underline">
              نسيت كلمة المرور الحالية؟
            </a>
          </div>
        </form>
      )}
    </div>
  );
}
