package com.nexora.edu.util

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.nexora.edu.data.Student
import com.nexora.edu.data.TeacherWorkspace

object WhatsAppShareHelper {

    private fun normalizePhoneForWhatsApp(rawPhone: String?): String? {
        if (rawPhone.isNullOrBlank()) return null
        val digits = rawPhone.replace(Regex("[^0-9]"), "")
        if (digits.length < 8) return null
        return when {
            digits.startsWith("00") -> digits.drop(2)
            digits.startsWith("01") && digits.length == 11 -> "20${digits.drop(1)}"
            digits.startsWith("05") && digits.length == 10 -> "966${digits.drop(1)}"
            else -> digits
        }
    }

    fun sendViaWhatsApp(context: Context, phone: String?, message: String) {
        val normalized = normalizePhoneForWhatsApp(phone)
        val encoded = Uri.encode(message)
        val waUrl = if (normalized != null) {
            "https://wa.me/$normalized?text=$encoded"
        } else {
            "https://wa.me/?text=$encoded"
        }
        val waIntent = Intent(Intent.ACTION_VIEW, Uri.parse(waUrl)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            context.startActivity(waIntent)
        } catch (_: Exception) {
            val shareIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_TEXT, message)
            }
            val chooser = Intent.createChooser(shareIntent, "مشاركة بيانات الدخول عبر واتساب").apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            runCatching { context.startActivity(chooser) }
        }
    }

    fun buildTeacherInviteMessage(workspace: TeacherWorkspace): String = buildString {
        appendLine("مرحباً أستاذ ${workspace.teacherName} 🎓")
        appendLine("تم إنشاء مساحتك المعزولة والمشفرة على منصة فصلي.")
        appendLine()
        appendLine("📌 المادة: ${workspace.subject}")
        appendLine("🔑 كود تفعيل مساحة المعلم: ${workspace.workspaceCode}")
        appendLine()
        appendLine("خطوات الدخول:")
        appendLine("1) افتح تطبيق فصلي وسجّل الدخول بحساب Google.")
        appendLine("2) اختر (حساب معلم) وأدخل كود التفعيل أعلاه لفتح مساحتك الخاصة وإضافة طلابك.")
    }

    fun buildStudentInviteMessage(student: Student): String = buildString {
        appendLine("أهلاً يا ${student.fullName} 👋")
        appendLine("تم تسجيلك في فصل أستاذ ${student.teacherName} على تطبيق فصلي.")
        appendLine()
        appendLine("📚 الصف: ${student.gradeLevel}")
        appendLine("🕒 المجموعة: ${student.groupName}")
        appendLine("🔑 كود دخول الطالب: ${student.joinCode}")
        appendLine()
        appendLine("افتح تطبيق فصلي، اختر (حساب طالب)، وأدخل الكود أعلاه لمتابعة حضورك واشتراكاتك.")
    }

    fun buildGuardianInviteMessage(student: Student): String = buildString {
        appendLine("السلام عليكم ولي أمر الطالب ${student.fullName} 🌿")
        appendLine("يمكنكم الآن متابعة حضور وانصراف واشتراكات الطالب مع أستاذ ${student.teacherName} بشكل آمن ومعزول عبر تطبيق فصلي.")
        appendLine()
        appendLine("📚 الصف: ${student.gradeLevel}")
        appendLine("🕒 المجموعة: ${student.groupName}")
        appendLine("🔐 كود متابعة ولي الأمر: ${student.guardianCode ?: student.joinCode}")
        appendLine()
        appendLine("افتح تطبيق فصلي، اختر (حساب ولي أمر)، وأدخل الكود أعلاه لعرض التقارير الفورية.")
    }

    fun buildAssistantInviteMessage(invite: com.nexora.edu.data.AssistantInvite): String = buildString {
        val perms = buildList {
            if (invite.canScanQr) add("مسح QR وتسجيل الحضور")
            if (invite.canManageStudents) add("إضافة وتعديل بيانات الطلاب")
            if (invite.canManageSubscriptions) add("متابعة الاشتراكات")
            if (invite.canSendGroupMessages) add("مراسلة المجموعات")
        }.joinToString(" • ").ifEmpty { "عرض البيانات فقط" }

        appendLine("أهلاً يا ${invite.assistantName} 👋")
        appendLine("تمت إضافتك كـ (مساعد معلم) في مساحة أستاذ ${invite.teacherName} على منصة فصلي.")
        appendLine()
        appendLine("🔑 كود تفعيل المساعد: ${invite.assistantCode}")
        appendLine("🛡️ الصلاحيات الممنوحة: $perms")
        appendLine()
        appendLine("افتح تطبيق فصلي (أو منصة الويب بنفس الحساب)، اختر (مساعد معلم)، وأدخل الكود أعلاه للبدء فوراً.")
    }

    fun buildAbsenceAlertMessage(
        student: Student,
        dateKey: String,
        teacherName: String
    ): String = buildString {
        val dateAr = com.nexora.edu.data.ArabicDateHelper.formatDateArabic(dateKey)
        appendLine("السلام عليكم ولي أمر الطالب ${student.fullName} 🌿")
        appendLine("نحيطكم علماً بتسجيل *غياب* الطالب اليوم عن حصة أستاذ ${teacherName.ifBlank { student.teacherName }}.")
        appendLine()
        appendLine("📅 التاريخ: $dateAr")
        appendLine("🕒 المجموعة: ${student.groupName} (${student.gradeLevel})")
        appendLine()
        appendLine("نرجو التواصل للاطمئنان على الطالب، كما يمكنكم متابعة السجل الكامل عبر تطبيق فصلي.")
    }

    fun buildPaymentReceiptWhatsAppMessage(
        teacherName: String,
        subscription: com.nexora.edu.data.Subscription
    ): String = buildString {
        val receiptNo = "RCP-${subscription.id.takeLast(6).uppercase()}"
        val statusAr = when (subscription.statusEnum) {
            com.nexora.edu.data.SubscriptionStatus.PAID -> "مدفوع بالكامل ✅"
            com.nexora.edu.data.SubscriptionStatus.PARTIAL -> "دفع جزئي ⏳"
            com.nexora.edu.data.SubscriptionStatus.UNPAID -> "غير مدفوع"
        }
        val remaining = (subscription.amount - subscription.paidAmount).coerceAtLeast(0.0)
        appendLine("🧾 *إيصال سداد اشتراك - منصة فصلي*")
        appendLine("أستاذ ${teacherName.ifBlank { "المعلم" }}")
        appendLine("────────────────")
        appendLine("🔢 رقم الإيصال: $receiptNo")
        appendLine("👤 الطالب: ${subscription.studentName}")
        appendLine("🕒 المجموعة: ${subscription.groupName}")
        appendLine("📅 شهر الاشتراك: ${subscription.monthLabel}")
        appendLine("💰 المدفوع: ${com.nexora.edu.data.ArabicDateHelper.formatCurrency(subscription.paidAmount, subscription.currency)}")
        if (remaining > 0.0) {
            appendLine("⚠️ المتبقي: ${com.nexora.edu.data.ArabicDateHelper.formatCurrency(remaining, subscription.currency)}")
        }
        appendLine("📌 الحالة: $statusAr")
        appendLine("🗓️ تاريخ السداد: ${subscription.paidDateLabel ?: com.nexora.edu.data.ArabicDateHelper.todayShortDate()}")
        appendLine("────────────────")
        appendLine("شكراً لتعاونكم معنا 🌿")
    }

    fun buildMonthlyParentReportMessage(
        teacherName: String,
        student: Student,
        monthKey: String,
        attendanceRecords: List<com.nexora.edu.data.AttendanceRecord>,
        subscription: com.nexora.edu.data.Subscription?,
        exams: List<com.nexora.edu.data.ExamResult>
    ): String = buildString {
        val monthAr = com.nexora.edu.data.ArabicDateHelper.formatMonthArabic(monthKey)
        val monthAtt = attendanceRecords.filter { it.studentId == student.id && it.dateKey.startsWith(monthKey) }
        val present = monthAtt.count { it.statusEnum == com.nexora.edu.data.AttendanceStatus.PRESENT }
        val late = monthAtt.count { it.statusEnum == com.nexora.edu.data.AttendanceStatus.LATE }
        val absent = monthAtt.count { it.statusEnum == com.nexora.edu.data.AttendanceStatus.ABSENT }

        val subText = when (subscription?.statusEnum) {
            com.nexora.edu.data.SubscriptionStatus.PAID -> "مدفوع بالكامل ✅"
            com.nexora.edu.data.SubscriptionStatus.PARTIAL ->
                "جزئي (${com.nexora.edu.data.ArabicDateHelper.formatCurrency(subscription.paidAmount, student.currency)} من ${com.nexora.edu.data.ArabicDateHelper.formatCurrency(subscription.amount, student.currency)})"
            else -> "غير مدفوع بعد (${com.nexora.edu.data.ArabicDateHelper.formatCurrency(student.monthlyFee, student.currency)})"
        }

        val studentExams = exams.filter { it.studentId == student.id }
        val avgPct = if (studentExams.isNotEmpty()) {
            studentExams.map { it.percentage }.average().toInt()
        } else null

        appendLine("📊 *تقرير ولي الأمر الشهري - $monthAr*")
        appendLine("فصل أستاذ ${teacherName.ifBlank { student.teacherName }} (منصة فصلي)")
        appendLine("────────────────")
        appendLine("👤 الطالب: ${student.fullName}")
        appendLine("📚 الصف والمجموعة: ${student.gradeLevel} • ${student.groupName}")
        appendLine()
        appendLine("✅ *ملخص الحضور ($monthAr):*")
        appendLine("• حضور: $present  |  تأخير: $late  |  غياب: $absent")
        appendLine()
        appendLine("💳 *الاشتراك الشهري:* $subText")
        appendLine()
        if (studentExams.isNotEmpty()) {
            appendLine("📝 *نتائج الامتحانات (المتوسط: $avgPct%):*")
            studentExams.take(5).forEach { ex ->
                appendLine("• ${ex.examTitle}: ${ex.formattedScore()} (${ex.percentage}% - ${ex.gradeLabelArabic})")
            }
        } else {
            appendLine("📝 *الامتحانات:* لا توجد درجات مسجلة بعد.")
        }
        appendLine("────────────────")
        appendLine("مع خالص التمنيات بالتفوق والنجاح 🎓")
    }

    fun buildRepeatedAbsenceWarningMessage(
        student: Student,
        monthKey: String,
        absenceCount: Int,
        teacherName: String
    ): String = buildString {
        val monthAr = com.nexora.edu.data.ArabicDateHelper.formatMonthArabic(monthKey)
        appendLine("السلام عليكم ولي أمر الطالب ${student.fullName} 🌿")
        appendLine("نود إحاطتكم علماً بتكرار غياب الطالب ($absenceCount مرات) خلال شهر $monthAr في مجموعة ${student.groupName} مع أستاذ ${teacherName.ifBlank { student.teacherName }}.")
        appendLine()
        appendLine("نحرص على انتظام الطالب حتى لا يتأثر مستواه الدراسي، ويسعدنا تواصلكم معنا للاطمئنان.")
        appendLine("تطبيق فصلي • المتابعة المستمرة 🎓")
    }

    fun buildSubscriptionReminderMessage(
        student: Student,
        monthKey: String,
        remainingAmount: Double,
        teacherName: String
    ): String = buildString {
        val monthAr = com.nexora.edu.data.ArabicDateHelper.formatMonthArabic(monthKey)
        appendLine("السلام عليكم ولي أمر الطالب ${student.fullName} 🌿")
        appendLine("تذكير لطيف بسداد اشتراك شهر $monthAr الخاص بمجموعة ${student.groupName} مع أستاذ ${teacherName.ifBlank { student.teacherName }}.")
        appendLine()
        appendLine("💰 المبلغ المستحق: ${com.nexora.edu.data.ArabicDateHelper.formatCurrency(remainingAmount, student.currency)}")
        appendLine()
        appendLine("شاكرين لكم حسن تعاونكم الدائم 🤍")
    }

    fun buildTopStudentCongratsMessage(
        student: Student,
        rank: Int,
        points: Int,
        tierLabel: String,
        teacherName: String
    ): String = buildString {
        val medal = when (rank) {
            1 -> "🥇 المركز الأول"
            2 -> "🥈 المركز الثاني"
            3 -> "🥉 المركز الثالث"
            else -> "⭐ المركز #$rank"
        }
        appendLine("مبارك لولي أمر الطالب المتميز ${student.fullName} 🎉")
        appendLine("يسعد أستاذ ${teacherName.ifBlank { student.teacherName }} تهنئتكم بتفوق الطالب وحصوله على *$medal* في لوحة شرف مجموعة ${student.groupName}!")
        appendLine()
        appendLine("🏆 إجمالي النقاط: $points نقطة")
        appendLine("🎖️ الوسام: $tierLabel")
        appendLine()
        appendLine("فخورون بالتزامه وتفوقه ونتمنى له دوام النجاح والتألق 🎓")
    }
}

