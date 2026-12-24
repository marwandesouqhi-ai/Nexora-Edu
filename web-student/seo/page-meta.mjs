// Title and description of every public page, in one place: the build writes them into the HTML, the app sets them on navigation.
export const SITE_NAME = 'Nexora EDU';
const withSite = (title) => title + ' | ' + SITE_NAME;

export const pageMeta = {
  '/': {
    title: 'Nexora EDU | دليل المدرسين والدروس الخصوصية في مصر',
    description: 'نيكسورا إديوكيشن Nexora EDU دليل المدرسين والدروس الخصوصية في مصر. تصفح المواد والمراحل والمجموعات الحضورية والأونلاين، وقدم طلب الاشتراك وتابع دراستك.',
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
    description: 'المدرس يدفع 10 ج.م لكل طالب مسجّل شهرياً دون باقات وأول شهر مجاني، والطالب يدفع سعر مدرسه المعلن دون أي إضافة.',
  },
  '/terms': {
    title: withSite('الشروط والأحكام'),
    description: 'شروط استخدام منصة Nexora EDU للطلاب وأولياء الأمور والمدرسين: الحسابات، الرسوم، الفترة المجانية، والقانون الواجب التطبيق.',
  },
  '/refund': {
    title: withSite('سياسة الاسترجاع والإلغاء'),
    description: 'حالات استرداد اشتراكات الطلاب ومدته، وإلغاء استخدام المدرس للمنصة، وطريقة تقديم طلب الاسترجاع على Nexora EDU.',
  },
  '/contact': {
    title: withSite('تواصل معنا'),
    description: 'أرسل رسالتك إلى فريق دعم Nexora EDU، أو تواصل عبر واتساب والهاتف 01006836041 والبريد support@nexoraedu.app.',
  },
  '/privacy': {
    title: withSite('سياسة الخصوصية'),
    description: 'كيف تجمع منصة Nexora EDU بيانات الطلاب وأولياء الأمور والمدرسين، وكيف تستخدمها وتحميها، وحقوقك في تعديلها أو حذفها.',
  },
};
