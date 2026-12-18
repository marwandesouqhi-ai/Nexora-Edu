"use strict";

const QRCode = require("qrcode");

const QR_PREFIX = "FASLY_QR|v1|";
const QR_PREFIX_V2 = "FASLY_QR|v2|";
const MAX_ENROLLMENTS_PER_TELEGRAM = 12;
const CACHE_TTL_MS = 60_000;
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_ATTEMPTS = 8;

const DAY_LABELS_AR = {
  SAT: "السبت",
  SUN: "الأحد",
  MON: "الاثنين",
  TUE: "الثلاثاء",
  WED: "الأربعاء",
  THU: "الخميس",
  FRI: "الجمعة",
};

const DAY_ORDER = ["SAT", "SUN", "MON", "TUE", "WED", "THU", "FRI"];

const STATUS_ATTENDANCE_AR = {
  PRESENT: "✅ حاضر",
  LATE: "⏰ متأخر",
  ABSENT: "❌ غائب",
  EXCUSED: "📝 بعذر",
};

const STATUS_SUB_AR = {
  PAID: "✅ مدفوع بالكامل",
  PARTIAL: "⏳ دفع جزئي",
  UNPAID: "⚠️ غير مدفوع بعد",
};

// Lightweight bounded in-memory TTL cache to minimize Firestore reads during peak check-in
const ttlCache = new Map();
const codeRateLimiter = new Map();

function getCached(key) {
  const entry = ttlCache.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    ttlCache.delete(key);
    return undefined;
  }
  return entry.value;
}

