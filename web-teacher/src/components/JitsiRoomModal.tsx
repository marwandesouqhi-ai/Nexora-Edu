import { useEffect, useRef, useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { Loader2, MicOff, Lock, KeyRound, UserMinus, X } from 'lucide-react';
import { functions } from '../lib/firebase';
import { userMessage } from '../lib/userMessage';

interface Room {
  domain: string;
  roomName: string;
  moderator: boolean;
  token: string | null;
  enforced: boolean;
  subject: string;
  lessonId: string;
  interface: Record<string, unknown>;
}

declare global {
  interface Window {
    JitsiMeetExternalAPI?: new (domain: string, options: Record<string, unknown>) => {
      addEventListener: (event: string, cb: (data: { participantId?: string; role?: string }) => void) => void;
      executeCommand: (command: string, ...args: unknown[]) => void;
      getParticipantsInfo: () => { participantId: string; displayName: string; formattedDisplayName?: string }[];
      dispose: () => void;
    };
  }
}

const loadApi = (domain: string) =>
  new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[data-jitsi="${domain}"]`);
    if (existing) {
      if (window.JitsiMeetExternalAPI) resolve();
      else existing.addEventListener('load', () => resolve(), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = `https://${domain}/external_api.js`;
    script.async = true;
    script.dataset.jitsi = domain;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('تعذر تحميل Jitsi'));
    document.head.appendChild(script);
  });

/**
 * The teacher's own room. The token (when the server signs one) is what makes them moderator; the buttons
 * below are the IFrame API commands, which only a moderator may run.
 */
