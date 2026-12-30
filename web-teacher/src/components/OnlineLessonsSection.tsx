import { useEffect, useState } from 'react';
import { safeHttpsUrl } from '../lib/safeUrl';
import { DialogGuard } from './DialogGuard';
import { JitsiRoomModal } from './JitsiRoomModal';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  Bell,
  KeyRound,
  CalendarClock,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Pencil,
  Plus,
  Radio,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../lib/firebase';
import { generateLessonCode, overrideLessonAttendance } from '../lib/directPaymentsApi';
import { attachMeetLink, createMeetLesson, getMeetStatus } from '../lib/meetApi';
import { userMessage } from '../lib/userMessage';

export type LessonType = 'LIVE' | 'RECORDED';
export type LessonProvider = 'YOUTUBE' | 'JITSI' | 'ZOOM' | 'GOOGLE_MEET' | 'EXTERNAL';

interface LessonDoc {
  id: string;
  teacherId: string;
  title: string;
  groupId: string;
  type: LessonType;
  provider: LessonProvider;
  url: string;
  startsAt?: Timestamp | null;
  durationMinutes: number;
  notes?: string;
  requiresActiveSubscription: boolean;
  isPublished: boolean;
  attendanceCount?: number;
  /** 'MEET_API' or 'CALENDAR' when the platform made the room; absent for a link the teacher pasted. */
  meetLinkSource?: string;
}

interface AttendanceLog {
  id: string;
  studentId: string;
  /** Live lessons; entries from before the 70% rule have none and counted as present. */
  presence?: 'PARTIAL' | 'PRESENT' | 'ABSENT';
  minutes?: number;
  codeOk?: boolean;
  overriddenBy?: string;
  studentName: string;
  groupId: string;
  joinedAt?: Timestamp | null;
}

const PRESENCE = { PARTIAL: 'دخل - حضور جزئي', PRESENT: 'حاضر', ABSENT: 'غائب' } as const;

const PROVIDER_LABEL: Record<LessonProvider, string> = {
  YOUTUBE: 'YouTube (مدمج + علامة مائية)',
  JITSI: 'Jitsi Meet (لايف مدمج مجاني)',
  ZOOM: 'Zoom (رابط مباشر)',
  GOOGLE_MEET: 'Google Meet (رابط مباشر)',
  EXTERNAL: 'رابط خارجي',
};

function detectProvider(rawUrl: string): LessonProvider {
  const lower = rawUrl.trim().toLowerCase();
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'YOUTUBE';
  if (lower.includes('meet.jit.si')) return 'JITSI';
  if (lower.includes('zoom.us')) return 'ZOOM';
  if (lower.includes('meet.google.com')) return 'GOOGLE_MEET';
  return 'EXTERNAL';
}

