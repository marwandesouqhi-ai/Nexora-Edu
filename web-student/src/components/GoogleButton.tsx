import { Loader2 } from 'lucide-react';

/** "Sign up / sign in with Google". It never sends an email. */
export function GoogleButton({ signup, busy, onClick }: { signup: boolean; busy: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onClick}
      className="w-full min-h-12 rounded-xl border border-[var(--glass-border)] bg-white text-slate-800 hover:bg-slate-50 font-bold text-sm flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
    >
      {busy ? (
        <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />
      ) : (
        <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path fill="#4285F4" d="M23.7 12.3c0-.7 0-1.4-.2-2H12v4.4h6.6a5.6 5.6 0 0 1-2.4 3.7v3h3.9c2.3-2 3.6-5.1 3.6-9.1Z" />
          <path fill="#34A853" d="M12 24c3.2 0 6-1 7.9-2.9l-3.9-3a7.2 7.2 0 0 1-10.7-3.8h-4v3.1A12 12 0 0 0 12 24Z" />
          <path fill="#FBBC05" d="M5.3 14.2a7.2 7.2 0 0 1 0-4.4V6.6h-4a12 12 0 0 0 0 10.8l4-3.2Z" />
          <path fill="#EA4335" d="M12 4.8c1.8 0 3.4.6 4.6 1.8L20 3.1A12 12 0 0 0 1.3 6.6l4 3.2A7.2 7.2 0 0 1 12 4.8Z" />
        </svg>
      )}
      <span>{signup ? 'التسجيل بحساب جوجل' : 'الدخول بحساب جوجل'}</span>
    </button>
  );
}
