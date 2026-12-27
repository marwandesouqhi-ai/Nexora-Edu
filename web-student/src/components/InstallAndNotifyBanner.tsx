import { useEffect, useState } from 'react';
import { Bell, Download, HelpCircle, RefreshCw, Smartphone, X } from 'lucide-react';
import { hasVapidKey, registerPushToken, type PushContext } from '../lib/pushNotifications';
import { InstallGuideModal } from './InstallGuideModal';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const INSTALL_DISMISS_KEY = 'nexora_pwa_install_dismissed';
const INSTALLED_KEY = 'nexora_pwa_installed';
const NOTIFY_DISMISS_KEY = 'nexora_pwa_notify_dismissed';

function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as { standalone?: boolean }).standalone === true
  );
}

function isIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/i.test(ua) && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
}

export function InstallAndNotifyBanner({
  showTeacherShareButton = false,
  externalGuideOpen,
  onCloseExternalGuide,
  pushContext,
  hideInlineBanners = false,
}: {
  showTeacherShareButton?: boolean;
  externalGuideOpen?: boolean;
  onCloseExternalGuide?: () => void;
  pushContext?: PushContext;
  hideInlineBanners?: boolean;
}) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [waitingReg, setWaitingReg] = useState<ServiceWorkerRegistration | null>(
    () => (window as { __nexoraWaitingReg?: ServiceWorkerRegistration }).__nexoraWaitingReg ?? null
  );
  const [updatingSw, setUpdatingSw] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [notifyToast, setNotifyToast] = useState<string | null>(null);

  const [installDismissed, setInstallDismissed] = useState<boolean>(() => {
    try {
      return (
        localStorage.getItem(INSTALL_DISMISS_KEY) === '1' ||
        localStorage.getItem(INSTALLED_KEY) === '1'
      );
    } catch {
      return false;
    }
  });
  const [alreadyInstalled, setAlreadyInstalled] = useState<boolean>(() => {
    if (isStandaloneMode()) return true;
    try {
      return localStorage.getItem(INSTALLED_KEY) === '1';
    } catch {
      return false;
    }
  });

  const markInstalled = () => {
    setAlreadyInstalled(true);
    setInstallDismissed(true);
    setDeferredPrompt(null);
    try {
      localStorage.setItem(INSTALLED_KEY, '1');
      localStorage.setItem(INSTALL_DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  };

  const [notifyDismissed, setNotifyDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(NOTIFY_DISMISS_KEY) === '1';
    } catch {
      return false;
    }
  });

  const [permState, setPermState] = useState<NotificationPermission>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return Notification.permission;
    }
    return 'denied';
  });

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      if (alreadyInstalled) return;
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => markInstalled();
    const onSwUpdate = (e: Event) => {
      const reg = (e as CustomEvent<ServiceWorkerRegistration>).detail;
      setWaitingReg(reg);
    };

    // Detect already-installed PWA when supported (Chrome/Edge)
    const navWithApps = navigator as Navigator & {
      getInstalledRelatedApps?: () => Promise<Array<{ platform?: string }>>;
    };
    if (typeof navWithApps.getInstalledRelatedApps === 'function') {
      navWithApps
        .getInstalledRelatedApps()
        .then((apps) => {
          if (Array.isArray(apps) && apps.length > 0) markInstalled();
        })
        .catch(() => undefined);
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener('nexora-sw-update', onSwUpdate);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('nexora-sw-update', onSwUpdate);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [alreadyInstalled]);

  const standalone = isStandaloneMode();
  const ios = isIosSafari();
  const showInstallCard = !standalone && !alreadyInstalled && !installDismissed && (Boolean(deferredPrompt) || ios);
  const PUSH_READY = Boolean(pushContext) && hasVapidKey();

  useEffect(() => {
    if (pushContext && hasVapidKey() && permState === 'granted') {
      void registerPushToken(pushContext);
    }
  }, [pushContext?.uid, pushContext?.role, pushContext?.ownerUid, permState]);
  const showNotifyCard =
    PUSH_READY &&
    typeof window !== 'undefined' &&
    'Notification' in window &&
    permState !== 'granted' &&
    !notifyDismissed;

  const dismissInstall = () => {
    setInstallDismissed(true);
    try {
      localStorage.setItem(INSTALL_DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  };

  const dismissNotify = () => {
    setNotifyDismissed(true);
    try {
      localStorage.setItem(NOTIFY_DISMISS_KEY, '1');
    } catch {
      /* ignore */
    }
  };

  const handleInstallNow = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') markInstalled();
      return;
    }
    setGuideOpen(true);
  };

  const handleRequestNotifications = async () => {
    if (!('Notification' in window)) return;
    try {
      const result = await Notification.requestPermission();
      setPermState(result);
      if (result === 'granted') {
        if (pushContext) {
          const res = await registerPushToken(pushContext);
          setNotifyToast(
            res.ok
              ? 'تم تفعيل الإشعارات الفورية بنجاح!'
              : 'تم منح إذن الإشعارات وسيتم مزامنة الجهاز تلقائياً.'
          );
        } else {
          setNotifyToast('تم تفعيل الإشعارات بنجاح!');
        }
        setTimeout(() => setNotifyToast(null), 3500);
      } else if (result === 'denied') {
        setNotifyToast('تم حظر الإشعارات — يمكنك تفعيلها من إعدادات المتصفح أو اتباع الدليل.');
        setTimeout(() => setNotifyToast(null), 5000);
      }
    } catch {
      setGuideOpen(true);
    }
  };

  const applySwUpdate = () => {
    setUpdatingSw(true);
    (window as { __nexoraUserConfirmedUpdate?: boolean }).__nexoraUserConfirmedUpdate = true;
    if (waitingReg?.waiting) {
      waitingReg.waiting.postMessage({ type: 'SKIP_WAITING' });
      window.setTimeout(() => window.location.reload(), 800);
    } else {
      window.location.reload();
    }
  };

  const modalVisible = guideOpen || Boolean(externalGuideOpen);

  return (
    <>
      {/* Non-disruptive SW Update Prompt */}
      {waitingReg ? (
        <div
          dir="rtl"
          className="no-print fixed bottom-20 md:bottom-5 left-5 z-[120] px-4 py-3 rounded-2xl glass-strong text-[var(--text-main)] border border-[var(--accent-border)] shadow-2xl flex items-center gap-3"
        >
          <RefreshCw className="w-4 h-4 text-[var(--accent)] shrink-0" />
          <span className="text-xs font-bold">يتوفر تحديث جديد للمنصة</span>
          <button
            type="button"
            onClick={applySwUpdate}
            disabled={updatingSw}
            className="px-3 py-1 rounded-xl bg-[var(--accent)] hover:bg-[var(--accent)] disabled:opacity-60 text-white text-xs font-black cursor-pointer"
          >
            {updatingSw ? 'جارٍ التحديث...' : 'اضغط للتحديث'}
          </button>
        </div>
      ) : null}

      {notifyToast ? (
        <div
          dir="rtl"
          className="no-print fixed bottom-20 md:bottom-5 left-5 z-[75] px-4 py-3 rounded-2xl glass-strong text-[var(--text-main)] border border-[var(--accent-border)] shadow-xl text-xs font-bold"
        >
          {notifyToast}
        </div>
      ) : null}

      {!hideInlineBanners ? (
      <div dir="rtl" className="no-print space-y-2.5">
        {showInstallCard ? (
          <div className="p-3.5 rounded-2xl bg-gradient-to-l from-[var(--accent-from)]/15 via-[#06B6D4]/10 to-transparent border border-[var(--accent-border)]/30 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl accent-btn flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-black text-xs text-slate-900 dark:text-white">
                  ثبّت تطبيق Nexora Edu على هاتفك لتجربة أسرع وإشعارات فورية
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {ios
                    ? 'يدعم التثبيت على الشاشة الرئيسية لمتصفح Safari'
                    : 'يعمل كتطبيق مستقل مع تخزين ذكي للبيانات'}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleInstallNow}
                className="px-3 py-1.5 rounded-xl accent-btn text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تثبيت الآن</span>
              </button>
              <button
                type="button"
                onClick={() => setGuideOpen(true)}
                className="px-3 py-1.5 rounded-xl border border-[var(--glass-border)] bg-white/80 dark:bg-[var(--glass-bg)] text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>طريقة التثبيت</span>
              </button>
              <button
                type="button"
                onClick={dismissInstall}
                aria-label="إغلاق"
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-[var(--glass-bg-soft)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : null}

        {showNotifyCard ? (
          <div className="p-3.5 rounded-2xl bg-gradient-to-l from-[#06B6D4]/15 to-transparent border border-[var(--accent-border)]/30 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[var(--accent)] text-white flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="font-black text-xs text-slate-900 dark:text-white">
                  فعّل الإشعارات ليصلك تنبيه الحضور والاشتراكات لحظة بلحظة
                </div>
                {permState === 'denied' ? (
                  <div className="text-[11px] text-amber-600 dark:text-amber-300">
                    تم حظر الإشعارات سابقاً — اضغط &quot;طريقة التثبيت&quot; لمعرفة خطوات إعادة التفعيل
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleRequestNotifications}
                className="px-3 py-1.5 rounded-xl bg-[var(--accent)] hover:bg-[#0891B2] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                <span>تفعيل الإشعارات</span>
              </button>
              <button
                type="button"
                onClick={dismissNotify}
                aria-label="إغلاق"
                className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200/60 dark:hover:bg-[var(--glass-bg-soft)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : null}
      </div>
      ) : null}

      <InstallGuideModal
        open={modalVisible}
        onClose={() => {
          setGuideOpen(false);
          onCloseExternalGuide?.();
        }}
        showTeacherShareButton={showTeacherShareButton}
      />
    </>
  );
}
