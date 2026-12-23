import { useState } from 'react';
import { Languages, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useDarkMode } from '../hooks/useDarkMode';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { PublicFooter } from '../components/PublicFooter';

/** Edit this single constant to change the support address shown on the page. */
const SUPPORT_EMAIL = 'support@nexoraedu.app';
const UPDATED = '2026-12-21';

type Lang = 'ar' | 'en';
interface Section { h: string; p?: string[]; ul?: string[] }

const CONTENT: Record<Lang, { title: string; intro: string; updated: string; sections: Section[]; back: string }> = {
  ar: {
    title: 'سياسة الخصوصية',
    updated: `آخر تحديث: ${UPDATED}`,
    back: 'العودة للرئيسية',
    intro:
      'تصف هذه السياسة كيف تجمع منصة NexoraEDU (نيكسورا إديو) البيانات وتستخدمها وتحميها عبر بوابة المدرسين والمساعدين، ودليل المدرسين العام، وبوابة الطلاب وأولياء الأمور.',
    sections: [
      {
        h: '1. البيانات التي نجمعها',
        ul: [
          'حسابات المعلمين والمساعدين: الاسم، البريد الإلكتروني، رقم الهاتف (بصيغة موحدة للتواصل وتأكيد الهوية قبل النشر)، المادة الدراسية، المحافظة/المدينة، بيانات المجموعات والعروض، وإحداثيات موقع السنتر (اختيارية ومقربة لحماية الخصوصية).',
          'سجلات الطلاب وأولياء الأمور: اسم الطالب، أكواد التفعيل (STU / PAR)، المرحلة والمجموعة الدراسية، أرقام الهواتف (مشفّرة)، وحساب الطالب عند إرسال طلب اشتراك عبر الدليل.',
          'بيانات تعليمية وحصص أونلاين: سجلات الحضور والانصراف (QR أو حضور تلقائي من الحصة الأونلاين)، حالة الاشتراكات الشهرية، درجات الامتحانات، ومراجعات/تقييمات المدرسين (يُحفظ الاسم مختصراً مثل «أحمد م.»).',
          'بيانات مالية ودفعات: قيمة الاشتراك، رسوم المعالجة الإلكترونية، عمولة المنصة، الرقم المرجعي للعملية، اسم بوابة الدفع (Kashier / EasyKash)، حالة التسوية، وبيانات طلبات سحب الأرباح (لا نخزّن أبداً أرقام البطاقات البنكية أو CVV).',
          'رموز الإشعارات (Web Push Tokens): رموز FCM اختيارية عند موافقة المستخدم على تنبيهات البث المباشر أو إعلانات الإدارة، ومربوطة بصلاحية المعلم والمجموعة فقط.',
          'بيانات تشغيلية: تذاكر الدعم الفني، سجلات الأمان، وحالة مراجعة واعتماد حساب المدرس (draft / pending / approved / rejected).',
        ],
      },
      {
        h: '2. كيف نستخدم البيانات',
        p: ['تُستخدم البيانات حصراً لتشغيل خدمات التعليم وإدارة المجموعات والدليل العام:'],
        ul: [
          'مراجعة واعتماد هوية المدرسين قبل نشر حساباتهم ومجموعاتهم للطلاب في الدليل العام.',
          'عرض أقرب المدرسين للطالب باستخدام الموقع الجغرافي (يعمل موقع الطالب محلياً في المتصفح sessionStorage فقط ولا يُرسل أو يُخزّن على خوادمنا).',
          'إدارة الحضور عبر مسح QR أو الحضور التلقائي عند دخول الحصص المباشرة والمسجلة (YouTube / Jitsi Meet / Zoom / Google Meet).',
          'حماية محتوى البث والفيديوهات بعرض علامة مائية ديناميكية باسم الطالب وكوده، وإرسال تنبيهات البث المباشر فقط للطلاب المشتركين مع نفس المدرس.',
          'معالجة طلبات الاشتراك والدفع الإلكتروني، حساب المحفظة والعمولات، وإجراء التسويات المالية للمدرسين.',
          'إتاحة تقييم المدرسين للطلاب المشتركين فعلياً فقط (تقييم واحد لكل طالب لكل مدرس).',
          'إشعار أولياء الأمور وعرض تقارير الحضور والدرجات والاشتراكات في بوابة الطالب وولي الأمر.',
        ],
      },
      {
        h: '3. الموقع الجغرافي والكاميرا والميكروفون',
        ul: [
          'الموقع الجغرافي (Geolocation): اختياري بالكامل. موقع الطالب يُستخدم محلياً داخل المتصفح لحساب المسافة لأقرب مدرس ولا يُحفظ على السيرفر. موقع سنتر المدرس اختياري ويُقرّب تلقائياً (4 خانات عشرية ≈ 11 متراً).',
          'الكاميرا والميكروفون: تُطلب الكاميرا لمسح أكواد QR داخل لوحة المدرس/المساعد، وتُتاح الكاميرا والميكروفون فقط للنطاق نفسه (self) ولغرف البث المباشر المدمجة عبر Jitsi Meet.',
        ],
      },
      {
        h: '4. الأمان والتشفير وعزل البيانات',
        ul: [
          'تُشفَّر أرقام الهواتف والملاحظات الحساسة للطلاب أثناء التخزين باستخدام AES-256-GCM بمفتاح مستقل لكل مساحة عمل معلم.',
          'تنتقل جميع البيانات عبر HTTPS/TLS، ولا نُظهر روابط الحصص الأونلاين السرية مباشرة إلا بعد تحقق السيرفر من المجموعة والاشتراك الساري.',
          'تُعزل بيانات كل معلم وطلابه وإشعارات البث المباشر الخاصة به تماماً (teacherId / groupId) عبر قواعد Firestore Security Rules صارمة.',
          'سجل المعاملات المالية (transactions) ومحفظة المدرس (teacher_wallets) غير قابلين للتعديل من المتصفح، وتُنفَّذ عمليات الدفع والتسوية والتحقق من توقيع HMAC حصراً عبر Cloud Functions.',
          'لا نبيع بيانات المستخدمين ولا نشاركها مع معلنين لأغراض التتبع الإعلاني.',
        ],
      },
      {
        h: '5. التخزين المحلي والعمل السلس (Caching & PWA)',
        p: [
          'نستخدم التخزين المؤقت المحلي في المتصفح (persistentLocalCache / sessionStorage / localStorage) لتسريع التصفح وتقليل استهلاك البيانات، وحفظ المظهر (فاتح/داكن)، وآخر شاشة نشطة، وحالة تثبيت التطبيق (PWA).',
        ],
      },
      {
        h: '6. الاحتفاظ بالبيانات وحقوق المستخدم والطلاب',
        p: [
          'نحتفظ بالبيانات طالما كان الحساب أو مساحة العمل نشطة (وبالسجلات المالية حسب متطلبات التدقيق). يمكنك طلب تعديل بياناتك أو حذف حسابك أو سجلات الطلاب في أي وقت من الإعدادات أو عبر الدعم الفني.',
        ],
      },
      {
        h: '7. التواصل عبر واتساب وأطراف ثالثة',
        p: [
          'تتيح المنصة فتح محادثات واتساب برسائل جاهزة (لتأكيد هوية المدرس أو تهنئة الطالب أو إرسال تقارير ولي الأمر). الإرسال يتم عبر تطبيق واتساب على جهاز المستخدم ويخضع لسياسة واتساب.',
          'نعتمد على Google Firebase (المصادقة، Firestore، الاستضافة، Cloud Functions، وWeb Push) وبوابات الدفع المعتمدة (Kashier / EasyKash) ومزودي الفيديو (YouTube / Jitsi Meet / Zoom / Google Meet) كجهات معالجة لتشغيل الخدمات.',
        ],
      },
      {
        h: '8. التواصل معنا',
        p: [`لأي استفسار أو طلب حذف أو تصحيح للبيانات: ${SUPPORT_EMAIL}`],
      },
    ],
  },
  en: {
    title: 'Privacy Policy',
    updated: `Last updated: ${UPDATED}`,
    back: 'Back to home',
    intro:
      'This policy explains how NexoraEDU collects, uses, and protects data across the Teacher & Assistant Dashboard, the Public Teacher Directory, and the Student & Parent Portal.',
    sections: [
      {
        h: '1. Data we collect',
        ul: [
          'Teacher & assistant accounts: name, email address, normalized phone number (for identity verification before publishing), subject, governorate/city, group offerings, and optional rounded center coordinates.',
          'Student & parent records: student name, activation codes (STU / PAR), grade and group, encrypted phone numbers, and student account details when submitting an enrollment request.',
          'Educational & online lesson data: attendance logs (QR or automatic online-lesson check-in), monthly subscription status, exam scores, and teacher reviews (displaying shortened names only, e.g., "Ahmed M.").',
          'Payment & payout data: subscription amount, gateway processing fee, platform fee, reference ID, payment gateway name (Kashier / EasyKash), payout status, and teacher payout destination (we never store credit card numbers or CVVs).',
          'Web Push tokens (optional): FCM tokens scoped strictly to a verified teacher, group, and active subscription status for live-lesson alerts or admin broadcasts.',
          'Operational data: support tickets, security logs, and teacher approval status (draft / pending / approved / rejected).',
        ],
      },
      {
        h: '2. How we use data',
        p: ['Data is used strictly to operate tutoring workflows and the public directory:'],
        ul: [
          'Reviewing and approving teachers before publishing their profiles and groups to students.',
          'Showing nearby teachers using geolocation (a student\'s location stays locally in sessionStorage and is never sent to or stored on our servers).',
          'Tracking attendance via QR scanning or automatic check-in when joining live/recorded lessons (YouTube / Jitsi Meet / Zoom / Google Meet).',
          'Protecting lesson streams with a dynamic student watermark and sending live-lesson push alerts only to subscribed students of that teacher and group.',
          'Processing online enrollment payments, wallet balances, platform fees, and teacher payouts.',
          'Enabling teacher ratings exclusively for verified subscribed students (one review per student per teacher).',
          'Providing parent WhatsApp reports and read-only student portal views.',
        ],
      },
      {
        h: '3. Geolocation, camera & microphone',
        ul: [
          'Geolocation: completely optional. Student coordinates are processed locally in the browser to compute distances and are never persisted server-side. Teacher center coordinates are rounded to 4 decimal places (~11 m).',
          'Camera & microphone: camera is used for QR attendance scanning; camera and microphone permissions are restricted via Permissions-Policy strictly to self and embedded Jitsi Meet rooms (https://meet.jit.si).',
        ],
      },
      {
        h: '4. Security, encryption & isolation',
        ul: [
          'Sensitive student phone numbers and notes are encrypted at rest with AES-256-GCM using a separate key per teacher workspace.',
          'All traffic runs over HTTPS/TLS, and secret online-lesson URLs are never exposed until server-side group and subscription checks succeed.',
          'Every teacher\'s workspace and push notification audience is strictly isolated (teacherId / groupId) via hardened Firestore Security Rules.',
          'Financial ledgers (transactions) and teacher wallets (teacher_wallets) are immutable from the client; payments, HMAC webhook verification, and settlements run solely in Cloud Functions.',
          'We never sell user data or share it with advertisers.',
        ],
      },
      {
        h: '5. Local caching & PWA',
        p: [
          'We use browser caching (persistentLocalCache, sessionStorage, and localStorage) for faster navigation, reduced data usage, theme preference, active screen persistence, and PWA install state.',
        ],
      },
      {
        h: '6. Retention & user rights',
        p: [
          'We retain data while accounts and workspaces remain active (and financial records as required for auditing). Users may request correction or deletion of their account or student records via settings or support.',
        ],
      },
      {
        h: '7. WhatsApp & third-party processors',
        p: [
          'WhatsApp buttons open pre-filled chats on the user\'s device under WhatsApp\'s own privacy policy.',
          'We use Google Firebase (Auth, Firestore, Hosting, Cloud Functions, Web Push), payment gateways (Kashier / EasyKash), and video providers (YouTube / Jitsi Meet / Zoom / Google Meet) as processors to run the platform.',
        ],
      },
      {
        h: '8. Contact us',
        p: [`For questions, deletion, or correction requests: ${SUPPORT_EMAIL}`],
      },
    ],
  },
};

