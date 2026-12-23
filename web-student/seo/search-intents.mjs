import { pathToFileURL } from 'node:url';
import { stages, subjects, subjectPath, normalize } from './arabic-catalog.mjs';

// Planning queries share canonical destinations. They do not create separate pages.
const gradeWords = {
  kindergarten: [['كي جي 1', 'KG1', 'حضانة'], ['كي جي 2', 'KG2']],
  primary: [['أولى ابتدائي', 'الصف الأول الابتدائي', 'أول ابتدائي'], ['تانية ابتدائي', 'الصف الثاني الابتدائي'], ['تالتة ابتدائي', 'الصف الثالث الابتدائي'], ['رابعة ابتدائي', 'الصف الرابع الابتدائي'], ['خامسة ابتدائي', 'الصف الخامس الابتدائي'], ['سادسة ابتدائي', 'الصف السادس الابتدائي']],
  preparatory: [['أولى إعدادي', 'الصف الأول الإعدادي'], ['تانية إعدادي', 'الصف الثاني الإعدادي'], ['تالتة إعدادي', 'الشهادة الإعدادية']],
  secondary: [['أولى ثانوي', 'الصف الأول الثانوي'], ['تانية ثانوي', 'الصف الثاني الثانوي'], ['تالتة ثانوي', 'الثانوية العامة', 'ثانوية عامة']],
  azhar: [['ابتدائي أزهري'], ['إعدادي أزهري'], ['ثانوي أزهري']],
  technical: [['فني صناعي', 'صنايع'], ['فني تجاري', 'تجاري'], ['فني زراعي', 'زراعي'], ['فندقي']],
  university: [['جامعة', 'جامعي'], ['كلية'], ['دراسات عليا']],
};
const patterns = [
  s => 'مدرس ' + s, s => 'مدرسة ' + s, s => 'مستر ' + s, s => 'ميس ' + s,
  s => 'دروس خصوصية ' + s, s => 'مجموعات ' + s, s => 'سنتر ' + s,
  s => 'شرح ' + s, s => 'مراجعة ' + s, s => 'حل امتحانات ' + s,
  s => 'تأسيس ' + s, s => 'مدرس ' + s + ' اونلاين',
  s => 'مدرس ' + s + ' حضوري', s => 'سعر درس ' + s,
];
export function* searchIntents() {
  for (const subject of subjects) {
    for (const stage of stages.filter(s => subject.stages.includes(s.id))) {
      const seen = new Set();
      const terms = [subject.name, ...subject.aliases];
      const grades = [stage.name, ...(gradeWords[stage.id] || []).flat()];
      for (const term of terms) {
        for (const grade of ['', ...grades]) {
          for (const pattern of patterns) {
            const query = pattern(term + (grade ? ' ' + grade : ''));
            const key = normalize(query);
            if (seen.has(key)) continue;
            seen.add(key);
            yield { query, destination: subjectPath(subject, stage) };
          }
        }
      }
    }
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const csv = value => '"' + value.replace(/"/g, '""') + '"';
  process.stdout.write('\uFEFF' + csv('عبارة البحث') + ',' + csv('الصفحة') + '\n');
  for (const row of searchIntents()) process.stdout.write(csv(row.query) + ',' + csv(row.destination) + '\n');
}
