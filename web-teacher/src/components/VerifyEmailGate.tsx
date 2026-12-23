import { PRODUCT_NAME } from '../lib/brand';
import { AmbientBg, ThemeSwitch } from './ThemeSwitch';
import { VerifyEmailPanel } from './VerifyEmailPanel';
import { EducationBackground } from '../backgrounds/EducationBackground';

interface VerifyEmailGateProps {
  email: string;
  /** True right after sign-up (the first message has just gone out). */
  justSent: boolean;
  /** An error from the last attempt to finish the account, if any. */
  error: string | null;
  isDark: boolean;
  onToggleDark: () => void;
  onCheck: (manual: boolean) => Promise<boolean>;
  onBack: () => Promise<void>;
}

/** Teachers land here after signing up (or logging in) until they confirm the email address. */
export function VerifyEmailGate({ email, justSent, error, isDark, onToggleDark, onCheck, onBack }: VerifyEmailGateProps) {
  return (
    <div className="min-h-dvh w-full flex flex-col items-center py-8 px-4 bg-[var(--bg-base)] text-[var(--text-main)] relative overflow-hidden">
      <EducationBackground screen="login" />
      <AmbientBg />
      <div className="fixed top-4 end-4 z-20">
        <ThemeSwitch isDark={isDark} onToggle={onToggleDark} compact />
      </div>

      <main className="relative z-10 my-auto w-full max-w-md glass-card rounded-[28px] p-7 sm:p-8 text-center">
        <img
          src="/icon-192.png"
          alt={PRODUCT_NAME}
          className="w-20 h-20 mx-auto rounded-[22px] shadow-xl ring-1 ring-white/15 mb-4 object-cover"
        />
        <h1 className="text-2xl font-bold text-[var(--text-main)] mb-5">{PRODUCT_NAME}</h1>
        <VerifyEmailPanel
          email={email}
          audience="teacher"
          justSent={justSent}
          initialError={error}
          onCheck={onCheck}
          onBack={onBack}
          backLabel="رجوع / استخدام بريد آخر"
        />
      </main>
    </div>
  );
}
