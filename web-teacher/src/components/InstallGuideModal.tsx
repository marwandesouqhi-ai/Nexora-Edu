import { useState } from 'react';
import { DialogGuard } from './DialogGuard';
import { Bell, Check, Copy, Download, Monitor, MoreVertical, Share, Smartphone, X } from 'lucide-react';

interface InstallGuideModalProps {
  open: boolean;
  onClose: () => void;
  showTeacherShareButton?: boolean;
  portalUrl?: string;
}

export function InstallGuideModal({
  open,
  onClose,
  showTeacherShareButton = false,
  portalUrl = 'https://nexora-edu-app.web.app/portal',
}: InstallGuideModalProps) {
  const [osTab, setOsTab] = useState<'android' | 'ios' | 'desktop'>(() => {
    if (typeof navigator !== 'undefined') {
      const ua = navigator.userAgent;
      if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
      if (/Android/i.test(ua)) return 'android';
      return 'desktop';
    }
    return 'android';
  });
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const whatsappGuideMsg =
    `أهلاً بكم في منصة Nexora EDU لمتابعة الحضور والاشتراكات والامتحانات!\n\n` +
    `📌 رابط البوابة: ${portalUrl}\n\n` +
    `📱 لتثبيت التطبيق على موبايلك وتفعيل الإشعارات:\n` +
    `1️⃣ للأندرويد (Chrome): افتح الرابط من متصفح Chrome ← اضغط على الثلاث نقاط (⋮) ← اختر "تثبيت التطبيق" (Install App) ← افتح التطبيق واضغط "سماح" للإشعارات.\n` +
    `2️⃣ للآيفون (Safari): افتح الرابط من متصفح Safari ← اضغط زر المشاركة (⬆️) ← اختر "إضافة إلى الصفحة الرئيسية" (Add to Home Screen) ← افتح التطبيق من الشاشة الرئيسية واضغط "تفعيل الإشعارات" ثم "سماح".\n` +
    `3️⃣ للكمبيوتر (Chrome / Edge / Safari): افتح الرابط في Chrome أو Edge ← اضغط أيقونة التثبيت (⊕ / 📥) داخل شريط العنوان بالأعلى ثم "تثبيت" (Install). في Mac Safari اختر File ← Add to Dock.`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(whatsappGuideMsg);
      setCopied(true);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = whatsappGuideMsg;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        setCopied(true);
        setTimeout(() => setCopied(false), 3000);
      } catch {
        /* ignore */
      }
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        dir="rtl"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg glass-card rounded-3xl shadow-2xl overflow-hidden"
      >
        <DialogGuard onClose={onClose} />
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--glass-border)]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[var(--accent)]/15 text-[var(--accent)] flex items-center justify-center">
              <Smartphone className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-black text-sm text-slate-900 dark:text-white">
                تثبيت التطبيق وتفعيل الإشعارات
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                دليل سريع لتشغيل Nexora EDU كتطبيق على هاتفك
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق الدليل"
            className="min-w-10 min-h-10 flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:bg-[var(--glass-bg-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/50 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[78vh] overflow-y-auto">
          {/* OS Tabs */}
          <div className="grid grid-cols-3 p-1 rounded-2xl bg-slate-100 dark:bg-[var(--bg-base)] border border-[var(--glass-border)] gap-1">
            <button
              type="button"
              onClick={() => setOsTab('android')}
              className={`py-2 px-1 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                osTab === 'android'
                  ? 'bg-[var(--glass-bg)] backdrop-blur-xl text-[var(--accent)] shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              الأندرويد (Chrome)
            </button>
            <button
              type="button"
              onClick={() => setOsTab('ios')}
              className={`py-2 px-1 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                osTab === 'ios'
                  ? 'bg-[var(--glass-bg)] backdrop-blur-xl text-[var(--accent)] shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              الآيفون (Safari)
            </button>
            <button
              type="button"
              onClick={() => setOsTab('desktop')}
              className={`py-2 px-1 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                osTab === 'desktop'
                  ? 'bg-[var(--glass-bg)] backdrop-blur-xl text-[var(--accent)] shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              الكمبيوتر (Desktop)
            </button>
          </div>

          {osTab === 'android' ? (
            <div className="space-y-3 text-xs text-slate-700 dark:text-slate-200">
              <div className="p-3.5 rounded-2xl bg-[var(--glass-bg-soft)] flex gap-3">
                <span className="w-6 h-6 rounded-full accent-btn font-black flex items-center justify-center shrink-0">
                  1
                </span>
                <div>
                  <div className="font-bold">افتح الموقع من متصفح Google Chrome</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5" dir="ltr">
                    {typeof window !== 'undefined' ? window.location.origin : 'https://nexora-edu-app.web.app'}
                  </div>
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--glass-bg-soft)] flex gap-3">
                <span className="w-6 h-6 rounded-full accent-btn font-black flex items-center justify-center shrink-0">
                  2
                </span>
                <div>
                  <div className="font-bold flex items-center gap-1 flex-wrap">
                    <span>اضغط على الثلاث نقاط</span>
                    <MoreVertical className="w-3.5 h-3.5 inline text-[var(--accent)]" />
                    <span>في أعلى المتصفح</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    ثم اختر <b>&quot;تثبيت التطبيق&quot; (Install App)</b> أو &quot;الإضافة إلى الشاشة الرئيسية&quot;.
                  </div>
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--glass-bg-soft)] flex gap-3">
                <span className="w-6 h-6 rounded-full accent-btn font-black flex items-center justify-center shrink-0">
                  3
                </span>
                <div>
                  <div className="font-bold flex items-center gap-1">
                    <Bell className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>افتح الأيقونة واضغط &quot;سماح&quot; (Allow) للإشعارات</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    إذا رفضت الإشعارات بالخطأ: اضغط مطولاً على أيقونة التطبيق ← معلومات التطبيق (App Info) ← الإشعارات (Notifications) ← تفعيل.
                  </div>
                </div>
              </div>
            </div>
          ) : osTab === 'desktop' ? (
            <div className="space-y-3 text-xs text-slate-700 dark:text-slate-200">
              <div className="p-3.5 rounded-2xl bg-[var(--glass-bg-soft)] flex gap-3">
                <span className="w-6 h-6 rounded-full bg-[var(--accent)] text-white font-black flex items-center justify-center shrink-0">
                  1
                </span>
                <div>
                  <div className="font-bold flex items-center gap-1">
                    <Monitor className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>افتح المنصة من متصفح Chrome أو Edge</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    على ويندوز أو ماك، يمكنك تثبيت Nexora EDU كبرنامج مستقل على سطح المكتب.
                  </div>
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--glass-bg-soft)] flex gap-3">
                <span className="w-6 h-6 rounded-full bg-[var(--accent)] text-white font-black flex items-center justify-center shrink-0">
                  2
                </span>
                <div>
                  <div className="font-bold flex items-center gap-1">
                    <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>اضغط أيقونة التثبيت في شريط العنوان بالأعلى</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    أو افتح القائمة <b>(⋮)</b> واختر <b>&quot;تثبيت التطبيق&quot; (Install Nexora EDU)</b>.
                    في <b>Safari (macOS)</b> اختر <b>File ← Add to Dock</b>.
                  </div>
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--glass-bg-soft)] flex gap-3">
                <span className="w-6 h-6 rounded-full bg-[var(--accent)] text-white font-black flex items-center justify-center shrink-0">
                  3
                </span>
                <div>
                  <div className="font-bold flex items-center gap-1">
                    <Bell className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>افتحه من سطح المكتب وفعّل الإشعارات</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    سيعمل بنافذة مستقلة سريعة بدون شريط المتصفح، ولن يظهر إشعار التثبيت مرة أخرى بعد التثبيت.
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3 text-xs text-slate-700 dark:text-slate-200">
              <div className="p-3.5 rounded-2xl bg-[var(--glass-bg-soft)] flex gap-3">
                <span className="w-6 h-6 rounded-full bg-[var(--accent)] text-white font-black flex items-center justify-center shrink-0">
                  1
                </span>
                <div>
                  <div className="font-bold">افتح الرابط باستخدام متصفح Safari الأساسي</div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    تأكد من الفتح في Safari وليس داخل متصفح واتساب أو تليجرام.
                  </div>
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--glass-bg-soft)] flex gap-3">
                <span className="w-6 h-6 rounded-full bg-[var(--accent)] text-white font-black flex items-center justify-center shrink-0">
                  2
                </span>
                <div>
                  <div className="font-bold flex items-center gap-1">
                    <span>اضغط على زر المشاركة</span>
                    <Share className="w-3.5 h-3.5 inline text-[var(--accent)]" />
                    <span>أسفل الشاشة</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    مرر للأسفل واختر <b>&quot;إضافة إلى الصفحة الرئيسية&quot; (Add to Home Screen)</b> ثم اضغط إضافة.
                  </div>
                </div>
              </div>
              <div className="p-3.5 rounded-2xl bg-[var(--glass-bg-soft)] flex gap-3">
                <span className="w-6 h-6 rounded-full bg-[var(--accent)] text-white font-black flex items-center justify-center shrink-0">
                  3
                </span>
                <div>
                  <div className="font-bold flex items-center gap-1">
                    <Bell className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>افتح التطبيق من الشاشة الرئيسية وفعّل الإشعارات</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    اضغط زر <b>&quot;تفعيل الإشعارات&quot;</b> ثم اختر <b>&quot;سماح&quot; (Allow)</b>.
                  </div>
                </div>
              </div>
            </div>
          )}

          {showTeacherShareButton ? (
            <button
              type="button"
              onClick={handleCopy}
              className="w-full py-3 px-4 rounded-2xl bg-[#15803D] hover:bg-[#166534] text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
            >
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>
                {copied
                  ? 'تم نسخ رسالة الإرشادات بنجاح!'
                  : 'نسخ رسالة الإرشادات لإرسالها للطلبة على واتساب'}
              </span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
