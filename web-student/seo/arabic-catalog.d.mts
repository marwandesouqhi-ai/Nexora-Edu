export interface StageClass {
  id: string;
  /** prep-1..3, sec-1..3 */
  grade: string;
  label: string;
  system?: 'general' | 'bac';
  /** The branch (general) or the track (baccalaureate). */
  branch?: string;
  value: string;
  name: string;
  short: string;
  subjects: string[];
  shared?: string[];
  choose?: string[];
  advanced?: string[];
  names?: Record<string, string>;
}
export interface Stage { id: string; name: string; short: string; grades: string[]; focus: string; classes: StageClass[] }
export interface Subject { id: string; short: string; name: string; aliases: string[]; also?: string[]; stages: string[]; tip: string }
export const enabledSecondLanguages: string[];
export const allSecondLanguages: string[];
export const systems: { id: 'general' | 'bac'; name: string }[];
export const stages: Stage[];
export const allClasses: StageClass[];
export const subjects: Subject[];
export const visibleSubjects: Subject[];
export const gradeOptions: { title: string; options: { value: string; label: string }[] }[];
export function isHiddenSubject(id: string): boolean;
export function subjectLabel(subject: Subject, c?: StageClass): string;
export function classSections(c: StageClass): { title: string; subjects: Subject[] }[];
export function classesOf(subject: Subject): StageClass[];
export function classesOfGrade(value: unknown): StageClass[];
export function gradesOverlap(a: unknown, b: unknown): boolean;
export function searchSubjects(query: string): Subject[];
export function normalize(value: unknown): string;
export function matchesSubject(value: string, id: string): boolean;
export function matchesStage(value: string, id: string): boolean;
export function subjectPath(subject: Subject, stage?: Stage): string;
export function classPath(c: StageClass): string;
export function classOfPath(path: string): StageClass | undefined;
export function classTeachersPath(subject: Subject, c: StageClass): string;
export function explorePath(subject?: Subject | null, stage?: Stage | null, gov?: string): string;
