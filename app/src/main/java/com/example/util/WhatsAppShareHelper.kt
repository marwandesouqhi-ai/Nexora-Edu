package com.example.util

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.example.data.Student
import com.example.data.TeacherWorkspace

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

    fun buildAssistantInviteMessage(invite: com.example.data.AssistantInvite): String = buildString {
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
}
