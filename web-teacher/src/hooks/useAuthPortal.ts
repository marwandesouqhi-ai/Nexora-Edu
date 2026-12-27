import { signOutHere } from '../lib/deviceSession';
import { useEffect, useRef, useState } from 'react';
import { normalizeEgyptPhone } from '../lib/marketplaceApi';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, PORTAL } from '../lib/firebase';
import { STARTER_FEATURES } from '../lib/firestoreApi';
import { logFirestoreFailure, logSecurityEvent } from '../lib/securityLog';
import { generateCode } from '../lib/utils';
import type { StaffAccess, UserProfile } from '../types/models';
import { teacherOrigin } from '../lib/hosts';
import { refreshVerifiedState } from '../lib/emailVerificationApi';
import { requestVerificationEmail } from '../lib/authEmail';
import { authErrorMessage } from '../lib/authErrors';
import { googleErrorMessage, linkWaitingGoogle, signInWithGoogle } from '../lib/googleSignIn';
import { claimReferralCode } from '../lib/referralsApi';

export interface TeacherSignupInput {
  fullName: string;
  subject: string;
  educationalStage: string;
  phone: string;
  email: string;
  password: string;
  /** Invite code captured from the sign-up link; claimed once the account is complete. */
  referralCode?: string | null;
}

/** What the sign-up form saves (in /pending_teacher_signups/{uid}) while the teacher confirms the email address. */
interface ParkedTeacherSignup {
  displayName: string;
  email?: string;
  subject: string;
  educationalStage?: string;
  phone?: string;
  referralCode?: string;
}

/** The "check your inbox" screen shown until the teacher's email address is confirmed. */
export interface VerifyGateState {
  email: string;
  /** True when the message was sent a moment ago (a new sign-up), false when the teacher came back later. */
  justSent: boolean;
}

/** A new Google account: the workspace needs a few details Google does not have. */
export interface GoogleSetupState {
  name: string;
  email: string;
}
export type GoogleSetupInput = Pick<TeacherSignupInput, 'fullName' | 'subject' | 'educationalStage' | 'phone' | 'referralCode'>;

type ResumeOutcome = 'none' | 'gate' | 'finished';

export interface AuthPortalState {
  initializing: boolean;
  loading: boolean;
  user: User | null;
  profile: UserProfile | null;
  staffAccess: StaffAccess | null;
  blockedReason: string | null;
  authError: string | null;
  verifyGate: VerifyGateState | null;
  googleSetup: GoogleSetupState | null;
  signInGoogle: () => Promise<void>;
  /** Creates the workspace of a new Google account. */
  finishGoogleSetup: (input: GoogleSetupInput) => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerTeacher: (input: TeacherSignupInput) => Promise<void>;
  /** Re-checks the address; once confirmed the account is completed. Resolves true when the gate can close. */
  checkVerification: (manual?: boolean) => Promise<boolean>;
  /** Signs out of an unconfirmed sign-up, keeping the account so it can be resumed. */
  cancelVerification: () => Promise<void>;
  logout: () => Promise<void>;
}

const OWNER_ON_TEACHER_PORTAL =
  'حساب مالك المنصة لا يدخل من بوابة المدرسين.';
const NOT_OWNER_ON_ADMIN_PORTAL = 'هذه اللوحة مخصصة لمالك المنصة فقط.';
const INCOMPLETE_ACCOUNT_MESSAGE =
  'حسابك غير مكتمل. اختر تبويب "إنشاء حساب جديد" وأدخل نفس البريد وكلمة المرور لاستكمال إنشاء مساحة العمل.';

function describeSetupError(err: unknown): string {
  const code = (err as { code?: string })?.code;
  if (code === 'permission-denied') {
    return 'تعذر إنشاء مساحة العمل (رفض الصلاحية). تأكد من تفعيل بريدك الإلكتروني ثم أعد المحاولة، أو تواصل مع الدعم.';
  }
  if (code === 'unavailable' || code === 'auth/network-request-failed') {
    return 'تعذر الاتصال بالخادم. تأكد من الإنترنت وحاول مرة أخرى.';
  }
  return `تعذر استكمال إنشاء الحساب. حاول مرة أخرى.${code ? ` (${code})` : ''}`;
}