function toDatetimeLocal(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '';
  const d = ts.toDate();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function OnlineLessonsSection({
  teacherId,
  groupNames,
  canDelete,
}: {
  teacherId: string;
  groupNames: string[];
  /** Deleting is the teacher's alone (firestore.rules). */
  canDelete: boolean;
}) {
  const [lessons, setLessons] = useState<LessonDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  // Add / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [groupId, setGroupId] = useState('ALL');
  const [type, setType] = useState<LessonType>('LIVE');
  const [provider, setProvider] = useState<LessonProvider>('JITSI');
  const [url, setUrl] = useState('');
  const [startsAtInput, setStartsAtInput] = useState('');
  const [durationMinutes, setDurationMinutes] = useState('60');
  const [notes, setNotes] = useState('');
  const [requiresActiveSubscription, setRequiresActiveSubscription] = useState(true);
  const [isPublished, setIsPublished] = useState(true);
  // Where the link comes from: the platform's Google account makes the room, or the teacher pastes one.
  const [linkMode, setLinkMode] = useState<'MEET' | 'MANUAL'>('MANUAL');
  const [meetAvailable, setMeetAvailable] = useState<boolean | null>(null);
  const [meetBusyId, setMeetBusyId] = useState<string | null>(null);
  // The in-platform Jitsi room, with the teacher as its moderator.
  const [roomLesson, setRoomLesson] = useState<LessonDoc | null>(null);
  // Server answer to "may I run this teacher's room?", which decides whether «ابدأ البث» appears at all.
  const [canModerateRoom, setCanModerateRoom] = useState(false);

  // Delete modal
  const [deleteTarget, setDeleteTarget] = useState<LessonDoc | null>(null);

  // Attendance logs modal
  const [logsTarget, setLogsTarget] = useState<LessonDoc | null>(null);
  const [logs, setLogs] = useState<AttendanceLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState(false);

  // Check code shown to the class
  const [code, setCode] = useState<{ lesson: LessonDoc; value: string; expiresMs: number } | null>(null);
  const [left, setLeft] = useState(0);
  const codeExpires = code?.expiresMs ?? 0;
  useEffect(() => {
    if (!codeExpires) return;
    const tick = () => setLeft(Math.max(0, Math.round((codeExpires - Date.now()) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [codeExpires]);
  async function newCode(lesson: LessonDoc) {
    setBusy(true);
    try {
      const r = await generateLessonCode(lesson.id);
      setCode({ lesson, value: r.code, expiresMs: r.expiresMs });
    } catch (err) {
      setCode(null);
      setToast({ ok: false, text: userMessage(err, 'تعذر إنشاء الكود') });
    } finally {
      setBusy(false);
    }
  }
  const [savingRow, setSavingRow] = useState<string | null>(null);
  async function setPresence(lesson: LessonDoc, row: AttendanceLog, status: 'PRESENT' | 'ABSENT') {
    setSavingRow(row.id);
    try {
      await overrideLessonAttendance(lesson.id, row.studentId, status);
      setLogs((list) => list.map((r) => (r.id === row.id ? { ...r, presence: status, overriddenBy: 'me' } : r)));
    } catch (err) {
      setToast({ ok: false, text: userMessage(err, 'تعذر تعديل الحضور') });
      setLogsTarget(null);
    } finally {
      setSavingRow(null);
    }
  }

  async function loadLessons() {
    setLoading(true);
    try {
      const q = query(collection(db, 'online_lessons'), where('teacherId', '==', teacherId), limit(50));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LessonDoc, 'id'>) }));
      list.sort((a, b) => (b.startsAt?.toMillis?.() || 0) - (a.startsAt?.toMillis?.() || 0));
      setLessons(list);
    } catch {
      setToast({ ok: false, text: 'تعذر تحميل الحصص الأونلاين' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadLessons();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teacherId]);

  useEffect(() => {
    let alive = true;
    void httpsCallable<{ teacherId: string }, { canModerate: boolean }>(functions, 'lessonRoomPermission')({ teacherId })
      .then((r) => alive && setCanModerateRoom(r.data.canModerate === true))
      .catch(() => alive && setCanModerateRoom(false));
    return () => {
      alive = false;
    };
  }, [teacherId]);

  useEffect(() => {
    let alive = true;
    void getMeetStatus()
      .then((status) => alive && setMeetAvailable(status.available))
      .catch(() => alive && setMeetAvailable(false));
    return () => {
      alive = false;
    };
  }, []);

  function openNew() {
    setEditingId(null);
    setTitle('');
    setGroupId(groupNames[0] || 'ALL');
    setType('LIVE');
    setProvider('JITSI');
    setUrl('');
    setStartsAtInput('');
    setDurationMinutes('60');
    setNotes('');
    setRequiresActiveSubscription(true);
    setIsPublished(true);
    setLinkMode(meetAvailable ? 'MEET' : 'MANUAL');
    setFormOpen(true);
  }

  function openEdit(l: LessonDoc) {
    setEditingId(l.id);
    setTitle(l.title);
    setGroupId(l.groupId || 'ALL');
    setType(l.type);
    setProvider(l.provider);
    setUrl(l.url);
    setStartsAtInput(toDatetimeLocal(l.startsAt));
    setDurationMinutes(String(l.durationMinutes || 60));
    setNotes(l.notes || '');
    setRequiresActiveSubscription(l.requiresActiveSubscription !== false);
    setIsPublished(l.isPublished !== false);
    setLinkMode(l.provider === 'GOOGLE_MEET' ? 'MEET' : 'MANUAL');
    setFormOpen(true);
  }

  function createQuickJitsiRoom() {
    const slug = `Nexora${teacherId.slice(0, 6).replace(/[^a-zA-Z0-9]/g, '')}${Date.now().toString(36)}`;
    setProvider('JITSI');
    setType('LIVE');
    setUrl(`https://meet.jit.si/${slug}`);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (type === 'LIVE' && !startsAtInput) {
      setToast({ ok: false, text: 'حدد موعد بدء الحصة المباشرة' });
      return;
    }
    // Google Meet: the server makes the room first and writes the lesson with its link, so a lesson is
    // never left without one. Nothing is written when Google refuses.
    if (linkMode === 'MEET' && !editingId) {
      if (!meetAvailable) {
        setToast({ ok: false, text: 'جوجل ميت مش متفعّل على المنصة حالياً. اختار «ألصق رابط بنفسي» واستخدم Jitsi.' });
        return;
      }
      setBusy(true);
      setToast(null);
      try {
        await createMeetLesson({
          teacherId,
          title: title.trim().slice(0, 140),
          groupId: groupId.trim() || 'ALL',
          type,
          startsAtMs: type === 'LIVE' ? new Date(startsAtInput).getTime() : null,
          durationMinutes: Math.min(360, Math.max(5, Number(durationMinutes) || 60)),
          notes: notes.trim().slice(0, 1000),
          requiresActiveSubscription,
          isPublished,
        });
        setToast({ ok: true, text: 'اتعملت الحصة واتعمل لها اجتماع جوجل ميت بحساب المنصة' });
        setFormOpen(false);
        await loadLessons();
      } catch (err) {
        setToast({ ok: false, text: userMessage(err, 'تعذر إنشاء اجتماع جوجل ميت. جرّب Jitsi أو حاول تاني.') });
      } finally {
        setBusy(false);
      }
      return;
    }
    const cleanUrl = safeHttpsUrl(url);
    if (!cleanUrl) {
      setToast({ ok: false, text: 'الرابط يجب أن يكون https:// صحيحاً وبدون بيانات دخول داخل الرابط.' });
      return;
    }
    setBusy(true);
    setToast(null);
    try {
      const payload = {
        teacherId,
        title: title.trim().slice(0, 140),
        groupId: groupId.trim() || 'ALL',
        type,
        provider,
        url: cleanUrl.slice(0, 500),
        startsAt: type === 'LIVE' && startsAtInput ? Timestamp.fromDate(new Date(startsAtInput)) : null,
        durationMinutes: Math.min(360, Math.max(5, Number(durationMinutes) || 60)),
        notes: notes.trim().slice(0, 1000),
        requiresActiveSubscription,
        isPublished,
        updatedAt: serverTimestamp(),
      };
      if (editingId) {
        const { teacherId: _t, ...updateFields } = payload;
        await updateDoc(doc(db, 'online_lessons', editingId), updateFields);
        setToast({ ok: true, text: 'تم تحديث الحصة بنجاح' });
      } else {
        await addDoc(collection(db, 'online_lessons'), {
          ...payload,
          attendanceCount: 0,
          createdAt: serverTimestamp(),
        });
        setToast({ ok: true, text: 'تمت إضافة الحصة الأونلاين بنجاح' });
      }
      setFormOpen(false);
      await loadLessons();
    } catch {
      setToast({ ok: false, text: 'تعذر حفظ الحصة — تأكد من البيانات وحاول مرة أخرى' });
    } finally {
      setBusy(false);
    }
  }

  async function handleRegenerateMeetLink(l: LessonDoc) {
    setMeetBusyId(l.id);
    setToast(null);
    try {
      const r = await attachMeetLink(l.id, true);
      setLessons((list) => list.map((row) => (row.id === l.id ? { ...row, url: r.url, provider: 'GOOGLE_MEET', meetLinkSource: r.source } : row)));
      setToast({ ok: true, text: 'اتعمل لينك ميت جديد على الحصة' });
    } catch (err) {
      setToast({ ok: false, text: userMessage(err, 'تعذر إنشاء لينك ميت') });
    } finally {
      setMeetBusyId(null);
    }
  }

  async function handleTogglePublish(l: LessonDoc) {
    try {
      await updateDoc(doc(db, 'online_lessons', l.id), {
        isPublished: !l.isPublished,
        updatedAt: serverTimestamp(),
      });
      await loadLessons();
    } catch {
      setToast({ ok: false, text: 'تعذر تغيير حالة النشر' });
    }
  }

  /** A live Jitsi lesson is held in the room the server names, not at the saved `url`: copy that one. */
  async function shareableUrl(l: LessonDoc): Promise<string> {
    if (l.type !== 'LIVE' || l.provider !== 'JITSI' || !canModerateRoom) return l.url;
    const room = (await httpsCallable<{ lessonId: string }, { domain: string; roomName: string }>(functions, 'getTeacherLessonRoom')({ lessonId: l.id })).data;
    return `https://${room.domain}/${room.roomName}`;
  }

  async function handleCopyUrl(l: LessonDoc) {
    try {
      const text = shareableUrl(l);
      // Safari only allows a copy started by the click itself, so the clipboard is given the pending link.
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text.then((t) => new Blob([t], { type: 'text/plain' })) })]);
      } else {
        await navigator.clipboard.writeText(await text);
      }
      setToast({ ok: true, text: 'تم نسخ رابط الحصة بنجاح' });
    } catch {
      setToast({ ok: false, text: 'تعذر نسخ الرابط تلقائياً' });
    }
  }

  async function handleNotifyStudents(l: LessonDoc) {
    setBusy(true);
    setToast(null);
    try {
      const fn = httpsCallable<
        { lessonId: string },
        { status: string; targeted: number; sent: number }
      >(functions, 'notifyLessonLive');
      const res = await fn({ lessonId: l.id });
      const d = res.data;
      if (d.sent > 0) {
        setToast({ ok: true, text: `تم إرسال إشعار البث إلى ${d.sent} جهاز للطلاب المشتركين فقط` });
      } else {
        setToast({ ok: false, text: 'لا يوجد طلاب مشتركون مفعّلون لإشعارات المتصفح في هذه المجموعة حالياً' });
      }
    } catch {
      setToast({ ok: false, text: 'تعذر إرسال الإشعار حالياً' });
    } finally {
      setBusy(false);
    }
  }

  async function handleOpenLogs(l: LessonDoc) {
    setLogsTarget(l);
    setLogs([]);
    setLogsError(false);
    setLogsLoading(true);
    try {
      const q = query(
        collection(db, 'lesson_attendance_logs'),
        where('teacherId', '==', teacherId), // the rules refuse the list without it
        where('lessonId', '==', l.id),
        limit(200)
      );
      const snap = await getDocs(q);
      setLogs(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AttendanceLog, 'id'>) })));
    } catch {
      setLogsError(true);
    } finally {
      setLogsLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">الحصص الأونلاين</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            بث مباشر داخل المنصة أو حصص مسجلة بروابط خاصة مع تسجيل حضور تلقائي للطلاب. في البث المباشر الطالب بيتحسب حاضر لو قعد 70% من وقت الحصة أو كتب كود الحضور
          </p>
        </div>
        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-4 py-2.5 text-xs font-bold shadow-sm transition"
        >
          <Plus className="w-4 h-4" />
          <span>إضافة حصة أونلاين</span>
        </button>
      </div>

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

      {loading ? (
        <div className="py-16 flex justify-center">
          <Loader2 className="w-7 h-7 animate-spin text-[#1D4ED8]" />
        </div>
      ) : lessons.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-10 text-center space-y-2">
          <Video className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-600" />
          <div className="font-bold text-sm text-slate-800 dark:text-white">لا توجد حصص أونلاين بعد</div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            أضف أول حصة بث مباشر أو فيديو مسجل — الروابط تبقى محمية ولا تظهر إلا للطالب المشترك، ويسجَّل حضوره تلقائياً.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {lessons.map((l) => (
            <article
              key={l.id}
              className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-4 flex flex-col gap-3 text-xs"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        l.type === 'LIVE'
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                          : 'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300'
                      }`}
                    >
                      {l.type === 'LIVE' ? <Radio className="w-3 h-3" /> : <Video className="w-3 h-3" />}
                      {l.type === 'LIVE' ? 'بث مباشر' : 'مسجلة'}
                    </span>
                    <span className="font-black text-sm text-slate-900 dark:text-white">{l.title}</span>
                  </div>
                  <div className="text-slate-500 dark:text-slate-400 mt-1">
                    المجموعة: <strong>{l.groupId === 'ALL' ? 'جميع المجموعات' : l.groupId}</strong> • {PROVIDER_LABEL[l.provider]}
                  </div>
                </div>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    l.isPublished
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300'
                  }`}
                >
                  {l.isPublished ? 'منشورة' : 'مخفية'}
                </span>
              </div>

              {l.type === 'LIVE' && l.startsAt ? (
                <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                  <CalendarClock className="w-3.5 h-3.5 text-[#1D4ED8]" />
                  <span>
                    {l.startsAt.toDate().toLocaleString('ar-EG-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' })} • {l.durationMinutes} دقيقة
                  </span>
                </div>
              ) : null}
              {l.type === 'LIVE' && l.provider === 'JITSI' ? (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 px-2.5 py-1.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                  تذكير أمان: فعّل Lobby أو كلمة مرور من داخل Jitsi لمنع دخول أي شخص من خارج المنصة.
                </div>
              ) : null}
              {l.type === 'LIVE' && l.provider === 'GOOGLE_MEET' ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-bold text-emerald-900 dark:text-emerald-200">
                  <span>
                    {l.meetLinkSource
                      ? 'اجتماع جوجل ميت اتعمل تلقائي بحساب المنصة، واللينك للطلاب المشتركين في المجموعة دي بس.'
                      : 'رابط جوجل ميت. الطلاب المشتركون في المجموعة دي بس هما اللي بيشوفوه.'}
                  </span>
                  <button
                    type="button"
                    disabled={meetBusyId === l.id || meetAvailable !== true}
                    onClick={() => void handleRegenerateMeetLink(l)}
                    className="rounded-lg border border-emerald-300 dark:border-emerald-500/40 px-2 py-1 hover:bg-emerald-100/60 dark:hover:bg-emerald-500/20 disabled:opacity-50"
                  >
                    {meetBusyId === l.id ? 'جارٍ...' : 'لينك جديد'}
                  </button>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 mt-auto border-t border-slate-100 dark:border-[#1F2937]">
                <button
                  type="button"
                  onClick={() => void handleOpenLogs(l)}
                  className="inline-flex items-center gap-1 font-bold text-[#1D4ED8] dark:text-[#60A5FA] hover:underline"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>الحضور التلقائي: {l.attendanceCount || 0}</span>
                </button>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {l.type === 'LIVE' && l.provider === 'JITSI' && canModerateRoom ? (
                    <button
                      type="button"
                      onClick={() => setRoomLesson(l)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-2.5 py-1.5 text-[11px] font-bold transition"
                      title="افتح الغرفة جوه المنصة وانت مديرها"
                    >
                      <Radio className="w-3.5 h-3.5" />
                      <span>ابدأ البث</span>
                    </button>
                  ) : safeHttpsUrl(l.url) ? (
                    <a
                      href={safeHttpsUrl(l.url) as string}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-2.5 py-1.5 text-[11px] font-bold transition"
                      title={l.type === 'LIVE' ? 'ابدأ / افتح البث المباشر' : 'فتح رابط الحصة'}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>{l.type === 'LIVE' ? 'ابدأ البث' : 'فتح'}</span>
                    </a>
                  ) : (
                    <span className="text-[11px] font-bold text-red-600 dark:text-red-400">رابط غير آمن، عدّل الحصة</span>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleCopyUrl(l)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1F2937] text-slate-600 dark:text-slate-300 hover:border-[#1D4ED8]"
                    title="نسخ الرابط"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  {l.type === 'LIVE' && l.isPublished ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void newCode(l)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-[#1F2937] px-2.5 py-1.5 text-[11px] font-bold hover:border-[#1D4ED8] disabled:opacity-50"
                      title="كود 4 أرقام يكتبه الطلاب أثناء الحصة"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>كود الحضور</span>
                    </button>
                  ) : null}
                  {l.type === 'LIVE' && l.isPublished ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleNotifyStudents(l)}
                      className="p-1.5 rounded-lg border border-amber-300 dark:border-amber-500/40 text-[#D97706] dark:text-[#FBBF24] hover:bg-amber-50 dark:hover:bg-amber-500/10 disabled:opacity-50"
                      title="إرسال إشعار فوري للطلاب المشتركين في هذه المجموعة"
                    >
                      <Bell className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void handleTogglePublish(l)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1F2937] text-slate-600 dark:text-slate-300 hover:border-[#1D4ED8]"
                    title={l.isPublished ? 'إخفاء' : 'نشر'}
                  >
                    {l.isPublished ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(l)}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1F2937] text-slate-600 dark:text-slate-300 hover:border-[#1D4ED8]"
                    title="تعديل"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {canDelete ? (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(l)}
                      className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10"
                      title="حذف"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {formOpen ? (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setFormOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleSave(e)}
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] shadow-2xl p-5 space-y-3 text-xs"
          >
            <DialogGuard onClose={() => setFormOpen(false)} />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                {editingId ? 'تعديل الحصة الأونلاين' : 'إضافة حصة أونلاين جديدة'}
              </h3>
              <button type="button" onClick={() => setFormOpen(false)} className="p-1 text-slate-500 dark:text-slate-400">
                <X className="w-5 h-5" />
              </button>
            </div>

            <details className="rounded-xl border border-slate-200 dark:border-[#1F2937] px-3 py-2">
              <summary className="cursor-pointer font-bold text-[#1D4ED8] dark:text-[#60A5FA]">إزاي تأمّن حصتك في 3 خطوات؟</summary>
              <ol className="list-decimal ps-4 mt-2 space-y-1.5 leading-relaxed text-slate-600 dark:text-slate-300">
                <li>
                  {meetAvailable
                    ? 'اختار «جوجل ميت تلقائي» والمنصة بتعمل الاجتماع واللينك لوحدها. لو مش متاح، اعمل غرفة Jitsi من الزرار تحت.'
                    : 'اعمل غرفة Jitsi من الزرار تحت، أو الصق رابط YouTube غير مدرج للمسجّل.'}
                </li>
                <li>في Jitsi فعّل Lobby أو كلمة مرور، علشان يدخل طلاب مجموعتك بس. اللينك في الحالتين مش بيظهر غير لطلابك المشتركين.</li>
                <li>المنصة بتبعت الإشعار للمشتركين، وتسجّل الحضور، وتحط علامة مائية باسم وكود كل طالب.</li>
              </ol>
            </details>

            <div>
              <label className="font-bold block mb-1">عنوان الحصة *</label>
              <input
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="مثال: مراجعة الفصل الأول — فيزياء"
                className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="font-bold block mb-1">المجموعة المستهدفة</label>
                <select
                  value={groupId}
                  onChange={(e) => setGroupId(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                >
                  <option value="ALL">جميع المجموعات</option>
                  {groupNames.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="font-bold block mb-1">نوع الحصة</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as LessonType)}
                  className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                >
                  <option value="LIVE">بث مباشر (LIVE)</option>
                  <option value="RECORDED">حصة مسجلة (RECORDED)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="font-bold block mb-1.5">مصدر لينك الحصة</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!meetAvailable}
                  onClick={() => {
                    setLinkMode('MEET');
                    setProvider('GOOGLE_MEET');
                  }}
                  className={`rounded-xl border px-2 py-2 text-[11px] font-bold text-start transition disabled:opacity-40 ${
                    linkMode === 'MEET'
                      ? 'border-[#1D4ED8] bg-[#1D4ED8]/10 text-[#1D4ED8] dark:text-[#60A5FA]'
                      : 'border-slate-300 dark:border-[#1F2937]'
                  }`}
                >
                  جوجل ميت تلقائي
                  <span className="block font-normal text-[10px] text-slate-500 dark:text-slate-400">المنصة بتعمل الاجتماع بنفسها</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLinkMode('MANUAL')}
                  className={`rounded-xl border px-2 py-2 text-[11px] font-bold text-start transition ${
                    linkMode === 'MANUAL'
                      ? 'border-[#1D4ED8] bg-[#1D4ED8]/10 text-[#1D4ED8] dark:text-[#60A5FA]'
                      : 'border-slate-300 dark:border-[#1F2937]'
                  }`}
                >
                  ألصق رابط بنفسي
                  <span className="block font-normal text-[10px] text-slate-500 dark:text-slate-400">Jitsi أو YouTube أو Zoom</span>
                </button>
              </div>
              {linkMode === 'MEET' ? (
                <div className="mt-2 rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-2 text-[11px] leading-relaxed font-bold text-emerald-900 dark:text-emerald-200">
                  الاجتماع بيتعمل بحساب المنصة مش بحسابك، واللينك بيتحط على الحصة لوحده من غير أي خطوة منك. اللينك بيوصل للطلاب المشتركين معاك في المجموعة دي بس.
                  {editingId ? ' (لو الحصة ليها لينك، «لينك جديد» في الكارت بيعمل واحد تاني.)' : ''}
                </div>
              ) : (
                <div className="mt-2">
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-bold">رابط الحصة (HTTPS) *</label>
                    <button
                      type="button"
                      onClick={createQuickJitsiRoom}
                      className="text-[11px] font-bold text-[#1D4ED8] dark:text-[#60A5FA] rounded-lg px-2 py-1 hover:bg-[#1D4ED8]/10 transition focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/50"
                    >
                      + إنشاء غرفة بث مجانية فورية (Jitsi)
                    </button>
                  </div>
                  <input
                    required
                    dir="ltr"
                    value={url}
                    onChange={(e) => {
                      const v = e.target.value;
                      setUrl(v);
                      if (v.length > 10) setProvider(detectProvider(v));
                    }}
                    placeholder="https://youtu.be/... أو https://meet.jit.si/... أو Zoom/Meet"
                    className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                  />
                  <div className="text-[10px] text-slate-500 mt-1">
                    المنصة المكتشفة تلقائياً: <strong>{PROVIDER_LABEL[provider]}</strong>
                  </div>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {type === 'LIVE' ? (
                <div>
                  <label className="font-bold block mb-1">موعد البدء *</label>
                  <input
                    required
                    type="datetime-local"
                    value={startsAtInput}
                    onChange={(e) => setStartsAtInput(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                  />
                </div>
              ) : null}
              <div>
                <label className="font-bold block mb-1">المدة (دقيقة)</label>
                <input
                  type="number"
                  min={5}
                  max={360}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>

            <div>
              <label className="font-bold block mb-1">ملاحظات للطلاب (اختياري)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full rounded-xl border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] text-slate-900 dark:text-slate-100 px-3 py-2 outline-none focus:border-[#1D4ED8]"
              />
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="flex items-center gap-2 font-bold">
                <input
                  type="checkbox"
                  checked={requiresActiveSubscription}
                  onChange={(e) => setRequiresActiveSubscription(e.target.checked)}
                />
                <span>يتطلب اشتراكاً فعالاً للشهر الحالي</span>
              </label>
              <label className="flex items-center gap-2 font-bold">
                <input
                  type="checkbox"
                  checked={isPublished}
                  onChange={(e) => setIsPublished(e.target.checked)}
                />
                <span>نشر للطلاب فوراً</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100 dark:border-[#1F2937]">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-5 py-2 font-bold disabled:opacity-60"
              >
                {busy ? 'جارٍ الحفظ...' : 'حفظ الحصة'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {roomLesson ? (
        <JitsiRoomModal lessonId={roomLesson.id} title={roomLesson.title} onClose={() => setRoomLesson(null)} />
      ) : null}

      {deleteTarget ? (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-5 space-y-4 text-xs shadow-2xl"
          >
            <DialogGuard onClose={() => setDeleteTarget(null)} />
            <h3 className="text-base font-black">حذف الحصة: {deleteTarget.title}</h3>
            <p className="text-slate-500">سيتم حذف الحصة ولن تظهر للطلاب بعد الآن.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold">
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = deleteTarget;
                  setDeleteTarget(null);
                  void deleteDoc(doc(db, 'online_lessons', target.id))
                    .then(() => loadLessons())
                    .catch((err) => setToast({ ok: false, text: userMessage(err, 'الحصة ما اتحذفتش. حاول مرة أخرى.') }));
                }}
                className="rounded-xl bg-red-600 text-white px-4 py-2 font-bold"
              >
                حذف
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {code ? (
        <div dir="rtl" className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setCode(null)}>
          <div onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-6 space-y-4 text-center text-xs shadow-2xl">
            <DialogGuard onClose={() => setCode(null)} />
            <h3 className="text-base font-black">كود حضور: {code.lesson.title}</h3>
            <div dir="ltr" className={`text-6xl font-black tracking-[0.25em] tabular-nums ${left ? 'text-[#1D4ED8] dark:text-[#60A5FA]' : 'text-slate-400 line-through'}`}>{code.value}</div>
            <p className="text-slate-500 dark:text-slate-400">{left ? `اعرضه للطلاب دلوقتي. باقي ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'الكود خلص وقته'}</p>
            <div className="flex justify-center gap-2">
              <button type="button" onClick={() => setCode(null)} className="rounded-xl border border-slate-300 dark:border-[#1F2937] px-4 py-2 font-bold">إغلاق</button>
              <button type="button" disabled={busy} onClick={() => void newCode(code.lesson)} className="rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white px-4 py-2 font-bold disabled:opacity-60">كود جديد</button>
            </div>
          </div>
        </div>
      ) : null}

      {logsTarget ? (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLogsTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[80vh] overflow-y-auto rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-[#1F2937] p-5 space-y-3 text-xs shadow-2xl"
          >
            <DialogGuard onClose={() => setLogsTarget(null)} />
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black">حضور: {logsTarget.title}</h3>
              <button type="button" onClick={() => setLogsTarget(null)} className="text-slate-500 dark:text-slate-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            {logsLoading ? (
              <div className="py-8 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[#1D4ED8]" />
              </div>
            ) : logsError ? (
              <div role="alert" className="py-6 text-center font-bold text-red-600 dark:text-red-300">تعذر تحميل كشف الحضور. حاول مرة أخرى.</div>
            ) : logs.length === 0 ? (
              <div className="py-6 text-center text-slate-500">لم يدخل أي طالب الحصة بعد.</div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-[#1F2937]">
                {logs.map((row) => (
                  <li key={row.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-bold">{row.studentName}</div>
                      <div className="text-slate-500 dark:text-slate-400">
                        {row.groupId}
                        {logsTarget.type === 'LIVE' && row.presence ? ` • ${row.minutes ?? 0} دقيقة${row.codeOk ? ' • كتب الكود' : ''}${row.overriddenBy ? ' • معدّل يدويًا' : ''}` : ''}
                      </div>
                    </div>
                    {logsTarget.type === 'LIVE' && row.presence ? (
                      <select
                        aria-label={`حضور ${row.studentName}`}
                        value={row.presence}
                        disabled={savingRow === row.id}
                        onChange={(e) => void setPresence(logsTarget, row, e.target.value as 'PRESENT' | 'ABSENT')}
                        className="rounded-lg border border-slate-300 dark:border-[#1F2937] bg-slate-50 dark:bg-[#1B253A] px-2 py-1.5 font-bold"
                      >
                        {row.presence === 'PARTIAL' ? <option value="PARTIAL">{PRESENCE.PARTIAL}</option> : null}
                        <option value="PRESENT">{PRESENCE.PRESENT}</option>
                        <option value="ABSENT">{PRESENCE.ABSENT}</option>
                      </select>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
