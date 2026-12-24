import { useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Info,
  MessageCircle,
  Phone,
  Send,
  Sparkles,
  Copy,
  Check,
} from 'lucide-react';
import {
  WHATSAPP_WEB_URL,
  WHATSAPP_WINDOW_NAME,
  buildWhatsAppUrl,
  displayWhatsAppPhone,
  formatEgyptianWhatsAppPhone,
  openWhatsAppWindow,
} from '../lib/whatsappHelper';
import type { PageProps } from './pageTypes';
import { Badge, cardCls, ghostBtn, inputCls, primaryBtn } from './ui';

interface QuickReply {
  id: string;
  label: string;
  text: string;
}

const QUICK_REPLIES: QuickReply[] = [
  {
    id: 'welcome',
    label: 'ترحيب واستلام الطلب',
    text: 'أهلاً بك في فريق دعم Nexora EDU! تم استلام طلبك وجارٍ مراجعته الآن، سنوافيك بالرد في أقرب وقت.',
  },
  {
    id: 'more_info',
    label: 'طلب تفاصيل إضافية',
    text: 'أهلاً بك، لمساعدتك بشكل أسرع، هل يمكنك إرسال صورة (سكرين شوت) للمشكلة مع توضيح الخطوة التي ظهر عندها الخطأ؟',
  },
  {
    id: 'resolved',
    label: 'تم حل المشكلة',
    text: 'أهلاً بك، يسعدنا إبلاغك بأنه تم حل المشكلة التي أبلغت عنها. يُرجى تحديث الصفحة أو إعادة فتح التطبيق والتأكد، ونحن دائماً في خدمتك!',
  },
  {
    id: 'account_check',
    label: 'التحقق من الحساب',
    text: 'أهلاً بك، يُرجى تزويدنا بالبريد الإلكتروني أو كود الطالب المسجل في المنصة حتى نتمكن من مراجعة حسابك فوراً.',
  },
  {
    id: 'subscription',
    label: 'متابعة الاشتراك',
    text: 'أهلاً أستاذنا الفاضل، نتواصل معكم بخصوص اشتراكك في Nexora EDU. هل يوجد أي استفسار بخصوص التجديد أو المميزات؟',
  },
];

function WhatsAppIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91C21.95 6.45 17.5 2 12.04 2zm5.82 14.01c-.24.68-1.42 1.3-1.95 1.38-.5.08-1.13.11-1.82-.11-.42-.13-.96-.31-1.66-.61-2.92-1.26-4.82-4.2-4.97-4.4-.14-.2-1.18-1.57-1.18-3 0-1.43.75-2.13 1.02-2.42.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.82 2 .89 2.15.07.14.12.31.02.5-.09.2-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.13.58.17.29.75 1.24 1.61 2.01 1.11.99 2.04 1.29 2.33 1.44.29.14.46.12.63-.07.17-.2.72-.84.91-1.13.19-.29.39-.24.65-.14.27.1 1.69.8 1.98.94.29.14.48.22.55.34.07.12.07.7-.17 1.38z" />
    </svg>
  );
}