export function JitsiRoomModal({ lessonId, title, onClose }: { lessonId: string; title: string; onClose: () => void }) {
  const holder = useRef<HTMLDivElement | null>(null);
  // The IFrame API object; it has no official types, so it is kept loosely typed.
  const api = useRef<any>(null);
  const [room, setRoom] = useState<Room | null>(null);
  const [error, setError] = useState('');
  const [isModerator, setIsModerator] = useState(false);
  const [lobbyOn, setLobbyOn] = useState(false);
  const [note, setNote] = useState('');

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const r = (await httpsCallable<{ lessonId: string }, Room>(functions, 'getTeacherLessonRoom')({ lessonId })).data;
        if (!alive) return;
        setRoom(r);
      } catch (e) {
        if (alive) setError(userMessage(e, 'تعذر فتح غرفة الحصة'));
      }
    })();
    return () => {
      alive = false;
    };
  }, [lessonId]);

  useEffect(() => {
    if (!room || !holder.current) return;
    let disposed = false;
    void (async () => {
      try {
        await loadApi(room.domain);
        if (disposed || !holder.current || !window.JitsiMeetExternalAPI) return;
        const instance = new window.JitsiMeetExternalAPI(room.domain, {
          roomName: room.roomName,
          parentNode: holder.current,
          subject: room.subject,
          ...(room.token ? { jwt: room.token } : {}),
          configOverwrite: {
            defaultLanguage: 'ar',
            disableDeepLinking: true,
            prejoinConfig: { enabled: true },
            startWithAudioMuted: false,
            startWithVideoMuted: false,
            enableWelcomePage: false,
            disableInviteFunctions: true,
            notifications: [],
            toolbarButtons: room.interface.TOOLBAR_BUTTONS,
          },
          interfaceConfigOverwrite: {
            ...room.interface,
            DEFAULT_REMOTE_DISPLAY_NAME: 'طالب',
            HIDE_INVITE_MORE_HEADER: true,
          },
        });
        api.current = instance;
        instance.addEventListener('participantRoleChanged', (e) => setIsModerator(e.role === 'moderator'));
        instance.addEventListener('videoConferenceJoined', (e) => setIsModerator(Boolean(e?.role === 'moderator' || room.moderator)));
      } catch {
        setError('تعذر تشغيل غرفة Jitsi. جرّب تحديث الصفحة.');
      }
    })();
    return () => {
      disposed = true;
      try {
        api.current?.dispose();
      } catch {
        /* the iframe was already gone */
      }
      api.current = null;
    };
  }, [room]);

  const command = (name: string, ...args: unknown[]) => {
    try {
      api.current?.executeCommand(name, ...args);
    } catch {
      setNote('الأمر مش متاح في الغرفة دي.');
    }
  };

  const muteAll = () => {
    command('muteEveryone');
    setNote('اتكتم صوت الجميع. كل طالب يقدر يشغّل المايك بنفسه لو حب.');
  };
  const lockRoom = () => {
    command('toggleLobby', !lobbyOn);
    setLobbyOn((v) => !v);
    setNote(lobbyOn ? 'الغرفة اتفتحت، أي حد عنده اللينك يدخل.' : 'الغرفة اتقفلت، وأي حد جديد هيستنى لحد ما توافق عليه.');
  };
  const setPassword = () => {
    const value = window.prompt('كلمة سر الغرفة (اكتبها وابعت للطلاب)') || '';
    if (!value) return;
    command('password', value);
    setNote('اتحطت كلمة سر للغرفة.');
  };
  const removeSomeone = () => {
    const list: { participantId: string; displayName: string }[] = api.current?.getParticipantsInfo?.() || [];
    const others = list.filter((p) => p.displayName && !p.displayName.includes('(me)'));
    if (others.length === 0) {
      setNote('مفيش مشاركين تانيين في الغرفة دلوقتي.');
      return;
    }
    const names = others.map((p, i) => `${i + 1}. ${p.displayName}`).join('\n');
    const pick = window.prompt(`مين تحب تخرجه؟ اكتب الرقم\n${names}`) || '';
    const index = Number(pick) - 1;
    if (!others[index]) return;
    command('kickParticipant', others[index].participantId);
    setNote('تم إخراج المشارك من الغرفة.');
  };

  return (
    <div dir="rtl" className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5">
      <div className="w-full max-w-5xl rounded-2xl bg-[#0B1120] border border-[#1F2937] text-white shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-b border-[#1F2937]">
          <div className="min-w-0">
            <div className="text-sm font-black truncate">غرفة الحصة: {title}</div>
            <div className="text-[10px] text-slate-400 truncate" dir="ltr">
              {room ? `${room.domain}/${room.roomName}` : 'جارٍ تجهيز الغرفة...'}
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg hover:bg-white/10" aria-label="إغلاق الغرفة">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error ? (
          <div role="alert" className="p-6 text-center text-sm font-bold text-rose-300">{error}</div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b border-[#1F2937] text-[11px] font-bold">
              <button type="button" onClick={muteAll} className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5">
                <MicOff className="w-3.5 h-3.5" /> كتم الجميع
              </button>
              <button type="button" onClick={lockRoom} className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5">
                <Lock className="w-3.5 h-3.5" /> {lobbyOn ? 'افتح الغرفة' : 'اقفل الغرفة'}
              </button>
              <button type="button" onClick={setPassword} className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5">
                <KeyRound className="w-3.5 h-3.5" /> كلمة سر
              </button>
              <button type="button" onClick={removeSomeone} className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1.5">
                <UserMinus className="w-3.5 h-3.5" /> إخراج مشارك
              </button>
              <span className={`ms-auto rounded-full px-2 py-0.5 ${isModerator ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-200'}`}>
                {isModerator ? 'أنت مدير الغرفة' : room?.enforced ? 'جارٍ التحقق من صلاحية المدير' : 'ابدأ الغرفة لتكون المدير'}
              </span>
            </div>
            {note ? <div className="px-3 py-1.5 text-[10px] font-bold text-slate-300 border-b border-[#1F2937]">{note}</div> : null}
            <div className="relative">
              {!room ? (
                <div className="h-[70vh] grid place-items-center">
                  <Loader2 className="w-6 h-6 animate-spin text-[#60A5FA]" />
                </div>
              ) : null}
              <div ref={holder} className="w-full h-[70vh] bg-black" />
            </div>
          </>
        )}
      </div>
    </div>
  );
}
