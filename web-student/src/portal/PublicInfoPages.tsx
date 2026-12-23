import { useEffect, type ReactNode } from 'react';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { PublicFooter } from '../components/PublicFooter';
import { ThemeSwitch } from '../components/ThemeSwitch';
import { useDarkMode } from '../hooks/useDarkMode';
import {
  BUSINESS_ADDRESS,
  BUSINESS_EMAIL,
  BUSINESS_NAME,
  BUSINESS_PHONE,
  BUSINESS_PHONE_INTL,
  BUSINESS_WHATSAPP_URL,
} from '../lib/contact';

export type PublicInfoPath = '/pricing' | '/terms' | '/refund' | '/contact';

interface Section {
  h: string;
  p?: ReactNode;
  ul?: ReactNode[];
}

const linkCls = 'font-bold text-[var(--accent)] hover:underline';

const EmailLink = () => (
  <a href={`mailto:${BUSINESS_EMAIL}`} dir="ltr" className={linkCls}>{BUSINESS_EMAIL}</a>
);
const PhoneLink = () => (
  <a href={`tel:${BUSINESS_PHONE_INTL}`} dir="ltr" className={linkCls}>{BUSINESS_PHONE}</a>
);

const PAGES: Record<PublicInfoPath, { name: string; title: string; intro?: ReactNode; sections: Section[] }> = {
  '/pricing': {
    name: 'الأسعار ونظام الدفع',
    title: 'أسعار شفافة للطلاب وخطط مرنة للمدرسين',
    intro:
      'جميع الأسعار داخل منصة NexoraEdu تُعرض وتُحصّل بالجنيه المصري (EGP) عبر وسائل الدفع المعتمدة (البطاقات البنكية، المحافظ الإلكترونية، وفوري).',
    sections: [
      {
        h: 'للطلاب وأولياء الأمور (أسعار الكورسات والاشتراكات)',
        ul: [
          'تختلف أسعار الحصص والكورسات والاشتراكات الشهرية حسب كل مدرس، المادة، والمرحلة الدراسية.',
          'يُعرض السعر النهائي بوضوح بالجنيه المصري (EGP) على صفحة المدرس/المادة وقبل إتمام عملية الدفع مباشرة دون أي رسوم مخفية.',
        ],
      },
      {
        h: 'للمدرسين والسناتر (رسوم تشغيل واستضافة المنصة)',
        p: (
          <span className="block rounded-2xl bg-[var(--accent-soft)] border border-[var(--accent-border)] px-4 py-3 text-[var(--text-main)]">
            <strong className="text-2xl font-black text-[var(--accent)]">10 جنيهات مصرية (EGP)</strong>
            <span className="block font-bold">لكل طالب نشط / شهرياً (Pay-as-you-go)</span>
          </span>
        ),
        ul: [
          'بدون رسوم تأسيس أو باقات شهرية ثابتة؛ تُحتسب الرسوم فقط على عدد الطلاب النشطين فعلياً خلال الشهر، وتُخصم تلقائياً عند تسوية مستحقات المدرس.',
          'تشمل: إدارة الطلاب والمجموعات والاشتراكات، تسجيل الحضور والغياب (يدوي وQR)، نظام الامتحانات الإلكترونية والتصحيح التلقائي، بوابة الطلاب وأولياء الأمور، والتقارير الفورية.',
        ],
      },
    ],
  },
  '/terms': {
    name: 'الشروط والأحكام',
    title: 'الشروط والأحكام',
    intro:
      'مرحباً بكم في منصة NexoraEdu (nexoraedu.app). يُعد استخدامك للمنصة أو إنشاء حساب عليها (كمدرس، طالب، أو ولي أمر) موافقة كاملة على الشروط والأحكام التالية:',
    sections: [
      {
        h: '1. طبيعة الخدمة ودور المنصة',
        p: 'تعمل منصة NexoraEdu كمنصة تعليمية تقنية (EdTech SaaS & Marketplace) تربط بين المدرسين والطلاب، وتوفر أدوات إدارة العملية التعليمية والاختبارات الإلكترونية والحضور والغياب.',
      },
      {
        h: '2. التحصيل والتسوية المالية',
        ul: [
          'تُحصّل المنصة قيمة اشتراكات الكورسات والحصص من الطلاب وأولياء الأمور نيابةً عن المدرسين بالجنيه المصري عبر بوابات الدفع الإلكترونية المعتمدة.',
          <>
            تتم تسوية المستحقات المالية للمدرسين بشكل دوري من خلال إدارة المنصة بعد خصم رسوم تشغيل المنصة البالغة 10
            جنيهات مصرية لكل طالب نشط شهرياً، ورسوم بوابات الدفع إن وُجدت، وفقاً لما هو موضح في{' '}
            <a href="/pricing" className={linkCls}>صفحة الأسعار</a>.
          </>,
        ],
      },
      {
        h: '3. إنشاء الحساب والمسؤولية',
        ul: [
          'يلتزم المستخدم بتقديم بيانات صحيحة ومحدّثة عند التسجيل، وهو مسؤول عن سرية بيانات دخوله.',
          'يتحمل المدرس المسؤولية الكاملة عن جودة ودقة المحتوى التعليمي والامتحانات التي يقدمها للطلاب، ويلتزم بعدم انتهاك حقوق الملكية الفكرية للغير.',
        ],
      },
      {
        h: '4. الاستخدام المقبول',
        p: 'يُحظر استخدام المنصة في أي أنشطة مخالفة للقانون، أو محاولة الوصول غير المصرح به لبيانات مستخدمين آخرين أو التحايل على نظام الامتحانات. يحق لإدارة المنصة تعليق أو إيقاف أي حساب يخالف هذه الشروط.',
      },
      {
        h: '5. حماية البيانات والخصوصية',
        p: 'تلتزم المنصة بحماية بيانات المدرسين والطلاب وأولياء الأمور وعدم مشاركتها مع أي طرف ثالث إلا في حدود تشغيل الخدمة ومعالجة المدفوعات أو بناءً على متطلبات قانونية.',
      },
      {
        h: '6. التعديلات والتواصل',
        p: (
          <>
            تحتفظ إدارة NexoraEdu بحق تحديث هذه الشروط عند الحاجة مع إشعار المستخدمين بأي تغييرات جوهرية. للتواصل:{' '}
            <EmailLink /> | <PhoneLink />.
          </>
        ),
      },
    ],
  },
  '/refund': {
    name: 'سياسة الاسترجاع والإلغاء',
    title: 'سياسة الاسترجاع والإلغاء',
    intro: 'نسعى في NexoraEdu لضمان شفافية كاملة في جميع التعاملات المالية الخاصة بالطلاب والمدرسين على المنصة.',
    sections: [
      {
        h: '1. استرجاع اشتراكات الطلاب وأولياء الأمور',
        ul: [
          'يحق للطالب أو ولي الأمر طلب استرداد قيمة اشتراك كورس أو حصة خلال 7 أيام من تاريخ الدفع في حال عدم بدء الاستفادة من المحتوى الرقمي أو الحصة.',
          'في حال حدوث خطأ تقني أو خصم مكرر بالخطأ أو إلغاء الحصة/الكورس من طرف المدرس، يحق للطالب استرداد المبلغ كاملاً.',
          'بعد بدء الاستفادة الفعلية من المحتوى الرقمي أو حضور الحصص، لا يكون الاشتراك قابلاً للاسترداد إلا بموافقة المدرس أو وجود عطل تقني مثبت من طرف المنصة.',
        ],
      },
      {
        h: '2. إلغاء استخدام المنصة للمدرسين',
        ul: [
          'يمكن للمدرس إيقاف استخدام المنصة أو تجميد إضافة طلاب جدد في أي وقت من لوحة التحكم بدون أي غرامات إلغاء.',
          'تُحتسب رسوم تشغيل المنصة (10 ج.م / طالب نشط / شهرياً) على الاستخدام الفعلي فقط، ولا تُرد رسوم الشهر بعد تفعيل الطلاب والاستفادة من الخدمة.',
        ],
      },
      {
        h: '3. طريقة تقديم الطلب ومدة التنفيذ',
        ul: [
          <>
            يُرسل طلب الاسترداد إلى البريد الإلكتروني <EmailLink /> أو عبر الهاتف/واتساب (<PhoneLink />) مرفقاً برقم
            العملية وتاريخ الدفع وسبب الطلب.
          </>,
          'تتم مراجعة الطلب والرد خلال 3 إلى 5 أيام عمل، وفي حالة الموافقة يتم رد المبلغ لنفس وسيلة الدفع المستخدمة خلال 7 إلى 14 يوم عمل (حسب سياسة البنك أو مزود الخدمة).',
        ],
      },
    ],
  },
  '/contact': {
    name: 'تواصل معنا',
    title: 'تواصل معنا',
    sections: [
      { h: 'الاسم التجاري', p: BUSINESS_NAME },
      { h: 'العنوان', p: BUSINESS_ADDRESS },
      {
        h: 'الهاتف / واتساب',
        p: (
          <>
            <PhoneLink /> (<span dir="ltr">{BUSINESS_PHONE_INTL}</span>) —{' '}
            <a href={BUSINESS_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>
              افتح محادثة واتساب
            </a>
          </>
        ),
      },
      { h: 'البريد الإلكتروني', p: <EmailLink /> },
      { h: 'ساعات الدعم الفني', p: 'يومياً من 10 صباحاً حتى 10 مساءً بتوقيت القاهرة (عدا الجمعة)' },
    ],
  },
};

/** Pricing, terms, refund and contact: static pages that need no account and read nothing from the database. */
export function PublicInfoPage({ path }: { path: PublicInfoPath }) {
  const [isDark, toggleDark] = useDarkMode();
  const page = PAGES[path];

  useEffect(() => {
    document.title = `${page.name} | ${BUSINESS_NAME}`;
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', `https://nexoraedu.app${path}`);
  }, [page, path]);

  return (
    <div dir="rtl" className="min-h-screen flex flex-col bg-[var(--bg-base)] text-[var(--text-main)]">
      <EducationBackground screen="exams" />
      <header className="sticky top-0 z-20 bg-[var(--glass-bg-strong)] backdrop-blur-xl border-b border-[var(--glass-border)]">
        <div className="max-w-3xl mx-auto px-4 h-16 flex items-center justify-between gap-3">
          <a href="/" className="flex items-center gap-2.5">
            <img src="/icon-192.png" alt="" className="w-9 h-9 rounded-xl" />
            <span className="font-black text-[var(--accent)]">{BUSINESS_NAME}</span>
          </a>
          <ThemeSwitch isDark={isDark} onToggle={toggleDark} compact />
        </div>
      </header>

      <main className="w-full max-w-3xl mx-auto px-4 py-8 space-y-5 flex-1">
        <div className="rounded-3xl p-6 text-white bg-gradient-to-br from-[var(--accent-from)] to-[var(--accent-to)] space-y-2">
          <h1 className="text-xl sm:text-2xl font-black leading-snug">{page.title}</h1>
          {page.intro ? <p className="text-sm text-white/90 leading-7">{page.intro}</p> : null}
        </div>
        {page.sections.map((s) => (
          <section key={s.h} className="p-5 rounded-2xl glass-card space-y-3">
            <h2 className="font-black text-base text-[var(--accent)]">{s.h}</h2>
            {s.p ? <p className="text-sm leading-7 text-[var(--text-muted)]">{s.p}</p> : null}
            {s.ul ? (
              <ul className="list-disc ps-5 space-y-1.5 text-sm leading-7 text-[var(--text-muted)]">
                {s.ul.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            ) : null}
          </section>
        ))}
      </main>
      <PublicFooter />
    </div>
  );
}
