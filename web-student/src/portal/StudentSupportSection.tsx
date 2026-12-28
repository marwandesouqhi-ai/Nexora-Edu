import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { DialogGuard } from '../components/DialogGuard';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ImagePlus,
  LifeBuoy,
  Loader2,
  Send,
  Trash2,
} from 'lucide-react';
import { db } from '../lib/firebase';
import type { Person } from '../lib/accountApi';
import { accountCard } from '../components/AccountShell';

type TicketCategory = 'TECHNICAL' | 'ACCOUNT' | 'ATTENDANCE_QR' | 'SUBSCRIPTION' | 'OTHER';
type TicketStatus = 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';

interface StudentTicket {
  id: string;
  subject: string;
  description: string;
  category: TicketCategory;
  status: TicketStatus;
  ownerReply?: string | null;
  teacherName?: string | null;
  affiliatedTeacherName?: string | null;
  attachmentDataUrl?: string | null;
  attachmentName?: string | null;
  createdAt?: Timestamp | null;
}

interface ProfileContacts {
  displayName?: string;
  phone?: string;
  parentPhone?: string;
}

const CATEGORIES: { value: TicketCategory; label: string }[] = [
  { value: 'TECHNICAL', label: 'مشكلة تقنية' },
  { value: 'ACCOUNT', label: 'الحساب والدخول' },
  { value: 'ATTENDANCE_QR', label: 'الحضور وبطاقة QR' },
  { value: 'SUBSCRIPTION', label: 'الاشتراكات والمدفوعات' },
  { value: 'OTHER', label: 'شكوى أو استفسار آخر' },
];

const STATUS_META: Record<TicketStatus, { label: string; cls: string }> = {
  OPEN: {
    label: 'مفتوحة',
    cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  },
  IN_PROGRESS: {
    label: 'قيد المعالجة',
    cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300',
  },
  RESOLVED: {
    label: 'تم الحل',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  },
};

const inputCls =
  'w-full px-3.5 py-2.5 rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-base sm:text-sm text-[var(--text-main)] placeholder:text-slate-500 dark:placeholder:text-slate-400 outline-none focus:border-[var(--accent-border)] focus-visible:ring-2 focus-visible:ring-[var(--accent)]/40 transition';

const shortId = (id: string) => id.slice(0, 8).toUpperCase();

