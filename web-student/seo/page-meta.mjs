// Title and description of every public page, in one place: the build writes them into the HTML, the app sets them on navigation.
import { classSections, subjectLabel } from './arabic-catalog.mjs';

export const SITE_NAME = 'Nexora Edu';
const withSite = (title) => title + ' | ' + SITE_NAME;

export const pageMeta = {
  '/': {
    title: 'Nexora Edu | دليل المدرسين والدروس الخصوصية في مصر',
    description: 'نيكسورا إديوكيشن Nexora Edu دليل المدرسين والدروس الخصوصية في مصر. تصفح المواد والمراحل والمجموعات الحضورية والأونلاين، وقدم طلب الاشتراك وتابع دراستك.',
  },
  '/explore': {
    title: withSite('دليل المدرسين في مصر'),
    description: 'ابحث عن مدرس حسب المادة والمرحلة والمحافظة، وقارن أسعار ومواعيد مجموعات السنتر والأونلاين قبل إرسال طلب الاشتراك.',
  },
  '/portal': {
    title: withSite('بوابة الطالب وولي الأمر'),
    description: 'تابع الحضور ودرجات الامتحانات والاشتراكات وجدول الحصص بكود الطالب أو ولي الأمر ورقم الهاتف، أو من حسابك على المنصة.',
  },
  '/pricing': {
    title: withSite('الأسعار ونظام الدفع'),
    description: 'المدرس يدفع 10 ج.م لكل طالب نشط شهرياً دون باقات وأول شهر مجاني، والطالب يدفع سعر مدرسه المعلن دون أي إضافة.',
  },
  '/terms': {
    title: withSite('الشروط والأحكام'),
    description: 'شروط استخدام منصة Nexora Edu للطلاب وأولياء الأمور والمدرسين: الحسابات، الرسوم، الفترة المجانية، والقانون الواجب التطبيق.',
  },
  '/refund': {
    title: withSite('سياسة الاسترجاع والإلغاء'),
    description: 'حالات استرداد اشتراكات الطلاب ومدته، وإلغاء استخدام المدرس للمنصة، وطريقة تقديم طلب الاسترجاع على Nexora Edu.',
  },
  '/contact': {
    title: withSite('تواصل معنا'),
    description: 'أرسل رسالتك إلى فريق دعم Nexora Edu، أو تواصل عبر واتساب والهاتف 01006836041 والبريد support@nexoraedu.app.',
  },
  '/privacy': {
    title: withSite('سياسة الخصوصية'),
    description: 'كيف تجمع منصة Nexora Edu بيانات الطلاب وأولياء الأمور والمدرسين، وكيف تستخدمها وتحميها، وحقوقك في تعديلها أو حذفها.',
  },
};

/** The subjects page: without a class, or opened on one. */
export function subjectsMeta(c) {
  if (!c) {
    return {
      title: withSite('دليل المواد الدراسية'),
      description: 'اختار صفك ونظامك (ثانوية عامة أو بكالوريا) وشوف مواده، ومن كل مادة افتح المدرسين اللي بيشرحوها.',
    };
  }
  const names = classSections(c).flatMap((p) => p.subjects.map((s) => subjectLabel(s, c)));
  return {
    title: withSite('مواد ' + c.value),
    description: 'مواد ' + c.name + ' للعام الدراسي 2026/2027: ' + names.join('، ') + '. افتح أي مادة وشوف مدرسينها.',
  };
}
