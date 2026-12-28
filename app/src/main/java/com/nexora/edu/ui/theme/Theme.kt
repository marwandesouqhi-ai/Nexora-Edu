package com.nexora.edu.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp

val LocalIsDarkTheme = staticCompositionLocalOf { false }

private val NexoraLightColorScheme = lightColorScheme(
    primary = RoyalBlue,
    onPrimary = Color.White,
    primaryContainer = RoyalBlueContainer,
    onPrimaryContainer = OnRoyalBlueContainer,
    secondary = NexoraCyan,
    onSecondary = Color.White,
    secondaryContainer = NexoraCyanContainer,
    onSecondaryContainer = OnNexoraCyanContainer,
    tertiary = Terracotta,
    onTertiary = Color.White,
    tertiaryContainer = TerracottaContainer,
    onTertiaryContainer = OnTerracottaContainer,
    background = ParchmentBg,
    onBackground = InkDark,
    surface = ParchmentBg,
    onSurface = InkDark,
    surfaceVariant = LinenSurface,
    onSurfaceVariant = InkMuted,
    surfaceContainerLowest = PaperWhite,
    surfaceContainerLow = LinenSurface,
    surfaceContainer = SandSurfaceHigh,
    surfaceContainerHigh = Color(0xFFDCE5EE),
    outline = WarmBorder,
    outlineVariant = WarmDivider,
    error = StatusDangerFg,
    onError = Color.White,
    errorContainer = StatusDangerBg,
    onErrorContainer = Color(0xFF991B1B)
)

private val NexoraDarkColorScheme = darkColorScheme(
    primary = RoyalBlueLight,
    onPrimary = Color(0xFF0A0F1C),
    primaryContainer = RoyalBlueDarkContainer,
    onPrimaryContainer = OnRoyalBlueDarkContainer,
    secondary = NexoraCyanDark,
    onSecondary = Color(0xFF042F3A),
    secondaryContainer = NexoraCyanContainerDark,
    onSecondaryContainer = Color(0xFFBAE6FD),
    tertiary = Color(0xFF38BDF8),
    onTertiary = Color(0xFF082F49),
    tertiaryContainer = StatusInfoBgDark,
    onTertiaryContainer = Color(0xFFBAE6FD),
    background = ObsidianBg,
    onBackground = IvoryLight,
    surface = ObsidianBg,
    onSurface = IvoryLight,
    surfaceVariant = SlateSurface,
    onSurfaceVariant = IvoryMuted,
    surfaceContainerLowest = SlateSurface,
    surfaceContainerLow = SlateSurfaceHigh,
    surfaceContainer = Color(0xFF243447),
    surfaceContainerHigh = Color(0xFF2C3E55),
    outline = DarkBorder,
    outlineVariant = Color(0xFF1F2E3D),
    error = StatusDangerFgDark,
    onError = Color(0xFF450A0A),
    errorContainer = StatusDangerBgDark,
    onErrorContainer = Color(0xFFFECACA)
)

val FaslyShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(14.dp),
    large = RoundedCornerShape(18.dp),
    extraLarge = RoundedCornerShape(24.dp)
)

@Composable
fun adaptiveSuccessColors(): Pair<Color, Color> =
    if (LocalIsDarkTheme.current) StatusSuccessBgDark to StatusSuccessFgDark
    else StatusSuccessBg to StatusSuccessFg

@Composable
fun adaptiveWarningColors(): Pair<Color, Color> =
    if (LocalIsDarkTheme.current) StatusWarningBgDark to StatusWarningFgDark
    else StatusWarningBg to StatusWarningFg

@Composable
fun adaptiveDangerColors(): Pair<Color, Color> =
    if (LocalIsDarkTheme.current) StatusDangerBgDark to StatusDangerFgDark
    else StatusDangerBg to StatusDangerFg

@Composable
fun adaptiveInfoColors(): Pair<Color, Color> =
    if (LocalIsDarkTheme.current) StatusInfoBgDark to StatusInfoFgDark
    else StatusInfoBg to StatusInfoFg

@Composable
fun FaslyTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) NexoraDarkColorScheme else NexoraLightColorScheme

    CompositionLocalProvider(
        LocalLayoutDirection provides LayoutDirection.Rtl,
        LocalIsDarkTheme provides darkTheme
    ) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = Typography,
            shapes = FaslyShapes,
            content = content
        )
    }
}
