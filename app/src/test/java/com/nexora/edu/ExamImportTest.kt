package com.nexora.edu

import com.nexora.edu.data.ExamInfo
import com.nexora.edu.data.ExamNumbers
import com.nexora.edu.data.GoogleFormDraft
import com.nexora.edu.data.ImportInfo
import com.nexora.edu.data.SheetExam
import com.nexora.edu.data.SheetFile
import com.nexora.edu.util.ExamExcel
import com.nexora.edu.util.GoogleFormPicker
import com.nexora.edu.util.SimpleXlsx
import com.nexora.edu.util.XlsxException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [36])
class ExamImportTest {
    private fun refused(name: String, bytes: ByteArray): String =
        assertThrows(XlsxException::class.java) { ExamExcel.parse(name, bytes) }.message.orEmpty()

    private fun zip(vararg parts: Pair<String, ByteArray>): ByteArray = ByteArrayOutputStream().also { out ->
        ZipOutputStream(out).use { z -> parts.forEach { (n, b) -> z.putNextEntry(ZipEntry(n)); z.write(b); z.closeEntry() } }
    }.toByteArray()

    @Test
    fun `an Excel file is read by its column titles`() {
        val parsed = ExamExcel.parse("a.xlsx", javaClass.getResourceAsStream("/exam-questions.xlsx")!!.readBytes())
        assertEquals(1, parsed.skippedExamples)
        val (mcq, tf, short, formula, broken) = parsed.rows
        assertEquals(listOf(3, 4, 5, 7, 8), parsed.rows.map { it.rowNumber })

        assertEquals(listOf("القاهرة", "أسوان"), mcq.options)
        assertEquals("أسوان", mcq.correctAnswer)
        assertEquals(2.5, mcq.points, 0.0)
        assertEquals("الشمس نجم", tf.prompt)
        assertEquals("tf" to "صح", tf.type to tf.correctAnswer)
        assertEquals("42", short.correctAnswer)
        assertEquals(listOf("اثنان وأربعون", "٤٢", "42.0"), short.acceptedAnswers)
        assertTrue((parsed.rows.take(3)).all { it.errors.isEmpty() })

        // a formula is never taken as an answer
        assertEquals(listOf("الإجابة الصحيحة فارغة"), formula.errors)
        assertEquals(3, broken.errors.size) // same option twice, "د" is empty, zero points
    }

    @Test
    fun `the template opens and holds examples only`() {
        val file = File("build/tmp/exam-template.xlsx").apply { parentFile!!.mkdirs() }
        SimpleXlsx.write(file, ExamExcel.templateSheets())
        assertTrue(refused("t.xlsx", file.readBytes()).contains("أمثلة"))
    }

    @Test
    fun `files that are not a safe question file are refused`() {
        assertTrue(refused("a.csv", ByteArray(5)).contains(".xlsx"))
        assertTrue(refused("a.xlsx", "not a zip, only some text here".toByteArray()).contains("سليم"))
        assertTrue(refused("a.xlsx", zip("xl/vbaProject.bin" to ByteArray(9))).contains("ماكرو"))
        assertTrue(refused("a.xlsx", zip("xl/big.xml" to ByteArray(16 * 1024 * 1024))).contains("فك الضغط"))
        val other = File.createTempFile("other", ".xlsx").also { SimpleXlsx.write(it, listOf(listOf("الاسم", "الدرجة"), listOf("علي", "5"))) }
        assertTrue(refused("a.xlsx", other.readBytes()).contains("الأعمدة الناقصة"))
    }

    @Test
    fun `a typed question is checked like an imported one`() {
        val options = listOf("5", "", "7", "")
        assertEquals("7", ExamExcel.question(0, "mcq", "س", options, "ج").correctAnswer)
        assertEquals("7", ExamExcel.question(0, "mcq", "س", options, "7").correctAnswer)
        assertEquals(1, ExamExcel.question(0, "mcq", "س", options, "ب").errors.size)
        assertEquals("خطأ", ExamExcel.question(0, "tf", "س", emptyList(), "غلط").correctAnswer)
        assertEquals(1, ExamExcel.question(0, "essay", "س", emptyList(), "", pointsText = "-1").errors.size)
    }

    @Test
    fun `an imported question is written with the fields the site uses`() {
        val q = ExamExcel.question(2, "أكمل", " س ", emptyList(), "باريس", "Paris|Paris")
        val doc = q.toDoc("T1", ImportInfo("جغرافيا", " عواصم ", "", "easy"))
        assertEquals("عواصم", doc["topic"])
        assertEquals(listOf("Paris"), doc["acceptedAnswers"])
        listOf("group", "options", "explanation").forEach { assertNull(doc[it]) }
    }

