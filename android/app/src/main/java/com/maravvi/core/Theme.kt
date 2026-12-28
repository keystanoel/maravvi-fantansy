package com.maravvi.core

import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.sp

@Immutable
data class Palette(
    val bg: Color, val card: Color, val card2: Color, val ink: Color, val soft: Color, val line: Color, val link: Color,
    /** The bar at the top and the selected chip. */
    val brand: Color,
    /** Scoreboards and other dark panels. */
    val board: Color,
    /** The main button. */
    val main: Color, val onMain: Color,
    val chipOn: Color, val onChip: Color,
    val live: Color, val tint: Color, val win: Color, val draw: Color, val loss: Color,
    /** Home and away in every comparison. */
    val home: Color, val away: Color,
    val up: Color, val down: Color, val nav: Color, val navOn: Color, val dark: Boolean,
    val hero: Brush? = null,
)

val LocalPalette = staticCompositionLocalOf<Palette> { error("no palette") }
val LocalHeadFont = staticCompositionLocalOf<FontFamily> { FontFamily.Default }

val pal: Palette @Composable get() = LocalPalette.current
val headFont: FontFamily @Composable get() = LocalHeadFont.current

@Composable
fun CoreTheme(p: Palette, head: FontFamily, content: @Composable () -> Unit) {
    val scheme = (if (p.dark) darkColorScheme() else lightColorScheme()).copy(
        primary = p.link, onPrimary = p.card, background = p.bg, onBackground = p.ink, surface = p.card, onSurface = p.ink,
        surfaceVariant = p.card2, onSurfaceVariant = p.soft, outline = p.soft, outlineVariant = p.line,
        surfaceContainer = p.card, surfaceContainerLow = p.card, surfaceContainerHigh = p.card, surfaceContainerHighest = p.card2, surfaceContainerLowest = p.card,
        error = p.down,
    )
    MaterialTheme(colorScheme = scheme) {
        CompositionLocalProvider(
            LocalPalette provides p, LocalHeadFont provides head, LocalContentColor provides p.ink,
            LocalTextStyle provides TextStyle(fontSize = 15.sp, lineHeight = 20.sp, color = Color.Unspecified), content = content,
        )
    }
}

fun hex(s: String?, or: Color = Color(0xFF0E4D4A)): Color = runCatching {
    val h = s!!.trim().removePrefix("#")
    val v = when (h.length) { 3 -> h.map { "$it$it" }.joinToString(""); 6 -> h; 8 -> h.substring(0, 6); else -> return or }
    Color(0xFF000000 or v.toLong(16))
}.getOrDefault(or)
