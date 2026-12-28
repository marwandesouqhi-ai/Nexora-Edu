package com.nexora.edu.util

import android.util.Xml
import org.xmlpull.v1.XmlPullParser
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.math.BigDecimal
import java.util.zip.ZipInputStream

/** Its message is written for the teacher. */
class XlsxException(message: String) : Exception(message)

/** Reads the text of one sheet of an .xlsx file. Cells are keyed by row and column, both from 1. Formulas read as empty. */
internal object XlsxReader {
    private const val MAX_ENTRIES = 200
    private const val MAX_UNZIPPED = 15 * 1024 * 1024
    private const val BAD = "الملف ليس ملف Excel (.xlsx) سليم."

    fun read(bytes: ByteArray, preferredSheet: String): Map<Int, Map<Int, String>> = try {
        val parts = unzip(bytes)
        val path = sheetPath(parts, preferredSheet) ?: throw XlsxException("الملف لا يحتوي على أي ورقة.")
        val shared = parts["xl/sharedStrings.xml"]?.let(::sharedStrings).orEmpty()
        cells(parts[path] ?: throw XlsxException(BAD), shared)
    } catch (e: XlsxException) {
        throw e
    } catch (_: Exception) {
        throw XlsxException("تعذر قراءة الملف. تأكد أنه ملف .xlsx سليم، أو نزّل القالب وأعد المحاولة.")
    }

    /** The real inflated size is counted, so a small file cannot unpack into something huge. */
    private fun unzip(bytes: ByteArray): Map<String, ByteArray> {
        if (bytes.size < 22 || bytes[0] != 'P'.code.toByte() || bytes[1] != 'K'.code.toByte()) throw XlsxException(BAD)
        val parts = HashMap<String, ByteArray>()
        var entries = 0
        var total = 0
        val buffer = ByteArray(8192)
        try {
            ZipInputStream(ByteArrayInputStream(bytes)).use { zip ->
                while (true) {
                    val entry = zip.nextEntry ?: break
                    if (++entries > MAX_ENTRIES) throw XlsxException(BAD)
                    if (entry.name.contains("vbaProject", ignoreCase = true)) throw XlsxException("الملف يحتوي على ماكرو وتم رفضه.")
                    val wanted = entry.name.startsWith("xl/") && (entry.name.endsWith(".xml") || entry.name.endsWith(".rels"))
                    val out = ByteArrayOutputStream()
                    while (true) {
                        val n = zip.read(buffer)
                        if (n < 0) break
                        total += n
                        if (total > MAX_UNZIPPED) throw XlsxException("الملف كبير بشكل غير طبيعي بعد فك الضغط وتم رفضه.")
                        if (wanted) out.write(buffer, 0, n)
                    }
                    if (wanted) parts[entry.name] = out.toByteArray()
                }
            }
        } catch (_: IOException) {
            throw XlsxException(BAD)
        }
        if (parts.isEmpty()) throw XlsxException(BAD)
        return parts
    }

    private fun sheetPath(parts: Map<String, ByteArray>, preferred: String): String? {
        val sheets = mutableListOf<Pair<String, String>>()
        walk(parts["xl/workbook.xml"] ?: throw XlsxException(BAD)) { p ->
            if (p.eventType == XmlPullParser.START_TAG && p.tag() == "sheet") {
                val id = (0 until p.attributeCount).firstOrNull { p.getAttributeName(it).substringAfter(':') == "id" }
                if (id != null) sheets += p.getAttributeValue(null, "name").orEmpty() to p.getAttributeValue(id)
            }
        }
        val targets = HashMap<String, String>()
        parts["xl/_rels/workbook.xml.rels"]?.let { rels ->
            walk(rels) { p ->
                if (p.eventType == XmlPullParser.START_TAG && p.tag() == "Relationship") {
                    targets[p.getAttributeValue(null, "Id").orEmpty()] = p.getAttributeValue(null, "Target").orEmpty()
                }
            }
        }
        val chosen = sheets.firstOrNull { it.first.trim() == preferred } ?: sheets.firstOrNull() ?: return null
        val target = targets[chosen.second] ?: return null
        return if (target.startsWith("/")) target.drop(1) else "xl/$target"
    }

    private fun sharedStrings(xml: ByteArray): List<String> {
        val out = ArrayList<String>()
        val text = StringBuilder()
        var inText = false
        var inPhonetic = false
        walk(xml) { p ->
            when (p.eventType) {
                XmlPullParser.START_TAG -> when (p.tag()) {
                    "si" -> text.setLength(0)
                    "t" -> inText = !inPhonetic
                    "rPh" -> inPhonetic = true
                }
                XmlPullParser.TEXT -> if (inText) text.append(p.text)
                XmlPullParser.END_TAG -> when (p.tag()) {
                    "si" -> out += text.toString()
                    "t" -> inText = false
                    "rPh" -> inPhonetic = false
                }
            }
        }
        return out
    }

    private fun cells(xml: ByteArray, shared: List<String>): Map<Int, Map<Int, String>> {
        val rows = sortedMapOf<Int, MutableMap<Int, String>>()
        var row = 0
        var column = 0
        var type = ""
        var formula = false
        var reading = false
        val text = StringBuilder()
        walk(xml) { p ->
            when (p.eventType) {
                XmlPullParser.START_TAG -> when (p.tag()) {
                    "row" -> {
                        row = p.getAttributeValue(null, "r")?.toIntOrNull() ?: (row + 1)
                        column = 0
                    }
                    "c" -> {
                        column = p.getAttributeValue(null, "r")?.let(::columnOf) ?: (column + 1)
                        type = p.getAttributeValue(null, "t").orEmpty()
                        formula = false
                        text.setLength(0)
                    }
                    "f" -> formula = true
                    "v", "t" -> reading = true
                }
                XmlPullParser.TEXT -> if (reading) text.append(p.text)
                XmlPullParser.END_TAG -> when (p.tag()) {
                    "v", "t" -> reading = false
                    "c" -> {
                        val value = if (formula) "" else clean(valueOf(type, text.toString(), shared))
                        if (value.isNotEmpty()) rows.getOrPut(row) { HashMap() }[column] = value
                    }
                }
            }
        }
        return rows
    }

    private fun valueOf(type: String, raw: String, shared: List<String>): String = when (type) {
        "s" -> raw.trim().toIntOrNull()?.let(shared::getOrNull).orEmpty()
        "b" -> if (raw.trim() == "1") "true" else "false"
        "e" -> ""
        "inlineStr", "str" -> raw
        else -> if (raw.contains('E', ignoreCase = true)) runCatching { BigDecimal(raw.trim()).toPlainString() }.getOrDefault(raw) else raw
    }

    /** Control characters, zero-width characters and direction overrides become spaces. */
    fun clean(text: String): String = text
        .replace(Regex("[\\u0000-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFEFF]"), " ")
        .trim()

    private fun columnOf(ref: String): Int? =
        ref.takeWhile { it in 'A'..'Z' }.takeIf { it.length in 1..3 }?.fold(0) { n, c -> n * 26 + (c - 'A' + 1) }

    private fun XmlPullParser.tag(): String = name.substringAfter(':')

    private inline fun walk(xml: ByteArray, onEvent: (XmlPullParser) -> Unit) {
        val parser = Xml.newPullParser()
        parser.setInput(ByteArrayInputStream(xml), null)
        while (parser.next() != XmlPullParser.END_DOCUMENT) onEvent(parser)
    }
}
