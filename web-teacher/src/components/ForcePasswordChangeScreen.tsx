import { useState, type FormEvent } from 'react';
import {
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  type User,
} from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { Eye, EyeOff, KeyRound, LogOut, Moon, ShieldCheck, Sun } from 'lucide-react';
import { functions } from '../lib/firebase';
import { PRODUCT_NAME } from '../lib/brand';
import type { UserProfile } from '../types/models';
import { userMessage } from '../lib/userMessage';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { PASSWORD_HINT, WEAK_PASSWORD, isStrongPassword, isWeakPasswordCode } from '../lib/passwordRule';

interface ForcePasswordChangeScreenProps {
  user: User;
  profile: UserProfile;
  isDark: boolean;
  onToggleDark: () => void;
  onLogout: () => void;
}

export function ForcePasswordChangeScreen({
  user,
  profile,
  isDark,
  onToggleDark,
  onLogout,
}: ForcePasswordChangeScreenProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);
  const [busy, setBusy] = useState(false);
  /** The new password, once it is saved: a second try then only opens the account. */
  const [saved, setSaved] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setFieldError(null);
    setFormError(null);

    if (!currentPassword) {
      setFieldError({ field: 'currentPassword', message: 'يرجى إدخال كلمة المرور المؤقتة الحالية.' });
      return;
    }
    if (!isStrongPassword(newPassword)) {
      setFieldError({ field: 'newPassword', message: WEAK_PASSWORD });
      return;
    }
    if (newPassword === currentPassword) {
      setFieldError({ field: 'newPassword', message: 'يجب اختيار كلمة مرور جديدة مختلفة عن كلمة المرور المؤقتة.' });
      return;
    }
    if (confirmPassword !== newPassword) {
      setFieldError({ field: 'confirmPassword', message: 'كلمتا المرور غير متطابقتين.' });
      return;
    }

    if (!user.email) {
      setFormError('تعذر التحقق من البريد الإلكتروني للحساب.');
      return;
    }

    setBusy(true);
    try {
      if (saved !== newPassword) {
        const cred = EmailAuthProvider.credential(user.email, saved ?? currentPassword);
        await reauthenticateWithCredential(user, cred);
        await updatePassword(user, newPassword);
        setSaved(newPassword);
      }
      // the server sees that the password changed and opens the account (functions/passwordChange.js)
      await httpsCallable(functions, 'confirmPasswordChanged')();
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setFieldError({ field: 'currentPassword', message: 'كلمة المرور المؤقتة غير صحيحة.' });
      } else if (isWeakPasswordCode(code)) {
        setFieldError({ field: 'newPassword', message: WEAK_PASSWORD });
      } else if (code === 'auth/too-many-requests') {
        setFormError('محاولات كثيرة متتالية. انتظر قليلاً وحاول مرة أخرى.');
      } else {
        setFormError(userMessage(err, 'تعذر تحديث كلمة المرور.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    'w-full py-3 px-4 rounded-2xl border border-[var(--glass-border)] bg-white dark:bg-[var(--bg-base)] text-slate-900 dark:text-white text-base outline-none focus:border-[var(--accent-border)]';

  return (
    <div dir="rtl" className="min-h-dvh w-full flex flex-col items-center py-8 px-4 bg-[var(--bg-base)] relative">
      <EducationBackground screen="login" />
      <button
        type="button"
        onClick={onToggleDark}
        aria-label="تبديل المظهر"
        className="absolute top-5 end-5 min-w-10 min-h-10 flex items-center justify-center p-2.5 rounded-xl glass-card text-slate-700 dark:text-slate-200 shadow-sm hover:border-[var(--accent-border)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
        title="تبديل المظهر"
      >
        {isDark ? <Sun className="w-5 h-5 text-amber-400" /> : <Moon className="w-5 h-5" />}
      </button>

      <div className="my-auto w-full max-w-md glass-card rounded-3xl shadow-xl p-8 text-center">
        <div className="w-16 h-16 mx-auto rounded-2xl bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center mb-4">
          <KeyRound className="w-8 h-8" />
        </div>
        <div className="text-xs font-bold text-[var(--accent)] mb-1">{PRODUCT_NAME}</div>
        <h1 className="text-xl font-black text-slate-900 dark:text-white">تعيين كلمة مرور جديدة (إلزامي)</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
          مرحباً <span className="font-bold text-slate-700 dark:text-slate-200">{profile.displayName}</span> — يجب تغيير كلمة المرور المؤقتة إلى كلمة مرور خاصة بك قبل الدخول إلى لوحة العمل.
        </p>

        {formError ? (
          <div className="mt-4 p-3 rounded-2xl bg-red-50 dark:bg-[#3D161E] border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-200">
            {formError}
          </div>
        ) : null}

        <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-3 text-right">
          <div>
            <label htmlFor="force-current-pw" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
              كلمة المرور المؤقتة (الحالية)
            </label>
            <input
              id="force-current-pw"
              type={showPasswords ? 'text' : 'password'}
              dir="ltr"
              value={currentPassword}
              onChange={(e) => {
                setCurrentPassword(e.target.value);
                setFieldError(null);
                setFormError(null);
              }}
              placeholder="••••••••"
              autoComplete="current-password"
              className={inputClass}
            />
            {fieldError?.field === 'currentPassword' ? (
              <p className="mt-1 text-xs font-semibold text-red-600 dark:text-red-300">{fieldError.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="force-new-pw" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
              كلمة المرور الجديدة
            </label>
            <input
              id="force-new-pw"
              type={showPasswords ? 'text' : 'password'}
              dir="ltr"
              value={newPassword}
              onChange={(e) => {
                setNewPassword(e.target.value);
                setFieldError(null);
                setFormError(null);
              }}
              placeholder={PASSWORD_HINT}
              autoComplete="new-password"
              className={inputClass}
            />
            {fieldError?.field === 'newPassword' ? (
              <p className="mt-1 text-xs font-semibold text-red-600 dark:text-red-300">{fieldError.message}</p>
            ) : null}
          </div>

          <div>
            <label htmlFor="force-confirm-pw" className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
              تأكيد كلمة المرور الجديدة
            </label>
            <input
              id="force-confirm-pw"
              type={showPasswords ? 'text' : 'password'}
              dir="ltr"
              value={confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.target.value);
                setFieldError(null);
                setFormError(null);
              }}
              placeholder="أعد كتابة كلمة المرور الجديدة"
              autoComplete="new-password"
              className={inputClass}
            />
            {fieldError?.field === 'confirmPassword' ? (
              <p className="mt-1 text-xs font-semibold text-red-600 dark:text-red-300">{fieldError.message}</p>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => setShowPasswords((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-[var(--accent)] cursor-pointer"
          >
            {showPasswords ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            <span>{showPasswords ? 'إخفاء كلمات المرور' : 'إظهار كلمات المرور'}</span>
          </button>

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-12 py-3.5 px-6 rounded-2xl bg-[var(--accent)] hover:bg-[var(--accent)] disabled:opacity-60 text-white font-bold text-sm shadow-lg shadow-[#10B981]/25 flex items-center justify-center gap-2 cursor-pointer"
          >
            <ShieldCheck className="w-5 h-5" />
            <span>{busy ? 'جارٍ حفظ كلمة المرور...' : 'حفظ كلمة المرور والدخول'}</span>
          </button>
        </form>

        <button
          type="button"
          onClick={onLogout}
          className="mt-4 min-h-11 inline-flex items-center justify-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-red-600 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>تسجيل الخروج</span>
        </button>
      </div>
    </div>
  );
}
