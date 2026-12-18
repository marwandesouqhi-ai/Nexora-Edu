import { useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, PORTAL } from '../lib/firebase';
import { logFirestoreFailure, logSecurityEvent } from '../lib/securityLog';
import type { AdminTeamMember, StaffAccess, UserProfile } from '../types/models';

export interface AuthPortalState {
  initializing: boolean;
  loading: boolean;
  user: User | null;
  profile: UserProfile | null;
  staffAccess: StaffAccess | null;
  isSuperAdmin: boolean;
  adminMember: AdminTeamMember | null;
  blockedReason: string | null;
  authError: string | null;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<string>;
  logout: () => Promise<void>;
}

const OWNER_ON_TEACHER_PORTAL =
  'حساب مالك المنصة لا يدخل من بوابة المعلمين.';
const NOT_OWNER_ON_ADMIN_PORTAL = 'هذه اللوحة مخصصة لمالك المنصة وفريق الإدارة المصرح له فقط.';

export function useAuthPortal(): AuthPortalState {
  const [initializing, setInitializing] = useState(true);
  const [loading, setLoading] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [staffAccess, setStaffAccess] = useState<StaffAccess | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [adminMember, setAdminMember] = useState<AdminTeamMember | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    let unsubUserDoc: (() => void) | null = null;
    let unsubStaffDoc: (() => void) | null = null;
    let unsubAdminTeamDoc: (() => void) | null = null;

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser) => {
      unsubUserDoc?.();
      unsubStaffDoc?.();
      unsubAdminTeamDoc?.();
      unsubUserDoc = null;
      unsubStaffDoc = null;
      unsubAdminTeamDoc = null;

      if (!firebaseUser) {
        setUser(null);
        setProfile(null);
        setStaffAccess(null);
        setIsSuperAdmin(false);
        setAdminMember(null);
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
          let hasOwnerRegistryDoc = false;
          if (PORTAL === 'admin') {
            try {
              const ownerSnap = await getDoc(doc(db, 'platform_owners', firebaseUser.uid));
              hasOwnerRegistryDoc = ownerSnap.exists();
            } catch {
              hasOwnerRegistryDoc = false;
            }
          }

          if (!snap.exists()) {
            if (PORTAL === 'admin' && hasOwnerRegistryDoc) {
              const fallbackOwnerProfile: UserProfile = {
                userId: firebaseUser.uid,
                displayName: firebaseUser.displayName || 'مالك المنصة',
                accountMode: 'PLATFORM_OWNER',
                webPortalAllowed: true,
              };
              setBlockedReason(null);
              setProfile(fallbackOwnerProfile);
              setStaffAccess(null);
              setIsSuperAdmin(true);
              setAdminMember(null);
              setLoading(false);
              setInitializing(false);
              return;
            }
            if (PORTAL === 'admin') {
              await logSecurityEvent({
                eventType: 'UNAUTHORIZED_ADMIN_ACCESS',
                severity: 'CRITICAL',
                portal: 'admin',
                actorEmail: firebaseUser.email ?? null,
                actorRole: 'UNKNOWN',
                targetResource: 'web-admin',
                action: 'محاولة دخول غير مصرح بها للوحة الأدمن',
                details: `حساب بدون ملف مستخدم حاول الدخول للوحة تحكم المالك (${firebaseUser.email || firebaseUser.uid})`,
              });
            }
            setProfile(null);
            setBlockedReason(
              PORTAL === 'admin'
                ? NOT_OWNER_ON_ADMIN_PORTAL
                : 'لا يوجد ملف حساب مسجّل لهذا البريد. يرجى تفعيل حسابك أولاً من تطبيق الأندرويد (معلم أو مساعد) بكود التفعيل.'
            );
            await signOut(auth);
            setLoading(false);
            setInitializing(false);
            return;
          }

          const rawData = snap.data() as UserProfile;
          const isOwner = rawData.accountMode === 'PLATFORM_OWNER' || hasOwnerRegistryDoc;
          const isAdminStaff = rawData.accountMode === 'ADMIN_STAFF';
          const data: UserProfile =
            hasOwnerRegistryDoc && rawData.accountMode !== 'PLATFORM_OWNER'
              ? { ...rawData, accountMode: 'PLATFORM_OWNER', webPortalAllowed: true }
              : rawData;

          // Keep the two web apps strictly separate by role.
          if (PORTAL === 'admin' ? !isOwner && !isAdminStaff : isOwner || isAdminStaff) {
            if (PORTAL === 'admin') {
              await logSecurityEvent({
                eventType: 'UNAUTHORIZED_ADMIN_ACCESS',
                severity: 'CRITICAL',
                portal: 'admin',
                actorEmail: firebaseUser.email ?? null,
                actorName: data.displayName,
                actorRole: data.accountMode,
                targetResource: 'web-admin',
                action: 'محاولة دخول غير مصرح بها للوحة الأدمن',
                details: `حساب غير مالك (${data.accountMode}) حاول الدخول للوحة تحكم المالك (${firebaseUser.email || firebaseUser.uid})`,
              });
            }
            setBlockedReason(
              PORTAL === 'admin' ? NOT_OWNER_ON_ADMIN_PORTAL : OWNER_ON_TEACHER_PORTAL
            );
            setProfile(null);
            setIsSuperAdmin(false);
            setAdminMember(null);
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
            setBlockedReason(
              data.accountMode === 'STUDENT'
                ? 'حسابات الطلاب تعمل من تطبيق الهاتف فقط ولا يُسمح بدخولها على بوابة الويب.'
                : 'حسابات أولياء الأمور تعمل من تطبيق الهاتف فقط ولا يُسمح بدخولها على بوابة الويب.'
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

          if (!isOwner && isAdminStaff) {
            unsubAdminTeamDoc?.();
            unsubAdminTeamDoc = onSnapshot(
              doc(db, 'admin_team', firebaseUser.uid),
              async (memberSnap) => {
                if (!memberSnap.exists() || memberSnap.data()?.active !== true) {
                  setBlockedReason('تم إيقاف حسابك أو سحب صلاحية الوصول من قِبل مالك المنصة.');
                  setProfile(null);
                  setIsSuperAdmin(false);
                  setAdminMember(null);
                  await signOut(auth);
                  setLoading(false);
                  setInitializing(false);
                  return;
                }
                setBlockedReason(null);
                setIsSuperAdmin(false);
                setAdminMember({
                  ...(memberSnap.data() as AdminTeamMember),
                  uid: memberSnap.id,
                });
                setStaffAccess(null);
                setLoading(false);
                setInitializing(false);
              },
              () => {
                setBlockedReason('تعذر التحقق من صلاحيات فريق الإدارة.');
                setProfile(null);
                setIsSuperAdmin(false);
                setAdminMember(null);
                setLoading(false);
                setInitializing(false);
              }
            );
            return;
          }

          if (data.accountMode === 'ASSISTANT') {
            setIsSuperAdmin(false);
            setAdminMember(null);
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
            setIsSuperAdmin(isOwner);
            setAdminMember(null);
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
      unsubAdminTeamDoc?.();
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
          severity: 'CRITICAL',
          portal: 'admin',
          actorEmail: email.trim(),
          targetResource: 'web-admin',
          action: 'تجاوز حد محاولات دخول لوحة الأدمن',
          details: `محاولات متكررة فاشلة على لوحة تحكم المالك (${email.trim()})`,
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
          severity: 'HIGH',
          portal: 'admin',
          actorEmail: email.trim(),
          targetResource: 'web-admin',
          action: 'محاولة دخول فاشلة للوحة الأدمن',
          details: `فشل تسجيل الدخول للوحة المالك بالبريد (${email.trim()})`,
          errorCode: code,
        });
        setAuthError('البريد الإلكتروني أو كلمة المرور غير صحيحة.');
      } else {
        void logSecurityEvent({
          eventType: 'LOGIN_FAILED',
          severity: 'HIGH',
          portal: 'admin',
          actorEmail: email.trim(),
          targetResource: 'web-admin',
          action: 'خطأ أثناء دخول لوحة الأدمن',
          details: err instanceof Error ? err.message : 'تعذر تسجيل الدخول',
          errorCode: code ?? null,
        });
        setAuthError('تعذر تسجيل الدخول. تحقق من البيانات وحاول مرة أخرى.');
      }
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
    isSuperAdmin,
    adminMember,
    blockedReason,
    authError,
    signInWithEmail,
    resetPassword,
    logout,
  };
}
