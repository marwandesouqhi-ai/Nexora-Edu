package com.nexora.edu.code_gen_export.common.utils

import android.content.Context

/**
 * Converts dp to device pixels (design px from Figma is treated as dp).
 * Used for RecyclerView spacing, padding, etc.
 */
object DensityUtils {

    /** @return px after converting dp */
    @JvmStatic
    fun dpToPx(context: Context, dp: Float): Int =
        (dp * context.resources.displayMetrics.density).toInt()

    /**
     * Converts a percentage of screen width to px (when RecyclerView XML comments use % of root frame width, resolved at runtime from screen width).
     * @param percentOfScreenWidth e.g. 2.5f means 2.5%
     */
    @JvmStatic
    fun percentOfScreenWidthToPx(context: Context, percentOfScreenWidth: Float): Int {
        val w = context.resources.displayMetrics.widthPixels
        return (w * (percentOfScreenWidth / 100f)).toInt()
    }
}
