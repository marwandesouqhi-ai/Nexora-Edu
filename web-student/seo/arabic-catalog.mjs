// The subject directory: the subjects of each class, branch and baccalaureate track (school year 2026/2027), as the platform
// owner listed them. Everything else (pages, links, search, the /explore filters, the grade a student or a teacher picks) is
// derived from `classes` below. The teacher site imports this file too.

/** The second foreign languages the directory offers now. Add an id of `allSecondLanguages` to bring that language back. */
export const enabledSecondLanguages = ['french'];
export const allSecondLanguages = ['french', 'german', 'italian', 'spanish'];

const core = ['arabic', 'english'];
const languages = allSecondLanguages;
const preparatory = [...core, 'math', 'science', 'social-studies', ...languages];

/** Written in brackets after the grade: "تانية ثانوي (بكالوريا - الأعمال)". A grade without a system is the general one. */
export const systems = [
  { id: 'general', name: 'ثانوية عامة' },
  { id: 'bac', name: 'بكالوريا' },
];
const tracks = {
  medicine: 'الطب وعلوم الحياة',
  engineering: 'الهندسة وعلوم الحاسب',
  business: 'الأعمال',
  arts: 'الآداب والفنون',
};

// A class: `id` is its address, `value` is what is saved in a student's, a teacher's or a group's grade, `name` is its full name,
// `short` is for tight places. `choose` holds the subjects of which the student takes one. `names` are display names of this class only.
const plain = (grade, label, name, subjects) => ({ id: grade, grade, label, value: label, name, short: label, subjects });
const general = (id, grade, label, name, branch, subjects) => ({
  id: grade + '-' + id, grade, label, system: 'general', branch, value: label + ' (' + branch + ')', name: name + ' (' + branch + ')',
  short: label + ' ' + branch, subjects,
});
const bac = (id, grade, label, name, rest) => ({
  id: grade.replace('sec', 'bac') + '-' + id, grade, label, system: 'bac', branch: tracks[id], value: label + ' (بكالوريا - ' + tracks[id] + ')',
  name: name + ' (بكالوريا - ' + tracks[id] + ')', short: label.replace(' ثانوي', '') + ' بكالوريا ' + tracks[id], ...rest,
});
const [prep1, prep2, prep3] = ['أولى إعدادي', 'تانية إعدادي', 'تالتة إعدادي'];
const second = ['sec-2', 'تانية ثانوي', 'الصف الثاني الثانوي'];
const third = ['sec-3', 'تالتة ثانوي', 'الصف الثالث الثانوي'];
const bacCore = [...core, 'history'];

/**
 * The subjects every track shares in the third baccalaureate year.
 * TODO: the ministry has not confirmed them. Put their ids here when it does; the page then shows them above "المواد التخصصية".
 */
const bacThirdShared = [];

