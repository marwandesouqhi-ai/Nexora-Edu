import { useEffect, useState } from 'react';
import { DialogGuard } from '../components/DialogGuard';
import { collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { CheckCircle2, Clock3, Loader2, Wallet, X } from 'lucide-react';
import { db, functions } from '../lib/firebase';
import type { PageProps } from './pageTypes';

interface WalletSummary {
  id: string;
  teacherId: string;
  grossRevenue?: number;
  totalPlatformFee?: number;
  walletBalance?: number;
  totalPaidOut?: number;
  paidStudentsCount?: number;
}

interface PayoutReq {
  id: string;
  teacherId: string;
  teacherName?: string;
  amount: number;
  grossRevenueSnapshot?: number;
  totalPlatformFeeSnapshot?: number;
  method?: string;
  destination?: string;
  status: string;
  transferRef?: string;
  note?: string;
}

export function AdminPayoutsPage({ notify, data }: PageProps) {
  const nameOf = (teacherId?: string) => {
    if (!teacherId) return '—';
    const ws = data.workspaces.find((w) => w.ownerUid === teacherId || w.createdByUid === teacherId || w.id === teacherId);
    return ws?.teacherName || teacherId;
  };
  const [wallets, setWallets] = useState<WalletSummary[]>([]);
  const [payouts, setPayouts] = useState<PayoutReq[]>([]);
  const [platformFee, setPlatformFee] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const [settleTarget, setSettleTarget] = useState<{
    payoutId?: string;
    teacherId: string;
    teacherName: string;
    amount: number;
    /** A directory request (PENDING): it has its own balance and its own function. */
    directory?: boolean;
  } | null>(null);
  const [transferRef, setTransferRef] = useState('');
  const [adminNote, setAdminNote] = useState('');

  async function loadAll() {
    setLoading(true);
    try {
      const [wSnap, pSnap, sSnap] = await Promise.all([
        getDocs(query(collection(db, 'teacher_wallets'), orderBy('walletBalance', 'desc'), limit(200))),
        getDocs(query(collection(db, 'payout_requests'), orderBy('createdAt', 'desc'), limit(50))).catch(() =>
          getDocs(query(collection(db, 'payout_requests'), limit(50)))
        ),
        getDoc(doc(db, 'platform_settings', 'marketplace')).catch(() => null),
      ]);
      setWallets(wSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WalletSummary, 'id'>) })));
      setPayouts(pSnap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<PayoutReq, 'id'>) })));
      if (sSnap) {
        const feeVal = Number(sSnap.data()?.platformFeePerStudent ?? sSnap.data()?.feeAmount ?? 0);
        setPlatformFee(Number.isFinite(feeVal) && feeVal >= 0 ? feeVal : null);
      }
    } catch {
      notify('تعذر تحميل بيانات تسويات المدرسين', 'err');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function processDirectoryPayout(payoutId: string, status: 'PAID' | 'REJECTED') {
    const fn = httpsCallable<{ payoutId: string; status: string; transferRef: string; adminNote: string }, { ok: boolean }>(functions, 'processTeacherPayout');
    await fn({ payoutId, status, transferRef, adminNote });
  }

  async function handleReject() {
    if (!settleTarget?.payoutId) return;
    setBusy(true);
    try {
      await processDirectoryPayout(settleTarget.payoutId, 'REJECTED');
      notify('تم رفض الطلب ورجع المبلغ لرصيد المدرس', 'ok');
      setSettleTarget(null);
      setTransferRef('');
      setAdminNote('');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذر رفض الطلب', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmSettle(e: React.FormEvent) {
    e.preventDefault();
    if (!settleTarget) return;
    setBusy(true);
    try {
      if (settleTarget.directory && settleTarget.payoutId) {
        await processDirectoryPayout(settleTarget.payoutId, 'PAID');
        notify(`تم تسجيل تحويل ${settleTarget.amount} ج.م`, 'ok');
        setSettleTarget(null);
        setTransferRef('');
        setAdminNote('');
        await loadAll();
        return;
      }
      const fn = httpsCallable<
        { payoutId?: string; teacherId: string; transferRef: string; adminNote: string },
        { ok: boolean; settledAmount: number }
      >(functions, 'settleTeacherPayout');
      const res = await fn({
        payoutId: settleTarget.payoutId,
        teacherId: settleTarget.teacherId,
        transferRef,
        adminNote,
      });
      notify(`تمت تسوية مبلغ ${res.data.settledAmount} ج.م بنجاح`, 'ok');
      setSettleTarget(null);
      setTransferRef('');
      setAdminNote('');
      await loadAll();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذر تنفيذ التسوية', 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6" dir="rtl">
      <div>
        <h1 className="text-xl font-black text-slate-900 dark:text-white flex items-center gap-2">
          <Wallet className="w-5 h-5 text-[#1D4ED8] dark:text-[#3B82F6]" />
          <span>تسويات المدرسين وطلبات السحب</span>
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          إجمالي مبيعات كل مدرس، عمولة المنصة (حسب الإعداد في صفحة الدليل والعمولات)، وصافي المبلغ المستحق للتحويل
        </p>
      </div>

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#1D4ED8]" />
        </div>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="font-black text-sm text-slate-800 dark:text-slate-100">طلبات التسوية الواردة</h2>
            {payouts.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-[#1F2937] p-6 text-center text-xs text-slate-500">
                لا توجد طلبات تسوية حالياً.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A]">
                <table className="w-full text-xs text-right whitespace-nowrap">
                  <thead className="bg-[#F8FAFC] dark:bg-[#0B1120] border-b border-slate-200 dark:border-[#1F2937]">
                    <tr>
                      <th className="py-3 px-4 font-bold">المدرس</th>
                      <th className="py-3 px-4 font-bold">المبيعات / العمولة</th>
                      <th className="py-3 px-4 font-bold">الصافي المطلوب</th>
                      <th className="py-3 px-4 font-bold">بيانات التحويل</th>
                      <th className="py-3 px-4 font-bold">الحالة</th>
                      <th className="py-3 px-4 font-bold">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1F2937]">
                    {payouts.map((p) => {
                      const isSettled = p.status === 'settled' || p.status === 'PAID';
                      const isRejected = p.status === 'REJECTED';
                      return (
                        <tr key={p.id}>
                          <td className="py-3 px-4 font-bold">{p.teacherName || nameOf(p.teacherId)}</td>
                          <td className="py-3 px-4 text-slate-500">
                            {Number(p.grossRevenueSnapshot || 0)} /{' '}
                            <span className="text-[#D97706] font-bold">{Number(p.totalPlatformFeeSnapshot || 0)}</span>
                          </td>
                          <td className="py-3 px-4 font-black text-[#1D4ED8] dark:text-[#60A5FA]">{p.amount} ج.م</td>
                          <td className="py-3 px-4" dir="ltr">
                            {p.method} • {p.destination}
                          </td>
                          <td className="py-3 px-4">
                            {isSettled ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2.5 py-0.5 text-[10px] font-bold">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>تمت التسوية {p.transferRef ? `(${p.transferRef})` : ''}</span>
                              </span>
                            ) : isRejected ? (
                              <span className="inline-flex items-center rounded-full bg-red-500/15 text-red-700 dark:text-red-300 px-2.5 py-0.5 text-[10px] font-bold">مرفوض</span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2.5 py-0.5 text-[10px] font-bold">
                                <Clock3 className="w-3 h-3" />
                                <span>بانتظار التحويل</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4">
                            {!isSettled && !isRejected ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setSettleTarget({
                                    payoutId: p.id,
                                    teacherId: p.teacherId,
                                    teacherName: p.teacherName || nameOf(p.teacherId),
                                    amount: p.amount,
                                    directory: p.status === 'PENDING',
                                  })
                                }
                                className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-3 py-1.5 font-bold"
                              >
                                تأكيد التحويل / تسوية
                              </button>
                            ) : (
                              <span className="text-slate-500 dark:text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="space-y-3">
            <h2 className="font-black text-sm text-slate-800 dark:text-slate-100">أرصدة محافظ المدرسين</h2>
            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0F172A]">
              <table className="w-full text-xs text-right whitespace-nowrap">
                <thead className="bg-[#F8FAFC] dark:bg-[#0B1120] border-b border-slate-200 dark:border-[#1F2937]">
                  <tr>
                    <th className="py-3 px-4 font-bold">المدرس</th>
                    <th className="py-3 px-4 font-bold">إجمالي المبيعات</th>
                    <th className="py-3 px-4 font-bold">عمولة المنصة ({platformFee ?? '…'} ج.م)</th>
                    <th className="py-3 px-4 font-bold">الرصيد المتاح</th>
                    <th className="py-3 px-4 font-bold">تم تحويله سابقاً</th>
                    <th className="py-3 px-4 font-bold">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#1F2937]">
                  {wallets.map((w) => {
                    const bal = Number(w.walletBalance || 0);
                    return (
                      <tr key={w.id}>
                        <td className="py-3 px-4 font-bold" title={w.teacherId || w.id}>{nameOf(w.teacherId || w.id)}</td>
                        <td className="py-3 px-4 font-bold">{Number(w.grossRevenue || 0)} ج.م</td>
                        <td className="py-3 px-4 font-bold text-[#D97706] dark:text-[#FBBF24]">
                          {Number(w.totalPlatformFee || 0)} ج.م
                        </td>
                        <td className="py-3 px-4 font-black text-[#1D4ED8] dark:text-[#60A5FA]">{bal} ج.م</td>
                        <td className="py-3 px-4 text-emerald-600 dark:text-emerald-400 font-bold">
                          {Number(w.totalPaidOut || 0)} ج.م
                        </td>
                        <td className="py-3 px-4">
                          {bal > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                setSettleTarget({
                                  teacherId: w.teacherId || w.id,
                                  teacherName: nameOf(w.teacherId || w.id),
                                  amount: bal,
                                })
                              }
                              className="rounded-xl border border-[#1D4ED8] text-[#1D4ED8] dark:text-[#60A5FA] px-3 py-1.5 font-bold hover:bg-[#1D4ED8]/10"
                            >
                              تسوية مباشرة
                            </button>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">مصفّر</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {wallets.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-slate-500">
                        لا توجد محافظ مدرسين نشطة بعد.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {settleTarget ? (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSettleTarget(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmSettle}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] shadow-2xl p-5 space-y-3 text-xs"
          >
            <DialogGuard onClose={() => setSettleTarget(null)} />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900 dark:text-white">تأكيد التحويل / تسوية</h3>
              <button type="button" onClick={() => setSettleTarget(null)} className="p-1 rounded-lg">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl bg-[#F8FAFC] dark:bg-[#0B1120] p-3">
              المدرس: <strong>{settleTarget.teacherName}</strong> • المبلغ:{' '}
              <strong className="text-[#1D4ED8] dark:text-[#60A5FA]">{settleTarget.amount} ج.م</strong>
            </div>
            <div>
              <label className="font-bold block mb-1">رقم مرجع التحويل (Transfer Ref) *</label>
              <input
                required
                dir="ltr"
                value={transferRef}
                onChange={(e) => setTransferRef(e.target.value)}
                placeholder="INSTA-123456"
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2"
              />
            </div>
            <div>
              <label className="font-bold block mb-1">ملاحظة إدارية (اختياري)</label>
              <input
                value={adminNote}
                onChange={(e) => setAdminNote(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSettleTarget(null)}
                className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold"
              >
                إلغاء
              </button>
              {settleTarget.directory ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReject()}
                  className="rounded-xl border border-red-300 dark:border-red-800 text-red-700 dark:text-red-300 px-4 py-2 font-bold disabled:opacity-60"
                >
                  رفض الطلب
                </button>
              ) : null}
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 font-bold disabled:opacity-60"
              >
                {busy ? 'جارٍ التأكيد...' : 'تأكيد التحويل والتسوية'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
}
