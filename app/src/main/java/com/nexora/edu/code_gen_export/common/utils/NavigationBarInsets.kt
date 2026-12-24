package com.nexora.edu.code_gen_export.common.utils

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.Dp
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

@Composable
fun rememberNavigationBarBottomInsetDp(): Dp {
    val view = LocalView.current
    val density = LocalDensity.current
    var bottomPx by remember { mutableIntStateOf(0) }

    DisposableEffect(view) {
        ViewCompat.setOnApplyWindowInsetsListener(view) { _, windowInsets ->
            bottomPx = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
            windowInsets
        }
        ViewCompat.getRootWindowInsets(view)?.let { root ->
            bottomPx = root.getInsets(WindowInsetsCompat.Type.navigationBars()).bottom
        }
        ViewCompat.requestApplyInsets(view)
        onDispose {
            ViewCompat.setOnApplyWindowInsetsListener(view, null)
        }
    }

    return with(density) { bottomPx.toDp() }
}
