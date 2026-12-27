import type { StageClass } from './arabic-catalog.mjs';
export const SITE_NAME: string;
export const pageMeta: Record<string, { title: string; description: string }>;
export function subjectsMeta(c?: StageClass): { title: string; description: string };
