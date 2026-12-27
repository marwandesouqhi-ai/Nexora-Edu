import { useEffect, useState } from 'react';
import { DialogGuard } from './DialogGuard';
import { Check, Copy, ExternalLink, Loader2, MessageCircle, Pencil, Plus, QrCode, Share2, Trash2, X } from 'lucide-react';
import QRCode from 'qrcode';
import { openWhatsApp, tidyArabic } from '../lib/utils';
import { buildDirectionsUrl, parseLatLngFromMapsUrl, roundCoord } from '../lib/geo';
import { TeacherPaymentsSection } from './TeacherPaymentsSection';
import { PRICE } from './PlatformBillSection';
import {
  approveEnrollmentRequestApi,
  deletePublicOffering,
  fetchMarketplaceSettings,
  fetchPublicTeacherById,
  fetchTeacherEnrollmentRequests,
  fetchTeacherOfferings,
  fetchTeacherPayouts,
  normalizeEgyptPhone,
  rejectEnrollmentRequestApi,
  requestTeacherPayoutApi,
  savePublicOffering,
  saveTeacherPublicProfile,
  submitTeacherForReview,
} from '../lib/marketplaceApi';
import {
  BILLING_CYCLE_LABEL,
  DEFAULT_MARKETPLACE_SETTINGS,
  DELIVERY_MODE_LABEL,
  EGYPT_GOVERNORATES,
  ENROLLMENT_STATUS_LABEL,
  LISTING_STATUS_LABEL,
  PAYOUT_METHOD_LABEL,
  PAYOUT_STATUS_LABEL,
  type BillingCycle,
  type DeliveryMode,
  type EnrollmentRequest,
  type ListingStatus,
  type MarketplaceSettings,
  type PayoutMethod,
  type PayoutRequest,
  type PublicOffering,
  type PublicTeacher,
} from '../types/marketplace';
// one list of grades for both sites
import { gradeOptions } from '../../../web-student/seo/arabic-catalog.mjs';
import { studentOrigin } from '../lib/hosts';
import { searchStudentsPrefix } from '../lib/firestoreApi';
import { groupsLabel } from '../lib/groups';
import type { Student } from '../types/models';

interface MarketplaceTeacherSectionProps {
  teacherId: string;
  teacherName: string;
  defaultSubject?: string;
  isAssistant: boolean;
  /** 'earnings' renders only the earnings/settlements view (used inside the Money page). */
  view?: 'full' | 'earnings';
  /** Groups the teacher already has: offerings are linked to one instead of creating a duplicate. */
  existingGroups?: string[];
  /** Opens the add-offering form prefilled for this group (from the students page). */
  initialOfferGroup?: string | null;
  onInitialOfferHandled?: () => void;
  /** A request was accepted: the student is new here, or came back. */
  onApproved?: (studentId?: string) => void;
}

const OFFER_WAITING = 'عرضك بانتظار موافقة الإدارة، ومش هيظهر للطلاب قبل الموافقة.';

