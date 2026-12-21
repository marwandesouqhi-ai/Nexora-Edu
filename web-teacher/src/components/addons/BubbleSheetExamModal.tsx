import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, FileText, ImagePlus, Trash2 } from 'lucide-react';
import type { SheetFile, SheetItem } from '../../types/models';
import { newExamId, removeStorageFile, saveGeneratedExam, uploadExamSheetFile } from '../../lib/addonsApi';
import { compressImage } from '../../lib/imageCompressor';
import { validateSafePdf } from '../../lib/fileSecurity';
import { userMessage } from '../../lib/userMessage';
import { AddonModal, addonGhostBtn, addonInput, addonPrimaryBtn } from './AddonModal';

const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];
const MAX_PDF = 15 * 1024 * 1024;
const MAX_PAGES = 20;
const MAX_ITEMS = 200;

interface Page {
  key: string;
  blob: Blob;
  name: string;
  preview: string;
}

interface Row {
  type: 'mcq' | 'tf';
  correct: string;
  points: string;
}

const newRows = (n: number, prev: Row[], pts: string): Row[] =>
  Array.from({ length: n }, (_, i) => prev[i] ?? { type: 'mcq' as const, correct: '', points: pts });

/** Teacher side of the PDF / page-images exam: upload the paper, then click the answer key on a bubble grid. */
export function BubbleSheetExamModal({
  teacherId,
  subject,
  groups,
  onClose,
  onSaved,
  onToast,
}: {
  teacherId: string;
  subject: string;
  groups: string[];
  onClose: () => void;
  onSaved: () => void;
  onToast: (msg: string) => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);
  const [title, setTitle] = useState('');
  const [group, setGroup] = useState('');
  const [duration, setDuration] = useState('60');
  const [source, setSource] = useState<'images' | 'pdf'>('images');
  const [pdf, setPdf] = useState<File | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [count, setCount] = useState('20');
  const [optionCount, setOptionCount] = useState(4);
  const [defaultPts, setDefaultPts] = useState('1');
  const [rows, setRows] = useState<Row[]>(() => newRows(20, [], '1'));
  const [working, setWorking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const pagesRef = useRef<Page[]>([]);
  pagesRef.current = pages;
  useEffect(() => () => pagesRef.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const addImages = async (files: FileList | null) => {
    if (!files?.length) return;
    setWorking(true);
    setErr(null);
    try {
      const out: Page[] = [];
      for (const f of Array.from(files)) {
        if (pages.length + out.length >= MAX_PAGES) throw new Error(`الحد الأقصى ${MAX_PAGES} صفحة`);
        const r = await compressImage(f, 'examQuestion');
        out.push({ key: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, blob: r.blob, name: f.name, preview: URL.createObjectURL(r.blob) });
      }
      setPages((cur) => [...cur, ...out]);
    } catch (e) {
      setErr(userMessage(e, 'تعذر معالجة الصور'));
    } finally {
      setWorking(false);
    }
  };

  const move = (i: number, d: -1 | 1) =>
    setPages((cur) => {
      const j = i + d;
      if (j < 0 || j >= cur.length) return cur;
      const next = [...cur];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const removePage = (i: number) =>
    setPages((cur) => {
      URL.revokeObjectURL(cur[i].preview);
      return cur.filter((_, k) => k !== i);
    });

  const pickPdf = async (f: File | undefined) => {
    if (!f) return;
    try {
      await validateSafePdf(f, MAX_PDF, f.name);
      setErr(null);
      setPdf(f);
    } catch (e) {
      setPdf(null);
      setErr(userMessage(e, 'ملف PDF غير صالح أو غير آمن.'));
    }
  };

  const hasFiles = source === 'pdf' ? pdf !== null : pages.length > 0;

  const goStep2 = () => {
    if (!title.trim()) return setErr('اكتب عنوان الامتحان');
    if (!hasFiles) return setErr(source === 'pdf' ? 'ارفع ملف PDF' : 'ارفع صور الأسئلة');
    setErr(null);
    setStep(2);
  };

  const n = Math.min(MAX_ITEMS, Math.max(1, Math.floor(Number(count) || 1)));
  const applyCount = (v: string) => {
    setCount(v);
    const k = Math.min(MAX_ITEMS, Math.max(1, Math.floor(Number(v) || 1)));
    setRows((cur) => newRows(k, cur, defaultPts));
  };
  const setRow = (i: number, patch: Partial<Row>) => setRows((cur) => cur.map((r, k) => (k === i ? { ...r, ...patch } : r)));

  const total = useMemo(() => rows.slice(0, n).reduce((s, r) => s + (Number(r.points) > 0 ? Number(r.points) : 0), 0), [rows, n]);
  const unanswered = rows.slice(0, n).filter((r) => !r.correct).length;
  const badPoints = rows.slice(0, n).some((r) => !(Number(r.points) > 0 && Number(r.points) <= 1000));

  const save = async () => {
    if (unanswered > 0) return setErr(`حدد الإجابة الصحيحة لكل الأسئلة (ناقص ${unanswered})`);
    if (badPoints) return setErr('درجة غير صحيحة في أحد الأسئلة');
    setBusy(true);
    setErr(null);
    const examId = newExamId();
    const uploaded: SheetFile[] = [];
    try {
      if (source === 'pdf' && pdf) {
        uploaded.push(await uploadExamSheetFile(teacherId, examId, pdf, pdf.name, 0));
      } else {
        for (let i = 0; i < pages.length; i++) {
          uploaded.push(await uploadExamSheetFile(teacherId, examId, pages[i].blob, pages[i].name || `page${i + 1}`, i));
        }
      }
      const letters = LETTERS.slice(0, optionCount);
      const items: SheetItem[] = rows.slice(0, n).map((r, i) => ({
        id: `s${i + 1}`,
        number: i + 1,
        type: r.type,
        options: r.type === 'mcq' ? letters : [],
        correctAnswer: r.correct,
        points: Number(r.points),
      }));
      const mins = Number(duration);
      await saveGeneratedExam(
        teacherId,
        {
          title,
          subject,
          group: group || null,
          questionIds: [],
          totalPoints: total,
          durationMinutes: Number.isInteger(mins) && mins > 0 ? mins : null,
          mode: 'sheet',
          sheetFiles: uploaded,
          sheetItems: items,
        },
        examId
      );
      onToast('تم حفظ الامتحان. افتح "نشر أونلاين" لإتاحته للطلاب');
      onSaved();
    } catch (e) {
      // do not leave orphaned files behind
      for (const f of uploaded) void removeStorageFile(f.path);
      setErr(userMessage(e, 'تعذر حفظ الامتحان'));
    } finally {
      setBusy(false);
    }
  };

  const lbl = 'text-xs font-bold text-slate-600 dark:text-slate-300';
  const letters = LETTERS.slice(0, optionCount);

  return (
    <AddonModal title={step === 1 ? 'امتحان PDF / صور — 1) الملفات' : 'امتحان PDF / صور — 2) مفتاح الإجابة'} onClose={onClose} wide>
      {step === 1 ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <label className="sm:col-span-3 space-y-1">
              <span className={lbl}>عنوان الامتحان *</span>
              <input className={addonInput} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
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
            <label className="space-y-1">
              <span className={lbl}>المدة (دقيقة)</span>
              <input type="number" min={1} className={addonInput} value={duration} onChange={(e) => setDuration(e.target.value)} />
            </label>
          </div>

          <div className="flex gap-2">
            {(
              [
                ['images', 'صور الأسئلة (موصى به)'],
                ['pdf', 'ملف PDF'],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" onClick={() => setSource(id)} className={`${addonGhostBtn} flex-1 ${source === id ? '!bg-[var(--accent)] !text-white' : ''}`}>
                {label}
              </button>
            ))}
          </div>

          {source === 'images' ? (
            <div className="space-y-2">
              <label className={`${addonGhostBtn} inline-flex ${working ? 'opacity-60 pointer-events-none' : ''}`}>
                <ImagePlus className="w-4 h-4" />
                <span>{working ? 'جارٍ الضغط...' : `إضافة صور (حتى ${MAX_PAGES})`}</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    void addImages(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              <p className="text-[11px] text-slate-500">الصور تُضغط تلقائياً. رتّبها بالأسهم بالترتيب الذي سيراه الطالب.</p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {pages.map((p, i) => (
                  <div key={p.key} className="rounded-xl border border-[var(--glass-border)] p-1.5 space-y-1">
                    <img src={p.preview} alt={`صفحة ${i + 1}`} className="w-full h-28 object-contain bg-white rounded-lg" />
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-bold">صفحة {i + 1}</span>
                      <div className="flex">
                        <button type="button" aria-label="تقديم" disabled={i === 0} onClick={() => move(i, -1)} className="min-w-9 min-h-9 flex items-center justify-center cursor-pointer disabled:opacity-30">
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button type="button" aria-label="تأخير" disabled={i === pages.length - 1} onClick={() => move(i, 1)} className="min-w-9 min-h-9 flex items-center justify-center cursor-pointer disabled:opacity-30">
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button type="button" aria-label="حذف الصفحة" onClick={() => removePage(i)} className="min-w-9 min-h-9 flex items-center justify-center text-red-600 dark:text-red-400 cursor-pointer">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <label className={`${addonGhostBtn} inline-flex`}>
                <FileText className="w-4 h-4" />
                <span>{pdf ? pdf.name : 'اختيار ملف PDF (حتى 15 ميجابايت)'}</span>
                <input type="file" accept="application/pdf" className="sr-only" onChange={(e) => { void pickPdf(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              <p className="text-[11px] text-amber-700 dark:text-amber-400 font-bold">
                تنبيه: بعض متصفحات الموبايل (iPhone / Android) تعرض الصفحة الأولى فقط من الـ PDF داخل الامتحان. إن كان طلابك على الموبايل فالأفضل رفع صور الصفحات.
              </p>
            </div>
          )}
        </>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className={lbl}>عدد الأسئلة</span>
              <input type="number" min={1} max={MAX_ITEMS} className={addonInput} value={count} onChange={(e) => applyCount(e.target.value)} />
            </label>
            <label className="space-y-1">
              <span className={lbl}>عدد الاختيارات</span>
              <select className={addonInput} value={optionCount} onChange={(e) => setOptionCount(Number(e.target.value))}>
                {[2, 3, 4, 5, 6].map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className={lbl}>درجة افتراضية للكل</span>
              <input
                type="number"
                min={0.5}
                step={0.5}
                className={addonInput}
                value={defaultPts}
                onChange={(e) => {
                  setDefaultPts(e.target.value);
                  setRows((cur) => cur.map((r) => ({ ...r, points: e.target.value })));
                }}
              />
            </label>
          </div>
          <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
            المجموع: {total} درجة · بلا إجابة: {unanswered}
          </div>
          <div className="max-h-[48vh] overflow-y-auto rounded-2xl border border-[var(--glass-border)] divide-y divide-[var(--glass-border)]">
            {rows.slice(0, n).map((r, i) => (
              <div key={i} className="flex items-center gap-2 p-2 flex-wrap">
                <span className="w-8 text-center text-sm font-black tabular-nums">{i + 1}</span>
                <button
                  type="button"
                  className="min-h-9 px-2 rounded-lg text-[11px] font-bold bg-[var(--glass-bg-soft)] cursor-pointer"
                  onClick={() => setRow(i, { type: r.type === 'mcq' ? 'tf' : 'mcq', correct: '' })}
                  aria-label={`نوع السؤال ${i + 1}`}
                >
                  {r.type === 'mcq' ? 'اختيارات' : 'صح/غلط'}
                </button>
                <div className="flex gap-1.5 flex-1 flex-wrap">
                  {(r.type === 'mcq' ? letters : ['صح', 'خطأ']).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={r.correct === v}
                      aria-label={`الإجابة الصحيحة للسؤال ${i + 1}: ${v}`}
                      onClick={() => setRow(i, { correct: v })}
                      className={`${r.type === 'mcq' ? 'w-10 h-10 rounded-full' : 'min-w-14 h-10 px-3 rounded-full'} text-sm font-black border-2 cursor-pointer ${
                        r.correct === v ? 'bg-[var(--accent)] border-[var(--accent-border)] text-white' : 'border-[var(--glass-border)] text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {v === 'خطأ' ? 'غلط' : v}
                    </button>
                  ))}
                </div>
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  aria-label={`درجة السؤال ${i + 1}`}
                  className="w-16 min-h-9 px-2 rounded-lg border border-[var(--glass-border)] bg-slate-50 dark:bg-[var(--bg-base)] text-sm text-center"
                  value={r.points}
                  onChange={(e) => setRow(i, { points: e.target.value })}
                />
              </div>
            ))}
          </div>
          <p className="text-[11px] text-slate-500">الأسئلة تُعرض للطالب بنفس الترتيب بدون خلط، حتى يطابق ترقيم الورقة.</p>
        </>
      )}

      {err ? <p className="text-xs text-red-600 dark:text-red-400 font-bold">{err}</p> : null}
      <div className="flex gap-2 justify-end">
        {step === 2 ? (
          <button type="button" className={addonGhostBtn} onClick={() => setStep(1)} disabled={busy}>
            رجوع
          </button>
        ) : (
          <button type="button" className={addonGhostBtn} onClick={onClose}>
            إلغاء
          </button>
        )}
        {step === 1 ? (
          <button type="button" className={addonPrimaryBtn} disabled={working} onClick={goStep2}>
            التالي
          </button>
        ) : (
          <button type="button" className={addonPrimaryBtn} disabled={busy} onClick={() => void save()}>
            {busy ? 'جارٍ الرفع والحفظ...' : 'حفظ الامتحان'}
          </button>
        )}
      </div>
    </AddonModal>
  );
}
