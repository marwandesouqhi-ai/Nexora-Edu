import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Loader2,
  Lock,
  Moon,
  ShieldCheck,
  Smartphone,
  Store,
  Sun,
} from 'lucide-react';
import { auth, db } from '../lib/firebase';
import {
  createEasyKashPaymentApi,
  isSafeEasyKashRedirect,
  isValidPaymentRef,
  watchPayment,
  type CreateEasyKashPaymentResult,
  type EasyKashMethod,
  type PaymentRecord,
} from '../lib/easykashApi';
import { formatCairoDateTime } from '../lib/utils';
import { useDarkMode } from '../hooks/useDarkMode';
import { StudentAuthModal } from '../marketplace/StudentAuthModal';
import { OtpInput } from '../components/payments/OtpInput';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { GATEWAY_FEE_EGP } from '../types/marketplace';

const fmt = (n: number) =>
  Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function CheckoutPage() {
  const [isDark, toggleDark] = useDarkMode();
  const params = new URLSearchParams(window.location.search);
  const teacherId = (params.get('teacherId') || '').trim();
  const groupId = (params.get('groupId') || '').trim();
  const modeParam = params.get('mode') === 'ONLINE' ? 'ONLINE' : params.get('mode') === 'OFFLINE' ? 'OFFLINE' : undefined;

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);

  const [loadingOrder, setLoadingOrder] = useState(true);
  const [orderErr, setOrderErr] = useState<string | null>(null);
  const [teacherName, setTeacherName] = useState('');
  const [groupName, setGroupName] = useState('');
  const [basePrice, setBasePrice] = useState(0);
  const [gatewayFee, setGatewayFee] = useState(GATEWAY_FEE_EGP);

  const [studentName, setStudentName] = useState('');
  const [studentEmail, setStudentEmail] = useState('');
  const [studentPhone, setStudentPhone] = useState('');
  const [walletPhone, setWalletPhone] = useState('');
  const [method, setMethod] = useState<EasyKashMethod>('card');
  const [otpPreview, setOtpPreview] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);
  const [result, setResult] = useState<CreateEasyKashPaymentResult | null>(null);
  const [livePayment, setLivePayment] = useState<PaymentRecord | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    document.title = 'إتمام الدفع الآمن | NexoraEDU';
  }, []);

  useEffect(() => {
    return onAuthStateChanged(auth, async (u) => {
      setUser(u);
      setAuthReady(true);
      if (u) {
        setStudentEmail((prev) => prev || u.email || '');
        setStudentName((prev) => prev || u.displayName || '');
        const snap = await getDoc(doc(db, 'users', u.uid)).catch(() => null);
        if (snap?.exists()) {
          const d = snap.data();
          setStudentName((prev) => prev || String(d.displayName || ''));
          setStudentEmail((prev) => prev || String(d.email || ''));
          setStudentPhone((prev) => prev || String(d.phone || ''));
        }
      }
    });
  }, []);

  // Load authoritative display preview from Firestore (server re-verifies on submit!)
  useEffect(() => {
    let alive = true;
    (async () => {
      if (!isValidPaymentRef(teacherId) || !isValidPaymentRef(groupId)) {
        setOrderErr('رابط الدفع غير مكتمل. اختر المجموعة من صفحة المدرس للمتابعة.');
        setLoadingOrder(false);
        return;
      }
      try {
        const [tSnap, oSnap, gSnap, feeSnap] = await Promise.all([
          getDoc(doc(db, 'public_teachers', teacherId)).catch(() => null), // refused while the page is hidden
          getDoc(doc(db, 'public_offerings', groupId)),
          getDoc(doc(db, 'groups', groupId)).catch(() => null),
          getDoc(doc(db, 'platform_settings', 'payments')).catch(() => null),
        ]);
        if (!alive) return;
        if (!tSnap?.exists()) {
          setOrderErr('صفحة المدرس غير متاحة حالياً.');
          setLoadingOrder(false);
          return;
        }
        setTeacherName(String(tSnap.data()?.displayName || 'المعلم'));
        if (oSnap.exists()) {
          const o = oSnap.data() || {};
          setGroupName(String(o.title || o.name || 'المجموعة'));
          let p = Number(o.price ?? o.monthlyFee ?? 0);
          if (modeParam === 'ONLINE' && Number(o.onlinePrice) > 0) p = Number(o.onlinePrice);
          else if (modeParam === 'OFFLINE' && Number(o.offlinePrice) > 0) p = Number(o.offlinePrice);
          setBasePrice(p);
        } else if (gSnap && gSnap.exists()) {
          const g = gSnap.data() || {};
          setGroupName(String(g.name || g.title || 'المجموعة'));
          setBasePrice(Number(g.price ?? g.monthlyFee ?? 0));
        } else {
          setOrderErr('المجموعة غير موجودة أو لم تعد متاحة.');
        }
        if (feeSnap && feeSnap.exists()) {
          const rawFee = Number(feeSnap.data()?.gatewayFeeEgp);
          if (Number.isFinite(rawFee) && rawFee >= 0) setGatewayFee(rawFee);
        }
      } catch {
        if (alive) setOrderErr('تعذر تحميل تفاصيل الاشتراك حالياً.');
      } finally {
        if (alive) setLoadingOrder(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [teacherId, groupId, modeParam]);

  // Listen live for webhook confirmation once a payment is created (Fawry / inline iframe)
  useEffect(() => {
    if (!result?.paymentId) return;
    return watchPayment(result.paymentId, (p) => {
      setLivePayment(p);
      if (p?.status === 'paid') {
        window.location.href = `/payment-status?ref=${encodeURIComponent(result.paymentId)}`;
      }
    });
  }, [result?.paymentId]);

  const total = Math.round((basePrice + gatewayFee) * 100) / 100;

  const handlePay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthOpen(true);
      return;
    }
    setSubmitting(true);
    setSubmitErr(null);
    try {
      const res = await createEasyKashPaymentApi({
        teacherId,
        groupId,
        paymentMethod: method,
        studentName: studentName.trim(),
        studentEmail: studentEmail.trim(),
        studentPhone: studentPhone.trim(),
        walletPhone: method === 'wallet' ? (walletPhone.trim() || studentPhone.trim()) : undefined,
        deliveryMode: modeParam,
      });
      setResult(res);
    } catch (err) {
      const msg = (err as { message?: string })?.message || 'تعذر بدء عملية الدفع. تحقق من بياناتك وحاول مرة أخرى.';
      setSubmitErr(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const copyFawryCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const safeRedirect = result?.redirectUrl && isSafeEasyKashRedirect(result.redirectUrl) ? result.redirectUrl : null;

  return (
    <div dir="rtl" className="min-h-screen bg-[var(--bg-base)] text-[var(--text-main)]">
      <EducationBackground screen="exams" />
      <header className="sticky top-0 z-20 bg-white/90 dark:bg-[#111827]/90 backdrop-blur border-b border-slate-200 dark:border-[#1F2937]">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
          <a
            href={teacherId ? `/teacher/${encodeURIComponent(teacherId)}` : '/explore'}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#1D4ED8]"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة</span>
          </a>
          <div className="flex items-center gap-2">
            <Lock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span className="text-xs font-black">دفع إلكتروني آمن</span>
          </div>
          <button
            type="button"
            onClick={toggleDark}
            aria-label={isDark ? 'الوضع الفاتح' : 'الوضع الداكن'}
            className="w-9 h-9 rounded-full border border-slate-200 dark:border-[#1F2937] flex items-center justify-center cursor-pointer"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 sm:py-8">
        {loadingOrder || !authReady ? (
          <div className="py-20 flex flex-col items-center gap-3 text-slate-500">
            <Loader2 className="w-8 h-8 animate-spin text-[#1D4ED8]" />
            <span className="text-xs font-bold">جارٍ تجهيز صفحة الدفع...</span>
          </div>
        ) : orderErr ? (
          <div className="max-w-md mx-auto p-6 rounded-3xl glass-card text-center space-y-4">
            <p className="text-sm font-bold text-red-600 dark:text-red-400">{orderErr}</p>
            <a href="/explore" className="inline-flex items-center justify-center min-h-11 px-6 rounded-2xl accent-btn text-xs font-bold">
              تصفح المدرسين
            </a>
          </div>
        ) : result ? (
          /* Step 2: Inline Fawry Code OR Secure Gateway Frame/Redirect */
          <div className="max-w-2xl mx-auto space-y-5">
            {method === 'fawry' && result.referenceCode ? (
              <section className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-6 sm:p-8 text-center space-y-5 shadow-lg">
                <div className="mx-auto w-14 h-14 rounded-2xl bg-amber-100 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 flex items-center justify-center">
                  <Store className="w-7 h-7" />
                </div>
                <div>
                  <h1 className="text-xl font-black">كود الدفع عبر فوري (Fawry)</h1>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    توجه لأقرب ماكينة فوري وادفع المبلغ التالي باستخدام الكود المرجعي:
                  </p>
                </div>

                <div className="rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-dashed border-amber-400/70 p-5 space-y-3">
                  <div dir="ltr" className="text-3xl sm:text-4xl font-black font-mono tracking-widest text-[#1D4ED8] dark:text-[#60A5FA]">
                    {result.referenceCode}
                  </div>
                  <button
                    type="button"
                    onClick={() => void copyFawryCode(result.referenceCode!)}
                    className="min-h-10 px-5 rounded-xl bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    <span>{copiedCode ? 'تم نسخ الكود' : 'نسخ الكود'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                  <span>الإجمالي: <strong className="font-black">{fmt(result.totalAmount)} ج.م</strong></span>
                  <span>ينتهي في: <strong className="font-bold">{formatCairoDateTime(new Date(result.expiresAt))}</strong></span>
                </div>

                <div className="flex items-center justify-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-300">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>بانتظار تأكيد الدفع تلقائياً... ({livePayment?.status || 'pending'})</span>
                </div>

                <a
                  href={`/payment-status?ref=${encodeURIComponent(result.paymentId)}`}
                  className="inline-flex min-h-11 px-5 rounded-2xl border border-slate-200 dark:border-[#1F2937] text-xs font-bold items-center gap-1.5"
                >
                  متابعة حالة الدفع والإيصال
                </a>
              </section>
            ) : safeRedirect ? (
              <section className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-4 sm:p-6 space-y-4 shadow-lg">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h1 className="text-base font-black">أكمل الدفع عبر بوابة EasyKash الآمنة</h1>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      لا تقوم منصة NexoraEDU بحفظ أي بيانات للبطاقة البنكية.
                    </p>
                  </div>
                  <a
                    href={safeRedirect}
                    rel="noopener noreferrer"
                    className="min-h-10 px-4 rounded-xl bg-[#1D4ED8] text-white text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>فتح في صفحة كاملة</span>
                  </a>
                </div>

                {/* Sandboxed PCI-safe iframe restricted to EasyKash origin */}
                <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-[#1F2937] bg-white">
                  <iframe
                    src={safeRedirect}
                    title="EasyKash Secure Checkout"
                    sandbox="allow-forms allow-scripts allow-same-origin allow-top-navigation-by-user-activation"
                    className="w-full h-[540px] border-0"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    رقم المرجع: <strong dir="ltr" className="font-mono">{result.paymentId}</strong>
                  </span>
                  <a
                    href={`/payment-status?ref=${encodeURIComponent(result.paymentId)}`}
                    className="font-bold text-[#1D4ED8] hover:underline"
                  >
                    تحقق من حالة العملية
                  </a>
                </div>
              </section>
            ) : (
              <section className="rounded-3xl glass-card p-6 text-center space-y-3">
                <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
                <h1 className="text-lg font-black">تم إنشاء طلب الدفع بنجاح</h1>
                <p className="text-xs text-slate-500">رقم المرجع: <span dir="ltr" className="font-mono font-bold">{result.paymentId}</span></p>
                <a
                  href={`/payment-status?ref=${encodeURIComponent(result.paymentId)}`}
                  className="inline-flex min-h-11 px-6 rounded-2xl accent-btn text-xs font-bold items-center"
                >
                  عرض حالة الطلب
                </a>
              </section>
            )}
          </div>
        ) : (
          /* Step 1: Order Summary + Student Info + Payment Method Selection */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <form onSubmit={(e) => void handlePay(e)} className="lg:col-span-7 rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 sm:p-6 space-y-5 shadow-sm">
              <div>
                <h1 className="text-xl font-black">بيانات الطالب وطريقة الدفع</h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  تتم جميع العمليات عبر اتصال مشفر HTTPS وبوابة EasyKash المعتمدة.
                </p>
              </div>

              {!user ? (
                <div className="p-4 rounded-2xl bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800/50 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs font-bold text-[#1D4ED8] dark:text-[#60A5FA]">
                    سجّل دخولك أولاً لحفظ الإيصال وتفعيل اشتراكك تلقائياً.
                  </span>
                  <button
                    type="button"
                    onClick={() => setAuthOpen(true)}
                    className="min-h-10 px-4 rounded-xl bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer"
                  >
                    تسجيل الدخول
                  </button>
                </div>
              ) : null}

              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold">اسم الطالب</span>
                  <input
                    type="text"
                    required
                    value={studentName}
                    onChange={(e) => setStudentName(e.target.value)}
                    placeholder="الاسم ثلاثي"
                    className="w-full min-h-11 px-3.5 rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-slate-900/50 text-sm outline-none focus:border-[#1D4ED8]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">البريد الإلكتروني</span>
                  <input
                    type="email"
                    required
                    dir="ltr"
                    value={studentEmail}
                    onChange={(e) => setStudentEmail(e.target.value)}
                    placeholder="student@example.com"
                    className="w-full min-h-11 px-3.5 rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-slate-900/50 text-sm text-left outline-none focus:border-[#1D4ED8]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold">رقم الهاتف المصري</span>
                  <input
                    type="tel"
                    required
                    dir="ltr"
                    inputMode="tel"
                    value={studentPhone}
                    onChange={(e) => setStudentPhone(e.target.value)}
                    placeholder="01012345678"
                    className="w-full min-h-11 px-3.5 rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-slate-900/50 text-sm text-left outline-none focus:border-[#1D4ED8]"
                  />
                </label>
              </div>

              {/* 3 Payment Method Cards */}
              <div className="space-y-2.5">
                <div className="text-xs font-bold">اختر طريقة الدفع</div>
                <div className="grid grid-cols-1 gap-2.5">
                  {([
                    { id: 'card' as const, title: 'بطاقة بنكية', desc: 'فيزا / ماستركارد / ميزة عبر بوابة EasyKash الآمنة', Icon: CreditCard },
                    { id: 'fawry' as const, title: 'فوري (Fawry)', desc: 'استلم كود مرجعي وادفع من أقرب ماكينة فوري', Icon: Store },
                    { id: 'wallet' as const, title: 'محفظة إلكترونية', desc: 'فودافون / أورنج / اتصالات كاش', Icon: Smartphone },
                  ]).map(({ id, title, desc, Icon }) => {
                    const active = method === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setMethod(id)}
                        className={`p-3.5 rounded-2xl border text-start flex items-center gap-3 transition cursor-pointer ${
                          active
                            ? 'border-[#1D4ED8] bg-[#1D4ED8]/10 dark:bg-[#1D4ED8]/20'
                            : 'border-slate-200 dark:border-[#1F2937] hover:border-[#1D4ED8]/50'
                        }`}
                      >
                        <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${active ? 'bg-[#1D4ED8] text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'}`}>
                          <Icon className="w-5 h-5" />
                        </span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-sm font-black">{title}</span>
                          <span className="block text-[11px] text-slate-500 dark:text-slate-400">{desc}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {method === 'wallet' ? (
                <div className="space-y-3 p-4 rounded-2xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-[#1F2937]">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold">رقم المحفظة الإلكترونية</span>
                    <input
                      type="tel"
                      required
                      dir="ltr"
                      inputMode="tel"
                      value={walletPhone}
                      onChange={(e) => setWalletPhone(e.target.value)}
                      placeholder="01012345678"
                      className="w-full min-h-11 px-3.5 rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#111827] text-sm text-left outline-none focus:border-[#1D4ED8]"
                    />
                  </label>
                  <OtpInput
                    value={otpPreview}
                    onChange={setOtpPreview}
                    label="رمز تأكيد المحفظة (اختياري — يُقرأ تلقائياً من SMS إن طُلب)"
                  />
                </div>
              ) : null}

              {submitErr ? (
                <div role="alert" className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/50 text-xs font-bold text-red-700 dark:text-red-300">
                  {submitErr}
                </div>
              ) : null}

              <button
                type="submit"
                disabled={submitting || basePrice <= 0}
                className="w-full min-h-12 rounded-2xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-black text-sm flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
                <span>{submitting ? 'جارٍ إنشاء طلب الدفع...' : `تأكيد والدفع الآن (${fmt(total)} ج.م)`}</span>
              </button>

              <p className="text-[11px] text-center text-slate-500 dark:text-slate-400">
                نحن لا نطلب أو نحفظ رقم بطاقتك البنكية أو رمز CVV إطلاقاً.
              </p>
            </form>

            {/* Order Summary */}
            <aside className="lg:col-span-5 rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 sm:p-6 space-y-4 shadow-sm">
              <h2 className="text-base font-black">ملخص الطلب</h2>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">المعلم</span>
                  <span dir="auto" className="font-bold">{teacherName}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500 dark:text-slate-400">المجموعة</span>
                  <span dir="auto" className="font-bold">{groupName}</span>
                </div>
              </div>
              <div className="pt-3 border-t border-slate-200 dark:border-[#1F2937] space-y-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">السعر الأساسي</span>
                  <span className="font-bold tabular-nums">{fmt(basePrice)} ج.م</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">رسوم الدفع الإلكتروني</span>
                  <span className="font-bold tabular-nums">{fmt(gatewayFee)} ج.م</span>
                </div>
                <div className="pt-2 border-t border-slate-200 dark:border-[#1F2937] flex justify-between text-base">
                  <span className="font-black">الإجمالي النهائي</span>
                  <span className="font-black text-[#1D4ED8] dark:text-[#60A5FA] tabular-nums">{fmt(total)} ج.م</span>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                يُحتسب السعر النهائي ويُؤكَّد من السيرفر مباشرة عند الضغط على الدفع لضمان أعلى درجات الأمان.
              </p>
            </aside>
          </div>
        )}
      </main>

      <StudentAuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        title="سجّل دخولك لإتمام الدفع وحفظ الإيصال"
        onAuthenticated={() => setAuthOpen(false)}
      />
    </div>
  );
}
