@file:OptIn(ExperimentalMaterial3ExpressiveApi::class)

package com.icyreimu.flipnizzy.ui.theme

import android.os.Build
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.ExperimentalMaterial3ExpressiveApi
import androidx.compose.material3.MaterialExpressiveTheme
import androidx.compose.material3.MotionScheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.dynamicDarkColorScheme
import androidx.compose.material3.dynamicLightColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import com.icyreimu.flipnizzy.core.PartKind

// Flipnizzy brand: violet → cyan, from the desktop app.
val Violet = Color(0xFF7C5CFF)
val Cyan = Color(0xFF22D3EE)

private val Dark = darkColorScheme(
    primary = Color(0xFFC8BFFF),
    onPrimary = Color(0xFF2E1A8F),
    primaryContainer = Color(0xFF5B3DE0),
    onPrimaryContainer = Color(0xFFEDE8FF),
    secondary = Color(0xFF7FE3F5),
    onSecondary = Color(0xFF00363F),
    secondaryContainer = Color(0xFF004E5A),
    onSecondaryContainer = Color(0xFFB4F1FF),
    tertiary = Color(0xFFFFB4C6),
    onTertiary = Color(0xFF5C1130),
    tertiaryContainer = Color(0xFF7A2946),
    onTertiaryContainer = Color(0xFFFFD9E2),
    background = Color(0xFF0B0D12),
    onBackground = Color(0xFFE7EAF1),
    surface = Color(0xFF0B0D12),
    onSurface = Color(0xFFE7EAF1),
    surfaceVariant = Color(0xFF262B38),
    onSurfaceVariant = Color(0xFFB4BAC9),
    surfaceContainerLowest = Color(0xFF080A0E),
    surfaceContainerLow = Color(0xFF12161F),
    surfaceContainer = Color(0xFF161B25),
    surfaceContainerHigh = Color(0xFF1C2230),
    surfaceContainerHighest = Color(0xFF232A3A),
    outline = Color(0xFF5D6579),
    outlineVariant = Color(0xFF2E3442),
    error = Color(0xFFFFB4AB),
    onError = Color(0xFF690005),
    errorContainer = Color(0xFF93000A),
    onErrorContainer = Color(0xFFFFDAD6),
)

private val Light = lightColorScheme(
    primary = Color(0xFF5B3DE0),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFE6DEFF),
    onPrimaryContainer = Color(0xFF1C0062),
    secondary = Color(0xFF00687A),
    onSecondary = Color.White,
    secondaryContainer = Color(0xFFAEECFF),
    onSecondaryContainer = Color(0xFF001F26),
    tertiary = Color(0xFF9A3A5C),
    onTertiary = Color.White,
    tertiaryContainer = Color(0xFFFFD9E2),
    onTertiaryContainer = Color(0xFF3E001C),
    background = Color(0xFFF6F7FA),
    onBackground = Color(0xFF111827),
    surface = Color(0xFFF6F7FA),
    onSurface = Color(0xFF111827),
    surfaceVariant = Color(0xFFE3E6EE),
    onSurfaceVariant = Color(0xFF5B6477),
    surfaceContainerLowest = Color.White,
    surfaceContainerLow = Color(0xFFF1F3F7),
    surfaceContainer = Color(0xFFEBEEF3),
    surfaceContainerHigh = Color(0xFFE5E8EF),
    surfaceContainerHighest = Color(0xFFDFE3EB),
    outline = Color(0xFF8B93A5),
    outlineVariant = Color(0xFFCDD2DD),
)

/** Colours outside the Material roles: shop accents and the verdict traffic lights. */
@Immutable
data class FlipColors(
    val cex: Color,
    val ebay: Color,
    val vinted: Color,
    val good: Color,
    val thin: Color,
    val bad: Color,
) {
    fun source(kind: PartKind): Color = when (kind) {
        PartKind.EBAY -> ebay
        PartKind.CEX -> cex
        PartKind.VINTED -> vinted
    }
}

private val DarkFlip = FlipColors(
    cex = Color(0xFFFF4D5E),
    ebay = Color(0xFF5B8CFF),
    vinted = Color(0xFF2DD4BF),
    good = Color(0xFF34D399),
    thin = Color(0xFFFBBF24),
    bad = Color(0xFFF87171),
)
private val LightFlip = FlipColors(
    cex = Color(0xFFDC2626),
    ebay = Color(0xFF2F5FE0),
    vinted = Color(0xFF0F766E),
    good = Color(0xFF059669),
    thin = Color(0xFFB45309),
    bad = Color(0xFFDC2626),
)

val LocalFlipColors = staticCompositionLocalOf { DarkFlip }

@Composable
fun FlipnizzyTheme(theme: String, dynamicColor: Boolean, content: @Composable () -> Unit) {
    val dark = when (theme) {
        "dark" -> true
        "light" -> false
        else -> isSystemInDarkTheme()
    }
    val context = LocalContext.current
    val scheme: ColorScheme = when {
        dynamicColor && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ->
            if (dark) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        dark -> Dark
        else -> Light
    }
    CompositionLocalProvider(LocalFlipColors provides (if (dark) DarkFlip else LightFlip)) {
        MaterialExpressiveTheme(
            colorScheme = scheme,
            motionScheme = MotionScheme.expressive(),
            content = content,
        )
    }
}

object Flip {
    val colors: FlipColors
        @Composable get() = LocalFlipColors.current
}

