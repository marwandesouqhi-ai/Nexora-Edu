import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Camera, CheckCircle2, Copy, Loader2, X } from 'lucide-react';
import { DialogGuard } from '../components/DialogGuard';
import { METHOD, fetchTeacherMethods, sendReceipt, type CodeLogin, type PayMethod, type TeacherMethods } from '../lib/directPayApi';
import { prepareReceipt } from '../lib/receiptImage';

export interface PayTarget {
  teacherId: string;
  studentId: string;
  title: string;
  groups: string;
  monthKey: string;
  monthLabel: string;
  amount: number;
  currency: string;
  /** Set when the page was opened with the code, not with an account. */
  login?: CodeLogin;
}

const input = 'glass-input w-full min-h-11 rounded-xl px-3 text-sm';
const muted = 'text-xs text-slate-500 dark:text-slate-400';
const localNow = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
/** Our own Arabic messages reach the student; anything else becomes one general line. */
const message = (e: unknown) => {
  const m = e instanceof Error ? e.message : '';
  return /[\u0600-\u06FF]/.test(m) ? m : 'تعذر إرسال الإيصال. راجع الإنترنت وجرّب تاني.';
};

/** Transfer to the teacher, then send the picture of the receipt. */
export function PayTeacherDialog({ target, onClose, onSent }: { target: PayTarget; onClose: () => void; onSent: (access: boolean) => void }) {
  const [info, setInfo] = useState<TeacherMethods | null | undefined>(undefined);
  const [loadError, setLoadError] = useState(false);
  const [method, setMethod] = useState<PayMethod | ''>('');
  const [amount, setAmount] = useState(String(target.amount));
  const [reference, setReference] = useState('');
  const [when, setWhen] = useState(localNow);
  const [image, setImage] = useState<{ blob: Blob; url: string } | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState('');
  const [sent, setSent] = useState<{ access: boolean } | null>(null);
  const picker = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetchTeacherMethods(target.teacherId, target.login)
      .then((v) => {
        setInfo(v);
        if (v?.methods.length === 1) setMethod(v.methods[0].method);
      })
      .catch(() => setLoadError(true));
  }, [target.teacherId, target.login]);
  useEffect(() => () => { if (image) URL.revokeObjectURL(image.url); }, [image]);

  const pick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // the same picture can be chosen again
    if (!file) return;
    setError('');
    setPreparing(true);
    try {
      const blob = await prepareReceipt(file);
      setImage({ blob, url: URL.createObjectURL(blob) });
    } catch (err) {
      setImage(null);
      setError(message(err));
    } finally {
      setPreparing(false);
    }
  };

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
    } catch {
      setError('تعذر النسخ. انسخ الرقم بنفسك.');
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!method) return setError('اختر طريقة الدفع اللي حوّلت بيها');
    if (Number(amount) !== target.amount) return setError(`المبلغ المطلوب ${target.amount} ${target.currency} بالكامل. لو حوّلت مبلغ مختلف كلّم المدرس`);
    if (reference.replace(/[^\p{L}\p{N}]/gu, '').length < 4) return setError('اكتب رقم العملية كما هو في رسالة التحويل');
    const at = new Date(when).getTime();
    if (!at || at > Date.now() + 600_000) return setError('راجع تاريخ ووقت التحويل');
    if (!image) return setError('ارفع صورة الإيصال');
    setBusy(true);
    try {
      const r = await sendReceipt({ teacherId: target.teacherId, studentId: target.studentId, monthKey: target.monthKey, method, amount: Number(amount), reference, transferredAt: at, image: image.blob, login: target.login });
      setSent({ access: r.access !== false });
      onSent(r.access !== false);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div dir="rtl" className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4" onClick={() => !busy && onClose()}>
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-lg max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl glass-strong p-5 space-y-4">
        <DialogGuard onClose={onClose} locked={busy} />
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-black text-base">دفع اشتراك {target.monthLabel}</h2>
            <p dir="auto" className={muted}>{target.title}{target.groups ? ` • ${target.groups}` : ''}</p>
          </div>
          <button type="button" aria-label="إغلاق" disabled={busy} onClick={onClose} className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center hover:bg-[var(--glass-bg-soft)] cursor-pointer"><X className="w-5 h-5" /></button>
        </div>

        {sent ? (
          <div role="status" className="text-center space-y-3 py-4">
            <CheckCircle2 className="w-12 h-12 mx-auto text-emerald-600" />
            <p className="font-black">إيصالك وصل للمدرس</p>
            <p className={muted}>{sent.access ? 'تقدر تدخل حصصك من دلوقتي لحد ما المدرس يراجع الإيصال.' : 'المدرس هيراجع الإيصال، والدخول هيتفتح بعد ما يقبله.'}</p>
            <button type="button" onClick={onClose} className="accent-btn min-h-11 px-6 rounded-xl text-sm font-bold cursor-pointer">تمام</button>
          </div>
        ) : loadError ? (
          <p role="alert" className="text-sm font-bold text-red-600 dark:text-red-400">تعذر تحميل طرق الدفع. اقفل وجرّب تاني.</p>
        ) : info === undefined ? (
          <div className="h-32 rounded-2xl bg-[var(--glass-bg-soft)] animate-pulse" aria-busy="true" />
        ) : info === null ? (
          <p className="text-sm">المدرس لسه ما أضافش طرق استلام الدفع. كلّمه واسأله تدفع إزاي.</p>
        ) : (
          <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
            <ol className="list-decimal list-inside space-y-1 text-xs leading-relaxed">
              <li>حوّل <b className="tabular-nums">{target.amount} {target.currency}</b> لأي طريقة من دول.</li>
              <li>خد لقطة شاشة لرسالة نجاح التحويل.</li>
              <li>ارجع هنا، اكتب رقم العملية وارفع الصورة.</li>
            </ol>
            <fieldset className="space-y-2">
              <legend className="text-xs font-bold mb-2">حوّلت بأي طريقة؟</legend>
              {info.methods.map((m) => (
                <div key={`${m.method}-${m.value}`} className={`rounded-2xl border p-3 flex items-center gap-3 ${method === m.method ? 'border-[var(--accent)]' : 'border-[var(--glass-border)]'}`}>
                  <label className="flex-1 min-w-0 flex items-center gap-3 cursor-pointer text-sm">
                    <input type="radio" name="method" checked={method === m.method} onChange={() => setMethod(m.method)} />
                    <span className="min-w-0">
                      <b className="block">{METHOD[m.method]}</b>
                      <bdi className="block break-all select-all">{m.value}</bdi>
                      {m.holder ? <span className={muted}>باسم {m.holder}</span> : null}
                    </span>
                  </label>
                  <button type="button" onClick={() => void copy(m.value)} aria-label={`نسخ ${METHOD[m.method]} ${m.value}`} className="min-h-11 px-3 rounded-xl bg-[var(--glass-bg-soft)] text-xs font-bold flex items-center gap-1.5 cursor-pointer">
                    <Copy className="w-4 h-4" /> {copied === m.value ? 'اتنسخ' : 'نسخ'}
                  </button>
                </div>
              ))}
            </fieldset>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="text-xs font-bold space-y-1.5"><span>المبلغ اللي حوّلته ({target.currency})</span><input type="number" inputMode="decimal" className={input} value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
              <label className="text-xs font-bold space-y-1.5"><span>رقم العملية</span><input dir="ltr" className={input} value={reference} maxLength={60} autoComplete="off" onChange={(e) => setReference(e.target.value)} /></label>
            </div>
            <label className="block text-xs font-bold space-y-1.5"><span>تاريخ ووقت التحويل</span><input type="datetime-local" className={input} value={when} onChange={(e) => setWhen(e.target.value)} /></label>

            <div className="space-y-2">
              <div className="text-xs font-bold">صورة الإيصال</div>
              <input ref={picker} type="file" aria-label="صورة الإيصال" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" className="sr-only" onChange={(e) => void pick(e)} />
              {image ? <img src={image.url} alt="معاينة الإيصال" className="max-h-64 mx-auto rounded-2xl border border-[var(--glass-border)]" /> : null}
              <button type="button" disabled={preparing || busy} onClick={() => picker.current?.click()} className="w-full min-h-12 rounded-2xl border-2 border-dashed border-[var(--glass-border)] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer">
                {preparing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
                {preparing ? 'جارٍ تجهيز الصورة...' : image ? 'اختيار صورة تانية' : 'اختيار صورة'}
              </button>
              <p className={muted}>صور بس (JPG أو PNG أو WebP أو HEIC)، لحد 10 ميجا.</p>
            </div>

            {error ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-400">{error}</p> : null}
            <button type="submit" disabled={busy || preparing} className="accent-btn w-full min-h-12 rounded-2xl text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} {busy ? 'جارٍ الإرسال...' : 'إرسال الإيصال للمراجعة'}
            </button>
            <p className={muted}>المدرس بيراجع خلال {info.reviewWindowHours} ساعة. الصورة بيشوفها المدرس والمساعد المسؤول عن المدفوعات بس.</p>
          </form>
        )}
      </div>
    </div>
  );
}
