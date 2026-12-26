import { useEffect, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { WALLETS, fetchPaymentSettings, savePaymentSettings, type PaymentSettings, type WalletProvider } from '../lib/directPaymentsApi';
import { userMessage } from '../lib/userMessage';

const input = 'glass-input w-full rounded-xl px-3 py-2.5 text-sm';
const EMPTY: PaymentSettings = { instapay: '', wallets: [], monthlyPrice: 0, reviewWindowHours: 48 };

const latin = (v: string) => v.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim();
const isPhone = (v: string) => /^01[0125]\d{8}$/.test(latin(v));

/** The first thing to fix, in words. The server checks the same again. */
function problem(s: PaymentSettings): string | null {
  const insta = latin(s.instapay ?? '');
  if (insta && !isPhone(insta) && !/^[a-z0-9][a-z0-9._-]{1,48}@instapay$/i.test(insta)) return 'عنوان InstaPay غير صحيح. اكتبه بالشكل name@instapay أو رقم موبايل يبدأ بـ 01';
  if (s.wallets.some((w) => !isPhone(w.number))) return 'رقم المحفظة لازم يكون 11 رقم ويبدأ بـ 01';
  if (s.wallets.some((w) => w.holder.trim().length < 3)) return 'اكتب اسم صاحب كل محفظة';
  if (!insta && !s.wallets.length) return 'أضف طريقة استلام واحدة على الأقل';
  if (!(s.monthlyPrice > 0)) return 'اكتب سعر الاشتراك الشهري';
  if (!Number.isInteger(s.reviewWindowHours) || s.reviewWindowHours < 12 || s.reviewWindowHours > 72) return 'مدة المراجعة من 12 إلى 72 ساعة';
  return null;
}

/** Where students send the money. Only the teacher edits it. */
export function PaymentMethodsSection({ teacherId, readOnly, onToast }: { teacherId: string; readOnly: boolean; onToast: (m: string) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['ws-pay-settings', teacherId], queryFn: () => fetchPaymentSettings(teacherId), staleTime: 10 * 60 * 1000 });
  const [form, setForm] = useState<PaymentSettings>(EMPTY);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.data) setForm({ instapay: q.data.instapay ?? '', wallets: q.data.wallets, monthlyPrice: q.data.monthlyPrice, reviewWindowHours: q.data.reviewWindowHours });
  }, [q.data]);

  const setWallet = (i: number, patch: Partial<PaymentSettings['wallets'][number]>) =>
    setForm((f) => ({ ...f, wallets: f.wallets.map((w, j) => (j === i ? { ...w, ...patch } : w)) }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const wrong = problem(form);
    setError(wrong ?? '');
    if (wrong) return;
    setBusy(true);
    try {
      await savePaymentSettings(form);
      await qc.invalidateQueries({ queryKey: ['ws-pay-settings', teacherId] });
      onToast('تم حفظ طرق استلام الدفع');
    } catch (err) {
      setError(userMessage(err, 'تعذر الحفظ. حاول مرة أخرى.'));
    } finally {
      setBusy(false);
    }
  };

  if (q.isLoading) return <div className="h-48 rounded-3xl glass-card animate-pulse" aria-busy="true" />;
  if (q.isError) return <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-300">تعذر تحميل طرق الدفع. حدّث الصفحة.</p>;
  return (
    <form onSubmit={(e) => void save(e)} noValidate className="glass-card rounded-3xl p-5 sm:p-6 space-y-5 max-w-2xl">
      <div>
        <h2 className="text-lg font-black">طرق استلام الدفع</h2>
        <p className="text-xs text-[var(--text-muted)] leading-relaxed mt-1">
          الطالب بيحوّل لك مباشرة وبيبعت صورة الإيصال من حسابه. الفلوس ما بتعدّيش على المنصة. لازم طريقة واحدة على الأقل علشان الطلاب يقدروا يدفعوا.
        </p>
      </div>
      <fieldset disabled={readOnly || busy} className="space-y-5">
        <label className="block text-xs font-bold space-y-1.5">
          <span>عنوان InstaPay أو رقم الموبايل المسجل عليه</span>
          <input dir="ltr" className={input} value={form.instapay ?? ''} maxLength={60} placeholder="name@instapay" onChange={(e) => setForm({ ...form, instapay: e.target.value })} />
        </label>

        <div className="space-y-3">
          <div className="text-xs font-bold">المحافظ الإلكترونية (بحد أقصى 3)</div>
          {form.wallets.map((w, i) => (
            <div key={i} className="grid grid-cols-1 sm:grid-cols-[9rem_1fr_1fr_auto] gap-2">
              <select aria-label={`نوع المحفظة ${i + 1}`} className={input} value={w.provider} onChange={(e) => setWallet(i, { provider: e.target.value as WalletProvider })}>
                {Object.entries(WALLETS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
              <input aria-label={`رقم المحفظة ${i + 1}`} dir="ltr" inputMode="tel" className={input} value={w.number} maxLength={14} placeholder="01xxxxxxxxx" onChange={(e) => setWallet(i, { number: e.target.value })} />
              <input aria-label={`اسم صاحب المحفظة ${i + 1}`} className={input} value={w.holder} maxLength={80} placeholder="اسم صاحب المحفظة" onChange={(e) => setWallet(i, { holder: e.target.value })} />
              <button type="button" aria-label={`حذف المحفظة ${i + 1}`} onClick={() => setForm({ ...form, wallets: form.wallets.filter((_, j) => j !== i) })} className="min-h-11 min-w-11 flex items-center justify-center rounded-xl text-red-600 dark:text-red-300 hover:bg-red-500/10 cursor-pointer">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
          {form.wallets.length < 3 ? (
            <button type="button" onClick={() => setForm({ ...form, wallets: [...form.wallets, { provider: 'VODAFONE_CASH', number: '', holder: '' }] })} className="glass-pill-btn rounded-xl px-4 py-2.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer">
              <Plus className="w-4 h-4" /> إضافة محفظة
            </button>
          ) : null}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="block text-xs font-bold space-y-1.5">
            <span>سعر الاشتراك الشهري (ج.م)</span>
            <input type="number" min={1} step="any" className={input} value={form.monthlyPrice || ''} onChange={(e) => setForm({ ...form, monthlyPrice: Number(e.target.value) })} />
            <span className="block font-normal text-[11px] text-[var(--text-muted)]">السعر المعتاد للطالب الجديد. اللي له سعر خاص في ملفه بيدفع سعره هو.</span>
          </label>
          <label className="block text-xs font-bold space-y-1.5">
            <span>مدة مراجعة الإيصال (ساعة)</span>
            <input type="number" min={12} max={72} className={input} value={form.reviewWindowHours || ''} onChange={(e) => setForm({ ...form, reviewWindowHours: Number(e.target.value) })} />
            <span className="block font-normal text-[11px] text-[var(--text-muted)]">الطالب بيدخل حصصه خلالها. لو ما راجعتش قبل ما تخلص، الإيصال بيتأكد تلقائيًا وتقدر ترفضه بعدها.</span>
          </label>
        </div>
      </fieldset>
      {error ? <p role="alert" className="text-xs font-bold text-red-600 dark:text-red-300">{error}</p> : null}
      {readOnly ? null : (
        <button type="submit" disabled={busy} className="accent-btn rounded-xl px-6 py-3 text-sm font-bold flex items-center gap-2 disabled:opacity-60 cursor-pointer">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : null} حفظ
        </button>
      )}
    </form>
  );
}
