package com.nexora.edu.code_gen_export.common.utils

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Point
import android.graphics.Rect
import android.os.Build
import android.view.View
import android.view.WindowManager
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.systemBars
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlin.math.max
import kotlin.math.min

/**
 * Screen design scaling (aligns with DesignScaleFrameLayout).
 *
 * Full screen ([forDesignItem] = false): wide / foldable screens letterbox so content
 * width = phoneLetterboxWidth * [wideWidthFactor] (default 1.0), unless
 * [fillDeviceWidth] is true. Root UI must use [contentWidthDp] as its width.
 * [designExtendToTop] / [designExtendToBottom] are kept for XML parity; Compose
 * roots keep Scaffold system-bar padding and scale against the safe height.
 *
 * Phone (smallestScreenWidthDp < 600) ignores [wideWidthFactor] / [fillDeviceWidth]
 * and always behaves as factor=1.0 + fillDeviceWidth=true.
 *
 * Item / overlay ([forDesignItem] = true): height uses [scaleH]; width follows
 * root letterbox (scaleH * factor) unless fill-width behavior applies.
 * Available size is the device/Activity screen (DisplayMetrics + window metrics),
 * not the Dialog/sheet LocalView root — same as DesignScaleFrameLayout designItem.
 * When [scaleWidthByHeight] is true (aligns with designItemScaleWidthByHeight),
 * item width uses scaleH (scaleW = scaleH).
 *
 * Available height (edge-to-edge):
 * - Full-window root (e.g. 3-button nav): use window minus system bars so scale
 *   matches Scaffold `innerPadding` and content is not too tall.
 * - Already-safe root / parent-padded: keep measured height — do not subtract
 *   insets again (too short).
 */
class ScreenScale(
    private val designWidth: Float,
    private val designHeight: Float,
    private val availableWidth: Float,
    private val availableHeight: Float,
    private val density: Float,
    private val forDesignItem: Boolean = false,
    private val wideWidthFactor: Float = DEFAULT_WIDE_WIDTH_FACTOR,
    private val fillDeviceWidth: Boolean = DEFAULT_FILL_DEVICE_WIDTH,
    private val scaleWidthByHeight: Boolean = false,
    val designExtendToTop: Boolean = DEFAULT_EXTEND_TO_TOP,
    val designExtendToBottom: Boolean = DEFAULT_EXTEND_TO_BOTTOM,
    private val smallestScreenWidthDp: Int = 0,
) {
    private val scaleW: Float
    private val scaleH: Float

    /** True when full-screen letterbox is active (tablet / unfolded foldable). */
    val isLetterboxed: Boolean

    /** Root content width in dp; must match the width [scaleW] is based on. */
    val contentWidthDp: Dp

    init {
        val rawScaleW = availableWidth / designWidth
        val rawScaleH = availableHeight / designHeight
        val phoneDevice = smallestScreenWidthDp < LARGE_SCREEN_SMALLEST_WIDTH_DP
        val fillWidth = phoneDevice || fillDeviceWidth
        val wideFactor = if (phoneDevice) 1.0f else wideWidthFactor
        if (forDesignItem) {
            scaleH = rawScaleH
            scaleW = if (scaleWidthByHeight) {
                scaleH
            } else if (fillWidth) {
                rawScaleW
            } else {
                scaleH * wideFactor
            }
            isLetterboxed = false
            contentWidthDp = (designWidth * scaleW / density).dp
        } else if (rawScaleW > rawScaleH) {
            scaleH = rawScaleH
            val phoneContentWidthPx = designWidth * scaleH
            val targetContentWidthPx = if (fillWidth) {
                availableWidth
            } else {
                min(availableWidth, phoneContentWidthPx * wideFactor)
            }
            scaleW = targetContentWidthPx / designWidth
            isLetterboxed = !fillWidth
            contentWidthDp = (targetContentWidthPx / density).dp
        } else {
            scaleW = rawScaleW
            scaleH = rawScaleH
            isLetterboxed = false
            contentWidthDp = (availableWidth / density).dp
        }
    }

    val Number.hdp: Dp get() = (toFloat() * scaleH / density).dp

    val Number.wdp: Dp get() = (toFloat() * scaleW / density).dp

    val Number.hsp: TextUnit get() = (toFloat() * scaleH / density).sp

    val Number.wsp: TextUnit get() = (toFloat() * scaleW / density).sp

    companion object {
        const val LARGE_SCREEN_SMALLEST_WIDTH_DP = 600
        /** Tablet / foldable width multiplier; 1.2f makes content 20% wider than phone letterbox width. */
        const val DEFAULT_WIDE_WIDTH_FACTOR = 1.2f
        /** Tablet / foldable fill-width flag; true makes content use the full device width. */
        const val DEFAULT_FILL_DEVICE_WIDTH = false
        /** Kept for XML attr parity; Compose roots use system-bar safe height. */
        const val DEFAULT_EXTEND_TO_TOP = false
        /** Kept for XML attr parity; Compose roots use system-bar safe height. */
        const val DEFAULT_EXTEND_TO_BOTTOM = false
    }
}

