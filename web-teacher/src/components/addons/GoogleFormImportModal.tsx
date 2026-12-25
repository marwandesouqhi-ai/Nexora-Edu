import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, FileInput, Loader2, Trash2 } from 'lucide-react';
import type { QuestionDifficulty } from '../../types/models';
import { GooglePickerError, googleFormIdFromLink, pickGoogleForm, prepareGooglePicker, requestGoogleGrant, type GoogleGrant } from '../../lib/googlePicker';
import { importQuestionsBatch } from '../../lib/addonsApi';
import {
  examErrorMessage,
  importGoogleFormQuestionsApi,
  type ImportedGoogleFormQuestion,
} from '../../lib/examApi';
import { userMessage } from '../../lib/userMessage';
import { AddonModal, addonGhostBtn, addonInput, addonPrimaryBtn } from './AddonModal';

const TYPE_LABEL = { mcq: 'اختيار من متعدد', tf: 'صح / خطأ', short_answer: 'أكمل', essay: 'مقالي' } as const;
const DIFF: { id: QuestionDifficulty; label: string }[] = [
  { id: 'easy', label: 'سهل' },
  { id: 'medium', label: 'متوسط' },
  { id: 'hard', label: 'صعب' },
];

/**
 * The teacher picks a form in Google's own picker (from the list, or by its edit link), reviews and fixes the answer keys,
 * and imports straight into the Question Bank / Exam engine. The site can read only the picked form.
 */
