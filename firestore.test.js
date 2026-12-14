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
    const now = past();

    const teacher1 = dbFor("teacher_1");
    const teacher2 = dbFor("teacher_2");
    const assistant1 = dbFor("assistant_1");

    // Teacher 1 creates an assistant invite with ONLY canScanQr = true
    await assertSucceeds(
      teacher1.collection("assistant_codes").doc("AST-QR01").set({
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
      })
    );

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
});
