import type { ReactNode } from 'react';
import { CheckCircle2, Facebook, Mail, MapPin, MessageCircle, Phone, type LucideIcon } from 'lucide-react';
import { EducationBackground } from '../backgrounds/EducationBackground';
import { SiteFooter } from '../components/SiteFooter';
import { SiteHeader } from '../components/SiteHeader';
import { ContactForm } from '../components/ContactForm';
import { teacherOrigin } from '../lib/hosts';
import { TEACHER_FEE_EGP } from '../types/marketplace';
import {
  BUSINESS_ADDRESS,
  BUSINESS_EMAIL,
  BUSINESS_FACEBOOK_URL,
  BUSINESS_NAME,
  BUSINESS_PHONE,
  BUSINESS_PHONE_INTL,
  BUSINESS_WHATSAPP_URL,
} from '../lib/contact';

export type PublicInfoPath = '/pricing' | '/terms' | '/refund' | '/contact';

/** Date of the last change to the terms and the refund policy. */
const UPDATED = '2026-12-26';
const FREE_DAYS = 15;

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

const SupportContact = () => (
  <>
    {BUSINESS_NAME}، {BUSINESS_ADDRESS}. البريد الإلكتروني: <EmailLink /> — الهاتف وواتساب: <PhoneLink />.
  </>
);
const PricingLink = () => <a href="/pricing" className={linkCls}>صفحة الأسعار</a>;

/** The same wording on the pricing and terms pages. */
const TRIAL = [
  `أول ${FREE_DAYS} يوماً مجانية لكل مدرس جديد، تبدأ من تاريخ إنشاء مساحة العمل على المنصة، وتشمل جميع المميزات دون حد لعدد الطلاب.`,
  'لا يُطلب إدخال بيانات بطاقة أو سداد أي مبلغ لبدء الفترة التجريبية، ويُمنح مرة واحدة لكل مدرس أو سنتر.',
  `بعد انتهاء الفترة التجريبية تُطبق الرسوم المعتادة: ${TEACHER_FEE_EGP} ج.م لكل طالب نشط شهرياً. ويمكن للمدرس التوقف قبل ذلك دون أي التزام مالي.`,
];
const ACTIVE_STUDENT = 'الطالب النشط هو من حضر أو دخل حصة أونلاين أو شاهد حصة مسجّلة أو أدى امتحاناً أو أرسل إيصال دفع أو دخل حسابه خلال الشهر. ويُحتسب مرة واحدة شهرياً لدى المدرس مهما تعددت مجموعاته، ويظل محتسباً إذا حُذف أو أُوقف خلال الشهر نفسه. ولا تُحتسب رسوم على طالب لم يكن له أي نشاط في الشهر.';
const TEACHER_PAYS = 'تُستحق رسوم المنصة على المدرس وحده، ويدفعها بكشف شهري بعدد طلابه النشطين.';
const STUDENT_PAYS = 'يدفع الطالب أو ولي الأمر السعر المعلن من المدرس كما هو، دون أي إضافة.';

