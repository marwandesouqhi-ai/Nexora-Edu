import { useMemo, useState } from 'react';
import { DialogGuard } from './DialogGuard';
import { X } from 'lucide-react';
import type { Student } from '../types/models';
import { createExamResult } from '../lib/firestoreApi';
import { DailyLimitError } from '../lib/dailyLimits';
import { todayDateKey } from '../lib/utils';
import { groupRows } from '../lib/groups';

/** Grade a whole group at once: pick group + exam, type a score per student, save in one go. */
export function BulkGradingModal({
  teacherId,
  students,
  groups,
  onClose,
  onDone,
}: {
  teacherId: string;
  students: Student[];
  groups: string[];
  onClose: () => void;
  onDone: (savedCount: number) => void;
}) {
  const [group, setGroup] = useState(groups[0] ?? '');
  const [title, setTitle] = useState('');
  const [maxScore, setMaxScore] = useState('100');
  const [scores, setScores] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const rows = useMemo(
    () => groupRows(students, group).filter((s) => !s.isDeleted && s.status !== 'INACTIVE'),
    [students, group]
  );

  const save = async () => {
    const max = Number(maxScore);
    if (!title.trim()) return setErr('اكتب اسم الامتحان.');
    if (!(max > 0)) return setErr('الدرجة النهائية يجب أن تكون أكبر من صفر.');
    const entries = rows
      .map((s) => ({ s, raw: (scores[s.id] ?? '').trim() }))
      .filter((x) => x.raw !== '');
    if (entries.length === 0) return setErr('اكتب درجة طالب واحد على الأقل.');
    const bad = entries.find((x) => !(Number(x.raw) >= 0 && Number(x.raw) <= max));
    if (bad) return setErr(`درجة ${bad.s.fullName} يجب أن تكون بين 0 و ${max}.`);

    setErr('');
    setBusy(true);
    let saved = 0;
    try {
      for (const { s, raw } of entries) {
        await createExamResult({
          teacherId,
          student: s,
          examTitle: title.trim(),
          score: Number(raw),
          maxScore: max,
          examDateLabel: todayDateKey(),
        });
        saved += 1;
      }
      onDone(saved);
      onClose();
    } catch (e) {
      setErr(
        e instanceof DailyLimitError
          ? e.message
          : `توقف الحفظ بعد ${saved} من ${entries.length}. الدرجات المحفوظة لن تتكرر لو أعدت المحاولة بدونها.`
      );
      if (saved > 0) {
        // Clear what is already saved so a retry does not duplicate it.
        setScores((prev) => {
          const next = { ...prev };
          entries.slice(0, saved).forEach(({ s }) => delete next[s.id]);
          return next;
        });
        onDone(saved);
      }
    } finally {
      setBusy(false);
    }
  };

  const field =
    'w-full px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-sm outline-none focus:border-[var(--accent-border)]';

  return (
    <div className="no-print fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center" onClick={() => (busy ? undefined : onClose())}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="رصد درجات جماعي"
        className="w-full sm:max-w-xl max-h-[92vh] overflow-y-auto bg-[var(--bg-base)] rounded-t-3xl sm:rounded-3xl p-5 space-y-4 border border-[var(--glass-border)]"
        onClick={(e) => e.stopPropagation()}
      >
        <DialogGuard onClose={onClose} locked={busy} />
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-black text-lg">رصد درجات جماعي</h2>
          <button type="button" onClick={onClose} disabled={busy} aria-label="إغلاق" className="min-w-10 min-h-10 flex items-center justify-center rounded-xl bg-[var(--glass-bg-soft)] cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <label className="space-y-1 text-[11px] font-bold"><span>المجموعة</span>
            <select value={group} onChange={(e) => setGroup(e.target.value)} className={field}>
              {groups.map((g) => (
                <option key={g} value={g}>{g}</option>
              ))}
            </select>
          </label>
          <label className="space-y-1 text-[11px] font-bold"><span>اسم الامتحان</span><input value={title} onChange={(e) => setTitle(e.target.value)} dir="auto" className={field} /></label>
          <label className="space-y-1 text-[11px] font-bold"><span>الدرجة العظمى</span><input value={maxScore} onChange={(e) => setMaxScore(e.target.value)} inputMode="numeric" className={field} /></label>
        </div>

        {rows.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-6">لا يوجد طلاب في هذه المجموعة.</p>
        ) : (
          <ul className="divide-y divide-[var(--glass-border)]">
            {rows.map((s) => (
              <li key={s.id} className="py-2 flex items-center justify-between gap-3">
                <span dir="auto" className="text-sm font-bold truncate">{s.fullName}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <input
                    value={scores[s.id] ?? ''}
                    onChange={(e) => setScores((p) => ({ ...p, [s.id]: e.target.value }))}
                    inputMode="decimal"
                    aria-label={`درجة ${s.fullName}`}
                    className="w-20 px-2.5 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-sm text-center tabular-nums outline-none focus:border-[var(--accent-border)]"
                  />
                  <span className="text-xs text-slate-500 tabular-nums">/ {maxScore || '—'}</span>
                </div>
              </li>
            ))}
          </ul>
        )}

        {err ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{err}</p> : null}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="min-h-10 px-4 rounded-xl border border-[var(--glass-border)] text-xs font-bold">
            إلغاء
          </button>
          <button type="button" onClick={() => void save()} disabled={busy || rows.length === 0} className="min-h-10 px-5 rounded-xl accent-btn text-xs font-bold disabled:opacity-60">
            {busy ? 'جارٍ الحفظ...' : 'حفظ الدرجات'}
          </button>
        </div>
      </div>
    </div>
  );
}
