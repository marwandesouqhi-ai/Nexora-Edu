// Search topics, not an official curriculum. Aliases share one canonical page.
export const stages = [
  { id: 'kindergarten', name: 'رياض الأطفال', grades: ['كي جي 1', 'كي جي 2', 'حضانة'], focus: 'ابدأ بأنشطة قصيرة تعتمد على الصور واللعب والتكرار، واسأل عن خبرة المدرس في تعليم الأطفال.' },
  { id: 'primary', name: 'المرحلة الابتدائية', grades: ['أولى ابتدائي', 'تانية ابتدائي', 'تالتة ابتدائي', 'رابعة ابتدائي', 'خامسة ابتدائي', 'سادسة ابتدائي'], focus: 'اهتم بتأسيس القراءة والحساب وفهم السؤال، واطلب من المدرس توضيح طريقة متابعة الواجب مع ولي الأمر.' },
  { id: 'preparatory', name: 'المرحلة الإعدادية', grades: ['أولى إعدادي', 'تانية إعدادي', 'تالتة إعدادي', 'الشهادة الإعدادية'], focus: 'قارن بين مجموعات الشرح والمراجعة، واسأل عن تدريبات الانتقال من الأسئلة المباشرة إلى المسائل المركبة.' },
  { id: 'secondary', name: 'المرحلة الثانوية', grades: ['أولى ثانوي', 'تانية ثانوي', 'تالتة ثانوي', 'الثانوية العامة'], focus: 'حدد صفك وشعبتك قبل اختيار المجموعة، وقارن بين الشرح المنتظم وحصص المراجعة وحل الامتحانات.' },
  { id: 'azhar', name: 'التعليم الأزهري', grades: ['ابتدائي أزهري', 'إعدادي أزهري', 'ثانوي أزهري'], focus: 'وضح المعهد والصف والمقرر المطلوب للمدرس، خصوصًا عند اختيار مواد اللغة العربية والعلوم الشرعية.' },
  { id: 'technical', name: 'التعليم الفني', grades: ['فني صناعي', 'فني تجاري', 'فني زراعي', 'فني فندقي'], focus: 'راجع التخصص ونظام الدراسة قبل الحجز، واسأل عن مكان التدريب العملي والأدوات المطلوبة.' },
  { id: 'university', name: 'المرحلة الجامعية', grades: ['جامعة', 'كلية', 'دراسات عليا'], focus: 'حدد الكلية والمقرر ومستواه، وقارن بين جلسات حل التمارين والشرح النظري ومواعيدها.' },
];