const PAGES: Record<'/terms' | '/refund', { title: string; intro: string; sections: Section[] }> = {
  '/terms': {
    title: 'الشروط والأحكام',
    intro:
      'مرحباً بكم في منصة NexoraEdu (nexoraedu.app). يُعد استخدامك للمنصة أو إنشاء حساب عليها (كمدرس، طالب، أو ولي أمر) موافقة كاملة على الشروط والأحكام التالية:',
    sections: [
      {
        h: '1. طبيعة الخدمة ودور المنصة',
        p: 'تعمل منصة NexoraEdu كمنصة تعليمية تقنية (EdTech SaaS & Marketplace) تربط بين المدرسين والطلاب، وتوفر أدوات إدارة العملية التعليمية والاختبارات الإلكترونية والحضور والغياب.',
      },
      {
        h: '2. الدفع والتسوية المالية',
        ul: [
          'يدفع الطالب أو ولي الأمر قيمة الاشتراك بالجنيه المصري للمدرس مباشرة، بطرق الدفع التي يحددها المدرس. ولا تستلم المنصة قيمة الاشتراك ولا تحتفظ بها.',
          'يراجع المدرس إيصال الدفع ويؤكد استلام المبلغ، ويقتصر دور المنصة على تسجيل الدفع وإظهار حالته للطرفين.',
          <>
            تتم التسوية المالية بين إدارة المنصة والمدرس على رسوم استخدام المنصة فقط، بكشف شهري، كما هو موضح في البند
            التالي وفي <PricingLink />.
          </>,
        ],
      },
      {
        h: '3. الرسوم',
        ul: [
          `يدفع المدرس ${TEACHER_FEE_EGP} ج.م لكل طالب نشط شهرياً، دون باقات أو شرائح أو رسوم تأسيس.`,
          ACTIVE_STUDENT,
          TEACHER_PAYS,
          STUDENT_PAYS,
        ],
      },
      { h: '4. الفترة التجريبية للمدرس', ul: TRIAL },
      {
        h: '5. إنشاء الحساب والمسؤولية',
        ul: [
          'يلتزم المستخدم بتقديم بيانات صحيحة ومحدّثة عند التسجيل، وهو مسؤول عن سرية بيانات دخوله.',
          'يتحمل المدرس المسؤولية الكاملة عن جودة ودقة المحتوى التعليمي والامتحانات التي يقدمها للطلاب، ويلتزم بعدم انتهاك حقوق الملكية الفكرية للغير.',
        ],
      },
      {
        h: '6. الاستخدام المقبول',
        p: 'يُحظر استخدام المنصة في أي أنشطة مخالفة للقانون، أو محاولة الوصول غير المصرح به لبيانات مستخدمين آخرين أو التحايل على نظام الامتحانات. يحق لإدارة المنصة تعليق أو إيقاف أي حساب يخالف هذه الشروط.',
      },
      {
        h: '7. حماية البيانات والخصوصية',
        p: (
          <>
            تلتزم المنصة بحماية بيانات المدرسين والطلاب وأولياء الأمور وعدم مشاركتها مع أي طرف ثالث إلا في حدود تشغيل الخدمة
            ومعالجة المدفوعات أو بناءً على متطلبات قانونية، وفقاً لما ورد في <a href="/privacy" className={linkCls}>سياسة الخصوصية</a>.
          </>
        ),
      },
      {
        h: '8. القانون الواجب التطبيق',
        p: 'تخضع هذه الشروط لقوانين جمهورية مصر العربية.',
      },
      {
        h: '9. التعديلات',
        p: 'تحتفظ إدارة NexoraEdu بحق تحديث هذه الشروط عند الحاجة، مع إشعار المستخدمين بأي تغييرات جوهرية.',
      },
      { h: '10. التواصل والدعم', p: <SupportContact /> },
    ],
  },
  '/refund': {
    title: 'سياسة الاسترجاع والإلغاء',
    intro: 'نسعى في NexoraEdu لضمان شفافية كاملة في جميع التعاملات المالية الخاصة بالطلاب والمدرسين على المنصة.',
    sections: [
      {
        h: '1. استرجاع اشتراكات الطلاب وأولياء الأمور',
        ul: [
          'يدفع الطالب أو ولي الأمر الاشتراك للمدرس مباشرة، ولذلك يرد المدرس المبلغ بنفسه. ولا تستلم المنصة قيمة الاشتراك ولا ترد مبالغ نيابةً عن المدرس.',
          'يحق للطالب أو ولي الأمر أن يطلب من المدرس استرداد قيمة اشتراك كورس أو حصة خلال 7 أيام من تاريخ الدفع في حال عدم بدء الاستفادة من المحتوى الرقمي أو الحصة.',
          'في حال تحويل المبلغ مرتين بالخطأ أو إلغاء الحصة/الكورس من طرف المدرس، يحق للطالب استرداد المبلغ كاملاً من المدرس.',
          'بعد بدء الاستفادة الفعلية من المحتوى الرقمي أو حضور الحصص، لا يكون الاشتراك قابلاً للاسترداد إلا بموافقة المدرس أو وجود عطل تقني مثبت من طرف المنصة.',
        ],
      },
      {
        h: '2. إلغاء استخدام المنصة للمدرسين',
        ul: [
          'يمكن للمدرس إيقاف استخدام المنصة أو تجميد إضافة طلاب جدد في أي وقت من بوابة المدرس بدون أي غرامات إلغاء.',
          <>
            تُحتسب رسوم استخدام المنصة ({TEACHER_FEE_EGP} ج.م لكل طالب نشط شهرياً) على المدرس فقط، ولا تُرد رسوم الشهر بعد
            نشاط الطلاب والاستفادة من الخدمة. التفاصيل في <PricingLink />.
          </>,
        ],
      },
      {
        h: '3. الفترة التجريبية',
        ul: [
          `لا تُستحق أي رسوم على المدرس خلال الفترة التجريبية (${FREE_DAYS} يوماً من إنشاء مساحة العمل)، ولذلك لا يترتب على إلغائه أي مبلغ أو استرداد.`,
          'تخص الفترة التجريبية رسوم استخدام المدرس للمنصة فقط، ولا يشمل اشتراك الطالب لدى المدرس.',
        ],
      },
      {
        h: '4. طريقة تقديم الطلب ومدة التنفيذ',
        ul: [
          'يُرسل طلب الاسترداد إلى المدرس مباشرة، مع رقم العملية وتاريخ الدفع وسبب الطلب.',
          'عند الموافقة يحوّل المدرس المبلغ إلى الطالب أو ولي الأمر خلال 14 يوم عمل بحد أقصى.',
          <>
            إذا لم يرد المدرس أو رفض دون سبب واضح، يمكن إرسال شكوى إلى المنصة على البريد الإلكتروني <EmailLink /> أو عبر
            الهاتف/واتساب (<PhoneLink />). نراجع بيانات الدفع المسجلة ونتواصل مع المدرس ونرد خلال 3 إلى 5 أيام عمل، ويظل رد
            المبلغ مسؤولية المدرس.
          </>,
        ],
      },
      { h: '5. القانون الواجب التطبيق', p: 'تخضع هذه السياسة لقوانين جمهورية مصر العربية.' },
      { h: '6. التواصل والدعم', p: <SupportContact /> },
    ],
  },
};

