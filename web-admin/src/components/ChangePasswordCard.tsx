import { useState, type FormEvent } from 'react';
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth';
import { AlertCircle, CheckCircle2, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { auth } from '../lib/firebase';
import { PasswordInput } from './PasswordInput';
import { cardCls, inputCls, primaryBtn } from '../admin/ui';
import { PASSWORD_HINT, WEAK_PASSWORD, isStrongPassword } from '../lib/passwordRule';

const AUTH_ERRORS: Record<string, string> = {
  'auth/wrong-password': 'كلمة المرور الحالية غير صحيحة.',
  'auth/invalid-credential': 'كلمة المرور الحالية غير صحيحة.',
  'auth/weak-password': WEAK_PASSWORD,
  'auth/password-does-not-meet-requirements': WEAK_PASSWORD,
  'auth/too-many-requests': 'محاولات كثيرة متتالية. انتظر قليلاً ثم حاول مرة أخرى.',
  'auth/requires-recent-login': 'انتهت صلاحية الجلسة. سجّل الدخول مرة أخرى ثم أعد المحاولة.',
};

/** Admin panel page/card for in-app password changes via Firebase reauthentication. */
export function AdminSecuritySettingsPage({
  email,
  displayName,
  notify,
}: {
  email?: string | null;
  displayName?: string | null;
  notify: (msg: string, tone?: 'ok' | 'err') => void;
}) {
  const user = auth.currentUser;
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const accountEmail = user?.email || email || '';
  const hasPasswordProvider = user ? user.providerData.some((p) => p.providerId === 'password') : true;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!user || !user.email) {
      setError('تعذر العثور على جلسة الحساب الحالية. سجّل الدخول مرة أخرى.');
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
      notify(msg);
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      const msg = AUTH_ERRORS[code] ?? 'تعذر تحديث كلمة المرور. حاول مرة أخرى.';
      setError(msg);
      notify(msg, 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="flex items-center gap-3">
        <div className="w-11 h-11 rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] text-[var(--accent)] flex items-center justify-center shrink-0">
          <ShieldCheck className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl font-black text-slate-900 dark:text-white">الأمان وتغيير كلمة المرور</h1>
          <p className="text-xs text-[var(--text-muted)]">
            {displayName ? `${displayName} · ` : ''}
            <span dir="ltr" className="font-mono">{accountEmail || '—'}</span>
          </p>
        </div>
      </div>

      <section className={`${cardCls} p-6 space-y-4`}>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">
          يمكنك تحديث كلمة مرور حساب الإدارة مباشرة من هنا بعد التحقق من كلمة المرور الحالية، دون الحاجة لإرسال بريد إلكتروني.
        </p>

        {!hasPasswordProvider ? (
          <div className="rounded-2xl bg-[var(--glass-bg-soft)] border border-[var(--glass-border)] p-4 text-xs text-[var(--text-muted)]">
            هذا الحساب مرتبط بتسجيل دخول خارجي (Google) ولا يستخدم كلمة مرور محلية.
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <label htmlFor="adm-cur-pw" className="block text-xs font-bold text-[var(--text-muted)]">
                كلمة المرور الحالية
              </label>
              <PasswordInput
                id="adm-cur-pw"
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="adm-new-pw" className="block text-xs font-bold text-[var(--text-muted)]">
                  كلمة المرور الجديدة
                </label>
                <PasswordInput
                  id="adm-new-pw"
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

              <div className="space-y-1.5">
                <label htmlFor="adm-confirm-pw" className="block text-xs font-bold text-[var(--text-muted)]">
                  تأكيد كلمة المرور الجديدة
                </label>
                <PasswordInput
                  id="adm-confirm-pw"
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
              <div role="alert" className="flex items-center gap-2 p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-xs font-bold text-rose-600 dark:text-rose-300">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            {success ? (
              <div role="status" className="flex items-center gap-2 p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{success}</span>
              </div>
            ) : null}

            <div className="flex justify-start pt-1">
              <button type="submit" disabled={busy} className={primaryBtn}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
                <span>{busy ? 'جارٍ التحديث...' : 'تحديث كلمة المرور'}</span>
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