@Composable
fun rememberScreenScale(
    designWidth: Float,
    designHeight: Float,
    forDesignItem: Boolean = false,
    wideWidthFactor: Float = ScreenScale.DEFAULT_WIDE_WIDTH_FACTOR,
    fillDeviceWidth: Boolean = ScreenScale.DEFAULT_FILL_DEVICE_WIDTH,
    scaleWidthByHeight: Boolean = false,
    designExtendToTop: Boolean = ScreenScale.DEFAULT_EXTEND_TO_TOP,
    designExtendToBottom: Boolean = ScreenScale.DEFAULT_EXTEND_TO_BOTTOM,
): ScreenScale {
    val configuration = LocalConfiguration.current
    val densityState = LocalDensity.current
    val density = densityState.density
    val view = LocalView.current
    val rootView = view.rootView
    val lifecycleOwner = LocalLifecycleOwner.current
    val initialWindow = remember(rootView, view, configuration) {
        readWindowSizeAndInsets(view)
    }
    var rootWidthPx by remember(rootView, configuration) {
        mutableIntStateOf(if (rootView.width > 0) rootView.width else initialWindow.widthPx)
    }
    var rootHeightPx by remember(rootView, configuration) {
        mutableIntStateOf(if (rootView.height > 0) rootView.height else initialWindow.heightPx)
    }
    // Mutable so 3-button ↔ gesture (often no root size change) still refreshes scale.
    var viewInsetTopPx by remember(rootView, configuration) { mutableIntStateOf(initialWindow.insetTopPx) }
    var viewInsetBottomPx by remember(rootView, configuration) { mutableIntStateOf(initialWindow.insetBottomPx) }

    DisposableEffect(rootView, view) {
        fun syncRootSizeAndInsets() {
            val latest = readWindowSizeAndInsets(view)
            rootWidthPx = if (rootView.width > 0) rootView.width else latest.widthPx
            rootHeightPx = if (rootView.height > 0) rootView.height else latest.heightPx
            if (latest.hasInsets) {
                viewInsetTopPx = latest.insetTopPx
                viewInsetBottomPx = latest.insetBottomPx
            }
        }
        val listener = View.OnLayoutChangeListener { _, _, _, _, _, _, _, _, _ ->
            syncRootSizeAndInsets()
        }
        rootView.addOnLayoutChangeListener(listener)
        syncRootSizeAndInsets()
        onDispose {
            rootView.removeOnLayoutChangeListener(listener)
        }
    }

    // Settings → switch nav mode → back: root size often unchanged, so layout alone
    // will not recompose. Re-read insets on resume (post for dispatch after layout).
    // Do not install OnApplyWindowInsetsListener on LocalView — that would replace
    // Compose's listener; nested rememberScreenScale would also overwrite each other.
    DisposableEffect(lifecycleOwner, view) {
        fun syncInsets() {
            val bars = ViewCompat.getRootWindowInsets(view)
                ?.getInsets(WindowInsetsCompat.Type.systemBars())
            if (bars != null) {
                viewInsetTopPx = bars.top
                viewInsetBottomPx = bars.bottom
            }
        }
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                ViewCompat.requestApplyInsets(view)
                syncInsets()
                view.post { syncInsets() }
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
        }
    }

    // Compose WindowInsets drives recomposition when bars change; ViewCompat covers
    // early frames / call sites where Compose insets are still 0 (avoids content too tall).
    val composeInsetTopPx = WindowInsets.systemBars.getTop(densityState)
    val composeInsetBottomPx = WindowInsets.systemBars.getBottom(densityState)
    LaunchedEffect(composeInsetTopPx, composeInsetBottomPx, configuration) {
        val bars = ViewCompat.getRootWindowInsets(view)
            ?.getInsets(WindowInsetsCompat.Type.systemBars())
        if (bars != null) {
            viewInsetTopPx = bars.top
            viewInsetBottomPx = bars.bottom
        }
    }
    val systemBarTopPx = max(viewInsetTopPx, composeInsetTopPx)
    val systemBarBottomPx = max(viewInsetBottomPx, composeInsetBottomPx)

    // Re-read when root size changes (fold / multi-window / rotation).
    // designItem: prefer Activity window metrics so Dialog/sheet LocalView context
    // does not report the wrap-content overlay window as the designRoot basis.
    val metricsContext = remember(view, forDesignItem) {
        if (forDesignItem) view.context.findActivity() ?: view.context else view.context
    }
    val windowSize = remember(rootWidthPx, rootHeightPx, configuration, metricsContext) {
        readWindowSizePx(metricsContext)
    }
    val configurationWidthPx = configuration.screenWidthDp * density
    val configurationHeightPx = configuration.screenHeightDp * density
    // Prefer real root / window size over Configuration.screenHeightDp, which often
    // already excludes system decorations and causes double-subtraction with insets.
    // designItem (Dialog / BottomSheet / RV item): align DesignScaleFrameLayout —
    // width uses DisplayMetrics (device screen), never Dialog/sheet rootView width.
    // Otherwise usePlatformDefaultWidth=false wrap-content Dialog feeds rootWidthPx
    // back into scaleW and shrinks until the content is a thin line.
    val displayMetricsWidthPx = metricsContext.resources.displayMetrics.widthPixels
    val screenWidth = when {
        forDesignItem && displayMetricsWidthPx > 0 -> displayMetricsWidthPx.toFloat()
        rootWidthPx > 0 -> rootWidthPx.toFloat()
        else -> configurationWidthPx
    }
    val resolvedWindowHeightPx = when {
        windowSize.height() > 0 -> windowSize.height()
        !forDesignItem && rootHeightPx > 0 -> rootHeightPx
        else -> configurationHeightPx.toInt().coerceAtLeast(1)
    }
    val screenHeight = when {
        rootHeightPx > 0 -> rootHeightPx.toFloat()
        else -> resolvedWindowHeightPx.toFloat()
    }

    val availableHeight = resolveAvailableHeightPx(
        screenHeightPx = screenHeight,
        windowHeightPx = resolvedWindowHeightPx.toFloat(),
        systemBarTopPx = systemBarTopPx,
        systemBarBottomPx = systemBarBottomPx,
        forDesignItem = forDesignItem,
        designExtendToTop = designExtendToTop,
        designExtendToBottom = designExtendToBottom,
    )
    val availableWidth = max(1f, screenWidth)
    val smallestScreenWidthDp = configuration.smallestScreenWidthDp
    return remember(
        designWidth,
        designHeight,
        forDesignItem,
        wideWidthFactor,
        fillDeviceWidth,
        scaleWidthByHeight,
        designExtendToTop,
        designExtendToBottom,
        configuration,
        density,
        rootWidthPx,
        rootHeightPx,
        availableWidth,
        availableHeight,
        systemBarTopPx,
        systemBarBottomPx,
        smallestScreenWidthDp,
    ) {
        ScreenScale(
            designWidth = designWidth,
            designHeight = designHeight,
            availableWidth = availableWidth,
            availableHeight = availableHeight,
            density = density,
            forDesignItem = forDesignItem,
            wideWidthFactor = wideWidthFactor,
            fillDeviceWidth = fillDeviceWidth,
            scaleWidthByHeight = scaleWidthByHeight,
            designExtendToTop = designExtendToTop,
            designExtendToBottom = designExtendToBottom,
            smallestScreenWidthDp = smallestScreenWidthDp,
        )
    }
}