const all = ['primary', 'preparatory', 'secondary', 'azhar', 'technical', 'university'];
const school = ['primary', 'preparatory', 'secondary', 'azhar'];
export const subjects = [
  { id: 'arabic', name: 'اللغة العربية', aliases: ['عربي', 'نحو', 'قراءة', 'بلاغة', 'صرف', 'لغة عربية'], stages: school, tip: 'اسأل عن التوازن بين القراءة والتعبير والنحو، وعن طريقة تصحيح الواجبات الكتابية.' },
  { id: 'math', name: 'الرياضيات', aliases: ['رياضة', 'رياضيات', 'ماث', 'math', 'حساب'], stages: all, tip: 'اطلب مثالًا لحل مسألة خطوة بخطوة، واسأل عن تدريبات تناسب مستوى الطالب.' },
  { id: 'english', name: 'اللغة الإنجليزية', aliases: ['انجليزي', 'إنجليزي', 'انجلش', 'English'], stages: ['kindergarten', ...all], tip: 'قارن بين تدريبات المحادثة والقراءة والقواعد، واسأل كيف يقيس المدرس تقدم الطالب.' },
  { id: 'science', name: 'العلوم', aliases: ['ساينس', 'علوم', 'science'], stages: ['primary', 'preparatory', 'secondary', 'azhar'], tip: 'ابحث عن شرح يربط المفاهيم بالأمثلة والتجارب، مع مراجعة أسئلة الرسوم والتطبيق.' },
  { id: 'social-studies', name: 'الدراسات الاجتماعية', aliases: ['دراسات', 'دراسات اجتماعية'], stages: ['primary', 'preparatory', 'azhar'], tip: 'اسأل عن استخدام الخرائط والخطوط الزمنية وتدريبات المقارنة بين الأحداث.' },
  { id: 'religion', name: 'التربية الدينية', aliases: ['دين', 'تربية دينية', 'تربية اسلامية', 'تربية مسيحية'], stages: school, tip: 'حدد نوع التربية الدينية والصف، واسأل عن طريقة الجمع بين الفهم والمراجعة.' },
  { id: 'computing', name: 'الحاسب والبرمجة', aliases: ['كمبيوتر', 'حاسب', 'برمجة', 'تكنولوجيا المعلومات', 'ICT'], stages: ['primary', 'preparatory', 'secondary', 'technical', 'university'], tip: 'اسأل عن التمارين العملية والبرامج المطلوبة، وهل تتوفر أجهزة أثناء الحصة.' },
  { id: 'french', name: 'اللغة الفرنسية', aliases: ['فرنساوي', 'فرنسي', 'French'], stages: all, tip: 'قارن بين تدريب النطق والمفردات وفهم النصوص، وحدد إن كنت مبتدئًا.' },
  { id: 'german', name: 'اللغة الألمانية', aliases: ['ألماني', 'الماني', 'German'], stages: all, tip: 'حدد مستواك في اللغة واسأل عن فرص المحادثة وتصحيح النطق.' },
  { id: 'italian', name: 'اللغة الإيطالية', aliases: ['إيطالي', 'ايطالي', 'Italian'], stages: all, tip: 'اسأل عن التدرج في المحادثة وفهم المسموع، وعن المواد المستخدمة بين الحصص.' },
  { id: 'physics', name: 'الفيزياء', aliases: ['فيزيا', 'فيزياء', 'Physics'], stages: ['secondary', 'azhar', 'technical', 'university'], tip: 'اسأل عن شرح القوانين باستخدام الوحدات والرسوم، وتدرج المسائل من الفهم للتطبيق.' },
  { id: 'chemistry', name: 'الكيمياء', aliases: ['كيميا', 'كيمياء', 'Chemistry'], stages: ['secondary', 'azhar', 'technical', 'university'], tip: 'قارن بين شرح التفاعلات وتدريب الحسابات الكيميائية، وراجع مستوى الأمثلة المطلوبة.' },
  { id: 'biology', name: 'الأحياء', aliases: ['بيولوجي', 'احياء', 'Biology'], stages: ['secondary', 'azhar', 'university'], tip: 'ابحث عن شرح بالرسوم يوضح العلاقات بين أجزاء الكائنات، مع أسئلة للفهم والاستنتاج.' },
  { id: 'geology', name: 'الجيولوجيا وعلوم الأرض', aliases: ['جيولوجيا', 'علوم الارض', 'Geology'], stages: ['secondary', 'university'], tip: 'اسأل عن تدريبات قراءة الخرائط والرسوم وتمييز الصخور والظواهر الجيولوجية.' },
  { id: 'algebra', name: 'الجبر', aliases: ['جبر', 'Algebra'], stages: ['preparatory', 'secondary', 'azhar', 'university'], tip: 'اطلب تدريبات على تحويل المسألة إلى معادلات ومراجعة خطوات الحل.' },
  { id: 'geometry', name: 'الهندسة', aliases: ['هندسة رياضية', 'Geometry'], stages: ['preparatory', 'secondary', 'azhar'], tip: 'اسأل عن رسم الأشكال وكتابة البرهان، وكيف يراجع المدرس أخطاء الحل.' },
  { id: 'statistics', name: 'الإحصاء والاحتمالات', aliases: ['احصاء', 'احتمالات', 'Statistics'], stages: ['secondary', 'technical', 'university'], tip: 'اسأل عن تفسير الجداول والرسوم وتطبيق القوانين على مسائل متنوعة.' },
  { id: 'calculus', name: 'التفاضل والتكامل', aliases: ['تفاضل', 'تكامل', 'Calculus'], stages: ['secondary', 'university'], tip: 'قارن بين شرح المفهوم الهندسي وتدريبات الاشتقاق والتكامل خطوة بخطوة.' },
  { id: 'history', name: 'التاريخ', aliases: ['تاريخ', 'History'], stages: all, tip: 'اسأل عن ربط الأحداث بأسبابها ونتائجها، وطريقة التدريب على الأسئلة المقالية.' },
  { id: 'geography', name: 'الجغرافيا', aliases: ['جغرافيا', 'جغرافية', 'Geography'], stages: all, tip: 'قارن بين استخدام الخرائط وتفسير البيانات، واسأل عن تدريبات المراجعة.' },
  { id: 'philosophy', name: 'الفلسفة والمنطق', aliases: ['فلسفة', 'منطق', 'Philosophy'], stages: ['secondary', 'university'], tip: 'اسأل عن أمثلة تطبيقية على الاستدلال وطريقة تحليل الأسئلة والمقارنات.' },
  { id: 'psychology', name: 'علم النفس والاجتماع', aliases: ['علم نفس', 'علم النفس', 'اجتماع', 'Sociology'], stages: ['secondary', 'university'], tip: 'ابحث عن شرح يوضح المصطلحات بأمثلة، مع تدريبات تفرق بين المفاهيم المتشابهة.' },
  { id: 'economics', name: 'الاقتصاد', aliases: ['اقتصاد', 'Economics'], stages: ['secondary', 'technical', 'university'], tip: 'اسأل عن تحليل الرسوم والبيانات وربط المفاهيم بمسائل تطبيقية.' },
  { id: 'accounting', name: 'المحاسبة', aliases: ['محاسبة', 'Accounting'], stages: ['technical', 'university'], tip: 'اطلب أمثلة على القيود والتسويات وطريقة مراجعة خطوات الحل.' },
  { id: 'law', name: 'القانون', aliases: ['حقوق', 'Law'], stages: ['university'], tip: 'حدد الفرع القانوني واسأل عن شرح المسائل التطبيقية والمراجع المستخدمة.' },
  { id: 'medicine', name: 'العلوم الطبية', aliases: ['طب', 'تشريح', 'فسيولوجي', 'Anatomy'], stages: ['university'], tip: 'حدد المقرر مثل التشريح أو وظائف الأعضاء، واسأل عن طريقة مراجعة الرسوم والمصطلحات.' },
  { id: 'engineering', name: 'المواد الهندسية', aliases: ['ميكانيكا', 'كهرباء', 'هندسة مدنية', 'Engineering'], stages: ['technical', 'university'], tip: 'حدد التخصص واسأل عن التمارين العملية والرسم والأدوات اللازمة.' },
  { id: 'technical-trades', name: 'التخصصات الفنية والمهنية', aliases: ['صنايع', 'فندقي', 'زراعي', 'تجاري'], stages: ['technical'], tip: 'اسأل عن التخصص الدقيق وإمكانية التدريب العملي والمعدات المتاحة.' },
  { id: 'fiqh', name: 'الفقه', aliases: ['فقه أزهري', 'فقه'], stages: ['azhar'], tip: 'حدد المقرر والصف واسأل عن شرح المسائل والأمثلة وطريقة المراجعة.' },
  { id: 'quran', name: 'القرآن والتجويد', aliases: ['تحفيظ قرآن', 'قران', 'تجويد'], stages: ['kindergarten', ...school, 'university'], tip: 'اتفق على خطة للحفظ والمراجعة وتصحيح التلاوة تناسب مستوى الطالب.' },
  { id: 'hadith', name: 'الحديث والتفسير والعقيدة', aliases: ['حديث', 'تفسير', 'توحيد', 'عقيدة'], stages: ['azhar', 'university'], tip: 'وضح الكتاب والمقرر المطلوب، واسأل عن طريقة شرح النصوص والمراجعة.' },
  { id: 'arts', name: 'التربية الفنية والموسيقى', aliases: ['رسم', 'موسيقى', 'فنون'], stages: ['kindergarten', 'primary', 'preparatory', 'secondary', 'university'], tip: 'اسأل عن الأدوات المطلوبة وطبيعة التدريبات العملية قبل اختيار المجموعة.' },
  { id: 'skills', name: 'التأسيس والمهارات', aliases: ['تأسيس', 'قراءة وكتابة', 'حساب ذهني'], stages: ['kindergarten', 'primary'], tip: 'حدد المهارة المطلوبة واطلب تقييمًا مبدئيًا بسيطًا وخطة متابعة مناسبة للطفل.' },
  { id: 'literacy', name: 'القراءة والكتابة', aliases: ['تأسيس عربي', 'إملاء', 'املاء'], stages: ['kindergarten', 'primary'], tip: 'اسأل عن تدريب الطفل على أصوات الحروف وقراءة كلمات جديدة، وكيف تتم متابعة تقدمه.' },
  { id: 'business', name: 'إدارة الأعمال', aliases: ['إدارة', 'ادارة اعمال', 'Business'], stages: ['technical', 'university'], tip: 'اطلب أمثلة تطبيقية على التخطيط والتسويق، وحدد المقرر والتخصص المطلوب.' },
  { id: 'nursing', name: 'التمريض', aliases: ['تمريض', 'Nursing'], stages: ['technical', 'university'], tip: 'حدد المقرر النظري أو العملي واسأل عن طريقة شرح المصطلحات والتدريب الدراسي.' },
  { id: 'technical-drawing', name: 'الرسم الفني', aliases: ['رسم هندسي', 'Technical Drawing'], stages: ['technical', 'university'], tip: 'اسأل عن أدوات الرسم المطلوبة وكيفية قراءة المساقط وتدريبات الرسم.' },
  { id: 'spanish', name: 'اللغة الإسبانية', aliases: ['اسباني', 'إسباني', 'Spanish'], stages: all, tip: 'حدد المستوى المطلوب واسأل عن تدريبات المحادثة والاستماع وتصحيح النطق.' },
  { id: 'pharmacy', name: 'الصيدلة', aliases: ['فارماكولوجي', 'Pharmacy', 'Pharmacology'], stages: ['university'], tip: 'حدد اسم المقرر واسأل عن شرح المصطلحات والرسوم ومراجعة الأسئلة الدراسية.' },
  { id: 'applied-math', name: 'الرياضيات التطبيقية', aliases: ['استاتيكا', 'ديناميكا', 'ميكانيكا رياضية'], stages: ['secondary', 'azhar', 'university'], tip: 'اسأل عن رسم القوى وتحويل المسألة إلى معادلات قبل البدء في الحل.' },
  { id: 'integrated-science', name: 'العلوم المتكاملة', aliases: ['علوم متكاملة', 'Integrated Science'], stages: ['secondary'], tip: 'اسأل عن ربط موضوعات الفيزياء والكيمياء والأحياء بأمثلة وتدريبات متدرجة.' },
  { id: 'national-education', name: 'التربية الوطنية', aliases: ['وطنية', 'تربية وطنية'], stages: ['secondary', 'azhar'], tip: 'راجع طريقة شرح المفاهيم والتدريب على الأسئلة التي تربط بين الأحداث والحقوق والواجبات.' },
  { id: 'sharia', name: 'العلوم الشرعية', aliases: ['علوم شرعية', 'علوم اسلامية'], stages: ['azhar', 'university'], tip: 'حدد المادة والكتاب المقرر، واسأل عن شرح النصوص ومراجعة المصطلحات.' },
  { id: 'nahw', name: 'النحو والصرف', aliases: ['نحو وصرف', 'نحو أزهري', 'صرف أزهري'], stages: ['preparatory', 'secondary', 'azhar', 'university'], tip: 'اطلب أمثلة للإعراب وتدريبات على تطبيق القاعدة في نصوص جديدة.' },
  { id: 'writing', name: 'التعبير والبلاغة', aliases: ['بلاغة وتعبير', 'أدب وبلاغة', 'نقد أدبي'], stages: ['preparatory', 'secondary', 'azhar', 'university'], tip: 'اسأل عن تحليل النصوص وكتابة إجابات واضحة مع أمثلة على الصور والأساليب.' },
  { id: 'networks', name: 'نظم المعلومات والشبكات', aliases: ['نظم معلومات', 'شبكات كمبيوتر', 'Information Systems'], stages: ['technical', 'university'], tip: 'حدد اسم المقرر واطلب معرفة البرامج والتمارين العملية المطلوبة.' },
  { id: 'tourism', name: 'السياحة والفندقة', aliases: ['سياحة وفنادق', 'فندقة', 'Tourism'], stages: ['technical', 'university'], tip: 'اسأل عن التدريب على المصطلحات والمهام العملية الخاصة بالتخصص.' },
];