function setCached(key, value, ttlMs = CACHE_TTL_MS) {
  if (ttlCache.size > 1000) {
    const firstKey = ttlCache.keys().next().value;
    if (firstKey) ttlCache.delete(firstKey);
  }
  ttlCache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function invalidateLinkCache(telegramUserId) {
  ttlCache.delete(`link:${telegramUserId}`);
}

function checkRateLimit(telegramUserId) {
  const now = Date.now();
  const key = String(telegramUserId);
  const existing = codeRateLimiter.get(key);
  if (!existing || now > existing.resetAt) {
    codeRateLimiter.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (existing.count >= RATE_LIMIT_MAX_ATTEMPTS) {
    return false;
  }
  existing.count += 1;
  return true;
}

/**
 * Matches Kotlin ArabicTextNormalizer.normalizeFullName identically.
 */
function normalizeArabicFullName(raw) {
  if (!raw || typeof raw !== "string") return "";
  return raw
    .trim()
    .replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/\s+/g, " ")
    .toLowerCase()
    .slice(0, 120);
}

/**
 * Exact QR payload scanned by the NexoraEDU scanners (web and Android).
 *
 * v2 carries only the student's account id, so ONE card works with every teacher the student studies
 * with: each teacher looks the student up inside their own workspace. A student whose account is not
 * linked yet falls back to the per-teacher v1 payload, which opens only in that teacher's workspace.
 */
function buildStudentQrPayload(enrollment) {
  const uid = enrollment.studentUid && String(enrollment.studentUid).trim();
  if (uid) return `${QR_PREFIX_V2}uid=${uid}`;
  return `${QR_PREFIX}sid=${enrollment.studentId}|tid=${enrollment.teacherId}|uid=PENDING|code=${enrollment.joinCode}`;
}

function currentMonthKey() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function createTelegramApi(botToken) {
  const baseUrl = `https://api.telegram.org/bot${botToken}`;

  async function callJson(method, payload) {
    const res = await fetch(`${baseUrl}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      throw new Error(`Telegram ${method} failed: ${data.description || res.status}`);
    }
    return data.result;
  }

  return {
    sendMessage(chatId, htmlText, replyMarkup = undefined) {
      const payload = {
        chat_id: chatId,
        text: htmlText,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      };
      if (replyMarkup) payload.reply_markup = replyMarkup;
      return callJson("sendMessage", payload);
    },

    answerCallbackQuery(callbackQueryId, text = undefined) {
      return callJson("answerCallbackQuery", {
        callback_query_id: callbackQueryId,
        ...(text ? { text, show_alert: false } : {}),
      });
    },

    async sendQrPhoto(chatId, pngBuffer, captionHtml, replyMarkup = undefined) {
      const form = new FormData();
      form.append("chat_id", String(chatId));
      form.append("photo", new Blob([pngBuffer], { type: "image/png" }), "nexora_qr.png");
      form.append("caption", captionHtml);
      form.append("parse_mode", "HTML");
      if (replyMarkup) {
        form.append("reply_markup", JSON.stringify(replyMarkup));
      }
      const res = await fetch(`${baseUrl}/sendPhoto`, { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        throw new Error(`Telegram sendPhoto failed: ${data.description || res.status}`);
      }
      return data.result;
    },
  };
}

function createBotHandler({ db, botToken }) {
  const tg = createTelegramApi(botToken);

  async function getLinkDoc(telegramUserId) {
    const cacheKey = `link:${telegramUserId}`;
    const cached = getCached(cacheKey);
    if (cached !== undefined) return cached;
    const snap = await db.collection("telegram_links").doc(String(telegramUserId)).get();
    const val = snap.exists ? snap.data() : null;
    setCached(cacheKey, val);
    return val;
  }

  async function resolveTeacherSubject(teacherId, fallbackSubject) {
    if (fallbackSubject && String(fallbackSubject).trim()) {
      return String(fallbackSubject).trim();
    }
    const cacheKey = `subject:${teacherId}`;
    const cached = getCached(cacheKey);
    if (cached !== undefined) return cached;

    let subject = "";
    const userSnap = await db.collection("users").doc(teacherId).get();
    if (userSnap.exists && userSnap.data().subject) {
      subject = String(userSnap.data().subject).trim();
    }
    setCached(cacheKey, subject, 5 * 60 * 1000);
    return subject;
  }

  function buildMainMenuKeyboard(enrollments) {
    const rows = [];
    enrollments.forEach((en, idx) => {
      const label = en.subject
        ? `🎫 ${en.subject} — أ/ ${en.teacherName}`
        : `🎫 أ/ ${en.teacherName} (${en.groupName})`;
      rows.push([{ text: label.slice(0, 60), callback_data: `menu:${idx}` }]);
    });
    if (enrollments.length > 1) {
      rows.push([{ text: "📲 إرسال كل بطاقات QR دفعة واحدة", callback_data: "qr_all" }]);
    }
    rows.push([{ text: "➕ ربط مدرس / مادة أخرى بكود الطالب", callback_data: "prompt_add_code" }]);
    return { inline_keyboard: rows };
  }

  function buildEnrollmentActionsKeyboard(idx) {
    return {
      inline_keyboard: [
        [{ text: "🎫 عرض بطاقة QR للمسح", callback_data: `qr:${idx}` }],
        [
          { text: "💳 اشتراك الشهر", callback_data: `sub:${idx}` },
          { text: "✅ سجل الحضور", callback_data: `att:${idx}` },
        ],
        [
          { text: "📝 درجات الامتحانات", callback_data: `exams:${idx}` },
          { text: "🗓️ مواعيد الحصص", callback_data: `sched:${idx}` },
        ],
        [
          { text: "🔙 كل المواد والمدرسين", callback_data: "home" },
          { text: "🔓 فك ارتباط المدرس", callback_data: `unlink:${idx}` },
        ],
      ],
    };
  }

  async function sendHomeMenu(chatId, linkDoc, introPrefix = "") {
    const enrollments = Array.isArray(linkDoc?.enrollments) ? linkDoc.enrollments : [];
    if (enrollments.length === 0) {
      await tg.sendMessage(
        chatId,
        [
          "🎓 <b>أهلاً بك في بوت طلاب NexoraEDU</b>",
          "",
          "لربط حسابك لمرة واحدة بأمان وعرض بطاقات الـ QR ودرجاتك ومواعيدك، أرسل الآن <b>كود الطالب</b> الذي استلمته من معلمك (مثال: <code>STU-AB1234</code>).",
          "",
          "💡 إذا كنت مشتركاً مع أكثر من مدرس على المنصة، يمكنك إرسال كود كل مدرس ليظهر لك رمز QR منفصل لكل مادة.",
        ].join("\n")
      );
      return;
    }

    const header = introPrefix ? `${introPrefix}\n\n` : "";
    const studentName = escapeHtml(linkDoc.studentFullName || enrollments[0].studentName || "الطالب");
    await tg.sendMessage(
      chatId,
      [
        `${header}👋 <b>أهلاً يا ${studentName}</b>`,
        `📚 عدد المواد / المدرسين المرتبطين بحسابك: <b>${enrollments.length}</b>`,
        "",
        "اختر المادة أو المدرس لعرض <b>بطاقة QR</b> وكامل تفاصيل الاشتراك والحضور والامتحانات والمواعيد:",
      ].join("\n"),
      buildMainMenuKeyboard(enrollments)
    );
  }

  async function linkByStudentCode(chatId, telegramUserId, rawCode) {
    const cleanCode = String(rawCode || "").trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,20}$/.test(cleanCode)) {
      await tg.sendMessage(chatId, "⚠️ صيغة الكود غير صحيحة. يرجى إرسال كود الطالب مثل: <code>STU-AB1234</code>");
      return;
    }

    if (!checkRateLimit(telegramUserId)) {
      await tg.sendMessage(
        chatId,
        "⏳ تم تجاوز الحد المسموح به لمحاولات إدخال الكود مؤقتاً. يرجى المحاولة مرة أخرى بعد 10 دقائق."
      );
      return;
    }

    // 1 read: lookup student_codes/{cleanCode}
    const codeSnap = await db.collection("student_codes").doc(cleanCode).get();
    if (!codeSnap.exists) {
      await tg.sendMessage(
        chatId,
        `❌ لم يتم العثور على الكود <code>${escapeHtml(cleanCode)}</code>.\nتأكد من الكود الصحيح لدى معلمك أو المساعد.`
      );
      return;
    }

    const codeData = codeSnap.data();
    // 1 read: fetch authoritative student record
    const studentSnap = await db.collection("students").doc(codeData.studentId).get();
    if (!studentSnap.exists) {
      await tg.sendMessage(chatId, "❌ سجل الطالب المرتبط بهذا الكود غير موجود حالياً.");
      return;
    }

    const student = studentSnap.data();
    if (student.status !== "ACTIVE") {
      await tg.sendMessage(chatId, "⚠️ هذا الحساب غير نشط حالياً. يرجى مراجعة المعلم.");
      return;
    }

    const subject = await resolveTeacherSubject(student.teacherId, student.subject || codeData.subject);
    const normalizedName =
      student.normalizedFullName || normalizeArabicFullName(student.fullName);

    const enrollment = {
      studentId: studentSnap.id,
      teacherId: student.teacherId,
      teacherName: student.teacherName || codeData.teacherName || "المعلم",
      subject: subject || "",
      studentName: student.fullName || "",
      gradeLevel: student.gradeLevel || codeData.gradeLevel || "",
      groupName: student.groupName || codeData.groupName || "",
      joinCode: student.joinCode || cleanCode,
      studentUid: student.studentUid || null,
      currency: student.currency || "ج.م",
      monthlyFee: Number(student.monthlyFee || 0),
    };

    const existing = (await getLinkDoc(telegramUserId)) || {
      telegramUserId: String(telegramUserId),
      studentFullName: student.fullName || "",
      normalizedFullName: normalizedName,
      enrollments: [],
    };

    const currentEnrollments = Array.isArray(existing.enrollments) ? [...existing.enrollments] : [];
    const existingIdx = currentEnrollments.findIndex(
      (e) => e.studentId === enrollment.studentId && e.teacherId === enrollment.teacherId
    );
    if (existingIdx >= 0) {
      currentEnrollments[existingIdx] = enrollment;
    } else {
      if (currentEnrollments.length >= MAX_ENROLLMENTS_PER_TELEGRAM) {
        await tg.sendMessage(chatId, "⚠️ وصلت للحد الأقصى لعدد المدرسين المرتبطين بهذا الحساب.");
        return;
      }
      currentEnrollments.push(enrollment);
    }

    const updatedDoc = {
      telegramUserId: String(telegramUserId),
      studentFullName: existing.studentFullName || student.fullName || "",
      normalizedFullName: existing.normalizedFullName || normalizedName,
      enrollments: currentEnrollments,
      updatedAt: new Date().toISOString(),
    };

    await db.collection("telegram_links").doc(String(telegramUserId)).set(updatedDoc, { merge: true });
    invalidateLinkCache(telegramUserId);

    const targetIndex = existingIdx >= 0 ? existingIdx : currentEnrollments.length - 1;
    await sendQrForEnrollment(chatId, enrollment, targetIndex);
    await sendHomeMenu(
      chatId,
      updatedDoc,
      `✅ تم ربط حسابك بنجاح مع أستاذ <b>${escapeHtml(enrollment.teacherName)}</b>${enrollment.subject ? ` (${escapeHtml(enrollment.subject)})` : ""}!`
    );
  }

  /** The student's account id: from the link, or (if the student linked an account after joining) from the student record. */
  async function resolveStudentUid(en) {
    const known = en.studentUid && String(en.studentUid).trim();
    if (known) return known;
    const cacheKey = `uid:${en.studentId}`;
    let uid = getCached(cacheKey);
    if (uid === undefined) {
      const snap = await db.collection("students").doc(en.studentId).get();
      uid = snap.exists && snap.data().studentUid ? String(snap.data().studentUid).trim() : "";
      setCached(cacheKey, uid, 5 * 60 * 1000);
    }
    return uid;
  }

  /**
   * One attendance card. With an account id the card is the same for every teacher, so it names no
   * teacher or subject, and `sent` (a Set) keeps a multi-teacher student from receiving it twice.
   * Without one the QR only works with this teacher, so the card says whose it is.
   */
  async function sendQrForEnrollment(chatId, en, idx, sent) {
    const uid = await resolveStudentUid(en);
    if (uid && sent) {
      if (sent.has(uid)) return;
      sent.add(uid);
    }
    const payload = buildStudentQrPayload({ ...en, studentUid: uid || null });
    const pngBuffer = await QRCode.toBuffer(payload, {
      type: "png",
      width: 560,
      margin: 2,
      color: { dark: "#0F3D3E", light: "#FFFFFF" },
      errorCorrectionLevel: "M",
    });

    const caption = uid
      ? [
          "🎫 <b>بطاقة الحضور الرقمية — NexoraEDU</b>",
          `👤 <b>الطالب:</b> ${escapeHtml(en.studentName)}`,
          "",
          "📲 أظهر هذا الـ QR للمدرس أو المساعد عند دخول الحصة لتسجيل حضورك فوراً. نفس البطاقة تصلح مع كل مدرسيك.",
        ].join("\n")
      : [
          "🎫 <b>بطاقة الحضور الرقمية — NexoraEDU</b>",
          `👤 <b>الطالب:</b> ${escapeHtml(en.studentName)}`,
          `👨‍🏫 <b>المعلم:</b> أ/ ${escapeHtml(en.teacherName)}${en.subject ? ` • ${escapeHtml(en.subject)}` : ""}`,
          "",
          "📲 أظهر هذا الـ QR للمساعد عند دخول الحصة لتسجيل حضورك فوراً.",
          "ℹ️ هذه البطاقة تعمل مع هذا المدرس فقط. سجّل حسابك في تطبيق الطالب لتحصل على بطاقة واحدة تصلح مع كل مدرسيك.",
        ].join("\n");

    await tg.sendQrPhoto(chatId, pngBuffer, caption, buildEnrollmentActionsKeyboard(idx));
  }

  async function sendSubscriptionDetails(chatId, en, idx) {
    const monthKey = currentMonthKey();
    const cacheKey = `sub:${en.studentId}:${monthKey}`;
    let sub = getCached(cacheKey);
    if (sub === undefined) {
      // 1 single document read!
      const snap = await db.collection("subscriptions").doc(`${en.studentId}_${monthKey}`).get();
      sub = snap.exists ? snap.data() : null;
      setCached(cacheKey, sub);
    }

    const currency = escapeHtml(sub?.currency || en.currency || "ج.م");
    const totalFee = Number(sub?.amount ?? en.monthlyFee ?? 0);
    const paid = Number(sub?.paidAmount ?? 0);
    const remaining = Math.max(0, totalFee - paid);
    const statusLabel = STATUS_SUB_AR[sub?.status] || STATUS_SUB_AR.UNPAID;

    const lines = [
      `💳 <b>حالة اشتراك شهر ${escapeHtml(sub?.monthLabel || monthKey)}</b>`,
      `👨‍🏫 أ/ ${escapeHtml(en.teacherName)}${en.subject ? ` • ${escapeHtml(en.subject)}` : ""}`,
      "────────────────",
      `📌 <b>الحالة:</b> ${statusLabel}`,
      `💰 <b>قيمة الاشتراك:</b> ${totalFee} ${currency}`,
      `✅ <b>المدفوع:</b> ${paid} ${currency}`,
    ];
    if (remaining > 0) {
      lines.push(`⚠️ <b>المتبقي:</b> ${remaining} ${currency}`);
    }
    if (sub?.paidDateLabel) {
      lines.push(`🗓️ <b>تاريخ السداد:</b> ${escapeHtml(sub.paidDateLabel)}`);
    }

    await tg.sendMessage(chatId, lines.join("\n"), buildEnrollmentActionsKeyboard(idx));
  }

  async function sendAttendanceDetails(chatId, en, idx) {
    const cacheKey = `att:${en.teacherId}:${en.studentId}`;
    let records = getCached(cacheKey);
    if (records === undefined) {
      // Strictly bounded query scoped by teacherId + studentId
      const snap = await db
        .collection("attendance")
        .where("teacherId", "==", en.teacherId)
        .where("studentId", "==", en.studentId)
        .orderBy("dateKey", "desc")
        .limit(20)
        .get();
      records = snap.docs
        .map((d) => d.data())
        .sort((a, b) => String(b.dateKey || "").localeCompare(String(a.dateKey || "")));
      setCached(cacheKey, records);
    }

    const monthKey = currentMonthKey();
    const monthRecs = records.filter((r) => String(r.dateKey || "").startsWith(monthKey));
    const present = monthRecs.filter((r) => r.status === "PRESENT").length;
    const late = monthRecs.filter((r) => r.status === "LATE").length;
    const absent = monthRecs.filter((r) => r.status === "ABSENT").length;

    const lines = [
      `✅ <b>سجل الحضور والغياب (${escapeHtml(monthKey)})</b>`,
      `👨‍🏫 أ/ ${escapeHtml(en.teacherName)}${en.subject ? ` • ${escapeHtml(en.subject)}` : ""}`,
      "────────────────",
      `📊 <b>ملخص الشهر:</b> حاضر ${present}  |  متأخر ${late}  |  غائب ${absent}`,
      "",
    ];

    if (records.length === 0) {
      lines.push("لا توجد سجلات حضور مسجلة لك في هذه المادة بعد.");
    } else {
      lines.push("<b>آخر الحصص المسجلة:</b>");
      records.slice(0, 8).forEach((rec) => {
        const st = STATUS_ATTENDANCE_AR[rec.status] || rec.status;
        const times = [
          rec.checkInTime ? `دخول ${rec.checkInTime}` : "",
          rec.checkOutTime ? `انصراف ${rec.checkOutTime}` : "",
        ]
          .filter(Boolean)
          .join(" • ");
        lines.push(`• <code>${escapeHtml(rec.dateKey)}</code> — ${st}${times ? ` (${escapeHtml(times)})` : ""}`);
      });
    }

    await tg.sendMessage(chatId, lines.join("\n"), buildEnrollmentActionsKeyboard(idx));
  }

  async function sendExamDetails(chatId, en, idx) {
    const cacheKey = `exams:${en.teacherId}:${en.studentId}`;
    let exams = getCached(cacheKey);
    if (exams === undefined) {
      const snap = await db
        .collection("exam_results")
        .where("teacherId", "==", en.teacherId)
        .where("studentId", "==", en.studentId)
        .orderBy("createdAt", "desc")
        .limit(12)
        .get();
      exams = snap.docs
        .map((d) => d.data())
        .sort((a, b) => {
          const at = a.createdAt?.toMillis?.() || 0;
          const bt = b.createdAt?.toMillis?.() || 0;
          return bt - at;
        });
      setCached(cacheKey, exams);
    }

    const lines = [
      "📝 <b>درجات الامتحانات والتقييمات</b>",
      `👨‍🏫 أ/ ${escapeHtml(en.teacherName)}${en.subject ? ` • ${escapeHtml(en.subject)}` : ""}`,
      "────────────────",
    ];

    if (exams.length === 0) {
      lines.push("لم يتم تسجيل درجات امتحانات لك في هذه المادة بعد.");
    } else {
      const avgPct = Math.round(
        exams.reduce((acc, ex) => acc + (ex.maxScore > 0 ? (ex.score / ex.maxScore) * 100 : 0), 0) /
          exams.length
      );
      lines.push(`⭐ <b>المتوسط العام:</b> ${avgPct}%`, "");
      exams.slice(0, 8).forEach((ex) => {
        const pct = ex.maxScore > 0 ? Math.round((ex.score / ex.maxScore) * 100) : 0;
        lines.push(
          `• <b>${escapeHtml(ex.examTitle)}</b>: ${ex.score} / ${ex.maxScore} (${pct}%)` +
            (ex.examDateLabel ? ` — ${escapeHtml(ex.examDateLabel)}` : "")
        );
        if (ex.notes) {
          lines.push(`  <i>ملاحظة: ${escapeHtml(ex.notes)}</i>`);
        }
      });
    }

    await tg.sendMessage(chatId, lines.join("\n"), buildEnrollmentActionsKeyboard(idx));
  }

  async function sendScheduleDetails(chatId, en, idx) {
    const cacheKey = `sched:${en.teacherId}:${en.groupName}`;
    let schedules = getCached(cacheKey);
    if (schedules === undefined) {
      const snap = await db
        .collection("class_schedules")
        .where("teacherId", "==", en.teacherId)
        .where("groupName", "==", en.groupName)
        .limit(15)
        .get();
      schedules = snap.docs
        .map((d) => d.data())
        .sort((a, b) => DAY_ORDER.indexOf(a.dayOfWeek) - DAY_ORDER.indexOf(b.dayOfWeek));
      setCached(cacheKey, schedules);
    }

    const lines = [
      `🗓️ <b>مواعيد الحصص الأسبوعية — ${escapeHtml(en.groupName)}</b>`,
      `👨‍🏫 أ/ ${escapeHtml(en.teacherName)}${en.subject ? ` • ${escapeHtml(en.subject)}` : ""}`,
      "────────────────",
    ];

    if (schedules.length === 0) {
      lines.push("لم يقم المعلم بإضافة جدول مواعيد لهذه المجموعة بعد.");
    } else {
      schedules.forEach((sc) => {
        const dayAr = DAY_LABELS_AR[sc.dayOfWeek] || sc.dayOfWeek;
        const timeRange = sc.endTime ? `${sc.startTime} - ${sc.endTime}` : sc.startTime;
        const loc = sc.location ? ` | 📍 ${escapeHtml(sc.location)}` : "";
        lines.push(`• <b>${dayAr}:</b> ${escapeHtml(timeRange)}${loc}`);
      });
    }

    await tg.sendMessage(chatId, lines.join("\n"), buildEnrollmentActionsKeyboard(idx));
  }

  async function handleTextMessage(message) {
    const chatId = message.chat.id;
    const telegramUserId = message.from?.id;
    const text = String(message.text || "").trim();
    if (!telegramUserId || !text) return;

    // 1. Handle /start [optional_code]
    if (text.startsWith("/start")) {
      const arg = text.slice(6).trim();
      if (arg) {
        await linkByStudentCode(chatId, telegramUserId, arg);
        return;
      }
      const linkDoc = await getLinkDoc(telegramUserId);
      await sendHomeMenu(chatId, linkDoc);
      return;
    }

    if (text === "/qr" || text === "/menu" || text === "/help") {
      const linkDoc = await getLinkDoc(telegramUserId);
      await sendHomeMenu(chatId, linkDoc);
      return;
    }

    // 2. Direct Student Code entry (STU-XXXXXX or FSL-XXXXXX)
    if (/^(STU|FSL)-[A-Z0-9]{4,14}$/i.test(text)) {
      await linkByStudentCode(chatId, telegramUserId, text);
      return;
    }

    // 3. Quad Full Name lookup (only for already-verified Telegram accounts to protect privacy)
    const linkDoc = await getLinkDoc(telegramUserId);
    if (!linkDoc || !Array.isArray(linkDoc.enrollments) || linkDoc.enrollments.length === 0) {
      await tg.sendMessage(
        chatId,
        [
          "🔐 <b>حماية لخصوصية بياناتك:</b>",
          "يرجى ربط حساب تليجرام <b>مرة واحدة فقط</b> باستخدام <b>كود الطالب</b> القادم من معلمك (مثال: <code>STU-AB1234</code>).",
          "",
          "بعد الربط الأول يمكنك كتابة اسمك الرباعي في أي وقت لاستعراض جميع بطاقات الـ QR لكل المدرسين المشترك معهم.",
        ].join("\n")
      );
      return;
    }

    const queryNormalized = normalizeArabicFullName(text);
    const matching = linkDoc.enrollments.filter((en) => {
      const enNorm = normalizeArabicFullName(en.studentName);
      return enNorm && (enNorm === queryNormalized || enNorm.includes(queryNormalized) || queryNormalized.includes(enNorm));
    });

    if (matching.length > 0) {
      await tg.sendMessage(
        chatId,
        `✅ تم العثور على <b>${matching.length}</b> مادة/مدرس مرتبطة بالاسم <b>${escapeHtml(text)}</b>.\nجاري إرسال بطاقات الـ QR وتفاصيلك الآن...`
      );
      const sentUids = new Set();
      for (const en of matching) {
        const idx = linkDoc.enrollments.indexOf(en);
        await sendQrForEnrollment(chatId, en, idx, sentUids);
      }
    } else {
      await sendHomeMenu(
        chatId,
        linkDoc,
        "💡 لإضافة مدرس جديد أرسل كود الطالب الخاص به (مثل <code>STU-XXXXXX</code>)، أو اختر من موادك المرتبطة أدناه:"
      );
    }
  }

  async function handleCallbackQuery(callbackQuery) {
    const chatId = callbackQuery.message?.chat?.id;
    const telegramUserId = callbackQuery.from?.id;
    const data = String(callbackQuery.data || "");
    await tg.answerCallbackQuery(callbackQuery.id).catch(() => {});
    if (!chatId || !telegramUserId) return;

    const linkDoc = await getLinkDoc(telegramUserId);
    const enrollments = Array.isArray(linkDoc?.enrollments) ? linkDoc.enrollments : [];

    if (data === "home") {
      await sendHomeMenu(chatId, linkDoc);
      return;
    }

    if (data === "prompt_add_code") {
      await tg.sendMessage(
        chatId,
        "➕ <b>إضافة مدرس / مادة أخرى:</b>\nأرسل الآن <b>كود الطالب</b> الخاص بالمدرس الجديد (مثال: <code>STU-XY9876</code>) ليُضاف المدرس الجديد داخل نفس الحساب."
      );
      return;
    }

    if (data === "qr_all") {
      if (enrollments.length === 0) {
        await sendHomeMenu(chatId, linkDoc);
        return;
      }
      const sentUids = new Set();
      for (let i = 0; i < enrollments.length; i += 1) {
        await sendQrForEnrollment(chatId, enrollments[i], i, sentUids);
      }
      return;
    }

    const [action, rawIdx] = data.split(":");
    const idx = Number.parseInt(rawIdx, 10);
    if (!Number.isInteger(idx) || idx < 0 || idx >= enrollments.length) {
      await sendHomeMenu(chatId, linkDoc);
      return;
    }

    const en = enrollments[idx];
    if (action === "menu") {
      const subjectLine = en.subject ? `📘 المادة: <b>${escapeHtml(en.subject)}</b>\n` : "";
      await tg.sendMessage(
        chatId,
        [
          `🎓 <b>${escapeHtml(en.studentName)}</b>`,
          `👨‍🏫 المعلم: <b>أ/ ${escapeHtml(en.teacherName)}</b>`,
          `${subjectLine}📚 الصف والمجموعة: <b>${escapeHtml(en.gradeLevel)} • ${escapeHtml(en.groupName)}</b>`,
          `🔑 الكود: <code>${escapeHtml(en.joinCode)}</code>`,
          "",
          "اختر ما تريد عرضه:",
        ].join("\n"),
        buildEnrollmentActionsKeyboard(idx)
      );
      return;
    }

    if (action === "qr") {
      await sendQrForEnrollment(chatId, en, idx);
    } else if (action === "sub") {
      await sendSubscriptionDetails(chatId, en, idx);
    } else if (action === "att") {
      await sendAttendanceDetails(chatId, en, idx);
    } else if (action === "exams") {
      await sendExamDetails(chatId, en, idx);
    } else if (action === "sched") {
      await sendScheduleDetails(chatId, en, idx);
    } else if (action === "unlink") {
      const remaining = enrollments.filter((_, i) => i !== idx);
      await db
        .collection("telegram_links")
        .doc(String(telegramUserId))
        .set({ enrollments: remaining, updatedAt: new Date().toISOString() }, { merge: true });
      invalidateLinkCache(telegramUserId);
      const updated = { ...linkDoc, enrollments: remaining };
      await sendHomeMenu(
        chatId,
        updated,
        `🔓 تم فك ارتباط أستاذ <b>${escapeHtml(en.teacherName)}</b> من حساب تليجرام.`
      );
    }
  }

  return async function handleUpdate(update) {
    if (!update || typeof update !== "object") return;
    if (update.callback_query) {
      await handleCallbackQuery(update.callback_query);
    } else if (update.message && update.message.text) {
      await handleTextMessage(update.message);
    }
  };
}

module.exports = {
  createBotHandler,
  normalizeArabicFullName,
  buildStudentQrPayload,
};
