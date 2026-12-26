import { useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryDocumentSnapshot, Timestamp } from 'firebase/firestore';
import { AlertTriangle, Check, Loader2, X } from 'lucide-react';
import { DialogGuard } from './DialogGuard';
import {
  REJECT_REASONS, fetchPaymentSettings, fetchReceiptHistory, fetchReceipts, methodLabel, receiptUrl, reviewReceipt,
  type ManualPayment, type ReceiptFilter, type ReceiptStatus,
} from '../lib/directPaymentsApi';
import { userMessage } from '../lib/userMessage';

const STATUS: Record<ReceiptStatus, { label: string; cls: string }> = {
  pending_review: { label: 'قيد المراجعة', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' },
  confirmed: { label: 'مقبول', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300' },
  auto_confirmed: { label: 'تأكدت تلقائيًا', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300' },
  rejected: { label: 'مرفوض', cls: 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' },
};
const FILTERS: [ReceiptFilter, string][] = [['TODO', 'محتاجة مراجعة'], ['pending_review', 'قيد المراجعة'], ['auto_confirmed', 'تأكدت تلقائيًا'], ['confirmed', 'مقبولة'], ['rejected', 'مرفوضة'], ['ALL', 'الكل']];
const ROLE: Record<string, string> = { STUDENT: 'الطالب', TEACHER: 'المدرس', ASSISTANT: 'مساعد', SYSTEM: 'تلقائي' };
const when = (t: Timestamp | Date | null) =>
  t ? ('toDate' in t ? t.toDate() : t).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo', dateStyle: 'medium', timeStyle: 'short' }) : '';

function Receipt({ path, onOpen }: { path: string; onOpen: (url: string) => void }) {
  const q = useQuery({ queryKey: ['receipt-url', path], queryFn: () => receiptUrl(path), staleTime: Infinity });
  if (q.isError) return <div className="w-28 h-36 shrink-0 rounded-2xl bg-[var(--glass-bg-soft)] flex items-center justify-center text-center text-[11px] text-[var(--text-muted)] p-2">تعذر عرض الصورة. اخرج وادخل تاني لو الصلاحية جديدة.</div>;
  if (!q.data) return <div className="w-28 h-36 shrink-0 rounded-2xl bg-[var(--glass-bg-soft)] animate-pulse" aria-busy="true" />;
  return (
    <button type="button" onClick={() => onOpen(q.data)} aria-label="تكبير صورة الإيصال" className="w-28 h-36 shrink-0 rounded-2xl overflow-hidden border border-[var(--glass-border)] cursor-zoom-in">
      <img src={q.data} alt="إيصال التحويل" loading="lazy" className="w-full h-full object-cover" />
    </button>
  );
}

function History({ p }: { p: ManualPayment }) {
  const q = useQuery({ queryKey: ['receipt-history', p.id, p.status, p.needsReview], queryFn: () => fetchReceiptHistory(p), staleTime: 5 * 60 * 1000 });
  if (q.isLoading) return <p className="text-[11px] text-[var(--text-muted)]">جارٍ التحميل...</p>;
  if (!q.data) return <p role="alert" className="text-[11px] text-red-600 dark:text-red-300">تعذر تحميل السجل.</p>;
  return (
    <div className="space-y-2 text-[11px]">
      {p.imageReused ? (
        <div className="text-amber-800 dark:text-amber-200">
          {q.data.same.map((s) => <div key={s.paymentId}>نفس الصورة اتبعتت من <b dir="auto">{s.studentName}</b> عن شهر <bdi>{s.monthKey}</bdi></div>)}
          {q.data.otherTeachers ? <div>نفس الصورة اتبعتت لمدرس تاني على المنصة</div> : null}
        </div>
      ) : null}
      <ol className="space-y-1 text-[var(--text-muted)]">
        {q.data.events.map((e) => (
          <li key={e.id}>{when(e.at)} - {ROLE[e.actorRole] ?? e.actorRole}: {STATUS[e.to].label}{e.reason ? ` (${e.reason})` : ''}</li>
        ))}
      </ol>
    </div>
  );
}

function RejectDialog({ p, onClose, onReject }: { p: ManualPayment; onClose: () => void; onReject: (reasonCode: string, note: string) => Promise<void> }) {
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = code !== '' && (code !== 'OTHER' || note.trim().length >= 3);
  return (
    <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => !busy && onClose()}>
      <div dir="rtl" onClick={(e) => e.stopPropagation()} className="w-full max-w-md max-h-[90dvh] overflow-y-auto glass-card rounded-3xl p-6 space-y-4 shadow-2xl">
        <DialogGuard onClose={onClose} locked={busy} />
        <h3 className="text-base font-black">رفض إيصال {p.studentName}</h3>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">الدخول للحصص هيتقفل فورًا، والطالب هيشوف السبب ويقدر يبعت إيصال جديد.</p>
        <fieldset className="space-y-2 text-sm">
          <legend className="text-xs font-bold mb-2">السبب</legend>
          {REJECT_REASONS.map(([id, label]) => (
            <label key={id} className="flex items-center gap-2 min-h-9 cursor-pointer">
              <input type="radio" name="reject" checked={code === id} onChange={() => setCode(id)} /> {label}
            </label>
          ))}
        </fieldset>
        <label className="block text-xs font-bold space-y-1.5">
          <span>{code === 'OTHER' ? 'اكتب السبب' : 'ملاحظة للطالب (اختياري)'}</span>
          <textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className="glass-input w-full rounded-xl px-3 py-2 text-sm" />
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="glass-pill-btn rounded-xl px-4 py-2.5 text-xs font-bold cursor-pointer">رجوع</button>
          <button
            type="button"
            disabled={!ready || busy}
            onClick={async () => {
              setBusy(true);
              await onReject(code, note);
              setBusy(false);
            }}
            className="rounded-xl px-5 py-2.5 text-xs font-bold bg-red-600 hover:bg-red-700 text-white disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'جارٍ الرفض...' : 'رفض الإيصال'}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Receipts sent by students, newest first. The teacher, or an assistant allowed to review payments. */
export function PaymentReviewSection({ teacherId, groups, isTeacher, readOnly, onToast, onOpenSettings }: {
  teacherId: string;
  groups: string[];
  isTeacher: boolean;
  readOnly: boolean;
  onToast: (m: string) => void;
  onOpenSettings: () => void;
}) {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<ReceiptFilter>('TODO');
  const [group, setGroup] = useState('');
  const [zoom, setZoom] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<ManualPayment | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const settings = useQuery({ queryKey: ['ws-pay-settings', teacherId], queryFn: () => fetchPaymentSettings(teacherId), staleTime: 10 * 60 * 1000 });
  const q = useInfiniteQuery({
    queryKey: ['ws-receipts', teacherId, filter],
    queryFn: ({ pageParam }) => fetchReceipts(teacherId, filter, pageParam),
    initialPageParam: null as QueryDocumentSnapshot | null,
    getNextPageParam: (page) => page.last,
    staleTime: 60 * 1000,
  });
  const items = (q.data?.pages.flatMap((p) => p.items) ?? []).filter((p) => !group || p.groupNames.includes(group));

  const act = async (p: ManualPayment, action: 'CONFIRM' | 'REJECT' | 'ACKNOWLEDGE', reject?: { reasonCode: string; note: string }) => {
    setBusyId(p.id);
    try {
      await reviewReceipt(p.id, action, reject);
      setRejecting(null);
      onToast(action === 'REJECT' ? 'تم رفض الإيصال وإغلاق الدخول' : action === 'CONFIRM' ? 'تم قبول الإيصال وتسجيل الدفعة' : 'تمت المراجعة');
    } catch (err) {
      onToast(userMessage(err, 'تعذر تنفيذ الإجراء. حاول مرة أخرى.'));
    } finally {
      setBusyId(null);
      for (const key of ['ws-receipts', 'ws-receipts-count', 'ws-subs', 'ws-summary', 'ws-day-payments']) void qc.invalidateQueries({ queryKey: [key] });
    }
  };

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-black">مراجعة المدفوعات</h2>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed">إيصالات التحويل اللي بعتها الطلاب. اتأكد إن المبلغ وصلك قبل ما تقبل.</p>
      </div>
      {settings.isSuccess && !settings.data ? (
        <div className="glass-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <span className="font-bold">الطلاب مش هيقدروا يبعتوا إيصالات قبل ما تتضاف طريقة استلام دفع.</span>
          {isTeacher ? <button type="button" onClick={onOpenSettings} className="accent-btn rounded-xl px-4 py-2 font-bold cursor-pointer">إضافة طريقة</button> : null}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={`min-h-10 px-3.5 rounded-xl text-xs font-bold cursor-pointer ${filter === id ? 'accent-btn' : 'glass-card text-[var(--text-muted)]'}`}>{label}</button>
        ))}
        <select aria-label="المجموعة" value={group} onChange={(e) => setGroup(e.target.value)} className="glass-input rounded-xl px-3 min-h-10 text-xs">
          <option value="">كل المجموعات</option>
          {groups.map((g) => <option key={g} value={g}>{g}</option>)}
        </select>
      </div>

      {q.isError ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-300">تعذر تحميل الإيصالات. حاول مرة أخرى.</p> : null}
      {q.isLoading ? <div className="h-44 rounded-2xl glass-card animate-pulse" aria-busy="true" /> : null}
      {q.isSuccess && !items.length ? <p className="p-10 text-center rounded-2xl glass-card text-xs text-[var(--text-muted)]">{filter === 'TODO' ? 'مفيش إيصالات محتاجة مراجعة.' : 'مفيش إيصالات هنا.'}</p> : null}

      <ul className="grid grid-cols-1 xl:grid-cols-2 gap-3">
        {items.map((p) => {
          const open = p.status === 'pending_review' || (p.status === 'auto_confirmed');
          return (
            <li key={p.id} className="glass-card rounded-3xl p-4 space-y-3 text-xs">
              <div className="flex gap-4">
                {p.receiptPath ? (
                  <Receipt path={p.receiptPath} onOpen={setZoom} />
                ) : (
                  <div className="w-28 h-36 shrink-0 rounded-2xl bg-[var(--glass-bg-soft)] flex items-center justify-center text-center text-[11px] text-[var(--text-muted)] p-2">الصورة اتمسحت من التخزين. بيانات الدفع محفوظة.</div>
                )}
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span dir="auto" className="font-black text-sm">{p.studentName}</span>
                    <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${STATUS[p.status].cls}`}>
                      {p.status === 'auto_confirmed' && p.needsReview ? 'تأكدت تلقائيًا - راجعها' : STATUS[p.status].label}
                    </span>
                  </div>
                  <div className="text-[var(--text-muted)]">{p.groupNames.join('، ')} • {p.monthLabel}</div>
                  <div className="text-lg font-black tabular-nums">{p.amount} {p.currency}</div>
                  <div>{methodLabel(p.method)} • رقم العملية: <bdi className="font-bold select-all">{p.reference}</bdi></div>
                  <div className="text-[var(--text-muted)]">وقت التحويل: {when(p.transferredAt)}</div>
                  <div className="text-[var(--text-muted)]">اتبعت: {when(p.createdAt)}</div>
                  {p.status === 'pending_review' ? <div className="text-[var(--text-muted)]">هيتأكد تلقائيًا: {when(p.reviewDueAt)}</div> : null}
                  {p.rejectReason ? <div className="font-bold text-red-700 dark:text-red-300">سبب الرفض: {p.rejectReason}</div> : null}
                </div>
              </div>
              {p.imageReused ? (
                <div className="flex items-center gap-2 rounded-xl px-3 py-2 bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200 font-bold">
                  <AlertTriangle className="w-4 h-4 shrink-0" /> الصورة دي اتبعتت قبل كده. افتح السجل وشوف مع مين.
                </div>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                {open && !readOnly ? (
                  <>
                    <button type="button" disabled={busyId === p.id} onClick={() => void act(p, p.status === 'pending_review' ? 'CONFIRM' : 'ACKNOWLEDGE')} hidden={p.status === 'auto_confirmed' && !p.needsReview} className="accent-btn rounded-xl px-5 min-h-11 font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer">
                      {busyId === p.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />} {p.status === 'pending_review' ? 'قبول' : 'تمام، وصلت'}
                    </button>
                    <button type="button" disabled={busyId === p.id} onClick={() => setRejecting(p)} className="rounded-xl px-5 min-h-11 font-bold border border-red-300 dark:border-red-500/40 text-red-700 dark:text-red-300 hover:bg-red-500/10 disabled:opacity-50 cursor-pointer">رفض</button>
                  </>
                ) : null}
                <button type="button" aria-expanded={historyOf === p.id} onClick={() => setHistoryOf(historyOf === p.id ? null : p.id)} className="min-h-11 px-3 font-bold text-[var(--accent)] hover:underline cursor-pointer">السجل</button>
              </div>
              {historyOf === p.id ? <History p={p} /> : null}
            </li>
          );
        })}
      </ul>
      {q.hasNextPage ? (
        <button type="button" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()} className="glass-pill-btn rounded-xl px-5 min-h-11 text-xs font-bold mx-auto block cursor-pointer">{q.isFetchingNextPage ? 'جارٍ التحميل...' : 'عرض المزيد'}</button>
      ) : null}

      {zoom ? (
        <div className="fixed inset-0 z-[80] bg-black/85 overflow-auto p-4" onClick={() => setZoom(null)}>
          <div aria-label="صورة الإيصال" className="min-h-full flex items-center justify-center">
            <DialogGuard onClose={() => setZoom(null)} label="صورة الإيصال" />
            <button type="button" aria-label="إغلاق الصورة" onClick={() => setZoom(null)} className="fixed top-4 end-4 w-11 h-11 rounded-full bg-white/90 text-slate-900 flex items-center justify-center cursor-pointer"><X className="w-5 h-5" /></button>
            <img src={zoom} alt="إيصال التحويل بالحجم الكامل" className="max-w-none w-[min(100%,1000px)] h-auto" />
          </div>
        </div>
      ) : null}
      {rejecting ? <RejectDialog p={rejecting} onClose={() => setRejecting(null)} onReject={(reasonCode, note) => act(rejecting, 'REJECT', { reasonCode, note })} /> : null}
    </section>
  );
}
