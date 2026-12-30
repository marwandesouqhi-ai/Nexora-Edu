import { useState } from 'react';
import { DialogGuard } from './DialogGuard';
import { Download, Loader2, Upload, X } from 'lucide-react';
import type { Student } from '../types/models';
import { downloadImportTemplate, parseImportFile, planImport, type ImportKind, type PlannedRow } from '../lib/studentImport';
import type { CardBrand } from '../lib/studentCard';
import { groupsLabel } from '../lib/groups';
import { userMessage } from '../lib/userMessage';
import { formatCurrency } from '../lib/utils';
import { StudentCardsList } from './StudentCardModal';

export interface ImportResult {
  message: string;
  /** Records created now, for printing their cards. */
  created: Student[];
}

const KIND: Record<ImportKind, [string, string]> = {
  NEW: ['جديد', 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'],
  GROUP: ['موجود: هيتضاف للمجموعة', 'bg-sky-500/15 text-sky-700 dark:text-sky-300'],
  SAME: ['موجود في نفس المجموعة', 'bg-slate-500/15 text-slate-700 dark:text-slate-300'],
  STOPPED: ['موقوف عندك', 'bg-slate-500/15 text-slate-700 dark:text-slate-300'],
  MAYBE: ['احتمال تكرار', 'bg-amber-500/15 text-amber-800 dark:text-amber-200'],
};
const HINT: Partial<Record<ImportKind, string>> = {
  GROUP: 'نفس الملف ونفس الاشتراك، من غير رسوم زيادة.',
  SAME: 'مش هيتغير فيه حاجة.',
  STOPPED: 'رجّعه من صفحته لو رجع يحضر.',
};

export function StudentImportModal({
  loadRoster,
  onImport,
  brand,
  onOpenCard,
  onClose,
}: {
  /** All the students already here, to compare the file with. */
  loadRoster: () => Promise<Student[]>;
  /** Saves the chosen rows; throws with a readable reason. */
  onImport: (plan: PlannedRow[], chosen: Set<number>, progress: (done: number) => void) => Promise<ImportResult>;
  /** The centre name and logo printed on the cards. */
  brand?: CardBrand | null;
  onOpenCard: (s: Student) => void;
  onClose: () => void;
}) {
  const [plan, setPlan] = useState<PlannedRow[]>([]);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const [created, setCreated] = useState<Student[]>([]);
  const [reading, setReading] = useState(false);
  const [done, setDone] = useState<number | null>(null);
  const busy = done !== null;

  const pick = async (file: File) => {
    setPlan([]);
    setErrors([]);
    setMessage('');
    setCreated([]);
    setReading(true);
    try {
      const res = await parseImportFile(file);
      setErrors(res.errors);
      if (!res.rows.length && !res.errors.length) setMessage('الملف لا يحتوي على طلاب.');
      if (res.rows.length) {
        const next = planImport(res.rows, await loadRoster());
        setPlan(next);
        setChosen(new Set(next.flatMap((p, i) => (p.kind === 'NEW' || p.kind === 'GROUP' ? [i] : []))));
      }
    } catch (e) {
      setMessage(userMessage(e, 'تعذر قراءة الملف.'));
    } finally {
      setReading(false);
    }
  };

  const run = async () => {
    setDone(0);
    setMessage('');
    try {
      const res = await onImport(plan, chosen, setDone);
      setMessage(res.message);
      setCreated(res.created);
    } catch (e) {
      setMessage(userMessage(e, 'تعذر الاستيراد.'));
    } finally {
      setPlan([]);
      setDone(null);
    }
  };

  const count = (k: ImportKind) => plan.filter((p) => p.kind === k).length;
  const toggle = (i: number) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (!next.delete(i)) next.add(i);
      return next;
    });

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4" dir="rtl">
      <div role="dialog" aria-modal="true" aria-label="استيراد الطلاب من Excel" className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-[var(--bg-base)] border border-[var(--glass-border)] p-5 space-y-3 text-sm">
        <DialogGuard onClose={onClose} locked={busy} />
        <div className="flex items-center justify-between">
          <h3 className="font-black">استيراد الطلاب من Excel</h3>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق" className="p-2 text-slate-500 disabled:opacity-40">
            <X className="w-4 h-4" />
          </button>
        </div>
        <button type="button" onClick={() => void downloadImportTemplate()} className="w-full py-2.5 rounded-xl border border-[var(--glass-border)] font-bold flex items-center justify-center gap-2">
          <Download className="w-4 h-4" /> 1. حمّل القالب واملأه
        </button>
        <label className="w-full py-2.5 rounded-xl border border-dashed border-[var(--accent-border)] font-bold flex items-center justify-center gap-2 cursor-pointer">
          <Upload className="w-4 h-4" /> 2. ارفع الملف (.xlsx)
          <input
            type="file"
            accept=".xlsx"
            className="sr-only"
            disabled={busy || reading}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void pick(f);
            }}
          />
        </label>
        {reading ? <p className="text-xs text-slate-500" aria-busy="true">جارٍ قراءة الملف ومقارنته بطلابك...</p> : null}
        {errors.length ? (
          <div className="space-y-1.5">
            <p className="text-xs font-bold">صفوف مرفوضة ({errors.length}) — هتتخطى، وباقي الملف هيتضاف</p>
            <ul className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs space-y-1 max-h-40 overflow-y-auto">
              {errors.map((e) => <li key={e}>{e}</li>)}
            </ul>
          </div>
        ) : null}
        {plan.length ? (
          <div className="space-y-2">
            <div className="text-xs font-bold">راجع قبل الحفظ ({plan.length} صف)</div>
            <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
              {(Object.keys(KIND) as ImportKind[]).filter(count).map((k) => (
                <span key={k} className={`px-2.5 py-1 rounded-full ${KIND[k][1]}`}>{KIND[k][0]}: {count(k)}</span>
              ))}
            </div>
            <ol className="max-h-64 overflow-y-auto rounded-xl border border-[var(--glass-border)] divide-y divide-[var(--glass-border)] text-xs">
              {plan.map((p, i) => (
                <li key={i} className="px-3 py-2 space-y-1">
                  <div className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <b dir="auto" className="block break-words">{i + 1}. {p.row.fullName}</b>
                      <span className="text-slate-500 dark:text-slate-400">{[p.row.gradeLevel, p.row.groupName].filter(Boolean).join(' • ')}</span>
                    </span>
                    <span className="shrink-0 text-end space-y-1">
                      <span className={`block px-2 py-0.5 rounded-full text-[11px] font-bold ${KIND[p.kind][1]}`}>{KIND[p.kind][0]}</span>
                      {p.kind === 'NEW' || p.kind === 'MAYBE' ? <span className="block font-bold tabular-nums">{formatCurrency(p.row.monthlyFee)}</span> : null}
                    </span>
                  </div>
                  {HINT[p.kind] ? <p className="text-[11px] text-slate-500 dark:text-slate-400">{HINT[p.kind]}{p.existing ? ` مجموعاته: ${groupsLabel(p.existing)}` : ''}</p> : null}
                  {p.kind === 'MAYBE' ? (
                    <label className="flex items-center gap-2 text-[11px] font-bold cursor-pointer min-h-8">
                      <input type="checkbox" checked={chosen.has(i)} onChange={() => toggle(i)} disabled={busy} className="w-4 h-4" />
                      فيه طالب بنفس الاسم ورقم مختلف. علّم هنا لو ده طالب تاني فعلًا.
                    </label>
                  ) : null}
                </li>
              ))}
            </ol>
            <button type="button" onClick={() => void run()} disabled={busy || !chosen.size} className="w-full py-3 rounded-xl accent-btn font-black flex items-center justify-center gap-2 disabled:opacity-50">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
              {busy
                ? `جاري الإضافة ${done} من ${chosen.size}`
                : chosen.size
                  ? `إضافة ${chosen.size} طالب${errors.length ? ` وتخطي ${errors.length} صف` : ''}`
                  : 'مفيش حاجة جديدة تتضاف'}
            </button>
          </div>
        ) : null}
        {message ? <p role="status" className="text-xs font-bold leading-relaxed">{message}</p> : null}
        {created.length ? <StudentCardsList students={created} brand={brand} onOpen={onOpenCard} /> : null}
      </div>
    </div>
  );
}
