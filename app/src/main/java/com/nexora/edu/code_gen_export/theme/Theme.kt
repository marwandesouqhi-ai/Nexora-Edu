package com.nexora.edu.code_gen_export.theme

import androidx.compose.material3.ColorScheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.isSystemInDarkTheme

private val LightColors = lightColorScheme(

)

private val DarkColors = darkColorScheme(

)

@Composable
fun AppTheme(
    darkTheme: Boolean = androidx.compose.foundation.isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColors else LightColors,
        content = content
    )
}

val ColorScheme.color_121212: Color
    @Composable get() = if (isSystemInDarkTheme()) color_121212Dark else color_121212Light

val ColorScheme.color_222222: Color
    @Composable get() = if (isSystemInDarkTheme()) color_222222Dark else color_222222Light

val ColorScheme.color_d6592e: Color
    @Composable get() = if (isSystemInDarkTheme()) color_d6592eDark else color_d6592eLight

val ColorScheme.color_d85a30: Color
    @Composable get() = if (isSystemInDarkTheme()) color_d85a30Dark else color_d85a30Light

val ColorScheme.color_e5e5e5: Color
    @Composable get() = if (isSystemInDarkTheme()) color_e5e5e5Dark else color_e5e5e5Light

val ColorScheme.color_f_logout_button: Color
    @Composable get() = if (isSystemInDarkTheme()) color_f_logout_buttonDark else color_f_logout_buttonLight

val ColorScheme.color_f_user: Color
    @Composable get() = if (isSystemInDarkTheme()) color_f_userDark else color_f_userLight

val ColorScheme.color_ffffff: Color
    @Composable get() = if (isSystemInDarkTheme()) color_ffffffDark else color_ffffffLight

val ColorScheme.color_text_tv_coupon_management: Color
    @Composable get() = if (isSystemInDarkTheme()) color_text_tv_coupon_managementDark else color_text_tv_coupon_managementLight

val ColorScheme.color_text_tv_demo: Color
    @Composable get() = if (isSystemInDarkTheme()) color_text_tv_demoDark else color_text_tv_demoLight

val ColorScheme.color_text_tv_logout: Color
    @Composable get() = if (isSystemInDarkTheme()) color_text_tv_logoutDark else color_text_tv_logoutLight

val ColorScheme.color_text_tv_order_tracking: Color
    @Composable get() = if (isSystemInDarkTheme()) color_text_tv_order_trackingDark else color_text_tv_order_trackingLight

val ColorScheme.color_text_tv_product_footprint: Color
    @Composable get() = if (isSystemInDarkTheme()) color_text_tv_product_footprintDark else color_text_tv_product_footprintLight
