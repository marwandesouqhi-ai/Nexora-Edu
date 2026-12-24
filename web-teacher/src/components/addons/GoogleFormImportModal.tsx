import { useEffect, useState } from 'react';
import { deleteApp, initializeApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  inMemoryPersistence,
  initializeAuth,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { AlertCircle, CheckCircle2, FileInput, FileText, Loader2, Search, Trash2 } from 'lucide-react';
import type { QuestionDifficulty } from '../../types/models';
import { auth, firebaseConfig } from '../../lib/firebase';
import { importQuestionsBatch } from '../../lib/addonsApi';
import {
  examErrorMessage,
  importGoogleFormQuestionsApi,
  listGoogleFormsApi,
  type GoogleFormSummary,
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

const formatDateAr = (iso: string | null) => {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleDateString('ar-EG-u-nu-latn', { dateStyle: 'medium' });
  } catch {
    return '';
  }
};

interface CachedGFormsSession {
  token: string;
  email: string | null;
  expiresAt: number;
  forms: GoogleFormSummary[] | null;
}

const GFORMS_CACHE_TTL_MS = 50 * 60 * 1000;
const memorySessionCache = new Map<string, CachedGFormsSession>();

const cacheKey = (teacherId: string) => `nexora_gforms_cache_${teacherId}`;

function readCachedSession(teacherId: string): CachedGFormsSession | null {
  const key = cacheKey(teacherId);
  const now = Date.now();
  try {
    const raw = window.sessionStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as CachedGFormsSession;
      if (parsed && typeof parsed.token === 'string' && typeof parsed.expiresAt === 'number') {
        if (parsed.expiresAt > now + 60_000) {
          memorySessionCache.set(key, parsed);
          return parsed;
        }
      }
      window.sessionStorage.removeItem(key);
    }
  } catch {
    // sessionStorage unavailable; fall back to in-memory cache
  }
  const mem = memorySessionCache.get(key);
  if (mem && mem.expiresAt > now + 60_000) {
    return mem;
  }
  if (mem) {
    memorySessionCache.delete(key);
  }
  return null;
}

function writeCachedSession(teacherId: string, entry: CachedGFormsSession): void {
  const key = cacheKey(teacherId);
  memorySessionCache.set(key, entry);
  try {
    window.sessionStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // ignore storage quota/privacy errors; in-memory cache still works
  }
}

function clearCachedSession(teacherId: string): void {
  const key = cacheKey(teacherId);
  memorySessionCache.delete(key);
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    // ignore storage errors
  }
}

