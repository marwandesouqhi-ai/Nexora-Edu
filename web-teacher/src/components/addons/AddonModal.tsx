import type { ReactNode } from 'react';
import { X } from 'lucide-react';

/** Shared RTL dialog shell for the custom add-ons (branding, daily digest). */
export function AddonModal({
  title,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3"
      dir="rtl"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`w-full ${wide ? 'max-w-3xl' : 'max-w-md'} max-h-[92vh] overflow-y-auto bg-white dark:bg-[#131D27] rounded-3xl border border-slate-200 dark:border-[#243447] shadow-2xl p-5 space-y-4`}
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-black text-base text-slate-900 dark:text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1B2836] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export const addonInput =
  'w-full min-h-11 px-3 py-2 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#0D1318] text-sm text-slate-900 dark:text-white outline-none focus:border-[#10B981]';
export const addonPrimaryBtn =
  'min-h-11 px-4 py-2.5 rounded-xl font-bold text-sm bg-[#10B981] text-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2';
export const addonGhostBtn =
  'min-h-11 px-4 py-2.5 rounded-xl font-bold text-sm bg-slate-100 dark:bg-[#1B2836] text-slate-700 dark:text-slate-200 cursor-pointer flex items-center justify-center gap-2';
