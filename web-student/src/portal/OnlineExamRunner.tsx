import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { safeHttpsUrl } from '../lib/safeUrl';
import { DialogGuard } from '../components/DialogGuard';
import { AlertTriangle, CheckCircle2, Clock, ExternalLink, Loader2, ShieldAlert, ZoomIn, ZoomOut } from 'lucide-react';
import { enterExamFullscreen, installExamGuard, type ExamGuard, type ViolationEvent } from '../lib/antiCheat';
import {
  examErrorMessage,
  logExamViolation,
  saveExamAnswers,
  submitExamAttempt,
  type ExamIdentity,
  type ExamQuestion,
  type ExamResultView,
  type ExamReviewItem,
  type ExamSheetFile,
  type StartedExam,
} from '../lib/examApi';
import { ExamWatermark } from '../components/addons/ExamWatermark';

/** Saved answers belong to one student and one exam. */
const draftKey = (exam: StartedExam, id: ExamIdentity) => `nexora_exam_draft_${exam.studentId || id.studentId || id.code || 'me'}_${exam.examId}`;

function loadDraft(key: string, examId: string): Record<string, string> {
  try {
    localStorage.removeItem(`nexora_exam_draft_${examId}`); // older versions: no way to tell whose answers those were
    const raw = JSON.parse(localStorage.getItem(key) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return {};
  }
}

/** Seconds before each new try to send the answers once the time is over: the server accepts them for a short while only. */
const RETRY_SECONDS = [2, 3, 5, 8, 12, 20, 40, 60];
const SAVE_EVERY_MS = 60_000;

const pad = (n: number) => String(n).padStart(2, '0');
const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;
};

const REASON_TEXT: Record<string, string> = {
  manual: 'تم تسليم الامتحان',
  auto_timeout: 'انتهى الوقت وتم التسليم تلقائياً',
  auto_violations: 'تم التسليم تلقائياً بسبب تجاوز عدد المخالفات',
};

const TF_LABEL = (v: string) => (v === 'خطأ' ? 'غلط' : v);

