package com.nexora.edu.util

import android.content.Context
import android.content.Intent
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.pdf.PdfDocument
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.core.content.FileProvider
import com.nexora.edu.data.ArabicDateHelper
import com.nexora.edu.data.AttendanceRecord
import com.nexora.edu.data.AttendanceStatus
import com.nexora.edu.data.PaymentMethod
import com.nexora.edu.data.Student
import com.nexora.edu.data.Subscription
import com.nexora.edu.data.SubscriptionStatus
import java.io.File
import java.io.FileOutputStream

/**
 * Zero-permission native Android PDF generator (A4 @ 72dpi = 595 x 842 pt)
 * writes into scoped cacheDir/pdfs/ and shares securely via FileProvider.
 */
object PdfExportHelper {

    private const val PAGE_WIDTH = 595
    private const val PAGE_HEIGHT = 842
    private const val MARGIN = 36f
    private const val CONTENT_WIDTH = PAGE_WIDTH - 72

    private val TEAL_DARK = Color.parseColor("#0F3D3E")
    private val AMBER_ACCENT = Color.parseColor("#D97706")
    private val PARCHMENT_BG = Color.parseColor("#F7F4EE")
    private val TEXT_DARK = Color.parseColor("#182226")
    private val TEXT_MUTED = Color.parseColor("#54656A")
    private val BORDER_LIGHT = Color.parseColor("#D9E1E2")
    private val GREEN_PAID = Color.parseColor("#15803D")
    private val RED_DUE = Color.parseColor("#B91C1C")

    fun exportPaymentReceiptPdf(
        context: Context,
        teacherName: String,
        student: Student?,
        subscription: Subscription
    ): Result<File> = runCatching {
        val doc = PdfDocument()
        val pageInfo = PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, 1).create()
        val page = doc.startPage(pageInfo)
        val canvas = page.canvas

        drawHeaderBanner(
            canvas = canvas,
            title = "إيصال سداد اشتراك شهري",
            subtitle = "منصة Nexora Edu • أستاذ ${teacherName.ifBlank { "المعلم" }}"
        )

        var y = 138f
        val receiptNo = subscription.receiptNumber?.takeIf { it.isNotBlank() } ?: "RCP-${subscription.id.takeLast(6).uppercase()}"
        val statusAr = when (subscription.statusEnum) {
            SubscriptionStatus.PAID -> "مدفوع بالكامل"
            SubscriptionStatus.PARTIAL -> "دفع جزئي"
            SubscriptionStatus.UNPAID -> "غير مدفوع"
        }
        val methodAr = when (subscription.paymentMethodEnum) {
            PaymentMethod.CASH -> "نقدي (كاش)"
            PaymentMethod.WALLET -> "محفظة إلكترونية"
            PaymentMethod.TRANSFER -> "تحويل بنكي"
        }

        // Receipt summary card
        drawRoundedCard(canvas, MARGIN, y, PAGE_WIDTH - MARGIN, y + 290f, PARCHMENT_BG, BORDER_LIGHT)
        y += 20f

        y = drawRtlLine(canvas, "رقم الإيصال: $receiptNo", y, 13f, true, TEAL_DARK)
        y = drawRtlLine(canvas, "تاريخ الإصدار: ${ArabicDateHelper.todayShortDate()}", y + 6f, 11.5f, false, TEXT_MUTED)
        y += 14f
        drawDivider(canvas, y)
        y += 16f

        y = drawRtlLine(canvas, "اسم الطالب: ${subscription.studentName}", y, 13.5f, true, TEXT_DARK)
        if (student != null) {
            y = drawRtlLine(canvas, "الصف الدراسي: ${student.gradeLevel}", y + 8f, 12f, false, TEXT_DARK)
        }
        y = drawRtlLine(canvas, "المجموعة: ${subscription.groupName}", y + 8f, 12f, false, TEXT_DARK)
        y = drawRtlLine(canvas, "شهر الاشتراك: ${subscription.monthLabel}", y + 8f, 12f, false, TEXT_DARK)
        y = drawRtlLine(canvas, "تاريخ السداد: ${subscription.paidDateLabel ?: ArabicDateHelper.todayShortDate()}", y + 8f, 12f, false, TEXT_DARK)
        y = drawRtlLine(canvas, "طريقة الدفع: $methodAr", y + 8f, 12f, false, TEXT_DARK)
        y += 16f
        drawDivider(canvas, y)
        y += 18f

