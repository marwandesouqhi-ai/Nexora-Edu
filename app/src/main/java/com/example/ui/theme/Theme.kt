package com.example.ui.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp

private val FaslyLightColorScheme = lightColorScheme(
    primary = DeepTeal,
    onPrimary = Color(0xFFFFFDF8),
    primaryContainer = TealContainer,
    onPrimaryContainer = OnTealContainer,
    secondary = WarmAmber,
    onSecondary = Color(0xFFFFFFFF),
    secondaryContainer = AmberContainer,
    onSecondaryContainer = OnAmberContainer,
    tertiary = Terracotta,
    onTertiary = Color(0xFFFFFFFF),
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
    outline = WarmBorder,
    outlineVariant = WarmDivider,
    error = StatusDangerFg,
    onError = Color.White,
    errorContainer = StatusDangerBg,
    onErrorContainer = Color(0xFF7F1D1D)
)

private val FaslyDarkColorScheme = darkColorScheme(
    primary = SoftTealDark,
    onPrimary = DeepTealSurfaceDark,
    primaryContainer = DeepTeal,
    onPrimaryContainer = TealContainer,
    secondary = SoftAmberDark,
    onSecondary = OnAmberContainer,
    secondaryContainer = Color(0xFF5C3404),
    onSecondaryContainer = AmberContainer,
    tertiary = Color(0xFFFB923C),
    onTertiary = OnTerracottaContainer,
    tertiaryContainer = Color(0xFF6B2107),
    onTertiaryContainer = TerracottaContainer,
    background = ObsidianBg,
    onBackground = IvoryLight,
    surface = ObsidianBg,
    onSurface = IvoryLight,
    surfaceVariant = SlateSurface,
    onSurfaceVariant = IvoryMuted,
    surfaceContainerLowest = SlateSurface,
    surfaceContainerLow = SlateSurface,
    surfaceContainer = SlateSurfaceHigh,
    outline = DarkBorder,
    outlineVariant = Color(0xFF263636),
    error = Color(0xFFFCA5A5),
    onError = Color(0xFF450A0A),
    errorContainer = Color(0xFF7F1D1D),
    onErrorContainer = Color(0xFFFEE2E2)
)

val FaslyShapes = Shapes(
    small = RoundedCornerShape(10.dp),
    medium = RoundedCornerShape(16.dp),
    large = RoundedCornerShape(22.dp),
    extraLarge = RoundedCornerShape(28.dp)
)

@Composable
fun FaslyTheme(
    darkTheme: Boolean = isSystemInDarkTheme(),
    content: @Composable () -> Unit
) {
    val colorScheme = if (darkTheme) FaslyDarkColorScheme else FaslyLightColorScheme

    CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Rtl) {
        MaterialTheme(
            colorScheme = colorScheme,
            typography = Typography,
            shapes = FaslyShapes,
            content = content
        )
    }
}
