import { useState } from 'react';
import { deleteApp, initializeApp } from 'firebase/app';
import { GoogleAuthProvider, inMemoryPersistence, initializeAuth, signInWithPopup, signOut } from 'firebase/auth';
import { AlertCircle, CheckCircle2, FileInput, Loader2, Trash2 } from 'lucide-react';
import type { QuestionDifficulty } from '../../types/models';
import { firebaseConfig } from '../../lib/firebase';
import { importQuestionsBatch } from '../../lib/addonsApi';
import { examErrorMessage, importGoogleFormQuestionsApi, type ImportedGoogleFormQuestion } from '../../lib/examApi';
import { userMessage } from '../../lib/userMessage';
import { AddonModal, addonGhostBtn, addonInput, addonPrimaryBtn } from './AddonModal';

const TYPE_LABEL = { mcq: 'اختيار من متعدد', tf: 'صح / خطأ', short_answer: 'أكمل', essay: 'مقالي' } as const;
const DIFF: { id: QuestionDifficulty; label: string }[] = [
  { id: 'easy', label: 'سهل' },
  { id: 'medium', label: 'متوسط' },
  { id: 'hard', label: 'صعب' },
];

/**
 * Pulls questions from a Google Form via a temporary in-memory OAuth popup (`forms.body.readonly`)
 * without touching the teacher's main Firebase session, then lets the teacher review/fix and save
 * them into the Question Bank (and optionally create an online exam with Anti-Cheat enabled).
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
  const [formUrl, setFormUrl] = useState('');
  const [rows, setRows] = useState<ImportedGoogleFormQuestion[] | null>(null);
  const [skipped, setSkipped] = useState(0);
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

  const pullFromGoogle = async () => {
    if (!formUrl.trim()) {
      setErr('الصق رابط التعديل (Edit) الخاص بـ Google Form أولاً.');
      return;
    }
    setLoading(true);
    setErr(null);
    const secondaryApp = initializeApp(firebaseConfig, `gforms-import-${Date.now()}`);
    const secondaryAuth = initializeAuth(secondaryApp, { persistence: inMemoryPersistence });
    try {
      const provider = new GoogleAuthProvider();
      provider.addScope('https://www.googleapis.com/auth/forms.body.readonly');
      provider.setCustomParameters({ prompt: 'select_account' });
      const res = await signInWithPopup(secondaryAuth, provider);
      const cred = GoogleAuthProvider.credentialFromResult(res);
      const accessToken = cred?.accessToken;
      if (!accessToken) {
        throw new Error('لم يتم الحصول على إذن قراءة من Google.');
      }
      const data = await importGoogleFormQuestionsApi(formUrl.trim(), accessToken);
      setRows(data.questions);
      setSkipped(data.skipped || 0);
      if (data.title && !examTitle) setExamTitle(data.title);
      if (data.title && !topic) setTopic(data.title);
      if (data.questions.length === 0) {
        setErr('لم يتم العثور على أسئلة مدعومة في هذا النموذج.');
      }
    } catch (e) {
      const code = (e as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setErr('تم إغلاق نافذة تسجيل الدخول بحساب Google.');
      } else {
        setErr(examErrorMessage(e));
      }
    } finally {
      await signOut(secondaryAuth).catch(() => undefined);
      await deleteApp(secondaryApp).catch(() => undefined);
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
          الصق <strong>رابط التعديل (Edit)</strong> الخاص بالنموذج (الذي ينتهي بـ <code>/edit</code> وليس رابط المشاركة <code>/d/e/...</code>). يتم سحب الأسئلة إلى محرك NexoraEDU ليحصل الامتحان على <strong>مكافحة الغش (Anti-Cheat)</strong> ومؤقّت السيرفر ورصد الدرجات تلقائياً.
        </div>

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
            disabled={loading}
            onClick={() => void pullFromGoogle()}
            className={`${addonPrimaryBtn} min-h-11 shrink-0 disabled:opacity-60`}
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileInput className="w-4 h-4" />}
            <span>{loading ? 'جارٍ السحب...' : 'ربط حساب Google وسحب الأسئلة'}</span>
          </button>
        </div>

        {err ? (
          <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-[#3D161E] text-red-700 dark:text-red-200 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{err}</span>
          </div>
        ) : null}

        {rows ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs">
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

            <div className="max-h-72 overflow-y-auto space-y-2.5 pr-1">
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
