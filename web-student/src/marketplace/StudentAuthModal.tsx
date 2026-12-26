import { useEffect, useState } from 'react';
import { DialogGuard } from '../components/DialogGuard';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { Loader2, X } from 'lucide-react';
import { auth, db } from '../lib/firebase';
import { authErrorMessage } from '../lib/authErrors';
import { requestVerificationEmail } from '../lib/authEmail';
import { googleErrorMessage, linkWaitingGoogle, signInWithGoogle } from '../lib/googleSignIn';
import { saveStudentProfile } from '../lib/marketplaceApi';
import { refreshVerifiedState } from '../lib/emailVerificationApi';
import { GoogleButton } from '../components/GoogleButton';
import { PasswordInput } from '../components/PasswordInput';
import { PasswordRules } from '../components/PasswordRules';
import { VerifyEmailPanel } from '../components/VerifyEmailPanel';
import { EGYPT_GOVERNORATES, GRADE_LEVELS } from '../types/marketplace';
import { WEAK_PASSWORD, isStrongPassword } from '../lib/passwordRule';

interface StudentAuthModalProps {
  open: boolean;
  onClose: () => void;
  onAuthenticated: (user: User, profile: StudentProfileDraft) => void;
  title?: string;
}

export interface StudentProfileDraft {
  displayName: string;
  email: string;
  gradeLevel: string;
  phone: string;
  guardianPhone: string;
  governorate: string;
  city: string;
}