export function MarketplaceTeacherSection({
  teacherId,
  teacherName,
  defaultSubject = '',
  isAssistant,
  view = 'full',
  existingGroups = [],
  initialOfferGroup = null,
  onInitialOfferHandled,
  onApproved,
}: MarketplaceTeacherSectionProps) {
  const [subTab, setSubTab] = useState<'requests' | 'offerings' | 'earnings' | 'online_payments' | 'profile'>(
    view === 'earnings' ? 'earnings' : 'requests'
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  const [settings, setSettings] = useState<MarketplaceSettings>(DEFAULT_MARKETPLACE_SETTINGS);
  const curLabel = (c?: string) => (!c || c === 'EGP' ? 'ج.م' : c);
  const currencyLabel = curLabel(settings.currency);
  const [profile, setProfile] = useState<PublicTeacher | null>(null);
  /** The same three fields the directory asks for. */
  const published = profile?.approvalStatus === 'approved' && profile.listingStatus === 'PUBLISHED' && profile.isPubliclyVisible !== false;
  const [offerings, setOfferings] = useState<PublicOffering[]>([]);
  const [requests, setRequests] = useState<EnrollmentRequest[]>([]);
  const [payouts, setPayouts] = useState<PayoutRequest[]>([]);
  const [showPayoutModal, setShowPayoutModal] = useState(false);
  const [payoutAmount, setPayoutAmount] = useState('');
  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod>('INSTAPAY');
  const [payoutDestination, setPayoutDestination] = useState('');
  const [payoutNote, setPayoutNote] = useState('');
  const [reqFilter, setReqFilter] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');

  // Editable profile draft
  const [displayName, setDisplayName] = useState(teacherName);
  const [bio, setBio] = useState('');
  const [subjectsText, setSubjectsText] = useState(defaultSubject);
  const [gradeLevels, setGradeLevels] = useState<string[]>(['تالتة ثانوي']);
  const [serviceModes, setServiceModes] = useState<Array<'ONLINE' | 'OFFLINE'>>(['OFFLINE']);
  const [governorate, setGovernorate] = useState('القاهرة');
  const [city, setCity] = useState('');
  const [area, setArea] = useState('');
  const [centerName, setCenterName] = useState('');
  const [addressHint, setAddressHint] = useState('');
  const [teacherPhone, setTeacherPhone] = useState('');
  const [locationLat, setLocationLat] = useState<number | null>(null);
  const [locationLng, setLocationLng] = useState<number | null>(null);
  const [mapsUrlInput, setMapsUrlInput] = useState('');
  const [locBusy, setLocBusy] = useState(false);
  const [onlinePlatform, setOnlinePlatform] = useState('');
  const [minMonthlyFee, setMinMonthlyFee] = useState('200');
  const [onlineMonthlyFee, setOnlineMonthlyFee] = useState('150');
  const [offlineMonthlyFee, setOfflineMonthlyFee] = useState('250');

  // New offering draft
  const [showAddOffering, setShowAddOffering] = useState(false);
  const [offTitle, setOffTitle] = useState('');
  const [offSubject, setOffSubject] = useState(defaultSubject);
  const [editingOffering, setEditingOffering] = useState<PublicOffering | null>(null);
  const [offGrade, setOffGrade] = useState('تالتة ثانوي');
  const [offMode, setOffMode] = useState<DeliveryMode>('OFFLINE');
  const [offCycle, setOffCycle] = useState<BillingCycle>('MONTHLY');
  const [offPrice, setOffPrice] = useState('200');
  const [offOnlinePrice, setOffOnlinePrice] = useState('150');
  const [offOfflinePrice, setOffOfflinePrice] = useState('250');
  const [offSeats, setOffSeats] = useState('30');
  const [offSchedule, setOffSchedule] = useState('');
  const [offLocation, setOffLocation] = useState('');
  const [offGroupName, setOffGroupName] = useState('');

  useEffect(() => {
    if (!initialOfferGroup || view !== 'full') return;
    setSubTab('offerings');
    setShowAddOffering(true);
    setOffGroupName(initialOfferGroup);
    setOffTitle(initialOfferGroup);
    onInitialOfferHandled?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialOfferGroup]);

  async function loadAll() {
    setLoading(true);
    try {
      const [cfg, prof, offs, reqs, pays] = await Promise.all([
        fetchMarketplaceSettings(),
        fetchPublicTeacherById(teacherId),
        fetchTeacherOfferings(teacherId, false),
        fetchTeacherEnrollmentRequests(teacherId),
        isAssistant ? Promise.resolve([]) : fetchTeacherPayouts(teacherId).catch(() => []),
      ]);
      setSettings(cfg);
      setProfile(prof);
      setOfferings(offs);
      setRequests(reqs);
      setPayouts(pays);
      if (prof) {
        setDisplayName(prof.displayName || teacherName);
        setBio(prof.bio || '');
        setSubjectsText((prof.subjects || []).join('، '));
        setGradeLevels(prof.gradeLevels?.length ? prof.gradeLevels : ['تالتة ثانوي']);
        setServiceModes(prof.serviceModes?.length ? prof.serviceModes : ['OFFLINE']);
        setGovernorate(prof.governorate || 'القاهرة');
        setCity(prof.city || '');
        setArea(prof.area || '');
        setCenterName(prof.centerName || '');
        setAddressHint(prof.addressHint || '');
        setTeacherPhone(prof.phone || '');
        setLocationLat(typeof prof.locationLat === 'number' ? prof.locationLat : null);
        setLocationLng(typeof prof.locationLng === 'number' ? prof.locationLng : null);
        setOnlinePlatform(prof.onlinePlatform || '');
        setMinMonthlyFee(String(prof.minMonthlyFee || 0));
        setOnlineMonthlyFee(String(prof.onlineMonthlyFee ?? prof.minMonthlyFee ?? 0));
        setOfflineMonthlyFee(String(prof.offlineMonthlyFee ?? prof.minMonthlyFee ?? 0));
      }
    } catch {
      setToast({ ok: false, text: 'تعذر تحميل بيانات صفحتك العامة' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teacherId]);

  function toggleMode(mode: 'ONLINE' | 'OFFLINE') {
    setServiceModes((prev) => {
      if (prev.includes(mode)) {
        const next = prev.filter((m) => m !== mode);
        return next.length ? next : prev;
      }
      return [...prev, mode];
    });
  }

  function toggleGrade(g: string) {
    setGradeLevels((prev) => {
      if (prev.includes(g)) return prev.filter((x) => x !== g);
      // "all branches" and one of its branches do not go together: the later pick wins
      const group = gradeOptions.find((x) => x.options.some((o) => o.value === g))?.options ?? [];
      const all = group.find((o) => !o.value.includes('(') && group.length > 1 && group.some((x) => x.value.startsWith(o.value + ' (')))?.value;
      const branches = all ? group.map((o) => o.value).filter((v) => v !== all) : [];
      return [...prev.filter((x) => (g === all ? !branches.includes(x) : !(branches.includes(g) && x === all))), g];
    });
  }

  async function handleSaveProfile(status: ListingStatus) {
    setBusy(true);
    setToast(null);
    try {
      const subjects = subjectsText
        .split(/[,،]+/)
        .map(tidyArabic)
        .filter(Boolean);
      await saveTeacherPublicProfile(
        teacherId,
        {
          displayName,
          bio,
          subjects,
          gradeLevels,
          serviceModes,
          governorate,
          city,
          area,
          centerName,
          addressHint,
          phone: normalizeEgyptPhone(teacherPhone),
          locationLat,
          locationLng,
          onlinePlatform,
          onlineMonthlyFee: serviceModes.includes('ONLINE') ? Math.max(0, Number(onlineMonthlyFee) || 0) : null,
          offlineMonthlyFee: serviceModes.includes('OFFLINE') ? Math.max(0, Number(offlineMonthlyFee) || 0) : null,
          minMonthlyFee: (() => {
            const activeFees = [
              serviceModes.includes('ONLINE') ? Math.max(0, Number(onlineMonthlyFee) || 0) : null,
              serviceModes.includes('OFFLINE') ? Math.max(0, Number(offlineMonthlyFee) || 0) : null,
            ].filter((v): v is number => v !== null && v > 0);
            return activeFees.length ? Math.min(...activeFees) : Number(minMonthlyFee) || 0;
          })(),
          currency: settings.currency,
        },
        status
      );
      setToast({
        ok: true,
        text:
          status === 'PUBLISHED'
            ? 'تم حفظ تعديلات صفحتك العامة وتحديثها فوراً في الدليل.'
            : status === 'PENDING_REVIEW'
            ? 'تم إرسال ملفك لمراجعة مالك المنصة. سيظهر في الدليل فور الموافقة (مرة واحدة فقط).'
            : status === 'HIDDEN'
            ? 'تم إخفاء ملفك من الدليل العام.'
            : 'تم حفظ المسودة بنجاح.',
      });
      await loadAll();
    } catch {
      setToast({ ok: false, text: 'تعذر حفظ الملف العام' });
    } finally {
      setBusy(false);
    }
  }

  function resetOfferingForm() {
    setEditingOffering(null);
    setOffTitle('');
    setOffSchedule('');
    setOffLocation('');
    setOffGroupName('');
    setOffPrice('200');
    setOffOnlinePrice('150');
    setOffOfflinePrice('250');
    setOffSeats('30');
  }

  function openOfferingEdit(off: PublicOffering) {
    setEditingOffering(off);
    setOffTitle(off.title);
    setOffSubject(off.subject);
    setOffGrade(off.gradeLevel);
    setOffMode(off.deliveryMode);
    setOffCycle(off.billingCycle);
    setOffPrice(String(off.price));
    setOffOnlinePrice(String(off.onlinePrice ?? off.price));
    setOffOfflinePrice(String(off.offlinePrice ?? off.price));
    setOffSeats(String(off.seatsTotal || 0));
    setOffSchedule(off.scheduleSummary || '');
    setOffLocation(off.locationLabel || '');
    setOffGroupName(off.linkedGroupName || '');
    setToast(null);
    setShowAddOffering(true);
  }

  async function handleCreateOffering(e: React.FormEvent) {
    e.preventDefault();
    const taken = editingOffering?.seatsTaken || 0;
    const seats = Number(offSeats) || 0;
    if (seats > 0 && seats < taken) {
      setToast({ ok: false, text: `فيه ${taken} طالب حاجزين بالفعل، فعدد المقاعد لازم يكون ${taken} أو أكتر (أو 0 لعدد مفتوح).` });
      return;
    }
    setBusy(true);
    setToast(null);
    try {
      await savePublicOffering(
        teacherId,
        displayName || teacherName,
        profile?.listingStatus === 'PUBLISHED',
        {
          title: offTitle,
          subject: tidyArabic(offSubject || defaultSubject || 'عام'),
          gradeLevel: offGrade,
          deliveryMode: offMode,
          billingCycle: offCycle,
          price:
            offMode === 'HYBRID'
              ? (() => {
                  const vals = [Math.max(0, Number(offOnlinePrice) || 0), Math.max(0, Number(offOfflinePrice) || 0)].filter((v) => v > 0);
                  return vals.length ? Math.min(...vals) : 0;
                })()
              : Number(offPrice) || 0,
          onlinePrice: offMode === 'HYBRID' ? Math.max(0, Number(offOnlinePrice) || 0) : null,
          offlinePrice: offMode === 'HYBRID' ? Math.max(0, Number(offOfflinePrice) || 0) : null,
          currency: settings.currency,
          description: editingOffering?.description,
          requiresPaymentProof: editingOffering?.requiresPaymentProof,
          seatsTotal: seats,
          isOpenForEnrollment: editingOffering?.isOpenForEnrollment ?? true,
          scheduleSummary: offSchedule,
          locationLabel: offLocation,
          linkedGroupName: offGroupName.trim() || offTitle,
        },
        editingOffering?.id
      );
      setShowAddOffering(false);
      resetOfferingForm();
      setToast({ ok: true, text: editingOffering ? 'تم حفظ تعديل العرض. السعر الجديد يخص الطلبات الجديدة فقط.' : published ? 'العرض اتضاف وبقى ظاهر للطلاب.' : `العرض اتضاف. ${OFFER_WAITING}` });
      await loadAll();
    } catch (e: unknown) {
      const code = (e as { code?: string })?.code || '';
      const msg = e instanceof Error ? e.message : '';
      setToast({
        ok: false,
        text: `تعذر حفظ العرض${code ? ` (${code})` : ''}${msg ? ` — ${msg}` : ''}`,
      });
    } finally {
      setBusy(false);
    }
  }

  const [pendingAction, setPendingAction] = useState<
    | { kind: 'approve'; request: EnrollmentRequest }
    | { kind: 'reject'; request: EnrollmentRequest }
    | { kind: 'deleteOffering'; offeringId: string }
    | null
  >(null);
  const [modalText, setModalText] = useState('');
  const [modalPaidNow, setModalPaidNow] = useState(false);
  const [linkStudentId, setLinkStudentId] = useState('');
  const [candidates, setCandidates] = useState<Student[]>([]);

  async function confirmApprove(r: EnrollmentRequest, reply: string, markPaidNow: boolean) {
    setBusy(true);
    setToast(null);
    try {
      const res = await approveEnrollmentRequestApi({ requestId: r.id, teacherReply: reply, markPaidNow, ...(linkStudentId ? { linkStudentId } : {}) });
      setPendingAction(null);
      onApproved?.(res.studentId);
      setToast({
        ok: true,
        text: [
          res.alreadyInGroup
            ? 'تم القبول. الطالب موجود في المجموعة دي بالفعل، فلم تتم إضافته مرة تانية.'
            : res.reusedRecord
              ? 'تم القبول وإضافة المجموعة لسجل الطالب الموجود عندك. اشتراكه الشهري زي ما هو، ومفيش عمولة.'
              : 'تم قبول الطالب وإضافته تلقائياً لمساحتك!',
          `كود الطالب: ${res.joinCode || '—'}`,
          res.receiptNumber ? `إيصال رقم: ${res.receiptNumber}` : '',
          res.paymentNotRecorded ? 'الدفع لم يُسجَّل: الشهر مدفوع بالفعل أو المطلوب مختلف عن سعر الباقة. راجعه من صفحة المدفوعات.' : '',
        ]
          .filter(Boolean)
          .join(' '),
      });
      await loadAll();
    } catch (e: unknown) {
      setToast({ ok: false, text: e instanceof Error ? e.message : 'تعذر قبول الطلب' });
    } finally {
      setBusy(false);
    }
  }

  async function confirmReject(r: EnrollmentRequest, reason: string) {
    setBusy(true);
    setToast(null);
    try {
      await rejectEnrollmentRequestApi({ requestId: r.id, reason });
      setPendingAction(null);
      setToast({ ok: true, text: 'تم رفض الطلب وإبلاغ الطالب' });
      await loadAll();
    } catch (e: unknown) {
      setToast({ ok: false, text: e instanceof Error ? e.message : 'تعذر رفض الطلب' });
    } finally {
      setBusy(false);
    }
  }

  function handleApprove(r: EnrollmentRequest) {
    setModalText('أهلاً بك! تم قبول اشتراكك.');
    setModalPaidNow(r.paymentStatus === 'PAID');
    setLinkStudentId('');
    setCandidates([]);
    setPendingAction({ kind: 'approve', request: r });
    // suggestions only: a similar name never links two records by itself
    void searchStudentsPrefix(teacherId, r.studentName.trim().split(/\s+/).slice(0, 2).join(' '), null)
      .then((list) => setCandidates(list.filter((s) => !s.studentUid)))
      .catch(() => undefined);
  }

  function handleReject(r: EnrollmentRequest) {
    setModalText('المجموعة مكتملة حالياً');
    setPendingAction({ kind: 'reject', request: r });
  }

  const publicUrl = `${studentOrigin()}/teacher/${encodeURIComponent(teacherId)}`;

  async function handleCopyShareLink() {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setToast({ ok: true, text: 'تم نسخ رابط صفحة الاشتراك الخاص بك!' });
    } catch {
      setToast({ ok: false, text: 'تعذر نسخ الرابط تلقائياً — انسخه من شريط العنوان' });
    }
  }

  function handleShareWhatsApp() {
    const msg =
      `أهلاً بطلابنا الأعزاء! 🎓\n` +
      `يمكنكم الآن تصفح مجموعاتي (أونلاين وحضوري) وإرسال طلب الاشتراك مباشرة عبر منصة Nexora Edu:\n${publicUrl}`;
    openWhatsApp('', msg);
  }

  async function handleDownloadShareQr() {
    try {
      const dataUrl = await QRCode.toDataURL(publicUrl, {
        width: 600,
        margin: 2,
        color: { dark: '#1E3A8A', light: '#FFFFFF' },
      });
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `nexora-teacher-qr-${teacherId}.png`;
      a.click();
      setToast({ ok: true, text: 'تم تحميل صورة الـ QR جاهزة للنشر أو الطباعة!' });
    } catch {
      setToast({ ok: false, text: 'تعذر توليد صورة الـ QR' });
    }
  }

  function handleSendWelcomeWhatsApp(r: EnrollmentRequest) {
    const portalUrl = `${studentOrigin()}/portal`;
    const msg =
      `أهلاً ${r.studentName} 👋\n` +
      `تم قبول اشتراكك في "${r.offeringTitle}" مع ${r.teacherName || teacherName}!\n` +
      (r.createdJoinCode ? `كود الطالب الخاص بك: ${r.createdJoinCode}\n` : '') +
      `يمكنك متابعة الحضور والاشتراكات والامتحانات من بوابة الطالب:\n${portalUrl}`;
    openWhatsApp(r.studentPhone, msg);
  }

  const filteredRequests = requests.filter((r) => {
    if (reqFilter === 'ALL') return true;
    if (reqFilter === 'PENDING') return r.status === 'PENDING' || r.status === 'AWAITING_PAYMENT';
    return r.status === reqFilter;
  });

  const pendingCount = requests.filter((r) => r.status === 'PENDING' || r.status === 'AWAITING_PAYMENT').length;
  const statusInfo = profile ? LISTING_STATUS_LABEL[profile.listingStatus] : null;

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center">
        <Loader2 className="w-7 h-7 animate-spin text-[#1D4ED8]" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {view === 'full' ? (
        <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">صفحتي العامة وطلبات الاشتراك</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            استقبل طلاباً جدداً (أونلاين وأوفلاين) وحوّلهم تلقائياً لمساحتك عند القبول
          </p>
        </div>
        <div className="flex items-center gap-2">
          {statusInfo ? (
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${statusInfo.cls}`}>{statusInfo.text}</span>
          ) : null}
          {profile?.listingStatus === 'PUBLISHED' ? (
            <>
              <button
                type="button"
                onClick={() => void handleCopyShareLink()}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-[#1F2937] px-3 py-1.5 text-xs font-bold hover:border-[#1D4ED8]"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>نسخ رابط الاشتراك</span>
              </button>
              <button
                type="button"
                onClick={handleShareWhatsApp}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>مشاركة واتساب</span>
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadShareQr()}
                className="inline-flex items-center gap-1 rounded-xl border border-[#1D4ED8] dark:border-[#60A5FA] text-[#1D4ED8] dark:text-[#93C5FD] px-3 py-1.5 text-xs font-bold hover:bg-blue-50 dark:hover:bg-blue-500/15"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>تحميل QR</span>
              </button>
              <a
                href={publicUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-[#1F2937] px-3 py-1.5 text-xs font-bold hover:border-[#1D4ED8]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>معاينة</span>
              </a>
            </>
          ) : null}
        </div>
      </div>

      {/* TeacherReferralCard is hidden: its reward was a commission exemption, and there is no commission since 2026-12-23. */}

      {!isAssistant ? (() => {
        // an approved teacher can still be off the directory: hidden, back to draft, or waiting to return
        const offDirectory = profile?.approvalStatus === 'approved' && profile.listingStatus !== 'PUBLISHED';
        const appr = offDirectory
          ? profile?.listingStatus === 'PENDING_REVIEW' ? 'pending' : 'hidden'
          : profile?.approvalStatus || (profile?.listingStatus === 'PUBLISHED' ? 'approved' : profile?.listingStatus === 'PENDING_REVIEW' ? 'pending' : profile?.listingStatus === 'REJECTED' ? 'rejected' : 'draft');
        const hasBasic = Boolean(displayName.trim() && subjectsText.trim() && teacherPhone.trim().length >= 11 && offerings.length > 0);
        return (
          <div
            className={`rounded-2xl border p-4 flex flex-wrap items-center justify-between gap-3 text-xs ${
              appr === 'approved'
                ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
                : appr === 'pending' || appr === 'hidden'
                ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-200'
                : appr === 'rejected'
                ? 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30 text-red-900 dark:text-red-200'
                : 'bg-blue-50 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/30 text-blue-900 dark:text-blue-200'
            }`}
          >
            <div className="space-y-0.5">
              <div className="font-black">
                {appr === 'approved'
                  ? 'حسابك معتمد ومتاح الآن للطلاب.'
                  : appr === 'hidden'
                  ? 'صفحتك مخفية ومش ظاهرة للطلاب في الدليل. عشان ترجع تظهر اطلب إعادة النشر.'
                  : appr === 'pending'
                  ? 'حسابك قيد المراجعة الآن، سيتواصل معك فريق الإدارة عبر الواتساب لتأكيد البيانات قبل النشر.'
                  : appr === 'rejected'
                  ? 'تم طلب تعديل بيانات حسابك قبل النشر'
                  : 'أكمل بياناتك ومجموعاتك ثم اضغط طلب مراجعة لنشر حسابك للطلاب.'}
              </div>
              {appr === 'rejected' && (profile?.rejectionReason || profile?.reviewNote) ? (
                <div className="font-bold">سبب الرفض: {profile?.rejectionReason || profile?.reviewNote}</div>
              ) : null}
              {appr === 'draft' && !hasBasic ? (
                <div className="opacity-80">أكمل: الاسم، المادة، رقم هاتفك (01xxxxxxxxx)، وأضف مجموعة/عرض واحد على الأقل.</div>
              ) : null}
            </div>
            {(appr === 'draft' || appr === 'rejected' || appr === 'hidden') && hasBasic ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void submitTeacherForReview(teacherId, offDirectory)
                    .then(() => {
                      setToast({ ok: true, text: 'تم إرسال طلب مراجعة ونشر الحساب لإدارة المنصة بنجاح' });
                      return loadAll();
                    })
                    .catch(() => setToast({ ok: false, text: 'تعذر إرسال طلب المراجعة — تأكد من حفظ بياناتك أولاً' }))
                    .finally(() => setBusy(false));
                }}
                className="shrink-0 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-4 py-2 font-bold disabled:opacity-60"
              >
                {appr === 'hidden' ? 'طلب إعادة النشر في الدليل' : 'طلب مراجعة ونشر الحساب للطلاب'}
              </button>
            ) : null}
          </div>
        );
      })() : null}

        </>
      ) : null}

      {toast ? (
        <div
          className={`rounded-xl px-4 py-3 text-xs font-bold border ${
            toast.ok
              ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
              : 'bg-red-50 dark:bg-red-500/10 border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-300'
          }`}
        >
          {toast.text}
        </div>
      ) : null}

      {view === 'full' ? (
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-[#1F2937] pb-2">
        <button
          type="button"
          onClick={() => setSubTab('requests')}
          className={`rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${
            subTab === 'requests'
              ? 'bg-[#1D4ED8] text-white'
              : 'bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937]'
          }`}
        >
          طلبات الاشتراك ({pendingCount} جديد)
        </button>
        {!isAssistant ? (
          <>
            <button
              type="button"
              onClick={() => setSubTab('offerings')}
              className={`rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${
                subTab === 'offerings'
                  ? 'bg-[#1D4ED8] text-white'
                  : 'bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937]'
              }`}
            >
              المجموعات المعروضة للطلاب ({offerings.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('profile')}
              className={`rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${
                subTab === 'profile'
                  ? 'bg-[#1D4ED8] text-white'
                  : 'bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937]'
              }`}
            >
              إعدادات الظهور في الدليل
            </button>
          </>
        ) : null}
      </div>
      ) : null}

      {subTab === 'requests' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(['PENDING', 'APPROVED', 'REJECTED', 'ALL'] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setReqFilter(k)}
                className={`rounded-full px-3 py-1 text-xs font-bold border ${
                  reqFilter === k
                    ? 'bg-[#1D4ED8] text-white border-transparent'
                    : 'border-slate-200 dark:border-[#1F2937] text-slate-600 dark:text-slate-300'
                }`}
              >
                {k === 'PENDING' ? 'معلقة' : k === 'APPROVED' ? 'مقبولة' : k === 'REJECTED' ? 'مرفوضة' : 'الكل'}
              </button>
            ))}
          </div>

          {filteredRequests.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-8 text-center text-xs text-slate-500">
              لا توجد طلبات اشتراك في هذا القسم حالياً.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredRequests.map((r) => {
                const badge = ENROLLMENT_STATUS_LABEL[r.status];
                return (
                  <div
                    key={r.id}
                    className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-sm text-slate-900 dark:text-white">{r.studentName}</span>
                        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                          {badge.text}
                        </span>
                        <span className="rounded-full bg-slate-100 dark:bg-[#1B253A] px-2 py-0.5 text-[10px] font-bold">
                          {DELIVERY_MODE_LABEL[r.deliveryMode]}
                        </span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-300">
                        المجموعة: <strong>{r.offeringTitle}</strong> • الصف: {r.gradeLevel}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        الهاتف: <span dir="ltr">{r.studentPhone}</span>
                        {r.guardianPhone ? ` • ولي الأمر: ${r.guardianPhone}` : ''}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        {r.forExistingStudent ? (
                          <strong>طالب عندك بالفعل: مجموعة إضافية ضمن اشتراكه الحالي، من غير عمولة</strong>
                        ) : (
                          <>
                            سعر المدرس: <strong>{r.teacherPrice} {curLabel(r.currency)}</strong>
                            {r.platformFee > 0 ? <> • عمولة المنصة: <strong>{r.platformFee} {curLabel(r.currency)}</strong></> : null} • الإجمالي:{' '}
                            <strong>{r.totalAmount} {curLabel(r.currency)}</strong>
                          </>
                        )}
                      </div>
                      {r.paymentRef ? <div className="text-blue-700 dark:text-blue-300">مرجع الدفع: {r.paymentRef}</div> : null}
                      {r.studentNote ? <div className="text-slate-600 dark:text-slate-300">ملاحظة الطالب: {r.studentNote}</div> : null}
                    </div>

                    {r.status === 'PENDING' || r.status === 'AWAITING_PAYMENT' ? (
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleApprove(r)}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-bold disabled:opacity-60"
                        >
                          <Check className="w-4 h-4" />
                          <span>قبول وربط الطالب</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleReject(r)}
                          className="inline-flex items-center gap-1 rounded-xl bg-red-50 dark:bg-red-500/15 text-red-700 dark:text-red-300 px-3 py-2 text-xs font-bold disabled:opacity-60"
                        >
                          <X className="w-4 h-4" />
                          <span>رفض</span>
                        </button>
                      </div>
                    ) : r.status === 'APPROVED' ? (
                      <div className="flex flex-col items-end gap-2 shrink-0">
                        {r.createdJoinCode ? (
                          <div className="text-xs text-emerald-700 dark:text-emerald-300 font-bold" dir="ltr">
                            {r.createdJoinCode}
                          </div>
                        ) : null}
                        {r.studentPhone ? (
                          <button
                            type="button"
                            onClick={() => handleSendWelcomeWhatsApp(r)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-[11px] font-bold"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>إرسال الترحيب والكود واتساب</span>
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {subTab === 'offerings' && !isAssistant ? (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              سعرك بيوصلك كامل. رسوم المنصة {PRICE} ج.م عن كل طالب نشط في الشهر، وأول 30 يوم مجانًا.
            </p>
            <button
              type="button"
              onClick={() => {
                if (editingOffering) resetOfferingForm();
                setShowAddOffering((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] text-white px-3.5 py-2 text-xs font-bold"
            >
              <Plus className="w-4 h-4" />
              <span>إضافة مجموعة للعرض</span>
            </button>
          </div>

          {showAddOffering ? (
            <form
              onSubmit={handleCreateOffering}
              className="rounded-2xl bg-white dark:bg-[#0F172A] border border-[#1D4ED8]/40 p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"
            >
              {editingOffering ? <div className="sm:col-span-2 font-black text-sm">تعديل العرض: {editingOffering.title}</div> : null}
              <input
                required
                value={offTitle}
                onChange={(e) => setOffTitle(e.target.value)}
                placeholder="عنوان العرض (مثال: فيزياء 3 ثانوي — جروب السبت)"
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
              <input
                required
                value={offSubject}
                onChange={(e) => setOffSubject(e.target.value)}
                placeholder="المادة"
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
              <select
                value={offGrade}
                onChange={(e) => setOffGrade(e.target.value)}
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              >
                {gradeOptions.map((group) => {
                  const options = group.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>);
                  return group.title ? <optgroup key={group.title} label={group.title}>{options}</optgroup> : options;
                })}
              </select>
              <select
                value={offMode}
                onChange={(e) => setOffMode(e.target.value as DeliveryMode)}
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              >
                <option value="OFFLINE">حضوري (سنتر)</option>
                <option value="ONLINE">أونلاين</option>
                <option value="HYBRID">أونلاين وحضوري</option>
              </select>
              <select
                value={offCycle}
                onChange={(e) => setOffCycle(e.target.value as BillingCycle)}
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              >
                <option value="MONTHLY">شهري</option>
                <option value="TERM">ترم</option>
                <option value="PER_SESSION">بالحصة</option>
                <option value="COURSE">كورس كامل</option>
              </select>
              {offMode === 'HYBRID' ? (
                <>
                  <input
                    type="number"
                    required
                    min={0}
                    value={offOnlinePrice}
                    onChange={(e) => setOffOnlinePrice(e.target.value)}
                    placeholder={`سعر الأونلاين (${currencyLabel})`}
                    aria-label="سعر اشتراك الأونلاين"
                    className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                  />
                  <input
                    type="number"
                    required
                    min={0}
                    value={offOfflinePrice}
                    onChange={(e) => setOffOfflinePrice(e.target.value)}
                    placeholder={`سعر الحضور بالسنتر (${currencyLabel})`}
                    aria-label="سعر اشتراك الحضور في السنتر"
                    className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                  />
                </>
              ) : (
                <input
                  type="number"
                  required
                  min={0}
                  value={offPrice}
                  onChange={(e) => setOffPrice(e.target.value)}
                  placeholder={offMode === 'ONLINE' ? `سعر الأونلاين (${currencyLabel})` : `سعر الحضور بالسنتر (${currencyLabel})`}
                  aria-label={offMode === 'ONLINE' ? 'سعر اشتراك الأونلاين' : 'سعر اشتراك الحضور في السنتر'}
                  className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                />
              )}
              <input
                type="number"
                min={0}
                value={offSeats}
                onChange={(e) => setOffSeats(e.target.value)}
                placeholder="عدد المقاعد (0 = غير محدود)"
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
              {existingGroups.length > 0 ? (
                <select
                  value={existingGroups.includes(offGroupName) ? offGroupName : offGroupName ? '__new__' : ''}
                  onChange={(e) => setOffGroupName(e.target.value === '__new__' ? ' ' : e.target.value)}
                  aria-label="المجموعة التي سينضم لها الطالب"
                  className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                >
                  <option value="">اعرض مجموعة موجودة عندي...</option>
                  {existingGroups.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                  <option value="__new__">مجموعة جديدة (اكتب اسمها)</option>
                </select>
              ) : null}
              {existingGroups.length === 0 || (offGroupName !== '' && !existingGroups.includes(offGroupName)) ? (
                <input
                  value={offGroupName.trim() === '' ? '' : offGroupName}
                  onChange={(e) => setOffGroupName(e.target.value)}
                  placeholder="اسم المجموعة الجديدة عند قبول الطالب"
                  className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                />
              ) : null}
              <input
                value={offSchedule}
                onChange={(e) => setOffSchedule(e.target.value)}
                placeholder="المواعيد (مثال: السبت والثلاثاء 4 عصراً)"
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
              <input
                value={offLocation}
                onChange={(e) => setOffLocation(e.target.value)}
                placeholder="المكان أو منصة البث (مثال: سنتر النور / Jitsi)"
                className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
              <div className="sm:col-span-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddOffering(false);
                    if (editingOffering) resetOfferingForm();
                  }}
                  className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-xl bg-[#1D4ED8] text-white px-5 py-2 font-bold disabled:opacity-60"
                >
                  {editingOffering ? 'حفظ التعديل' : 'حفظ العرض'}
                </button>
              </div>
            </form>
          ) : null}

          {offerings.length > 0 && !published && !loading ? (
            <p role="status" className="rounded-2xl border p-4 text-xs font-bold bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30 text-amber-900 dark:text-amber-200">
              {profile?.listingStatus === 'PENDING_REVIEW' ? OFFER_WAITING : 'عروضك محفوظة ومش ظاهرة للطلاب. اطلب مراجعة ونشر الحساب من فوق، وهتظهر بعد موافقة الإدارة.'}
            </p>
          ) : null}
          {offerings.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-8 text-center text-xs text-slate-500">
              لم تضف أي مجموعات للعرض في الدليل بعد.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {offerings.map((off) => (
                <div
                  key={off.id}
                  className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="font-black text-sm">{off.title}</div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {off.subject} • {off.gradeLevel} • {DELIVERY_MODE_LABEL[off.deliveryMode]}
                    </div>
                    <div>
                      {off.deliveryMode === 'HYBRID' && (off.onlinePrice || off.offlinePrice) ? (
                        <>
                          <strong>أونلاين: {off.onlinePrice ?? off.price} {curLabel(off.currency)}</strong>
                          {' • '}
                          <strong>سنتر: {off.offlinePrice ?? off.price} {curLabel(off.currency)}</strong>
                          {' / '}{BILLING_CYCLE_LABEL[off.billingCycle]}
                        </>
                      ) : (
                        <>
                          <strong>{off.price} {curLabel(off.currency)}</strong> / {BILLING_CYCLE_LABEL[off.billingCycle]}
                        </>
                      )}
                      {off.seatsTotal > 0 ? ` • مقاعد محجوزة: ${off.seatsTaken}/${off.seatsTotal}` : ''}
                    </div>
                  </div>
                  <div className="flex shrink-0">
                    <button
                      type="button"
                      onClick={() => openOfferingEdit(off)}
                      className="min-w-11 min-h-11 flex items-center justify-center text-[#1D4ED8] dark:text-[#60A5FA] hover:bg-blue-50 dark:hover:bg-blue-500/10 rounded-lg"
                      title="تعديل"
                      aria-label={`تعديل ${off.title}`}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingAction({ kind: 'deleteOffering', offeringId: off.id })}
                      className="min-w-11 min-h-11 flex items-center justify-center text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-lg"
                      title="حذف"
                      aria-label={`حذف ${off.title}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {subTab === 'earnings' && !isAssistant ? (
        (() => {
          const approved = requests.filter((r) => r.status === 'APPROVED');
          let grossSales = 0;
          let onlineCollected = 0;
          let offlineFeeDue = 0;
          for (const r of approved) {
            if (!r.forExistingStudent) grossSales += Number(r.teacherPrice || 0);
            const isOnline = ['INSTAPAY', 'WALLET_TRANSFER', 'ONLINE_GATEWAY'].includes(r.paymentMethod);
            if (isOnline && r.paymentStatus === 'PAID') {
              onlineCollected += Number(r.teacherNetAmount ?? r.teacherPrice ?? 0);
            } else if (!isOnline && r.commissionStatus === 'UNPAID') {
              offlineFeeDue += Number(r.platformFee || 0);
            }
          }
          const paidOut = payouts.filter((p) => p.status === 'PAID').reduce((s, p) => s + Number(p.amount || 0), 0);
          const pendingPayout = payouts.filter((p) => p.status === 'PENDING').reduce((s, p) => s + Number(p.amount || 0), 0);
          const offsetTotal = payouts
            .filter((p) => p.status === 'PAID' || p.status === 'PENDING')
            .reduce((s, p) => s + Number((p as { offsetCommissionAmount?: number }).offsetCommissionAmount || 0), 0);
          const rawAvailable = Math.max(0, onlineCollected - paidOut - pendingPayout - offsetTotal);
          const debtLimit = Math.max(0, Number(settings.offlineCommissionLimit ?? 300) || 0);
          const isSuspended = Boolean(profile?.commissionSuspended) || (debtLimit > 0 && offlineFeeDue >= debtLimit);
          const available = Math.max(0, rawAvailable - offlineFeeDue);

          return (
            <div className="space-y-4">
              {offlineFeeDue > 0 ? (
                <div
                  role="alert"
                  className={`rounded-2xl border p-4 text-xs leading-relaxed space-y-1.5 ${
                    isSuspended
                      ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-800 dark:text-red-200'
                      : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/50 text-amber-900 dark:text-amber-200'
                  }`}
                >
                  <div className="font-black text-sm">
                    {isSuspended
                      ? 'تم إيقاف استقبال طلبات الاشتراك الجديدة مؤقتاً بسبب مديونية عمولات الدفع النقدي'
                      : 'تنبيه: لديك عمولات دفع نقدي (سنتر) مستحقة للمنصة'}
                  </div>
                  <p>
                    المستحق الحالي: <strong>{offlineFeeDue} {currencyLabel}</strong>
                    {debtLimit > 0 ? ` من الحد المسموح (${debtLimit} ${currencyLabel})` : ''}.
                    {rawAvailable > 0
                      ? ` عند طلب سحب أرباح الأونلاين سيتم خصمها تلقائياً (مقاصة تلقائية).`
                      : ' يرجى سداد المستحق عبر التحويل وإبلاغ الإدارة لتحديث الحالة.'}
                  </p>
                  {settings.instapay || settings.vodafoneCash ? (
                    <div className="flex flex-wrap gap-3 pt-1 font-bold">
                      {settings.instapay ? <span dir="ltr">InstaPay: {settings.instapay}</span> : null}
                      {settings.vodafoneCash ? <span dir="ltr">Vodafone Cash: {settings.vodafoneCash}</span> : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4">
                  <div className="text-xs text-slate-500">إجمالي مبيعات الدليل</div>
                  <div className="text-xl font-black text-slate-900 dark:text-white mt-1">
                    {grossSales} {currencyLabel}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-[#1D4ED8]/40 p-4">
                  <div className="text-xs text-slate-500">المتاح للسحب الآن</div>
                  <div className="text-xl font-black text-[#1D4ED8] dark:text-[#60A5FA] mt-1">
                    {available} {currencyLabel}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4">
                  <div className="text-xs text-slate-500">تم تحويله سابقاً</div>
                  <div className="text-xl font-black text-emerald-600 mt-1">
                    {paidOut} {currencyLabel}
                  </div>
                </div>
                <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4">
                  <div className="text-xs text-slate-500">عمولات أوفلاين مستحقة</div>
                  <div className="text-xl font-black text-amber-600 mt-1">
                    {offlineFeeDue} {currencyLabel}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  طلبات السحب المعلقة حالياً: <strong>{pendingPayout} {currencyLabel}</strong>
                  {offlineFeeDue > 0 && rawAvailable > 0 ? (
                    <> • خصم مقاصة عمولات الكاش: <strong className="text-amber-600">-{Math.min(rawAvailable, offlineFeeDue)} {currencyLabel}</strong></>
                  ) : null}
                </p>
                <button
                  type="button"
                  disabled={available <= 0}
                  onClick={() => {
                    setPayoutAmount(String(available));
                    setPayoutNote('');
                    setShowPayoutModal(true);
                  }}
                  className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 text-white px-4 py-2 text-xs font-bold"
                >
                  طلب سحب أرباح
                </button>
              </div>

              <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead className="bg-slate-50 dark:bg-[#1B253A] text-slate-500">
                    <tr>
                      <th className="p-3">المبلغ</th>
                      <th className="p-3">الطريقة</th>
                      <th className="p-3">الحساب / الرقم</th>
                      <th className="p-3">الحالة</th>
                      <th className="p-3">مرجع التحويل / ملاحظة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1F2937]">
                    {payouts.map((p) => {
                      const b = PAYOUT_STATUS_LABEL[p.status];
                      return (
                        <tr key={p.id}>
                          <td className="p-3 font-black">
                            {p.amount} {curLabel(p.currency)}
                          </td>
                          <td className="p-3">{PAYOUT_METHOD_LABEL[p.method]}</td>
                          <td className="p-3" dir="ltr">
                            {p.destination}
                          </td>
                          <td className="p-3">
                            <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${b.cls}`}>{b.text}</span>
                          </td>
                          <td className="p-3 text-slate-500">{p.transferRef || p.adminNote || '—'}</td>
                        </tr>
                      );
                    })}
                    {payouts.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-8 text-center text-slate-500">
                          لا توجد طلبات سحب أرباح سابقة بعد.
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
              </div>

              {showPayoutModal ? (
                <div
                  dir="rtl"
                  className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
                  onClick={() => setShowPayoutModal(false)}
                >
                  <form
                    onClick={(e) => e.stopPropagation()}
                    onSubmit={(e) => {
                      e.preventDefault();
                      setBusy(true);
                      setToast(null);
                      void requestTeacherPayoutApi({
                        amount: Number(payoutAmount),
                        method: payoutMethod,
                        destination: payoutDestination,
                        currency: settings.currency,
                        note: payoutNote,
                      })
                        .then(() => {
                          setShowPayoutModal(false);
                          setToast({ ok: true, text: 'تم إرسال طلب سحب الأرباح لإدارة المنصة بنجاح' });
                          return loadAll();
                        })
                        .catch((err: unknown) => {
                          setToast({ ok: false, text: err instanceof Error ? err.message : 'تعذر إرسال طلب السحب' });
                        })
                        .finally(() => setBusy(false));
                    }}
                    className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] shadow-2xl p-5 space-y-3 text-xs"
                  >
                    <DialogGuard onClose={() => setShowPayoutModal(false)} />
                    <h3 className="text-base font-black text-slate-900 dark:text-white">طلب سحب أرباح</h3>
                    <div>
                      <label className="font-bold block mb-1">المبلغ المطلوب ({currencyLabel}) — المتاح {available}</label>
                      <input
                        type="number"
                        required
                        min={1}
                        max={available}
                        value={payoutAmount}
                        onChange={(e) => setPayoutAmount(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                    <div>
                      <label className="font-bold block mb-1">طريقة الاستلام</label>
                      <select
                        value={payoutMethod}
                        onChange={(e) => setPayoutMethod(e.target.value as PayoutMethod)}
                        className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                      >
                        <option value="INSTAPAY">InstaPay</option>
                        <option value="WALLET">محفظة إلكترونية (Vodafone Cash وغيرها)</option>
                        <option value="BANK_TRANSFER">تحويل بنكي</option>
                      </select>
                    </div>
                    <div>
                      <label className="font-bold block mb-1">رقم المحفظة / حساب InstaPay / رقم الحساب</label>
                      <input
                        required
                        dir="ltr"
                        value={payoutDestination}
                        onChange={(e) => setPayoutDestination(e.target.value)}
                        placeholder="example@instapay أو 010..."
                        className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                    <div>
                      <label className="font-bold block mb-1">ملاحظة اختيارية</label>
                      <textarea
                        rows={2}
                        value={payoutNote}
                        onChange={(e) => setPayoutNote(e.target.value)}
                        className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                    <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#1F2937]">
                      <button
                        type="button"
                        onClick={() => setShowPayoutModal(false)}
                        className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold"
                      >
                        إلغاء
                      </button>
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-4 py-2 font-bold disabled:opacity-60"
                      >
                        {busy ? 'جارٍ الإرسال...' : 'إرسال طلب السحب'}
                      </button>
                    </div>
                  </form>
                </div>
              ) : null}
            </div>
          );
        })()
      ) : null}

      {subTab === 'online_payments' && !isAssistant ? (
        <TeacherPaymentsSection teacherId={teacherId} />
      ) : null}

      {subTab === 'profile' && !isAssistant ? (
        <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-5 space-y-4 text-xs">
          {profile?.reviewNote ? (
            <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-3 text-amber-900 dark:text-amber-200">
              ملاحظة إدارة المنصة: {profile.reviewNote}
            </div>
          ) : null}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="font-bold block mb-1">اسم الظهور في الدليل</label>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="font-bold block mb-1">رقم هاتفك / واتساب للتأكيد (01xxxxxxxxx)</label>
              <input
                dir="ltr"
                value={teacherPhone}
                onChange={(e) => setTeacherPhone(e.target.value)}
                placeholder="01012345678"
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 text-right outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="font-bold block mb-1">المواد (افصل بفاصلة)</label>
              <input
                value={subjectsText}
                onChange={(e) => setSubjectsText(e.target.value)}
                placeholder="مثال: فيزياء، رياضيات"
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div>
            <label className="font-bold block mb-1">نبذة عنك</label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="اكتب خبرتك وطريقة الشرح والمميزات..."
              className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
            />
          </div>

          <div>
            <label className="font-bold block mb-1.5">نظام التدريس</label>
            <div className="flex gap-2">
              {(['OFFLINE', 'ONLINE'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => toggleMode(m)}
                  className={`rounded-xl px-4 py-2 font-bold border transition ${
                    serviceModes.includes(m)
                      ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
                      : 'border-slate-300 dark:border-[#1F2937]'
                  }`}
                >
                  {m === 'ONLINE' ? 'أونلاين' : 'حضوري / سنتر'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="font-bold block mb-1.5">الصفوف الدراسية</label>
            <div className="space-y-3">
              {gradeOptions.map((group) => (
                <div key={group.title} role="group" aria-label={group.title || 'إعدادي وأولى ثانوي'}>
                  {group.title ? <div className="mb-1.5 text-slate-600 dark:text-slate-300">{group.title}</div> : null}
                  <div className="flex flex-wrap gap-2">
                    {group.options.map((o) => (
                      <button
                        key={o.value}
                        type="button"
                        aria-pressed={gradeLevels.includes(o.value)}
                        onClick={() => toggleGrade(o.value)}
                        className={`min-h-11 rounded-2xl px-3 py-1 font-bold border text-start ${
                          gradeLevels.includes(o.value)
                            ? 'bg-[#1D4ED8] text-white border-transparent'
                            : 'border-slate-300 dark:border-[#1F2937]'
                        }`}
                      >
                        {group.title ? o.label.replace(/^[^(]*\((?:بكالوريا - )?(.*)\)$/, '$1') : o.label}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="font-bold block mb-1">المحافظة</label>
              <select
                value={governorate}
                onChange={(e) => setGovernorate(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              >
                {EGYPT_GOVERNORATES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="font-bold block mb-1">المدينة / الحي</label>
              <input
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="مثال: مدينة نصر"
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div>
              <label className="font-bold block mb-1">اسم السنتر (للأوفلاين)</label>
              <input
                value={centerName}
                onChange={(e) => setCenterName(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50/70 dark:bg-[#1B253A]/60 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-slate-800 dark:text-white">موقع السنتر على الخريطة (اختياري — للظهور ضمن الأقرب للطلاب)</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  أضف موقع السنتر أو أقرب معلم رئيسي فقط وليس عنوان سكنك الخاص. يتم تقريب الإحداثيات لحماية الخصوصية.
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={locBusy}
                  onClick={() => {
                    if (!navigator.geolocation) {
                      setToast({ ok: false, text: 'متصفحك لا يدعم تحديد الموقع الجغرافي' });
                      return;
                    }
                    setLocBusy(true);
                    navigator.geolocation.getCurrentPosition(
                      (pos) => {
                        setLocationLat(roundCoord(pos.coords.latitude));
                        setLocationLng(roundCoord(pos.coords.longitude));
                        setToast({ ok: true, text: 'تم التقاط موقع السنتر الحالي — لا تنسَ الضغط على حفظ التعديلات.' });
                        setLocBusy(false);
                      },
                      () => {
                        setToast({ ok: false, text: 'تعذر الوصول للموقع. اسمح بالإذن أو الصق رابط Google Maps.' });
                        setLocBusy(false);
                      },
                      { enableHighAccuracy: false, timeout: 10000 }
                    );
                  }}
                  className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-3 py-1.5 font-bold disabled:opacity-60"
                >
                  {locBusy ? 'جارٍ التحديد...' : 'استخدام موقعي الحالي'}
                </button>
                {locationLat !== null && locationLng !== null ? (
                  <button
                    type="button"
                    onClick={() => {
                      setLocationLat(null);
                      setLocationLng(null);
                      setMapsUrlInput('');
                    }}
                    className="rounded-xl border border-red-300 dark:border-red-500/40 text-red-600 dark:text-red-300 px-2.5 py-1.5 font-bold"
                  >
                    مسح
                  </button>
                ) : null}
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                dir="ltr"
                value={mapsUrlInput}
                onChange={(e) => setMapsUrlInput(e.target.value)}
                placeholder="أو الصق رابط Google Maps أو الإحداثيات مثل: 30.0444, 31.2357"
                className="flex-1 rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white dark:bg-[#0B1120] px-3 py-2 text-xs outline-none focus:border-[#1D4ED8]"
              />
              <button
                type="button"
                onClick={() => {
                  const pt = parseLatLngFromMapsUrl(mapsUrlInput);
                  if (!pt) {
                    setToast({ ok: false, text: 'تعذر استخراج الإحداثيات من الرابط — تأكد أنه رابط Google Maps يحتوي على @lat,lng أو اكتب الإحداثيات مباشرة.' });
                    return;
                  }
                  setLocationLat(pt.lat);
                  setLocationLng(pt.lng);
                  setToast({ ok: true, text: `تم تحديد الموقع بنجاح (${pt.lat}, ${pt.lng}) — اضغط حفظ التعديلات.` });
                }}
                className="rounded-xl border border-[#1D4ED8] text-[#1D4ED8] dark:text-[#60A5FA] px-3 py-2 font-bold hover:bg-[#1D4ED8]/10"
              >
                استخراج الإحداثيات
              </button>
            </div>
            {locationLat !== null && locationLng !== null ? (
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-emerald-700 dark:text-emerald-300 font-bold">
                <span dir="ltr">الإحداثيات المحفوظة: {locationLat}, {locationLng}</span>
                <a
                  href={buildDirectionsUrl(locationLat, locationLng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[#1D4ED8] dark:text-[#60A5FA] underline"
                >
                  معاينة على Google Maps
                </a>
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <p className="sm:col-span-2 text-slate-600 dark:text-slate-300">
              الدليل بيعرض للطالب أقل سعر من مجموعاتك المفتوحة، ومنصة البث المكتوبة في «المكان أو منصة البث» عند كل مجموعة. الأسعار هنا تقديرية للمراجعة.
            </p>
            {serviceModes.includes('ONLINE') ? (
              <div>
                <label className="font-bold block mb-1">سعر الاشتراك الشهري — أونلاين ({currencyLabel})</label>
                <input
                  type="number"
                  min={0}
                  value={onlineMonthlyFee}
                  onChange={(e) => setOnlineMonthlyFee(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                />
              </div>
            ) : null}
            {serviceModes.includes('OFFLINE') ? (
              <div>
                <label className="font-bold block mb-1">سعر الاشتراك الشهري — حضوري بالسنتر ({currencyLabel})</label>
                <input
                  type="number"
                  min={0}
                  value={offlineMonthlyFee}
                  onChange={(e) => setOfflineMonthlyFee(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                />
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-3 border-t border-slate-100 dark:border-[#1F2937]">
            {profile?.listingStatus !== 'HIDDEN' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveProfile('HIDDEN')}
                className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold disabled:opacity-60"
              >
                إخفاء من الدليل
              </button>
            ) : null}
            {profile?.listingStatus === 'PUBLISHED' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveProfile('PUBLISHED')}
                className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-5 py-2 font-bold disabled:opacity-60"
              >
                حفظ التعديلات (منشور مباشرة)
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveProfile('DRAFT')}
                  className="rounded-xl border border-[#1D4ED8] text-[#1D4ED8] px-4 py-2 font-bold disabled:opacity-60"
                >
                  حفظ كمسودة
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveProfile('PENDING_REVIEW')}
                  className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-5 py-2 font-bold disabled:opacity-60"
                >
                  إرسال لموافقة الإدارة للنشر (مرة واحدة)
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}

      {pendingAction ? (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPendingAction(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] shadow-2xl p-5 space-y-4 text-xs"
          >
              <DialogGuard onClose={() => setPendingAction(null)} />
            {pendingAction.kind === 'approve' ? (
              <>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  قبول وربط الطالب: {pendingAction.request.studentName}
                </h3>
                <div>
                  <label className="font-bold block mb-1 text-slate-700 dark:text-slate-300">
                    رسالة اختيارية للطالب
                  </label>
                  <textarea
                    rows={2}
                    value={modalText}
                    onChange={(e) => setModalText(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                  />
                </div>
                {candidates.length ? (
                  <div>
                    <label htmlFor="approve-link" className="font-bold block mb-1 text-slate-700 dark:text-slate-300">
                      الطالب ده متسجل عندك قبل كده؟
                    </label>
                    <select
                      id="approve-link"
                      value={linkStudentId}
                      onChange={(e) => setLinkStudentId(e.target.value)}
                      className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-3 py-2"
                    >
                      <option value="">لا، ده طالب جديد</option>
                      {candidates.map((c) => (
                        <option key={c.id} value={c.id}>
                          أيوه، هو {c.fullName} ({groupsLabel(c)})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={modalPaidNow}
                    onChange={(e) => setModalPaidNow(e.target.checked)}
                  />
                  <span>تم سداد الاشتراك بالفعل (تسجيل الحالة كمدفوع)</span>
                </label>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#1F2937]">
                  <button
                    type="button"
                    onClick={() => setPendingAction(null)}
                    className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void confirmApprove(pendingAction.request, modalText, modalPaidNow)}
                    className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-4 py-2 font-bold disabled:opacity-60"
                  >
                    {busy ? 'جارٍ القبول...' : 'تأكيد القبول والربط'}
                  </button>
                </div>
              </>
            ) : pendingAction.kind === 'reject' ? (
              <>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  رفض طلب الاشتراك: {pendingAction.request.studentName}
                </h3>
                <div>
                  <label className="font-bold block mb-1 text-slate-700 dark:text-slate-300">
                    سبب الرفض (سيظهر للطالب)
                  </label>
                  <textarea
                    rows={2}
                    value={modalText}
                    onChange={(e) => setModalText(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#1F2937]">
                  <button
                    type="button"
                    onClick={() => setPendingAction(null)}
                    className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void confirmReject(pendingAction.request, modalText)}
                    className="rounded-xl bg-red-600 hover:bg-red-700 text-white px-4 py-2 font-bold disabled:opacity-60"
                  >
                    {busy ? 'جارٍ الرفض...' : 'تأكيد الرفض'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3 className="text-base font-black text-slate-900 dark:text-white">تأكيد حذف العرض</h3>
                <p className="text-slate-600 dark:text-slate-300">
                  هل أنت متأكد من حذف هذا العرض من الدليل؟ لن تتأثر بيانات الطلاب المقبولين مسبقاً.
                </p>
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-[#1F2937]">
                  <button
                    type="button"
                    onClick={() => setPendingAction(null)}
                    className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold"
                  >
                    إلغاء
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setBusy(true);
                      void deletePublicOffering(pendingAction.offeringId)
                        .then(() => {
                          setPendingAction(null);
                          return loadAll();
                        })
                        .finally(() => setBusy(false));
                    }}
                    className="rounded-xl bg-red-600 hover:bg-red-700 text-white px-4 py-2 font-bold disabled:opacity-60"
                  >
                    حذف العرض
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
