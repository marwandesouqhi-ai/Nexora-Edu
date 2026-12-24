// The subject directory: the subjects of each class and branch, as the platform owner listed them.
// Everything else (pages, links, the /explore filters) is derived from `classes` below.
const languages = ['french', 'german', 'italian', 'spanish']; // the second foreign language: the student picks one
const core = ['arabic', 'english', ...languages];
const preparatory = [...core, 'math', 'science', 'social-studies'];

export const secondLanguages = languages;
export const stages = [
  {
    id: 'preparatory', name: 'المرحلة الإعدادية',
    focus: 'قارن بين مجموعات الشرح والمراجعة، واسأل عن تدريبات الانتقال من الأسئلة المباشرة إلى المسائل المركبة.',
    classes: [
      { name: 'الصف الأول الإعدادي', label: 'أولى إعدادي', subjects: preparatory },
      { name: 'الصف الثاني الإعدادي', label: 'تانية إعدادي', subjects: preparatory },
      { name: 'الصف الثالث الإعدادي', label: 'تالتة إعدادي', subjects: preparatory },
    ],
  },
  {
    id: 'secondary', name: 'المرحلة الثانوية',
    focus: 'حدد صفك وشعبتك قبل اختيار المجموعة، وقارن بين الشرح المنتظم وحصص المراجعة وحل الامتحانات.',
    classes: [
      { name: 'الصف الأول الثانوي', label: 'أولى ثانوي', subjects: [...core, 'math', 'integrated-science', 'history', 'philosophy'] },
      { name: 'الصف الثاني الثانوي (علمي)', label: 'تانية ثانوي', subjects: [...core, 'history', 'math', 'chemistry', 'physics'] },
      { name: 'الصف الثاني الثانوي (أدبي)', label: 'تانية ثانوي', subjects: [...core, 'history', 'general-math', 'geography', 'psychology'] },
      { name: 'الصف الثالث الثانوي (علمي علوم)', label: 'تالتة ثانوي', subjects: [...core, 'physics', 'chemistry', 'biology'] },
      { name: 'الصف الثالث الثانوي (علمي رياضة)', label: 'تالتة ثانوي', subjects: [...core, 'physics', 'chemistry', 'math'] },
      { name: 'الصف الثالث الثانوي (أدبي)', label: 'تالتة ثانوي', subjects: [...core, 'history', 'political-geography', 'statistics'] },
    ],
  },
];