export const stages = [
  {
    id: 'preparatory', name: 'المرحلة الإعدادية', short: 'إعدادي',
    focus: 'قارن بين مجموعات الشرح والمراجعة، واسأل عن تدريبات الانتقال من الأسئلة المباشرة إلى المسائل المركبة.',
    classes: [
      plain('prep-1', prep1, 'الصف الأول الإعدادي', preparatory),
      plain('prep-2', prep2, 'الصف الثاني الإعدادي', preparatory),
      plain('prep-3', prep3, 'الصف الثالث الإعدادي', preparatory),
    ],
  },
  {
    id: 'secondary', name: 'المرحلة الثانوية', short: 'ثانوي',
    focus: 'حدد صفك وشعبتك أو مسارك قبل اختيار المجموعة، وقارن بين الشرح المنتظم وحصص المراجعة وحل الامتحانات.',
    classes: [
      plain('sec-1', 'أولى ثانوي', 'الصف الأول الثانوي', [...core, 'math', 'integrated-science', 'history', 'philosophy', ...languages]),
      general('science', ...second, 'علمي', [...core, 'math', 'physics', 'chemistry', 'history', ...languages]),
      general('literary', ...second, 'أدبي', [...core, 'general-math', 'history', 'geography', 'psychology', ...languages]),
      general('science', ...third, 'علمي علوم', [...core, 'physics', 'chemistry', 'biology', ...languages]),
      general('math', ...third, 'علمي رياضة', [...core, 'math', 'physics', 'chemistry', ...languages]),
      general('literary', ...third, 'أدبي', [...core, 'history', 'political-geography', 'statistics', ...languages]),
      bac('medicine', ...second, { subjects: [...bacCore, ...languages], choose: ['physics', 'math'] }),
      bac('engineering', ...second, { subjects: [...bacCore, ...languages], choose: ['chemistry', 'programming-ai'] }),
      bac('business', ...second, { subjects: [...bacCore, ...languages], choose: ['accounting', 'business-administration'] }),
      // here the foreign language is the choice, so it is not among the shared subjects
      bac('arts', ...second, { subjects: bacCore, choose: ['psychology', ...languages], names: { psychology: 'علم نفس', french: 'لغة أجنبية تانية (فرنسي)' } }),
      bac('medicine', ...third, { shared: bacThirdShared, subjects: ['biology', 'chemistry'], advanced: ['biology', 'chemistry'] }),
      bac('engineering', ...third, { shared: bacThirdShared, subjects: ['math', 'physics'], advanced: ['math', 'physics'] }),
      bac('business', ...third, { shared: bacThirdShared, subjects: ['economics', 'math'], advanced: ['economics'] }),
      bac('arts', ...third, { shared: bacThirdShared, subjects: ['geography', 'statistics'], advanced: ['geography'] }),
    ],
  },
];

