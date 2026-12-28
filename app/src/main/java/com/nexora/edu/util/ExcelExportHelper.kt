package com.nexora.edu.util

import android.content.Context
import android.content.Intent
import androidx.core.content.FileProvider
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.data.PaymentMethod
import com.nexora.edu.data.Student
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import java.io.File

/**
 * Zero-permission native Excel (.xlsx) exporter, RTL sheet with Arabic support,
 * text cells are stored as inline strings (never formulas) and the file is shared via FileProvider.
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

        val rows = mutableListOf<List<String>>()
        run {
            rows += listOf(
                    "تقرير المدفوعات والاشتراكات الشهري",
                    monthLabel,
                    "المعلم: ${teacherName.ifBlank { "المعلم" }}",
                    "تاريخ التصدير: ${ArabicDateHelper.todayShortDate()}"
            )
            rows.add(emptyList())
            rows += listOf(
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

            sortedStudents.forEachIndexed { idx, stu ->
                val sub = subByStudent[stu.id]
                val paid = sub?.paidAmount ?: 0.0
                val rem = com.nexora.edu.data.PaymentRules.owed(stu.monthlyFee, sub)
                val due = paid + rem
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

                rows += listOf(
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
            }

            rows.add(emptyList())
            rows += listOf(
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
        }

        val file = writeXlsx(context, "fasly_subscriptions_${monthKey}.xlsx", rows)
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

        val rows = mutableListOf<List<String>>()
        run {
            rows += listOf(
                    "تقرير الحضور والغياب الشهري",
                    monthLabel,
                    "المعلم: ${teacherName.ifBlank { "المعلم" }}",
                    "تاريخ التصدير: ${ArabicDateHelper.todayShortDate()}"
            )
            rows.add(emptyList())
            rows += listOf(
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

            sortedStudents.forEachIndexed { idx, stu ->
                val list = byStudent[stu.id].orEmpty()
                val p = list.count { it.statusEnum == AttendanceStatus.PRESENT }
                val l = list.count { it.statusEnum == AttendanceStatus.LATE }
                val a = list.count { it.statusEnum == AttendanceStatus.ABSENT }
                val e = list.count { it.statusEnum == AttendanceStatus.EXCUSED }
                val rate = if (list.isNotEmpty()) ((p + l) * 100) / list.size else 0
                rows += listOf(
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
            }
        }

        val file = writeXlsx(context, "fasly_attendance_${monthKey}.xlsx", rows)
        shareSpreadsheetFile(context, file, "مشاركة تقرير الحضور Excel")
        file
    }

    private fun formatNumber(value: Double): String =
        if (value % 1.0 == 0.0) value.toLong().toString() else String.format(java.util.Locale.US, "%.2f", value)

    private fun writeXlsx(context: Context, fileName: String, rows: List<List<String>>): File {
        val dir = File(context.cacheDir, "exports").apply { mkdirs() }
        val file = File(dir, fileName)
        SimpleXlsx.write(file, rows)
        return file
    }

    /** The question template, the same columns as the website's. */
    fun shareExamTemplate(context: Context) {
        val dir = File(context.cacheDir, "exports").apply { mkdirs() }
        val file = File(dir, "Nexora_Exam_Template.xlsx")
        SimpleXlsx.write(file, ExamExcel.templateSheets())
        shareSpreadsheetFile(context, file, "قالب أسئلة الامتحان")
    }

    private fun shareSpreadsheetFile(context: Context, file: File, chooserTitle: String) {
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            file
        )
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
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

/** Minimal dependency-free .xlsx writer: RTL sheets, inline strings, numeric-looking cells stored as numbers. */
internal object SimpleXlsx {
    private val numberRe = Regex("""^-?(0|[1-9]\d{0,14})(\.\d+)?$""")

    /** [choices] offers a list in one column: its zero-based number and the values. */
    class Sheet(
        val name: String,
        val rows: List<List<String>>,
        val widths: List<Int> = emptyList(),
        val choices: Pair<Int, List<String>>? = null
    )