/**
 * Writes /users + /teacher_workspaces for a teacher whose email address is confirmed, drops the parked form,
 * then claims the invite code. The Firestore rules refuse this batch for an unconfirmed address.
 */
async function finishTeacherSetup(fbUser: User, parked: ParkedTeacherSignup): Promise<void> {
  const uid = fbUser.uid;
  const displayName = parked.displayName.trim();
  const subject = parked.subject.trim();
  const educationalStage = (parked.educationalStage ?? '').trim();
  const phone = normalizeEgyptPhone(parked.phone) || (parked.phone ?? '').trim();
  const normalizedEmail = (fbUser.email || parked.email || '').trim().toLowerCase();
  await updateProfile(fbUser, { displayName }).catch(() => undefined);

  // No plans: a free, unlimited workspace with every feature that never expires.
  // The platform earns a commission per enrolled student instead.
  const workspaceCode = generateCode('TCH');
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid), {
    userId: uid,
    displayName,
    email: normalizedEmail,
    accountMode: 'TEACHER',
    webPortalAllowed: true,
    subject,
    educationalStage,
    phone,
    workspaceCode,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'teacher_workspaces', workspaceCode), {
    createdByUid: uid,
    ownerUid: uid,
    teacherName: displayName,
    subject,
    educationalStage,
    teacherPhone: phone,
    workspaceCode,
    status: 'ACTIVE',
    planId: 'free',
    planName: 'مجاني',
    planMaxStudents: null,
    planMaxAssistants: null,
    planFeatures: STARTER_FEATURES,
    subscriptionStatus: 'active',
    studentsCount: 0,
    assistantsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.delete(doc(db, 'pending_teacher_signups', uid));
  await batch.commit();

  if (parked.referralCode) {
    claimReferralCode(parked.referralCode).catch(() => {
      /* best effort: an invite code must never block a new account */
    });
  }
}