// `aliases` are other names of the same subject; `also` are broader names a teacher may write that cover it too.
export const subjects = [
  { id: 'arabic', short: 'عربي', name: 'اللغة العربية', aliases: ['عربي', 'نحو', 'قراءة', 'بلاغة', 'صرف', 'لغة عربية'], tip: 'اسأل عن التوازن بين القراءة والتعبير والنحو، وعن طريقة تصحيح الواجبات الكتابية.' },
  { id: 'english', short: 'إنجليزي', name: 'اللغة الإنجليزية', aliases: ['انجليزي', 'إنجليزي', 'انجلش', 'لغة إنجليزية', 'English'], tip: 'قارن بين تدريبات المحادثة والقراءة والقواعد، واسأل كيف يقيس المدرس تقدم الطالب.' },
  { id: 'french', short: 'فرنسي', name: 'اللغة الفرنسية', aliases: ['فرنساوي', 'فرنسي', 'لغة فرنسية', 'French'], tip: 'قارن بين تدريب النطق والمفردات وفهم النصوص، وحدد إن كنت مبتدئًا.' },
  { id: 'german', short: 'ألماني', name: 'اللغة الألمانية', aliases: ['ألماني', 'لغة ألمانية', 'German'], tip: 'حدد مستواك في اللغة واسأل عن فرص المحادثة وتصحيح النطق.' },
  { id: 'italian', short: 'إيطالي', name: 'اللغة الإيطالية', aliases: ['إيطالي', 'لغة إيطالية', 'Italian'], tip: 'اسأل عن التدرج في المحادثة وفهم المسموع، وعن المواد المستخدمة بين الحصص.' },
  { id: 'spanish', short: 'إسباني', name: 'اللغة الإسبانية', aliases: ['إسباني', 'لغة إسبانية', 'Spanish'], tip: 'حدد المستوى المطلوب واسأل عن تدريبات المحادثة والاستماع وتصحيح النطق.' },
  { id: 'math', short: 'رياضيات', name: 'الرياضيات', aliases: ['رياضة', 'رياضيات', 'ماث', 'math', 'جبر', 'هندسة', 'تفاضل', 'تكامل', 'استاتيكا', 'ديناميكا'], tip: 'اطلب مثالًا لحل مسألة خطوة بخطوة، واسأل عن تدريبات تناسب مستوى الطالب.' },
  { id: 'general-math', short: 'رياضيات عامة', name: 'الرياضيات العامة', aliases: ['رياضة عامة', 'رياضيات عامة'], also: ['رياضة', 'رياضيات', 'الرياضيات'], tip: 'اسأل عن شرح مبسط يناسب الشعبة الأدبية مع تدريبات متدرجة على كل درس.' },
  { id: 'science', short: 'علوم', name: 'العلوم', aliases: ['ساينس', 'علوم', 'science'], tip: 'ابحث عن شرح يربط المفاهيم بالأمثلة والتجارب، مع مراجعة أسئلة الرسوم والتطبيق.' },
  { id: 'integrated-science', short: 'علوم متكاملة', name: 'العلوم المتكاملة', aliases: ['علوم متكاملة', 'Integrated Science'], also: ['علوم', 'العلوم'], tip: 'اسأل عن ربط موضوعات الفيزياء والكيمياء والأحياء بأمثلة وتدريبات متدرجة.' },
  { id: 'physics', short: 'فيزياء', name: 'الفيزياء', aliases: ['فيزيا', 'فيزياء', 'Physics'], tip: 'اسأل عن شرح القوانين باستخدام الوحدات والرسوم، وتدرج المسائل من الفهم للتطبيق.' },
  { id: 'chemistry', short: 'كيمياء', name: 'الكيمياء', aliases: ['كيميا', 'كيمياء', 'Chemistry'], tip: 'قارن بين شرح التفاعلات وتدريب الحسابات الكيميائية، وراجع مستوى الأمثلة المطلوبة.' },
  { id: 'biology', short: 'أحياء', name: 'الأحياء', aliases: ['بيولوجي', 'احياء', 'Biology'], tip: 'ابحث عن شرح بالرسوم يوضح العلاقات بين أجزاء الكائنات، مع أسئلة للفهم والاستنتاج.' },
  { id: 'social-studies', short: 'دراسات اجتماعية', name: 'الدراسات الاجتماعية', aliases: ['دراسات', 'دراسات اجتماعية'], tip: 'اسأل عن استخدام الخرائط والخطوط الزمنية وتدريبات المقارنة بين الأحداث.' },
  { id: 'history', short: 'تاريخ', name: 'التاريخ', aliases: ['تاريخ', 'History'], tip: 'اسأل عن ربط الأحداث بأسبابها ونتائجها، وطريقة التدريب على الأسئلة المقالية.' },
  { id: 'geography', short: 'جغرافيا', name: 'الجغرافيا', aliases: ['جغرافيا', 'جغرافية', 'Geography'], tip: 'قارن بين استخدام الخرائط وتفسير البيانات، واسأل عن تدريبات المراجعة.' },
  { id: 'political-geography', short: 'جغرافيا سياسية', name: 'الجغرافيا السياسية', aliases: ['جغرافيا سياسية', 'Political Geography'], also: ['جغرافيا', 'الجغرافيا'], tip: 'اسأل عن قراءة الخرائط السياسية وربط الموقع والحدود بالأحداث، مع تدريبات على أسئلة الامتحان.' },
  { id: 'philosophy', short: 'فلسفة ومنطق', name: 'الفلسفة والمنطق', aliases: ['فلسفة', 'منطق', 'Philosophy'], tip: 'اسأل عن أمثلة تطبيقية على الاستدلال وطريقة تحليل الأسئلة والمقارنات.' },
  { id: 'psychology', short: 'علم نفس واجتماع', name: 'علم النفس والاجتماع', aliases: ['علم نفس', 'علم النفس', 'اجتماع', 'علم الاجتماع', 'Sociology'], tip: 'ابحث عن شرح يوضح المصطلحات بأمثلة، مع تدريبات تفرق بين المفاهيم المتشابهة.' },
  { id: 'statistics', short: 'إحصاء', name: 'الإحصاء', aliases: ['احصاء', 'احتمالات', 'الإحصاء والاحتمالات', 'Statistics'], tip: 'اسأل عن تفسير الجداول والرسوم وتطبيق القوانين على مسائل متنوعة.' },
  { id: 'programming-ai', short: 'برمجة وذكاء اصطناعي', name: 'البرمجة والذكاء الاصطناعي', aliases: ['برمجة', 'البرمجة', 'ذكاء اصطناعي', 'الذكاء الاصطناعي', 'برمجة وذكاء اصطناعي', 'حاسب آلي', 'كمبيوتر', 'Programming', 'AI'], tip: 'اسأل عن التطبيق العملي على الكمبيوتر، ولغة البرمجة المستخدمة، والمشاريع اللي بينفذها الطالب.' },
  { id: 'accounting', short: 'محاسبة', name: 'المحاسبة', aliases: ['محاسبه', 'Accounting'], tip: 'اسأل عن شرح القيود والقوائم المالية بأمثلة محلولة، وتدرج التمارين من السهل للصعب.' },
  { id: 'business-administration', short: 'إدارة أعمال', name: 'إدارة الأعمال', aliases: ['إدارة أعمال', 'ادارة', 'بيزنس', 'Business'], tip: 'اسأل عن ربط المفاهيم بأمثلة من شركات حقيقية، والتدريب على أسئلة تحليل المواقف.' },
  { id: 'economics', short: 'اقتصاد', name: 'الاقتصاد', aliases: ['اقتصاد', 'Economics'], tip: 'اسأل عن شرح الرسوم البيانية والمفاهيم بأمثلة من الواقع، وتدريبات على أسئلة التحليل.' },
];
/** Hidden from the directory and its search for now; teachers and students who have it are not affected. */
export const isHiddenSubject = (id) => allSecondLanguages.includes(id) && !enabledSecondLanguages.includes(id);
export const visibleSubjects = subjects.filter((s) => !isHiddenSubject(s.id));
export const allClasses = stages.flatMap((s) => s.classes);
const subjectsOf = (c) => [...(c.shared || []), ...c.subjects, ...(c.choose || [])];
for (const stage of stages) stage.grades = [...new Set(stage.classes.map(c => c.label))];
for (const subject of subjects) {
  subject.stages = stages.filter(s => s.classes.some(c => subjectsOf(c).includes(subject.id))).map(s => s.id);
}

