import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  writeBatch,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { deleteObject, getDownloadURL, ref as storageRef } from 'firebase/storage';
import { db, storage } from './firebase';
import { sanitizeFileName, validateSafePdf } from './fileSecurity';
import { uploadToWorkspace } from './staffUpload';
import type { ExamAttempt, GeneratedExam, QuestionItem, SheetFile, SheetItem, ShowResultsMode } from '../types/models';

/** Firestore + rules for the custom add-ons (daily digest, question bank). Loaded lazily by their views only. */

// --- parentDailyDigest: one doc per teacher per day ---

export const digestLogId = (teacherId: string, dateKey: string) => `${teacherId}_${dateKey}`;

export async function fetchDailyDigestLog(teacherId: string, dateKey: string): Promise<string[]> {
  const snap = await getDoc(doc(db, 'digest_logs', digestLogId(teacherId, dateKey)));
  const ids = snap.exists() ? snap.data().sentStudentIds : [];
  return Array.isArray(ids) ? (ids as string[]) : [];
}

export async function markDigestSent(teacherId: string, dateKey: string, studentId: string): Promise<void> {
  await setDoc(
    doc(db, 'digest_logs', digestLogId(teacherId, dateKey)),
    { teacherId, dateKey, sentStudentIds: arrayUnion(studentId), updatedAt: serverTimestamp() },
    { merge: true }
  );
}

// --- aiQuestionBank ---

type QuestionInput = Omit<QuestionItem, 'id' | 'teacherId' | 'createdAt' | 'updatedAt'>;

export async function fetchQuestionBank(teacherId: string): Promise<QuestionItem[]> {
  const snap = await getDocs(query(collection(db, 'question_bank'), where('teacherId', '==', teacherId), limit(1000)));
  return snap.docs
    .map((d) => ({ ...(d.data() as Omit<QuestionItem, 'id'>), id: d.id }))
    .sort((a, b) => (tsMillis(b.createdAt) - tsMillis(a.createdAt)) || a.prompt.localeCompare(b.prompt, 'ar'));
}

/** short_answer alternatives + the picture (Storage URL, never an inline data URL). */
function questionExtras(item: Pick<QuestionItem, 'type' | 'acceptedAnswers' | 'imageUrl' | 'imagePath'>) {
  const accepted =
    item.type === 'short_answer'
      ? [...new Set((item.acceptedAnswers ?? []).map((a) => a.trim().slice(0, 200)).filter(Boolean))].slice(0, 20)
      : null;
  return {
    acceptedAnswers: accepted && accepted.length ? accepted : null,
    imageUrl: item.imageUrl || null,
    imagePath: item.imageUrl ? item.imagePath || null : null,
  };
}

