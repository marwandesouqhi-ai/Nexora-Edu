import { useEffect, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  deleteUser,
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
  getDocFromServer,
  Timestamp,
} from 'firebase/firestore';
import { auth, db, PORTAL } from '../lib/firebase';
import { STARTER_FEATURES } from '../lib/firestoreApi';
import { sendTeacherWelcomeEmail } from '../services/emailService';
import { logFirestoreFailure, logSecurityEvent } from '../lib/securityLog';
import { generateCode } from '../lib/utils';
import type { StaffAccess, UserProfile } from '../types/models';

export interface TeacherSignupInput {
  fullName: string;
  subject: string;
  educationalStage: string;
  phone: string;
  email: string;
  password: string;
}

export interface AuthPortalState {
  initializing: boolean;
  loading: boolean;
  user: User | null;
  profile: UserProfile | null;
  staffAccess: StaffAccess | null;
  blockedReason: string | null;
  authError: string | null;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerTeacher: (input: TeacherSignupInput) => Promise<void>;
  resetPassword: (email: string) => Promise<string>;
  logout: () => Promise<void>;
}

const OWNER_ON_TEACHER_PORTAL =
  'حساب مالك المنصة لا يدخل من بوابة المعلمين.';
const NOT_OWNER_ON_ADMIN_PORTAL = 'هذه اللوحة مخصصة لمالك المنصة فقط.';

