import { useEffect, useRef, useState, type FormEvent } from 'react';
import { httpsCallable } from 'firebase/functions';
import { ExternalLink, X } from 'lucide-react';
import { safeHttpsUrl } from '../lib/safeUrl';
import { DialogGuard } from '../components/DialogGuard';
import { functions } from '../lib/firebase';
import { JitsiRoom, type JitsiRoomInfo } from './JitsiRoom';

export type Presence = 'PARTIAL' | 'PRESENT' | 'ABSENT';
export interface LessonAccess {
  lessonId: string;
  title: string;
  type: 'LIVE' | 'RECORDED';
  provider: string;
  url: string;
  youtubeVideoId: string | null;
  jitsiEmbedUrl: string | null;
  /** The branded room; present for a Jitsi lesson. */
  jitsiRoom?: JitsiRoomInfo | null;
  watermarkText: string;
  studentId: string;
  ticket: string;
  presence: Presence;
  minutes: number;
  beatEveryMs: number;
}

const WATERMARK_AT = ['top-[14%] right-[10%]', 'bottom-[18%] left-[10%]', 'top-[48%] left-[32%]', 'bottom-[16%] right-[14%]'];
const frame = { className: 'w-full h-full border-0', allowFullScreen: true, referrerPolicy: 'strict-origin-when-cross-origin' as const };

