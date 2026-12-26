import type { Timestamp } from 'firebase/firestore';

export type AccountMode =
  | 'PLATFORM_OWNER'
  | 'ADMIN_STAFF'
  | 'TEACHER'
  | 'ASSISTANT'
  | 'STUDENT'
  | 'GUARDIAN';

export interface PlanFeatures {
  whatsappAlerts: boolean;
  qrAttendance: boolean;
  nfcAttendance: boolean;
  examsModule: boolean;
  financialReports: boolean;
  multiTeacher: boolean;
}

export interface UserProfile {
  userId: string;
  displayName: string;
  email?: string | null;
  accountMode: AccountMode;
  webPortalAllowed?: boolean;
  subject?: string | null;
  educationalStage?: string | null;
  phone?: string | null;
  workspaceCode?: string | null;
  assignedTeacherId?: string | null;
  assignedTeacherName?: string | null;
  assistantCode?: string | null;
  username?: string | null;
  mustChangePassword?: boolean;
  /** When the welcome inside the app was closed. */
  welcomeSeenAt?: Timestamp | null;
  createdAt?: Timestamp | null;
}

export interface WorkspaceBranding {
  centerName?: string | null;
  logoDataUrl?: string | null;
  accentColor?: string | null;
  tagline?: string | null;
}

