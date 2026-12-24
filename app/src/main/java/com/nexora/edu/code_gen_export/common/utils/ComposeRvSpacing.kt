package com.nexora.edu.code_gen_export.common.utils

import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/**
 * Lazy list item spacing: same as Kotlin+XML ItemDecoration —
 * [DensityUtils.dpToPx] to px, then convert to [Dp] for [Arrangement.spacedBy].
 */
@Composable
fun dpToPxToDp(designDp: Float): Dp {
    val context = LocalContext.current
    return with(LocalDensity.current) {
        (DensityUtils.dpToPx(context, designDp) / density).dp
    }
}

/**
 * Aligns with [DensityUtils.percentOfScreenWidthToPx], then converts to [Dp]
 * (when RecyclerView XML comments use % of root frame width).
 */
@Composable
fun percentOfScreenWidthToDp(percent: Float): Dp {
    val context = LocalContext.current
    return with(LocalDensity.current) {
        (DensityUtils.percentOfScreenWidthToPx(context, percent) / density).dp
    }
}