export function WhatsAppSupportPage({ notify }: PageProps) {
  const [phoneInput, setPhoneInput] = useState('');
  const [message, setMessage] = useState(QUICK_REPLIES[0].text);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [windowOpened, setWindowOpened] = useState(false);

  const normalized = formatEgyptianWhatsAppPhone(phoneInput);
  const waUrl = buildWhatsAppUrl(phoneInput, message);

  const openWebPopup = () => {
    const win = openWhatsAppWindow(WHATSAPP_WEB_URL);
    if (win) {
      setWindowOpened(true);
      notify('تم فتح واتساب ويب في نافذة مستقلة.');
    } else {
      notify('المتصفح منع فتح النافذة المنبثقة — اسمح بالنوافذ المنبثقة لهذا الموقع.', 'err');
    }
  };

  const launchQuickChat = () => {
    if (!waUrl) {
      notify('أدخل رقم هاتف مصري صحيح (مثال: 01012345678).', 'err');
      return;
    }
    const win = openWhatsAppWindow(waUrl);
    if (win) {
      setWindowOpened(true);
      notify(`تم فتح محادثة ${displayWhatsAppPhone(phoneInput)} في نافذة واتساب.`);
    } else {
      notify('المتصفح منع فتح النافذة المنبثقة — اسمح بالنوافذ المنبثقة لهذا الموقع.', 'err');
    }
  };

  const copyTemplate = async (r: QuickReply) => {
    try {
      await navigator.clipboard.writeText(r.text);
      setCopiedId(r.id);
      setTimeout(() => setCopiedId(null), 1800);
      notify('تم نسخ القالب.');
    } catch {
      notify('تعذر النسخ التلقائي.', 'err');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-[#25D366]/15 text-[#25D366] flex items-center justify-center shrink-0">
            <WhatsAppIcon className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 dark:text-white">الدعم عبر واتساب</h1>
            <p className="text-xs text-[var(--text-muted)]">
              التواصل المباشر مع المدرسين والطلاب من نافذة واتساب ويب واحدة وموحدة
            </p>
          </div>
        </div>
        {windowOpened ? (
          <Badge tone="ok">
            <CheckCircle2 className="w-3.5 h-3.5 me-1" />
            النافذة نشطة ({WHATSAPP_WINDOW_NAME})
          </Badge>
        ) : null}
      </div>

      {/* Main WhatsApp Web Popup Card */}
      <section className={`${cardCls} p-6 space-y-4`}>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#25D366]/12 text-[#25D366] text-[11px] font-bold">
              <MessageCircle className="w-3.5 h-3.5" />
              ربط سريع عبر نافذة مستقلة
            </div>
            <h2 className="text-lg font-black text-slate-900 dark:text-white">
              افتح واتساب ويب مرة واحدة وتابع جميع المحادثات في نفس النافذة
            </h2>
            <p className="text-xs text-[var(--text-muted)] leading-relaxed">
              عند الضغط على الزر أدناه ستُفتح نافذة مخصصة باسم ثابت (
              <code dir="ltr" className="px-1.5 py-0.5 rounded bg-[var(--glass-bg-soft)] text-[11px]">
                {WHATSAPP_WINDOW_NAME}
              </code>
              ). امسح رمز QR Code مرة واحدة فقط، وبعدها ستُفتح كل محادثات تذاكر الدعم والتواصل السريع داخل نفس النافذة تلقائياً.
            </p>
          </div>

          <button
            type="button"
            onClick={openWebPopup}
            className="min-h-12 px-6 py-3 rounded-full bg-[#15803D] hover:bg-[#166534] text-white text-sm font-black inline-flex items-center justify-center gap-2.5 shadow-lg shadow-[#25D366]/20 transition cursor-pointer shrink-0"
          >
            <WhatsAppIcon className="w-5 h-5" />
            <span>فتح واتساب ويب في نافذة مستقلة</span>
            <ExternalLink className="w-4 h-4 opacity-85" />
          </button>
        </div>

        {/* Browser iframe restriction notice */}
        <div className="rounded-2xl border border-amber-500/25 bg-amber-500/10 p-3.5 flex items-start gap-2.5 text-xs text-amber-800 dark:text-amber-200 leading-relaxed">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-300" />
          <p>
            <strong>ملاحظة تقنية:</strong> يحجب المتصفح تضمين موقع واتساب ويب مباشرة داخل{' '}
            <code dir="ltr" className="px-1 rounded bg-black/10 dark:bg-white/10">&lt;iframe&gt;</code>{' '}
            بسبب سياسات الأمان الخاصة بواتساب (X-Frame-Options / CSP)، لذلك يتم استخدام نافذة مستقلة قابلة لإعادة الاستخدام لفتح جميع المحادثات بسلاسة وأمان.
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Quick Chat Launcher */}
        <section className={`${cardCls} p-5 space-y-4 xl:col-span-7`}>
          <div className="flex items-center gap-2">
            <Phone className="w-4 h-4 text-[#25D366]" />
            <h2 className="font-black text-sm text-slate-900 dark:text-white">أداة التواصل السريع (Quick Chat Launcher)</h2>
          </div>

          <div className="space-y-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-[var(--text-muted)]">رقم الهاتف المصري</span>
              <input
                type="tel"
                dir="ltr"
                inputMode="tel"
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="01012345678"
                className={`${inputCls} text-left font-mono tracking-wide`}
              />
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] min-h-4">
                {phoneInput.trim() ? (
                  normalized ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-bold">
                      الصيغة الدولية: <span dir="ltr" className="font-mono">{normalized}</span> ({displayWhatsAppPhone(normalized)})
                    </span>
                  ) : (
                    <span className="text-rose-500 font-bold">
                      رقم غير مكتمل أو غير صحيح — أدخل رقم هاتف مصري (11 رقم يبدأ بـ 01)
                    </span>
                  )
                ) : (
                  <span className="text-[var(--text-subtle)]">
                    يدعم الأرقام بصيغة 010... أو +2010... أو 2010... والأرقام العربية
                  </span>
                )}
              </div>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-bold text-[var(--text-muted)]">الرسالة</span>
              <textarea
                rows={4}
                dir="auto"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="اكتب رسالتك هنا أو اختر قالباً جاهزاً من القائمة الجانبية..."
                className={`${inputCls} resize-y leading-relaxed`}
              />
            </label>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                disabled={!waUrl}
                onClick={launchQuickChat}
                className="min-h-11 px-5 py-2.5 rounded-full bg-[#15803D] hover:bg-[#166534] text-white text-xs font-black inline-flex items-center gap-2 disabled:opacity-45 disabled:cursor-not-allowed transition cursor-pointer"
                title={!waUrl ? 'أدخل رقم هاتف مصري صحيح أولاً' : 'فتح المحادثة في نافذة واتساب'}
              >
                <WhatsAppIcon className="w-4 h-4" />
                <span>بدء المحادثة في واتساب</span>
                <Send className="w-3.5 h-3.5" />
              </button>

              {waUrl ? (
                <a
                  href={waUrl}
                  target={WHATSAPP_WINDOW_NAME}
                  rel="noopener"
                  className={ghostBtn}
                >
                  فتح رابط wa.me مباشرة
                </a>
              ) : null}

              <button
                type="button"
                onClick={() => setMessage('')}
                className={ghostBtn}
                disabled={!message}
              >
                مسح النص
              </button>
            </div>
          </div>
        </section>

        {/* Quick Reply Templates */}
        <section className={`${cardCls} p-5 space-y-3 xl:col-span-5`}>
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="font-black text-sm text-slate-900 dark:text-white">قوالب الردود السريعة</h2>
          </div>
          <p className="text-[11px] text-[var(--text-muted)]">
            اضغط على أي قالب لإدراجه فوراً في خانة الرسالة.
          </p>

          <div className="space-y-2">
            {QUICK_REPLIES.map((r) => {
              const selected = message.trim() === r.text.trim();
              return (
                <div
                  key={r.id}
                  className={`rounded-2xl border p-3 transition space-y-1.5 ${
                    selected
                      ? 'border-[#25D366]/50 bg-[#25D366]/8'
                      : 'border-[var(--glass-border)] bg-[var(--glass-bg-soft)] hover:border-[var(--accent-border)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setMessage(r.text)}
                      className="text-xs font-bold text-slate-900 dark:text-white text-start cursor-pointer flex-1"
                    >
                      {r.label}
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyTemplate(r)}
                      aria-label={`نسخ قالب ${r.label}`}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-main)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
                    >
                      {copiedId === r.id ? <Check className="w-3.5 h-3.5 text-[#25D366]" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                  <p
                    onClick={() => setMessage(r.text)}
                    className="text-[11px] text-[var(--text-muted)] leading-relaxed cursor-pointer line-clamp-2"
                  >
                    {r.text}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