const shell = 'w-full mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 lg:py-20 flex-1';

function PageTitle({ title, intro, children }: { title: string; intro: string; children?: ReactNode }) {
  return (
    <div className="space-y-2">
      <h1 className="text-2xl sm:text-3xl lg:text-4xl font-black leading-snug">{title}</h1>
      <p className="text-sm sm:text-base leading-7 text-[var(--text-muted)] max-w-2xl">{intro}</p>
      {children}
    </div>
  );
}

function PlanCard({ title, lead, points, action }: { title: string; lead: ReactNode; points: string[]; action: ReactNode }) {
  return (
    <section aria-label={title} className="p-5 sm:p-7 lg:p-8 rounded-3xl glass-card flex flex-col gap-5">
      <h2 className="font-black text-lg text-[var(--accent)]">{title}</h2>
      <div className="lg:min-h-20">{lead}</div>
      <ul className="space-y-3 flex-1">
        {points.map((p) => (
          <li key={p} className="flex items-start gap-2 text-sm leading-7 text-[var(--text-muted)]">
            <CheckCircle2 className="w-4 h-4 mt-1.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>{p}</span>
          </li>
        ))}
      </ul>
      {action}
    </section>
  );
}

function PricingPage() {
  return (
    <main className={`${shell} max-w-6xl space-y-8`}>
      <PageTitle title="الأسعار ونظام الدفع" intro="سعر واحد واضح للمدرس دون باقات، والطالب يدفع سعر مدرسه المعلن. جميع الأسعار بالجنيه المصري." />
      <div className="grid lg:grid-cols-2 gap-4 lg:gap-6">
        <PlanCard
          title="للمدرسين والسناتر"
          lead={
            <>
              <strong className="block text-3xl font-black">{TEACHER_FEE_EGP} ج.م</strong>
              <span className="font-bold text-sm">لكل طالب نشط شهرياً، دون باقات أو رسوم تأسيس</span>
            </>
          }
          points={[
            `أول ${FREE_DAYS} يوماً مجانية: من إنشاء مساحة العمل، بجميع المميزات ودون بطاقة بنكية.`,
            'يُحتسب كل طالب نشط لديك مرة واحدة في الشهر، أوفلاين كان أو من الدليل. ومن لا نشاط له لا يُحتسب.',
            TEACHER_PAYS,
            'تشمل الحضور بالـ QR والاشتراكات والامتحانات والحصص الأونلاين وبوابة الطالب.',
          ]}
          action={
            <a href={`${teacherOrigin()}/for-teachers`} className="min-h-12 px-5 rounded-xl accent-btn text-sm font-black inline-flex items-center justify-center text-center">
              ابدأ {FREE_DAYS} يوماً مجانية كمدرس
            </a>
          }
        />
        <PlanCard
          title="للطلاب وأولياء الأمور"
          lead={
            <>
              <strong className="block text-3xl font-black">سعر مدرسك</strong>
              <span className="font-bold text-sm">تدفع السعر المعلن كما هو، دون أي إضافة</span>
            </>
          }
          points={[
            'التسجيل وتصفّح الدليل ومتابعة الحضور والدرجات مجاناً.',
            'يحدد كل مدرس سعر مجموعاته، ويظهر على صفحته قبل إرسال الطلب.',
            'الدفع نقداً في السنتر أو بالطرق التي يتيحها المدرس.',
            'يمكن استرداد الاشتراك وفق سياسة الاسترجاع.',
          ]}
          action={
            <a href="/explore" className="min-h-12 px-5 rounded-xl border border-[var(--accent-border)] text-[var(--accent)] hover:bg-[var(--accent-soft)] text-sm font-black inline-flex items-center justify-center text-center">
              تصفّح دليل المدرسين
            </a>
          }
        />
      </div>
      <p className="text-center text-sm text-[var(--text-muted)]">
        التفاصيل الكاملة في <a href="/terms" className={linkCls}>الشروط والأحكام</a> و<a href="/refund" className={linkCls}>سياسة الاسترجاع</a>.
      </p>
    </main>
  );
}