    @Test
    fun `the answer key must be complete and match the choices`() {
        var rows = SheetExam.resize(emptyList(), 3, "2")
        assertEquals("حدد الإجابة الصحيحة لكل الأسئلة (ناقص 3)", SheetExam.problem(rows))
        rows = listOf(rows[0].copy(correct = "د"), rows[1].copy(type = "tf", correct = "خطأ"), rows[2].copy(correct = "أ", points = "٠٫٥"))
        assertNull(SheetExam.problem(rows))
        assertEquals(4.5, SheetExam.total(rows), 0.0)
        // the fourth choice is gone, so its answer is asked for again; true/false stays
        assertEquals(listOf("", "خطأ", "أ"), SheetExam.fitOptions(rows, 3).map { it.correct })
        assertEquals("درجة السؤال 1 غير صحيحة", SheetExam.problem(listOf(rows[0].copy(points = "0"))))
        assertEquals(rows, SheetExam.resize(SheetExam.resize(rows, 5, "1"), 3, "1"))
    }

    @Test
    fun `a paper exam is stored like the website's`() {
        val rows = listOf(SheetExam.Row(correct = "ب", points = "2"), SheetExam.Row("tf", "صح", "1"))
        val file = SheetFile("https://x/p.webp", "exam_files/T1/e/p01_ab.webp", "p.webp", "image/webp")
        val doc = SheetExam.toDoc("T1", ExamInfo(" شهر ", null, 45), "علوم", listOf(file), rows, 3)
        assertEquals(listOf("شهر", 3.0, "sheet", 45), listOf("title", "totalPoints", "mode", "durationMinutes").map(doc::get))
        assertEquals(
            listOf(
                mapOf("id" to "s1", "number" to 1, "type" to "mcq", "options" to listOf("أ", "ب", "ج"), "correctAnswer" to "ب", "points" to 2.0),
                mapOf("id" to "s2", "number" to 2, "type" to "tf", "options" to emptyList<String>(), "correctAnswer" to "صح", "points" to 1.0)
            ),
            doc["sheetItems"]
        )
        assertEquals(file, SheetFile.of((doc["sheetFiles"] as List<*>).single()))
        assertNull(SheetFile.of(mapOf("url" to "http://x")))
        assertEquals("exam_files/T1/e/p10_ab.pdf", SheetExam.filePath("T1", "e", 9, "ab", "pdf"))
    }

    @Test
    fun `durations are whole minutes up to ten hours`() {
        assertEquals(45, ExamNumbers.minutes("٤٥"))
        listOf("", "60", "600").forEach { assertNull(ExamNumbers.durationProblem(it)) }
        listOf("0", "601", "5.5", "x").forEach { assertTrue(ExamNumbers.durationProblem(it) != null) }
    }

    @Test
    fun `questions of a Google form wait for their missing answers`() {
        val draft = GoogleFormDraft.of(
            mapOf(
                "title" to "اختبار", "skipped" to 2, "notices" to listOf("ن"),
                "questions" to listOf(
                    mapOf("type" to "mcq", "prompt" to "س", "options" to listOf("1", "2"), "correctAnswer" to "", "points" to 3, "acceptedAnswers" to null),
                    mapOf("type" to "essay", "prompt" to "س", "options" to null, "correctAnswer" to "", "points" to 1.0, "explanation" to null)
                )
            )
        )
        assertEquals("اختبار" to 2, draft.title to draft.skipped)
        val (mcq, essay) = draft.questions
        assertEquals("اختر الإجابة الصحيحة", GoogleFormDraft.problem(mcq))
        assertNull(GoogleFormDraft.problem(mcq.copy(correctAnswer = "2")))
        assertNull(GoogleFormDraft.problem(essay))
        assertEquals("" to 3.0, essay.explanation to mcq.points)
    }

    @Test
    fun `only the edit link of a form is accepted`() {
        val id = "1AbC_def-ghijklmnop"
        listOf("https://docs.google.com/forms/d/$id/edit", "https://docs.google.com/forms/u/1/d/$id/edit#x", " $id ").forEach {
            assertEquals(id, GoogleFormPicker.formIdFromLink(it))
        }
        listOf("https://docs.google.com/forms/d/e/$id/viewform", "https://forms.gle/abc", "https://example.com").forEach {
            assertThrows(IllegalArgumentException::class.java) { GoogleFormPicker.formIdFromLink(it) }
        }
    }
}