/**
 * Mirrors DesignScaleFrameLayout overlap / safe-height rules.
 *
 * Design items always use window safe height (same designRoot basis as the root).
 * Full-screen roots deduct system bars only when the measured height still looks
 * like the full window (edge-to-edge); already-safe heights are kept as-is.
 * Compose roots keep Scaffold system-bar padding, so full-screen roots scale
 * against the safe height instead of extending into system-bar overlap.
 */
private fun resolveAvailableHeightPx(
    screenHeightPx: Float,
    windowHeightPx: Float,
    systemBarTopPx: Int,
    systemBarBottomPx: Int,
    forDesignItem: Boolean,
    designExtendToTop: Boolean,
    designExtendToBottom: Boolean,
): Float {
    val effectiveTopPx = systemBarTopPx
    val effectiveBottomPx = systemBarBottomPx
    val windowSafeHeight = max(
        1f,
        windowHeightPx - effectiveTopPx - effectiveBottomPx,
    )
    if (forDesignItem) {
        return windowSafeHeight
    }
    if (systemBarTopPx == 0 && systemBarBottomPx == 0) {
        return max(1f, screenHeightPx)
    }
    // Full window (typical edge-to-edge + 3-button): deduct so scale matches
    // Scaffold systemBars padding — avoids content too tall.
    if (screenHeightPx >= windowHeightPx - 2f) {
        return windowSafeHeight
    }
    // Already at/below safe height: parent or platform already inset us.
    if (screenHeightPx <= windowSafeHeight + 2f) {
        return max(1f, screenHeightPx)
    }
    // Between safe and full: use safe height (usually nav bar still overlapping).
    return windowSafeHeight
}

