import { useEffect } from 'react';
import { Lock, Rocket, X } from 'lucide-react';
import type { PlanUsage as Usage } from '../lib/firestoreApi';
import type { PlanFeatures } from '../types/models';

function Bar({ label, used, max }: { label: string; used: number; max: number }) {
  const unlimited = !Number.isFinite(max);
  const pct = unlimited ? 0 : max === 0 ? 100 : Math.min(100, Math.round((used / max) * 100));
  const tone = pct >= 100 ? 'bg-red-500' : pct >= 80 ? 'bg-amber-500' : 'bg-[#10B981]';
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px] font-bold">
        <span className="text-slate-500 dark:text-slate-400">{label}</span>
        <span className="text-slate-800 dark:text-slate-100">
          {used.toLocaleString('ar-EG')} / {unlimited ? '∞' : max.toLocaleString('ar-EG')}
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-200 dark:bg-[#243447] overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${tone}`}
          style={{ width: `${unlimited ? 4 : pct}%` }}
        />
      </div>
    </div>
  );
}

export function PlanUsageCard({
  usage,
  showAssistants,
}: {
  usage: Usage | null;
  showAssistants: boolean;
}) {
  if (!usage) return null;
  return (
    <div className="px-3 py-3 rounded-xl bg-slate-50 dark:bg-[#1B2836] space-y-2.5">
      <div className="text-[11px] font-black text-slate-700 dark:text-slate-200 truncate">
        {usage.planName}
      </div>
      <Bar label="الطلاب" used={usage.students} max={usage.maxStudents} />
      {showAssistants && usage.assistants !== null ? (
        <Bar label="المساعدين" used={usage.assistants} max={usage.maxAssistants} />
      ) : null}
    </div>
  );
}

export function FeatureLockBadge({ tier = 'Pro / Plus' }: { tier?: string }) {
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-[#3B2B0C] text-amber-700 dark:text-amber-300 text-[10px] font-bold">
      <Lock className="w-2.5 h-2.5" />
      <span>متاح في باقة {tier}</span>
    </span>
  );
}

export function TierLockPill({ tier = 'Pro' }: { tier?: string }) {
  return (
    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-[#3B2B0C] text-amber-700 dark:text-amber-300 text-[9px] font-black leading-none shrink-0">
      <Lock className="w-2.5 h-2.5" />
      <span>{tier}</span>
    </span>
  );
}

export type UpgradeReason =
  | { kind: 'students'; max: number }
  | { kind: 'assistants'; max: number }
  | {
      kind: 'feature';
      featureKey: keyof PlanFeatures;
      title: string;
      description: string;
      requiredTier: string;
    };

export function UpgradeModal({
  reason,
  canUpgrade,
  onUpgrade,
  onClose,
}: {
  reason: UpgradeReason;
  canUpgrade: boolean;
  onUpgrade: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const isFeature = reason.kind === 'feature';
  const msg =
    reason.kind === 'students'
      ? `لقد وصلت للحد الأقصى للطلاب في باقتك الحالية (${reason.max.toLocaleString('ar-EG')} طالب). قم بالترقية للباقة الأعلى لإضافة المزيد.`
      : reason.kind === 'assistants'
      ? reason.max === 0
        ? 'إضافة المساعدين تبدأ من باقة Pro. قم بالترقية لإضافة مساعدين لفريقك.'
        : `لقد وصلت للحد الأقصى للمساعدين في باقتك الحالية (${reason.max.toLocaleString('ar-EG')}). قم بالترقية للباقة الأعلى لإضافة المزيد.`
      : reason.description;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        dir="rtl"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] p-6 space-y-4 text-center shadow-2xl"
      >
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق النافذة"
            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1B2836] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/50 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="mx-auto w-12 h-12 rounded-2xl bg-[#10B981]/15 text-[#10B981] flex items-center justify-center">
          {isFeature ? <Lock className="w-6 h-6" /> : <Rocket className="w-6 h-6" />}
        </div>
        <div className="flex justify-center">
          <FeatureLockBadge
            tier={isFeature ? reason.requiredTier : reason.kind === 'assistants' ? 'Pro' : 'Pro / Plus'}
          />
        </div>
        <h3 className="font-black text-base text-slate-900 dark:text-white">
          {isFeature ? reason.title : 'حان وقت الترقية'}
        </h3>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{msg}</p>
        <div className="flex gap-2 pt-1">
          {canUpgrade ? (
            <button
              onClick={onUpgrade}
              className="flex-1 py-2.5 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white text-xs font-bold cursor-pointer"
            >
              ترقية الباقة الآن
            </button>
          ) : (
            <p className="flex-1 text-[11px] text-slate-500">تواصل مع المعلم لترقية الباقة.</p>
          )}
          <button
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-[#243447] text-xs font-bold text-slate-600 dark:text-slate-300"
          >
            لاحقاً
          </button>
        </div>
      </div>
    </div>
  );
}
