package com.nexora.edu.code_gen_export.common.utils

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.sp
import kotlin.math.max

/** Shrink maxWidth slightly during measure to avoid clipping the last glyph due to TextMeasurer bounds error. */
private fun slackConstraints(c: Constraints): Constraints {
    if (!c.hasBoundedWidth) return c
    val slackW = max(c.minWidth, c.maxWidth - 4)
    return Constraints(
        minWidth = c.minWidth,
        maxWidth = slackW,
        minHeight = c.minHeight,
        maxHeight = c.maxHeight,
    )
}

/** Merge the same style as the Text() below before measuring; otherwise bold text may measure wider than rendered. */
private fun measurementStyle(
    base: TextStyle,
    fontSize: TextUnit,
    fontWeight: FontWeight?,
    fontStyle: FontStyle?,
    fontFamily: FontFamily?,
    textAlign: TextAlign?,
): TextStyle {
    var s = base.copy(fontSize = fontSize)
    fontWeight?.let { s = s.copy(fontWeight = it) }
    fontStyle?.let { s = s.copy(fontStyle = it) }
    fontFamily?.let { s = s.copy(fontFamily = it) }
    textAlign?.let { s = s.copy(textAlign = it) }
    return s
}

private fun findBestFontSize(
    text: String,
    maxFontSize: TextUnit,
    minFontSize: TextUnit,
    stepGranularity: TextUnit,
    style: TextStyle,
    fontWeight: FontWeight?,
    fontStyle: FontStyle?,
    fontFamily: FontFamily?,
    textAlign: TextAlign?,
    maxLines: Int,
    constraints: Constraints,
    textMeasurer: TextMeasurer,
): TextUnit {
    val c = slackConstraints(constraints)
    var current = maxFontSize
    while (true) {
        val mStyle = measurementStyle(style, current, fontWeight, fontStyle, fontFamily, textAlign)
        val result = textMeasurer.measure(
            text = text,
            style = mStyle,
            maxLines = maxLines,
            constraints = c,
        )
        if (!result.hasVisualOverflow) return current
        if (current.value <= minFontSize.value) break
        val next = (current.value - stepGranularity.value).sp
        current = if (next.value < minFontSize.value) minFontSize else next
    }
    return minFontSize
}

private fun findBestFontSize(
    text: AnnotatedString,
    maxFontSize: TextUnit,
    minFontSize: TextUnit,
    stepGranularity: TextUnit,
    style: TextStyle,
    fontWeight: FontWeight?,
    fontStyle: FontStyle?,
    fontFamily: FontFamily?,
    textAlign: TextAlign?,
    maxLines: Int,
    constraints: Constraints,
    textMeasurer: TextMeasurer,
): TextUnit {
    val c = slackConstraints(constraints)
    var current = maxFontSize
    while (true) {
        val mStyle = measurementStyle(style, current, fontWeight, fontStyle, fontFamily, textAlign)
        val result = textMeasurer.measure(
            text = text,
            style = mStyle,
            maxLines = maxLines,
            constraints = c,
        )
        if (!result.hasVisualOverflow) return current
        if (current.value <= minFontSize.value) break
        val next = (current.value - stepGranularity.value).sp
        current = if (next.value < minFontSize.value) minFontSize else next
    }
    return minFontSize
}

@Composable
fun AutoSizeText(
    text: String,
    modifier: Modifier = Modifier,
    contentAlignment: Alignment = Alignment.TopStart,
    maxFontSize: TextUnit = TextUnit.Unspecified,
    minFontSize: TextUnit = 1.sp,
    stepGranularity: TextUnit = 1.sp,
    color: Color = Color.Unspecified,
    fontWeight: FontWeight? = null,
    fontStyle: FontStyle? = null,
    fontFamily: FontFamily? = null,
    textAlign: TextAlign? = null,
    maxLines: Int = Int.MAX_VALUE,
    style: TextStyle = LocalTextStyle.current,
) {
    val resolvedMax = if (maxFontSize == TextUnit.Unspecified) {
        style.fontSize.takeIf { it != TextUnit.Unspecified } ?: 14.sp
    } else maxFontSize

    val textMeasurer = rememberTextMeasurer()

    BoxWithConstraints(
        modifier = modifier,
        contentAlignment = contentAlignment
    ) {
        val boxConstraints = constraints
        val bestSize = remember(
            text,
            resolvedMax,
            minFontSize,
            stepGranularity,
            style,
            fontWeight,
            fontStyle,
            fontFamily,
            textAlign,
            maxLines,
            boxConstraints.maxWidth,
            boxConstraints.maxHeight,
            contentAlignment,
        ) {
            findBestFontSize(
                text,
                resolvedMax,
                minFontSize,
                stepGranularity,
                style,
                fontWeight,
                fontStyle,
                fontFamily,
                textAlign,
                maxLines,
                boxConstraints,
                textMeasurer,
            )
        }
        Text(
            text = text,
            modifier = Modifier.wrapContentSize(contentAlignment),
            color = color,
            fontSize = bestSize,
            fontWeight = fontWeight,
            fontStyle = fontStyle,
            fontFamily = fontFamily,
            textAlign = textAlign,
            maxLines = maxLines,
            overflow = TextOverflow.Clip,
            style = style,
        )
    }
}

