const { test, describe, before, after } = require("node:test");
const fs = require("node:fs");
const {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} = require("@firebase/rules-unit-testing");

const PROJECT_ID = "gen-lang-client-0125290990";
const DATABASE_ID = "ai-studio-android-0f4a4d9e-9e81-4fe3-aa3f-f5b62e722633";
const OWNER_EMAIL = "marwandesouqhi@gmail.com";
const past = () => new Date(Date.now() - 2000);

let testEnv;

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync("firestore.rules", "utf8"),
      host: "127.0.0.1",
      port: 8085,
    },
  });
});

after(async () => {
  if (testEnv) await testEnv.cleanup();
});

function dbFor(uid, claims = {}) {
  return testEnv.authenticatedContext(uid, claims).firestore(DATABASE_ID);
}

// firestore.rules gate most writes on the teacher's /users doc + owned /teacher_workspaces doc (plan, counters).
const wsCode = (uid) => `TCH-${uid}`;
async function seedTeacher(uid, ws = {}) {
  const t = past();
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const adminDb = ctx.firestore(DATABASE_ID);
    await adminDb.collection("users").doc(uid).set({
      userId: uid, displayName: uid, accountMode: "TEACHER", webPortalAllowed: true,
      workspaceCode: wsCode(uid), createdAt: t, updatedAt: t,
    });
    await adminDb.collection("teacher_workspaces").doc(wsCode(uid)).set({
      createdByUid: uid, ownerUid: uid, teacherName: uid, subject: "رياضيات", workspaceCode: wsCode(uid),
      status: "ACTIVE", planId: "pro", planName: "Pro", planMaxStudents: null, planMaxAssistants: null,
      subscriptionStatus: "active",
      planFeatures: { whatsappAlerts: true, qrAttendance: true, nfcAttendance: true, examsModule: true, financialReports: true, multiTeacher: true },
      studentsCount: 0, assistantsCount: 0, createdAt: t, updatedAt: t, ...ws,
    });
  });
}
async function seedOwner(uid) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore(DATABASE_ID).collection("platform_owners").doc(uid).set({ uid });
  });
}
/** Adds the workspace counter bump that every counted create (student / assistant code) must carry in the same batch. */
function bumpCounter(batch, db, uid, field, next, eventId) {
  batch.update(db.collection("teacher_workspaces").doc(wsCode(uid)), { [field]: next, lastCounterEventId: eventId, updatedAt: past() });
}

