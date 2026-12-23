export interface Stage { id: string; name: string; grades: string[]; focus: string }
export interface Subject { id: string; name: string; aliases: string[]; stages: string[]; tip: string }
export const stages: Stage[];
export const subjects: Subject[];
export function normalize(value: unknown): string;
export function matchesSubject(value: string, id: string): boolean;
export function matchesStage(value: string, id: string): boolean;
export function subjectPath(subject: Subject, stage?: Stage): string;
export function explorePath(subject?: Subject | null, stage?: Stage | null, gov?: string): string;