@Composable
fun AutoSizeText(
    text: AnnotatedString,
    modifier: Modifier = Modifier,
    contentAlignment: Alignment = Alignment.TopStart,
    maxFontSize: TextUnit = TextUnit.Unspecified,
    minFontSize: TextUnit = 1.sp,
    stepGranularity: TextUnit = 1.sp,
    fontWeight: FontWeight? = null,
    fontStyle: FontStyle? = null,
    fontFamily: FontFamily? = null,
    textAlign: TextAlign? = null,
    maxLines: Int = Int.MAX_VALUE,
    style: TextStyle = LocalTextStyle.current,
) {
    val resolvedMax = if (maxFontSize == TextUnit.Unspecified) {
        style.fontSize.takeIf { it != TextUnit.Unspecified } ?: 14.sp
    } else maxFontSize

    val textMeasurer = rememberTextMeasurer()

    BoxWithConstraints(
        modifier = modifier,
        contentAlignment = contentAlignment
    ) {
        val boxConstraints = constraints
        val bestSize = remember(
            text,
            resolvedMax,
            minFontSize,
            stepGranularity,
            style,
            fontWeight,
            fontStyle,
            fontFamily,
            textAlign,
            maxLines,
            boxConstraints.maxWidth,
            boxConstraints.maxHeight,
            contentAlignment,
        ) {
            findBestFontSize(
                text,
                resolvedMax,
                minFontSize,
                stepGranularity,
                style,
                fontWeight,
                fontStyle,
                fontFamily,
                textAlign,
                maxLines,
                boxConstraints,
                textMeasurer,
            )
        }
        Text(
            text = text,
            modifier = Modifier.wrapContentSize(contentAlignment),
            fontSize = bestSize,
            fontWeight = fontWeight,
            fontStyle = fontStyle,
            fontFamily = fontFamily,
            textAlign = textAlign,
            maxLines = maxLines,
            overflow = TextOverflow.Clip,
            style = style,
        )
    }
}

@Composable
fun AutoSizeBasicTextField(
    value: String,
    onValueChange: (String) -> Unit,
    modifier: Modifier = Modifier,
    hint: String = "",
    contentAlignment: Alignment = Alignment.CenterStart,
    maxFontSize: TextUnit = TextUnit.Unspecified,
    minFontSize: TextUnit = 1.sp,
    stepGranularity: TextUnit = 1.sp,
    textColor: Color = Color.Black,
    hintColor: Color = Color(0xFFC4C4C4),
    style: TextStyle = LocalTextStyle.current,
) {
    val resolvedMax = if (maxFontSize == TextUnit.Unspecified) {
        style.fontSize.takeIf { it != TextUnit.Unspecified } ?: 14.sp
    } else maxFontSize

    val textMeasurer = rememberTextMeasurer()

    BoxWithConstraints(
        modifier = modifier,
        contentAlignment = contentAlignment
    ) {
        val boxConstraints = constraints
        val measureText = value.ifEmpty { hint }
        val bestSize = remember(
            measureText,
            resolvedMax,
            minFontSize,
            stepGranularity,
            style,
            boxConstraints.maxWidth,
            boxConstraints.maxHeight,
            contentAlignment,
        ) {
            findBestFontSize(
                measureText,
                resolvedMax,
                minFontSize,
                stepGranularity,
                style,
                null,
                null,
                null,
                null,
                Int.MAX_VALUE,
                boxConstraints,
                textMeasurer,
            )
        }
        BasicTextField(
            value = value,
            onValueChange = onValueChange,
            modifier = Modifier.fillMaxSize(),
            singleLine = false,
            textStyle = style.copy(color = textColor, fontSize = bestSize),
            cursorBrush = SolidColor(textColor),
            decorationBox = { innerTextField ->
                Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = contentAlignment
                ) {
                    if (value.isEmpty() && hint.isNotEmpty()) {
                        Text(
                            text = hint,
                            color = hintColor,
                            fontSize = bestSize,
                            style = style,
                        )
                    }
                    innerTextField()
                }
            }
        )
    }
}
