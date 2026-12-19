import { useState } from 'react';
import { Download, Trash2, Upload } from 'lucide-react';
import type { QuestionDifficulty } from '../../types/models';
import { importQuestionsBatch } from '../../lib/addonsApi';
import { downloadExamTemplateXlsx, parseExamExcel, ExamExcelError, type ParsedExamRow } from '../../lib/examExcel';
import { userMessage } from '../../lib/userMessage';
import { AddonModal, addonGhostBtn, addonInput, addonPrimaryBtn } from './AddonModal';

const TYPE_LABEL = { mcq: 'اختيار من متعدد', tf: 'صح / خطأ', short_answer: 'أكمل', essay: 'مقالي' } as const;
const DIFF: { id: QuestionDifficulty; label: string }[] = [
  { id: 'easy', label: 'سهل' },
  { id: 'medium', label: 'متوسط' },
  { id: 'hard', label: 'صعب' },
];

/** Bulk import of questions from the .xlsx template: preview, fix, then save to the bank (and optionally an exam). */
export function ExcelExamImportModal({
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
  const [rows, setRows] = useState<ParsedExamRow[] | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [fileName, setFileName] = useState('');
  const [topic, setTopic] = useState('');
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>('medium');
  const [group, setGroup] = useState('');
  const [target, setTarget] = useState<'bank' | 'bank_exam'>('bank');
  const [examTitle, setExamTitle] = useState('');
  const [duration, setDuration] = useState('60');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const bad = rows?.filter((r) => r.errors.length > 0).length ?? 0;
  const good = (rows?.length ?? 0) - bad;
  const examTooBig = target === 'bank_exam' && good > 200;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setLoading(true);
    setErr(null);
    setRows(null);
    try {
      const parsed = await parseExamExcel(file);
      setRows(parsed.rows);
      setSkipped(parsed.skippedExamples);
      setFileName(file.name);
      if (!examTitle) setExamTitle(file.name.replace(/\.xlsx$/i, ''));
    } catch (e) {
      setErr(e instanceof ExamExcelError ? e.message : userMessage(e, 'تعذر قراءة الملف'));
    } finally {
      setLoading(false);
    }
  };

  const canSave = Boolean(rows) && bad === 0 && good > 0 && topic.trim() !== '' && !examTooBig && (target === 'bank' || examTitle.trim() !== '');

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
          topic,
          group: group || null,
          type: r.type!,
          difficulty,
          prompt: r.prompt,
          options: r.type === 'mcq' ? r.options : null,
          correctAnswer: r.correctAnswer,
          acceptedAnswers: r.type === 'short_answer' ? r.acceptedAnswers : null,
          explanation: r.explanation || null,
          points: r.points,
        })),
        target === 'bank_exam'
          ? { title: examTitle, subject, group: group || null, durationMinutes: Number.isInteger(mins) && mins > 0 ? mins : null }
          : undefined
      );
      onToast(target === 'bank_exam' ? `تم استيراد ${res.questionIds.length} سؤال وإنشاء الامتحان` : `تم استيراد ${res.questionIds.length} سؤال إلى البنك`);
      onDone(Boolean(res.examId));
    } catch (e) {
      setErr(userMessage(e, 'تعذر حفظ الأسئلة'));
    } finally {
      setBusy(false);
    }
  };

  const lbl = 'text-xs font-bold text-slate-600 dark:text-slate-300';
  return (
    <AddonModal title="استيراد أسئلة من Excel" onClose={onClose} wide>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={addonGhostBtn} onClick={() => void downloadExamTemplateXlsx().catch((e) => setErr(userMessage(e, 'تعذر تنزيل القالب')))}>
          <Download className="w-4 h-4" />
          <span>تنزيل القالب (.xlsx)</span>
        </button>
        <label className={`${addonPrimaryBtn} ${loading ? 'opacity-60 pointer-events-none' : ''}`}>
          <Upload className="w-4 h-4" />
          <span>{loading ? 'جارٍ القراءة...' : rows ? 'اختيار ملف آخر' : 'اختيار ملف .xlsx'}</span>
          <input
            type="file"
            accept=".xlsx"
            className="sr-only"
            onChange={(e) => {
              void pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {err ? <p className="text-xs text-red-600 dark:text-red-400 font-bold">{err}</p> : null}

      {rows ? (
        <>
          <div className="flex flex-wrap gap-2 text-xs font-bold">
            <span className="px-3 py-1.5 rounded-full bg-slate-100 dark:bg-[var(--glass-bg)]">إجمالي: {rows.length}</span>
            <span className="px-3 py-1.5 rounded-full bg-[#10B981]/15 text-[#047857] dark:text-[#34D399]">سليم ✅ {good}</span>
            <span className={`px-3 py-1.5 rounded-full ${bad ? 'bg-red-500/15 text-red-600 dark:text-red-400' : 'bg-slate-100 dark:bg-[var(--glass-bg)]'}`}>به خطأ ❌ {bad}</span>
            {skipped ? <span className="px-3 py-1.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400">أمثلة تم تجاهلها: {skipped}</span> : null}
            <span className="text-slate-500 self-center">{fileName}</span>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-[var(--glass-border)]">
            <table className="w-full text-xs text-right">
              <thead className="bg-slate-50 dark:bg-[var(--bg-base)] text-slate-500">
                <tr>
                  <th className="p-2">صف</th>
                  <th className="p-2">الحالة</th>
                  <th className="p-2">النوع</th>
                  <th className="p-2">السؤال</th>
                  <th className="p-2">الإجابة</th>
                  <th className="p-2">درجة</th>
                  <th className="p-2" aria-label="حذف" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.rowNumber} className={`border-t border-[var(--glass-border)] align-top ${r.errors.length ? 'bg-red-500/5' : ''}`}>
                    <td className="p-2 tabular-nums">{r.rowNumber}</td>
                    <td className="p-2 min-w-40">
                      {r.errors.length ? (
                        <ul className="text-red-600 dark:text-red-400 font-bold space-y-0.5">
                          {r.errors.map((m) => (
                            <li key={m}>{m}</li>
                          ))}
                        </ul>
                      ) : (
                        <span className="text-[#047857] dark:text-[#34D399] font-bold">سليم ✅</span>
                      )}
                    </td>
                    <td className="p-2 whitespace-nowrap">{r.type ? TYPE_LABEL[r.type] : '—'}</td>
                    <td className="p-2 max-w-xs truncate" title={r.prompt}>
                      {r.prompt || '—'}
                    </td>
                    <td className="p-2 max-w-40 truncate" title={r.correctAnswer}>
                      {r.correctAnswer || '—'}
                    </td>
                    <td className="p-2 tabular-nums">{r.points}</td>
                    <td className="p-2">
                      <button
                        type="button"
                        aria-label={`حذف الصف ${r.rowNumber}`}
                        className="min-w-9 min-h-9 flex items-center justify-center rounded-lg text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer"
                        onClick={() => setRows((cur) => (cur ?? []).filter((x) => x.rowNumber !== r.rowNumber))}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {bad > 0 ? <p className="text-xs text-red-600 dark:text-red-400 font-bold">صحّح الملف وأعد رفعه، أو احذف الصفوف التي بها أخطاء لتفعيل الاعتماد.</p> : null}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className={lbl}>الموضوع / الدرس *</span>
              <input className={addonInput} maxLength={80} value={topic} onChange={(e) => setTopic(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className={lbl}>الصعوبة</span>
              <select className={addonInput} value={difficulty} onChange={(e) => setDifficulty(e.target.value as QuestionDifficulty)}>
                {DIFF.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.label}
                  </option>
                ))}
              </select>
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

          <fieldset className="space-y-2">
            <legend className={lbl}>الحفظ</legend>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['bank', 'حفظ في بنك الأسئلة فقط'],
                  ['bank_exam', 'حفظ + إنشاء امتحان جاهز'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTarget(id)}
                  className={`${addonGhostBtn} ${target === id ? '!bg-[#10B981] !text-white' : ''}`}
                >
                  {label}
                </button>
              ))}
            </div>
            {target === 'bank_exam' ? (
              <div className="grid grid-cols-3 gap-2">
                <label className="col-span-2 space-y-1">
                  <span className={lbl}>عنوان الامتحان *</span>
                  <input className={addonInput} maxLength={120} value={examTitle} onChange={(e) => setExamTitle(e.target.value)} />
                </label>
                <label className="space-y-1">
                  <span className={lbl}>المدة (دقيقة)</span>
                  <input type="number" min={1} className={addonInput} value={duration} onChange={(e) => setDuration(e.target.value)} />
                </label>
              </div>
            ) : null}
            {examTooBig ? <p className="text-xs text-red-600 dark:text-red-400 font-bold">الامتحان الواحد حده الأقصى 200 سؤال.</p> : null}
          </fieldset>

          <div className="flex gap-2 justify-end">
            <button type="button" className={addonGhostBtn} onClick={onClose}>
              إلغاء
            </button>
            <button type="button" className={addonPrimaryBtn} disabled={!canSave || busy} onClick={() => void save()}>
              {busy ? 'جارٍ الحفظ...' : 'اعتماد وحفظ'}
            </button>
          </div>
        </>
      ) : null}
    </AddonModal>
  );
}
