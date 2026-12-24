package com.nexora.edu.code_gen_export.common.utils

import android.content.Context
import androidx.compose.ui.graphics.Color as ComposeColor
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.core.content.ContextCompat

object FillRangesTextCompose {
    private fun parseComposeColor(context: Context, colorResId: Int): ComposeColor {
        val argb = ContextCompat.getColor(context, colorResId)
        return ComposeColor(argb)
    }

    @JvmStatic
    fun buildAnnotatedString(
        context: Context,
        text: String,
        ranges: List<FillRangeSpec>,
    ): AnnotatedString {
        val fallbackResId = FillRangesText.firstColorResId(ranges)
        if (!FillRangesText.rangesApply(text, ranges)) {
            return AnnotatedString(
                text,
                spanStyle = SpanStyle(color = parseComposeColor(context, fallbackResId)),
            )
        }
        return try {
            buildAnnotatedString {
                for (r in ranges) {
                    withStyle(SpanStyle(color = parseComposeColor(context, r.colorResId))) {
                        append(text.substring(r.start, r.end))
                    }
                }
            }
        } catch (_: Exception) {
            AnnotatedString(
                text,
                spanStyle = SpanStyle(color = parseComposeColor(context, fallbackResId)),
            )
        }
    }
}