export function GoogleFormImportModal({
  teacherId,
  subject,
  groups,
  onClose,
  onDone,
  onToast,
}: {
  teacherId: string;
  subject: string;
  groups: string[];
  onClose: () => void;
  onDone: (madeExam: boolean) => void;
  onToast: (msg: string) => void;
}) {
  const [grant, setGrant] = useState<GoogleGrant | null>(null);
  const [showManualUrl, setShowManualUrl] = useState(false);
  const [formUrl, setFormUrl] = useState('');
  const [rows, setRows] = useState<ImportedGoogleFormQuestion[] | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [notices, setNotices] = useState<string[]>([]);
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>('medium');
  const [group, setGroup] = useState('');
  const [target, setTarget] = useState<'bank' | 'bank_exam'>('bank_exam');
  const [examTitle, setExamTitle] = useState('');
  const [duration, setDuration] = useState('60');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const rowHasError = (r: ImportedGoogleFormQuestion) => {
    if (r.type === 'mcq') return !r.correctAnswer || !(r.options ?? []).includes(r.correctAnswer);
    if (r.type === 'tf') return r.correctAnswer !== 'صح' && r.correctAnswer !== 'خطأ';
    if (r.type === 'short_answer') return !r.correctAnswer.trim();
    return false;
  };

  const badCount = rows?.filter(rowHasError).length ?? 0;
  const goodCount = (rows?.length ?? 0) - badCount;
  const examTooBig = target === 'bank_exam' && goodCount > 200;

  useEffect(() => {
    prepareGooglePicker().catch(() => undefined); // a failure is explained on the click
  }, []);

  /** Permission (once, while this dialog is open), then the picker, then the questions of the picked form. */
  const chooseForm = async ({ link, chooseAccount = false }: { link?: string; chooseAccount?: boolean } = {}) => {
    setErr(null);
    setLoading(true);
    try {
      const fileId = link === undefined ? undefined : googleFormIdFromLink(link);
      let g = chooseAccount || !grant || grant.expiresAt < Date.now() + 60_000 ? null : grant;
      if (!g) {
        g = await requestGoogleGrant();
        if (!g) return;
        setGrant(g);
      }
      const picked = await pickGoogleForm(g.token, fileId);
      if (!picked) return;
      const data = await importGoogleFormQuestionsApi(picked, g.token);
      if (data.questions.length === 0) {
        setErr('لم يتم العثور على أسئلة مدعومة في هذا النموذج.');
        return;
      }
      setRows(data.questions);
      setSkipped(data.skipped || 0);
      setNotices(data.notices ?? []);
      if (data.title) {
        setExamTitle(data.title);
        setTopic(data.title);
      }
    } catch (e) {
      if ((e as { code?: string })?.code === 'functions/unauthenticated') setGrant(null);
      setErr(e instanceof GooglePickerError ? e.message : examErrorMessage(e));
    } finally {
      setLoading(false);
    }
  };

  const updateRow = (index: number, patch: Partial<ImportedGoogleFormQuestion>) => {
    setRows((prev) => (prev ? prev.map((r, i) => (i === index ? { ...r, ...patch } : r)) : prev));
  };

  const removeRow = (index: number) => {
    setRows((prev) => (prev ? prev.filter((_, i) => i !== index) : prev));
  };

  const canSave =
    Boolean(rows) &&
    badCount === 0 &&
    goodCount > 0 &&
    topic.trim() !== '' &&
    !examTooBig &&
    (target === 'bank' || examTitle.trim() !== '');

  const save = async () => {
    if (!rows || !canSave) return;
    const mins = Number(duration);
    setBusy(true);
    setErr(null);
    try {
      const res = await importQuestionsBatch(
        teacherId,
        rows.map((r) => ({
          subject,
          topic: topic.trim(),
          group: group || null,
          type: r.type,
          difficulty,
          prompt: r.prompt,
          options: r.type === 'mcq' ? r.options : null,
          correctAnswer: r.correctAnswer,
          acceptedAnswers: r.type === 'short_answer' ? r.acceptedAnswers : null,
          explanation: r.explanation || null,
          points: Math.max(1, Number(r.points) || 1),
        })),
        target === 'bank_exam'
          ? { title: examTitle.trim(), subject, group: group || null, durationMinutes: Number.isInteger(mins) && mins > 0 ? mins : null }
          : undefined
      );
      onToast(
        target === 'bank_exam'
          ? `تم استيراد ${res.questionIds.length} سؤال من Google Forms وإنشاء الامتحان`
          : `تم استيراد ${res.questionIds.length} سؤال إلى بنك الأسئلة`
      );
      onDone(Boolean(res.examId));
    } catch (e) {
      setErr(userMessage(e, 'تعذر حفظ الأسئلة.'));
    } finally {
      setBusy(false);
    }
  };

  const lbl = 'text-xs font-bold text-slate-600 dark:text-slate-300';

  return (
    <AddonModal title="استيراد أسئلة من Google Forms" onClose={onClose} wide>
      <div className="space-y-4">
        <div className="p-3.5 rounded-xl bg-sky-50 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-800/50 text-xs text-sky-900 dark:text-sky-200 leading-relaxed">
          اختار نموذج من حسابك على Google، وراجع أسئلته، واحفظها في بنك الأسئلة أو اعمل منها امتحان. الموقع بيقرأ النموذج اللي تختاره بس، ومش بيشوف باقي ملفاتك.
        </div>

        {/* Step 1: One-click Google account picker */}
        {!rows ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void chooseForm()}
                className="min-h-11 px-4 rounded-xl bg-white dark:bg-[#1B253A] border border-slate-300 dark:border-[#334155] text-slate-800 dark:text-white font-bold text-sm inline-flex items-center justify-center gap-2.5 hover:bg-slate-50 dark:hover:bg-[#24324B] transition cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                    <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                  </svg>
                )}
                <span>اختيار نموذج من Google</span>
              </button>

              {grant ? (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void chooseForm({ chooseAccount: true })}
                  className="text-xs font-bold text-slate-500 hover:text-[var(--accent)] cursor-pointer px-2 py-1 disabled:opacity-60"
                >
                  النموذج مش ظاهر؟ غيّر حساب Google
                </button>
              ) : null}

              <button
                type="button"
                onClick={() => setShowManualUrl((v) => !v)}
                className="text-xs font-bold text-[var(--accent)] hover:underline cursor-pointer ms-auto"
              >
                {showManualUrl ? 'إخفاء إدخال الرابط' : 'أو الصق رابط نموذج يدوياً'}
              </button>
            </div>

            {showManualUrl ? (
              <div className="space-y-1.5 pt-1">
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  dir="ltr"
                  value={formUrl}
                  onChange={(e) => {
                    setFormUrl(e.target.value);
                    setErr(null);
                  }}
                  placeholder="https://docs.google.com/forms/d/1AbC.../edit"
                  aria-label="رابط التعديل الخاص بـ Google Form"
                  className={`${addonInput} flex-1 text-left`}
                />
                <button
                  type="button"
                  disabled={loading || !formUrl.trim()}
                  onClick={() => void chooseForm({ link: formUrl })}
                  className={`${addonPrimaryBtn} min-h-11 shrink-0 disabled:opacity-60`}
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileInput className="w-4 h-4" />}
                  <span>فتح النموذج</span>
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">هتظهرلك نافذة Google وفيها النموذج ده. اضغط عليه عشان تأكد الاختيار.</p>
              </div>
            ) : null}

          </div>
        ) : null}

        {err ? (
          <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{err}</span>
          </div>
        ) : null}

        {/* Step 2: Review & import questions */}
        {rows ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => {
                  setRows(null);
                  setSkipped(0);
                  setNotices([]);
                  setErr(null);
                }}
                className="text-xs font-bold text-[var(--accent)] hover:underline cursor-pointer me-2"
              >
                ← اختيار نموذج آخر
              </button>
              <span className="px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 font-bold inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> {goodCount} جاهز
              </span>
              {badCount > 0 ? (
                <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 font-bold">
                  {badCount} يحتاج تحديد الإجابة الصحيحة
                </span>
              ) : null}
              {skipped > 0 ? (
                <span className="px-2.5 py-1 rounded-full bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  تم تخطي {skipped} عنصر غير مدعوم
                </span>
              ) : null}
            </div>

            {notices.length > 0 ? (
              <ul className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                {notices.map((n) => (
                  <li key={n} className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{n}</span>
                  </li>
                ))}
              </ul>
            ) : null}

            <div className="max-h-72 overflow-y-auto space-y-2.5 pe-1">
              {rows.map((r, i) => {
                const invalid = rowHasError(r);
                return (
                  <div
                    key={`${i}-${r.prompt.slice(0, 12)}`}
                    className={`p-3 rounded-xl border text-xs space-y-2 ${
                      invalid
                        ? 'border-amber-400 bg-amber-50/60 dark:bg-amber-950/20'
                        : 'border-[var(--glass-border)] bg-[var(--glass-bg-soft)]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <span className="inline-block px-2 py-0.5 rounded-full bg-[var(--accent)]/15 text-[var(--accent)] font-bold text-[10px] me-1.5">
                          {TYPE_LABEL[r.type]}
                        </span>
                        <span className="font-bold">{i + 1}. {r.prompt}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => removeRow(i)}
                        aria-label="حذف السؤال"
                        className="min-w-9 min-h-9 flex items-center justify-center rounded-lg text-red-500 hover:bg-red-500/10 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {(r.warnings ?? []).map((n) => (
                      <p key={n} className="flex items-start gap-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" />
                        <span>{n}</span>
                      </p>
                    ))}

                    <div className="flex flex-wrap items-center gap-2">
                      {r.type === 'mcq' ? (
                        <select
                          value={r.correctAnswer}
                          onChange={(e) => updateRow(i, { correctAnswer: e.target.value })}
                          className={`${addonInput} flex-1 min-w-44 py-1.5 text-xs`}
                          aria-label={`الإجابة الصحيحة للسؤال ${i + 1}`}
                        >
                          <option value="">-- اختر الإجابة الصحيحة --</option>
                          {(r.options ?? []).map((opt) => (
                            <option key={opt} value={opt}>{opt}</option>
                          ))}
                        </select>
                      ) : r.type === 'tf' ? (
                        <select
                          value={r.correctAnswer}
                          onChange={(e) => updateRow(i, { correctAnswer: e.target.value })}
                          className={`${addonInput} w-36 py-1.5 text-xs`}
                          aria-label={`الإجابة الصحيحة للسؤال ${i + 1}`}
                        >
                          <option value="">-- اختر --</option>
                          <option value="صح">صح</option>
                          <option value="خطأ">خطأ</option>
                        </select>
                      ) : r.type === 'short_answer' ? (
                        <input
                          value={r.correctAnswer}
                          onChange={(e) => updateRow(i, { correctAnswer: e.target.value })}
                          placeholder="الإجابة النموذجية"
                          className={`${addonInput} flex-1 min-w-44 py-1.5 text-xs`}
                        />
                      ) : (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">سؤال مقالي (تصحيح يدوي)</span>
                      )}

                      <label className="inline-flex items-center gap-1 text-[11px]">
                        <span>الدرجة:</span>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={r.points}
                          onChange={(e) => updateRow(i, { points: Math.max(1, Number(e.target.value) || 1) })}
                          className={`${addonInput} w-16 py-1 text-xs`}
                        />
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-[var(--glass-border)]">
              <label className="space-y-1">
                <span className={lbl}>الموضوع / الدرس *</span>
                <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="مثال: مراجعة الفصل الأول" className={addonInput} />
              </label>
              <label className="space-y-1">
                <span className={lbl}>مستوى الصعوبة</span>
                <select value={difficulty} onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)} className={addonInput}>
                  {DIFF.map((d) => (
                    <option key={d.id} value={d.id}>{d.label}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className={lbl}>المجموعة (اختياري)</span>
                <select value={group} onChange={(e) => setGroup(e.target.value)} className={addonInput}>
                  <option value="">كل المجموعات</option>
                  {groups.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="space-y-1">
                <span className={lbl}>ماذا تريد أن تفعل؟</span>
                <select value={target} onChange={(e) => setTarget(e.target.value as 'bank' | 'bank_exam')} className={addonInput}>
                  <option value="bank_exam">حفظ + إنشاء امتحان جاهز</option>
                  <option value="bank">حفظ في بنك الأسئلة فقط</option>
                </select>
              </label>
              {target === 'bank_exam' ? (
                <>
                  <label className="space-y-1">
                    <span className={lbl}>عنوان الامتحان *</span>
                    <input value={examTitle} onChange={(e) => setExamTitle(e.target.value)} placeholder="عنوان الامتحان" className={addonInput} />
                  </label>
                  <label className="space-y-1">
                    <span className={lbl}>المدة (بالدقائق)</span>
                    <input type="number" min={5} value={duration} onChange={(e) => setDuration(e.target.value)} className={addonInput} />
                  </label>
                </>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button type="button" className={addonGhostBtn} onClick={onClose}>إلغاء</button>
              <button type="button" disabled={!canSave || busy} onClick={() => void save()} className={`${addonPrimaryBtn} min-h-11 disabled:opacity-50`}>
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null}
                <span>{target === 'bank_exam' ? `حفظ ${goodCount} سؤال وإنشاء الامتحان` : `حفظ ${goodCount} سؤال في البنك`}</span>
              </button>
            </div>
          </>
        ) : null}
      </div>
    </AddonModal>
  );
}