function formatTicketDate(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '';
  try {
    return ts.toDate().toLocaleDateString('ar-EG-u-nu-latn', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/** Compresses a screenshot to a small WebP/JPEG data URL under ~150 KB for Firestore storage. */
async function compressScreenshot(file: File): Promise<{ dataUrl: string; name: string }> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    throw new Error('يُرجى اختيار صورة بصيغة JPG أو PNG أو WebP فقط.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('حجم الصورة كبير جداً (الحد الأقصى 15 ميجابايت).');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('تعذر قراءة الصورة، جرّب صورة أخرى.');
  }

  const probe = document.createElement('canvas');
  probe.width = probe.height = 1;
  const mime = probe.toDataURL('image/webp').startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';

  let maxSide = 1280;
  try {
    for (let step = 0; step < 7; step++) {
      const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('المتصفح لا يدعم معالجة الصور.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(bitmap, 0, 0, width, height);

      for (const quality of [0.76, 0.65, 0.52]) {
        const dataUrl = canvas.toDataURL(mime, quality);
        if (dataUrl.length <= 200_000) {
          return { dataUrl, name: file.name.slice(0, 120) };
        }
      }
      maxSide = Math.round(maxSide * 0.8);
    }
  } finally {
    bitmap.close();
  }

  throw new Error('الصورة كبيرة جداً حتى بعد الضغط، اختر صورة أصغر.');
}

function createdAtMs(t: StudentTicket): number {
  return t.createdAt && typeof t.createdAt.toMillis === 'function' ? t.createdAt.toMillis() : 0;
}

export function StudentSupportSection({ user, person, studentCode }: { user: User; person?: Person | null; /** The student's own code; empty for a parent. */ studentCode?: string }) {
  const [tickets, setTickets] = useState<StudentTicket[] | null>(null);
  const [ticketsFailed, setTicketsFailed] = useState(false);
  const [profile, setProfile] = useState<ProfileContacts>({});
  const [category, setCategory] = useState<TicketCategory>('TECHNICAL');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [attachment, setAttachment] = useState<{ dataUrl: string; name: string } | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [previewImg, setPreviewImg] = useState<string | null>(null);

  const records = person?.records ?? [];

  useEffect(() => {
    if (!selectedTeacherId && records.length > 0) {
      setSelectedTeacherId(records[0].teacherId);
    }
  }, [records, selectedTeacherId]);

  const loadTickets = useCallback(async () => {
    try {
      const q = query(
        collection(db, 'support_tickets'),
        where('reporterUid', '==', user.uid),
        limit(30)
      );
      const snap = await getDocs(q);
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<StudentTicket, 'id'>) }))
        .sort((a, b) => createdAtMs(b) - createdAtMs(a));
      setTickets(list);
      setTicketsFailed(false);
    } catch {
      setTicketsFailed(true); // a list already on screen stays
    }
  }, [user.uid]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  // Pull registered phone / parentPhone silently from user profile (Auth/Firestore)
  useEffect(() => {
    let alive = true;
    const loadProfile = async () => {
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (!alive || !snap.exists()) return;
        const d = snap.data() as Record<string, unknown>;
        const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
        setProfile({
          displayName: str(d.displayName) || str(d.fullName),
          phone: str(d.phone) || str(d.whatsappPhone) || str(d.phoneNumber),
          parentPhone: str(d.parentPhone) || str(d.guardianPhone),
        });
      } catch {
        // profile doc may not exist; fall back to Firebase Auth fields
      }
    };
    void loadProfile();
    return () => {
      alive = false;
    };
  }, [user.uid]);

  const onFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setCompressing(true);
    try {
      const compressed = await compressScreenshot(file);
      setAttachment(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إرفاق الصورة.');
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const cleanSubject = subject.trim();
    const cleanDesc = description.trim();
    if (cleanSubject.length < 3) {
      setError('اكتب عنواناً مختصراً للمشكلة (3 أحرف على الأقل).');
      return;
    }
    if (cleanDesc.length < 5) {
      setError('اشرح المشكلة أو الشكوى بوضوح (5 أحرف على الأقل).');
      return;
    }

    const activeRecord =
      records.find((r) => r.teacherId === selectedTeacherId) ?? records[0] ?? null;
    const senderName = (
      person?.name ||
      profile.displayName ||
      user.displayName ||
      user.email?.split('@')[0] ||
      'طالب Nexora Edu'
    ).slice(0, 80);
    const autoPhone = profile.phone || user.phoneNumber || null;
    const autoParentPhone = profile.parentPhone || null;
    const groupName = activeRecord?.groups?.[0]?.name || null;

    setSubmitting(true);
    try {
      const ticketRef = doc(collection(db, 'support_tickets'));
      await setDoc(ticketRef, {
        // Existing required fields (backward-compatible with rules & admin)
        reporterUid: user.uid,
        reporterName: senderName,
        reporterEmail: (user.email || '').slice(0, 120),
        reporterRole: person && !person.self ? 'GUARDIAN' : 'STUDENT',
        affiliatedTeacherId: activeRecord?.teacherId || null,
        affiliatedTeacherName: activeRecord?.teacherName?.slice(0, 80) || null,
        affiliatedStudentName: senderName,
        affiliatedGroupName: groupName ? groupName.slice(0, 60) : null,
        // Extended student-support fields (auto-filled from Auth/Profile)
        senderRole: 'student',
        senderId: user.uid,
        studentUid: user.uid,
        senderName,
        whatsappPhone: autoPhone ? autoPhone.slice(0, 30) : null,
        phone: autoPhone ? autoPhone.slice(0, 30) : null,
        parentPhone: autoParentPhone ? autoParentPhone.slice(0, 30) : null,
        teacherId: activeRecord?.teacherId || null,
        teacherName: activeRecord?.teacherName?.slice(0, 100) || null,
        studentCode: studentCode?.slice(0, 40) || null,
        attachmentDataUrl: attachment?.dataUrl || null,
        attachmentName: attachment?.name || null,
        // Ticket content
        category,
        subject: cleanSubject.slice(0, 120),
        description: cleanDesc.slice(0, 2000),
        status: 'OPEN',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      setSubject('');
      setDescription('');
      setCategory('TECHNICAL');
      setAttachment(null);
      setSuccess(`تم إرسال طلبك بنجاح برقم #${shortId(ticketRef.id)}. يمكنك متابعة الرد هنا.`);
      await loadTickets();
    } catch {
      setError('تعذر إرسال التذكرة حالياً. تأكد من الاتصال بالإنترنت وحاول مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  const displayName = person?.name || profile.displayName || user.displayName || user.email || 'حساب الطالب';
  const displayPhone = profile.phone || user.phoneNumber || null;

  return (
    <div className="space-y-4">
      {/* New Ticket Form */}
      <section className={`${accountCard} space-y-4`} aria-label="تقديم شكوى أو طلب دعم فني">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
            <LifeBuoy className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-black text-base">الدعم الفني / تقديم شكوى</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              يتم إرفاق بيانات حسابك تلقائياً دون الحاجة لكتابتها، وسيتابع معك فريق الدعم هنا أو عبر واتساب.
            </p>
          </div>
        </div>

        {/* Auto-filled info summary chip */}
        <div className="rounded-xl bg-[var(--glass-bg-soft)] border border-[var(--glass-border)] px-3.5 py-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-600 dark:text-slate-300">
          <span>
            المرسل: <strong className="text-[var(--text-main)]">{displayName}</strong>
          </span>
          {displayPhone ? (
            <span dir="ltr" className="font-mono">
              {displayPhone}
            </span>
          ) : null}
          {studentCode ? (
            <span dir="ltr" className="font-mono text-[var(--accent)] font-bold">
              {studentCode}
            </span>
          ) : null}
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-slate-600 dark:text-slate-300">نوع الطلب</span>
              <select
                className={inputCls}
                value={category}
                onChange={(e) => setCategory(e.target.value as TicketCategory)}
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            {records.length > 1 ? (
              <label className="block space-y-1">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">المدرس / المجموعة (اختياري)</span>
                <select
                  className={inputCls}
                  value={selectedTeacherId}
                  onChange={(e) => setSelectedTeacherId(e.target.value)}
                >
                  {records.map((r) => (
                    <option key={r.teacherId} value={r.teacherId}>
                      {r.teacherName}
                      {r.subject ? ` - ${r.subject}` : ''}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">عنوان المشكلة</span>
            <input
              type="text"
              className={inputCls}
              value={subject}
              maxLength={120}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="مثال: مشكلة في فتح الامتحان أو ظهور الحضور"
              required
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">تفاصيل المشكلة أو الشكوى</span>
            <textarea
              className={`${inputCls} min-h-[110px] resize-y`}
              value={description}
              maxLength={2000}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="اكتب وصفاً واضحاً لما حدث حتى نساعدك بأسرع وقت..."
              required
            />
          </label>

          {/* Optional Screenshot Attachment */}
          <div className="space-y-2">
            <span className="block text-xs font-bold text-slate-600 dark:text-slate-300">
              صورة / سكرين شوت للمشكلة (اختياري)
            </span>
            {attachment ? (
              <div className="flex items-center gap-3 p-2.5 rounded-xl bg-[var(--glass-bg-soft)] border border-[var(--glass-border)]">
                <img
                  src={attachment.dataUrl}
                  alt="معاينة المرفق"
                  className="w-16 h-16 rounded-lg object-cover border border-[var(--glass-border)] cursor-pointer shrink-0"
                  onClick={() => setPreviewImg(attachment.dataUrl)}
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold truncate">{attachment.name}</div>
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400">تم تجهيز الصورة للإرسال</div>
                </div>
                <button
                  type="button"
                  onClick={() => setAttachment(null)}
                  className="min-w-9 min-h-9 rounded-lg flex items-center justify-center text-red-500 hover:bg-red-500/10 cursor-pointer"
                  aria-label="حذف الصورة المرفقة"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <label className="flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-dashed border-[var(--glass-border)] bg-[var(--glass-bg-soft)] text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-[var(--accent-border)] hover:text-[var(--accent)] cursor-pointer transition">
                {compressing ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4" />}
                <span>{compressing ? 'جارٍ تجهيز الصورة...' : 'إرفاق صورة أو سكرين شوت (JPG / PNG / WebP)'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={compressing || submitting}
                  onChange={(e) => void onFileChange(e)}
                />
              </label>
            )}
          </div>

          {error ? (
            <div
              role="alert"
              className="flex items-center gap-2 p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-xs font-bold text-red-600 dark:text-red-300"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          {success ? (
            <div
              role="status"
              className="flex items-center gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-xs font-bold text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{success}</span>
            </div>
          ) : null}

          <button
            type="submit"
            disabled={submitting || compressing}
            className="w-full min-h-11 px-5 rounded-xl accent-btn text-sm font-black flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span>{submitting ? 'جارٍ الإرسال...' : 'إرسال طلب الدعم'}</span>
          </button>
        </form>
      </section>

      {/* My Tickets History */}
      <section className={`${accountCard} space-y-3`} aria-label="تذاكري السابقة">
        <h3 className="font-black text-sm flex items-center gap-2">
          <Clock className="w-4 h-4 text-[var(--accent)]" />
          طلباتي السابقة وردود فريق الدعم
        </h3>

        {ticketsFailed ? (
          <div role="alert" className="py-4 text-center text-xs text-red-700 dark:text-red-300 space-y-2">
            <p className="font-bold">تعذر تحميل طلبات الدعم.</p>
            <button type="button" onClick={() => void loadTickets()} className="min-h-11 px-4 rounded-xl border border-current font-bold cursor-pointer">
              إعادة المحاولة
            </button>
          </div>
        ) : null}
        {tickets === null && ticketsFailed ? null : tickets === null ? (
          <div className="h-20 rounded-xl bg-[var(--glass-bg-soft)] animate-pulse" aria-busy="true" />
        ) : tickets.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
            لم ترسل أي طلبات دعم فني بعد.
          </p>
        ) : (
          <div className="space-y-3">
            {tickets.map((t) => {
              const st = STATUS_META[t.status] ?? STATUS_META.OPEN;
              return (
                <article
                  key={t.id}
                  className="rounded-xl border border-[var(--glass-border)] bg-[var(--glass-bg-soft)] p-3.5 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 flex items-center gap-2">
                      <span dir="ltr" className="font-mono text-[10px] font-bold text-slate-500 dark:text-slate-400">
                        #{shortId(t.id)}
                      </span>
                      <h4 dir="auto" className="font-bold text-sm truncate">
                        {t.subject}
                      </h4>
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold shrink-0 ${st.cls}`}>
                      {st.label}
                    </span>
                  </div>

                  <p dir="auto" className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {t.description}
                  </p>

                  {t.attachmentDataUrl ? (
                    <button
                      type="button"
                      onClick={() => setPreviewImg(t.attachmentDataUrl ?? null)}
                      className="inline-block cursor-pointer"
                    >
                      <img
                        src={t.attachmentDataUrl}
                        alt={t.attachmentName || 'مرفق التذكرة'}
                        className="h-20 w-auto max-w-full rounded-lg border border-[var(--glass-border)] object-cover hover:opacity-90 transition"
                      />
                    </button>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>{CATEGORIES.find((c) => c.value === t.category)?.label ?? t.category}</span>
                    {t.teacherName || t.affiliatedTeacherName ? (
                      <span>• {t.teacherName || t.affiliatedTeacherName}</span>
                    ) : null}
                    {t.createdAt ? <span>• {formatTicketDate(t.createdAt)}</span> : null}
                  </div>

                  {t.ownerReply ? (
                    <div className="mt-2 rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3 space-y-1">
                      <div className="text-[11px] font-black text-emerald-700 dark:text-emerald-300">
                        رد فريق الدعم:
                      </div>
                      <p dir="auto" className="text-xs text-emerald-900 dark:text-emerald-100 leading-relaxed whitespace-pre-wrap">
                        {t.ownerReply}
                      </p>
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {previewImg ? (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewImg(null)}
        >
          <DialogGuard onClose={() => setPreviewImg(null)} label="معاينة الصورة" />
          <img
            src={previewImg}
            alt="معاينة الصورة"
            className="max-h-[90vh] max-w-full rounded-2xl shadow-2xl"
          />
        </div>
      ) : null}
    </div>
  );
}
