import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import type { ExamAttempt, GeneratedExam, ShowResultsMode } from '../../types/models';
import { fetchExamAttempts, updateExamPublishing } from '../../lib/addonsApi';
import { approveExamAttempt, examErrorMessage, publishExamResults } from '../../lib/examApi';
import { userMessage } from '../../lib/userMessage';
import { VIOLATION_LABEL, summariseViolations, type ViolationType } from '../../lib/antiCheat';
import { AddonModal, addonGhostBtn, addonInput, addonPrimaryBtn } from './AddonModal';

const toMs = (v: unknown): number | null => {
  const t = v as { toMillis?: () => number } | null | undefined;
  return t && typeof t.toMillis === 'function' ? t.toMillis() : null;
};
/** <input type="datetime-local"> value in the device's timezone. */
const toLocalInput = (ms: number | null) => {
  if (ms == null) return '';
  const d = new Date(ms - new Date(ms).getTimezoneOffset() * 60_000);
  return d.toISOString().slice(0, 16);
};
/** The "every group" choice; '' means nothing was chosen yet. */
const ALL_GROUPS = '*';
const fromLocalInput = (s: string) => (s ? new Date(s) : null);

function attemptState(a: ExamAttempt): { text: string; cls: string } {
  if (a.status === 'in_progress') return { text: 'قيد الحل', cls: 'bg-sky-500/15 text-sky-600 dark:text-sky-300' };
  if (a.submitReason === 'auto_violations') return { text: 'تسليم تلقائي بسبب المخالفات', cls: 'bg-red-500/15 text-red-600 dark:text-red-300' };
  if (a.submitReason === 'auto_timeout') return { text: 'تسليم تلقائي بسبب الوقت', cls: 'bg-amber-500/15 text-amber-600 dark:text-amber-300' };
  return { text: 'مكتمل', cls: 'bg-[var(--accent)]/15 text-[var(--accent)]' };
}

