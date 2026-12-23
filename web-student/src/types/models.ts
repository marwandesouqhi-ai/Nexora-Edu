export interface Student {
  id: string;
  teacherId: string;
  teacherName: string;
  subject?: string;
  fullName: string;
  normalizedFullName?: string;
  gradeLevel: string;
  groupName: string;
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
  isDeleted?: boolean;
  deletedAt?: unknown;
}

/** A charge is paid in full or not at all. */
export type SubscriptionStatus = 'PAID' | 'UNPAID';
export type PaymentMethod = 'CASH' | 'WALLET' | 'TRANSFER';

export interface Subscription {
  id: string;
  teacherId: string;
  studentId: string;
  studentName: string;
  groupName: string;
  monthKey: string;
  amount: number;
  paidAmount: number;
  currency: string;
  status: SubscriptionStatus;
  paymentMethod?: PaymentMethod;
  paidDateLabel?: string | null;
  notes?: string | null;
  studentUid?: string | null;
  guardianUid?: string | null;
  isDeleted?: boolean;
  deletedAt?: unknown;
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