// `aliases` are other names of the same subject; `also` are broader names a teacher may write that cover it too.
export const subjects = [
  { id: 'arabic', name: 'اللغة العربية', aliases: ['عربي', 'نحو', 'قراءة', 'بلاغة', 'صرف', 'لغة عربية'], tip: 'اسأل عن التوازن بين القراءة والتعبير والنحو، وعن طريقة تصحيح الواجبات الكتابية.' },
  { id: 'english', name: 'اللغة الإنجليزية', aliases: ['انجليزي', 'إنجليزي', 'انجلش', 'لغة إنجليزية', 'English'], tip: 'قارن بين تدريبات المحادثة والقراءة والقواعد، واسأل كيف يقيس المدرس تقدم الطالب.' },
  { id: 'french', name: 'اللغة الفرنسية', aliases: ['فرنساوي', 'فرنسي', 'لغة فرنسية', 'French'], tip: 'قارن بين تدريب النطق والمفردات وفهم النصوص، وحدد إن كنت مبتدئًا.' },
  { id: 'german', name: 'اللغة الألمانية', aliases: ['ألماني', 'لغة ألمانية', 'German'], tip: 'حدد مستواك في اللغة واسأل عن فرص المحادثة وتصحيح النطق.' },
  { id: 'italian', name: 'اللغة الإيطالية', aliases: ['إيطالي', 'لغة إيطالية', 'Italian'], tip: 'اسأل عن التدرج في المحادثة وفهم المسموع، وعن المواد المستخدمة بين الحصص.' },
  { id: 'spanish', name: 'اللغة الإسبانية', aliases: ['إسباني', 'لغة إسبانية', 'Spanish'], tip: 'حدد المستوى المطلوب واسأل عن تدريبات المحادثة والاستماع وتصحيح النطق.' },
  { id: 'math', name: 'الرياضيات', aliases: ['رياضة', 'رياضيات', 'ماث', 'math', 'جبر', 'هندسة', 'تفاضل', 'تكامل', 'استاتيكا', 'ديناميكا'], tip: 'اطلب مثالًا لحل مسألة خطوة بخطوة، واسأل عن تدريبات تناسب مستوى الطالب.' },
  { id: 'general-math', name: 'الرياضيات العامة', aliases: ['رياضة عامة', 'رياضيات عامة'], also: ['رياضة', 'رياضيات', 'الرياضيات'], tip: 'اسأل عن شرح مبسط يناسب الشعبة الأدبية مع تدريبات متدرجة على كل درس.' },
  { id: 'science', name: 'العلوم', aliases: ['ساينس', 'علوم', 'science'], tip: 'ابحث عن شرح يربط المفاهيم بالأمثلة والتجارب، مع مراجعة أسئلة الرسوم والتطبيق.' },
  { id: 'integrated-science', name: 'العلوم المتكاملة', aliases: ['علوم متكاملة', 'Integrated Science'], also: ['علوم', 'العلوم'], tip: 'اسأل عن ربط موضوعات الفيزياء والكيمياء والأحياء بأمثلة وتدريبات متدرجة.' },
  { id: 'physics', name: 'الفيزياء', aliases: ['فيزيا', 'فيزياء', 'Physics'], tip: 'اسأل عن شرح القوانين باستخدام الوحدات والرسوم، وتدرج المسائل من الفهم للتطبيق.' },
  { id: 'chemistry', name: 'الكيمياء', aliases: ['كيميا', 'كيمياء', 'Chemistry'], tip: 'قارن بين شرح التفاعلات وتدريب الحسابات الكيميائية، وراجع مستوى الأمثلة المطلوبة.' },
  { id: 'biology', name: 'الأحياء', aliases: ['بيولوجي', 'احياء', 'Biology'], tip: 'ابحث عن شرح بالرسوم يوضح العلاقات بين أجزاء الكائنات، مع أسئلة للفهم والاستنتاج.' },
  { id: 'social-studies', name: 'الدراسات الاجتماعية', aliases: ['دراسات', 'دراسات اجتماعية'], tip: 'اسأل عن استخدام الخرائط والخطوط الزمنية وتدريبات المقارنة بين الأحداث.' },
  { id: 'history', name: 'التاريخ', aliases: ['تاريخ', 'History'], tip: 'اسأل عن ربط الأحداث بأسبابها ونتائجها، وطريقة التدريب على الأسئلة المقالية.' },
  { id: 'geography', name: 'الجغرافيا', aliases: ['جغرافيا', 'جغرافية', 'Geography'], tip: 'قارن بين استخدام الخرائط وتفسير البيانات، واسأل عن تدريبات المراجعة.' },
  { id: 'political-geography', name: 'الجغرافيا السياسية', aliases: ['جغرافيا سياسية', 'Political Geography'], also: ['جغرافيا', 'الجغرافيا'], tip: 'اسأل عن قراءة الخرائط السياسية وربط الموقع والحدود بالأحداث، مع تدريبات على أسئلة الامتحان.' },
  { id: 'philosophy', name: 'الفلسفة والمنطق', aliases: ['فلسفة', 'منطق', 'Philosophy'], tip: 'اسأل عن أمثلة تطبيقية على الاستدلال وطريقة تحليل الأسئلة والمقارنات.' },
  { id: 'psychology', name: 'علم النفس والاجتماع', aliases: ['علم نفس', 'علم النفس', 'اجتماع', 'علم الاجتماع', 'Sociology'], tip: 'ابحث عن شرح يوضح المصطلحات بأمثلة، مع تدريبات تفرق بين المفاهيم المتشابهة.' },
  { id: 'statistics', name: 'الإحصاء', aliases: ['احصاء', 'احتمالات', 'الإحصاء والاحتمالات', 'Statistics'], tip: 'اسأل عن تفسير الجداول والرسوم وتطبيق القوانين على مسائل متنوعة.' },
];
for (const stage of stages) stage.grades = [...new Set(stage.classes.map(c => c.label))];
for (const subject of subjects) {
  subject.stages = stages.filter(s => s.classes.some(c => c.subjects.includes(subject.id))).map(s => s.id);
}

export function normalize(value) {
  return String(value || '').toLowerCase().normalize('NFKC').replace(/[\u064B-\u065F\u0670ـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
}
export function matchesSubject(value, id) {
  const s = subjects.find(x => x.id === id);
  return !!s && [s.name, ...s.aliases, ...(s.also || [])].some(x => normalize(x) === normalize(value));
}
export function matchesStage(value, id) {
  const s = stages.find(x => x.id === id);
  const aliases = {
    preparatory: ['إعدادي', 'إعدادية', 'الإعدادية', 'الشهادة الإعدادية', 'اعدادي عام'],
    secondary: ['ثانوي', 'ثانوية', 'الثانوية العامة', 'ثانوي عام'],
  };
  const labels = s ? [s.name, ...s.grades, ...s.classes.map(c => c.name), ...aliases[id]] : [];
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
