import { httpsCallable } from 'firebase/functions';
import { functions as fns } from './firebase';

/**
 * Student-side online exam calls.
 * Primary identity: signed-in Firebase Auth session (Google/Email) verified server-side against `student.studentUid`.
 * Fallback identity: legacy STUDENT code (`STU-...`) + phone. The server owns time, shuffling and grading.
 */

const call = <I, O>(name: string) => httpsCallable<I, O>(fns, name);

export interface ExamIdentity {
  code?: string;
  phone?: string;
  /** When true, the server identifies the student from `request.auth.uid` (no phone required). */
  useSession?: boolean;
  studentId?: string;
  teacherId?: string;
}

export type ExamAttemptStatus = 'not_started' | 'in_progress' | 'submitted';

export interface ExamResultView {
  status: string;
  submitReason: 'manual' | 'auto_timeout' | 'auto_violations' | null;
  flagged: boolean;
  pendingManualGrading: boolean;
  score: number | null;
  maxScore: number | null;
  /** The teacher hides scores (or until the exam closes). */
  resultHidden?: boolean;
  resultsAvailableAt?: number | null;
  /** Present only when the teacher enabled showCorrectAnswers and the results are visible. */
  review?: ExamReviewItem[] | null;
}

export interface ExamReviewItem {
  id: string;
  type: ExamQuestionType;
  prompt: string;
  number: number | null;
  options: string[] | null;
  imageUrl: string | null;
  given: string;
  correctAnswer: string | null;
  explanation: string | null;
  correct: boolean | null;
  earned: number;
  points: number;
}

export type ExamQuestionType = 'mcq' | 'tf' | 'short_answer' | 'essay';

export interface StudentExamItem {
  examId: string;
  title: string;
  subject: string;
  durationMinutes: number;
  questionCount: number;
  mode?: 'bank' | 'sheet';
  startsAt: number | null;
  endsAt: number | null;
  window: 'not_started' | 'open' | 'ended';
  antiCheatEnabled: boolean;
  maxViolations: number;
  status: ExamAttemptStatus;
  expiresAt: number | null;
  result: ExamResultView | null;
}

export interface ExamQuestion {
  id: string;
  type: ExamQuestionType;
  points: number;
  prompt: string;
  options: string[] | null;
  /** Sheet exams: the printed question number. */
  number?: number;
  imageUrl?: string | null;
}

export interface ExamSheetFile {
  url: string;
  mime: string;
  name: string;
}

export interface StartedExam {
  serverNow: number;
  examId: string;
  title: string;
  mode?: 'bank' | 'sheet';
  sheetFiles?: ExamSheetFile[];
  expiresAt: number;
  startedAt: number;
  antiCheatEnabled: boolean;
  maxViolations: number;
  violationsCount: number;
  answers: Record<string, string>;
  studentName: string;
  questions: ExamQuestion[];
}

export interface ViolationReply {
  serverNow: number;
  violationsCount: number;
  maxViolations: number;
  flagged: boolean;
  finalized: boolean;
  result: ExamResultView | null;
}

export async function listStudentExams(id: ExamIdentity) {
  const r = await call<ExamIdentity, { serverNow: number; exams: StudentExamItem[]; featureDisabled?: boolean }>('listStudentExams')(id);
  return r.data;
}

export async function startExamAttempt(id: ExamIdentity, examId: string) {
  const r = await call<ExamIdentity & { examId: string }, StartedExam>('startExamAttempt')({ ...id, examId });
  return r.data;
}

export async function logExamViolation(id: ExamIdentity, examId: string, type: string, answers: Record<string, string>) {
  const r = await call<ExamIdentity & { examId: string; type: string; answers: Record<string, string> }, ViolationReply>(
    'logExamViolation'
  )({ ...id, examId, type, answers });
  return r.data;
}

export async function submitExamAttempt(
  id: ExamIdentity,
  examId: string,
  answers: Record<string, string>,
  reason?: 'timeout'
) {
  const r = await call<
    ExamIdentity & { examId: string; answers: Record<string, string>; reason?: string },
    ExamResultView & { serverNow: number }
  >('submitExamAttempt')({ ...id, examId, answers, reason });
  return r.data;
}

/** Teacher / assistant (signed in): approve an attempt that had essay questions. */
export async function approveExamAttempt(attemptId: string, essayScore: number) {
  const r = await call<{ attemptId: string; essayScore: number }, { score: number; maxScore: number; published?: boolean }>('approveExamAttempt')({
    attemptId,
    essayScore,
  });
  return r.data;
}

/** Teacher / assistant: release scores of a hidden / after-close exam to exam_results. */
export async function publishExamResults(examId: string) {
  const r = await call<{ examId: string }, { published: number }>('publishExamResults')({ examId });
  return r.data;
}

export interface ImportedGoogleFormQuestion {
  type: ExamQuestionType;
  prompt: string;
  options: string[] | null;
  correctAnswer: string;
  acceptedAnswers: string[] | null;
  explanation: string | null;
  points: number;
  errors: string[];
}

export interface ImportedGoogleFormResult {
  formId: string;
  title: string;
  description: string;
  questions: ImportedGoogleFormQuestion[];
  skipped: number;
}

export interface GoogleFormSummary {
  id: string;
  name: string;
  modifiedTime: string | null;
}

/** Teacher / assistant: list their recent Google Forms using a short-lived Drive metadata read token. */
export async function listGoogleFormsApi(accessToken: string) {
  const r = await call<{ accessToken: string }, { forms: GoogleFormSummary[] }>('listGoogleForms')({ accessToken });
  return r.data;
}

/** Teacher / assistant: pull questions from a Google Form using a short-lived `forms.body.readonly` OAuth token. */
export async function importGoogleFormQuestionsApi(formUrlOrId: string, accessToken: string) {
  const r = await call<{ formUrlOrId: string; accessToken: string }, ImportedGoogleFormResult>('importGoogleFormQuestions')({
    formUrlOrId,
    accessToken,
  });
  return r.data;
}

export function examErrorMessage(e: unknown): string {
  const m = (e as { message?: string } | null)?.message;
  // callable errors arrive as "internal"/"permission-denied" with the Arabic server message when we threw it
  return m && /[\u0600-\u06FF]/.test(m) ? m : 'تعذر الاتصال بالخادم. تحقق من الإنترنت وحاول مرة أخرى.';
}
