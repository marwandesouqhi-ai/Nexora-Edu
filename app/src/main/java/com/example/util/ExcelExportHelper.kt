package com.example.util

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import com.example.data.ArabicDateHelper
import com.example.data.AttendanceRecord
import com.example.data.AttendanceStatus
import com.example.data.PaymentMethod
import com.example.data.Student
import com.example.data.Subscription
import com.example.data.SubscriptionStatus
import java.io.File
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets

/**
 * Zero-permission Excel-compatible spreadsheet exporter (UTF-8 with BOM CSV)
 * that opens cleanly in Microsoft Excel and Google Sheets with full Arabic RTL support,
 * protected against CSV formula injection and shared via FileProvider.
 */
object ExcelExportHelper {

    fun exportMonthlySubscriptionsExcel(
        context: Context,
        teacherName: String,
        monthKey: String,
        students: List<Student>,
        subscriptions: List<Subscription>
    ): Result<File> = runCatching {
        val monthLabel = ArabicDateHelper.formatMonthArabic(monthKey)
        val monthSubs = subscriptions.filter { it.monthKey == monthKey }
        val subByStudent = monthSubs.associateBy { it.studentId }
        val sortedStudents = students.sortedWith(compareBy<Student> { it.groupName }.thenBy { it.fullName })

        var totalExpected = 0.0
        var totalCollected = 0.0
        var totalRemaining = 0.0
        val defaultCurrency = students.firstOrNull()?.currency ?: "ج.م"

        val csv = buildString {
            appendLine(
                csvRow(
                    "تقرير المدفوعات والاشتراكات الشهري",
                    monthLabel,
                    "المعلم: ${teacherName.ifBlank { "المعلم" }}",
                    "تاريخ التصدير: ${ArabicDateHelper.todayShortDate()}"
                )
            )
            appendLine()
            appendLine(
                csvRow(
                    "م",
                    "اسم الطالب",
                    "الصف الدراسي",
                    "المجموعة",
                    "شهر الاشتراك",
                    "قيمة الاشتراك",
                    "المبلغ المدفوع",
                    "المتبقي",
                    "العملة",
                    "حالة السداد",
                    "طريقة الدفع",
                    "تاريخ السداد",
                    "ملاحظات"
                )
            )

            sortedStudents.forEachIndexed { idx, stu ->
                val sub = subByStudent[stu.id]
                val due = sub?.amount ?: stu.monthlyFee
                val paid = sub?.paidAmount ?: 0.0
                val rem = (due - paid).coerceAtLeast(0.0)
                totalExpected += due
                totalCollected += paid
                totalRemaining += rem

                val statusAr = when (sub?.statusEnum) {
                    SubscriptionStatus.PAID -> "مدفوع بالكامل"
                    SubscriptionStatus.PARTIAL -> "دفع جزئي"
                    else -> "غير مدفوع"
                }
                val methodAr = if (sub != null && paid > 0.0) {
                    when (sub.paymentMethodEnum) {
                        PaymentMethod.CASH -> "نقدي (كاش)"
                        PaymentMethod.WALLET -> "محفظة إلكترونية"
                        PaymentMethod.TRANSFER -> "تحويل بنكي"
                    }
                } else {
                    "—"
                }

                appendLine(
                    csvRow(
                        (idx + 1).toString(),
                        stu.fullName,
                        stu.gradeLevel,
                        stu.groupName,
                        monthLabel,
                        formatNumber(due),
                        formatNumber(paid),
                        formatNumber(rem),
                        sub?.currency ?: stu.currency,
                        statusAr,
                        methodAr,
                        sub?.paidDateLabel.orEmpty().ifBlank { "—" },
                        sub?.notes.orEmpty()
                    )
                )
            }

            appendLine()
            appendLine(
                csvRow(
                    "",
                    "الإجمالي (${sortedStudents.size} طالب)",
                    "",
                    "",
                    monthLabel,
                    formatNumber(totalExpected),
                    formatNumber(totalCollected),
                    formatNumber(totalRemaining),
                    defaultCurrency,
                    "",
                    "",
                    "",
                    ""
                )
            )
        }

        val file = writeUtf8BomCsv(context, "fasly_subscriptions_${monthKey}.csv", csv)
        shareSpreadsheetFile(context, file, "مشاركة تقرير الاشتراكات Excel")
        file
    }