export async function saveQuestion(
  teacherId: string,
  item: QuestionInput & { id?: string; createdAt?: unknown }
): Promise<string> {
  const ref = item.id ? doc(db, 'question_bank', item.id) : doc(collection(db, 'question_bank'));
  const payload: Record<string, unknown> = {
    teacherId,
    subject: item.subject,
    topic: item.topic.trim(),
    group: item.group || null,
    type: item.type,
    difficulty: item.difficulty,
    prompt: item.prompt.trim(),
    options: item.type === 'mcq' ? (item.options ?? []).map((o) => o.trim()).filter(Boolean) : null,
    correctAnswer: item.correctAnswer.trim(),
    explanation: item.explanation?.trim() || null,
    ...questionExtras(item),
    points: item.points,
    createdAt: item.id && item.createdAt ? item.createdAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await setDoc(ref, payload);
  return ref.id;
}

export async function deleteQuestion(questionId: string, imagePath?: string | null): Promise<void> {
  await deleteDoc(doc(db, 'question_bank', questionId));
  if (imagePath) await removeStorageFile(imagePath);
}

// --- Firebase Storage (question pictures + exam sheet files) ---

const rand6 = () => Math.random().toString(36).slice(2, 8);

/** Best-effort delete; a missing file or lost permission never blocks the Firestore change. */
export async function removeStorageFile(path: string): Promise<void> {
  try {
    await deleteObject(storageRef(storage, path));
  } catch {
    /* already gone */
  }
}

/** Question picture: the compressed blob from compressImage(file, 'examQuestion'). Rules: /materials/{teacherId}, image/*, < 1 MB. */
export async function uploadQuestionImage(teacherId: string, blob: Blob): Promise<{ url: string; path: string }> {
  const ext = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
  const path = `materials/${teacherId}/q_${Date.now()}_${rand6()}.${ext}`;
  const r = storageRef(storage, path);
  await uploadToWorkspace(r, blob, {
    contentType: blob.type,
    contentDisposition: `inline; filename="q.${ext}"`,
  });
  return { url: await getDownloadURL(r), path };
}

/** Exam sheet page (PDF <= 15 MB or compressed image <= 2 MB) under /exam_files/{teacherId}/{examId}. */
export async function uploadExamSheetFile(teacherId: string, examId: string, blob: Blob, name: string, index: number): Promise<SheetFile> {
  if (blob.type === 'application/pdf') {
    await validateSafePdf(blob, 15 * 1024 * 1024, name);
  }
  const ext = blob.type === 'application/pdf' ? 'pdf' : blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
  const path = `exam_files/${teacherId}/${examId}/p${String(index + 1).padStart(2, '0')}_${rand6()}.${ext}`;
  const safeBase = sanitizeFileName((name || 'sheet').replace(/\.[^.]+$/, ''), 64);
  const r = storageRef(storage, path);
  await uploadToWorkspace(r, blob, {
    contentType: blob.type,
    contentDisposition: `inline; filename="${safeBase}.${ext}"`,
  });
  return { url: await getDownloadURL(r), path, name: sanitizeFileName(name || `sheet.${ext}`, 120), mime: blob.type };
}

export async function fetchGeneratedExams(teacherId: string): Promise<GeneratedExam[]> {
  const snap = await getDocs(query(collection(db, 'generated_exams'), where('teacherId', '==', teacherId), limit(200)));
  return snap.docs
    .map((d) => ({ ...(d.data() as Omit<GeneratedExam, 'id'>), id: d.id }))
    .sort((a, b) => tsMillis(b.createdAt) - tsMillis(a.createdAt));
}

/** Pre-allocated id so sheet files can be uploaded under /exam_files/{teacherId}/{examId} before the doc exists. */
export function newExamId(): string {
  return doc(collection(db, 'generated_exams')).id;
}

export async function saveGeneratedExam(
  teacherId: string,
  exam: Omit<GeneratedExam, 'id' | 'teacherId' | 'createdAt'>,
  presetId?: string
): Promise<string> {
  const ref = presetId ? doc(db, 'generated_exams', presetId) : doc(collection(db, 'generated_exams'));
  const payload: Record<string, unknown> = {
    teacherId,
    title: exam.title.trim(),
    subject: exam.subject,
    group: exam.group || null,
    questionIds: exam.questionIds,
    totalPoints: exam.totalPoints,
    durationMinutes: exam.durationMinutes ?? null,
    createdAt: serverTimestamp(),
  };
  if (exam.mode === 'sheet') {
    payload.mode = 'sheet';
    payload.sheetFiles = exam.sheetFiles ?? [];
    payload.sheetItems = exam.sheetItems ?? [];
    // numbering must match the printed pages
    payload.shuffleQuestions = false;
    payload.shuffleOptions = false;
  }
  await setDoc(ref, payload);
  return ref.id;
}

/**
 * Bulk import (Excel): writes questions, and optionally the exam that uses them, in batches of <= 400 writes.
 * The exam is committed last, so a failed batch never leaves an exam pointing at missing questions.
 */
export async function importQuestionsBatch(
  teacherId: string,
  items: (QuestionInput & { id?: string })[],
  exam?: { title: string; subject: string; group: string | null; durationMinutes: number | null }
): Promise<{ questionIds: string[]; examId: string | null }> {
  const refs = items.map(() => doc(collection(db, 'question_bank')));
  const CHUNK = 400;
  for (let i = 0; i < items.length; i += CHUNK) {
    const batch = writeBatch(db);
    items.slice(i, i + CHUNK).forEach((item, k) => {
      batch.set(refs[i + k], {
        teacherId,
        subject: item.subject,
        topic: item.topic.trim(),
        group: item.group || null,
        type: item.type,
        difficulty: item.difficulty,
        prompt: item.prompt.trim(),
        options: item.type === 'mcq' ? (item.options ?? []).map((o) => o.trim()).filter(Boolean) : null,
        correctAnswer: item.correctAnswer.trim(),
        explanation: item.explanation?.trim() || null,
        ...questionExtras(item),
        points: item.points,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
  }
  let examId: string | null = null;
  if (exam) {
    const eref = doc(collection(db, 'generated_exams'));
    await setDoc(eref, {
      teacherId,
      title: exam.title.trim(),
      subject: exam.subject,
      group: exam.group || null,
      questionIds: refs.map((r) => r.id).slice(0, 200),
      totalPoints: items.slice(0, 200).reduce<number>((s, q) => s + q.points, 0),
      durationMinutes: exam.durationMinutes,
      createdAt: serverTimestamp(),
    });
    examId = eref.id;
  }
  return { questionIds: refs.map((r) => r.id), examId };
}

export interface ExamPublishSettings {
  /** Who sees the exam (null = every group). Left out when it does not change; refused while the exam is published. */
  group?: string | null;
  published: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
  maxViolations: number;
  antiCheatEnabled: boolean;
  shuffleQuestions: boolean;
  shuffleOptions: boolean;
  showResultsMode: ShowResultsMode;
  showCorrectAnswers: boolean;
}

/** Publish / stop and tune an online exam. firestore.rules allow only these fields to change. */
export async function updateExamPublishing(examId: string, s: ExamPublishSettings): Promise<void> {
  await updateDoc(doc(db, 'generated_exams', examId), {
    showResultsMode: s.showResultsMode,
    showCorrectAnswers: s.showCorrectAnswers,
    published: s.published,
    ...(s.group === undefined ? {} : { group: s.group }),
    startsAt: s.startsAt ? Timestamp.fromDate(s.startsAt) : null,
    endsAt: s.endsAt ? Timestamp.fromDate(s.endsAt) : null,
    maxViolations: s.maxViolations,
    antiCheatEnabled: s.antiCheatEnabled,
    shuffleQuestions: s.shuffleQuestions,
    shuffleOptions: s.shuffleOptions,
  });
}

/** Attempts for one exam (written only by Cloud Functions). Loaded when the teacher opens the list. */
export async function fetchExamAttempts(teacherId: string, examId: string): Promise<ExamAttempt[]> {
  const PAGE = 300;
  const docs: QueryDocumentSnapshot[] = [];
  for (;;) {
    const after: QueryConstraint[] = docs.length ? [startAfter(docs[docs.length - 1])] : [];
    const snap = await getDocs(query(collection(db, 'exam_attempts'), where('teacherId', '==', teacherId), where('examId', '==', examId), ...after, limit(PAGE)));
    docs.push(...snap.docs);
    if (snap.docs.length < PAGE) break;
  }
  return docs.map((d) => {
    const { questions, answers, graded: _g, ...rest } = d.data() as Record<string, unknown>;
    void _g;
    const given = (answers ?? {}) as Record<string, unknown>;
    const essays = (Array.isArray(questions) ? (questions as Record<string, unknown>[]) : [])
      .filter((q) => q.type === 'essay')
      .map((q) => ({
        id: String(q.id),
        prompt: String(q.prompt ?? ''),
        points: Number(q.points) || 0,
        answer: String(given[String(q.id)] ?? '').trim(),
        modelAnswer: String(q.correctAnswer ?? '').trim(),
        imageUrl: typeof q.imageUrl === 'string' ? q.imageUrl : null,
      }));
    return { ...(rest as Omit<ExamAttempt, 'id'>), essays, id: d.id };
  });
}

export async function deleteGeneratedExam(examId: string, sheetFiles?: SheetFile[] | null): Promise<void> {
  await deleteDoc(doc(db, 'generated_exams', examId));
  // sheet exams own their PDF / page images: remove them too (best effort)
  for (const f of sheetFiles ?? []) await removeStorageFile(f.path);
}

export type { SheetItem };

function tsMillis(v: unknown): number {
  const t = v as { toMillis?: () => number } | null | undefined;
  return t && typeof t.toMillis === 'function' ? t.toMillis() : 0;
}