export function StudentAuthModal({ open, onClose, onAuthenticated, title = 'سجّل دخولك كطالب' }: StudentAuthModalProps) {
  const [step, setStep] = useState<'auth' | 'verify' | 'profile' | 'loading' | 'failed'>('auth');
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pendingUser, setPendingUser] = useState<User | null>(null);
  // "Check your inbox" step: whether the first message has just been sent, or why it could not be.
  const [verifyJustSent, setVerifyJustSent] = useState(false);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [draft, setDraft] = useState<StudentProfileDraft>({
    displayName: '',
    email: '',
    gradeLevel: 'تالتة ثانوي',
    phone: '',
    guardianPhone: '',
    governorate: 'القاهرة',
    city: '',
  });

  // Someone who is already signed in is never asked to sign in again: an unconfirmed address (for example after the
  // enrollment was refused) opens the "check your inbox" step, a confirmed one opens what is missing from the profile.
  useEffect(() => {
    if (!open) return;
    setError('');
    const current = auth.currentUser;
    if (!current) {
      setStep('auth');
    } else if (current.emailVerified) {
      loadProfile(current);
    } else {
      setPendingUser(current);
      setVerifyJustSent(false);
      setVerifyError(null);
      setStep('verify');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  /** Not the form on a failed read: an empty form would write over the saved profile. */
  function loadProfile(u: User) {
    setStep('loading');
    afterAuth(u).catch(() => setStep('failed'));
  }

  async function afterAuth(u: User, justCreated = false) {
    // Email + password accounts must confirm the address first (Google accounts arrive confirmed).
    if (!u.emailVerified) {
      setPendingUser(u);
      let justSent = false;
      let sendError: string | null = null;
      if (justCreated) {
        // Send the first message before the step opens, so it can say so.
        const sent = await requestVerificationEmail('student');
        justSent = sent.ok;
        sendError = sent.ok ? null : sent.message;
      }
      setVerifyJustSent(justSent);
      setVerifyError(sendError);
      setStep('verify');
      return;
    }
    const snap = await getDoc(doc(db, 'users', u.uid));
    if (snap.exists()) {
      const d = snap.data();
      if (d.displayName && d.phone && d.gradeLevel) {
        onAuthenticated(u, {
          displayName: d.displayName || u.displayName || '',
          email: d.email || u.email || '',
          gradeLevel: d.gradeLevel || 'تالتة ثانوي',
          phone: d.phone || '',
          guardianPhone: d.guardianPhone || '',
          governorate: d.governorate || 'القاهرة',
          city: d.city || '',
        });
        onClose();
        return;
      }
      setDraft({
        displayName: d.displayName || u.displayName || '',
        email: d.email || u.email || '',
        gradeLevel: d.gradeLevel || 'تالتة ثانوي',
        phone: d.phone || '',
        guardianPhone: d.guardianPhone || '',
        governorate: d.governorate || 'القاهرة',
        city: d.city || '',
      });
    } else {
      setDraft((prev) => ({
        ...prev,
        displayName: u.displayName || prev.displayName,
        email: u.email || prev.email,
      }));
    }
    setPendingUser(u);
    setStep('profile');
  }

  async function handleGoogle() {
    setBusy(true);
    setError('');
    try {
      const res = await signInWithGoogle();
      // signed in: from here a failure is about loading the profile, not about Google
      if (res) await afterAuth(res.user).catch(() => setStep('failed'));
    } catch (e: unknown) {
      setError(googleErrorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleEmailAuth(e: React.FormEvent) {
    e.preventDefault();
    if (mode === 'signup' && !isStrongPassword(password)) {
      setError(WEAK_PASSWORD);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res =
        mode === 'signup'
          ? await createUserWithEmailAndPassword(auth, email.trim(), password)
          : await signInWithEmailAndPassword(auth, email.trim(), password);
      if (mode === 'signup') await updateProfile(res.user, { displayName: name.trim() }).catch(() => undefined);
      else await linkWaitingGoogle(res.user);
      await afterAuth(res.user, mode === 'signup');
    } catch (err: unknown) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  /** Called by the "check your inbox" step. Resolves true once the address is confirmed and the dialog moved on. */
  async function checkVerified(): Promise<boolean> {
    const u = pendingUser ?? auth.currentUser;
    if (!u) return false;
    const confirmed = await refreshVerifiedState(u);
    if (!confirmed) return false;
    await afterAuth(u);
    return true;
  }

  async function backFromVerify() {
    await signOut(auth).catch(() => undefined);
    setPendingUser(null);
    setVerifyJustSent(false);
    setVerifyError(null);
    setError('');
    setMode('signin');
    setStep('auth');
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!pendingUser) return;
    if (draft.displayName.trim().length < 2) {
      setError('اكتب اسمك الكامل');
      return;
    }
    if (draft.phone.trim().length < 8) {
      setError('اكتب رقم هاتف صحيح');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await saveStudentProfile(pendingUser.uid, {
        ...draft,
        email: pendingUser.email || draft.email,
      });
      onAuthenticated(pendingUser, draft);
      onClose();
    } catch {
      setError('تعذر حفظ بيانات حسابك، حاول مرة أخرى');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div dir="rtl" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] shadow-2xl p-6 relative">
        <DialogGuard onClose={onClose} />
        <button
          type="button"
          onClick={onClose}
          className="absolute top-2 left-2 w-11 h-11 flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-white"
          aria-label="إغلاق"
        >
          <X className="w-5 h-5" />
        </button>

        {step === 'loading' ? (
          <div className="py-12 flex justify-center" aria-busy="true">
            <Loader2 className="w-6 h-6 animate-spin text-[#1D4ED8] dark:text-[#60A5FA]" />
          </div>
        ) : step === 'failed' ? (
          <div role="alert" className="py-6 text-center space-y-4">
            <h2 className="text-base font-black text-slate-900 dark:text-white">تعذر تحميل بيانات حسابك</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">تأكد من الاتصال بالإنترنت وحاول مرة أخرى.</p>
            <button
              type="button"
              onClick={() => (auth.currentUser ? loadProfile(auth.currentUser) : setStep('auth'))}
              className="min-h-11 px-6 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-sm font-bold cursor-pointer"
            >
              إعادة المحاولة
            </button>
          </div>
        ) : step === 'auth' ? (
          <div className="space-y-4">
            <div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white">{title}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                أنشئ حساب طالب واحد لمتابعة طلبات الاشتراك وكل مدرسينك (أونلاين وأوفلاين)
              </p>
            </div>

            {error && (
              <div className="text-xs rounded-xl bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/30 px-3 py-2">
                {error}
              </div>
            )}

            <GoogleButton signup={mode === 'signup'} busy={busy} onClick={() => void handleGoogle()} />

            {!showEmailForm ? (
              <button
                type="button"
                onClick={() => setShowEmailForm(true)}
                className="w-full text-center text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-[#1D4ED8] py-1.5 cursor-pointer"
              >
                أو استخدم البريد الإلكتروني وكلمة المرور
              </button>
            ) : (
              <>
                <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <div className="flex-1 h-px bg-slate-200 dark:bg-[#1F2937]" />
                  <span>أو بالبريد الإلكتروني</span>
                  <div className="flex-1 h-px bg-slate-200 dark:bg-[#1F2937]" />
                </div>

                <form onSubmit={handleEmailAuth} className="space-y-3">
                  {mode === 'signup' ? (
                    <input
                      required
                      minLength={2}
                      maxLength={80}
                      name="name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-label="الاسم"
                      autoComplete="name"
                      placeholder="الاسم"
                      className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2.5 text-sm outline-none focus:border-[#1D4ED8]"
                    />
                  ) : null}
                  <input
                    type="email"
                    required
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    name="email"
                    aria-label="البريد الإلكتروني"
                    autoComplete={mode === 'signup' ? 'email' : 'username'}
                    placeholder="name@example.com"
                    className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2.5 text-sm outline-none focus:border-[#1D4ED8]"
                  />
                  <PasswordInput
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-label="كلمة المرور"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    name="password"
                    placeholder="كلمة المرور"
                    className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] ps-3 py-2.5 text-sm outline-none focus:border-[#1D4ED8]"
                  />
                  {mode === 'signup' ? <PasswordRules password={password} /> : null}
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold py-2.5 text-sm transition disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? 'جارٍ التنفيذ...' : mode === 'signup' ? 'إنشاء حساب جديد' : 'تسجيل الدخول'}
                  </button>
                </form>

                {mode === 'signin' ? (
                  <a href="/reset" className="min-h-11 flex items-center justify-center text-xs font-bold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline">
                    نسيت الباسورد؟
                  </a>
                ) : null}

                <div className="text-center text-xs text-slate-500 dark:text-slate-400">
                  {mode === 'signin' ? (
                    <>
                      معندكش حساب؟{' '}
                      <button type="button" onClick={() => setMode('signup')} className="min-h-11 px-1 font-bold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline cursor-pointer">
                        إنشاء حساب طالب
                      </button>
                    </>
                  ) : (
                    <>
                      عندك حساب بالفعل؟{' '}
                      <button type="button" onClick={() => setMode('signin')} className="min-h-11 px-1 font-bold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline cursor-pointer">
                        تسجيل الدخول
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        ) : step === 'verify' ? (
          <VerifyEmailPanel
            email={pendingUser?.email || email}
            audience="student"
            justSent={verifyJustSent}
            initialError={verifyError}
            onCheck={() => checkVerified()}
            onBack={backFromVerify}
          />
        ) : (
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <div>
              <h2 className="text-lg font-black text-slate-900 dark:text-white">استكمل بيانات الطالب</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">خطوة واحدة فقط لتسهيل قبول اشتراكاتك لدى المدرسين</p>
            </div>

            {error && (
              <div className="text-xs rounded-xl bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-500/30 px-3 py-2">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="auth-displayName" className="text-xs font-bold text-slate-600 dark:text-slate-300">الاسم الكامل *</label>
              <input
                required
                id="auth-displayName"
                value={draft.displayName}
                onChange={(e) => setDraft({ ...draft, displayName: e.target.value })}
                className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-sm outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="auth-gradeLevel" className="text-xs font-bold text-slate-600 dark:text-slate-300">الصف الدراسي *</label>
                <select
                  id="auth-gradeLevel"
                value={draft.gradeLevel}
                  onChange={(e) => setDraft({ ...draft, gradeLevel: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-2.5 py-2 text-sm outline-none focus:border-[#1D4ED8]"
                >
                  {GRADE_LEVELS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="auth-governorate" className="text-xs font-bold text-slate-600 dark:text-slate-300">المحافظة *</label>
                <select
                  id="auth-governorate"
                value={draft.governorate}
                  onChange={(e) => setDraft({ ...draft, governorate: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-2.5 py-2 text-sm outline-none focus:border-[#1D4ED8]"
                >
                  {EGYPT_GOVERNORATES.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="auth-phone" className="text-xs font-bold text-slate-600 dark:text-slate-300">رقم الهاتف / واتساب *</label>
              <input
                required
                dir="ltr"
                id="auth-phone"
                value={draft.phone}
                onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                placeholder="01xxxxxxxxx"
                className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-sm outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="auth-guardianPhone" className="text-xs font-bold text-slate-600 dark:text-slate-300">هاتف ولي الأمر (اختياري)</label>
                <input
                  dir="ltr"
                  id="auth-guardianPhone"
                value={draft.guardianPhone}
                  onChange={(e) => setDraft({ ...draft, guardianPhone: e.target.value })}
                  placeholder="01xxxxxxxxx"
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-sm outline-none focus:border-[#1D4ED8]"
                />
              </div>
              <div>
                <label htmlFor="auth-city" className="text-xs font-bold text-slate-600 dark:text-slate-300">المدينة / المنطقة</label>
                <input
                  id="auth-city"
                value={draft.city}
                  onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                  placeholder="مثال: مدينة نصر"
                  className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-sm outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold py-2.5 text-sm transition disabled:opacity-60"
            >
              {busy ? 'جارٍ الحفظ...' : 'حفظ البيانات والمتابعة'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