        val remaining = (subscription.amount - subscription.paidAmount).coerceAtLeast(0.0)
        y = drawRtlLine(
            canvas,
            "قيمة الاشتراك: ${ArabicDateHelper.formatCurrency(subscription.amount, subscription.currency)}",
            y,
            13f,
            false,
            TEXT_DARK
        )
        y = drawRtlLine(
            canvas,
            "المبلغ المدفوع: ${ArabicDateHelper.formatCurrency(subscription.paidAmount, subscription.currency)}",
            y + 8f,
            15f,
            true,
            GREEN_PAID
        )
        if (remaining > 0.0) {
            y = drawRtlLine(
                canvas,
                "المتبقي: ${ArabicDateHelper.formatCurrency(remaining, subscription.currency)}",
                y + 8f,
                13f,
                true,
                RED_DUE
            )
        }
        y = drawRtlLine(canvas, "حالة السداد: $statusAr", y + 10f, 13f, true, TEAL_DARK)
        subscription.notes?.takeIf { it.isNotBlank() }?.let { note ->
            y = drawRtlLine(canvas, "ملاحظات: $note", y + 8f, 11.5f, false, TEXT_MUTED)
        }

        drawFooter(canvas, "تم إصدار هذا الإيصال إلكترونياً عبر منصة Nexora Edu المعزولة والمشفرة")
        doc.finishPage(page)

