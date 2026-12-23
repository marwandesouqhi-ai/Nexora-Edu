import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarX2, Plus, RotateCcw } from 'lucide-react';
import { dayName, sessionsBetween, type ClassSession } from '../lib/sessions';
import { addExtraSession, cancelSession, schedulesQuery, sessionChangesQuery, undoSessionChange } from '../lib/workspaceApi';
import { formatDateDMY, todayDateKey } from '../lib/utils';
import { userMessage } from '../lib/userMessage';

const field = 'w-full min-h-11 px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-[var(--bg-base)] text-base sm:text-xs outline-none focus:border-[var(--accent-border)]';
const small = 'min-h-10 px-3 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-60';
const time12 = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return `${String(h % 12 || 12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${h < 12 ? 'ص' : 'م'}`;
};

/** The actual classes of the next two weeks: cancel one day, put it back, or add a make-up class. */
export function SessionsBoard({ teacherId, groups, canEdit }: { teacherId: string; groups: string[]; canEdit: boolean }) {
  const qc = useQueryClient();
  const today = todayDateKey();
  const slots = useQuery(schedulesQuery(teacherId));
  const changes = useQuery(sessionChangesQuery(teacherId));
  const list = useMemo(() => sessionsBetween(today, 14, slots.data ?? [], changes.data ?? []), [today, slots.data, changes.data]);
  const [asking, setAsking] = useState<ClassSession | null>(null);
  const [note, setNote] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ groupName: '', dateKey: today, start: '16:00', end: '', location: '', note: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await work();
      await qc.invalidateQueries({ queryKey: ['ws-session-changes', teacherId] });
      setAsking(null);
      setNote('');
      setAdding(false);
    } catch (e) {
      setError(userMessage(e, 'تعذر حفظ التغيير. حاول تاني.'));
    } finally {
      setBusy(false);
    }
  };
  const when = (s: ClassSession) => `${dayName(s.dateKey)} ${formatDateDMY(s.dateKey)} • ${s.startTime}${s.endTime ? ` - ${s.endTime}` : ''}`;

  return (
    <section className="p-5 rounded-2xl glass-card space-y-3" aria-label="الحصص الجاية">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-bold text-sm">الحصص الجاية (أسبوعين)</h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">إلغاء يوم واحد أو حصة تعويضية. الموعد الأسبوعي والحضور القديم ما بيتغيروش.</p>
        </div>
        {canEdit ? (
          <button type="button" onClick={() => setAdding((v) => !v)} className={`${small} accent-btn inline-flex items-center gap-1`}>
            <Plus className="w-3.5 h-3.5" /> {adding ? 'إغلاق' : 'حصة تعويضية'}
          </button>
        ) : null}
      </div>

      {adding ? (
        <form
          className="p-3 rounded-xl bg-[var(--glass-bg-soft)] border border-[var(--glass-border)] grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs"
          onSubmit={(e) => {
            e.preventDefault();
            if (!form.groupName) return setError('اختار المجموعة.');
            if (form.end && form.end <= form.start) return setError('وقت النهاية لازم يكون بعد وقت البداية.');
            void run(() => addExtraSession(teacherId, { groupName: form.groupName, dateKey: form.dateKey, startTime: time12(form.start), endTime: form.end ? time12(form.end) : null, location: form.location, note: form.note }));
          }}
        >
          <label className="space-y-1 col-span-2 sm:col-span-1"><span className="font-bold">المجموعة</span>
            <select value={form.groupName} onChange={(e) => setForm({ ...form, groupName: e.target.value })} className={field}>
              <option value="">اختار...</option>
              {groups.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </label>
          <label className="space-y-1 col-span-2 sm:col-span-1"><span className="font-bold">اليوم</span><input type="date" required min={today} value={form.dateKey} onChange={(e) => setForm({ ...form, dateKey: e.target.value })} className={field} /></label>
          <label className="space-y-1"><span className="font-bold">من</span><input type="time" required dir="ltr" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} className={field} /></label>
          <label className="space-y-1"><span className="font-bold">إلى</span><input type="time" dir="ltr" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} className={field} /></label>
          <label className="space-y-1"><span className="font-bold">المكان</span><input value={form.location} maxLength={120} onChange={(e) => setForm({ ...form, location: e.target.value })} className={field} /></label>
          <label className="space-y-1"><span className="font-bold">ملاحظة</span><input value={form.note} maxLength={200} onChange={(e) => setForm({ ...form, note: e.target.value })} className={field} /></label>
          <button type="submit" disabled={busy} className={`${small} accent-btn col-span-2 sm:col-span-3 min-h-11`}>{busy ? 'جارٍ الحفظ...' : 'إضافة الحصة'}</button>
        </form>
      ) : null}
      {error ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-300">{error}</p> : null}

      {slots.isError || changes.isError ? (
        <p role="alert" className="text-xs font-bold text-red-600">تعذر تحميل الحصص. حدّث الصفحة.</p>
      ) : slots.isLoading || changes.isLoading ? (
        <div className="h-12 rounded-xl bg-[var(--glass-bg-soft)] animate-pulse" aria-busy="true" />
      ) : !list.length ? (
        <p className="text-xs text-slate-500">ضيف المواعيد الأسبوعية من «جدول الحصص»، وهتظهر هنا كل حصة بتاريخها.</p>
      ) : null}
      <ul className="grid gap-2 md:grid-cols-2 max-h-96 overflow-y-auto">
        {list.map((s) => (
          <li key={s.key} className="p-3 rounded-xl bg-[var(--glass-bg-soft)] text-xs space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <b dir="auto" className={s.cancelled ? 'line-through text-slate-500' : ''}>{s.groupName}</b>
                  {s.cancelled ? <span className="px-2 py-0.5 rounded-full bg-red-500/15 text-red-700 dark:text-red-300 font-bold">اتلغت</span> : null}
                  {s.extra ? <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 font-bold">تعويضية</span> : null}
                </div>
                <div className="text-slate-500 dark:text-slate-400">{when(s)}{s.location ? ` • ${s.location}` : ''}</div>
                {s.note ? <div dir="auto" className="text-slate-500 dark:text-slate-400">{s.note}</div> : null}
              </div>
              {!canEdit ? null : s.changeId ? (
                <button type="button" disabled={busy} onClick={() => void run(() => undoSessionChange(s.changeId as string))} className={`${small} border border-[var(--glass-border)] inline-flex items-center gap-1 shrink-0`}>
                  <RotateCcw className="w-3.5 h-3.5" /> {s.extra ? 'شيلها' : 'رجّعها'}
                </button>
              ) : (
                <button type="button" disabled={busy} onClick={() => setAsking(s)} aria-label={`إلغاء حصة ${s.groupName} ${when(s)}`} className={`${small} text-red-600 dark:text-red-400 border border-red-500/30 inline-flex items-center gap-1 shrink-0`}>
                  <CalendarX2 className="w-3.5 h-3.5" /> إلغاء
                </button>
              )}
            </div>
            {asking?.key === s.key ? (
              <div className="space-y-2">
                <input autoFocus value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="السبب، بيظهر للطلاب (اختياري)" aria-label="سبب الإلغاء" className={field} />
                <div className="flex gap-2">
                  <button type="button" disabled={busy} onClick={() => void run(() => cancelSession(teacherId, s.scheduleId as string, s.dateKey, note))} className={`${small} bg-red-600 text-white flex-1`}>إلغاء حصة اليوم ده بس</button>
                  <button type="button" disabled={busy} onClick={() => setAsking(null)} className={`${small} border border-[var(--glass-border)]`}>رجوع</button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
