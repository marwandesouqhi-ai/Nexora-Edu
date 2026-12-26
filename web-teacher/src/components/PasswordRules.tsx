import { Check, Circle } from 'lucide-react';
import { PASSWORD_RULES } from '../lib/passwordRule';

/** The rules of a new password, ticked while it is typed. */
export function PasswordRules({ password }: { password: string }) {
  return (
    <ul aria-label="شروط كلمة المرور" className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-[11px] font-normal">
      {PASSWORD_RULES.map((r) => {
        const ok = r.ok(password);
        return (
          <li key={r.label} className={`flex items-center gap-1.5 ${ok ? 'text-emerald-700 dark:text-emerald-300 font-bold' : 'text-slate-500 dark:text-slate-400'}`}>
            {ok ? <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> : <Circle className="w-3.5 h-3.5 shrink-0 opacity-50" aria-hidden="true" />}
            <span>{r.label}</span>
            <span className="sr-only">{ok ? 'تم' : 'لسه'}</span>
          </li>
        );
      })}
    </ul>
  );
}