        val safeName = "receipt_${subscription.monthKey}_${subscription.id.takeLast(6)}.pdf"
        val file = savePdfToCache(context, doc, safeName)
        sharePdfFile(context, file, "مشاركة إيصال الدفع PDF")
        file
    }

    fun exportMonthlyAttendancePdf(
        context: Context,
        teacherName: String,
        monthKey: String,
        students: List<Student>,
        records: List<AttendanceRecord>
    ): Result<File> = runCatching {
        val doc = PdfDocument()
        val monthLabel = ArabicDateHelper.formatMonthArabic(monthKey)
        val monthRecords = records.filter { it.dateKey.startsWith(monthKey) }
        val presentCount = monthRecords.count { it.statusEnum == AttendanceStatus.PRESENT }
        val lateCount = monthRecords.count { it.statusEnum == AttendanceStatus.LATE }
        val absentCount = monthRecords.count { it.statusEnum == AttendanceStatus.ABSENT }
        val excusedCount = monthRecords.count { it.statusEnum == AttendanceStatus.EXCUSED }

        var pageNum = 1
        var page = doc.startPage(PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageNum).create())
        var canvas = page.canvas

        drawHeaderBanner(
            canvas = canvas,
            title = "تقرير الحضور والانصراف الشهري - $monthLabel",
            subtitle = "منصة Nexora Edu • أستاذ ${teacherName.ifBlank { "المعلم" }} • تاريخ الإصدار: ${ArabicDateHelper.todayShortDate()}"
        )

        var y = 132f
        drawRoundedCard(canvas, MARGIN, y, PAGE_WIDTH - MARGIN, y + 66f, PARCHMENT_BG, BORDER_LIGHT)
        y = drawRtlLine(
            canvas,
            "ملخص الشهر: حاضر ($presentCount)  •  متأخر ($lateCount)  •  غائب ($absentCount)  •  مستأذن ($excusedCount)",
            y + 18f,
            12.5f,
            true,
            TEAL_DARK
        )
        y = drawRtlLine(
            canvas,
            "إجمالي الطلاب المسجلين: ${students.size} طالب  •  إجمالي سجلات الشهر: ${monthRecords.size} سجل",
            y + 8f,
            11.5f,
            false,
            TEXT_MUTED
        )
        y += 28f

        // Per-student summary rows
        val recordsByStudent = monthRecords.groupBy { it.studentId }
        val sortedStudents = students.sortedWith(compareBy<Student> { it.groupName }.thenBy { it.fullName })

        sortedStudents.forEachIndexed { idx, stu ->
            if (y > PAGE_HEIGHT - 90f) {
                drawFooter(canvas, "صفحة $pageNum • تقرير الحضور الشهري - منصة Nexora Edu")
                doc.finishPage(page)
                pageNum++
                page = doc.startPage(PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageNum).create())
                canvas = page.canvas
                y = 48f
            }

            val list = recordsByStudent[stu.id].orEmpty()
            val p = list.count { it.statusEnum == AttendanceStatus.PRESENT }
            val l = list.count { it.statusEnum == AttendanceStatus.LATE }
            val a = list.count { it.statusEnum == AttendanceStatus.ABSENT }
            val e = list.count { it.statusEnum == AttendanceStatus.EXCUSED }

            val bg = if (idx % 2 == 0) Color.WHITE else PARCHMENT_BG
            drawRoundedCard(canvas, MARGIN, y, PAGE_WIDTH - MARGIN, y + 48f, bg, BORDER_LIGHT)
            drawRtlLine(
                canvas,
                "${idx + 1}. ${stu.fullName}  (${stu.groupName} - ${stu.gradeLevel})",
                y + 8f,
                11.5f,
                true,
                TEXT_DARK
            )
            drawRtlLine(
                canvas,
                "حضور: $p   |   تأخير: $l   |   غياب: $a   |   استئذان: $e",
                y + 26f,
                10.5f,
                false,
                if (a >= 3) RED_DUE else TEXT_MUTED
            )
            y += 54f
        }

        drawFooter(canvas, "صفحة $pageNum • تقرير الحضور الشهري - منصة Nexora Edu")
        doc.finishPage(page)

        val file = savePdfToCache(context, doc, "attendance_report_${monthKey}.pdf")
        sharePdfFile(context, file, "مشاركة تقرير الحضور الشهري PDF")
        file
    }

    fun exportMonthlySubscriptionsPdf(
        context: Context,
        teacherName: String,
        monthKey: String,
        students: List<Student>,
        subscriptions: List<Subscription>
    ): Result<File> = runCatching {
        val doc = PdfDocument()
        val monthLabel = ArabicDateHelper.formatMonthArabic(monthKey)
        val monthSubs = subscriptions.filter { it.monthKey == monthKey }
        val subByStudent = monthSubs.associateBy { it.studentId }

        val totalCollected = monthSubs.sumOf { it.paidAmount }
        val totalRemaining = students.sumOf { com.nexora.edu.data.PaymentRules.owed(it.monthlyFee, subByStudent[it.id]) }
        val totalExpected = totalCollected + totalRemaining
        val currency = students.firstOrNull()?.currency ?: "ج.م"

        var pageNum = 1
        var page = doc.startPage(PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageNum).create())
        var canvas = page.canvas

        drawHeaderBanner(
            canvas = canvas,
            title = "كشف الاشتراكات والتحصيل الشهري - $monthLabel",
            subtitle = "منصة Nexora Edu • أستاذ ${teacherName.ifBlank { "المعلم" }} • تاريخ الإصدار: ${ArabicDateHelper.todayShortDate()}"
        )

        var y = 132f
        drawRoundedCard(canvas, MARGIN, y, PAGE_WIDTH - MARGIN, y + 66f, PARCHMENT_BG, BORDER_LIGHT)
        y = drawRtlLine(
            canvas,
            "المحصل: ${ArabicDateHelper.formatCurrency(totalCollected, currency)}  •  المتبقي: ${ArabicDateHelper.formatCurrency(totalRemaining, currency)}",
            y + 18f,
            13f,
            true,
            TEAL_DARK
        )
        y = drawRtlLine(
            canvas,
            "إجمالي المتوقع: ${ArabicDateHelper.formatCurrency(totalExpected, currency)}  •  عدد الطلاب: ${students.size}",
            y + 8f,
            11.5f,
            false,
            TEXT_MUTED
        )
        y += 28f

        val sortedStudents = students.sortedWith(compareBy<Student> { it.groupName }.thenBy { it.fullName })
        sortedStudents.forEachIndexed { idx, stu ->
            if (y > PAGE_HEIGHT - 90f) {
                drawFooter(canvas, "صفحة $pageNum • كشف الاشتراكات الشهري - منصة Nexora Edu")
                doc.finishPage(page)
                pageNum++
                page = doc.startPage(PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageNum).create())
                canvas = page.canvas
                y = 48f
            }

            val sub = subByStudent[stu.id]
            val paid = sub?.paidAmount ?: 0.0
            val due = paid + com.nexora.edu.data.PaymentRules.owed(stu.monthlyFee, sub)
            val statusText = when (sub?.statusEnum) {
                SubscriptionStatus.PAID -> "مدفوع"
                SubscriptionStatus.PARTIAL -> "جزئي"
                else -> "غير مدفوع"
            }
            val statusColor = when (sub?.statusEnum) {
                SubscriptionStatus.PAID -> GREEN_PAID
                SubscriptionStatus.PARTIAL -> AMBER_ACCENT
                else -> RED_DUE
            }

            val bg = if (idx % 2 == 0) Color.WHITE else PARCHMENT_BG
            drawRoundedCard(canvas, MARGIN, y, PAGE_WIDTH - MARGIN, y + 48f, bg, BORDER_LIGHT)
            drawRtlLine(
                canvas,
                "${idx + 1}. ${stu.fullName}  (${stu.groupName})",
                y + 8f,
                11.5f,
                true,
                TEXT_DARK
            )
            drawRtlLine(
                canvas,
                "الحالة: $statusText   |   المدفوع: ${ArabicDateHelper.formatCurrency(paid, stu.currency)} / ${ArabicDateHelper.formatCurrency(due, stu.currency)}",
                y + 26f,
                10.5f,
                true,
                statusColor
            )
            y += 54f
        }

        drawFooter(canvas, "صفحة $pageNum • كشف الاشتراكات الشهري - منصة Nexora Edu")
        doc.finishPage(page)

        val file = savePdfToCache(context, doc, "subscriptions_ledger_${monthKey}.pdf")
        sharePdfFile(context, file, "مشاركة كشف الاشتراكات الشهري PDF")
        file
    }

    fun exportMonthlyFinancePdf(
        context: Context,
        teacherName: String,
        monthKey: String,
        collectedAmount: Double,
        expenses: List<com.nexora.edu.data.TeacherExpense>,
        currency: String = "ج.م"
    ): Result<File> = runCatching {
        val doc = PdfDocument()
        val monthLabel = ArabicDateHelper.formatMonthArabic(monthKey)
        val monthExpenses = expenses.filter { it.monthKey == monthKey }
        val totalExpenses = monthExpenses.sumOf { it.amount }
        val netProfit = collectedAmount - totalExpenses

        var pageNum = 1
        var page = doc.startPage(PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageNum).create())
        var canvas = page.canvas

        drawHeaderBanner(
            canvas = canvas,
            title = "التقرير المالي الشهري وصافي الربح - $monthLabel",
            subtitle = "سري • خاص بالأستاذ ${teacherName.ifBlank { "المعلم" }} • تاريخ الإصدار: ${ArabicDateHelper.todayShortDate()}"
        )

        var y = 132f
        drawRoundedCard(canvas, MARGIN, y, PAGE_WIDTH - MARGIN, y + 96f, PARCHMENT_BG, BORDER_LIGHT)
        y = drawRtlLine(
            canvas,
            "إجمالي التحصيل من الاشتراكات: ${ArabicDateHelper.formatCurrency(collectedAmount, currency)}",
            y + 16f,
            13f,
            true,
            TEAL_DARK
        )
        y = drawRtlLine(
            canvas,
            "إجمالي المصروفات التشغيلية: ${ArabicDateHelper.formatCurrency(totalExpenses, currency)} (${monthExpenses.size} بند)",
            y + 8f,
            12.5f,
            true,
            RED_DUE
        )
        y = drawRtlLine(
            canvas,
            "صافي الربح الشهري: ${ArabicDateHelper.formatCurrency(netProfit, currency)}",
            y + 10f,
            15f,
            true,
            if (netProfit >= 0.0) GREEN_PAID else RED_DUE
        )
        y += 28f

        if (monthExpenses.isEmpty()) {
            drawRoundedCard(canvas, MARGIN, y, PAGE_WIDTH - MARGIN, y + 50f, Color.WHITE, BORDER_LIGHT)
            drawRtlLine(canvas, "لا توجد مصروفات مسجلة في شهر $monthLabel.", y + 16f, 12f, false, TEXT_MUTED)
        } else {
            y = drawRtlLine(canvas, "تفاصيل المصروفات التشغيلية:", y, 13f, true, TEAL_DARK) + 10f
            monthExpenses.forEachIndexed { idx, exp ->
                if (y > PAGE_HEIGHT - 90f) {
                    drawFooter(canvas, "صفحة $pageNum • التقرير المالي الشهري - منصة Nexora Edu")
                    doc.finishPage(page)
                    pageNum++
                    page = doc.startPage(PdfDocument.PageInfo.Builder(PAGE_WIDTH, PAGE_HEIGHT, pageNum).create())
                    canvas = page.canvas
                    y = 48f
                }
                val bg = if (idx % 2 == 0) Color.WHITE else PARCHMENT_BG
                drawRoundedCard(canvas, MARGIN, y, PAGE_WIDTH - MARGIN, y + 48f, bg, BORDER_LIGHT)
                drawRtlLine(
                    canvas,
                    "${idx + 1}. ${exp.title}  (${exp.categoryEnum.arabicLabel})",
                    y + 8f,
                    11.5f,
                    true,
                    TEXT_DARK
                )
                drawRtlLine(
                    canvas,
                    "المبلغ: ${ArabicDateHelper.formatCurrency(exp.amount, exp.currency)}   |   التاريخ: ${exp.expenseDateLabel}",
                    y + 26f,
                    10.5f,
                    true,
                    RED_DUE
                )
                y += 54f
            }
        }

        drawFooter(canvas, "صفحة $pageNum • تقرير مالي سري للمعلم - منصة Nexora Edu")
        doc.finishPage(page)

        val file = savePdfToCache(context, doc, "finance_summary_${monthKey}.pdf")
        sharePdfFile(context, file, "مشاركة التقرير المالي الشهري PDF")
        file
    }

    private fun drawHeaderBanner(canvas: Canvas, title: String, subtitle: String) {
        val headerPaint = Paint().apply {
            color = TEAL_DARK
            style = Paint.Style.FILL
            isAntiAlias = true
        }
        canvas.drawRect(0f, 0f, PAGE_WIDTH.toFloat(), 110f, headerPaint)

        val accentPaint = Paint().apply {
            color = AMBER_ACCENT
            style = Paint.Style.FILL
        }
        canvas.drawRect(0f, 106f, PAGE_WIDTH.toFloat(), 112f, accentPaint)

        drawRtlLine(canvas, title, 28f, 18f, true, Color.WHITE)
        drawRtlLine(canvas, subtitle, 62f, 11.5f, false, Color.parseColor("#E6F1F1"))
    }

    private fun drawRoundedCard(
        canvas: Canvas,
        left: Float,
        top: Float,
        right: Float,
        bottom: Float,
        fillColor: Int,
        strokeColor: Int
    ) {
        val rect = RectF(left, top, right, bottom)
        val fill = Paint().apply {
            color = fillColor
            style = Paint.Style.FILL
            isAntiAlias = true
        }
        val stroke = Paint().apply {
            color = strokeColor
            style = Paint.Style.STROKE
            strokeWidth = 1f
            isAntiAlias = true
        }
        canvas.drawRoundRect(rect, 10f, 10f, fill)
        canvas.drawRoundRect(rect, 10f, 10f, stroke)
    }

    private fun drawDivider(canvas: Canvas, y: Float) {
        val paint = Paint().apply {
            color = BORDER_LIGHT
            strokeWidth = 1f
        }
        canvas.drawLine(MARGIN + 12f, y, PAGE_WIDTH - MARGIN - 12f, y, paint)
    }

    private fun drawRtlLine(
        canvas: Canvas,
        text: String,
        y: Float,
        sizeSp: Float,
        bold: Boolean,
        color: Int
    ): Float {
        val paint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
            this.color = color
            this.textSize = sizeSp
            this.typeface = Typeface.create(Typeface.DEFAULT, if (bold) Typeface.BOLD else Typeface.NORMAL)
        }
        val safeWidth = (CONTENT_WIDTH - 24).coerceAtLeast(100)
        // Prefix with RLM (\u200F) so mixed Arabic + digits align naturally right-to-left
        val rtlText = "\u200F$text"
        val layout = StaticLayout.Builder
            .obtain(rtlText, 0, rtlText.length, paint, safeWidth)
            .setAlignment(Layout.Alignment.ALIGN_NORMAL)
            .setIncludePad(false)
            .build()
        canvas.save()
        canvas.translate(MARGIN + 12f, y)
        layout.draw(canvas)
        canvas.restore()
        return y + layout.height
    }

    private fun drawFooter(canvas: Canvas, text: String) {
        drawDivider(canvas, PAGE_HEIGHT - 44f)
        drawRtlLine(canvas, text, PAGE_HEIGHT - 34f, 9.5f, false, TEXT_MUTED)
    }

    private fun savePdfToCache(context: Context, doc: PdfDocument, fileName: String): File {
        val dir = File(context.cacheDir, "pdfs").apply { mkdirs() }
        val file = File(dir, fileName)
        FileOutputStream(file).use { out ->
            doc.writeTo(out)
        }
        doc.close()
        return file
    }

    private fun sharePdfFile(context: Context, file: File, chooserTitle: String) {
        val uri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            file
        )
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "application/pdf"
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