const quickCls = 'min-h-12 px-4 rounded-xl text-sm font-black inline-flex items-center justify-center gap-2 transition';

function ContactRow({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <span className="w-10 h-10 rounded-xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0">
        <Icon className="w-5 h-5" />
      </span>
      <div className="min-w-0 text-sm leading-6">
        <div className="font-black">{label}</div>
        <div className="text-[var(--text-muted)] break-words">{children}</div>
      </div>
    </li>
  );
}

function ContactPage() {
  return (
    <main className={`${shell} max-w-6xl space-y-6 lg:space-y-8`}>
      <PageTitle title="تواصل معنا" intro="أرسل رسالتك وسيرد عليك فريق الدعم على واتساب أو الهاتف." />
      <div className="grid grid-cols-2 gap-3 lg:hidden">
        <a href={BUSINESS_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={`${quickCls} bg-emerald-700 hover:bg-emerald-800 text-white`}>
          <MessageCircle className="w-4 h-4" /> واتساب
        </a>
        <a href={`mailto:${BUSINESS_EMAIL}`} className={`${quickCls} glass-card text-[var(--accent)]`}>
          <Mail className="w-4 h-4" /> البريد
        </a>
      </div>
      <div className="grid lg:grid-cols-[1.5fr_1fr] items-start gap-4 lg:gap-6">
        <ContactForm />
        <section aria-label="بيانات التواصل" className="p-5 sm:p-6 rounded-2xl glass-card">
          <ul className="space-y-5">
            <ContactRow icon={MessageCircle} label="واتساب">
              <a href={BUSINESS_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>افتح محادثة واتساب</a>
            </ContactRow>
            <ContactRow icon={Phone} label="الهاتف"><PhoneLink /></ContactRow>
            <ContactRow icon={Mail} label="البريد الإلكتروني"><EmailLink /></ContactRow>
            <ContactRow icon={MapPin} label="العنوان">{BUSINESS_NAME}، {BUSINESS_ADDRESS}</ContactRow>
            <ContactRow icon={Facebook} label="فيسبوك">
              <a href={BUSINESS_FACEBOOK_URL} target="_blank" rel="noopener noreferrer" className={linkCls}>صفحة NexoraEdu</a>
            </ContactRow>
          </ul>
          <p className="mt-5 pt-4 border-t border-[var(--glass-border)] text-xs leading-6 text-[var(--text-muted)]">
            الدعم الفني يومياً من 10 صباحاً حتى 10 مساءً بتوقيت القاهرة (عدا الجمعة).
          </p>
        </section>
      </div>
    </main>
  );
}

function PolicyPage({ path }: { path: '/terms' | '/refund' }) {
  const page = PAGES[path];
  return (
    <main className={`${shell} max-w-3xl space-y-8`}>
      <PageTitle title={page.title} intro={page.intro}>
        <p className="text-xs font-bold text-[var(--text-muted)]">
          آخر تحديث: <time dateTime={UPDATED} dir="ltr">{UPDATED}</time>
        </p>
      </PageTitle>
      {page.sections.map((s) => (
        <section key={s.h} className="space-y-2">
          <h2 className="font-black text-base sm:text-lg text-[var(--accent)]">{s.h}</h2>
          {s.p ? <p className="text-sm sm:text-base leading-8 text-[var(--text-muted)]">{s.p}</p> : null}
          {s.ul ? (
            <ul className="list-disc ps-5 space-y-1.5 text-sm sm:text-base leading-8 text-[var(--text-muted)]">
              {s.ul.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ))}
    </main>
  );
}

/** Pricing, terms, refund and contact: static pages that need no account and read nothing from the database. */
export function PublicInfoPage({ path }: { path: PublicInfoPath }) {
  return (
    <div dir="rtl" className="min-h-screen flex flex-col bg-[var(--bg-base)] text-[var(--text-main)]">
      <EducationBackground screen="exams" />
      <SiteHeader />
      {path === '/pricing' ? <PricingPage /> : path === '/contact' ? <ContactPage /> : <PolicyPage path={path} />}
      <SiteFooter />
    </div>
  );
}
