import { useState } from 'react';
import { Languages, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useDarkMode } from '../hooks/useDarkMode';

/** Edit this single constant to change the support address shown on the page. */
const SUPPORT_EMAIL = 'nexoraedu.support@gmail.com';
const UPDATED = '2026-12-15';

type Lang = 'ar' | 'en';
interface Section { h: string; p?: string[]; ul?: string[] }

const CONTENT: Record<Lang, { title: string; intro: string; updated: string; sections: Section[]; back: string }> = {
  ar: {
    title: 'سياسة الخصوصية',
    updated: `آخر تحديث: ${UPDATED}`,
    back: 'العودة للرئيسية',
    intro:
      'تصف هذه السياسة كيف يجمع تطبيق ومنصة NexoraEDU (نيكسورا إديو) البيانات ويستخدمها ويحميها. المنصة مخصصة لإدارة الدروس الخصوصية والمراكز التعليمية: الحضور والاشتراكات والامتحانات والتواصل مع أولياء الأمور.',
    sections: [
      {
        h: '1. البيانات التي نجمعها',
        ul: [
          'حسابات المعلمين والمساعدين: الاسم، البريد الإلكتروني، رقم الهاتف، المادة الدراسية.',
          'سجلات الطلاب وأولياء الأمور: اسم الطالب، كود الطالب، المرحلة والمجموعة، أرقام الهواتف.',
          'بيانات تعليمية: سجلات الحضور والانصراف، حالة سداد الاشتراكات الشهرية، درجات الامتحانات.',
          'بيانات تشغيلية: تذاكر الدعم الفني وطلبات ترقية الباقة (بما فيها رقم العملية وصورة التحويل التي يرفعها المعلم).',
        ],
      },
      {
        h: '2. الغرض من جمع البيانات',
        p: ['تُستخدم البيانات حصراً لإدارة الدروس الخصوصية والمراكز التعليمية:'],
        ul: [
          'تسجيل الحضور عبر QR أو NFC.',
          'إدارة الاشتراكات ومتابعة المتأخرات.',
          'رصد الدرجات وتقارير الامتحانات.',
          'إشعار أولياء الأمور وعرض تقرير الطالب في بوابة الطالب وولي الأمر.',
          'تقديم الدعم الفني وإدارة الباقات.',
        ],
      },
      {
        h: '3. الأمان والتشفير',
        ul: [
          'تُشفَّر أرقام الهواتف الحساسة أثناء التخزين باستخدام AES-GCM بمفتاح مستقل لكل مساحة عمل معلم.',
          'تنتقل جميع البيانات عبر HTTPS/TLS.',
          'تُعزل بيانات كل معلم عن غيره (teacherId) وتحميها قواعد أمان صارمة في قاعدة البيانات.',
          'بوابة الطالب وولي الأمر للقراءة فقط، ولا يمكن الوصول لبطاقة طالب إلا بمعرفة كود الطالب ورقم الهاتف المسجّل.',
          'لا نبيع بيانات المستخدمين ولا نشاركها مع معلنين أو أطراف ثالثة لأغراض إعلانية.',
          'نستخدم خدمات Google Firebase (المصادقة وقاعدة البيانات والاستضافة) كمعالج بيانات لتشغيل المنصة.',
        ],
      },
      {
        h: '4. الاحتفاظ بالبيانات وحق الحذف',
        p: [
          'نحتفظ بالبيانات طالما كان الحساب أو مساحة العمل نشطة. يستطيع المعلمون والمستخدمون طلب حذف الحساب أو سجلات الطلاب في أي وقت من إعدادات التطبيق أو عبر التواصل مع الدعم، وسنُنفّذ الطلب خلال مدة معقولة.',
        ],
      },
      {
        h: '5. بيانات الأطفال والطلاب',
        p: [
          'تُدار بيانات الطلاب حصراً بواسطة المعلمين والمراكز التعليمية المصرّح لهم، ولا يُنشئ الأطفال حسابات بأنفسهم. يحق لأولياء الأمور الاطلاع على بيانات أبنائهم عبر بوابة ولي الأمر، وطلب تصحيحها أو حذفها عبر معلمهم أو الدعم.',
        ],
      },
      {
        h: '6. التواصل عبر واتساب',
        p: ['يتيح التطبيق للمعلم فتح محادثة واتساب برسالة جاهزة لولي الأمر. تتم الرسالة عبر تطبيق واتساب على جهاز المعلم وتخضع لسياسة واتساب، ولا نرسل أي رسائل من خوادمنا.'],
      },
      {
        h: '7. التواصل معنا',
        p: [`لأي استفسار أو طلب حذف أو تصحيح للبيانات: ${SUPPORT_EMAIL}`],
      },
    ],
  },
  en: {
    title: 'Privacy Policy',
    updated: `Last updated: ${UPDATED}`,
    back: 'Back to home',
    intro:
      'This policy explains how the NexoraEDU app and platform collect, use and protect data. NexoraEDU is built for private tutors and educational centers to manage attendance, subscriptions, exams and parent communication.',
    sections: [
      {
        h: '1. Data we collect',
        ul: [
          'Teacher and assistant accounts: name, email address, phone number, subject.',
          'Student and parent records: student name, student code, grade and group, phone numbers.',
          'Educational data: attendance and check-in/out logs, monthly subscription payment status, exam scores.',
          'Operational data: support tickets and plan upgrade requests (including the reference number and transfer screenshot a teacher uploads).',
        ],
      },
      {
        h: '2. Why we collect it',
        p: ['Data is used strictly to manage private tutoring and educational centers:'],
        ul: [
          'Attendance tracking via QR / NFC.',
          'Subscription management and overdue follow-up.',
          'Exam grading and reports.',
          'Notifying parents and showing the student report in the Student & Parent Portal.',
          'Customer support and plan management.',
        ],
      },
      {
        h: '3. Security & encryption',
        ul: [
          'Sensitive phone numbers are encrypted at rest with AES-GCM, using a separate key per teacher workspace.',
          'All data is transmitted over HTTPS/TLS.',
          'Each teacher\'s data is isolated from every other teacher (teacherId) and protected by strict database security rules.',
          'The Student & Parent Portal is read-only; a student card can only be opened with the student code and the registered phone number.',
          'We never sell user data and never share it with advertisers or third parties for advertising.',
          'We use Google Firebase (Authentication, database, hosting) as a data processor to run the platform.',
        ],
      },
      {
        h: '4. Retention & deletion rights',
        p: [
          'We keep data while the account or workspace is active. Teachers and users may request deletion of their account or of student records at any time from the app settings or by contacting support, and we will act on the request within a reasonable time.',
        ],
      },
      {
        h: '5. Children\'s & students\' data',
        p: [
          'Student data is managed exclusively by authorized teachers and educational centers; children do not create accounts themselves. Parents can view their child\'s data through the Parent Portal and request correction or deletion through their teacher or support.',
        ],
      },
      {
        h: '6. WhatsApp messages',
        p: ['The app lets a teacher open a WhatsApp chat with a ready-made message for a parent. Messages are sent through the WhatsApp app on the teacher\'s device under WhatsApp\'s own policy; we do not send messages from our servers.'],
      },
      {
        h: '7. Contact us',
        p: [`For questions, deletion or correction requests: ${SUPPORT_EMAIL}`],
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
    <div dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} className="min-h-screen bg-[#F4F7F9] dark:bg-[#0D1318] text-slate-900 dark:text-[#F8FAFC]">
      <header className="sticky top-0 z-10 bg-white/90 dark:bg-[#131D27]/90 backdrop-blur border-b border-slate-200 dark:border-[#243447]">
        <div className="max-w-3xl mx-auto px-4 h-14 flex items-center gap-3">
          <img src="/icon-192.png" alt="NexoraEDU" className="w-8 h-8 rounded-lg" />
          <span className="font-black text-[#10B981]">NexoraEDU</span>
          <div className="flex-1" />
          <button onClick={switchLang} className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#243447] text-xs font-bold flex items-center gap-1.5">
            <Languages className="w-4 h-4" /> {lang === 'ar' ? 'English' : 'العربية'}
          </button>
          <button onClick={toggleDark} className="p-2 rounded-lg text-slate-500" aria-label="theme">
            {isDark ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-8 space-y-6">
        <div className="rounded-3xl p-6 text-white bg-gradient-to-br from-[#10B981] to-[#06B6D4] space-y-2">
          <ShieldCheck className="w-8 h-8" />
          <h1 className="text-2xl font-black">{t.title}</h1>
          <p className="text-sm text-white/90 leading-relaxed">{t.intro}</p>
          <div className="text-[11px] text-white/80">{t.updated}</div>
        </div>

        {t.sections.map((s) => (
          <section key={s.h} className="p-5 rounded-2xl bg-white dark:bg-[#131D27] border border-slate-200 dark:border-[#243447] space-y-2">
            <h2 className="font-black text-base text-[#059669] dark:text-[#10B981]">{s.h}</h2>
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
          <a href="/" className="text-xs font-bold text-[#06B6D4] hover:underline">{t.back}</a>
        </div>
      </main>
    </div>
  );
}

export default PrivacyPolicy;