export function useAuthPortal(): AuthPortalState {
  const [initializing, setInitializing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [staffAccess, setStaffAccess] = useState<StaffAccess | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [verifyGate, setVerifyGate] = useState<VerifyGateState | null>(null);
  const [googleSetup, setGoogleSetup] = useState<GoogleSetupState | null>(null);
  // While self-signup is writing /users + /teacher_workspaces the profile doc legitimately does not exist yet.
  const registeringRef = useRef(false);
  // After a failed attempt to finish the account the background re-checks stop, so a persistent failure cannot loop.
  const finishFailedRef = useRef(false);
  // Set while "change email" removes the unconfirmed sign-up, so a background check cannot mistake that for a broken account.
  const cancellingRef = useRef(false);

  /**
   * A teacher who signed up but has not finished (email not confirmed yet, or setup interrupted) picks up here:
   * 'gate' = waiting for the address to be confirmed, 'finished' = the workspace was created, 'none' = nothing parked.
   */
  const resumeParkedSignup = async (fbUser: User, justSent = false): Promise<ResumeOutcome> => {
    let parked: ParkedTeacherSignup | null = null;
    try {
      const snap = await getDoc(doc(db, 'pending_teacher_signups', fbUser.uid));
      parked = snap.exists() ? (snap.data() as ParkedTeacherSignup) : null;
    } catch {
      return 'none';
    }
    if (!parked) return 'none';

    const email = parked.email || fbUser.email || '';
    const verified = await refreshVerifiedState(fbUser).catch(() => false);
    if (cancellingRef.current) return 'none';
    if (!verified) {
      setVerifyGate((prev) => prev ?? { email, justSent });
      setLoading(false);
      return 'gate';
    }

    setVerifyGate(null);
    setLoading(true);
    try {
      await finishTeacherSetup(fbUser, parked);
      finishFailedRef.current = false;
      return 'finished';
    } catch (err) {
      finishFailedRef.current = true;
      setAuthError(describeSetupError(err));
      setVerifyGate({ email, justSent: false });
      setLoading(false);
      return 'gate';
    }
  };

  useEffect(() => {
    let unsubUserDoc: (() => void) | null = null;
    let unsubStaffDoc: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      unsubUserDoc?.();
      unsubStaffDoc?.();
      unsubUserDoc = null;
      unsubStaffDoc = null;

      if (!firebaseUser) {
        setGoogleSetup(null);
        setUser(null);
        setProfile(null);
        setStaffAccess(null);
        setLoading(false);
        setInitializing(false);
        return;
      }

      setUser(firebaseUser);
      setLoading(true);

      // Single-doc real-time listener on /users/{uid} (allowed by spec)
      unsubUserDoc = onSnapshot(
        doc(db, 'users', firebaseUser.uid),
        async (snap) => {
          if (!snap.exists()) {
            if (registeringRef.current || cancellingRef.current) return;

            if (PORTAL !== 'admin') {
              // A teacher who signed up but has not confirmed the email (or whose setup was interrupted) continues here.
              registeringRef.current = true;
              let outcome: ResumeOutcome = 'none';
              try {
                outcome = await resumeParkedSignup(firebaseUser);
              } finally {
                registeringRef.current = false;
              }
              if (outcome !== 'none') {
                setInitializing(false);
                return;
              }
              // signed up with Google: confirmed already, so no email. Only the details of the workspace are missing.
              if (firebaseUser.emailVerified && firebaseUser.providerData.some((p) => p.providerId === 'google.com')) {
                setProfile(null);
                setGoogleSetup({ name: firebaseUser.displayName ?? '', email: firebaseUser.email ?? '' });
                setLoading(false);
                setInitializing(false);
                return;
              }
            }

            setProfile(null);
            setBlockedReason(PORTAL === 'admin' ? NOT_OWNER_ON_ADMIN_PORTAL : INCOMPLETE_ACCOUNT_MESSAGE);
            await signOut(auth);
            setLoading(false);
            setInitializing(false);
            return;
          }

          const data = snap.data() as UserProfile;

          // Keep the two web apps strictly separate by role.
          const isOwner = data.accountMode === 'PLATFORM_OWNER' || data.accountMode === 'ADMIN_STAFF';
          if (PORTAL === 'admin' ? !isOwner : isOwner) {
            await logSecurityEvent({
              eventType: 'ROLE_PORTAL_MISMATCH',
              severity: 'MEDIUM',
              actorEmail: firebaseUser.email ?? null,
              actorName: data.displayName,
              actorRole: data.accountMode,
              targetResource: PORTAL === 'admin' ? 'web-admin' : 'web-teacher',
              action: 'محاولة دخول مالك المنصة لبوابة المدرسين',
              details: `تم حظر دخول الحساب (${firebaseUser.email || firebaseUser.uid}) لأن دوره ${data.accountMode} غير مخصص لهذه البوابة`,
            });
            setBlockedReason(PORTAL === 'admin' ? NOT_OWNER_ON_ADMIN_PORTAL : OWNER_ON_TEACHER_PORTAL);
            setProfile(null);
            await signOut(auth);
            setLoading(false);
            setInitializing(false);
            return;
          }
          const isBlockedRole =
            data.accountMode === 'STUDENT' ||
            data.accountMode === 'GUARDIAN' ||
            data.webPortalAllowed === false;

          if (isBlockedRole) {
            await logSecurityEvent({
              eventType: 'ROLE_PORTAL_MISMATCH',
              severity: 'HIGH',
              actorEmail: firebaseUser.email ?? null,
              actorName: data.displayName,
              actorRole: data.accountMode,
              targetResource: 'web-teacher',
              action: 'محاولة دخول حساب غير مصرح لبوابة المدرسين',
              details: `تم منع دخول حساب (${data.accountMode}) إلى بوابة المدرس (${firebaseUser.email || firebaseUser.uid})`,
            });
            setBlockedReason(
              data.accountMode === 'STUDENT'
                ? 'حسابات الطلاب تدخل من بوابة الطالب (/portal) بكود الطالب ورقم الهاتف، وليس من هنا.'
                : 'حسابات أولياء الأمور تدخل من بوابة الطالب (/portal) بكود الطالب ورقم الهاتف، وليس من هنا.'
            );
            setProfile(null);
            await signOut(auth);
            setLoading(false);
            setInitializing(false);
            return;
          }

          setBlockedReason(null);
          setVerifyGate(null);
          setGoogleSetup(null);
          setProfile(data);

          // Record web portal session verification in /web_portal_sessions/{uid}
          setDoc(
            doc(db, 'web_portal_sessions', firebaseUser.uid),
            {
              uid: firebaseUser.uid,
              email: firebaseUser.email || '',
              accountMode: data.accountMode,
              lastVerifiedAt: serverTimestamp(),
            },
            { merge: true }
          ).catch(() => {});

          if (data.accountMode === 'ASSISTANT') {
            unsubStaffDoc?.();
            unsubStaffDoc = onSnapshot(
              doc(db, 'staff_access', firebaseUser.uid),
              (staffSnap) => {
                if (staffSnap.exists()) {
                  setStaffAccess({
                    ...(staffSnap.data() as StaffAccess),
                    assistantUid: staffSnap.id,
                  });
                } else {
                  setStaffAccess(null);
                }
                setLoading(false);
                setInitializing(false);
              },
              () => {
                setStaffAccess(null);
                setLoading(false);
                setInitializing(false);
              }
            );
          } else {
            setStaffAccess(null);
            setLoading(false);
            setInitializing(false);
          }
        },
        (err) => {
          logFirestoreFailure(err, { action: 'قراءة ملف المستخدم', targetResource: 'users' });
          setAuthError('تعذر تحميل بيانات الحساب. حاول مرة أخرى لاحقاً.');
          // sign out so the next "login" click re-triggers onAuthStateChanged instead of staying silently signed in
          void signOut(auth);
          setLoading(false);
          setInitializing(false);
        }
      );
    });

    return () => {
      unsubAuth();
      unsubUserDoc?.();
      unsubStaffDoc?.();
    };
  }, []);

  const signInWithEmail = async (email: string, password: string) => {
    setAuthError(null);
    setBlockedReason(null);
    setLoading(true);
    try {
      await linkWaitingGoogle((await signInWithEmailAndPassword(auth, email.trim(), password)).user);
    } catch (err) {
      setLoading(false);
      const code = (err as { code?: string })?.code;
      if (code === 'auth/too-many-requests') {
        void logSecurityEvent({
          eventType: 'LOGIN_RATE_LIMITED',
          severity: 'HIGH',
          actorEmail: email.trim(),
          targetResource: 'auth',
          action: 'تجاوز حد محاولات تسجيل الدخول',
          details: `تم حظر تسجيل الدخول مؤقتاً لكثرة المحاولات الفاشلة (${email.trim()})`,
          errorCode: code,
        });
        setAuthError(authErrorMessage(err));
      } else if (
        code === 'auth/invalid-credential' ||
        code === 'auth/wrong-password' ||
        code === 'auth/user-not-found' ||
        code === 'auth/invalid-email'
      ) {
        void logSecurityEvent({
          eventType: 'LOGIN_FAILED',
          severity: 'MEDIUM',
          actorEmail: email.trim(),
          targetResource: 'auth',
          action: 'محاولة تسجيل دخول فاشلة',
          details: `فشل تسجيل الدخول بالبريد (${email.trim()})`,
          errorCode: code,
        });
        setAuthError(authErrorMessage(err));
      } else {
        void logSecurityEvent({
          eventType: 'LOGIN_FAILED',
          severity: 'MEDIUM',
          actorEmail: email.trim(),
          targetResource: 'auth',
          action: 'خطأ أثناء تسجيل الدخول',
          details: err instanceof Error ? err.message : 'تعذر تسجيل الدخول',
          errorCode: code ?? null,
        });
        setAuthError(authErrorMessage(err, 'تعذر تسجيل الدخول. راجع البيانات وجرّب تاني.'));
      }
    }
  };

  /**
   * Public Teacher Self-Signup: creates the Auth user and emails a verification link. The profile (/users/{uid}) and the
   * free workspace (/teacher_workspaces/{code}) are created once the address is confirmed (see finishTeacherSetup).
   */
  const registerTeacher = async (input: TeacherSignupInput) => {
    setAuthError(null);
    setBlockedReason(null);
    setLoading(true);
    registeringRef.current = true;
    try {
      let cred;
      try {
        cred = await createUserWithEmailAndPassword(auth, input.email.trim(), input.password);
      } catch (e) {
        if ((e as { code?: string })?.code !== 'auth/email-already-in-use') throw e;
        // Orphan account (Auth user exists but setup never finished): resume with the same password.
        cred = await signInWithEmailAndPassword(auth, input.email.trim(), input.password);
        const existing = await getDoc(doc(db, 'users', cred.user.uid));
        if (existing.exists()) {
          registeringRef.current = false;
          setLoading(false);
          return; // already a complete account: the auth listener signs the user in
        }
      }
      const fbUser = cred.user;
      const displayName = input.fullName.trim();
      const normalizedEmail = input.email.trim().toLowerCase();
      await updateProfile(fbUser, { displayName }).catch(() => undefined);

      // The form is parked until the address is confirmed: the Firestore rules only let a teacher with a confirmed
      // email create the profile and the workspace, so nobody can open a workspace on an address they do not own.
      const parked: ParkedTeacherSignup = {
        displayName,
        email: normalizedEmail,
        subject: input.subject.trim(),
        educationalStage: input.educationalStage.trim(),
        phone: input.phone.trim(),
        ...(input.referralCode ? { referralCode: input.referralCode } : {}),
      };
      await setDoc(doc(db, 'pending_teacher_signups', fbUser.uid), {
        userId: fbUser.uid,
        ...parked,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // An account that was confirmed on an earlier attempt goes straight through.
      const alreadyConfirmed = await refreshVerifiedState(fbUser).catch(() => false);
      if (alreadyConfirmed) {
        await finishTeacherSetup(fbUser, parked);
        return;
      }

      const sent = await requestVerificationEmail('teacher');
      if (!sent.ok) setAuthError(sent.message);
      setVerifyGate({ email: normalizedEmail, justSent: sent.ok });
      setLoading(false);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'permission-denied') {
        await logSecurityEvent({
          eventType: 'PRIVILEGE_ESCALATION_ATTEMPT',
          severity: 'CRITICAL',
          actorEmail: input.email.trim(),
          actorName: input.fullName.trim(),
          targetResource: 'teacher_workspaces',
          action: 'رفض صلاحية أثناء إنشاء حساب مدرس',
          details: `محاولة إنشاء مساحة عمل مدرس مرفوضة من قواعد الحماية (${input.email.trim()})`,
          errorCode: 'permission-denied',
        });
      } else if (
        code !== 'auth/email-already-in-use' &&
        code !== 'auth/invalid-credential' &&
        code !== 'auth/wrong-password'
      ) {
        await logSecurityEvent({
          eventType: 'OPERATION_FAILED',
          severity: 'MEDIUM',
          actorEmail: input.email.trim(),
          targetResource: 'teacher_workspaces',
          action: 'فشل إنشاء حساب مدرس جديد',
          details: err instanceof Error ? err.message : 'تعذر إنشاء الحساب',
          errorCode: code ?? null,
        });
      }
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setAuthError('هذا البريد مسجّل بالفعل بكلمة مرور مختلفة. سجّل الدخول أو دوس «نسيت الباسورد».');
      } else if (code === 'unavailable') {
        setAuthError('تعذر الاتصال بالخادم. تأكد من الإنترنت وحاول مرة أخرى.');
      } else if (code === 'permission-denied') {
        setAuthError('تعذر إنشاء مساحة العمل (رفض الصلاحية). تواصل مع الدعم.');
      } else if (!code && err instanceof Error && /[\u0600-\u06FF]/.test(err.message)) {
        // Deliberate, user-facing Arabic errors thrown above (e.g. the Starter plan is unavailable).
        setAuthError(err.message);
      } else {
        setAuthError(authErrorMessage(err, `تعذر إنشاء الحساب. راجع البيانات وجرّب تاني.${code ? ` (${code})` : ''}`));
      }
      if (auth.currentUser) await signOut(auth).catch(() => undefined);
      setLoading(false);
    } finally {
      registeringRef.current = false;
    }
  };

  /** Google sends no email: the address is confirmed already. The listener above opens the workspace or asks for the missing details. */
  const signInGoogle = async () => {
    setAuthError(null);
    setBlockedReason(null);
    setLoading(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(googleErrorMessage(err));
      setLoading(false);
    }
  };

  const finishGoogleSetup = async (input: GoogleSetupInput) => {
    const fbUser = auth.currentUser;
    if (!fbUser) return;
    setAuthError(null);
    setLoading(true);
    registeringRef.current = true;
    try {
      await finishTeacherSetup(fbUser, {
        displayName: input.fullName,
        subject: input.subject,
        educationalStage: input.educationalStage,
        phone: input.phone,
        ...(input.referralCode ? { referralCode: input.referralCode } : {}),
      });
      setGoogleSetup(null);
    } catch (err) {
      setAuthError(describeSetupError(err));
      setLoading(false);
    } finally {
      registeringRef.current = false;
    }
  };

  /**
   * Called by the "check your inbox" screen: on the button (manual) and quietly in the background.
   * Resolves true once the account is complete (or already was), false while the address is still unconfirmed.
   */
  const checkVerification = async (manual = true): Promise<boolean> => {
    const fbUser = auth.currentUser;
    if (!fbUser || registeringRef.current || cancellingRef.current) return false;
    if (!manual && finishFailedRef.current) return false;
    if (manual) {
      finishFailedRef.current = false;
      setAuthError(null);
    }

    registeringRef.current = true;
    try {
      const outcome = await resumeParkedSignup(fbUser);
      if (cancellingRef.current) return false;
      if (outcome !== 'none') return outcome === 'finished';

      // The parked form is gone: either the account was completed from another tab (the listener shows it) or it must be redone.
      const done = await getDoc(doc(db, 'users', fbUser.uid)).catch(() => null);
      if (done?.exists()) return true;
      if (cancellingRef.current) return false;
      setVerifyGate(null);
      setBlockedReason(INCOMPLETE_ACCOUNT_MESSAGE);
      await signOut(auth).catch(() => undefined);
      setLoading(false);
      return true;
    } finally {
      registeringRef.current = false;
    }
  };

  /**
   * "Back": leaves the check-your-inbox screen. The unconfirmed account is kept, so signing in later with the same
   * password returns here (deleting it made that sign-in fail as "wrong email or password").
   */
  const cancelVerification = async (): Promise<void> => {
    cancellingRef.current = true;
    registeringRef.current = true;
    try {
      setVerifyGate(null);
      setGoogleSetup(null);
      setAuthError(null);
      setBlockedReason(null);
      finishFailedRef.current = false;
      await signOut(auth).catch(() => undefined);
    } finally {
      cancellingRef.current = false;
      registeringRef.current = false;
      setLoading(false);
    }
  };

  const logout = async () => {
    await signOutHere();
  };

  return {
    initializing,
    loading,
    user,
    profile,
    staffAccess,
    blockedReason,
    authError,
    verifyGate,
    googleSetup,
    signInGoogle,
    finishGoogleSetup,
    signInWithEmail,
    registerTeacher,
    checkVerification,
    cancelVerification,
    logout,
  };
}
