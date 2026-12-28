package com.maravvi.core

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.graphics.vector.addPathNodes
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

fun svgPath(d: String): Path = PathParser().parsePathString(d).toPath()

private val body by lazy { svgPath("M20 4 L8 10 L1 24 L11 29 L14 22 L14 58 L50 58 L50 22 L53 29 L63 24 L56 10 L44 4 Q38 11 32 11 Q26 11 20 4Z") }
private val collar by lazy { svgPath("M20 4 Q26 11 32 11 Q38 11 44 4") }
private val cuffs by lazy { svgPath("M1 24 L11 29 M63 24 L53 29") }

/** A club's shirt in its own colours. */
@Composable
fun Kit(color: Color, trim: Color, size: Dp, modifier: Modifier = Modifier) {
    Canvas(modifier.size(size)) {
        val k = this.size.minDimension / 64f
        scale(k, Offset.Zero) {
            translate(0f, 2f) {
                drawPath(body, color)
                drawPath(body, Color(0x55808080), style = Stroke(1.6f, join = StrokeJoin.Round))
                drawPath(collar, trim, style = Stroke(3.4f))
                drawPath(cuffs, trim, style = Stroke(3f))
            }
        }
    }
}

/** A 24 by 24 line icon, or a filled one. */
fun icon(d: String, fill: Boolean = false): ImageVector = ImageVector.Builder(defaultWidth = 24.dp, defaultHeight = 24.dp, viewportWidth = 24f, viewportHeight = 24f)
    .addPath(addPathNodes(d), fill = if (fill) SolidColor(Color.Black) else null, stroke = if (fill) null else SolidColor(Color.Black),
        strokeLineWidth = 1.9f, strokeLineCap = StrokeCap.Round, strokeLineJoin = StrokeJoin.Round).build()

object Icons {
    val back = icon("M15 5l-7 7 7 7")
    val next = icon("M9 5l7 7-7 7")
    val close = icon("M6 6l12 12M18 6L6 18")
    val share = icon("M12 15V4M8 7.500l4-4 4 4M5 12v7a1.500 1.500 0 0 0 1.500 1.500h11A1.500 1.500 0 0 0 19 19v-7")
    val bell = icon("M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15ZM10 21h4")
    val search = icon("M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14M20 20l-4-4")
    val star = icon("M12 3l2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8Z")
    val starOn = icon("M12 3l2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8Z", fill = true)
    val matches = icon("M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM12 5v14M7 10v4M17 10v4")
    val table = icon("M4 6h16M4 12h16M4 18h16")
    val stats = icon("M5 20v-7M12 20V4M19 20v-11")
    val clubs = icon("M12 3 4 6v6c0 5 4 8 8 9 4-1 8-4 8-9V6Z")
    val cup = icon("M7 4h10v5a5 5 0 0 1-10 0ZM7 6H4c0 3 1 4 3 4M17 6h3c0 3-1 4-3 4M12 14v4M8 20h8")
    val news = icon("M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 8h8M8 12h8M8 16h5")
    val shirt = icon("M8 3 3 6l2 4 2-1v12h10V9l2 1 2-4-5-3c-1 2-2.500 3-4 3S9 5 8 3Z")
    val swap = icon("M7 7h13l-4-4M17 17H4l4 4")
    val person = icon("M12 4a4 4 0 1 0 0 8a4 4 0 0 0 0-8M4 21c0-4 3.500-6 8-6s8 2 8 6")
    val down = icon("M6 9l6 6 6-6")
}
