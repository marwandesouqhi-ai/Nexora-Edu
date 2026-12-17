import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { PlanTone } from './derive';

export const cardCls =
  'bg-white dark:bg-[#131D27] rounded-2xl border border-slate-200 dark:border-[#243447] shadow-sm';

export const inputCls =
  'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-sm text-slate-900 dark:text-white outline-none focus:border-[#10B981] focus-visible:ring-2 focus-visible:ring-[#10B981]/40';

export const primaryBtn =
  'px-4 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] dark:bg-gradient-to-l dark:from-[#06B6D4] dark:to-[#10B981] dark:text-[#04121A] text-white text-xs font-bold flex items-center gap-2 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer';

export const ghostBtn =
  'px-3.5 py-2 rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-[#10B981] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer';

const TONES: Record<PlanTone, string> = {
  ok: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  warn: 'bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  bad: 'bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300',
  muted: 'bg-slate-100 text-slate-600 dark:bg-slate-700/40 dark:text-slate-300',
};

export function Badge({ tone, children }: { tone: PlanTone; children: ReactNode }) {
  return (
    <span className={`inline-block px-3 py-1 rounded-full text-[11px] font-bold ${TONES[tone]}`}>
      {children}
    </span>
  );
}

export function Modal({
  title,
  onClose,
  children,
  wide,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 flex justify-center p-4 overflow-y-auto no-print-bg"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={`my-auto h-fit w-full ${wide ? 'max-w-2xl' : 'max-w-md'} bg-white dark:bg-[#131D27] rounded-2xl p-6 border border-slate-200 dark:border-[#243447] space-y-4`}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-black text-base text-slate-900 dark:text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-[#1B2836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-bold text-slate-600 dark:text-slate-300">{label}</span>
      {children}
    </label>
  );
}

export function StatCard({
  title,
  value,
  icon,
  footer,
  iconCls = 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300',
}: {
  title: string;
  value: ReactNode;
  icon: ReactNode;
  footer?: ReactNode;
  iconCls?: string;
}) {
  return (
    <div className={`${cardCls} min-w-0 p-4 sm:p-5 flex flex-col`}>
      <div className="flex items-center justify-between">
        <span className="text-sm font-black text-slate-900 dark:text-white">{title}</span>
        <span className={`w-10 h-10 rounded-xl flex items-center justify-center ${iconCls}`}>{icon}</span>
      </div>
      <div className="mt-3 text-2xl sm:text-3xl font-black break-words text-slate-900 dark:text-white">{value}</div>
      {footer ? (
        <div className="mt-auto pt-3 border-t border-slate-100 dark:border-[#243447] text-xs text-slate-500 dark:text-slate-400">
          {footer}
        </div>
      ) : null}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">{children}</div>;
}

export function AdminSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="h-7 w-48 rounded-xl bg-slate-200 dark:bg-[#1B2836]" />
        <div className="flex gap-2">
          <div className="h-9 w-28 rounded-xl bg-slate-200 dark:bg-[#1B2836]" />
          <div className="h-9 w-36 rounded-xl bg-slate-200 dark:bg-[#1B2836]" />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`${cardCls} p-5 space-y-4`}>
            <div className="flex items-center justify-between">
              <div className="h-4 w-28 rounded-lg bg-slate-200 dark:bg-[#1B2836]" />
              <div className="w-10 h-10 rounded-xl bg-slate-200 dark:bg-[#1B2836]" />
            </div>
            <div className="h-8 w-24 rounded-xl bg-slate-200 dark:bg-[#1B2836]" />
            <div className="h-3 w-36 rounded-lg bg-slate-200 dark:bg-[#1B2836]" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-4">
        <div className={`${cardCls} p-5 xl:col-span-2 h-72 bg-white dark:bg-[#131D27]`}>
          <div className="h-4 w-36 rounded-lg bg-slate-200 dark:bg-[#1B2836] mb-4" />
          <div className="h-52 rounded-2xl bg-slate-100 dark:bg-[#1B2836]" />
        </div>
        <div className={`${cardCls} p-5 xl:col-span-3 h-72 space-y-3`}>
          <div className="h-4 w-40 rounded-lg bg-slate-200 dark:bg-[#1B2836]" />
          {[0, 1, 2, 3].map((r) => (
            <div key={r} className="h-11 rounded-xl bg-slate-100 dark:bg-[#1B2836]" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function ConfirmModal({
  title,
  message,
  confirmLabel = 'تأكيد',
  cancelLabel = 'إلغاء',
  tone = 'primary',
  withInput,
  busy = false,
  onConfirm,
  onClose,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'primary' | 'danger';
  withInput?: { label: string; placeholder?: string; initialValue?: string; required?: boolean };
  busy?: boolean;
  onConfirm: (inputValue: string) => void | Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState(withInput?.initialValue ?? '');
  const [inputErr, setInputErr] = useState('');

  const handleConfirm = async () => {
    if (withInput?.required && !value.trim()) {
      setInputErr('يرجى إدخال قيمة قبل المتابعة');
      return;
    }
    setInputErr('');
    await onConfirm(value);
  };

  return (
    <Modal title={title} onClose={busy ? () => undefined : onClose}>
      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{message}</p>
      {withInput ? (
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-200">
            {withInput.label}
          </label>
          <input
            type="text"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              if (inputErr) setInputErr('');
            }}
            placeholder={withInput.placeholder}
            className={inputCls}
            autoFocus
          />
          {inputErr ? <p className="text-xs font-bold text-red-600 dark:text-red-400">{inputErr}</p> : null}
        </div>
      ) : null}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" className={ghostBtn} disabled={busy} onClick={onClose}>
          {cancelLabel}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void handleConfirm()}
          className={`px-4 py-2.5 rounded-xl text-white text-xs font-bold flex items-center gap-2 disabled:opacity-50 cursor-pointer ${
            tone === 'danger'
              ? 'bg-red-600 hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-500'
              : 'bg-[#10B981] hover:bg-[#059669]'
          }`}
        >
          {busy ? 'جارٍ التنفيذ...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
