import { useEffect, useState } from 'react';
import { applyActionCode } from 'firebase/auth';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { auth } from '../lib/firebase';
import { PRODUCT_NAME } from '../lib/brand';
import { hostKind } from '../lib/hosts';
import { useDarkMode } from '../hooks/useDarkMode';
import { ThemeSwitch } from './ThemeSwitch';

type Phase = 'working' | 'done' | 'failed';

/**
 * A link can only be applied once. React runs effects twice in development (and a remount can happen anywhere),
 * so both runs share one request per code instead of the second one failing on an already-used code.
 */
const applyingCodes = new Map<string, Promise<void>>();
function applyOnce(code: string): Promise<void> {
  let pending = applyingCodes.get(code);
  if (!pending) {
    pending = applyActionCode(auth, code);
    applyingCodes.set(code, pending);
  }
  return pending;
}

/** Teacher links open on the teachers site and student links on the student site; local and legacy hosts say so in the link. */
function linkAudience(): 'teacher' | 'student' {
  const kind = hostKind();
  if (kind === 'student') return 'student';
  if (kind === 'teacher') return 'teacher';
  return new URLSearchParams(window.location.search).get('aud') === 'student' ? 'student' : 'teacher';
}

/** Landing page of the link in the verification email: confirms the address, then points the user back to the app. */
export function VerifyEmailScreen() {
  const [isDark, toggleDark] = useDarkMode();
  const [phase, setPhase] = useState<Phase>('working');
  const audience = linkAudience();

  useEffect(() => {
    let cancelled = false;
    const code = new URLSearchParams(window.location.search).get('oobCode') || '';
    (async () => {
      try {
        if (!code) throw new Error('missing-code');
        await applyOnce(code);
        if (!cancelled) setPhase('done');
      } catch {
        // Opening the same link twice fails the second time: that is still a success when this browser's account is confirmed.
        await auth.authStateReady().catch(() => undefined);
        const current = auth.currentUser;
        const confirmed = current ? await current.reload().then(() => current.emailVerified).catch(() => false) : false;
        if (!cancelled) setPhase(confirmed ? 'done' : 'failed');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const continueHref = audience === 'student' ? '/explore' : '/?login=1';
  const continueLabel = audience === 'student' ? 'العودة إلى NexoraEDU' : 'متابعة إلى حسابك';

  return (
    <div dir="rtl" className="min-h-screen flex flex-col items-center justify-center p-6 bg-[var(--bg-base)] relative">
      <div className="fixed top-4 end-4 z-20">
        <ThemeSwitch isDark={isDark} onToggle={toggleDark} compact />
      </div>

      <main className="w-full max-w-md glass-card rounded-3xl shadow-xl p-8 text-center" aria-live="polite">
        <img src="/icon-192.png" alt={PRODUCT_NAME} className="w-20 h-20 mx-auto rounded-2xl shadow-lg mb-4" />
        <h1 className="text-2xl font-black text-slate-900 dark:text-white">{PRODUCT_NAME}</h1>

        {phase === 'working' ? (
          <div className="mt-8 py-6 flex flex-col items-center gap-3 text-sm text-slate-500 dark:text-slate-400">
            <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)]" aria-hidden="true" />
            <span>جارٍ تفعيل بريدك الإلكتروني...</span>
          </div>
        ) : phase === 'done' ? (
          <div className="mt-6 space-y-4">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-[var(--accent-soft)] text-emerald-600 dark:text-emerald-300 flex items-center justify-center">
              <CheckCircle2 className="w-8 h-8" aria-hidden="true" />
            </div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white">تم تفعيل بريدك الإلكتروني</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {audience === 'student'
                ? 'يمكنك الآن العودة إلى الصفحة التي كنت فيها لإكمال الاشتراك، أو المتابعة من الزر أدناه.'
                : 'ارجع إلى صفحة التسجيل وسيُكمل إنشاء حسابك تلقائياً، أو سجّل الدخول من الزر أدناه.'}
            </p>
            <a
              href={continueHref}
              className="min-h-11 inline-flex items-center justify-center px-6 py-2.5 rounded-2xl accent-btn text-sm font-bold"
            >
              {continueLabel}
            </a>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-red-50 dark:bg-[#3D161E] text-red-600 dark:text-red-300 flex items-center justify-center">
              <XCircle className="w-8 h-8" aria-hidden="true" />
            </div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white">رابط التفعيل غير صالح</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              قد يكون الرابط قد انتهت صلاحيته أو استُخدم من قبل. سجّل الدخول ثم اطلب رسالة تفعيل جديدة.
            </p>
            <a
              href={continueHref}
              className="min-h-11 inline-flex items-center justify-center px-6 py-2.5 rounded-2xl accent-btn text-sm font-bold"
            >
              {audience === 'student' ? 'العودة إلى NexoraEDU' : 'تسجيل الدخول'}
            </a>
          </div>
        )}
      </main>
    </div>
  );
}
