package com.nexora.edu.code_gen_export.common.utils

import android.content.Context
import android.text.Spannable
import android.text.SpannableString
import android.text.style.ForegroundColorSpan
import androidx.core.content.ContextCompat

data class FillRangeSpec(
    val start: Int,
    val end: Int,
    val colorResId: Int,
)

object FillRangesText {
    @JvmStatic
    fun designLengthFrom(ranges: List<FillRangeSpec>): Int =
        ranges.maxOfOrNull { it.end } ?: 0

    @JvmStatic
    fun rangesApply(text: CharSequence, ranges: List<FillRangeSpec>): Boolean {
        if (ranges.isEmpty()) return false
        val designLength = designLengthFrom(ranges)
        if (text.length != designLength) return false
        for (r in ranges) {
            if (r.start < 0 || r.end <= r.start || r.end > text.length) return false
        }
        return designLength == text.length
    }

    @JvmStatic
    fun firstColorResId(ranges: List<FillRangeSpec>): Int =
        ranges.firstOrNull()?.colorResId ?: 0

    @JvmStatic
    fun toSpannable(
        context: Context,
        text: CharSequence,
        ranges: List<FillRangeSpec>,
    ): CharSequence {
        val s = text.toString()
        val fallbackResId = firstColorResId(ranges)
        if (!rangesApply(s, ranges)) {
            val span = SpannableString(s)
            span.setSpan(
                ForegroundColorSpan(ContextCompat.getColor(context, fallbackResId)),
                0,
                s.length,
                Spannable.SPAN_EXCLUSIVE_EXCLUSIVE,
            )
            return span
        }
        return try {
            val span = SpannableString(s)
            for (r in ranges) {
                span.setSpan(
                    ForegroundColorSpan(ContextCompat.getColor(context, r.colorResId)),
                    r.start,
                    r.end,
                    Spannable.SPAN_EXCLUSIVE_EXCLUSIVE,
                )
            }
            span
        } catch (_: Exception) {
            val span = SpannableString(s)
            span.setSpan(
                ForegroundColorSpan(ContextCompat.getColor(context, fallbackResId)),
                0,
                s.length,
                Spannable.SPAN_EXCLUSIVE_EXCLUSIVE,
            )
            span
        }
    }
}
