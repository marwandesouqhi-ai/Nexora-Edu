import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  ArrowRight,
  BadgeCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  Copy,
  Laptop,
  Loader2,
  MapPin,
  Moon,
  Share2,
  Star,
  Sun,
  Users,
} from 'lucide-react';
import { useDarkMode } from '../hooks/useDarkMode';
import { auth, db } from '../lib/firebase';
import {
  fetchMarketplaceSettings,
  fetchOwnRecord,
  fetchPublicTeacherById,
  fetchTeacherOfferings,
  submitEnrollmentRequestApi,
} from '../lib/marketplaceApi';
import {
  BILLING_CYCLE_LABEL,
  computeDisplayPrice,
  DEFAULT_MARKETPLACE_SETTINGS,
  DELIVERY_MODE_LABEL,
  type MarketplaceSettings,
  type PaymentMethod,
  type PublicOffering,
  type PublicTeacher,
} from '../types/marketplace';
import { currencyLabel } from '../lib/utils';
import { GATEWAY_FEE_EGP, withGatewayFee } from '../types/marketplace';
import { StudentAuthModal, type StudentProfileDraft } from './StudentAuthModal';
import { isEmailNotVerifiedError } from '../lib/emailVerificationApi';
import { TeacherReviewsSection } from './TeacherReviewsSection';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { PublicFooter } from '../components/PublicFooter';

interface TeacherPublicPageProps {
  teacherId: string;
}