describe("Fasly Zero-Trust Multi-Tenant, RBAC Assistants, Web Gate & Support Rules", () => {
  test("Web Portal Gate strictly blocks STUDENT & GUARDIAN UIDs while allowing TEACHER, ASSISTANT & OWNER", async () => {
    await testEnv.clearFirestore();
    const now = past();

    const studentDb = dbFor("student_1");
    // Student CANNOT forge webPortalAllowed = true
    await assertFails(
      studentDb.collection("users").doc("student_1").set({
        userId: "student_1",
        displayName: "أحمد طالب",
        accountMode: "STUDENT",
        webPortalAllowed: true,
        createdAt: now,
        updatedAt: now,
      })
    );
    // Student CAN create profile with webPortalAllowed = false
    await assertSucceeds(
      studentDb.collection("users").doc("student_1").set({
        userId: "student_1",
        displayName: "أحمد طالب",
        accountMode: "STUDENT",
        webPortalAllowed: false,
        createdAt: now,
        updatedAt: now,
      })
    );
    // Student UID is strictly DENIED from opening a web_portal_sessions doc
    await assertFails(
      studentDb.collection("web_portal_sessions").doc("student_1").set({
        uid: "student_1",
        openedAt: now,
      })
    );

    const guardianDb = dbFor("guardian_1");
    await assertSucceeds(
      guardianDb.collection("users").doc("guardian_1").set({
        userId: "guardian_1",
        displayName: "ولي أمر أحمد",
        accountMode: "GUARDIAN",
        webPortalAllowed: false,
        createdAt: now,
        updatedAt: now,
      })
    );
    await assertFails(
      guardianDb.collection("web_portal_sessions").doc("guardian_1").set({
        uid: "guardian_1",
        openedAt: now,
      })
    );

    // Teacher UID IS allowed on Web Portal
    const teacherDb = dbFor("teacher_1");
    await assertSucceeds(
      teacherDb.collection("users").doc("teacher_1").set({
        userId: "teacher_1",
        displayName: "أ. محمد",
        accountMode: "TEACHER",
        webPortalAllowed: true,
        createdAt: now,
        updatedAt: now,
      })
    );
    await assertSucceeds(
      teacherDb.collection("web_portal_sessions").doc("teacher_1").set({
        uid: "teacher_1",
        openedAt: now,
      })
    );
  });

  test("Assistant RBAC: atomic claim enforces teacher-defined permissions; QR scanner assistant cannot add students", async () => {
    await testEnv.clearFirestore();
    await seedTeacher("teacher_1");
    await seedTeacher("teacher_2");
    const now = past();

    const teacher1 = dbFor("teacher_1");
    const teacher2 = dbFor("teacher_2");
    const assistant1 = dbFor("assistant_1");

    // Teacher 1 creates an assistant invite with ONLY canScanQr = true
    const inviteBatch = teacher1.batch();
    bumpCounter(inviteBatch, teacher1, "teacher_1", "assistantsCount", 1, "AST-QR01");
    inviteBatch.set(teacher1.collection("assistant_codes").doc("AST-QR01"), {
        teacherId: "teacher_1",
        teacherName: "أ. كريم",
        assistantName: "مساعد الحضور",
        assistantCode: "AST-QR01",
        canScanQr: true,
        canManageStudents: false,
        canManageSubscriptions: false,
        canSendGroupMessages: false,
        createdAt: now,
        updatedAt: now,
      });
    await assertSucceeds(inviteBatch.commit());

    // Assistant tries privilege escalation (setting canManageStudents = true) -> DENIED
    const escalateBatch = assistant1.batch();
    escalateBatch.update(assistant1.collection("assistant_codes").doc("AST-QR01"), {
      claimedByUid: "assistant_1",
      updatedAt: now,
    });
    escalateBatch.set(assistant1.collection("staff_access").doc("assistant_1"), {
      assistantUid: "assistant_1",
      teacherId: "teacher_1",
      teacherName: "أ. كريم",
      assistantName: "مساعد الحضور",
      assistantCode: "AST-QR01",
      active: true,
      canScanQr: true,
      canManageStudents: true, // Forged!
      canManageSubscriptions: false,
      canSendGroupMessages: false,
      createdAt: now,
      updatedAt: now,
    });
    await assertFails(escalateBatch.commit());

    // Assistant claims honestly matching teacher's flags -> SUCCEEDS
    const honestBatch = assistant1.batch();
    honestBatch.update(assistant1.collection("assistant_codes").doc("AST-QR01"), {
      claimedByUid: "assistant_1",
      updatedAt: now,
    });
    honestBatch.set(assistant1.collection("staff_access").doc("assistant_1"), {
      assistantUid: "assistant_1",
      teacherId: "teacher_1",
      teacherName: "أ. كريم",
      assistantName: "مساعد الحضور",
      assistantCode: "AST-QR01",
      active: true,
      canScanQr: true,
      canManageStudents: false,
      canManageSubscriptions: false,
      canSendGroupMessages: false,
      createdAt: now,
      updatedAt: now,
    });
    await assertSucceeds(honestBatch.commit());

    // Teacher 1 adds a student
    const stuBatch = teacher1.batch();
    bumpCounter(stuBatch, teacher1, "teacher_1", "studentsCount", 1, "stu_1");
    stuBatch.set(teacher1.collection("students").doc("stu_1"), {
      teacherId: "teacher_1",
      teacherName: "أ. كريم",
      fullName: "عمر حسن",
      gradeLevel: "أولى ثانوي",
      groupName: "جروب 1 أولى ثانوي",
      monthlyFee: 300,
      currency: "ج.م",
      joinCode: "STU-1111",
      guardianCode: "PAR-1111",
      status: "ACTIVE",
      encrypted: true,
      createdAt: now,
      updatedAt: now,
    });
    stuBatch.set(teacher1.collection("student_codes").doc("STU-1111"), {
      teacherId: "teacher_1",
      teacherName: "أ. كريم",
      studentId: "stu_1",
      gradeLevel: "أولى ثانوي",
      groupName: "جروب 1 أولى ثانوي",
      createdAt: now,
      updatedAt: now,
    });
    stuBatch.set(teacher1.collection("guardian_codes").doc("PAR-1111"), {
      teacherId: "teacher_1",
      teacherName: "أ. كريم",
      studentId: "stu_1",
      gradeLevel: "أولى ثانوي",
      groupName: "جروب 1 أولى ثانوي",
      createdAt: now,
      updatedAt: now,
    });
    await assertSucceeds(stuBatch.commit());

    // Assistant CAN list Teacher 1's students and scan QR attendance
    await assertSucceeds(
      assistant1.collection("students").where("teacherId", "==", "teacher_1").get()
    );
    await assertSucceeds(
      assistant1.collection("attendance").doc("stu_1_2026-12-14").set({
        teacherId: "teacher_1",
        studentId: "stu_1",
        studentName: "عمر حسن",
        groupName: "جروب 1 أولى ثانوي",
        dateKey: "2026-12-14",
        status: "PRESENT",
        checkInTime: "04:05 م",
        recordedBy: "ASSISTANT",
        createdAt: now,
        updatedAt: now,
      })
    );

    // Assistant CANNOT add new students (canManageStudents == false) or list Teacher 2's students
    await assertFails(
      assistant1.collection("students").doc("stu_forged").set({
        teacherId: "teacher_1",
        teacherName: "أ. كريم",
        fullName: "طالب مزيف",
        gradeLevel: "أولى ثانوي",
        groupName: "جروب 1 أولى ثانوي",
        monthlyFee: 200,
        currency: "ج.م",
        joinCode: "STU-9999",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now,
      })
    );
    await assertFails(
      assistant1.collection("students").where("teacherId", "==", "teacher_2").get()
    );
    // Teacher 2 STILL cannot access Teacher 1's students
    await assertFails(teacher2.collection("students").doc("stu_1").get());
  });

  test("Group Announcements & Support Tickets: isolated per group/teacher, routed to verified Platform Owner", async () => {
    await testEnv.clearFirestore();
    await seedTeacher("teacher_1");
    await seedOwner("owner_uid");
    const now = past();

    const ownerDb = dbFor("owner_uid", { email: OWNER_EMAIL, email_verified: true });
    const fakeOwnerDb = dbFor("fake_owner", { email: OWNER_EMAIL, email_verified: false });
    const teacher1 = dbFor("teacher_1");
    const student1 = dbFor("student_1");
    const studentOther = dbFor("student_other");

    // Teacher sends announcement to جروب 1 أولى ثانوي targeting student_1
    await assertSucceeds(
      teacher1.collection("group_announcements").doc("ann_1").set({
        teacherId: "teacher_1",
        senderUid: "teacher_1",
        senderName: "أ. كريم",
        senderRole: "TEACHER",
        groupName: "جروب 1 أولى ثانوي",
        gradeLevel: "أولى ثانوي",
        title: "تذكير بامتحان الغد",
        body: "الامتحان الساعة 4 عصراً في الوحدة الثانية.",
        recipientUids: ["student_1"],
        createdAt: now,
        updatedAt: now,
      })
    );

    // Student 1 reads group announcement; unrelated student is DENIED
    await assertSucceeds(
      student1.collection("group_announcements").where("recipientUids", "array-contains", "student_1").get()
    );
    await assertFails(studentOther.collection("group_announcements").doc("ann_1").get());

    // Student submits support ticket with affiliated teacher info
    await assertSucceeds(
      student1.collection("support_tickets").doc("tkt_1").set({
        reporterUid: "student_1",
        reporterName: "عمر حسن",
        reporterEmail: "omar@example.com",
        reporterRole: "STUDENT",
        affiliatedTeacherId: "teacher_1",
        affiliatedTeacherName: "أ. كريم",
        affiliatedStudentName: "عمر حسن",
        affiliatedGroupName: "جروب 1 أولى ثانوي",
        category: "ATTENDANCE_QR",
        subject: "مشكلة في كود QR",
        description: "الكود لا يظهر بوضوح على هاتفي",
        status: "OPEN",
        createdAt: now,
        updatedAt: now,
      })
    );

    // Fake unverified owner CANNOT read tickets; verified Platform Owner CAN read & reply
    await assertFails(fakeOwnerDb.collection("support_tickets").get());
    await assertSucceeds(ownerDb.collection("support_tickets").get());
    await assertSucceeds(
      ownerDb.collection("support_tickets").doc("tkt_1").update({
        status: "RESOLVED",
        ownerReply: "تم التحقق وتحديث بطاقتك بنجاح.",
        updatedAt: now,
      })
    );

    // Other student cannot read student_1's ticket
    await assertFails(studentOther.collection("support_tickets").doc("tkt_1").get());
  });

  test("Exams, Weekly Schedules & Study Materials: group/tenant isolation and safe URL scheme validation", async () => {
    await testEnv.clearFirestore();
    await seedTeacher("teacher_1");
    await seedTeacher("teacher_2");
    const now = past();

    const teacher1 = dbFor("teacher_1");
    const teacher2 = dbFor("teacher_2");
    const student1 = dbFor("student_1");
    const guardian1 = dbFor("guardian_1");
    const outsider = dbFor("outsider_1");

    // Seed student_1 linked to student1 and guardian1
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore(DATABASE_ID);
      await adminDb.collection("students").doc("stu_1").set({
        teacherId: "teacher_1",
        teacherName: "أ. كريم",
        fullName: "عمر حسن",
        gradeLevel: "أولى ثانوي",
        groupName: "جروب 1 أولى ثانوي",
        monthlyFee: 300,
        currency: "ج.م",
        joinCode: "STU-1111",
        guardianCode: "PAR-1111",
        studentUid: "student_1",
        guardianUid: "guardian_1",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now,
      });
    });

    // Teacher 1 records an exam result (score > maxScore must FAIL)
    await assertFails(
      teacher1.collection("exam_results").doc("ex_bad").set({
        teacherId: "teacher_1",
        studentId: "stu_1",
        studentName: "عمر حسن",
        groupName: "جروب 1 أولى ثانوي",
        studentUid: "student_1",
        guardianUid: "guardian_1",
        examTitle: "امتحان الشهر الأول",
        score: 25,
        maxScore: 20,
        examDateLabel: "14/12/2026",
        createdAt: now,
        updatedAt: now,
      })
    );

    await assertSucceeds(
      teacher1.collection("exam_results").doc("ex_1").set({
        teacherId: "teacher_1",
        studentId: "stu_1",
        studentName: "عمر حسن",
        groupName: "جروب 1 أولى ثانوي",
        studentUid: "student_1",
        guardianUid: "guardian_1",
        examTitle: "امتحان الشهر الأول",
        score: 18.5,
        maxScore: 20,
        examDateLabel: "14/12/2026",
        notes: "مستوى ممتاز",
        createdAt: now,
        updatedAt: now,
      })
    );

    // The record is the teacher's: Student & Guardian read student_dashboards instead; Teacher 2 & Outsider are DENIED
    await assertFails(student1.collection("exam_results").where("studentUid", "==", "student_1").get());
    await assertFails(guardian1.collection("exam_results").where("guardianUid", "==", "guardian_1").get());
    await assertFails(teacher2.collection("exam_results").doc("ex_1").get());
    await assertFails(outsider.collection("exam_results").doc("ex_1").get());

    // Teacher 1 adds a weekly schedule for group 1
    await assertSucceeds(
      teacher1.collection("class_schedules").doc("sch_1").set({
        teacherId: "teacher_1",
        teacherName: "أ. كريم",
        groupName: "جروب 1 أولى ثانوي",
        dayOfWeek: "SAT",
        startTime: "04:00 م",
        endTime: "06:00 م",
        location: "قاعة 2 - سنتر النور",
        recipientUids: ["student_1", "guardian_1"],
        createdAt: now,
        updatedAt: now,
      })
    );
    await assertSucceeds(student1.collection("class_schedules").where("recipientUids", "array-contains", "student_1").get());
    await assertFails(outsider.collection("class_schedules").doc("sch_1").get());

    // Study Material rejects dangerous javascript: URL scheme!
    await assertFails(
      teacher1.collection("study_materials").doc("mat_xss").set({
        teacherId: "teacher_1",
        teacherName: "أ. كريم",
        groupName: "جروب 1 أولى ثانوي",
        materialType: "NOTES_PDF",
        title: "ملزمة مشبوهة",
        resourceUrl: "javascript:alert(1)",
        recipientUids: ["student_1", "guardian_1"],
        createdAt: now,
        updatedAt: now,
      })
    );

    // Valid https:// study material SUCCEEDS and is isolated to recipients
    await assertSucceeds(
      teacher1.collection("study_materials").doc("mat_1").set({
        teacherId: "teacher_1",
        teacherName: "أ. كريم",
        groupName: "جروب 1 أولى ثانوي",
        materialType: "NOTES_PDF",
        title: "مذكرة مراجعة الوحدة الأولى PDF",
        description: "ملخص شامل مع أهم الأسئلة المتوقعة",
        resourceUrl: "https://drive.google.com/file/d/example123/view",
        dueDateLabel: "السبت القادم",
        recipientUids: ["student_1", "guardian_1"],
        createdAt: now,
        updatedAt: now,
      })
    );
    await assertSucceeds(guardian1.collection("study_materials").where("recipientUids", "array-contains", "guardian_1").get());
    await assertFails(outsider.collection("study_materials").doc("mat_1").get());
  });

  test("Homework Submissions (anti-self-grading & safe URL) & Teacher Private Expenses (assistants/students denied)", async () => {
    await testEnv.clearFirestore();
    await seedTeacher("teacher_1");
    const now = past();

    const teacher1 = dbFor("teacher_1");
    const assistant1 = dbFor("assistant_1");
    const student1 = dbFor("student_1");
    const guardian1 = dbFor("guardian_1");
    const outsider = dbFor("outsider_1");

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore(DATABASE_ID);
      await adminDb.collection("students").doc("stu_1").set({
        teacherId: "teacher_1",
        teacherName: "أ. كريم",
        fullName: "عمر حسن",
        gradeLevel: "أولى ثانوي",
        groupName: "جروب 1 أولى ثانوي",
        monthlyFee: 300,
        currency: "ج.م",
        joinCode: "STU-1111",
        guardianCode: "PAR-1111",
        studentUid: "student_1",
        guardianUid: "guardian_1",
        status: "ACTIVE",
        createdAt: now,
        updatedAt: now,
      });
      await adminDb.collection("staff_access").doc("assistant_1").set({
        assistantUid: "assistant_1",
        teacherId: "teacher_1",
        teacherName: "أ. كريم",
        assistantName: "سارة المساعدة",
        assistantCode: "AST-1111",
        active: true,
        canScanQr: true,
        canManageStudents: true,
        canManageSubscriptions: true,
        canSendGroupMessages: true,
        createdAt: now,
        updatedAt: now,
      });
    });

    // Student CANNOT self-grade or submit a javascript: URL
    await assertFails(
      student1.collection("homework_submissions").doc("hw_1_stu_1").set({
        teacherId: "teacher_1",
        materialId: "hw_1",
        materialTitle: "واجب الوحدة الأولى",
        studentId: "stu_1",
        studentName: "عمر حسن",
        groupName: "جروب 1 أولى ثانوي",
        studentUid: "student_1",
        guardianUid: "guardian_1",
        status: "COMPLETED",
        score: 100,
        createdAt: now,
        updatedAt: now,
      })
    );
    await assertFails(
      student1.collection("homework_submissions").doc("hw_1_stu_1").set({
        teacherId: "teacher_1",
        materialId: "hw_1",
        materialTitle: "واجب الوحدة الأولى",
        studentId: "stu_1",
        studentName: "عمر حسن",
        groupName: "جروب 1 أولى ثانوي",
        studentUid: "student_1",
        guardianUid: "guardian_1",
        status: "SUBMITTED",
        submissionUrl: "javascript:alert(1)",
        createdAt: now,
        updatedAt: now,
      })
    );

    // Valid student homework submission SUCCEEDS
    await assertSucceeds(
      student1.collection("homework_submissions").doc("hw_1_stu_1").set({
        teacherId: "teacher_1",
        materialId: "hw_1",
        materialTitle: "واجب الوحدة الأولى",
        studentId: "stu_1",
        studentName: "عمر حسن",
        groupName: "جروب 1 أولى ثانوي",
        studentUid: "student_1",
        guardianUid: "guardian_1",
        status: "SUBMITTED",
        submissionNote: "تم حل جميع المسائل",
        submissionUrl: "https://drive.google.com/file/d/homework123/view",
        createdAt: now,
        updatedAt: now,
      })
    );

    // Student CANNOT grade their own submission on update
    await assertFails(
      student1.collection("homework_submissions").doc("hw_1_stu_1").update({
        status: "COMPLETED",
        score: 95,
        updatedAt: now,
      })
    );

    // Authorized Assistant / Teacher CAN grade submission; Guardian CAN read it; Outsider DENIED
    await assertSucceeds(
      assistant1.collection("homework_submissions").doc("hw_1_stu_1").update({
        status: "COMPLETED",
        score: 95,
        teacherFeedback: "حل ممتاز ومنظم جداً!",
        updatedAt: now,
      })
    );
    await assertSucceeds(
      guardian1.collection("homework_submissions").where("guardianUid", "==", "guardian_1").get()
    );
    await assertFails(outsider.collection("homework_submissions").doc("hw_1_stu_1").get());

    // Teacher private expenses: Teacher CAN create/read; Assistant, Student, and Outsider are STRICTLY DENIED
    await assertSucceeds(
      teacher1.collection("teacher_expenses").doc("exp_1").set({
        teacherId: "teacher_1",
        monthKey: "2026-12",
        category: "HALL_RENT",
        title: "إيجار قاعة سنتر النور",
        amount: 2500,
        currency: "ج.م",
        expenseDateLabel: "14/12/2026",
        notes: "إيجار شهر ديسمبر",
        createdAt: now,
        updatedAt: now,
      })
    );
    await assertSucceeds(
      teacher1.collection("teacher_expenses").where("teacherId", "==", "teacher_1").get()
    );
    await assertFails(assistant1.collection("teacher_expenses").doc("exp_1").get());
    await assertFails(
      assistant1.collection("teacher_expenses").where("teacherId", "==", "teacher_1").get()
    );
    await assertFails(student1.collection("teacher_expenses").doc("exp_1").get());
    await assertFails(outsider.collection("teacher_expenses").doc("exp_1").get());
  });

  test("Workspace Summaries & Grouped Attendance Sessions: 1-read optimization preserves strict multi-tenant & student PII isolation", async () => {
    await testEnv.clearFirestore();
    const now = past();

    const teacher1 = dbFor("teacher_1");
    const teacher2 = dbFor("teacher_2");
    const assistant1 = dbFor("assistant_1");
    const student1 = dbFor("student_1");
    const guardian1 = dbFor("guardian_1");

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore(DATABASE_ID);
      await adminDb.collection("staff_access").doc("assistant_1").set({
        assistantUid: "assistant_1",
        teacherId: "teacher_1",
        teacherName: "أ. كريم",
        assistantName: "مساعد الحضور",
        assistantCode: "AST-QR22",
        active: true,
        canScanQr: true,
        canManageStudents: false,
        canManageSubscriptions: false,
        canSendGroupMessages: false,
        createdAt: now,
        updatedAt: now,
      });
    });

    // Teacher 1 writes denormalized KPI summary doc
    await assertSucceeds(
      teacher1.collection("workspace_summaries").doc("teacher_1").set({
        teacherId: "teacher_1",
        totalStudents: 42,
        activeStudents: 42,
        totalExpectedMonthlyFee: 12600,
        currentMonthKey: "2026-12",
        monthlyCollectedRevenue: 9000,
        lastAttendanceDateKey: "2026-12-14",
        todayPresentCount: 38,
        todayAbsentCount: 4,
        createdAt: now,
        updatedAt: now,
      })
    );

    // Teacher 1 & active assistant CAN read summary; Teacher 2, Student, Guardian & list queries are DENIED
    await assertSucceeds(teacher1.collection("workspace_summaries").doc("teacher_1").get());
    await assertSucceeds(assistant1.collection("workspace_summaries").doc("teacher_1").get());
    await assertFails(teacher2.collection("workspace_summaries").doc("teacher_1").get());
    await assertFails(student1.collection("workspace_summaries").doc("teacher_1").get());
    await assertFails(guardian1.collection("workspace_summaries").doc("teacher_1").get());
    await assertFails(teacher1.collection("workspace_summaries").get());

    // Teacher 1 writes grouped daily attendance session doc (1 doc for entire class)
    await assertSucceeds(
      teacher1.collection("attendance_sessions").doc("teacher_1_2026-12-14").set({
        teacherId: "teacher_1",
        dateKey: "2026-12-14",
        presentCount: 1,
        entries: {
          stu_1: {
            studentName: "عمر حسن",
            groupName: "جروب 1",
            status: "PRESENT",
            checkInTime: "04:00 م",
            recordedBy: "TEACHER",
          },
        },
        createdAt: now,
        updatedAt: now,
      })
    );

    // QR Assistant CAN read & update Teacher 1's grouped session doc
    await assertSucceeds(
      assistant1.collection("attendance_sessions").doc("teacher_1_2026-12-14").get()
    );
    await assertSucceeds(
      assistant1.collection("attendance_sessions").doc("teacher_1_2026-12-14").update({
        entries: {
          stu_1: {
            studentName: "عمر حسن",
            groupName: "جروب 1",
            status: "PRESENT",
            checkInTime: "04:00 م",
            checkOutTime: "06:00 م",
            recordedBy: "ASSISTANT",
          },
        },
        updatedAt: now,
      })
    );

    // CRITICAL PRIVACY: Students, Guardians, and Teacher 2 are STRICTLY DENIED from reading grouped sessions
    await assertFails(student1.collection("attendance_sessions").doc("teacher_1_2026-12-14").get());
    await assertFails(guardian1.collection("attendance_sessions").doc("teacher_1_2026-12-14").get());
    await assertFails(teacher2.collection("attendance_sessions").doc("teacher_1_2026-12-14").get());
    await assertFails(
      teacher2.collection("attendance_sessions").where("teacherId", "==", "teacher_1").get()
    );
  });

  test("Telegram Bot Integration: normalizedFullName/subject allowed on students, while telegram_links is strictly server-only", async () => {
    await testEnv.clearFirestore();
    await seedTeacher("teacher_1");
    const now = past();

    const owner = dbFor("owner_uid", { email: "marwandesouqhi@gmail.com", email_verified: true });
    const teacher1 = dbFor("teacher_1");
    const student1 = dbFor("student_1");

    // Teacher creates student with Arabic normalizedFullName + subject + matching student_code in batch
    const batch = teacher1.batch();
    bumpCounter(batch, teacher1, "teacher_1", "studentsCount", 1, "stu_tg_1");
    batch.set(teacher1.collection("students").doc("stu_tg_1"), {
      teacherId: "teacher_1",
      teacherName: "أ. كريم",
      subject: "الرياضيات",
      fullName: "أحمد محمد السيد علي",
      normalizedFullName: "احمد محمد السيد علي",
      gradeLevel: "الثالث الثانوي",
      groupName: "مجموعة أ",
      monthlyFee: 350,
      currency: "ج.م",
      joinCode: "STU-TG100",
      status: "ACTIVE",
      createdAt: now,
      updatedAt: now,
    });
    batch.set(teacher1.collection("student_codes").doc("STU-TG100"), {
      teacherId: "teacher_1",
      teacherName: "أ. كريم",
      subject: "الرياضيات",
      studentId: "stu_tg_1",
      gradeLevel: "الثالث الثانوي",
      groupName: "مجموعة أ",
      createdAt: now,
      updatedAt: now,
    });
    await assertSucceeds(batch.commit());

    // Seed a server-created telegram_links document via Admin bypass
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore(DATABASE_ID);
      await adminDb.collection("telegram_links").doc("987654321").set({
        telegramUserId: "987654321",
        studentFullName: "أحمد محمد السيد علي",
        normalizedFullName: "احمد محمد السيد علي",
        enrollments: [{ studentId: "stu_tg_1", teacherId: "teacher_1", joinCode: "STU-TG100" }],
      });
    });

    // ALL clients (student, teacher, even platform owner) MUST be strictly denied from reading/writing telegram_links
    await assertFails(student1.collection("telegram_links").doc("987654321").get());
    await assertFails(teacher1.collection("telegram_links").doc("987654321").get());
    await assertFails(owner.collection("telegram_links").doc("987654321").get());
    await assertFails(
      student1.collection("telegram_links").doc("987654321").set({ telegramUserId: "987654321" })
    );
    await assertFails(
      teacher1.collection("telegram_links").doc("987654321").delete()
    );
  });
});