    fun write(file: java.io.File, rows: List<List<String>>) = write(file, listOf(Sheet("Sheet1", rows)))

    @JvmName("writeSheets")
    fun write(file: java.io.File, sheets: List<Sheet>) {
        java.util.zip.ZipOutputStream(java.io.FileOutputStream(file)).use { zip ->
            fun entry(name: String, body: String) {
                zip.putNextEntry(java.util.zip.ZipEntry(name))
                zip.write(body.toByteArray(Charsets.UTF_8))
                zip.closeEntry()
            }
            val head = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>"
            entry(
                "[Content_Types].xml",
                head + "<Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\">" +
                    "<Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/>" +
                    "<Default Extension=\"xml\" ContentType=\"application/xml\"/>" +
                    "<Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/>" +
                    sheets.indices.joinToString("") {
                        "<Override PartName=\"/xl/worksheets/sheet${it + 1}.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/>"
                    } +
                    "</Types>"
            )
            entry(
                "_rels/.rels",
                head + "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" +
                    "<Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/>" +
                    "</Relationships>"
            )
            entry(
                "xl/workbook.xml",
                head + "<workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\">" +
                    "<sheets>" + sheets.withIndex().joinToString("") { (i, s) ->
                        "<sheet name=\"${escape(s.name)}\" sheetId=\"${i + 1}\" r:id=\"rId${i + 1}\"/>"
                    } + "</sheets></workbook>"
            )
            entry(
                "xl/_rels/workbook.xml.rels",
                head + "<Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\">" +
                    sheets.indices.joinToString("") {
                        "<Relationship Id=\"rId${it + 1}\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet${it + 1}.xml\"/>"
                    } +
                    "</Relationships>"
            )
            sheets.forEachIndexed { index, content ->
            val sheet = StringBuilder()
            sheet.append(head)
            sheet.append("<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\">")
            sheet.append("<sheetViews><sheetView rightToLeft=\"1\" workbookViewId=\"0\"/></sheetViews>")
            if (content.widths.isNotEmpty()) {
                sheet.append("<cols>")
                content.widths.forEachIndexed { c, w -> sheet.append("<col min=\"${c + 1}\" max=\"${c + 1}\" width=\"$w\" customWidth=\"1\"/>") }
                sheet.append("</cols>")
            }
            sheet.append("<sheetData>")
            content.rows.forEachIndexed { r, row ->
                sheet.append("<row r=\"${r + 1}\">")
                row.forEachIndexed { c, v ->
                    val ref = columnName(c) + (r + 1)
                    if (numberRe.matches(v)) {
                        sheet.append("<c r=\"$ref\"><v>$v</v></c>")
                    } else if (v.isNotEmpty()) {
                        sheet.append("<c r=\"$ref\" t=\"inlineStr\"><is><t xml:space=\"preserve\">${escape(v)}</t></is></c>")
                    }
                }
                sheet.append("</row>")
            }
            sheet.append("</sheetData>")
            content.choices?.let { (c, values) ->
                val column = columnName(c)
                sheet.append("<dataValidations count=\"1\"><dataValidation type=\"list\" allowBlank=\"1\" sqref=\"${column}2:${column}500\">")
                sheet.append("<formula1>\"${escape(values.joinToString(","))}\"</formula1></dataValidation></dataValidations>")
            }
            sheet.append("</worksheet>")
            entry("xl/worksheets/sheet${index + 1}.xml", sheet.toString())
            }
        }
    }

    private fun columnName(index: Int): String {
        var n = index
        val sb = StringBuilder()
        do {
            sb.insert(0, 'A' + n % 26)
            n = n / 26 - 1
        } while (n >= 0)
        return sb.toString()
    }

    private fun escape(raw: String): String =
        raw.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            .filter { it == '\n' || it == '\t' || it >= ' ' }
}
