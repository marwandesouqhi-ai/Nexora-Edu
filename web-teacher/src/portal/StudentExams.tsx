import { useState } from 'react';
import { FileText, Loader2, ShieldCheck } from 'lucide-react';
import type { PortalCard } from '../lib/portalApi';
import {
  examErrorMessage,
  listStudentExams,
  startExamAttempt,
  type ExamIdentity,
  type StartedExam,
  type StudentExamItem,
} from '../lib/examApi';
import { enterExamFullscreen } from '../lib/antiCheat';
import { OnlineExamRunner } from './OnlineExamRunner';

const cardCls = 'rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] p-5';
const when = (ms: number | null) => (ms ? new Date(ms).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' }) : null);

function statusText(e: StudentExamItem): { text: string; cls: string } {
  if (e.status === 'submitted') {
    const r = e.result;
    const t = r?.pendingManualGrading ? 'تم التسليم — بانتظار المراجعة' : r?.resultHidden ? 'تم التسليم — النتيجة لم تُعلن بعد' : r?.score != null ? `تم التسليم: ${r.score} / ${r.maxScore}` : 'تم التسليم';
    return { text: t, cls: 'bg-[#10B981]/15 text-[#047857] dark:text-[#34D399]' };
  }
  if (e.status === 'in_progress') return { text: 'قيد الحل — يمكنك المتابعة', cls: 'bg-sky-500/15 text-sky-600 dark:text-sky-300' };
  if (e.window === 'not_started') return { text: 'لم يبدأ بعد', cls: 'bg-slate-200 dark:bg-[#243447]' };
  if (e.window === 'ended') return { text: 'انتهى موعده', cls: 'bg-slate-200 dark:bg-[#243447]' };
  return { text: 'متاح الآن', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' };
}

/** "Online exams" block of the student portal. Identity is the STUDENT code + phone, kept in memory only. */
export function StudentExams({ card }: { card: PortalCard }) {
  const [stage, setStage] = useState<'closed' | 'gate' | 'list'>('closed');
  const [code, setCode] = useState(card.studentCode);
  const [phone, setPhone] = useState('');
  const [identity, setIdentity] = useState<ExamIdentity | null>(null);
  const [items, setItems] = useState<StudentExamItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [intro, setIntro] = useState<StudentExamItem | null>(null);
  const [running, setRunning] = useState<StartedExam | null>(null);

  const load = async (id: ExamIdentity) => {
    const r = await listStudentExams(id);
    setItems(r.exams);
    setIdentity(id);
    setStage('list');
  };

  const submitGate = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await load({ code: code.trim().toUpperCase(), phone });
    } catch (er) {
      setError(examErrorMessage(er));
    } finally {
      setBusy(false);
    }
  };

  const begin = async (item: StudentExamItem) => {
    if (!identity) return;
    setBusy(true);
    setError('');
    try {
      // fullscreen must be requested inside this click, before the awaits below
      if (item.antiCheatEnabled) await enterExamFullscreen();
      const started = await startExamAttempt(identity, item.examId);
      setIntro(null);
      setRunning(started);
    } catch (er) {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
      setError(examErrorMessage(er));
    } finally {
      setBusy(false);
    }
  };

  const input =
    'w-full px-4 py-3 rounded-xl border border-slate-200 dark:border-[#243447] bg-slate-50 dark:bg-[#1B2836] text-base sm:text-sm outline-none focus:border-[#10B981]';

  if (running && identity) {
    return (
      <OnlineExamRunner
        identity={identity}
        exam={running}
        onDone={() => {
          setRunning(null);
          void load(identity).catch(() => undefined);
        }}
      />
    );
  }

  return (
    <section className={`${cardCls} space-y-3`}>
      <h3 className="font-black text-sm flex items-center gap-2">
        <FileText className="w-4 h-4 text-[#10B981]" /> الامتحانات الأونلاين
      </h3>

      {stage === 'closed' ? (
        <button
          type="button"
          onClick={() => setStage('gate')}
          className="w-full min-h-11 rounded-xl bg-[#10B981]/10 text-[#047857] dark:text-[#34D399] font-bold text-sm cursor-pointer"
        >
          عرض الامتحانات المتاحة
        </button>
      ) : null}

      {stage === 'gate' ? (
        <form onSubmit={submitGate} className="space-y-3">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            الامتحانات للطالب فقط: اكتب كود الطالب (STU-) ورقم هاتفك المسجّل. كود ولي الأمر لا يفتح الامتحان.
          </p>
          <input dir="ltr" className={`${input} text-left`} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} aria-label="كود الطالب" autoComplete="off" />
          <input dir="ltr" type="tel" inputMode="tel" className={`${input} text-left`} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="01XXXXXXXXX" aria-label="رقم الهاتف" autoComplete="tel" />
          {error ? <div className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs">{error}</div> : null}
          <button disabled={busy} className="w-full min-h-11 rounded-xl bg-[#10B981] text-white font-black text-sm cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2">
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} متابعة
          </button>
        </form>
      ) : null}

      {stage === 'list' ? (
        items.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">لا توجد امتحانات منشورة حالياً.</p>
        ) : (
          <div className="space-y-2">
            {items.map((e) => {
              const st = statusText(e);
              const canOpen = (e.status === 'not_started' && e.window === 'open') || e.status === 'in_progress';
              return (
                <div key={e.examId} className="rounded-xl bg-slate-50 dark:bg-[#1B2836] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-bold text-sm">{e.title}</span>
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${st.cls}`}>{st.text}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {e.questionCount} سؤال · {e.durationMinutes} دقيقة
                    {when(e.startsAt) ? ` · من ${when(e.startsAt)}` : ''}
                    {when(e.endsAt) ? ` · حتى ${when(e.endsAt)}` : ''}
                  </div>
                  {canOpen ? (
                    <button type="button" onClick={() => setIntro(e)} className="min-h-11 px-4 rounded-xl bg-[#10B981] text-white font-black text-sm cursor-pointer">
                      {e.status === 'in_progress' ? 'متابعة الامتحان' : 'بدء الامتحان'}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )
      ) : null}

      {intro ? (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" dir="rtl" role="dialog" aria-modal="true" aria-label="قبل بدء الامتحان">
          <div className="w-full max-w-md bg-white dark:bg-[#131D27] rounded-3xl p-5 space-y-3 max-h-[90vh] overflow-y-auto">
            <h4 className="font-black flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#10B981]" /> {intro.title}
            </h4>
            <div className="grid grid-cols-2 gap-2 text-center text-xs">
              <div className="rounded-xl bg-slate-50 dark:bg-[#1B2836] p-3">
                <div className="font-black text-lg text-[#10B981]">{intro.durationMinutes}</div>دقيقة
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-[#1B2836] p-3">
                <div className="font-black text-lg text-[#10B981]">{intro.questionCount}</div>سؤال
              </div>
            </div>
            {intro.antiCheatEnabled ? (
              <ul className="text-xs leading-relaxed list-disc pr-5 space-y-1 text-slate-700 dark:text-slate-200">
                <li>الامتحان بيشتغل في وضع ملء الشاشة.</li>
                <li>ممنوع تبديل التاب أو التطبيق أو تصغير المتصفح أو الخروج من ملء الشاشة.</li>
                <li>النسخ واللصق والقائمة اليمنى ولقطات الشاشة ممنوعة ومتسجّلة.</li>
                <li>
                  عندك {intro.maxViolations} مخالفات بحد أقصى، وعند الوصول إليها الامتحان بيتسلّم تلقائياً ويتعلّم للمدرس.
                </li>
                <li>الوقت محسوب من السيرفر ولا يتوقف لو قفلت الصفحة.</li>
              </ul>
            ) : (
              <p className="text-xs text-slate-600 dark:text-slate-300">الوقت محسوب من السيرفر ولا يتوقف لو قفلت الصفحة.</p>
            )}
            {error ? <div className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs">{error}</div> : null}
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => void begin(intro)} className="flex-1 min-h-11 rounded-xl bg-[#10B981] text-white font-black text-sm cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} أوافق وابدأ
              </button>
              <button type="button" onClick={() => { setIntro(null); setError(''); }} className="px-4 min-h-11 rounded-xl bg-slate-100 dark:bg-[#1B2836] text-sm font-bold cursor-pointer">
                إلغاء
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
