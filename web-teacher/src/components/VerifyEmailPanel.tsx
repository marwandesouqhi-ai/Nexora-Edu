import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, Mail, RefreshCw, AlertTriangle } from 'lucide-react';
import { requestVerificationEmail, type VerificationAudience } from '../lib/emailVerificationApi';

/** Seconds the server makes a user wait between two verification emails. */
const RESEND_COOLDOWN_SECONDS = 60;
/** How often the open screen quietly asks Auth whether the link has been clicked (on any device). */
const POLL_MS = 6000;

interface VerifyEmailPanelProps {
  email: string;
  audience: VerificationAudience;
  /** True right after sign-up, when the first message has just been sent. */
  justSent?: boolean;
  /** Shown when sending the first message failed: the user can still ask for another one. */
  initialError?: string | null;
  /**
   * Re-reads the account. Resolves true once the address is confirmed and the parent has taken over.
   * `manual` is false for the quiet background checks (focus / timer), true when the user pressed the button.
   */
  onCheck: (manual: boolean) => Promise<boolean>;
  /** Leaves this screen (go back to the form). */
  onBack: () => void | Promise<void>;
  backLabel?: string;
}

type Notice = { kind: 'ok' | 'err'; text: string };

const SENT_TEXT = 'أرسلنا رسالة التفعيل. افتح بريدك (وتفقد الرسائل غير المرغوبة) واضغط على رابط التفعيل.';

/** "Check your inbox" step shared by the teacher gate and the student sign-in dialog. */
export function VerifyEmailPanel({
  email,
  audience,
  justSent = false,
  initialError = null,
  onCheck,
  onBack,
  backLabel = 'تغيير البريد الإلكتروني',
}: VerifyEmailPanelProps) {
  const [busy, setBusy] = useState<'check' | 'resend' | 'back' | null>(null);
  const [notice, setNotice] = useState<Notice | null>(
    initialError ? { kind: 'err', text: initialError } : justSent ? { kind: 'ok', text: SENT_TEXT } : null
  );
  const [cooldown, setCooldown] = useState(justSent && !initialError ? RESEND_COOLDOWN_SECONDS : 0);

  const onCheckRef = useRef(onCheck);
  onCheckRef.current = onCheck;
  const checkingRef = useRef<Promise<boolean> | null>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const runCheck = useCallback(async (manual: boolean) => {
    if (manual) {
      setBusy('check');
      setNotice(null);
    }
    try {
      // A quiet check may be running (coming back to the tab starts one just before the click lands).
      // The button must not be swallowed by it: wait for it, then answer the click.
      while (checkingRef.current) {
        if (!manual) return;
        if (await checkingRef.current.catch(() => false)) return;
      }
      const pending = onCheckRef.current(manual);
      checkingRef.current = pending;
      let done: boolean;
      try {
        done = await pending;
      } finally {
        checkingRef.current = null;
      }
      if (!done && manual && aliveRef.current) {
        setNotice({
          kind: 'err',
          text: 'لم يصلنا التفعيل بعد. تأكد أنك ضغطت على رابط التفعيل في الرسالة، ثم جرّب مرة أخرى.',
        });
      }
    } catch {
      if (manual && aliveRef.current) {
        setNotice({ kind: 'err', text: 'تعذر التحقق الآن. تأكد من الاتصال وحاول مرة أخرى.' });
      }
    } finally {
      if (manual && aliveRef.current) setBusy(null);
    }
  }, []);

  // The link is usually opened in another tab or on the phone: look again when the user comes back, and every few seconds.
  useEffect(() => {
    const visibleCheck = () => {
      if (document.visibilityState === 'visible') void runCheck(false);
    };
    window.addEventListener('focus', visibleCheck);
    document.addEventListener('visibilitychange', visibleCheck);
    const timer = window.setInterval(visibleCheck, POLL_MS);
    return () => {
      window.removeEventListener('focus', visibleCheck);
      document.removeEventListener('visibilitychange', visibleCheck);
      window.clearInterval(timer);
    };
  }, [runCheck]);

  const resend = async () => {
    if (busy || cooldown > 0) return;
    setBusy('resend');
    setNotice(null);
    const result = await requestVerificationEmail(audience);
    if (!aliveRef.current) return;
    setBusy(null);
    if (result.alreadyVerified) {
      void runCheck(true);
      return;
    }
    setNotice({ kind: result.ok ? 'ok' : 'err', text: result.message });
    if (result.retryAfterSeconds) setCooldown(Math.ceil(result.retryAfterSeconds));
  };

  const back = async () => {
    if (busy) return;
    setBusy('back');
    try {
      await onBack();
    } finally {
      if (aliveRef.current) setBusy(null);
    }
  };

  const working = busy !== null;

  return (
    <div dir="rtl" className="space-y-4 text-center">
      <div className="mx-auto w-14 h-14 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
        <Mail className="w-7 h-7" aria-hidden="true" />
      </div>

      <div>
        <h2 className="text-lg font-black text-slate-900 dark:text-white">فعّل بريدك الإلكتروني</h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 leading-relaxed">
          لحماية حسابك، أرسلنا رسالة تفعيل إلى{' '}
          <span dir="ltr" className="font-bold text-slate-700 dark:text-slate-200 break-all">
            {email}
          </span>
          . افتح الرسالة واضغط على رابط التفعيل ثم ارجع إلى هنا.
        </p>
      </div>

      {notice ? (
        <div
          role={notice.kind === 'err' ? 'alert' : 'status'}
          className={`p-3 rounded-xl text-xs font-bold flex items-start gap-2 text-start ${
            notice.kind === 'ok'
              ? 'bg-emerald-50 dark:bg-[var(--accent-soft)] text-emerald-700 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-300'
          }`}
        >
          {notice.kind === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <span>{notice.text}</span>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => void runCheck(true)}
        disabled={working}
        className="w-full min-h-11 py-3 px-5 rounded-2xl accent-btn font-bold text-sm flex items-center justify-center gap-2 shadow-md transition disabled:opacity-60 cursor-pointer"
      >
        {busy === 'check' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : null}
        <span>{busy === 'check' ? 'جارٍ التحقق...' : 'تم التفعيل — متابعة'}</span>
      </button>

      <button
        type="button"
        onClick={() => void resend()}
        disabled={working || cooldown > 0}
        className="w-full min-h-11 py-2.5 px-5 rounded-2xl border border-[var(--glass-border)] text-[var(--text-main)] font-bold text-xs flex items-center justify-center gap-2 transition hover:border-[var(--accent-border)] disabled:opacity-60 cursor-pointer"
      >
        {busy === 'resend' ? (
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        ) : (
          <RefreshCw className="w-4 h-4" aria-hidden="true" />
        )}
        <span>
          {busy === 'resend'
            ? 'جارٍ الإرسال...'
            : cooldown > 0
            ? `إعادة الإرسال بعد ${cooldown} ثانية`
            : 'إعادة إرسال رسالة التفعيل'}
        </span>
      </button>

      <button
        type="button"
        onClick={() => void back()}
        disabled={working}
        className="min-h-11 px-3 text-xs font-bold text-[var(--accent)] hover:underline disabled:opacity-60 cursor-pointer"
      >
        {backLabel}
      </button>
    </div>
  );
}