export function TeacherPublicPage({ teacherId }: TeacherPublicPageProps) {
  const [isDark, toggleDark] = useDarkMode();
  const [teacher, setTeacher] = useState<PublicTeacher | null>(null);
  const [offerings, setOfferings] = useState<PublicOffering[]>([]);
  const [settings, setSettings] = useState<MarketplaceSettings>(DEFAULT_MARKETPLACE_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<StudentProfileDraft | null>(null);

  const [selectedOffering, setSelectedOffering] = useState<PublicOffering | null>(null);
  const [selectedMode, setSelectedMode] = useState<'ONLINE' | 'OFFLINE'>('OFFLINE');
  const [authOpen, setAuthOpen] = useState(false);
  const authDone = useRef(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('CASH_AT_CENTER');
  const [paymentRef, setPaymentRef] = useState('');
  const [studentNote, setStudentNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  /** The student's record with this teacher, if any: another group then costs nothing. */
  const [ownRecord, setOwnRecord] = useState<{ monthlyFee: number } | null>(null);

  // Read only once the request form is open for a signed-in student.
  const formOpen = Boolean(selectedOffering);
  useEffect(() => {
    setOwnRecord(null);
    if (!formOpen || !user) return;
    let alive = true;
    fetchOwnRecord(user.uid, teacherId)
      .then((r) => alive && setOwnRecord(r))
      .catch(() => undefined); // the server decides anyway, and its answer is shown after sending
    return () => {
      alive = false;
    };
  }, [formOpen, user, teacherId]);

  async function handleCopyTeacherUrl() {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  }

  function handleShareTeacherWhatsApp() {
    if (!teacher) return;
    const url = window.location.href;
    const subj = (teacher.subjects || []).slice(0, 2).join(' و ');
    const text = encodeURIComponent(
      `احجز مكانك الآن مع ${teacher.displayName}${subj ? ` (${subj})` : ''} عبر منصة NexoraEDU:\n${url}`
    );
    window.open(`https://wa.me/?text=${text}`, '_blank', 'noopener,noreferrer');
  }

  useEffect(() => {
    return onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        const snap = await getDoc(doc(db, 'users', u.uid)).catch(() => null);
        if (snap?.exists()) {
          const d = snap.data();
          setProfile({
            displayName: d.displayName || u.displayName || '',
            email: d.email || u.email || '',
            gradeLevel: d.gradeLevel || '',
            phone: d.phone || '',
            guardianPhone: d.guardianPhone || '',
            governorate: d.governorate || '',
            city: d.city || '',
          });
        }
      } else {
        setProfile(null);
      }
    });
  }, []);

  useEffect(() => {
    if (teacher?.displayName) {
      document.title = `${teacher.displayName} — NexoraEDU`;
    }
  }, [teacher?.displayName]);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [t, offs, cfg] = await Promise.all([
          fetchPublicTeacherById(teacherId),
          fetchTeacherOfferings(teacherId, true),
          fetchMarketplaceSettings(),
        ]);
        if (!alive) return;
        setTeacher(t);
        setOfferings(offs);
        setSettings(cfg);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [teacherId]);

  function openEnroll(off: PublicOffering) {
    setSubmitMsg(null);
    const initialMode: 'ONLINE' | 'OFFLINE' = off.deliveryMode === 'ONLINE' ? 'ONLINE' : 'OFFLINE';
    setSelectedMode(initialMode);
    setPaymentMethod(initialMode === 'ONLINE' ? 'INSTAPAY' : 'CASH_AT_CENTER');
    setPaymentRef('');
    setStudentNote('');
    // The dialog also handles an unconfirmed email address (it opens on the "check your inbox" step).
    if (!user || !user.emailVerified || !profile?.phone || !profile?.displayName) {
      setSelectedOffering(off);
      setAuthOpen(true);
      return;
    }
    setSelectedOffering(off);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedOffering || !user || !profile) return;
    setSubmitting(true);
    setSubmitMsg(null);
    try {
      const res = await submitEnrollmentRequestApi({
        offeringId: selectedOffering.id,
        studentName: profile.displayName,
        studentPhone: profile.phone,
        guardianPhone: profile.guardianPhone,
        gradeLevel: profile.gradeLevel || selectedOffering.gradeLevel,
        selectedMode: selectedOffering.deliveryMode === 'HYBRID' ? selectedMode : undefined,
        paymentMethod,
        paymentRef,
        studentNote,
      });
      setSubmitMsg({
        ok: true,
        text: res.forExistingStudent
          ? 'تم إرسال طلب الانضمام للمجموعة. اشتراكك الشهري مع المدرس زي ما هو من غير زيادة. يمكنك متابعة الحالة من بوابة الطالب.'
          : `تم إرسال طلب الاشتراك بنجاح! الإجمالي: ${res.totalAmount} ${currencyLabel(res.currency)}${
          paymentMethod === 'ONLINE_GATEWAY' ? ` + ${GATEWAY_FEE_EGP} ${currencyLabel(res.currency)} رسوم دفع إلكتروني` : ''
        }. يمكنك متابعة الحالة من بوابة الطالب.`,
      });
    } catch (err: unknown) {
      if (isEmailNotVerifiedError(err)) setAuthOpen(true);
      const msg = err instanceof Error ? err.message : 'تعذر إرسال الطلب';
      setSubmitMsg({ ok: false, text: msg });
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div dir="rtl" className="min-h-screen flex items-center justify-center bg-[#F8FAFC] dark:bg-[#0A0F1C]">
        <Loader2 className="w-8 h-8 animate-spin text-[#1D4ED8]" />
      </div>
    );
  }

  if (!teacher || teacher.listingStatus !== 'PUBLISHED') {
    return (
      <div dir="rtl" className="min-h-screen flex flex-col items-center justify-center bg-[#F8FAFC] dark:bg-[#0A0F1C] p-6 text-center">
        <h1 className="text-xl font-black text-slate-900 dark:text-white">صفحة المدرس غير متاحة حالياً</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">قد يكون المدرس مخفياً مؤقتاً أو بانتظار المراجعة.</p>
        <a href="/explore" className="mt-4 rounded-xl bg-[#1D4ED8] text-white px-4 py-2 text-xs font-bold">
          العودة لدليل المدرسين
        </a>
      </div>
    );
  }

  return (
    <div dir="rtl" className="min-h-screen bg-[#F8FAFC] dark:bg-[#0A0F1C] text-slate-900 dark:text-slate-100">
      <EducationBackground screen="profile" />
      <header className="sticky top-0 z-20 bg-white/90 dark:bg-[#111827]/90 backdrop-blur border-b border-slate-200 dark:border-[#1F2937]">
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between">
          <a href="/explore" className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-[#1D4ED8]">
            <ArrowRight className="w-4 h-4" />
            <span>العودة لدليل المدرسين</span>
          </a>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleDark}
              aria-label={isDark ? 'التبديل للوضع الفاتح' : 'التبديل للوضع الداكن'}
              className="w-9 h-9 rounded-full border border-slate-200 dark:border-[#1F2937] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-[#1D4ED8] cursor-pointer"
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
            </button>
            <a href="/portal" className="text-xs font-bold text-[#1D4ED8] hover:underline">
              بوابة الطالب / طلباتي
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        <section className="rounded-3xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 dir="auto" className="text-2xl font-black">{teacher.displayName}</h1>
                {teacher.verified ? <BadgeCheck className="w-5 h-5 text-[#1D4ED8]" /> : null}
                {Number(teacher.ratingsCount || 0) > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/50 px-2.5 py-0.5 text-xs font-bold text-amber-700 dark:text-amber-300">
                    <Star className="w-3.5 h-3.5 fill-current" />
                    {Number(teacher.averageRating || 0).toFixed(1)} ({teacher.ratingsCount})
                  </span>
                ) : null}
              </div>
              <div className="text-sm text-[#1D4ED8] dark:text-[#60A5FA] font-bold mt-1">
                {(teacher.subjects || []).join(' • ')}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {teacher.serviceModes?.includes('ONLINE') ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 dark:bg-sky-500/15 text-sky-800 dark:text-sky-300 px-3 py-1 text-xs font-bold">
                  <Laptop className="w-3.5 h-3.5" />
                  أونلاين {teacher.onlinePlatform ? `(${teacher.onlinePlatform})` : ''}
                </span>
              ) : null}
              {teacher.serviceModes?.includes('OFFLINE') ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 px-3 py-1 text-xs font-bold">
                  <MapPin className="w-3.5 h-3.5" />
                  حضوري {teacher.governorate ? `— ${teacher.governorate}` : ''}
                </span>
              ) : null}
            </div>
          </div>

          {teacher.bio ? <p dir="auto" className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{teacher.bio}</p> : null}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600 dark:text-slate-300 pt-2 border-t border-slate-100 dark:border-[#1F2937]">
            {(teacher.gradeLevels || []).length > 0 ? (
              <div>
                <span className="font-bold text-slate-800 dark:text-white">الصفوف الدراسية: </span>
                {teacher.gradeLevels.join('، ')}
              </div>
            ) : null}
            {teacher.serviceModes?.includes('OFFLINE') && (teacher.centerName || teacher.city || teacher.area) ? (
              <div>
                <span className="font-bold text-slate-800 dark:text-white">المكان (حضوري): </span>
                {[teacher.centerName, teacher.area, teacher.city, teacher.governorate].filter(Boolean).join(' - ')}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-[#1F2937]">
            <button
              type="button"
              onClick={() => void handleCopyTeacherUrl()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-[#334155] px-3 py-1.5 text-xs font-bold hover:border-[#1D4ED8]"
            >
              {linkCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{linkCopied ? 'تم نسخ الرابط' : 'نسخ رابط الصفحة'}</span>
            </button>
            <button
              type="button"
              onClick={handleShareTeacherWhatsApp}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>مشاركة واتساب</span>
            </button>
          </div>
        </section>

        <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 p-4 text-xs leading-relaxed text-emerald-900 dark:text-emerald-200 space-y-1">
          <div className="font-black text-sm">مزايا الاشتراك الرسمي عبر منصة NexoraEDU</div>
          <p>
            عند التسجيل من خلال المنصة تحصل تلقائياً على: <strong>بطاقة حضور QR</strong>، <strong>الامتحانات الأونلاين</strong>، <strong>بوابة الطالب</strong>، و<strong>لوحة متابعة ولي الأمر</strong>. تظهر بيانات التواصل المباشرة مع المدرس بعد تأكيد طلب الاشتراك لضمان حقوقك.
          </p>
        </div>

        <section className="space-y-3">
          <h2 className="text-lg font-black">المجموعات والباقات المتاحة للاشتراك ({offerings.length})</h2>
          {teacher.commissionSuspended === true && offerings.length > 0 ? (
            <p role="status" className="rounded-xl bg-amber-50 dark:bg-[#3B2B0C] text-amber-900 dark:text-amber-200 px-4 py-3 text-sm">
              المدرس لا يستقبل طلبات اشتراك جديدة حالياً.
            </p>
          ) : null}
          {offerings.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-8 text-center text-sm text-slate-500">
              لا توجد مجموعات مفتوحة للاشتراك حالياً لدى هذا المدرس.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {offerings.map((off) => {
                const p = computeDisplayPrice(off.price, settings);
                const full = off.seatsTotal > 0 && off.seatsTaken >= off.seatsTotal;
                const remaining = off.seatsTotal > 0 ? Math.max(0, off.seatsTotal - off.seatsTaken) : null;
                return (
                  <div
                    key={off.id}
                    className="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-5 flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-black text-base">{off.title}</h3>
                        <div className="text-xs text-slate-500 dark:text-slate-400">
                          {off.subject} • {off.gradeLevel}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-[#60A5FA] text-[11px] font-bold px-2.5 py-1">
                        {DELIVERY_MODE_LABEL[off.deliveryMode]}
                      </span>
                    </div>

                    {off.scheduleSummary ? (
                      <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                        <CalendarClock className="w-3.5 h-3.5 text-[#1D4ED8]" />
                        <span>{off.scheduleSummary}</span>
                      </div>
                    ) : null}

                    {off.locationLabel ? (
                      <div className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
                        <MapPin className="w-3.5 h-3.5 text-[#1D4ED8]" />
                        <span>{off.locationLabel}</span>
                      </div>
                    ) : null}

                    {remaining !== null ? (
                      <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <Users className="w-3.5 h-3.5 text-[#1D4ED8]" />
                        <span>{full ? 'مكتمل العدد' : `متبقي ${remaining} مقعد من ${off.seatsTotal}`}</span>
                        {!full && remaining <= 5 ? (
                          <span className="rounded-full bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 px-2 py-0.5 text-[10px] font-bold">
                            أوشك على الامتلاء
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    <div className="mt-auto pt-3 border-t border-slate-100 dark:border-[#1F2937] flex items-center justify-between gap-2">
                      <div>
                        {off.deliveryMode === 'HYBRID' && (off.onlinePrice || off.offlinePrice) ? (
                          <div className="space-y-0.5">
                            <div className="text-xs font-black text-[#1D4ED8] dark:text-[#60A5FA]">
                              أونلاين: {computeDisplayPrice(off.onlinePrice ?? off.price, settings).totalAmount} {currencyLabel(settings.currency)}
                            </div>
                            <div className="text-xs font-black text-emerald-600 dark:text-emerald-400">
                              سنتر: {computeDisplayPrice(off.offlinePrice ?? off.price, settings).totalAmount} {currencyLabel(settings.currency)}
                            </div>
                            <div className="text-[10px] text-slate-400">/ {BILLING_CYCLE_LABEL[off.billingCycle]}</div>
                          </div>
                        ) : (
                          <>
                            <div className="text-base font-black text-[#1D4ED8] dark:text-[#60A5FA]">
                              {p.totalAmount} {currencyLabel(settings.currency)}{' '}
                              <span className="text-[11px] font-normal text-slate-500">/ {BILLING_CYCLE_LABEL[off.billingCycle]}</span>
                            </div>
                            {settings.feeMode === 'ADD_TO_PRICE' && p.platformFee > 0 ? (
                              <div className="text-[10px] text-slate-400">
                                سعر المدرس {off.price} + رسوم المنصة {p.platformFee} {currencyLabel(settings.currency)}
                              </div>
                            ) : null}
                          </>
                        )}
                        {p.totalAmount > 0 ? (
                          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                            {off.deliveryMode === 'HYBRID' && (off.onlinePrice || off.offlinePrice) ? (
                              <>
                                الإجمالي بالدفع الإلكتروني: أونلاين{' '}
                                {withGatewayFee(computeDisplayPrice(off.onlinePrice ?? off.price, settings).totalAmount)}، سنتر{' '}
                                {withGatewayFee(computeDisplayPrice(off.offlinePrice ?? off.price, settings).totalAmount)}{' '}
                              </>
                            ) : (
                              <>الإجمالي بالدفع الإلكتروني: {withGatewayFee(p.totalAmount)} </>
                            )}
                            {currencyLabel(settings.currency)} (شامل {GATEWAY_FEE_EGP} {currencyLabel(settings.currency)} رسوم دفع)
                          </div>
                        ) : null}
                      </div>

                      {teacher.commissionSuspended === true ? null : (
                        <button
                          type="button"
                          disabled={full}
                          onClick={() => openEnroll(off)}
                          className="shrink-0 whitespace-nowrap rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white text-xs font-bold px-4 py-2 transition"
                        >
                          {full ? 'مكتمل' : 'احجز مكانك الآن'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <TeacherReviewsSection
          teacherId={teacher.teacherId}
          averageRating={Number(teacher.averageRating || 0)}
          ratingsCount={Number(teacher.ratingsCount || 0)}
          studentUid={user?.uid || null}
        />
      </main>
      <PublicFooter />

      {selectedOffering && user && profile ? (
        <div dir="rtl" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-[#1F2937] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="font-black text-base">تأكيد طلب الاشتراك</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{selectedOffering.title}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedOffering(null);
                  setSubmitMsg(null);
                }}
                className="text-xs text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                إغلاق
              </button>
            </div>

            {submitMsg ? (
              <div
                className={`rounded-xl p-4 text-xs leading-relaxed border ${
                  submitMsg.ok
                    ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300'
                }`}
              >
                <div className="flex items-start gap-2">
                  {submitMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : null}
                  <span>{submitMsg.text}</span>
                </div>
                {submitMsg.ok ? (
                  <a href="/portal" className="inline-block mt-3 font-bold underline">
                    اذهب لمتابعة طلباتي
                  </a>
                ) : null}
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-3">
                {selectedOffering.deliveryMode === 'HYBRID' ? (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-600 dark:text-slate-300">اختر نظام الدراسة</div>
                    <div className="grid grid-cols-2 gap-2">
                      {(['ONLINE', 'OFFLINE'] as const).map((m) => {
                        const active = selectedMode === m;
                        const mPrice = m === 'ONLINE'
                          ? selectedOffering.onlinePrice ?? selectedOffering.price
                          : selectedOffering.offlinePrice ?? selectedOffering.price;
                        return (
                          <button
                            key={m}
                            type="button"
                            onClick={() => {
                              setSelectedMode(m);
                              setPaymentMethod(m === 'ONLINE' ? 'INSTAPAY' : 'CASH_AT_CENTER');
                            }}
                            className={`rounded-xl border p-2.5 text-xs font-bold text-center cursor-pointer transition ${
                              active
                                ? 'border-[#1D4ED8] bg-blue-50 dark:bg-blue-500/15 text-[#1D4ED8] dark:text-[#60A5FA]'
                                : 'border-slate-200 dark:border-[#1F2937] text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            <div>{m === 'ONLINE' ? 'أونلاين' : 'حضوري (سنتر)'}</div>
                            <div className="text-[11px] font-black mt-0.5">{mPrice} {currencyLabel(settings.currency)}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {ownRecord ? (
                  <p role="status" className="rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 p-3 text-xs leading-relaxed text-emerald-800 dark:text-emerald-300">
                    <b>أنت مشترك بالفعل مع {teacher.displayName}.</b> المجموعة دي هتتضاف لاشتراكك الحالي
                    {ownRecord.monthlyFee > 0 ? ` (${ownRecord.monthlyFee} ${currencyLabel(settings.currency)} شهرياً)` : ''} من غير أي زيادة، ومش مطلوب منك دفع حاجة هنا.
                  </p>
                ) : (
                  <>
                    {(() => {
                      const chosenBasePrice =
                        selectedOffering.deliveryMode === 'HYBRID'
                          ? selectedMode === 'ONLINE'
                            ? selectedOffering.onlinePrice ?? selectedOffering.price
                            : selectedOffering.offlinePrice ?? selectedOffering.price
                          : selectedOffering.price;
                      const p = computeDisplayPrice(chosenBasePrice, settings);
                      const payOnline = paymentMethod === 'ONLINE_GATEWAY' && p.totalAmount > 0;
                      return (
                        <div className="rounded-xl bg-slate-50 dark:bg-[#1B253A] p-3 text-xs space-y-1">
                          <div className="flex justify-between">
                            <span className="text-slate-500">سعر المدرس</span>
                            <span className="font-bold">
                              {chosenBasePrice} {currencyLabel(settings.currency)}
                            </span>
                          </div>
                          {settings.feeMode === 'ADD_TO_PRICE' && p.platformFee > 0 ? (
                            <div className="flex justify-between">
                              <span className="text-slate-500">رسوم خدمة المنصة</span>
                              <span className="font-bold">
                                {p.platformFee} {currencyLabel(settings.currency)}
                              </span>
                            </div>
                          ) : null}
                          {payOnline ? (
                            <div className="flex justify-between">
                              <span className="text-slate-500">رسوم الدفع الإلكتروني</span>
                              <span className="font-bold">
                                {GATEWAY_FEE_EGP} {currencyLabel(settings.currency)}
                              </span>
                            </div>
                          ) : null}
                          <div className="flex justify-between pt-1 border-t border-slate-200 dark:border-[#1F2937] text-sm font-black text-[#1D4ED8]">
                            <span>الإجمالي</span>
                            <span>
                              {payOnline ? withGatewayFee(p.totalAmount) : p.totalAmount} {currencyLabel(settings.currency)}
                            </span>
                          </div>
                        </div>
                      );
                    })()}

                    <div>
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300">طريقة الدفع المفضلة</label>
                      <select
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                        className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-sm outline-none focus:border-[#1D4ED8]"
                      >
                        <option value="CASH_AT_CENTER">كاش في السنتر / عند التفعيل</option>
                        <option value="WALLET_TRANSFER">تحويل محفظة (Vodafone Cash وغيرها)</option>
                        <option value="INSTAPAY">InstaPay</option>
                        {settings.gatewayEnabled ? <option value="ONLINE_GATEWAY">دفع إلكتروني (بطاقة / محفظة)</option> : null}
                      </select>
                    </div>

                    {paymentMethod === 'WALLET_TRANSFER' || paymentMethod === 'INSTAPAY' ? (
                      <div className="space-y-2">
                        {(settings.instapay || settings.vodafoneCash || settings.manualPaymentInstructions) && (
                          <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
                            {settings.vodafoneCash ? <div>محفظة: <strong dir="ltr">{settings.vodafoneCash}</strong></div> : null}
                            {settings.instapay ? <div>إنستاباي: <strong dir="ltr">{settings.instapay}</strong></div> : null}
                            {settings.manualPaymentInstructions ? <div>{settings.manualPaymentInstructions}</div> : null}
                          </div>
                        )}
                        <input
                          value={paymentRef}
                          onChange={(e) => setPaymentRef(e.target.value)}
                          placeholder="رقم العملية أو الرقم المحوّل منه (اختياري)"
                          className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-sm outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                    ) : null}
                  </>
                )}

                <div>
                  <label className="text-xs font-bold text-slate-600 dark:text-slate-300">ملاحظة للمدرس (اختياري)</label>
                  <textarea
                    rows={2}
                    value={studentNote}
                    onChange={(e) => setStudentNote(e.target.value)}
                    placeholder="أي ملاحظة حول الميعاد أو الاستفسار..."
                    className="mt-1 w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2 text-sm outline-none focus:border-[#1D4ED8]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-bold py-2.5 text-sm transition disabled:opacity-60"
                >
                  {submitting ? 'جارٍ إرسال الطلب...' : 'إرسال طلب الاشتراك'}
                </button>
              </form>
            )}
          </div>
        </div>
      ) : null}

      <StudentAuthModal
        open={authOpen}
        onClose={() => {
          setAuthOpen(false);
          // closed without finishing: the request form would have no name or phone to send
          if (!authDone.current) setSelectedOffering(null);
          authDone.current = false;
        }}
        onAuthenticated={(u, p) => {
          authDone.current = true;
          setUser(u);
          setProfile(p);
          setAuthOpen(false);
        }}
        title="سجّل دخولك لإرسال طلب الاشتراك"
      />
    </div>
  );
}