export interface TeacherWorkspace {
  id: string;
  createdByUid: string;
  teacherName: string;
  subject: string;
  teacherPhone?: string | null;
  educationalStage?: string | null;
  workspaceCode: string;
  status: 'ACTIVE' | 'SUSPENDED';
  ownerUid?: string | null;
  planId?: string | null;
  planName?: string | null;
  planStartedAt?: unknown;
  planExpiresAt?: unknown;
  subscriptionExpiresAt?: unknown;
  subscriptionStatus?: 'active_free' | 'active' | 'expired' | 'suspended';
  /** Denormalised from the plan. undefined = legacy (Starter defaults), null = unlimited. */
  planMaxStudents?: number | null;
  planMaxAssistants?: number | null;
  planFeatures?: PlanFeatures | null;
  customFeatureOverrides?: Record<string, boolean> | null;
  branding?: WorkspaceBranding | null;
  studentsCount?: number;
  assistantsCount?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface StaffAccess {
  assistantUid: string;
  teacherId: string;
  teacherName: string;
  assistantName: string;
  assistantEmail?: string | null;
  assistantUsername?: string | null;
  assistantPhone?: string | null;
  assistantCode: string;
  active: boolean;
  canScanQr: boolean;
  canManageStudents: boolean;
  canManageSubscriptions: boolean;
  canSendGroupMessages: boolean;
  canManageExams?: boolean;
  canManageLessons?: boolean;
  canManageRequests?: boolean;
  canReviewPayments?: boolean;
}

export interface AssistantInviteCode {
  id: string;
  teacherId: string;
  teacherName: string;
  assistantName: string;
  assistantPhone?: string | null;
  assistantCode: string;
  canScanQr: boolean;
  canManageStudents: boolean;
  canManageSubscriptions: boolean;
  canSendGroupMessages: boolean;
  canManageExams?: boolean;
  canManageLessons?: boolean;
  canManageRequests?: boolean;
  canReviewPayments?: boolean;
  claimedByUid?: string | null;
}

export interface Student {
  id: string;
  teacherId: string;
  teacherName: string;
  subject?: string;
  fullName: string;
  normalizedFullName?: string;
  gradeLevel: string;
  /** The main group; every group of the student is in `groupNames` (see lib/groups.ts). */
  groupName: string;
  groupIds?: string[];
  groupNames?: string[];
  phone?: string | null;
  guardianPhone?: string | null;
  monthlyFee: number;
  currency: string;
  joinCode: string;
  guardianCode?: string;
  status: 'ACTIVE' | 'INACTIVE';
  notes?: string | null;
  encrypted?: boolean;
  studentUid?: string | null;
  guardianUid?: string | null;
  /** Every linked parent account; `guardianUid` is the first one. */
  guardianUids?: string[];
  isDeleted?: boolean;
  deletedAt?: unknown;
  /** Permanent card number, written by the server only (functions/cards.js). */
  cardId?: string | null;
  /** Every number that opens this record, old cards included. */
  cardIds?: string[];
  /** The assistant looking at it only takes attendance: phones, fee, notes and codes were not sent. */
  namesOnly?: boolean;
}

export type AttendanceStatus = 'PRESENT' | 'LATE' | 'ABSENT' | 'EXCUSED';

export interface AttendanceSessionEntry {
  studentId: string;
  studentName: string;
  groupId?: string | null;
  groupName: string;
  status: AttendanceStatus;
  checkInMillis?: number | null;
  checkOutMillis?: number | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  recordedViaQr?: boolean;
  recordedByUid?: string;
  recordedByRole?: string;
  /** Set when a saved status was changed later. */
  prevStatus?: AttendanceStatus | null;
  correctedAtMillis?: number | null;
}

export interface AttendanceSessionDoc {
  teacherId: string;
  dateKey: string;
  /** Keyed by `{studentId}_{groupId}`; days recorded by older versions by `{studentId}`. */
  entries: Record<string, AttendanceSessionEntry>;
}

/** A charge is paid in full or not at all. */
export type SubscriptionStatus = 'PAID' | 'UNPAID';
export type PaymentMethod = 'CASH' | 'WALLET' | 'TRANSFER';

/** The one charge of a student for a month with this teacher, whatever the groups. Written by the server only (functions/enrollment.js). */
export interface Subscription {
  id: string;
  /** EXTRA_GROUP: retired per-group charge of an earlier design. Never issued any more. */
  kind?: 'MONTHLY' | 'EXTRA_GROUP';
  groupId?: string | null;
  /** Before the discount; `amount` is what must be paid. */
  originalAmount?: number;
  discount?: number;
  discountReason?: string | null;
  paymentId?: string | null;
  receiptNumber?: string | null;
  teacherId: string;
  studentId: string;
  studentName: string;
  groupName: string;
  monthKey: string;
  amount: number;
  /** `priorPaid` (usually 0), plus `amount` once paid. */
  paidAmount: number;
  /** Taken in part before full payment became the rule; already off `amount` as a discount. */
  priorPaid?: number;
  currency: string;
  status: SubscriptionStatus;
  paymentMethod?: PaymentMethod | null;
  paidDateLabel?: string | null;
  notes?: string | null;
  studentUid?: string | null;
  guardianUid?: string | null;
  isDeleted?: boolean;
  deletedAt?: unknown;
}

export interface TuitionPayment {
  id: string;
  studentId: string;
  chargeId: string;
  monthKey: string;
  groupName: string;
  amount: number;
  method: PaymentMethod;
  paidDate: string;
  receiptNumber: string;
  status: 'ACTIVE' | 'CANCELLED';
  cancelReason?: string | null;
}

export interface WorkspaceSummary {
  teacherId: string;
  activeStudentsCount?: number;
  totalExpectedMonthlyFee?: number;
  currentMonthKey?: string;
  monthlyCollectedRevenue?: number;
  paidByMonth?: Record<string, number>;
  attendancePresentByDate?: Record<string, number>;
  groupsCount?: number;
  examsCount?: number;
  materialsCount?: number;
  filesCount?: number;
  storageBytes?: number;
  readsCount?: number;
  writesCount?: number;
  functionsCount?: number;
  updatedAt?: unknown;
}

export interface GroupAnnouncement {
  id: string;
  teacherId: string;
  senderUid: string;
  senderName: string;
  senderRole: 'TEACHER' | 'ASSISTANT' | 'PLATFORM_OWNER';
  groupName: string;
  gradeLevel?: string;
  title: string;
  body: string;
  recipientUids: string[];
  createdAt?: unknown;
}

export interface ExamResult {
  id: string;
  teacherId: string;
  studentId: string;
  studentName: string;
  groupName: string;
  studentUid?: string | null;
  guardianUid?: string | null;
  examTitle: string;
  score: number;
  maxScore: number;
  examDateLabel: string;
  notes?: string | null;
}

// --- aiQuestionBank add-on ---
export type QuestionType = 'mcq' | 'tf' | 'short_answer' | 'essay';
export type QuestionDifficulty = 'easy' | 'medium' | 'hard';

export interface QuestionItem {
  id: string;
  teacherId: string;
  subject: string;
  topic: string;
  group?: string | null;
  type: QuestionType;
  difficulty: QuestionDifficulty;
  prompt: string;
  options?: string[] | null;
  correctAnswer: string;
  explanation?: string | null;
  /** short_answer: extra accepted spellings/synonyms (compared after Arabic/English normalization). */
  acceptedAnswers?: string[] | null;
  /** Question picture, stored in Firebase Storage (never as an inline data URL). */
  imageUrl?: string | null;
  imagePath?: string | null;
  points: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type ShowResultsMode = 'immediate' | 'after_close' | 'hidden';
export type ExamMode = 'bank' | 'sheet';

export interface SheetFile {
  url: string;
  path: string;
  name: string;
  mime: string;
}

export interface SheetItem {
  id: string;
  number: number;
  type: 'mcq' | 'tf';
  options: string[];
  correctAnswer: string;
  points: number;
}

export interface GeneratedExam {
  id: string;
  teacherId: string;
  title: string;
  subject: string;
  group?: string | null;
  questionIds: string[];
  totalPoints: number;
  durationMinutes?: number | null;
  /** Online exam settings (student web portal). */
  published?: boolean;
  startsAt?: unknown;
  endsAt?: unknown;
  maxViolations?: number;
  antiCheatEnabled?: boolean;
  shuffleQuestions?: boolean;
  shuffleOptions?: boolean;
  showResultsMode?: ShowResultsMode;
  showCorrectAnswers?: boolean;
  /** 'sheet' = PDF / page images + bubble answer sheet (default 'bank'). */
  mode?: ExamMode;
  sheetFiles?: SheetFile[];
  sheetItems?: SheetItem[];
  createdAt?: unknown;
}

export type AttemptStatus = 'in_progress' | 'submitted';
export type AttemptSubmitReason = 'manual' | 'auto_timeout' | 'auto_violations';

export interface ExamAttempt {
  id: string;
  teacherId: string;
  examId: string;
  examTitle: string;
  studentId: string;
  studentName: string;
  groupName?: string;
  status: AttemptStatus;
  submitReason?: AttemptSubmitReason | null;
  flagged?: boolean;
  violationsCount?: number;
  violations?: { type: string; at: number; counted?: boolean }[];
  score?: number | null;
  maxScore?: number | null;
  essayMax?: number | null;
  pendingManualGrading?: boolean;
  essayScore?: number | null;
  /** Essay questions with what the student wrote, for manual grading. */
  essays?: { id: string; prompt: string; points: number; answer: string; modelAnswer: string; imageUrl: string | null }[];
  startedAt?: unknown;
  submittedAt?: unknown;
}

export type DayOfWeek = 'SAT' | 'SUN' | 'MON' | 'TUE' | 'WED' | 'THU' | 'FRI';

export interface ClassSchedule {
  id: string;
  teacherId: string;
  teacherName: string;
  groupName: string;
  dayOfWeek: DayOfWeek;
  startTime: string;
  endTime?: string | null;
  location?: string | null;
  notes?: string | null;
  recipientUids: string[];
}

export type MaterialType = 'NOTES_PDF' | 'HOMEWORK' | 'VIDEO' | 'SUMMARY' | 'EXAM_MODEL';

export interface StudyMaterial {
  id: string;
  teacherId: string;
  teacherName: string;
  groupName: string;
  materialType: MaterialType;
  title: string;
  description?: string | null;
  resourceUrl?: string | null;
  dueDateLabel?: string | null;
  recipientUids: string[];
}

export type ExpenseCategory = 'HALL_RENT' | 'PRINTING' | 'ASSISTANT_SALARY' | 'EQUIPMENT' | 'OTHER';

export interface TeacherExpense {
  id: string;
  teacherId: string;
  monthKey: string;
  category: ExpenseCategory;
  title: string;
  amount: number;
  currency: string;
  expenseDateLabel: string;
  notes?: string | null;
  isDeleted?: boolean;
  deletedAt?: unknown;
}

export interface SupportTicket {
  id: string;
  reporterUid: string;
  reporterName: string;
  reporterEmail: string;
  reporterRole: AccountMode;
  senderRole?: 'student' | 'teacher' | null;
  senderId?: string | null;
  studentUid?: string | null;
  senderName?: string | null;
  whatsappPhone?: string | null;
  phone?: string | null;
  parentPhone?: string | null;
  teacherId?: string | null;
  teacherName?: string | null;
  studentCode?: string | null;
  attachmentDataUrl?: string | null;
  attachmentName?: string | null;
  affiliatedTeacherId?: string | null;
  affiliatedTeacherName?: string | null;
  affiliatedStudentName?: string | null;
  affiliatedGroupName?: string | null;
  category: 'TECHNICAL' | 'ACCOUNT' | 'ATTENDANCE_QR' | 'SUBSCRIPTION' | 'OTHER';
  subject: string;
  description: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  ownerReply?: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type SecurityLogSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type SecurityLogPortal = 'teacher' | 'admin' | 'student_portal';

export type SecurityLogEventType =
  | 'LOGIN_FAILED'
  | 'LOGIN_RATE_LIMITED'
  | 'UNAUTHORIZED_ADMIN_ACCESS'
  | 'ROLE_PORTAL_MISMATCH'
  | 'PRIVILEGE_ESCALATION_ATTEMPT'
  | 'PERMISSION_DENIED'
  | 'PLAN_QUOTA_BLOCKED'
  | 'ASSISTANT_ACTIVATION_FAILED'
  | 'PORTAL_LOOKUP_FAILED'
  | 'SUSPICIOUS_ROUTE'
  | 'OPERATION_FAILED';

export type BroadcastAudience =
  | { type: 'all' }
  | { type: 'teachers' }
  | { type: 'assistants' }
  | { type: 'teacher'; teacherUid: string }
  | { type: 'plan'; planId: string };

export type BroadcastStatus = 'PENDING' | 'SENDING' | 'SENT' | 'NO_RECIPIENTS' | 'FAILED';

export interface BroadcastMessage {
  id: string;
  title: string;
  body: string;
  url?: string | null;
  audience: BroadcastAudience;
  audienceKeys: string[];
  audienceLabel?: string;
  status: BroadcastStatus;
  recipientsCount?: number;
  sentCount?: number;
  failedCount?: number;
  prunedTokens?: number;
  createdBy: string;
  createdAt?: unknown;
  sentAt?: unknown;
}
