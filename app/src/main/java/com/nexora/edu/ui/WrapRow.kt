package com.nexora.edu.ui

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * A row that continues on the next line. Used instead of FlowRow, which crashes here: the app is compiled with
 * foundation 1.7 and ships 1.9, and FlowRow changed between them.
 */
@Composable
internal fun WrapRow(modifier: Modifier = Modifier, spacing: Dp = 6.dp, content: @Composable () -> Unit) {
    Layout(content, modifier) { measurables, constraints ->
        val gap = spacing.roundToPx()
        val spots = mutableListOf<Triple<Placeable, Int, Int>>()
        var x = 0
        var y = 0
        var lineHeight = 0
        measurables.forEach { m ->
            val p = m.measure(constraints.copy(minWidth = 0, minHeight = 0))
            if (x > 0 && x + p.width > constraints.maxWidth) {
                x = 0
                y += lineHeight
                lineHeight = 0
            }
            spots += Triple(p, x, y)
            x += p.width + gap
            lineHeight = maxOf(lineHeight, p.height)
        }
        val width = if (constraints.hasBoundedWidth) constraints.maxWidth else spots.maxOfOrNull { (p, left) -> left + p.width } ?: 0
        layout(width, (y + lineHeight).coerceAtLeast(constraints.minHeight)) {
            spots.forEach { (p, left, top) -> p.placeRelative(left, top) }
        }
    }
}