/** What a class calls a subject: "أحياء (متقدم)", "فرنسي (لغة تانية)". */
export function subjectLabel(subject, c) {
  if (c?.names?.[subject.id]) return c.names[subject.id];
  if (c?.advanced?.includes(subject.id)) return subject.short + ' (متقدم)';
  return subject.short + (allSecondLanguages.includes(subject.id) ? ' (لغة تانية)' : '');
}
/** The subjects of a class as the page shows them: groups with a title, the hidden languages left out. */
export function classSections(c) {
  const pick = (ids) => (ids || []).map((id) => visibleSubjects.find((s) => s.id === id)).filter(Boolean);
  const third = c.system === 'bac' && c.grade === 'sec-3';
  return [
    { title: 'المواد المشتركة', subjects: pick(c.shared) },
    { title: third ? 'المواد التخصصية' : c.choose ? 'المواد المشتركة' : '', subjects: pick(c.subjects) },
    { title: 'اختار مادة واحدة', subjects: pick(c.choose) },
  ].filter((x) => x.subjects.length);
}
/** The classes that teach a subject. */
export const classesOf = (subject) => allClasses.filter((c) => subjectsOf(c).includes(subject.id));

export function normalize(value) {
  return String(value || '').toLowerCase().normalize('NFKC').replace(/[\u064B-\u065F\u0670ـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
}
export function matchesSubject(value, id) {
  const s = subjects.find(x => x.id === id);
  return !!s && [s.name, s.short, ...s.aliases, ...(s.also || [])].some(x => normalize(x) === normalize(value));
}

const fullGrade = (c) => c.name.replace(/ \(.*$/, '');
/**
 * The classes a saved grade stands for. A second or third secondary grade saved before the systems existed ("تالتة ثانوي",
 * "الصف الثالث الثانوي") means every branch of the general system, never the baccalaureate.
 */
export function classesOfGrade(value) {
  const v = normalize(value);
  if (!v) return [];
  const exact = allClasses.filter((c) => [c.value, c.name].some((x) => normalize(x) === v));
  return exact.length ? exact : allClasses.filter((c) => c.system !== 'bac' && [c.label, fullGrade(c)].some((x) => normalize(x) === v));
}
/** Do two saved grades have a class in common? */
export const gradesOverlap = (a, b) => normalize(a) === normalize(b) || classesOfGrade(a).some((c) => classesOfGrade(b).includes(c));

export function matchesStage(value, id) {
  const s = stages.find(x => x.id === id);
  const aliases = {
    preparatory: ['إعدادي', 'إعدادية', 'الإعدادية', 'الشهادة الإعدادية', 'اعدادي عام'],
    secondary: ['ثانوي', 'ثانوية', 'الثانوية العامة', 'ثانوي عام'],
  };
  const labels = s ? [s.name, ...s.grades, ...s.classes.flatMap(c => [c.name, c.value, fullGrade(c)]), ...aliases[id]] : [];
  return labels.some(x => normalize(x) === normalize(value));
}

/** Every grade a student, a teacher or a group can have, in groups for a list. The first ones are the values used from the start. */
export const gradeOptions = [
  { title: '', options: allClasses.filter((c) => !c.system).map((c) => ({ value: c.value, label: c.value })) },
  ...['sec-2', 'sec-3'].map((g) => {
    const found = allClasses.filter((c) => c.grade === g && c.system === 'general');
    const label = found[0].label;
    return { title: label + ' - ثانوية عامة', options: [{ value: label, label: label + ' (كل الشعب)' }, ...found.map((c) => ({ value: c.value, label: c.value }))] };
  }),
  ...['sec-2', 'sec-3'].map((g) => {
    const found = allClasses.filter((c) => c.grade === g && c.system === 'bac');
    return { title: found[0].label + ' - بكالوريا', options: found.map((c) => ({ value: c.value, label: c.value })) };
  }),
];

/** For search: the word "ال" and the spelling differences do not count. */
const searchKey = (value) => normalize(value).replace(/[ؤئ]/g, 'ء').split(' ').map((w) => (w.length > 4 ? w.replace(/^(وال|ال)/, '') : w)).join(' ');
export function searchSubjects(query) {
  const q = searchKey(query);
  if (q.length < 2) return [];
  const rank = (s) => Math.min(...[s.short, s.name, ...s.aliases].map((x) => {
    const k = searchKey(x);
    return k === q ? 0 : k.startsWith(q) ? 1 : k.includes(' ' + q) ? 2 : 9;
  }));
  return visibleSubjects.map((s) => [rank(s), s]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0]).map(([, s]) => s);
}

export const subjectPath = (subject, stage) => '/subjects/' + subject.id + '/' + (stage ? stage.id + '/' : '');
export const classPath = (c) => '/subjects/class/' + c.id + '/';
/** The class of an address such as /subjects/class/sec-3-math/, or undefined. */
export const classOfPath = (path) => allClasses.find((c) => path.replace(/\/+$/, '') + '/' === classPath(c));
export const classTeachersPath = (subject, c) => '/explore?topic=' + subject.id + '&class=' + c.id;
export const explorePath = (subject, stage, gov) => {
  const q = new URLSearchParams();
  if (subject) q.set('topic', subject.id);
  if (stage) q.set('stage', stage.id);
  if (gov) q.set('gov', gov);
  return '/explore' + (q.size ? '?' + q : '');
};