    fun exportMonthlyAttendanceExcel(
        context: Context,
        teacherName: String,
        monthKey: String,
        students: List<Student>,
        records: List<AttendanceRecord>
    ): Result<File> = runCatching {
        val monthLabel = ArabicDateHelper.formatMonthArabic(monthKey)
        val monthRecords = records.filter { it.dateKey.startsWith(monthKey) }
        val byStudent = monthRecords.groupBy { it.studentId }
        val sortedStudents = students.sortedWith(compareBy<Student> { it.groupName }.thenBy { it.fullName })

        val csv = buildString {
            appendLine(
                csvRow(
                    "تقرير الحضور والغياب الشهري",
                    monthLabel,
                    "المعلم: ${teacherName.ifBlank { "المعلم" }}",
                    "تاريخ التصدير: ${ArabicDateHelper.todayShortDate()}"
                )
            )
            appendLine()
            appendLine(
                csvRow(
                    "م",
                    "اسم الطالب",
                    "الصف الدراسي",
                    "المجموعة",
                    "حاضر",
                    "متأخر",
                    "غائب",
                    "مستأذن",
                    "إجمالي الحصص",
                    "نسبة الالتزام %"
                )
            )

            sortedStudents.forEachIndexed { idx, stu ->
                val list = byStudent[stu.id].orEmpty()
                val p = list.count { it.statusEnum == AttendanceStatus.PRESENT }
                val l = list.count { it.statusEnum == AttendanceStatus.LATE }
                val a = list.count { it.statusEnum == AttendanceStatus.ABSENT }
                val e = list.count { it.statusEnum == AttendanceStatus.EXCUSED }
                val rate = if (list.isNotEmpty()) ((p + l) * 100) / list.size else 0
                appendLine(
                    csvRow(
                        (idx + 1).toString(),
                        stu.fullName,
                        stu.gradeLevel,
                        stu.groupName,
                        p.toString(),
                        l.toString(),
                        a.toString(),
                        e.toString(),
                        list.size.toString(),
                        "$rate%"
                    )
                )
            }
        }

        val file = writeUtf8BomCsv(context, "fasly_attendance_${monthKey}.csv", csv)
        shareSpreadsheetFile(context, file, "مشاركة تقرير الحضور Excel")
        file
    }

    /**
     * Neutralizes Excel/CSV formula injection (CWE-1236) and applies strict RFC-4180 escaping.
     */
    private fun escapeCsvCell(raw: String): String {
        val normalized = raw.replace("\r\n", " ").replace('\n', ' ').replace('\r', ' ')
        val safe = if (normalized.isNotEmpty() && normalized[0] in charArrayOf('=', '+', '-', '@', '\t')) {
            "'$normalized"
        } else {
            normalized
        }
        val escapedQuotes = safe.replace("\"", "\"\"")
        return "\"$escapedQuotes\""
    }

    private fun csvRow(vararg cells: String): String =
        cells.joinToString(",") { escapeCsvCell(it) }

    private fun formatNumber(value: Double): String =
        if (value % 1.0 == 0.0) value.toLong().toString() else String.format(java.util.Locale.US, "%.2f", value)

    private fun writeUtf8BomCsv(context: Context, fileName: String, content: String): File {
        val dir = File(context.cacheDir, "exports").apply { mkdirs() }
        val file = File(dir, fileName)
        FileOutputStream(file).use { out ->
            // UTF-8 BOM ensures Microsoft Excel auto-detects Arabic UTF-8 encoding cleanly
            out.write(byteArrayOf(0xEF.toByte(), 0xBB.toByte(), 0xBF.toByte()))
            out.write(content.toByteArray(StandardCharsets.UTF_8))
        }
        return file
    }

    private fun shareSpreadsheetFile(context: Context, file: File, chooserTitle: String) {
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            file
        )
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/csv"
            putExtra(Intent.EXTRA_STREAM, uri)
            putExtra(Intent.EXTRA_SUBJECT, chooserTitle)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        val chooser = Intent.createChooser(shareIntent, chooserTitle).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(chooser)
    }
}