export function useAuthPortal(): AuthPortalState {
  const [initializing, setInitializing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [staffAccess, setStaffAccess] = useState<StaffAccess | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  // While self-signup is writing /users + /teacher_workspaces the profile doc legitimately does not exist yet.
  const registeringRef = useRef(false);

  useEffect(() => {
    let unsubUserDoc: (() => void) | null = null;
    let unsubStaffDoc: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      unsubUserDoc?.();
      unsubStaffDoc?.();
      unsubUserDoc = null;
      unsubStaffDoc = null;

      if (!firebaseUser) {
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
            if (registeringRef.current) return;
            setProfile(null);
            setBlockedReason(
              PORTAL === 'admin'
                ? NOT_OWNER_ON_ADMIN_PORTAL
                : 'حسابك غير مكتمل. اختر تبويب "إنشاء حساب جديد" وأدخل نفس البريد وكلمة المرور لاستكمال إنشاء مساحة العمل.'
            );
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
              action: 'محاولة دخول مالك المنصة لبوابة المعلمين',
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
              action: 'محاولة دخول حساب غير مصرح لبوابة المعلمين',
              details: `تم منع دخول حساب (${data.accountMode}) إلى بوابة المعلم (${firebaseUser.email || firebaseUser.uid})`,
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
      await signInWithEmailAndPassword(auth, email.trim(), password);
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
        setAuthError('محاولات كثيرة فاشلة. حاول مرة أخرى لاحقاً.');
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
        setAuthError('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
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
        setAuthError('تعذر تسجيل الدخول. تحقق من البيانات وحاول مرة أخرى.');
      }
    }
  };

  /** Public Teacher Self-Signup: creates Auth user, /users/{uid}, and Free Starter /teacher_workspaces/{code}. */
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
      const uid = cred.user.uid;
      const displayName = input.fullName.trim();
      await updateProfile(cred.user, { displayName }).catch(() => undefined);

      // Trial limits and length come from the admin-managed Starter plan; firestore.rules verify them.
      let plan;
      try {
        plan = (await getDocFromServer(doc(db, 'platform_plans', 'starter'))).data();
      } catch {
        plan = undefined;
      }
      if (!plan) {
        throw new Error('تعذر تحميل باقة التجربة المجانية. حاول مرة أخرى أو تواصل مع الدعم.');
      }
      const starterName = (plan.name as string) || 'Starter (مجانية)';
      const maxStudents = plan.maxStudents as number | null;
      const maxAssistants = plan.maxAssistants as number | null;
      // firestore.rules require every self-signup feature to be off, so never read them from the plan doc.
      const features = STARTER_FEATURES;
      // Date the trial from the server-issued token, not from the device clock.
      const { issuedAtTime } = await cred.user.getIdTokenResult(true);
      const planExpiresAt = Timestamp.fromMillis(Date.parse(issuedAtTime) + plan.durationDays * 86_400_000);

      const workspaceCode = generateCode('TCH');
      const batch = writeBatch(db);
      const normalizedEmail = input.email.trim().toLowerCase();
      batch.set(doc(db, 'users', uid), {
        userId: uid,
        displayName,
        email: normalizedEmail,
        accountMode: 'TEACHER',
        webPortalAllowed: true,
        subject: input.subject.trim(),
        educationalStage: input.educationalStage.trim(),
        phone: input.phone.trim(),
        workspaceCode,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'teacher_workspaces', workspaceCode), {
        createdByUid: uid,
        ownerUid: uid,
        teacherName: displayName,
        subject: input.subject.trim(),
        educationalStage: input.educationalStage.trim(),
        teacherPhone: input.phone.trim(),
        workspaceCode,
        status: 'ACTIVE',
        planId: 'starter',
        planName: starterName,
        planMaxStudents: maxStudents,
        planMaxAssistants: maxAssistants,
        planExpiresAt,
        planFeatures: features,
        subscriptionStatus: 'active_free',
        studentsCount: 0,
        assistantsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      void sendTeacherWelcomeEmail(normalizedEmail, {
        teacherName: displayName,
        planName: starterName,
        maxStudents: maxStudents === null ? 'غير محدود' : String(maxStudents),
        portalUrl: typeof window !== 'undefined' ? window.location.origin : 'https://nexora-edu-app.web.app',
      }).catch(() => undefined);

      try {
        localStorage.setItem('nexora_new_teacher_welcome', '1');
      } catch {
        /* ignore */
      }
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'permission-denied') {
        await logSecurityEvent({
          eventType: 'PRIVILEGE_ESCALATION_ATTEMPT',
          severity: 'CRITICAL',
          actorEmail: input.email.trim(),
          actorName: input.fullName.trim(),
          targetResource: 'teacher_workspaces',
          action: 'رفض صلاحية أثناء إنشاء حساب معلم',
          details: `محاولة إنشاء مساحة عمل معلم مرفوضة من قواعد الحماية (${input.email.trim()})`,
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
          action: 'فشل إنشاء حساب معلم جديد',
          details: err instanceof Error ? err.message : 'تعذر إنشاء الحساب',
          errorCode: code ?? null,
        });
      }
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setAuthError('هذا البريد مسجّل بالفعل بكلمة مرور مختلفة. سجّل الدخول أو استخدم "نسيت كلمة المرور".');
      } else if (code === 'auth/email-already-in-use') {
        setAuthError('هذا البريد الإلكتروني مسجّل بالفعل. قم بتسجيل الدخول.');
      } else if (code === 'auth/weak-password') {
        setAuthError('كلمة المرور ضعيفة، يجب أن تكون 6 أحرف على الأقل.');
      } else if (code === 'auth/invalid-email') {
        setAuthError('يرجى إدخال بريد إلكتروني صحيح.');
      } else {
        setAuthError('تعذر إنشاء الحساب. تحقق من البيانات وحاول مرة أخرى.');
      }
      if (auth.currentUser) await signOut(auth).catch(() => undefined);
      setLoading(false);
    } finally {
      registeringRef.current = false;
    }
  };

  /** Sends a Firebase password-reset email (also lets an account without a password set one). */
  const resetPassword = async (email: string): Promise<string> => {
    try {
      await sendPasswordResetEmail(auth, email.trim());
      return 'تم إرسال رابط تعيين كلمة المرور إلى بريدك الإلكتروني.';
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/user-not-found') return 'تم إرسال رابط تعيين كلمة المرور إلى بريدك الإلكتروني.';
      if (code === 'auth/invalid-email') return 'اكتب بريداً إلكترونياً صحيحاً أولاً.';
      if (code === 'auth/too-many-requests') return 'محاولات كثيرة. حاول لاحقاً.';
      return 'تم إرسال رابط تعيين كلمة المرور إلى بريدك الإلكتروني.';
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  return {
    initializing,
    loading,
    user,
    profile,
    staffAccess,
    blockedReason,
    authError,
    signInWithEmail,
    registerTeacher,
    resetPassword,
    logout,
  };
}