export function PrivacyPolicy() {
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem('nexora_privacy_lang') === 'en' ? 'en' : 'ar'));
  const [isDark, toggleDark] = useDarkMode();
  const t = CONTENT[lang];
  const switchLang = () => {
    const next: Lang = lang === 'ar' ? 'en' : 'ar';
    setLang(next);
    try { localStorage.setItem('nexora_privacy_lang', next); } catch { /* private mode */ }
  };

  return (
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className="min-h-screen bg-[var(--bg-base)] text-[var(--text-main)]">
      <EducationBackground screen="exams" />
      <header className="sticky top-0 z-10 bg-white/90 dark:bg-[var(--glass-bg)]/90 backdrop-blur border-b border-[var(--glass-border)]">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center gap-3">
          <img src="/icon-192.png" alt="NexoraEDU" className="w-8 h-8 rounded-lg" />
          <span className="font-black text-[var(--accent)]">NexoraEDU</span>
          <div className="flex-1" />
          <button onClick={switchLang} className="px-3 py-1.5 rounded-lg border border-[var(--glass-border)] text-xs font-bold flex items-center gap-1.5">
            <Languages className="w-4 h-4" /> {lang === 'ar' ? 'English' : 'العربية'}
          </button>
          <button
            type="button"
            onClick={toggleDark}
            className="min-w-11 min-h-11 flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-300 cursor-pointer"
            aria-label="تبديل المظهر"
            title="تبديل المظهر"
          >
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        <div className="rounded-3xl p-6 text-white bg-gradient-to-br from-[var(--accent-from)] to-[var(--accent-to)] space-y-2">
          <ShieldCheck className="w-8 h-8" />
          <h1 className="text-2xl font-black">{t.title}</h1>
          <p className="text-sm text-white/90 leading-relaxed">{t.intro}</p>
          <div className="text-[11px] text-white/80">{t.updated}</div>
        </div>

        {t.sections.map((s) => (
          <section key={s.h} className="p-5 rounded-2xl glass-card space-y-2">
            <h2 className="font-black text-base text-[var(--accent)] dark:text-[var(--accent)]">{s.h}</h2>
            {s.p?.map((x) => (
              <p key={x} className="text-sm leading-7 text-slate-700 dark:text-slate-300">{x}</p>
            ))}
            {s.ul ? (
              <ul className="list-disc ps-5 space-y-1.5 text-sm leading-7 text-slate-700 dark:text-slate-300">
                {s.ul.map((x) => <li key={x}>{x}</li>)}
              </ul>
            ) : null}
          </section>
        ))}

        <div className="text-center pb-6">
          <a href="/" className="text-xs font-bold text-[var(--accent)] hover:underline">{t.back}</a>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}

export default PrivacyPolicy;
