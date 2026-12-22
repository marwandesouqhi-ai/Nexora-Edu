import { useEffect } from 'react';

interface OtpInputProps {
  value: string;
  onChange: (digits: string) => void;
  length?: number;
  disabled?: boolean;
  label?: string;
  id?: string;
}

/**
 * SMS OTP Autofill Input:
 * - Uses `autoComplete="one-time-code"` + `inputMode="numeric"` for iOS & Android keyboard autofill.
 * - Uses WebOTP API (`navigator.credentials.get({ otp: { transport: ['sms'] } })`) with AbortController on Android Chrome.
 * - NEVER stores OTP in localStorage/sessionStorage and NEVER logs it to console.
 */
export function OtpInput({
  value,
  onChange,
  length = 6,
  disabled = false,
  label = 'رمز التحقق (OTP)',
  id = 'otp-code-input',
}: OtpInputProps) {
  useEffect(() => {
    if (disabled || typeof window === 'undefined' || !('OTPCredential' in window)) return;
    const ac = new AbortController();
    const creds = navigator.credentials as unknown as {
      get: (opts: { otp: { transport: string[] }; signal: AbortSignal }) => Promise<{ code?: string } | null>;
    };
    creds
      .get({ otp: { transport: ['sms'] }, signal: ac.signal })
      .then((otp) => {
        if (otp?.code) {
          const clean = String(otp.code).replace(/\D/g, '').slice(0, length);
          if (clean) onChange(clean);
        }
      })
      .catch(() => {
        // Silently ignore abort / unsupported / user dismissal without logging OTP
      });
    return () => {
      ac.abort();
    };
  }, [disabled, length, onChange]);

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-bold text-slate-700 dark:text-slate-300">
        {label}
      </label>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        dir="ltr"
        disabled={disabled}
        maxLength={length}
        value={value}
        onChange={(e) => {
          const digits = e.target.value.replace(/\D/g, '').slice(0, length);
          onChange(digits);
        }}
        placeholder={'•'.repeat(length)}
        className="w-full min-h-12 px-4 py-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-center text-xl font-black tracking-[0.45em] font-mono outline-none focus:border-[var(--accent)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 disabled:opacity-60"
      />
      <p className="text-[11px] text-slate-500 dark:text-slate-400">
        سيتم اقتراح الرمز تلقائياً عند وصول رسالة SMS.
      </p>
    </div>
  );
}
