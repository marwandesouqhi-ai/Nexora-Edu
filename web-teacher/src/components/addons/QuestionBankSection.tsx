import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileInput, FileSpreadsheet, FileText, ImagePlus, Plus, Printer, Shuffle, Trash2, Pencil, X } from 'lucide-react';
import type { GeneratedExam, QuestionDifficulty, QuestionItem, QuestionType } from '../../types/models';
import {
  deleteGeneratedExam,
  deleteQuestion,
  fetchGeneratedExams,
  fetchQuestionBank,
  saveGeneratedExam,
  saveQuestion,
  uploadQuestionImage,
  removeStorageFile,
} from '../../lib/addonsApi';
import { ConfirmDialog } from '../TeacherModals';
import { compressImage } from '../../lib/imageCompressor';
import { userMessage } from '../../lib/userMessage';
import { printExam } from './examPrint';
import { ExamPublishModal } from './ExamPublishModal';
import { ExcelExamImportModal } from './ExcelExamImportModal';
import { GoogleFormImportModal } from './GoogleFormImportModal';
import { BubbleSheetExamModal } from './BubbleSheetExamModal';
import { AddonModal, addonGhostBtn, addonInput, addonPrimaryBtn } from './AddonModal';

const TYPE_LABEL: Record<QuestionType, string> = { mcq: 'اختيار من متعدد', tf: 'صح / خطأ', short_answer: 'أكمل', essay: 'مقالي' };
const DIFF_LABEL: Record<QuestionDifficulty, string> = { easy: 'سهل', medium: 'متوسط', hard: 'صعب' };
const DIFFS: QuestionDifficulty[] = ['easy', 'medium', 'hard'];

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Question bank (manual CRUD) + randomised exam builder with printable student / answer-key sheets. */
export function QuestionBankSection({
  teacherId,
  teacherName,
  subject,
  groups,
  centerName,
  centerLogo,
  canWrite,
  onToast,
}: {
  teacherId: string;
  teacherName: string;
  subject: string;
  groups: string[];
  centerName?: string | null;
  centerLogo?: string | null;
  canWrite: boolean;
  onToast: (msg: string) => void;
}) {
  const qc = useQueryClient();
  const [view, setView] = useState<'bank' | 'exams'>('bank');
  const bankQ = useQuery({ queryKey: ['qbank', teacherId], queryFn: () => fetchQuestionBank(teacherId), staleTime: 60_000 });
  const examsQ = useQuery({
    queryKey: ['qbank-exams', teacherId],
    queryFn: () => fetchGeneratedExams(teacherId),
    staleTime: 60_000,
    enabled: view === 'exams',
  });
  const bank = useMemo(() => bankQ.data ?? [], [bankQ.data]);

  const tab = (id: 'bank' | 'exams', label: string) => (
    <button
      type="button"
      onClick={() => setView(id)}
      className={`min-h-11 px-4 rounded-xl text-sm font-bold cursor-pointer ${
        view === id ? 'accent-btn' : 'bg-[var(--glass-bg-soft)] text-slate-700 dark:text-slate-200'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex gap-2 flex-wrap">
        {tab('bank', `بنك الأسئلة (${bank.length})`)}
        {tab('exams', 'توليد الامتحانات')}
      </div>
      {bankQ.isError ? <p className="text-xs text-red-600 font-bold">تعذر تحميل بنك الأسئلة</p> : null}
      {view === 'bank' ? (
        <BankView
          bank={bank}
          loading={bankQ.isLoading}
          teacherId={teacherId}
          subject={subject}
          groups={groups}
          canWrite={canWrite}
          onChanged={() => qc.invalidateQueries({ queryKey: ['qbank', teacherId] })}
          onExamsChanged={() => {
            void qc.invalidateQueries({ queryKey: ['qbank-exams', teacherId] });
            setView('exams');
          }}
          onToast={onToast}
        />
      ) : (
        <ExamsView
          bank={bank}
          exams={examsQ.data ?? []}
          teacherId={teacherId}
          teacherName={teacherName}
          subject={subject}
          groups={groups}
          centerName={centerName}
          centerLogo={centerLogo}
          canWrite={canWrite}
          onChanged={() => qc.invalidateQueries({ queryKey: ['qbank-exams', teacherId] })}
          onToast={onToast}
        />
      )}
    </div>
  );
}

// ---------------- bank ----------------

function BankView({
  bank,
  loading,
  teacherId,
  subject,
  groups,
  canWrite,
  onChanged,
  onExamsChanged,
  onToast,
}: {
  bank: QuestionItem[];
  loading: boolean;
  teacherId: string;
  subject: string;
  groups: string[];
  canWrite: boolean;
  onChanged: () => void;
  onExamsChanged: () => void;
  onToast: (m: string) => void;
}) {
  const [importOpen, setImportOpen] = useState(false);
  const [gformsOpen, setGformsOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [topic, setTopic] = useState('الكل');
  const [type, setType] = useState<'all' | QuestionType>('all');
  const [diff, setDiff] = useState<'all' | QuestionDifficulty>('all');
  const [editing, setEditing] = useState<QuestionItem | 'new' | null>(null);
  const [toRemove, setToRemove] = useState<QuestionItem | null>(null);
  const [removing, setRemoving] = useState(false);

  const topics = useMemo(() => ['الكل', ...Array.from(new Set(bank.map((q) => q.topic))).sort()], [bank]);
  const list = bank.filter(
    (q) =>
      (topic === 'الكل' || q.topic === topic) &&
      (type === 'all' || q.type === type) &&
      (diff === 'all' || q.difficulty === diff) &&
      (!search.trim() || q.prompt.includes(search.trim()))
  );

  const remove = async (q: QuestionItem) => {
    setRemoving(true);
    try {
      await deleteQuestion(q.id, q.imagePath);
      onChanged();
    } catch (e) {
      onToast(userMessage(e, 'تعذر حذف السؤال'));
    } finally {
      setRemoving(false);
      setToRemove(null);
    }
  };

  return (
    <div className="space-y-3">
      {toRemove ? (
        <ConfirmDialog
          title="حذف السؤال"
          message={`السؤال "${toRemove.prompt.slice(0, 80)}" هيتحذف من البنك نهائيًا.`}
          confirmLabel="حذف السؤال"
          busy={removing}
          onConfirm={() => remove(toRemove)}
          onClose={() => setToRemove(null)}
        />
      ) : null}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
        <input className={addonInput} placeholder="بحث في نص السؤال" aria-label="بحث" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={addonInput} aria-label="الموضوع" value={topic} onChange={(e) => setTopic(e.target.value)}>
          {topics.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
        <select className={addonInput} aria-label="النوع" value={type} onChange={(e) => setType(e.target.value as 'all' | QuestionType)}>
          <option value="all">كل الأنواع</option>
          {(Object.keys(TYPE_LABEL) as QuestionType[]).map((t) => (
            <option key={t} value={t}>
              {TYPE_LABEL[t]}
            </option>
          ))}
        </select>
        <select className={addonInput} aria-label="الصعوبة" value={diff} onChange={(e) => setDiff(e.target.value as 'all' | QuestionDifficulty)}>
          <option value="all">كل المستويات</option>
          {DIFFS.map((d) => (
            <option key={d} value={d}>
              {DIFF_LABEL[d]}
            </option>
          ))}
        </select>
      </div>
      {canWrite ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className={addonPrimaryBtn} onClick={() => setEditing('new')}>
            <Plus className="w-4 h-4" />
            <span>إضافة سؤال يدوي</span>
          </button>
          <button type="button" className={addonGhostBtn} onClick={() => setImportOpen(true)}>
            <FileSpreadsheet className="w-4 h-4" />
            <span>استيراد من Excel (.xlsx)</span>
          </button>
          <button type="button" className={addonGhostBtn} onClick={() => setGformsOpen(true)}>
            <FileInput className="w-4 h-4" />
            <span>استيراد من Google Forms</span>
          </button>
          <button type="button" className={addonGhostBtn} onClick={() => setSheetOpen(true)}>
            <FileText className="w-4 h-4" />
            <span>امتحان PDF / صور + Bubble Sheet</span>
          </button>
        </div>
      ) : null}
      {importOpen ? (
        <ExcelExamImportModal
          teacherId={teacherId}
          subject={subject}
          groups={groups}
          onClose={() => setImportOpen(false)}
          onDone={(madeExam) => {
            setImportOpen(false);
            onChanged();
            if (madeExam) onExamsChanged();
          }}
          onToast={onToast}
        />
      ) : null}
      {gformsOpen ? (
        <GoogleFormImportModal
          teacherId={teacherId}
          subject={subject}
          groups={groups}
          onClose={() => setGformsOpen(false)}
          onDone={(madeExam) => {
            setGformsOpen(false);
            onChanged();
            if (madeExam) onExamsChanged();
          }}
          onToast={onToast}
        />
      ) : null}
      {sheetOpen ? (
        <BubbleSheetExamModal
          teacherId={teacherId}
          subject={subject}
          groups={groups}
          onClose={() => setSheetOpen(false)}
          onSaved={() => {
            setSheetOpen(false);
            onExamsChanged();
          }}
          onToast={onToast}
        />
      ) : null}
      {loading ? <p className="text-xs text-slate-500">جارٍ التحميل...</p> : null}
      {!loading && list.length === 0 ? <p className="text-xs text-slate-500">لا توجد أسئلة مطابقة. ابدأ بإضافة سؤال.</p> : null}
      <div className="space-y-2">
        {list.map((q) => (
          <div key={q.id} className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] backdrop-blur-xl p-3 space-y-1.5">
            <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
              <span className="px-2 py-0.5 rounded-full bg-[var(--accent)]/10 text-[var(--accent)]">{q.topic}</span>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[var(--glass-bg)]">{TYPE_LABEL[q.type]}</span>
              <span className="px-2 py-0.5 rounded-full bg-[var(--accent)]/10 text-[var(--accent)]">{DIFF_LABEL[q.difficulty]}</span>
              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[var(--glass-bg)]">{q.points} درجة</span>
            </div>
            <p className="text-sm text-slate-900 dark:text-white whitespace-pre-wrap">{q.prompt}</p>
            {canWrite ? (
              <div className="flex gap-2">
                <button type="button" aria-label="تعديل السؤال" className={addonGhostBtn} onClick={() => setEditing(q)}>
                  <Pencil className="w-4 h-4" />
                </button>
                <button type="button" aria-label="حذف السؤال" className={`${addonGhostBtn} text-red-600 dark:text-red-400`} onClick={() => setToRemove(q)}>
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {editing ? (
        <QuestionEditor
          initial={editing === 'new' ? null : editing}
          teacherId={teacherId}
          subject={subject}
          groups={groups}
          topics={topics.filter((t) => t !== 'الكل')}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            onChanged();
          }}
        />
      ) : null}
    </div>
  );
}

function QuestionEditor({
  initial,
  teacherId,
  subject,
  groups,
  topics,
  onClose,
  onSaved,
}: {
  initial: QuestionItem | null;
  teacherId: string;
  subject: string;
  groups: string[];
  topics: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [type, setType] = useState<QuestionType>(initial?.type ?? 'mcq');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>(initial?.difficulty ?? 'medium');
  const [topic, setTopic] = useState(initial?.topic ?? '');
  const [group, setGroup] = useState(initial?.group ?? '');
  const [prompt, setPrompt] = useState(initial?.prompt ?? '');
  const [options, setOptions] = useState<string[]>(initial?.options?.length ? initial.options : ['', '', '', '']);
  const [correct, setCorrect] = useState(initial?.correctAnswer ?? '');
  /** Which choice the teacher marked. Kept by position, so typing never marks one on its own. */
  const [correctIdx, setCorrectIdx] = useState(() =>
    initial?.type === 'mcq' ? (initial.options ?? []).findIndex((o) => o.trim() === initial.correctAnswer.trim()) : -1
  );
  const [tfAnswer, setTfAnswer] = useState(initial?.type === 'tf' ? initial.correctAnswer : 'صح');
  const [explanation, setExplanation] = useState(initial?.explanation ?? '');
  const [points, setPoints] = useState(String(initial?.points ?? 1));
  const [accepted, setAccepted] = useState((initial?.acceptedAnswers ?? []).join('\n'));
  const [imageUrl, setImageUrl] = useState<string | null>(initial?.imageUrl ?? null);
  const [imagePath, setImagePath] = useState<string | null>(initial?.imagePath ?? null);
  /** Uploaded in this editing session: removed from Storage again if the teacher cancels or swaps it. */
  const [freshPaths, setFreshPaths] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setErr(null);
    try {
      const r = await compressImage(file, 'examQuestion');
      const up = await uploadQuestionImage(teacherId, r.blob);
      if (imagePath && freshPaths.includes(imagePath)) void removeStorageFile(imagePath);
      setFreshPaths((p) => [...p, up.path]);
      setImageUrl(up.url);
      setImagePath(up.path);
    } catch (e) {
      setErr(userMessage(e, 'تعذر رفع الصورة'));
    } finally {
      setUploading(false);
    }
  };

  const removeImage = () => {
    if (imagePath && freshPaths.includes(imagePath)) void removeStorageFile(imagePath);
    setImageUrl(null);
    setImagePath(null);
  };

  const cancel = () => {
    // pictures uploaded but never saved would otherwise stay in Storage
    freshPaths.filter((p) => p !== initial?.imagePath).forEach((p) => void removeStorageFile(p));
    onClose();
  };

  const submit = async () => {
    const opts = options.map((o) => o.trim()).filter(Boolean);
    const pts = Number(points);
    let answer = type === 'tf' ? tfAnswer : type === 'mcq' ? (options[correctIdx] ?? '').trim() : correct.trim();
    if (!topic.trim()) return setErr('اكتب موضوع السؤال');
    if (!prompt.trim()) return setErr('اكتب نص السؤال');
    if (!(pts > 0 && pts <= 1000)) return setErr('الدرجة غير صحيحة');
    if (type === 'mcq') {
      if (opts.length < 2) return setErr('اكتب اختيارين على الأقل');
      if (!answer) return setErr('حدد الإجابة الصحيحة: اضغط الدائرة اللي جنب الاختيار الصحيح');
      if (new Set(opts).size !== opts.length) return setErr('فيه اختيارين متكررين. خلي كل اختيار مختلف');
    }
    if (type === 'essay' && !answer) answer = '';
    if (type === 'short_answer' && !answer) return setErr('اكتب الإجابة الصحيحة');
    const alternatives = accepted
      .split(/[\n|،,]/)
      .map((a) => a.trim())
      .filter(Boolean);
    if (alternatives.length > 20) return setErr('الحد الأقصى 20 إجابة بديلة');
    setBusy(true);
    setErr(null);
    try {
      await saveQuestion(teacherId, {
        acceptedAnswers: type === 'short_answer' ? alternatives : null,
        imageUrl,
        imagePath,
        id: initial?.id,
        createdAt: initial?.createdAt,
        subject,
        topic,
        group: group || null,
        type,
        difficulty,
        prompt,
        options: type === 'mcq' ? opts : null,
        correctAnswer: answer,
        explanation,
        points: pts,
      });
      // clean up pictures that are no longer referenced (replaced, removed, or uploaded then swapped)
      const stale = new Set(freshPaths.filter((p) => p !== imagePath));
      if (initial?.imagePath && initial.imagePath !== imagePath) stale.add(initial.imagePath);
      stale.forEach((p) => void removeStorageFile(p));
      onSaved();
    } catch (e) {
      setErr(userMessage(e, 'تعذر حفظ السؤال'));
    } finally {
      setBusy(false);
    }
  };

  const lbl = 'text-xs font-bold text-slate-600 dark:text-slate-300';
  return (
    <AddonModal title={initial ? 'تعديل سؤال' : 'إضافة سؤال'} onClose={cancel}>
      <div className="grid grid-cols-2 gap-2">
        <label className="space-y-1">
          <span className={lbl}>النوع</span>
          <select className={addonInput} value={type} onChange={(e) => setType(e.target.value as QuestionType)}>
            {(Object.keys(TYPE_LABEL) as QuestionType[]).map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className={lbl}>الصعوبة</span>
          <select className={addonInput} value={difficulty} onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}>
            {DIFFS.map((d) => (
              <option key={d} value={d}>
                {DIFF_LABEL[d]}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className={lbl}>الموضوع / الدرس</span>
          <input className={addonInput} list="qb-topics" maxLength={80} value={topic} onChange={(e) => setTopic(e.target.value)} />
          <datalist id="qb-topics">
            {topics.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <label className="space-y-1">
          <span className={lbl}>المجموعة (اختياري)</span>
          <select className={addonInput} value={group} onChange={(e) => setGroup(e.target.value)}>
            <option value="">كل المجموعات</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        </label>
      </div>
      <label className="block space-y-1">
        <span className={lbl}>نص السؤال</span>
        <textarea className={`${addonInput} min-h-24`} maxLength={2000} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
      </label>

      <div className="space-y-2">
        <span className={lbl}>صورة للسؤال (اختياري)</span>
        {imageUrl ? (
          <div className="relative inline-block">
            <img src={imageUrl} alt="صورة السؤال" className="max-h-40 rounded-xl border border-[var(--glass-border)] object-contain bg-white" />
            <button
              type="button"
              aria-label="إزالة الصورة"
              onClick={removeImage}
              className="absolute -top-2 -start-2 w-8 h-8 rounded-full bg-red-600 text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : null}
        <label className={`${addonGhostBtn} inline-flex ${uploading ? 'opacity-60 pointer-events-none' : ''}`}>
          <ImagePlus className="w-4 h-4" />
          <span>{uploading ? 'جارٍ الرفع...' : imageUrl ? 'تغيير الصورة' : 'رفع صورة'}</span>
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              void pickImage(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>

      {type === 'mcq' ? (
        <fieldset className="space-y-2">
          <legend className={lbl}>الاختيارات (حدد الصحيح)</legend>
          {options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input
                type="radio"
                name="qb-correct"
                aria-label={`الاختيار ${i + 1} هو الصحيح`}
                className="w-5 h-5 accent-[#10B981] cursor-pointer"
                checked={correctIdx === i}
                onChange={() => setCorrectIdx(i)}
              />
              <input
                className={addonInput}
                maxLength={300}
                value={o}
                placeholder={`الاختيار ${i + 1}`}
                onChange={(e) => {
                  const next = [...options];
                  next[i] = e.target.value;
                  setOptions(next);
                }}
              />
            </div>
          ))}
          {options.length < 6 ? (
            <button type="button" className={addonGhostBtn} onClick={() => setOptions([...options, ''])}>
              + اختيار
            </button>
          ) : null}
        </fieldset>
      ) : null}
      {type === 'tf' ? (
        <div className="flex gap-2">
          {['صح', 'خطأ'].map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setTfAnswer(v)}
              className={`${addonGhostBtn} flex-1 ${tfAnswer === v ? '!bg-[var(--accent)] !text-white' : ''}`}
            >
              {v}
            </button>
          ))}
        </div>
      ) : null}
      {type === 'short_answer' ? (
        <div className="space-y-2">
          <label className="block space-y-1">
            <span className={lbl}>الإجابة الصحيحة</span>
            <input className={addonInput} maxLength={200} value={correct} onChange={(e) => setCorrect(e.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className={lbl}>إجابات بديلة مقبولة (سطر لكل إجابة، أو افصل بـ , أو |)</span>
            <textarea className={`${addonInput} min-h-16`} maxLength={4000} value={accepted} onChange={(e) => setAccepted(e.target.value)} />
          </label>
          <p className="text-[11px] text-slate-500">
            التصحيح يتجاهل التشكيل والهمزات (أ إ آ = ا) والتاء المربوطة (ة = ه) والألف المقصورة (ى = ي) وحالة الحروف الإنجليزية.
          </p>
        </div>
      ) : null}
      {type === 'essay' ? (
        <label className="block space-y-1">
          <span className={lbl}>الإجابة النموذجية</span>
          <textarea className={`${addonInput} min-h-20`} maxLength={2000} value={correct} onChange={(e) => setCorrect(e.target.value)} />
        </label>
      ) : null}

      <div className="grid grid-cols-3 gap-2">
        <label className="space-y-1">
          <span className={lbl}>الدرجة</span>
          <input type="number" min={0.5} step={0.5} className={addonInput} value={points} onChange={(e) => setPoints(e.target.value)} />
        </label>
        <label className="col-span-2 space-y-1">
          <span className={lbl}>شرح الإجابة (اختياري)</span>
          <input className={addonInput} maxLength={2000} value={explanation} onChange={(e) => setExplanation(e.target.value)} />
        </label>
      </div>
      {err ? <p className="text-xs text-red-600 dark:text-red-400 font-bold">{err}</p> : null}
      <div className="flex gap-2 justify-end">
        <button type="button" className={addonGhostBtn} onClick={cancel}>
          إلغاء
        </button>
        <button type="button" className={addonPrimaryBtn} disabled={busy || uploading} onClick={() => void submit()}>
          {busy ? 'جارٍ الحفظ...' : 'حفظ السؤال'}
        </button>
      </div>
    </AddonModal>
  );
}

// ---------------- exams ----------------

function ExamsView({
  bank,
  exams,
  teacherId,
  teacherName,
  subject,
  groups,
  centerName,
  centerLogo,
  canWrite,
  onChanged,
  onToast,
}: {
  bank: QuestionItem[];
  exams: GeneratedExam[];
  teacherId: string;
  teacherName: string;
  subject: string;
  groups: string[];
  centerName?: string | null;
  centerLogo?: string | null;
  canWrite: boolean;
  onChanged: () => void;
  onToast: (m: string) => void;
}) {
  const [title, setTitle] = useState('');
  const [group, setGroup] = useState('');
  const [topic, setTopic] = useState('الكل');
  const [counts, setCounts] = useState<Record<QuestionDifficulty, number>>({ easy: 3, medium: 4, hard: 3 });
  const [duration, setDuration] = useState('60');
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState<GeneratedExam | null>(null);
  const [toRemove, setToRemove] = useState<GeneratedExam | null>(null);
  const [removing, setRemoving] = useState(false);

  const topics = useMemo(() => ['الكل', ...Array.from(new Set(bank.map((q) => q.topic))).sort()], [bank]);
  const pool = useMemo(
    () => bank.filter((q) => (topic === 'الكل' || q.topic === topic) && (!group || !q.group || q.group === group)),
    [bank, topic, group]
  );
  const available = (d: QuestionDifficulty) => pool.filter((q) => q.difficulty === d).length;

  const [formError, setFormError] = useState('');
  const [offer, setOffer] = useState<Record<QuestionDifficulty, number> | null>(null);
  const changeCounts = (next: Record<QuestionDifficulty, number>) => {
    setCounts(next);
    setOffer(null);
    setFormError('');
  };
  const wanted = (c: Record<QuestionDifficulty, number>) => DIFFS.reduce((n, d) => n + Math.max(0, Math.floor(c[d] || 0)), 0);

  const generate = async (counts: Record<QuestionDifficulty, number>) => {
    setOffer(null);
    setFormError('');
    if (!title.trim()) return setFormError('اكتب عنوان الامتحان.');
    if (DIFFS.some((d) => (counts[d] || 0) > available(d))) {
      const fits = Object.fromEntries(DIFFS.map((d) => [d, Math.min(Math.max(0, Math.floor(counts[d] || 0)), available(d))])) as Record<QuestionDifficulty, number>;
      if (!wanted(fits)) return setFormError('مفيش أسئلة متاحة بالاختيارات دي. غيّر المجموعة أو الموضوع، أو أضف أسئلة للبنك.');
      setFormError(`طلبت ${wanted(counts)} سؤال، والمتاح ${wanted(fits)} (${DIFFS.map((d) => `${DIFF_LABEL[d]} ${fits[d]}`).join('، ')}).`);
      setOffer(fits);
      return;
    }
    const picked: QuestionItem[] = [];
    for (const d of DIFFS) {
      const want = Math.max(0, Math.floor(counts[d] || 0));
      picked.push(...shuffle(pool.filter((q) => q.difficulty === d)).slice(0, want));
    }
    if (picked.length === 0) return setFormError('حدد عدد الأسئلة.');
    if (picked.length > 200) return setFormError('الحد الأقصى 200 سؤال. قلّل العدد.');
    const mins = Number(duration);
    setBusy(true);
    try {
      await saveGeneratedExam(teacherId, {
        title,
        subject,
        group: group || null,
        questionIds: shuffle(picked).map((q) => q.id),
        totalPoints: picked.reduce((s, q) => s + q.points, 0),
        durationMinutes: Number.isInteger(mins) && mins > 0 ? mins : null,
      });
      setTitle('');
      onChanged();
      onToast('تم توليد الامتحان وحفظه');
    } catch (e) {
      onToast(userMessage(e, 'تعذر حفظ الامتحان'));
    } finally {
      setBusy(false);
    }
  };

  const print = (exam: GeneratedExam, withAnswers: boolean) => {
    const byId = new Map(bank.map((q) => [q.id, q]));
    const questions = exam.questionIds.map((id) => byId.get(id)).filter((q): q is QuestionItem => Boolean(q));
    if (questions.length === 0) return onToast('أسئلة هذا الامتحان محذوفة من البنك');
    printExam({ exam, questions, withAnswers, teacherName, centerName, centerLogo });
  };

  const remove = async (e: GeneratedExam) => {
    setRemoving(true);
    try {
      await deleteGeneratedExam(e.id, e.sheetFiles);
      onChanged();
    } catch (er) {
      onToast(userMessage(er, 'تعذر الحذف'));
    } finally {
      setRemoving(false);
      setToRemove(null);
    }
  };

  return (
    <div className="space-y-4">
      {toRemove ? (
        <ConfirmDialog
          title="حذف الامتحان"
          message={`الامتحان "${toRemove.title}" هيتحذف نهائيًا.`}
          confirmLabel="حذف الامتحان"
          busy={removing}
          onConfirm={() => remove(toRemove)}
          onClose={() => setToRemove(null)}
        />
      ) : null}
      {publishing ? (
        <ExamPublishModal exam={publishing} groups={groups} teacherId={teacherId} canWrite={canWrite} onChanged={onChanged} onClose={() => setPublishing(null)} onToast={onToast} />
      ) : null}
      {canWrite ? (
        <div className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] backdrop-blur-xl p-4 space-y-3">
          <div className="font-black text-sm">مولّد امتحان ذكي</div>
          <label className="block space-y-1">
            <span className="text-[11px] font-bold text-slate-500">عنوان الامتحان</span>
            <input className={addonInput} value={title} maxLength={120} onChange={(e) => { setTitle(e.target.value); setFormError(''); }} />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <select className={addonInput} aria-label="المجموعة" value={group} onChange={(e) => setGroup(e.target.value)}>
              <option value="">كل المجموعات</option>
              {groups.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
            <select className={addonInput} aria-label="الموضوع" value={topic} onChange={(e) => setTopic(e.target.value)}>
              {topics.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </div>
          <div className="text-[11px] font-bold">عدد الأسئلة: {wanted(counts)}</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {DIFFS.map((d) => (
              <label key={d} className="space-y-1">
                <span className="text-[11px] font-bold text-slate-500">
                  {DIFF_LABEL[d]} (متاح {available(d)})
                </span>
                <input
                  type="number"
                  min={0}
                  className={addonInput}
                  value={counts[d]}
                  onChange={(e) => changeCounts({ ...counts, [d]: Number(e.target.value) })}
                />
              </label>
            ))}
            <label className="space-y-1">
              <span className="text-[11px] font-bold text-slate-500">المدة (دقيقة)</span>
              <input type="number" min={1} className={addonInput} value={duration} onChange={(e) => setDuration(e.target.value)} />
            </label>
          </div>
          {formError ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{formError}</p> : null}
          {offer ? (
            <button type="button" className={addonGhostBtn} disabled={busy} onClick={() => { setCounts(offer); void generate(offer); }}>
              <span>ولّد بـ {wanted(offer)} سؤال</span>
            </button>
          ) : null}
          <button type="button" className={addonPrimaryBtn} disabled={busy} onClick={() => void generate(counts)}>
            <Shuffle className="w-4 h-4" />
            <span>{busy ? 'جارٍ التوليد...' : 'توليد امتحان'}</span>
          </button>
        </div>
      ) : null}

      <div className="space-y-2">
        {exams.length === 0 ? <p className="text-xs text-slate-500">لا توجد امتحانات محفوظة بعد.</p> : null}
        {exams.map((e) => (
          <div key={e.id} className="rounded-2xl border border-[var(--glass-border)] bg-[var(--glass-bg)] backdrop-blur-xl p-3 flex items-center justify-between gap-2 flex-wrap">
            <div>
              <div className="font-bold text-sm">{e.title}</div>
              <div className="text-[11px] text-slate-500">
                {e.mode === 'sheet' ? `PDF/صور · ${e.sheetItems?.length ?? 0}` : e.questionIds.length} سؤال · {e.totalPoints} درجة{e.durationMinutes ? ` · ${e.durationMinutes} دقيقة` : ''}
                {e.group ? ` · ${e.group}` : ''}
              </div>
            </div>
            <div className="flex gap-2 flex-wrap">
              {canWrite || e.published ? (
                <button type="button" className={`${addonGhostBtn} ${e.published ? '!bg-[var(--accent)]/15 !text-[var(--accent)] dark:!text-[#34D399]' : ''}`} onClick={() => setPublishing(e)}>
                  <span>{e.published ? 'منشور · المحاولات' : 'نشر أونلاين'}</span>
                </button>
              ) : null}
              {e.mode === 'sheet' ? null : (
                <>
                  <button type="button" className={addonGhostBtn} onClick={() => print(e, false)}>
                    <Printer className="w-4 h-4" />
                    <span>نسخة الطالب</span>
                  </button>
                  <button type="button" className={addonGhostBtn} onClick={() => print(e, true)}>
                    <Printer className="w-4 h-4" />
                    <span>نموذج الإجابة</span>
                  </button>
                </>
              )}
              {canWrite ? (
                <button type="button" aria-label="حذف الامتحان" className={`${addonGhostBtn} text-red-600 dark:text-red-400`} onClick={() => setToRemove(e)}>
                  <Trash2 className="w-4 h-4" />
                </button>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
