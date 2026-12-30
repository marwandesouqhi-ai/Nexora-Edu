import { useEffect, useRef, useState } from 'react';
import { Loader2, Video } from 'lucide-react';

export interface JitsiRoomInfo {
  domain: string;
  roomName: string;
  token: string | null;
  enforced: boolean;
  subject: string;
}

declare global {
  interface Window {
    JitsiMeetExternalAPI?: new (domain: string, options: Record<string, unknown>) => { dispose: () => void };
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
    script.onerror = () => reject(new Error('jitsi-load-failed'));
    document.head.appendChild(script);
  });

/**
 * The student side of the room. One screen, one button: a phone gets in without a maze, and the camera and
 * mic choices happen inside Jitsi's own pre-join, which is already usable on a phone.
 */
export function JitsiRoom({ room, title, watermark }: { room: JitsiRoomInfo; title: string; watermark: string }) {
  const holder = useRef<HTMLDivElement | null>(null);
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!joined || !holder.current) return;
    let disposed = false;
    let instance: { dispose: () => void } | null = null;
    setLoading(true);
    void (async () => {
      try {
        await loadApi(room.domain);
        if (disposed || !holder.current || !window.JitsiMeetExternalAPI) return;
        instance = new window.JitsiMeetExternalAPI(room.domain, {
          roomName: room.roomName,
          parentNode: holder.current,
          subject: room.subject || title,
          ...(room.token ? { jwt: room.token } : {}),
          configOverwrite: {
            defaultLanguage: 'ar',
            disableDeepLinking: true,
            prejoinConfig: { enabled: true },
            startWithAudioMuted: false,
            enableWelcomePage: false,
            disableInviteFunctions: true,
            notifications: [],
            toolbarButtons: ['microphone', 'camera', 'raisehand', 'chat', 'tileview', 'fullscreen', 'hangup'],
          },
          interfaceConfigOverwrite: {
            DEFAULT_BACKGROUND: '#0B1120',
            DEFAULT_LOCAL_DISPLAY_NAME: 'طالب',
            DEFAULT_REMOTE_DISPLAY_NAME: 'مشارك',
            MOBILE_APP_PROMO: false,
            SHOW_JITSI_WATERMARK: false,
            DISABLE_JOIN_LEAVE_NOTIFICATIONS: true,
            HIDE_INVITE_MORE_HEADER: true,
          },
        });
      } catch {
        setError('تعذر تشغيل الغرفة. جرّب تحديث الصفحة.');
      } finally {
        setLoading(false);
      }
    })();
    return () => {
      disposed = true;
      try {
        instance?.dispose();
      } catch {
        /* already gone */
      }
    };
  }, [joined, room, title]);

  if (!joined) {
    return (
      <div className="p-6 sm:p-10 text-center space-y-4">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-[#1D4ED8]/15 grid place-items-center">
          <Video className="w-6 h-6 text-[#1D4ED8] dark:text-[#60A5FA]" />
        </div>
        <div>
          <div className="font-black text-sm">{title}</div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            هتدخل كطالب عادي. المدرس هو اللي بيدير الغرفة، ولو الغرفة مقفولة هتستنى لحد ما يفتحلك.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setJoined(true)}
          className="inline-flex items-center gap-2 min-h-12 px-6 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] font-bold text-sm text-white"
        >
          <Video className="w-4 h-4" />
          دخول الحصة
        </button>
        {error ? <p role="alert" className="text-xs font-bold text-red-500">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="relative w-full aspect-video bg-black overflow-hidden">
      {loading ? (
        <div className="absolute inset-0 grid place-items-center">
          <Loader2 className="w-6 h-6 animate-spin text-white" />
        </div>
      ) : null}
      <div ref={holder} className="w-full h-full" />
      <div aria-hidden="true" className="pointer-events-none absolute top-2 end-2 z-10 rounded bg-black/35 px-2 py-0.5 text-[10px] font-black tracking-wider text-white/45">
        {watermark}
      </div>
    </div>
  );
}