/**
 * Lets teachers connect their Google account once (cached for ~50 minutes per teacher session),
 * pick any of their recent Google Forms from a searchable list (or paste a link manually),
 * review/fix any missing answer keys, and import straight into the Question Bank / Exam engine.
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
  const [initialCache] = useState<CachedGFormsSession | null>(() => readCachedSession(teacherId));
  const [accessToken, setAccessToken] = useState<string | null>(initialCache?.token ?? null);
  const [connectedEmail, setConnectedEmail] = useState<string | null>(initialCache?.email ?? null);
  const [formsList, setFormsList] = useState<GoogleFormSummary[] | null>(initialCache?.forms ?? null);
  const [formSearch, setFormSearch] = useState('');
  const [showManualUrl, setShowManualUrl] = useState(false);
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
  const [loadingFormId, setLoadingFormId] = useState<string | null>(null);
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

  const acquireGoogleToken = async (
    forceSwitch = false
  ): Promise<{ token: string; email: string | null }> => {
    const secondaryApp = initializeApp(firebaseConfig, `gforms-import-${Date.now()}`);
    const secondaryAuth = initializeAuth(secondaryApp, {
      persistence: inMemoryPersistence,
      popupRedirectResolver: browserPopupRedirectResolver,
    });
    try {
      const provider = new GoogleAuthProvider();
      provider.addScope('https://www.googleapis.com/auth/drive.metadata.readonly');
      provider.addScope('https://www.googleapis.com/auth/forms.body.readonly');
      if (forceSwitch) {
        provider.setCustomParameters({ prompt: 'select_account' });
      } else if (auth.currentUser?.email) {
        provider.setCustomParameters({ login_hint: auth.currentUser.email });
      }
      const res = await signInWithPopup(secondaryAuth, provider);
      const cred = GoogleAuthProvider.credentialFromResult(res);
      if (!cred?.accessToken) {
        throw new Error('لم يتم الحصول على إذن قراءة من Google.');
      }
      return { token: cred.accessToken, email: res.user?.email ?? null };
    } finally {
      void signOut(secondaryAuth)
        .catch(() => undefined)
        .finally(() => {
          window.setTimeout(() => {
            void deleteApp(secondaryApp).catch(() => undefined);
          }, 1000);
        });
    }
  };

  const connectAndListForms = async (forceSwitch = false, retried = false): Promise<void> => {
    setLoading(true);
    setErr(null);
    try {
      let token = forceSwitch ? null : accessToken;
      let email = forceSwitch ? null : connectedEmail;
      if (forceSwitch) {
        clearCachedSession(teacherId);
        setAccessToken(null);
        setConnectedEmail(null);
        setFormsList(null);
      }
      if (!token) {
        const fresh = await acquireGoogleToken(forceSwitch);
        token = fresh.token;
        email = fresh.email;
        setAccessToken(token);
        setConnectedEmail(email);
      }
      let res: { forms: GoogleFormSummary[] };
      try {
        res = await listGoogleFormsApi(token);
      } catch (apiErr) {
        const apiCode = (apiErr as { code?: string })?.code || '';
        if (apiCode === 'functions/unauthenticated' && !retried && !forceSwitch) {
          clearCachedSession(teacherId);
          setAccessToken(null);
          setConnectedEmail(null);
          setFormsList(null);
          const fresh = await acquireGoogleToken(false);
          token = fresh.token;
          email = fresh.email;
          setAccessToken(token);
          setConnectedEmail(email);
          res = await listGoogleFormsApi(token);
        } else {
          throw apiErr;
        }
      }
      setFormsList(res.forms);
      writeCachedSession(teacherId, {
        token,
        email,
        expiresAt: Date.now() + GFORMS_CACHE_TTL_MS,
        forms: res.forms,
      });
      if (res.forms.length === 0) {
        setErr('لا توجد نماذج Google Forms في هذا الحساب. يمكنك لصق رابط نموذج يدوياً أو اختيار حساب Google آخر.');
      }
    } catch (e) {
      const code = (e as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setErr('تم إغلاق نافذة تسجيل الدخول بحساب Google.');
      } else if (code === 'auth/popup-blocked') {
        setErr('المتصفح منع فتح نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة (Pop-ups) لهذا الموقع ثم أعد المحاولة.');
      } else if (code === 'auth/unauthorized-domain') {
        setErr('هذا النطاق غير مضاف في قائمة Authorized Domains داخل Firebase Authentication.');
      } else {
        if (code === 'functions/unauthenticated') {
          clearCachedSession(teacherId);
          setAccessToken(null);
          setConnectedEmail(null);
          setFormsList(null);
        }
        setErr(examErrorMessage(e));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCache?.token && initialCache.forms === null) {
      void connectAndListForms(false, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const importByIdOrUrl = async (targetUrlOrId: string, existingToken?: string | null) => {
    if (!targetUrlOrId.trim()) {
      setErr('الصق رابط التعديل (Edit) الخاص بـ Google Form أولاً.');
      return;
    }
    setLoadingFormId(targetUrlOrId);
    setErr(null);
    try {
      let token = existingToken ?? accessToken;
      let email = connectedEmail;
      if (!token) {
        const fresh = await acquireGoogleToken(false);
        token = fresh.token;
        email = fresh.email;
        setAccessToken(token);
        setConnectedEmail(email);
        writeCachedSession(teacherId, {
          token,
          email,
          expiresAt: Date.now() + GFORMS_CACHE_TTL_MS,
          forms: formsList,
        });
      }
      const data = await importGoogleFormQuestionsApi(targetUrlOrId.trim(), token);
      setRows(data.questions);
      setSkipped(data.skipped || 0);
      if (data.title) {
        setExamTitle(data.title);
        setTopic(data.title);
      }
      if (data.questions.length === 0) {
        setErr('لم يتم العثور على أسئلة مدعومة في هذا النموذج.');
      }
    } catch (e) {
      const code = (e as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setErr('تم إغلاق نافذة تسجيل الدخول بحساب Google.');
      } else if (code === 'auth/popup-blocked') {
        setErr('المتصفح منع فتح نافذة تسجيل الدخول. اسمح بالنوافذ المنبثقة (Pop-ups) لهذا الموقع ثم أعد المحاولة.');
      } else if (code === 'auth/unauthorized-domain') {
        setErr('هذا النطاق غير مضاف في قائمة Authorized Domains داخل Firebase Authentication.');
      } else {
        if (code === 'functions/unauthenticated') {
          clearCachedSession(teacherId);
          setAccessToken(null);
          setConnectedEmail(null);
          setFormsList(null);
        }
        setErr(examErrorMessage(e));
      }
    } finally {
      setLoadingFormId(null);
    }
  };

  const filteredForms = (formsList ?? []).filter(
    (f) => !formSearch.trim() || f.name.toLowerCase().includes(formSearch.trim().toLowerCase())
  );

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
          اختر امتحانك مباشرة من حساب Google بضغطة واحدة ليُضاف إلى محرك Nexora EDU بمزايا <strong>مكافحة الغش (Anti-Cheat)</strong> ومؤقّت السيرفر ورصد الدرجات تلقائياً.
        </div>

        {/* Step 1: One-click Google account picker */}
        {!rows ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void connectAndListForms()}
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
                <span>{formsList ? 'تحديث نماذجي من Google' : 'عرض نماذجي بحساب Google'}</span>
              </button>

              {connectedEmail ? (
                <span
                  dir="ltr"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>متصل: {connectedEmail}</span>
                </span>
              ) : null}

              {formsList || connectedEmail ? (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void connectAndListForms(true)}
                  className="text-xs font-bold text-slate-500 hover:text-[var(--accent)] cursor-pointer px-2 py-1 disabled:opacity-60"
                >
                  تغيير الحساب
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
              <div className="flex flex-col sm:flex-row gap-2 pt-1">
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
                  disabled={Boolean(loadingFormId)}
                  onClick={() => void importByIdOrUrl(formUrl)}
                  className={`${addonPrimaryBtn} min-h-11 shrink-0 disabled:opacity-60`}
                >
                  {loadingFormId ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileInput className="w-4 h-4" />}
                  <span>سحب الأسئلة</span>
                </button>
              </div>
            ) : null}

            {formsList && formsList.length > 0 ? (
              <div className="space-y-2 pt-1">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    value={formSearch}
                    onChange={(e) => setFormSearch(e.target.value)}
                    placeholder="ابحث باسم النموذج..."
                    aria-label="بحث في نماذج Google Forms"
                    className={`${addonInput} ps-9`}
                  />
                </div>
                <div className="max-h-64 overflow-y-auto divide-y divide-[var(--glass-border)] rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)]">
                  {filteredForms.map((f) => {
                    const busyThis = loadingFormId === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        disabled={Boolean(loadingFormId)}
                        onClick={() => void importByIdOrUrl(f.id, accessToken)}
                        className="w-full px-3.5 py-3 flex items-center justify-between gap-3 text-start hover:bg-[var(--accent)]/10 transition cursor-pointer disabled:opacity-50"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" />
                          <div className="min-w-0">
                            <div className="font-bold text-xs sm:text-sm truncate">{f.name}</div>
                            {f.modifiedTime ? (
                              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                آخر تعديل: {formatDateAr(f.modifiedTime)}
                              </div>
                            ) : null}
                          </div>
                        </div>
                        <span className="text-xs font-bold text-[var(--accent)] shrink-0 inline-flex items-center gap-1">
                          {busyThis ? <Loader2 className="w-4 h-4 animate-spin" /> : 'استيراد'}
                        </span>
                      </button>
                    );
                  })}
                  {filteredForms.length === 0 ? (
                    <div className="p-4 text-center text-xs text-slate-500">لا توجد نماذج مطابقة للبحث.</div>
                  ) : null}
                </div>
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