/** Publish / stop an online exam, tune anti-cheat options, and review every student's attempt. */
export function ExamPublishModal({
  exam,
  groups,
  teacherId,
  canWrite,
  onChanged,
  onClose,
  onToast,
}: {
  exam: GeneratedExam;
  groups: string[];
  teacherId: string;
  canWrite: boolean;
  onChanged: () => void;
  onClose: () => void;
  onToast: (m: string) => void;
}) {
  const qc = useQueryClient();
  const [published, setPublished] = useState(exam.published === true);
  const [startsAt, setStartsAt] = useState(toLocalInput(toMs(exam.startsAt)));
  const [endsAt, setEndsAt] = useState(toLocalInput(toMs(exam.endsAt)));
  const [maxViolations, setMax] = useState(String(exam.maxViolations ?? 3));
  const [antiCheat, setAntiCheat] = useState(exam.antiCheatEnabled !== false);
  const [shQ, setShQ] = useState(exam.mode !== 'sheet' && exam.shuffleQuestions !== false);
  const sheet = exam.mode === 'sheet';
  const [shO, setShO] = useState(!sheet && exam.shuffleOptions !== false);
  /** The saved mode: the exam prop is not refreshed while this window is open. */
  const [savedMode, setSavedMode] = useState<ShowResultsMode>(exam.showResultsMode ?? 'immediate');
  const [resultsMode, setResultsMode] = useState<ShowResultsMode>(exam.showResultsMode ?? 'immediate');
  const [showCorrect, setShowCorrect] = useState(exam.showCorrectAnswers === true);
  const [essayInputs, setEssayInputs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const attemptsQ = useQuery({
    queryKey: ['exam-attempts', teacherId, exam.id],
    queryFn: () => fetchExamAttempts(teacherId, exam.id),
    staleTime: 15_000,
  });
  const attempts = (attemptsQ.data ?? []).slice().sort((a, b) => (toMs(b.startedAt) ?? 0) - (toMs(a.startedAt) ?? 0));

  // the exam prop is not refreshed while this window is open
  const [savedGroup, setSavedGroup] = useState<string | null>(exam.group ?? null);
  const [picked, setPicked] = useState(exam.group ?? (exam.published || groups.length === 0 ? ALL_GROUPS : ''));
  /** Students who already have the exam must not lose it, so its group is fixed from then on. */
  const groupLocked = published || attempts.length > 0;
  const audience = groupLocked ? savedGroup ?? ALL_GROUPS : picked;

  const save = async (nextPublished: boolean) => {
    if (nextPublished && !audience) return onToast('اختار المجموعة اللي هتشوف الامتحان الأول');
    const nextGroup = audience === ALL_GROUPS ? null : audience;
    const groupChanges = nextPublished && !groupLocked && nextGroup !== savedGroup;
    const mv = Number(maxViolations);
    const s = fromLocalInput(startsAt);
    const e = fromLocalInput(endsAt);
    if (!Number.isInteger(mv) || mv < 1 || mv > 20) return onToast('عدد المخالفات بين 1 و 20');
    if (s && e && e <= s) return onToast('وقت النهاية لازم يكون بعد البداية');
    setBusy(true);
    try {
      await updateExamPublishing(exam.id, {
        published: nextPublished,
        ...(groupChanges ? { group: nextGroup } : {}),
        startsAt: s,
        endsAt: e,
        maxViolations: mv,
        antiCheatEnabled: antiCheat,
        // sheet exams keep the printed numbering: never shuffled
        shuffleQuestions: sheet ? false : shQ,
        shuffleOptions: sheet ? false : shO,
        showResultsMode: resultsMode,
        showCorrectAnswers: showCorrect,
      });
      setPublished(nextPublished);
      if (groupChanges) setSavedGroup(nextGroup);
      setSavedMode(resultsMode);
      onChanged();
      onToast(nextPublished ? 'تم نشر الامتحان للطلاب' : 'تم إيقاف النشر');
    } catch (er) {
      onToast(userMessage(er, 'تعذر حفظ إعدادات النشر'));
    } finally {
      setBusy(false);
    }
  };

  /** Grades reach exam_results, so the lists that show them must be read again. */
  const refreshGrades = () => {
    void qc.invalidateQueries({ queryKey: ['ws-exams'] });
    void qc.invalidateQueries({ queryKey: ['dash-exams'] });
  };

  const approve = async (a: ExamAttempt) => {
    const raw = essayInputs[a.id];
    const v = Number(raw);
    if (raw == null || raw === '' || !Number.isFinite(v) || v < 0 || v > (a.essayMax ?? 0)) {
      return onToast(`درجة المقالي بين 0 و ${a.essayMax ?? 0}`);
    }
    try {
      const r = await approveExamAttempt(a.id, v);
      onToast(r.published === false ? 'تم اعتماد الدرجة (ستظهر في السجل عند نشر الدرجات)' : 'تم اعتماد الدرجة وإضافتها لسجل الامتحانات');
      if (r.published !== false) refreshGrades();
      await qc.invalidateQueries({ queryKey: ['exam-attempts', teacherId, exam.id] });
    } catch (er) {
      onToast(examErrorMessage(er));
    }
  };

  const releaseResults = async () => {
    setBusy(true);
    try {
      const r = await publishExamResults(exam.id);
      if (r.published > 0) refreshGrades();
      onToast(`تم نشر ${r.published} درجة في سجل الامتحانات`);
    } catch (er) {
      onToast(examErrorMessage(er));
    } finally {
      setBusy(false);
    }
  };

  const lbl = 'text-xs font-bold text-slate-600 dark:text-slate-300';
  const check = (label: string, v: boolean, set: (b: boolean) => void) => (
    <label className="flex items-center gap-2 min-h-11 cursor-pointer text-sm">
      <input type="checkbox" className="w-5 h-5 accent-[#10B981]" checked={v} disabled={!canWrite} onChange={(e) => set(e.target.checked)} />
      <span>{label}</span>
    </label>
  );

  return (
    <AddonModal title={`نشر الامتحان: ${exam.title}`} onClose={onClose} wide>
      <div className="flex items-center gap-2 text-xs font-bold">
        <span className={`px-3 py-1 rounded-full ${published ? 'bg-[var(--accent)]/15 text-[var(--accent)]' : 'bg-slate-200 dark:bg-[var(--glass-bg)]'}`}>
          {published ? 'منشور للطلاب' : 'غير منشور'}
        </span>
      </div>
      <label className="block space-y-1">
        <span className={lbl}>مين يشوف الامتحان؟</span>
        <select className={addonInput} value={audience} disabled={!canWrite || groupLocked || attemptsQ.isLoading} onChange={(e) => setPicked(e.target.value)}>
          {audience ? null : <option value="">اختار المجموعة</option>}
          <option value={ALL_GROUPS}>كل المجموعات (كل طلابك)</option>
          {Array.from(new Set([...groups, ...(savedGroup ? [savedGroup] : [])])).map((g) => (
            <option key={g} value={g}>{g}</option>
          ))}
        </select>
        {groupLocked ? (
          <span className="block text-[11px] text-slate-500">
            {attempts.length > 0 ? 'فيه طلاب بدأوا الامتحان، فالمجموعة ثابتة.' : 'لتغيير المجموعة أوقف النشر الأول.'}
          </span>
        ) : null}
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <label className="space-y-1">
          <span className={lbl}>يبدأ (اختياري)</span>
          <input type="datetime-local" className={addonInput} value={startsAt} disabled={!canWrite} onChange={(e) => setStartsAt(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className={lbl}>ينتهي (اختياري)</span>
          <input type="datetime-local" className={addonInput} value={endsAt} disabled={!canWrite} onChange={(e) => setEndsAt(e.target.value)} />
        </label>
        <label className="space-y-1">
          <span className={lbl}>أقصى عدد مخالفات</span>
          <input type="number" min={1} max={20} className={addonInput} value={maxViolations} disabled={!canWrite} onChange={(e) => setMax(e.target.value)} />
        </label>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-x-4">
        {check('تفعيل الحماية من الغش', antiCheat, setAntiCheat)}
        {sheet ? null : check('ترتيب الأسئلة عشوائي', shQ, setShQ)}
        {sheet ? null : check('ترتيب الاختيارات عشوائي', shO, setShO)}
      </div>
      {sheet ? (
        <p className="text-[11px] text-slate-500">امتحان PDF / صور: الخلط معطّل حتى يطابق ترقيم الأسئلة الورقة.</p>
      ) : null}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-end">
        <label className="space-y-1">
          <span className={lbl}>إظهار الدرجة للطالب</span>
          <select className={addonInput} value={resultsMode} disabled={!canWrite} onChange={(e) => setResultsMode(e.target.value as ShowResultsMode)}>
            <option value="immediate">فوراً بعد التسليم</option>
            <option value="after_close">بعد إغلاق الامتحان</option>
            <option value="hidden">مخفية</option>
          </select>
        </label>
        {check('إظهار الإجابات الصحيحة والشرح بعد التسليم', showCorrect, setShowCorrect)}
      </div>
      {showCorrect && resultsMode === 'immediate' ? (
        <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
          أول طالب يسلّم هيشوف الإجابات وممكن يبعتها لزمايله. الأأمن تختار "بعد إغلاق الامتحان" وتحدد وقت النهاية.
        </p>
      ) : null}
      {resultsMode !== 'immediate' ? (
        <p className="text-[11px] text-slate-500">
          الدرجة لا تصل لسجل الامتحانات (وبالتالي لولي الأمر) تلقائياً في هذا الوضع. بعد جاهزيتك اضغط "نشر الدرجات" في الأسفل.
        </p>
      ) : null}
      {canWrite ? (
        <div className="flex gap-2 flex-wrap">
          <button type="button" className={addonPrimaryBtn} disabled={busy || attemptsQ.isLoading} onClick={() => void save(true)}>
            {published ? 'حفظ التعديلات' : 'نشر الامتحان'}
          </button>
          {published ? (
            <button type="button" className={addonGhostBtn} disabled={busy} onClick={() => void save(false)}>
              إيقاف النشر
            </button>
          ) : null}
          {published && savedMode !== 'immediate' ? (
            <button type="button" className={addonGhostBtn} disabled={busy} onClick={() => void releaseResults()}>
              نشر الدرجات في سجل الامتحانات
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-between">
        <h4 className="font-black text-sm">المحاولات ({attempts.length})</h4>
        <button type="button" aria-label="تحديث" className={addonGhostBtn} onClick={() => void attemptsQ.refetch()}>
          <RefreshCw className={`w-4 h-4 ${attemptsQ.isFetching ? 'animate-spin' : ''}`} />
        </button>
      </div>
      {attemptsQ.isError ? <p className="text-xs text-red-600 font-bold">تعذر تحميل المحاولات</p> : null}
      {!attemptsQ.isLoading && attempts.length === 0 ? <p className="text-xs text-slate-500">لا توجد محاولات بعد.</p> : null}
      <div className="space-y-2">
        {attempts.map((a) => {
          const st = attemptState(a);
          const summary = summariseViolations((a.violations ?? []).filter((v) => v.counted !== false) as { type: ViolationType }[]);
          return (
            <div key={a.id} className="rounded-2xl border border-[var(--glass-border)] bg-slate-50 dark:bg-[var(--bg-base)] p-3 space-y-1.5">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="font-bold text-sm">{a.studentName}</div>
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${st.cls}`}>{st.text}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {a.status === 'submitted' ? (
                  <span className="font-black">
                    <span dir="ltr">{a.score ?? 0} / {a.maxScore}</span>
                    {a.pendingManualGrading ? ' (بانتظار المقالي)' : ''}
                  </span>
                ) : null}
                <span className={(a.violationsCount ?? 0) > 0 ? 'text-red-600 dark:text-red-300 font-bold' : 'text-slate-500'}>
                  مخالفات: {a.violationsCount ?? 0}
                </span>
                {a.flagged ? (
                  <span className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-300 font-bold">
                    <AlertTriangle className="w-3.5 h-3.5" /> مشتبه به
                  </span>
                ) : null}
              </div>
              {summary.length ? (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {summary.map((s) => `${VIOLATION_LABEL[s.type] ?? s.type} (${s.n})`).join(' · ')}
                </div>
              ) : null}
              {a.status === 'submitted' && a.essays?.length ? (
                <details open={a.pendingManualGrading} className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] p-3 text-xs">
                  <summary className="cursor-pointer font-bold min-h-6">إجابات المقالي ({a.essays.length})</summary>
                  <div className="mt-2 space-y-3">
                    {a.essays.map((q) => (
                      <div key={q.id} className="space-y-1">
                        <div dir="auto" className="font-bold whitespace-pre-wrap">{q.prompt} <span className="text-slate-500">({q.points} درجة)</span></div>
                        {q.imageUrl ? <img src={q.imageUrl} alt="صورة السؤال" loading="lazy" className="max-h-40 rounded-lg object-contain bg-white" /> : null}
                        <p dir="auto" className="rounded-lg bg-[var(--glass-bg-soft)] p-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words">
                          {q.answer || 'الطالب لم يكتب إجابة.'}
                        </p>
                        {q.modelAnswer ? <p dir="auto" className="text-slate-500 dark:text-slate-400 whitespace-pre-wrap">الإجابة النموذجية: {q.modelAnswer}</p> : null}
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
              {canWrite && a.status === 'submitted' && a.pendingManualGrading ? (
                <div className="flex items-center gap-2 flex-wrap">
                  <input
                    type="number"
                    min={0}
                    max={a.essayMax ?? 0}
                    step={0.5}
                    aria-label={`درجة المقالي لـ ${a.studentName}`}
                    placeholder={`المقالي من ${a.essayMax ?? 0}`}
                    className="w-36 min-h-11 px-3 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg)] backdrop-blur-xl text-sm"
                    value={essayInputs[a.id] ?? ''}
                    onChange={(e) => setEssayInputs((cur) => ({ ...cur, [a.id]: e.target.value }))}
                  />
                  <button type="button" className={addonGhostBtn} onClick={() => void approve(a)}>
                    اعتماد الدرجة
                  </button>
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </AddonModal>
  );
}
