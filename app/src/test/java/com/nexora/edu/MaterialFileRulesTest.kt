package com.nexora.edu

import com.nexora.edu.data.MaterialFileRules
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class MaterialFileRulesTest {
    private fun problem(text: String) = MaterialFileRules.pdfProblem(text.toByteArray(Charsets.ISO_8859_1))

    @Test
    fun `a plain pdf passes`() {
        assertNull(problem("%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n%%EOF"))
    }

    @Test
    fun `scripts, automatic actions and renamed files are refused as on the web`() {
        listOf(
            "%PDF-1.7\n<< /S /JavaScript /JS (app.alert(1)) >>",
            "%PDF-1.7\n<< /Type /Catalog /OpenAction 3 0 R >>",
            "%PDF-1.7\n<< /Type /Action /S /Launch >>",
            "<html><script>alert(1)</script></html>",
            ""
        ).forEach { assertNotNull(it, problem(it)) }
    }

    @Test
    fun `size limit is ten megabytes`() {
        val head = "%PDF-1.7\n".toByteArray()
        assertNull(MaterialFileRules.pdfProblem(head.copyOf(MaterialFileRules.MAX_PDF_BYTES)))
        assertEquals(MaterialFileRules.TOO_BIG, MaterialFileRules.pdfProblem(head.copyOf(MaterialFileRules.MAX_PDF_BYTES + 1)))
    }

    @Test
    fun `file names cannot leave the folder and are never empty`() {
        assertEquals("etc_passwd", MaterialFileRules.safeBaseName("../../etc/passwd.pdf"))
        assertEquals("unit_2", MaterialFileRules.safeBaseName("unit 2.pdf"))
        assertEquals("file", MaterialFileRules.safeBaseName("مذكرة الباب الثاني.pdf"))
        assertEquals(72, MaterialFileRules.safeBaseName("a".repeat(200) + ".pdf").length)
    }
}