/** Full-screen exam taker: server clock, anti-cheat guard, watermark, offline-safe draft answers. Bank + PDF/images sheet modes. */
export function OnlineExamRunner({
  identity,
  exam,
  onDone,
}: {
  identity: ExamIdentity;
  exam: StartedExam;
  /** Called when the student leaves the result screen. */
  onDone: () => void;
}) {
  const sheet = exam.mode === 'sheet';
  const storeKey = draftKey(exam, identity);
  const [answers, setAnswers] = useState<Record<string, string>>(() => ({ ...exam.answers, ...loadDraft(storeKey, exam.examId) }));
  const answersRef = useRef(answers);
  answersRef.current = answers;
  // server clock: remaining time never depends on the device clock being right
  const offset = useRef(exam.serverNow - Date.now());
  const [remaining, setRemaining] = useState(() => exam.expiresAt - exam.serverNow);
  const [obscured, setObscured] = useState(false);
  const [violations, setViolations] = useState(exam.violationsCount);
  const violationsRef = useRef(exam.violationsCount); // the guard is reinstalled by some renders and continues from here
  const guardRef = useRef<ExamGuard | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [result, setResult] = useState<ExamResultView | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState('');
  const finishedRef = useRef(false);
  const sendingRef = useRef(false);
  const retryRef = useRef({ tries: 0, at: 0 });
  const [retryIn, setRetryIn] = useState<number | null>(null);
  const limitRef = useRef(false); // stays true if the automatic submit fails and the student presses submit again

  const persist = (next: Record<string, string>) => {
    try {
      localStorage.setItem(storeKey, JSON.stringify(next));
    } catch {
      /* storage full / private mode */
    }
  };
  const setAnswer = (qid: string, v: string) => {
    const next = { ...answersRef.current, [qid]: v };
    setAnswers(next);
    persist(next);
  };

  const complete = useCallback(
    (r: ExamResultView) => {
      finishedRef.current = true;
      setRetryIn(null);
      setResult(r);
      try {
        localStorage.removeItem(storeKey);
      } catch {
        /* ignore */
      }
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    },
    [storeKey]
  );

  const finish = useCallback(
    async (reason?: 'timeout') => {
      if (finishedRef.current || sendingRef.current) return;
      sendingRef.current = true;
      setBusy(true);
      setError('');
      try {
        const r = await submitExamAttempt(identity, exam.examId, answersRef.current, limitRef.current ? 'violations' : reason);
        complete(r);
      } catch (e) {
        setError(examErrorMessage(e)); // answers stay in the draft: the student can press submit again
        const { tries } = retryRef.current;
        retryRef.current = { tries: tries + 1, at: Date.now() + RETRY_SECONDS[Math.min(tries, RETRY_SECONDS.length - 1)] * 1000 };
      } finally {
        sendingRef.current = false;
        setBusy(false);
      }
    },
    [identity, exam.examId, complete]
  );

  // countdown from the server's expiry
  useEffect(() => {
    const t = setInterval(() => {
      const left = exam.expiresAt - (Date.now() + offset.current);
      setRemaining(left);
      if (left > 0 || finishedRef.current) return;
      const wait = retryRef.current.at - Date.now();
      setRetryIn(retryRef.current.tries > 0 ? Math.max(0, Math.ceil(wait / 1000)) : null);
      if (wait <= 0) void finish('timeout');
    }, 1000);
    // the connection is back: do not wait for the next turn
    const online = () => {
      if (exam.expiresAt - (Date.now() + offset.current) <= 0) void finish('timeout');
    };
    window.addEventListener('online', online);
    return () => {
      clearInterval(t);
      window.removeEventListener('online', online);
    };
  }, [exam.expiresAt, finish]);

  // a copy of the answers on the server: a connection lost at the end, or a closed page, does not lose them
  const savedRef = useRef(JSON.stringify(exam.answers ?? {}));
  useEffect(() => {
    const save = () => {
      if (finishedRef.current || sendingRef.current || exam.expiresAt <= Date.now() + offset.current) return;
      const before = savedRef.current;
      const now = JSON.stringify(answersRef.current);
      if (now === before) return;
      savedRef.current = now;
      saveExamAnswers(identity, exam.examId, answersRef.current).catch(() => {
        if (savedRef.current === now) savedRef.current = before; // tried again next time; the draft is still here
      });
    };
    const hidden = () => {
      if (document.visibilityState === 'hidden') save();
    };
    const t = setInterval(save, SAVE_EVERY_MS);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('online', save);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('online', save);
    };
  }, [identity, exam.examId, exam.expiresAt]);

  // anti-cheat guard
  useEffect(() => {
    if (!exam.antiCheatEnabled || result) return;
    const left = (n: number) => Math.max(0, exam.maxViolations - n);
    const guard = installExamGuard({
      maxViolations: exam.maxViolations,
      initialCount: violationsRef.current,
      requireFullscreen: true,
      onObscure: setObscured,
      onViolation: (e: ViolationEvent, count) => {
        if (finishedRef.current) return;
        violationsRef.current = count;
        setViolations(count);
        const counted = e.type === 'tab_hidden' || e.type === 'window_blur' || e.type === 'fullscreen_exit';
        setWarning(
          counted
            ? `تحذير: خرجت من شاشة الامتحان. متبقي ${left(count)} مخالفة قبل التسليم التلقائي.`
            : 'هذا الإجراء ممنوع أثناء الامتحان وتم تسجيله.'
        );
        logExamViolation(identity, exam.examId, e.type, answersRef.current)
          .then((r) => {
            if (r.finalized && r.result) return complete(r.result);
            guardRef.current?.sync(r.violationsCount);
            violationsRef.current = Math.max(violationsRef.current, r.violationsCount);
            setViolations(violationsRef.current);
          })
          .catch(() => undefined); // offline: the server still enforces time; the limit fallback below submits
      },
      onLimitExceeded: () => {
        limitRef.current = true;
        void finish();
      },
    });
    guardRef.current = guard;
    const beforeUnload = (ev: BeforeUnloadEvent) => {
      ev.preventDefault();
      ev.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => {
      guard.dispose();
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [exam.antiCheatEnabled, exam.maxViolations, exam.examId, identity, finish, complete, result]);

  const total = useMemo(() => exam.questions.reduce((s, q) => s + q.points, 0), [exam.questions]);
  const answered = exam.questions.filter((q) => (answers[q.id] ?? '').trim() !== '').length;

  if (result) return <ResultScreen result={result} onDone={onDone} />;

  const low = remaining < 60_000;
  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 overflow-y-auto bg-[var(--bg-base)] text-[var(--text-main)] select-none"
      style={{ WebkitUserSelect: 'none', userSelect: 'none', WebkitTouchCallout: 'none' }}
    >
      <ExamWatermark studentName={exam.studentName} studentRef={identity.code || ''} />
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[var(--glass-bg)]/95 border-b border-[var(--glass-border)]">
        <div className={`${sheet ? 'max-w-7xl' : 'max-w-2xl'} mx-auto px-4 h-14 flex items-center gap-3`}>
          <div className="flex-1 min-w-0">
            <div className="font-black text-sm truncate">{exam.title}</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              أجبت على {answered} من {exam.questions.length} · {total} درجة
            </div>
          </div>
          {exam.antiCheatEnabled && violations > 0 ? (
            <span className="text-[11px] font-bold text-red-600 dark:text-red-300 flex items-center gap-1">
              <ShieldAlert className="w-4 h-4" /> {violations}/{exam.maxViolations}
            </span>
          ) : null}
          <span className={`font-mono font-black text-lg flex items-center gap-1 ${low ? 'text-red-600' : 'text-[var(--accent)]'}`} dir="ltr">
            <Clock className="w-4 h-4" /> {clock(remaining)}
          </span>
        </div>
      </header>

      {retryIn !== null ? (
        <div role="alert" className={`${sheet ? 'max-w-7xl' : 'max-w-2xl'} mx-auto mt-3 p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-sm font-bold`}>
          وقت الامتحان خلص وإجاباتك لسه ما وصلتش. اتأكد إن الإنترنت شغال وسيب الصفحة مفتوحة.{' '}
          {busy || retryIn === 0 ? 'جارٍ التسليم…' : `هنحاول تاني لوحدنا بعد ${retryIn} ثانية.`}
        </div>
      ) : null}

      {warning ? (
        <div role="alert" className={`${sheet ? 'max-w-7xl' : 'max-w-2xl'} mx-auto mt-3 p-3 rounded-xl bg-amber-50 dark:bg-[#3B2B0C] text-amber-800 dark:text-amber-200 text-xs font-bold flex items-start gap-2`}>
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span className="flex-1">{warning}</span>
          <button type="button" className="underline cursor-pointer" onClick={() => setWarning(null)}>
            حسناً
          </button>
        </div>
      ) : null}

      {sheet ? (
        <main className={`max-w-7xl mx-auto px-4 py-4 transition ${obscured ? 'blur-2xl pointer-events-none' : ''}`}>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className="lg:col-span-7">
              <SheetViewer files={exam.sheetFiles ?? []} warnOnLeave={exam.antiCheatEnabled} />
            </div>
            <div className="lg:col-span-5 sticky bottom-0 lg:top-16 lg:bottom-auto z-20">
              <BubblePanel
                questions={exam.questions}
                answers={answers}
                onPick={setAnswer}
                answered={answered}
                busy={busy}
                error={error}
                onSubmit={() => {
                  setConfirmOpen(true);
                }}
              />
            </div>
          </div>
        </main>
      ) : (
        <main className={`max-w-2xl mx-auto px-4 py-4 space-y-4 transition ${obscured ? 'blur-2xl pointer-events-none' : ''}`}>
          {exam.questions.map((q, i) => (
            <QuestionCard key={q.id} q={q} index={i} value={answers[q.id] ?? ''} onChange={(v) => setAnswer(q.id, v)} />
          ))}

          {error ? <div className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs">{error} إجاباتك محفوظة على جهازك، جرّب التسليم مرة أخرى.</div> : null}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setConfirmOpen(true);
            }}
            className="w-full min-h-12 rounded-xl accent-btn font-black text-sm cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
            تسليم الامتحان
          </button>
        </main>
      )}

      {confirmOpen && !obscured ? (
        <div className="fixed inset-0 z-[65] flex items-center justify-center p-6 bg-black/60" dir="rtl">
          <div className="max-w-sm w-full text-center space-y-4 bg-[var(--glass-bg)] backdrop-blur-xl rounded-3xl p-6">
            <DialogGuard onClose={() => setConfirmOpen(false)} label="تأكيد التسليم" />
            <p className="font-bold text-sm">تسليم الامتحان؟ أجبت على {answered} من {exam.questions.length}.</p>
            <div className="flex gap-2">
              <button type="button" autoFocus className="flex-1 min-h-11 rounded-xl accent-btn font-black text-sm cursor-pointer" onClick={() => { setConfirmOpen(false); void finish(); }}>
                تسليم
              </button>
              <button type="button" className="flex-1 min-h-11 rounded-xl border border-[var(--glass-border)] font-bold text-sm cursor-pointer" onClick={() => setConfirmOpen(false)}>
                رجوع
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {obscured ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-6 bg-black/70" dir="rtl">
          <div className="max-w-sm text-center space-y-3 bg-[var(--glass-bg)] backdrop-blur-xl rounded-3xl p-6">
            <DialogGuard onClose={() => undefined} label="تم إخفاء الأسئلة" />
            <ShieldAlert className="w-10 h-10 text-red-500 mx-auto" />
            <p className="font-bold text-sm">تم إخفاء الأسئلة لأنك خرجت من شاشة الامتحان.</p>
            <button
              type="button"
              className="w-full min-h-11 rounded-xl accent-btn font-black text-sm cursor-pointer"
              onClick={() => {
                void enterExamFullscreen().then(() => setObscured(!document.hasFocus() || !!document.hidden));
              }}
            >
              العودة للامتحان
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ---------------- bank question ----------------

function QuestionCard({ q, index, value, onChange }: { q: ExamQuestion; index: number; value: string; onChange: (v: string) => void }) {
  return (
    <section className="rounded-2xl glass-card p-4 space-y-3">
      <div className="text-sm font-bold whitespace-pre-wrap">
        {index + 1}. {q.prompt} <span className="text-xs text-slate-500 dark:text-slate-400 font-normal">({q.points} درجة)</span>
      </div>
      {q.imageUrl ? (
        <img src={q.imageUrl} alt="" draggable={false} className="max-w-full max-h-72 object-contain rounded-xl bg-white mx-auto pointer-events-none" />
      ) : null}
      {q.type === 'mcq' ? (
        <div className="space-y-2" role="radiogroup" aria-label={`السؤال ${index + 1}`}>
          {(q.options ?? []).map((o) => (
            <label
              key={o}
              className={`flex items-center gap-3 min-h-11 px-3 rounded-xl border cursor-pointer text-sm ${
                value === o ? 'border-[var(--accent-border)] bg-[var(--accent)]/10' : 'border-[var(--glass-border)]'
              }`}
            >
              <input type="radio" className="w-5 h-5 accent-[#10B981]" name={q.id} checked={value === o} onChange={() => onChange(o)} />
              <span>{o}</span>
            </label>
          ))}
        </div>
      ) : null}
      {q.type === 'tf' ? (
        <div className="flex gap-2">
          {['صح', 'خطأ'].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => onChange(v)}
              className={`flex-1 min-h-11 rounded-xl border font-bold text-sm cursor-pointer ${
                value === v ? 'border-[var(--accent-border)] accent-btn' : 'border-[var(--glass-border)]'
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      ) : null}
      {q.type === 'short_answer' ? (
        <input
          className="w-full min-h-11 px-3 rounded-xl border border-[var(--glass-border)] bg-slate-50 dark:bg-[var(--bg-base)] text-sm outline-none focus:border-[var(--accent-border)] select-text"
          style={{ userSelect: 'text' }}
          maxLength={200}
          autoComplete="off"
          placeholder="اكتب إجابتك"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`إجابة السؤال ${index + 1}`}
        />
      ) : null}
      {q.type === 'essay' ? (
        <textarea
          className="w-full min-h-28 px-3 py-2 rounded-xl border border-[var(--glass-border)] bg-slate-50 dark:bg-[var(--bg-base)] text-sm outline-none focus:border-[var(--accent-border)] select-text"
          style={{ userSelect: 'text' }}
          maxLength={4000}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`إجابة السؤال ${index + 1}`}
        />
      ) : null}
    </section>
  );
}

// ---------------- sheet mode: paper + bubble sheet ----------------

function SheetViewer({ files, warnOnLeave }: { files: ExamSheetFile[]; warnOnLeave: boolean }) {
  const [zoom, setZoom] = useState(1);
  const pdf = files.find((f) => f.mime === 'application/pdf');
  const images = files.filter((f) => f.mime.startsWith('image/'));

  if (files.length === 0) {
    return <div className="rounded-2xl glass-card p-6 text-sm text-center">لا يوجد ملف للامتحان. تواصل مع المدرس.</div>;
  }

  const safePdfUrl = pdf ? safeHttpsUrl(pdf.url) : null;
  return (
    <div className="rounded-2xl glass-card overflow-hidden">
      {pdf && safePdfUrl ? (
        <>
          <iframe
            title="ورقة الامتحان"
            src={`${safePdfUrl}#toolbar=0&navpanes=0`}
            className="w-full h-[55vh] lg:h-[calc(100vh-9rem)] bg-white"
          />
          <div className="p-3 text-[11px] text-slate-500 dark:text-slate-400 space-y-1.5">
            <p>
              لو الملف مش بيظهر كامل أو بيظهر الصفحة الأولى بس (شائع على الموبايل)، افتحه في نافذة مستقلة.
              {warnOnLeave ? ' تنبيه: فتحه خارج هذه الشاشة يُحتسب مخالفة.' : ''}
            </p>
            <a href={safePdfUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 min-h-11 px-3 rounded-xl bg-[var(--glass-bg-soft)] text-slate-700 dark:text-slate-200 font-bold">
              <ExternalLink className="w-4 h-4" /> فتح ملف الامتحان
            </a>
          </div>
        </>
      ) : pdf ? (
        <div className="p-6 text-sm text-center text-red-600 dark:text-red-400">رابط ملف الامتحان غير آمن أو غير صالح. تواصل مع المدرس.</div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[var(--glass-border)]">
            <span className="text-xs font-bold text-slate-500 dark:text-slate-400">{images.length} صفحة</span>
            <div className="flex gap-1">
              <button type="button" aria-label="تصغير" disabled={zoom <= 1} onClick={() => setZoom((z) => Math.max(1, z - 0.5))} className="min-w-11 min-h-11 flex items-center justify-center rounded-xl bg-[var(--glass-bg-soft)] cursor-pointer disabled:opacity-40">
                <ZoomOut className="w-4 h-4" />
              </button>
              <button type="button" aria-label="تكبير" disabled={zoom >= 3} onClick={() => setZoom((z) => Math.min(3, z + 0.5))} className="min-w-11 min-h-11 flex items-center justify-center rounded-xl bg-[var(--glass-bg-soft)] cursor-pointer disabled:opacity-40">
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="h-[55vh] lg:h-[calc(100vh-11rem)] overflow-auto p-2 space-y-3 bg-slate-100 dark:bg-[var(--bg-base)]">
            {images.map((f, i) => (
              <img
                key={f.url}
                src={f.url}
                alt={`صفحة ${i + 1}`}
                draggable={false}
                className="block mx-auto rounded-lg bg-white select-none pointer-events-none"
                style={{ width: `${zoom * 100}%`, maxWidth: zoom === 1 ? '100%' : 'none' }}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function BubblePanel({
  questions,
  answers,
  onPick,
  answered,
  busy,
  error,
  onSubmit,
}: {
  questions: ExamQuestion[];
  answers: Record<string, string>;
  onPick: (id: string, v: string) => void;
  answered: number;
  busy: boolean;
  error: string;
  onSubmit: () => void;
}) {
  return (
    <div className="rounded-2xl glass-card shadow-lg p-3 space-y-2">
      <div className="flex items-center justify-between text-xs font-black">
        <span>ورقة الإجابة</span>
        <span className="text-[var(--accent)]">
          <bdi dir="ltr">{answered} / {questions.length}</bdi>
        </span>
      </div>
      <div className="h-1.5 rounded-full bg-slate-100 dark:bg-[var(--glass-bg)] overflow-hidden">
        <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${questions.length ? (answered / questions.length) * 100 : 0}%` }} />
      </div>
      <div className="max-h-[40vh] lg:max-h-[calc(100vh-17rem)] overflow-y-auto divide-y divide-[var(--glass-border)]">
        {questions.map((q, i) => (
          <div key={q.id} className="flex items-center gap-2 py-1.5">
            <span className="w-8 text-center text-sm font-black tabular-nums">{q.number ?? i + 1}</span>
            <div className="flex flex-wrap gap-1.5 flex-1" role="radiogroup" aria-label={`السؤال ${q.number ?? i + 1}`}>
              {(q.type === 'tf' ? ['صح', 'خطأ'] : q.options ?? []).map((v) => {
                const on = answers[q.id] === v;
                return (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={`السؤال ${q.number ?? i + 1}: ${TF_LABEL(v)}`}
                    onClick={() => onPick(q.id, v)}
                    className={`${q.type === 'tf' ? 'min-w-14 px-3' : 'w-11'} h-11 rounded-full border-2 text-sm font-black cursor-pointer ${
                      on ? 'bg-[var(--accent)] border-[var(--accent-border)] text-white' : 'border-[var(--glass-border)] text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {TF_LABEL(v)}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {error ? <div className="p-2 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs">{error} إجاباتك محفوظة على جهازك، جرّب التسليم مرة أخرى.</div> : null}
      <button
        type="button"
        disabled={busy}
        onClick={onSubmit}
        className="w-full min-h-12 rounded-xl accent-btn font-black text-sm cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
        تسليم الامتحان
      </button>
    </div>
  );
}

// ---------------- result ----------------

/** Every question with the student's answer and the right one. The server sends it only when the teacher allows it. */
export function AnswerReview({ items }: { items: ExamReviewItem[] }) {
  return (
    <div className="text-start space-y-2 pt-2">
      <h3 className="font-black text-sm">مراجعة الإجابات</h3>
      {items.map((r, i) => (
        <div
          key={r.id}
          className={`rounded-xl border p-3 space-y-1 text-xs ${
            r.correct === true ? 'border-[var(--accent-border)]/50 bg-[var(--accent)]/5' : r.correct === false ? 'border-red-500/40 bg-red-500/5' : 'border-[var(--glass-border)]'
          }`}
        >
          <div className="font-bold text-sm whitespace-pre-wrap">
            {r.number ?? i + 1}. {r.prompt}
          </div>
          {r.imageUrl ? <img src={r.imageUrl} alt="" draggable={false} className="max-h-40 object-contain rounded-lg bg-white" /> : null}
          <div>
            إجابتك: <b>{r.given ? TF_LABEL(r.given) : '—'}</b>
          </div>
          {r.correctAnswer != null && r.correct !== true ? (
            <div className="text-[var(--accent)]">
              الإجابة الصحيحة: <b>{TF_LABEL(r.correctAnswer)}</b>
            </div>
          ) : null}
          {r.explanation ? <div className="text-slate-500 dark:text-slate-400">الشرح: {r.explanation}</div> : null}
          <div className="text-slate-500 dark:text-slate-400">
            {r.earned == null ? 'درجته محسوبة ضمن درجة الأسئلة المقالية' : <bdi dir="ltr">{r.earned} / {r.points}</bdi>}
          </div>
        </div>
      ))}
    </div>
  );
}

function ResultScreen({ result, onDone }: { result: ExamResultView; onDone: () => void }) {
  const when = result.resultsAvailableAt ? new Date(result.resultsAvailableAt).toLocaleString('ar-EG-u-nu-latn', { timeZone: 'Africa/Cairo' }) : null;
  return (
    <div dir="rtl" className="fixed inset-0 z-50 overflow-y-auto bg-[var(--bg-base)] p-4">
      <div className="w-full max-w-lg mx-auto my-6 rounded-3xl glass-card p-6 text-center space-y-3">
        <CheckCircle2 className="w-12 h-12 text-[var(--accent)] mx-auto" />
        <h2 className="font-black text-lg">{REASON_TEXT[result.submitReason ?? 'manual']}</h2>
        {result.pendingManualGrading ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">فيه أسئلة مقالية، هتظهر درجتك بعد ما المدرس يراجعها.</p>
        ) : result.resultHidden ? (
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {when ? `هتظهر درجتك بعد إغلاق الامتحان (${when}).` : 'المدرس هيعلن النتيجة لاحقاً.'}
          </p>
        ) : result.score != null ? (
          <div dir="ltr" className="text-3xl font-black text-[var(--accent)]">
            {result.score} <span className="text-base text-slate-500 dark:text-slate-400">/ {result.maxScore}</span>
          </div>
        ) : null}
        {result.flagged ? <p className="text-xs text-red-600 dark:text-red-300">تم تسجيل مخالفات في محاولتك وسيراجعها المدرس.</p> : null}

        {result.review?.length ? <AnswerReview items={result.review} /> : null}

        <button type="button" onClick={onDone} className="w-full min-h-11 rounded-xl accent-btn font-black text-sm cursor-pointer">
          رجوع
        </button>
      </div>
    </div>
  );
}