private data class WindowSizeAndInsets(
    val widthPx: Int,
    val heightPx: Int,
    val insetTopPx: Int,
    val insetBottomPx: Int,
    val hasInsets: Boolean,
)

private fun readWindowSizeAndInsets(view: View): WindowSizeAndInsets {
    val bounds = readWindowSizePx(view.context)
    val bars = ViewCompat.getRootWindowInsets(view)
        ?.getInsets(WindowInsetsCompat.Type.systemBars())
    return WindowSizeAndInsets(
        widthPx = bounds.width().coerceAtLeast(1),
        heightPx = bounds.height().coerceAtLeast(1),
        insetTopPx = bars?.top ?: 0,
        insetBottomPx = bars?.bottom ?: 0,
        hasInsets = bars != null,
    )
}

/**
 * True window/frame bounds (includes system bars under edge-to-edge).
 * Prefer WindowMetrics over DisplayMetrics / Configuration sizes that may already
 * exclude the nav bar.
 */
@Suppress("DEPRECATION")
private fun readWindowSizePx(context: Context): Rect {
    val bounds = Rect()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
        val wm = context.getSystemService(WindowManager::class.java)
        if (wm != null) {
            bounds.set(wm.currentWindowMetrics.bounds)
            if (bounds.width() > 0 && bounds.height() > 0) return bounds
        }
    }
    val wm = context.getSystemService(Context.WINDOW_SERVICE) as? WindowManager
    val display = wm?.defaultDisplay
    if (display != null) {
        val realSize = Point()
        display.getRealSize(realSize)
        if (realSize.x > 0 && realSize.y > 0) {
            bounds.set(0, 0, realSize.x, realSize.y)
            return bounds
        }
    }
    return bounds
}

private fun Context.findActivity(): Activity? {
    var current: Context? = this
    while (current is ContextWrapper) {
        if (current is Activity) return current
        current = current.baseContext
    }
    return null
}
