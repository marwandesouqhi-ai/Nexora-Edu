import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import type { PlanTone } from './derive';

export const cardCls = 'glass-card rounded-[26px]';

export const inputCls =
  'w-full px-3.5 py-2.5 rounded-2xl glass-input text-base sm:text-sm transition';

export const primaryBtn =
  'px-4 py-2.5 rounded-full accent-btn text-xs font-bold flex items-center gap-2 disabled:opacity-50 transition cursor-pointer';

export const ghostBtn =
  'px-3.5 py-2 rounded-full glass-pill-btn text-xs font-bold transition cursor-pointer';

const TONES: Record<PlanTone, string> = {
  ok: 'bg-[var(--mint-soft)] text-[var(--mint)] border border-emerald-500/20',
  warn: 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent-border)]',
  bad: 'bg-rose-500/12 text-rose-600 dark:text-rose-300 border border-rose-500/25',
  muted: 'bg-[var(--glass-bg-soft)] text-[var(--text-muted)] border border-[var(--glass-border)]',
};

export function Badge({ tone, children }: { tone: PlanTone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-bold ${TONES[tone]}`}>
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
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex justify-center p-4 overflow-y-auto no-print-bg"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={`my-auto h-fit w-full ${wide ? 'max-w-2xl' : 'max-w-md'} glass-strong rounded-[28px] p-6 space-y-4`}
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-base text-[var(--text-main)]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="min-w-9 min-h-9 flex items-center justify-center rounded-full glass-pill-btn text-[var(--text-muted)] cursor-pointer"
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
      <span className="text-xs font-semibold text-[var(--text-muted)]">{label}</span>
      {children}
    </label>
  );
}

export function StatCard({
  title,
  value,
  icon,
  footer,
  iconCls = 'bg-[var(--accent-soft)] text-[var(--accent)]',
}: {
  title: string;
  value: ReactNode;
  icon: ReactNode;
  footer?: ReactNode;
  iconCls?: string;
}) {
  return (
    <div className={`${cardCls} min-w-0 p-5 flex flex-col justify-between gap-3 h-full`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--text-muted)]">{title}</span>
        <span className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${iconCls}`}>
          {icon}
        </span>
      </div>
      <div className="text-2xl sm:text-3xl font-bold tabular-nums break-words text-[var(--text-main)]">
        {value}
      </div>
      {footer ? (
        <div className="mt-auto pt-3 border-t border-[var(--glass-border)] text-xs text-[var(--text-muted)]">
          {footer}
        </div>
      ) : null}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="py-10 text-center text-xs text-[var(--text-muted)]">{children}</div>;
}

export function AdminSkeleton() {
  return (
    <div className="space-y-6 animate-pulse" aria-busy="true">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="h-8 w-52 rounded-full glass-card" />
        <div className="flex gap-2">
          <div className="h-10 w-32 rounded-full glass-card" />
          <div className="h-10 w-36 rounded-full glass-card" />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={`${cardCls} p-5 h-36`} />
        ))}
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className={`${cardCls} p-5 xl:col-span-5 h-72`} />
        <div className={`${cardCls} p-5 xl:col-span-7 h-72`} />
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
      <p className="text-xs leading-relaxed text-[var(--text-muted)]">{message}</p>
      {withInput ? (
        <div className="space-y-1.5">
          <label className="block text-xs font-semibold text-[var(--text-main)]">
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
          {inputErr ? <p className="text-xs font-bold text-rose-500">{inputErr}</p> : null}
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
          className={`px-4 py-2.5 rounded-full text-xs font-bold flex items-center gap-2 disabled:opacity-50 cursor-pointer ${
            tone === 'danger'
              ? 'bg-rose-600 hover:bg-rose-700 text-white'
              : 'accent-btn'
          }`}
        >
          {busy ? 'جارٍ التنفيذ...' : confirmLabel}
        </button>
      </div>
    </Modal>
  );
}
