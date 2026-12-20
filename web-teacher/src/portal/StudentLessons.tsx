import { useEffect, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { CalendarClock, ExternalLink, Loader2, Lock, PlayCircle, Radio, X } from 'lucide-react';
import { functions } from '../lib/firebase';

interface StudentLessonItem {
  id: string;
  title: string;
  groupId: string;
  type: 'LIVE' | 'RECORDED';
  provider: 'YOUTUBE' | 'JITSI' | 'ZOOM' | 'GOOGLE_MEET' | 'EXTERNAL';
  startsAtMs: number | null;
  durationMinutes: number;
  notes?: string;
  requiresActiveSubscription: boolean;
  status: 'UPCOMING' | 'LIVE_NOW' | 'AVAILABLE' | 'ENDED' | 'LOCKED';
  alreadyJoined?: boolean;
}

interface LessonAccessResult {
  lessonId: string;
  title: string;
  type: 'LIVE' | 'RECORDED';
  provider: string;
  url: string;
  youtubeVideoId: string | null;
  jitsiEmbedUrl: string | null;
  watermarkText: string;
  attendanceRecorded: boolean;
}

export function StudentLessons({ code, phone }: { code: string; phone: string }) {
  const [lessons, setLessons] = useState<StudentLessonItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [active, setActive] = useState<LessonAccessResult | null>(null);

  async function load() {
    setLoading(true);
    setError('');
    try {
      const fn = httpsCallable<{ code: string; phone: string }, { lessons: StudentLessonItem[] }>(
        functions,
        'listStudentLessons'
      );
      const res = await fn({ code, phone });
      setLessons(res.data.lessons || []);
    } catch {
      setError('تعذر تحميل الحصص حالياً، حاول مرة أخرى.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (code && phone) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code, phone]);

  async function openLesson(lesson: StudentLessonItem) {
    setBusyId(lesson.id);
    setError('');
    try {
      const fn = httpsCallable<
        { code: string; phone: string; lessonId: string },
        LessonAccessResult
      >(functions, 'getLessonAccess');
      const res = await fn({ code, phone, lessonId: lesson.id });
      const data = res.data;
      if (data.youtubeVideoId || data.jitsiEmbedUrl) {
        setActive(data);
      } else {
        window.open(data.url, '_blank', 'noopener,noreferrer');
      }
      setLessons((prev) => prev.map((x) => (x.id === lesson.id ? { ...x, alreadyJoined: true } : x)));
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'تعذر فتح الحصة';
      setError(msg.replace(/^(SUBSCRIPTION_REQUIRED|LESSON_NOT_STARTED|LESSON_ENDED):\s*/, ''));
    } finally {
      setBusyId(null);
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl glass-card p-6 flex items-center justify-center gap-2 text-xs text-slate-500">
        <Loader2 className="w-4 h-4 animate-spin text-[#1D4ED8]" />
        <span>جارٍ تحميل حصصك...</span>
      </div>
    );
  }

  if (lessons.length === 0 && !error) {
    return null; // Keep portal ultra-clean when teacher has no online lessons yet
  }

  return (
    <section className="rounded-2xl glass-card p-5 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="font-black text-base text-slate-900 dark:text-white">حصصي الأونلاين</h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            يتم تسجيل حضورك تلقائياً عند دخول الحصة
          </p>
        </div>
      </div>

      {error ? (
        <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 px-3.5 py-2.5 text-xs font-bold text-amber-900 dark:text-amber-200">
          {error}
        </div>
      ) : null}

      <div className="space-y-2.5">
        {lessons.map((l) => {
          const isLocked = l.status === 'LOCKED';
          const isUpcoming = l.status === 'UPCOMING';
          const isEnded = l.status === 'ENDED';
          const disabled = isLocked || isUpcoming || isEnded || busyId === l.id;

          return (
            <div
              key={l.id}
              className="rounded-xl border border-slate-200 dark:border-[#1F2937] bg-white/80 dark:bg-[#1B253A] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      l.status === 'LIVE_NOW'
                        ? 'bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300'
                        : l.type === 'LIVE'
                        ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                        : 'bg-blue-100 text-blue-800 dark:bg-blue-500/15 dark:text-blue-300'
                    }`}
                  >
                    {l.type === 'LIVE' ? <Radio className="w-3 h-3" /> : <PlayCircle className="w-3 h-3" />}
                    {l.status === 'LIVE_NOW'
                      ? 'مباشر الآن'
                      : l.status === 'UPCOMING'
                      ? 'قريباً'
                      : l.status === 'ENDED'
                      ? 'انتهى'
                      : 'مسجلة'}
                  </span>
                  <span className="font-black text-sm text-slate-900 dark:text-white">{l.title}</span>
                  {l.alreadyJoined ? (
                    <span className="rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 text-[10px] font-bold">
                      تم تسجيل حضورك ✓
                    </span>
                  ) : null}
                </div>
                {l.startsAtMs ? (
                  <div className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <CalendarClock className="w-3.5 h-3.5 text-[#1D4ED8]" />
                    <span>
                      {new Date(l.startsAtMs).toLocaleString('ar-EG', { dateStyle: 'medium', timeStyle: 'short' })} • {l.durationMinutes} دقيقة
                    </span>
                  </div>
                ) : null}
                {isLocked ? (
                  <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300 flex items-center gap-1">
                    <Lock className="w-3.5 h-3.5" />
                    <span>مقفلة — تتطلب سداد اشتراك الشهر الحالي. تواصل مع المدرس للتفعيل.</span>
                  </div>
                ) : l.notes ? (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{l.notes}</div>
                ) : null}
              </div>

              <button
                type="button"
                disabled={disabled}
                onClick={() => void openLesson(l)}
                className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white px-4 py-2 text-xs font-bold transition"
              >
                {busyId === l.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : isLocked ? (
                  <Lock className="w-3.5 h-3.5" />
                ) : l.provider === 'YOUTUBE' || l.provider === 'JITSI' ? (
                  <PlayCircle className="w-3.5 h-3.5" />
                ) : (
                  <ExternalLink className="w-3.5 h-3.5" />
                )}
                <span>
                  {isLocked
                    ? 'مقفلة'
                    : isUpcoming
                    ? 'تفتح قبل 15 د'
                    : isEnded
                    ? 'انتهت'
                    : l.type === 'LIVE'
                    ? 'انضم للحصة الآن'
                    : 'مشاهدة الحصة'}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {active ? (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
          onClick={() => setActive(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl rounded-2xl bg-[#0A0F1C] border border-[#1F2937] overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 flex items-center justify-between border-b border-[#1F2937] text-white">
              <div className="font-bold text-sm truncate">{active.title}</div>
              <button
                type="button"
                onClick={() => setActive(null)}
                className="p-1.5 rounded-lg hover:bg-white/10"
                aria-label="إغلاق المشغل"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="relative w-full aspect-video bg-black overflow-hidden">
              {active.youtubeVideoId ? (
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${active.youtubeVideoId}?rel=0&modestbranding=1`}
                  title={active.title}
                  className="w-full h-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                  allowFullScreen
                />
              ) : active.jitsiEmbedUrl ? (
                <iframe
                  src={active.jitsiEmbedUrl}
                  title={active.title}
                  className="w-full h-full border-0"
                  allow="camera; microphone; fullscreen; display-capture; autoplay"
                  allowFullScreen
                />
              ) : null}

              {/* Dynamic semi-transparent watermark overlay (discourages screen recording leaks) */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 select-none overflow-hidden"
              >
                <span className="absolute top-[18%] right-[12%] text-white/25 font-black text-xs sm:text-sm tracking-wider animate-pulse">
                  {active.watermarkText}
                </span>
                <span className="absolute bottom-[22%] left-[10%] text-white/20 font-black text-xs sm:text-sm tracking-wider">
                  {active.watermarkText}
                </span>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