export function normalize(value) {
  return String(value || '').toLowerCase().normalize('NFKC').replace(/[\u064B-\u065F\u0670ـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
}
export function matchesSubject(value, id) {
  const s = subjects.find(x => x.id === id);
  return !!s && [s.name, ...s.aliases].some(x => normalize(x) === normalize(value));
}
export function matchesStage(value, id) {
  const s = stages.find(x => x.id === id);
  const aliases = {
    kindergarten: ['حضانة', 'KG', 'KG1', 'KG2'],
    primary: ['ابتدائي', 'ابتدائية', 'الابتدائية', 'ابتدائي عام'],
    preparatory: ['إعدادي', 'إعدادية', 'الإعدادية', 'اعدادي عام'],
    secondary: ['ثانوي', 'ثانوية', 'الثانوية العامة', 'ثانوي عام'],
    azhar: ['أزهري', 'ازهري', 'الأزهر'],
    technical: ['فني', 'صنايع', 'تجاري', 'فندقي', 'زراعي'],
    university: ['جامعة', 'جامعي', 'كلية'],
  };
  const labels = s ? [s.name, ...s.grades, ...(aliases[id] || [])] : [];
  if (id === 'azhar') {
    for (const grade of ['أولى', 'تانية', 'تالتة']) {
      for (const level of ['إعدادي', 'ثانوي']) labels.push(grade + ' ' + level + ' أزهري');
    }
    for (const grade of ['أولى', 'تانية', 'تالتة', 'رابعة', 'خامسة', 'سادسة']) labels.push(grade + ' ابتدائي أزهري');
  }
  return labels.some(x => normalize(x) === normalize(value));
}
export const subjectPath = (subject, stage) => '/subjects/' + subject.id + '/' + (stage ? stage.id + '/' : '');
export const explorePath = (subject, stage, gov) => {
  const q = new URLSearchParams();
  if (subject) q.set('topic', subject.id);
  if (stage) q.set('stage', stage.id);
  if (gov) q.set('gov', gov);
  return '/explore' + (q.size ? '?' + q : '');
};