/** The class page. While it is open it tells the server so every minute; the server alone counts the time. */
export function LessonRoom({ access, onClose }: { access: LessonAccess; onClose: (presence: Presence) => void }) {
  const live = access.type === 'LIVE';
  const { lessonId, studentId, ticket, beatEveryMs } = access;
  const [presence, setPresence] = useState(access.presence);
  const [minutes, setMinutes] = useState(access.minutes);
  const [ended, setEnded] = useState(false);
  const [replaced, setReplaced] = useState(false);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [sending, setSending] = useState(false);
  const [shift, setShift] = useState(0);
  const latest = useRef(presence);
  latest.current = presence;

  // Moves the watermark so that cropping it out is impractical
  useEffect(() => {
    const t = window.setInterval(() => setShift((s) => (s + 1) % WATERMARK_AT.length), 7000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const beat = httpsCallable<Record<string, unknown>, { minutes: number; presence?: Presence; open?: boolean }>(functions, 'lessonHeartbeat');
    let last = Date.now();
    let timer = 0;
    const send = async () => {
      last = Date.now();
      try {
        const r = (await beat({ lessonId, studentId, ticket, kind: live ? undefined : 'RECORDED' })).data;
        setMinutes(r.minutes);
        if (r.presence) setPresence(r.presence);
        if (live && r.open === false) {
          setEnded(true);
          window.clearInterval(timer);
        }
      } catch (e) {
        // the class was opened again elsewhere: that page counts now
        if ((e as { code?: string }).code === 'functions/permission-denied') {
          setReplaced(true);
          window.clearInterval(timer);
        }
      }
    };
    timer = window.setInterval(() => void send(), beatEveryMs);
    // a phone stops timers in the background; count at once on coming back
    const back = () => document.visibilityState === 'visible' && Date.now() - last > beatEveryMs && void send();
    document.addEventListener('visibilitychange', back);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
    };
  }, [lessonId, studentId, ticket, beatEveryMs, live]);

  const sendCode = async (e: FormEvent) => {
    e.preventDefault();
    setCodeError('');
    setSending(true);
    try {
      await httpsCallable(functions, 'submitLessonCode')({ lessonId, studentId, ticket, code });
      setPresence('PRESENT');
      setCode('');
    } catch (err) {
      const m = err instanceof Error ? err.message : '';
      setCodeError(/[\u0600-\u06FF]/.test(m) ? m : 'تعذر إرسال الكود. جرّب تاني.');
    } finally {
      setSending(false);
    }
  };

  const close = () => onClose(latest.current);
  const embed = access.youtubeVideoId || access.jitsiEmbedUrl;
  return (
    <div dir="rtl" className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-4xl max-h-full overflow-y-auto rounded-2xl bg-[#0B1120] border border-[#1F2937] shadow-2xl text-white">
        <DialogGuard onClose={close} label="صفحة الحصة" />
        <div className="px-4 py-3 flex items-center justify-between border-b border-[#1F2937]">
          <div className="font-bold text-sm truncate">{access.title}</div>
          <button type="button" onClick={close} className="p-2.5 rounded-lg hover:bg-white/10 cursor-pointer" aria-label="الخروج من الحصة"><X className="w-5 h-5" /></button>
        </div>
        {embed ? (
          <div onContextMenu={(e) => e.preventDefault()} className="relative w-full aspect-video bg-black overflow-hidden select-none">
            {access.youtubeVideoId ? (
              <iframe {...frame} src={`https://www.youtube-nocookie.com/embed/${access.youtubeVideoId}?rel=0&modestbranding=1&iv_load_policy=3`} title={access.title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen" />
            ) : access.jitsiRoom ? (
              <JitsiRoom room={access.jitsiRoom} title={access.title} watermark={access.watermarkText} />
            ) : (
              <iframe {...frame} src={access.jitsiEmbedUrl as string} title={access.title} allow="camera; microphone; fullscreen; display-capture; autoplay" />
            )}
            <div aria-hidden="true" className={`pointer-events-none absolute inset-0 select-none overflow-hidden z-10 ${access.jitsiRoom ? 'hidden' : ''}`}>
              <div className="absolute -inset-12 grid grid-cols-3 gap-12 place-items-center -rotate-12 opacity-25">
                {Array.from({ length: 9 }, (_, i) => <span key={i} className="font-black text-[11px] sm:text-xs tracking-wider whitespace-nowrap drop-shadow">{access.watermarkText}</span>)}
              </div>
              <span className={`absolute text-white/40 font-black text-xs sm:text-sm tracking-wider px-2 py-0.5 rounded bg-black/20 transition-all duration-1000 ${WATERMARK_AT[shift]}`}>{access.watermarkText}</span>
            </div>
          </div>
        ) : (
          <div className="p-8 text-center space-y-3">
            {safeHttpsUrl(access.url) ? (
              <a href={safeHttpsUrl(access.url) as string} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 min-h-12 px-6 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] font-bold text-sm"><ExternalLink className="w-4 h-4" /> {live ? 'افتح البث' : 'افتح الحصة'}</a>
            ) : (
              <p className="text-sm font-bold text-red-300">رابط الحصة غير آمن أو غير صالح. تواصل مع المدرس.</p>
            )}
            {live ? <p className="text-xs text-slate-300 leading-relaxed">سيب الصفحة دي مفتوحة طول الحصة علشان وقتك يتحسب. لو بتتفرج من الموبايل، اكتب كود الحضور لما المدرس يعرضه.</p> : null}
          </div>
        )}
        {live ? (
          <div className="p-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#1F2937] text-xs">
            <div role="status" className="space-y-0.5">
              <div className={`font-bold ${presence === 'PRESENT' ? 'text-emerald-300' : 'text-amber-200'}`}>{presence === 'PRESENT' ? 'اتسجلت حاضر' : 'دخلت - حضورك لسه جزئي'}</div>
              <div className="text-slate-300">{replaced ? 'الحصة اتفتحت من مكان تاني، والوقت بيتحسب هناك.' : ended ? 'وقت الحصة خلص.' : `اتحسبلك ${minutes} دقيقة. محتاج 70% من الحصة أو كود الحضور.`}</div>
            </div>
            {presence === 'PRESENT' || replaced ? null : (
              <form onSubmit={(e) => void sendCode(e)} className="flex items-center gap-2">
                <input dir="ltr" inputMode="numeric" autoComplete="off" aria-label="كود الحضور" placeholder="كود الحضور" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, ''))} className="w-32 min-h-11 rounded-xl bg-white/10 border border-white/25 px-3 text-center text-base font-bold placeholder:text-xs placeholder:text-slate-300" />
                <button type="submit" disabled={sending || code.length !== 4} className="min-h-11 px-4 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] font-bold disabled:opacity-50 cursor-pointer">{sending ? 'جارٍ...' : 'تأكيد'}</button>
              </form>
            )}
            {codeError ? <p role="alert" className="w-full font-bold text-red-300">{codeError}</p> : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
